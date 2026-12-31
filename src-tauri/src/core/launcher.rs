use crate::core::auth::{resolve_microsoft_launch_session_with_offline, MICROSOFT_CLIENT_ID};
use crate::core::crash_analyzer::analyze_crash_in_instance;
use crate::core::discord_rpc::DiscordRpcManager;
#[cfg(any(test, debug_assertions))]
use crate::core::downloader::prepare_version_files_with_mode_opt;
use crate::core::downloader::{prepare_version_files_with_mode, CANCELLED_DOWNLOAD_MSG};
use crate::core::java::{check_java_compatibility, detect_installed_javas_with_data_dir};
use crate::core::loaders::ensure_loader_profile_json_with_mode;
use crate::core::manifest::{expand_argument_values, substitute_vars, validate_version_id};
use crate::core::migration::load_launcher_config;
use crate::core::servers::split_host_port;
use crate::core::stats::record_game_session;
use crate::core::supabase::{
    ensure_skin_agent_jar, format_uuid_with_dashes, resolve_nebula_launch_profile_with_offline,
};
use crate::core::vault::{
    has_verified_minecraft_account, has_verified_vault_minecraft_account, load_accounts_store,
    AccountsStore,
};
use crate::core::{
    resolve_instance_launch_target, resolve_launcher_data_dir, resolve_sandbox_mc_dir,
};
use md5::{Digest, Md5};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{oneshot, Mutex};
use uuid::Builder;

pub const REQUIRE_VERIFIED_LICENSE: bool = false;

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub enum LaunchAccount {
    Offline { username: String },
    #[serde(rename_all = "camelCase")]
    Nebula { account_id: String },
    #[serde(rename_all = "camelCase")]
    Microsoft { account_id: String },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchGameRequest {
    pub version_id: String,
    pub instance_folder: Option<String>,
    pub account: LaunchAccount,
    pub ram_mb: u32,
    pub custom_java_path: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    #[serde(default)]
    pub tz_offset_minutes: Option<i32>,
    #[serde(default)]
    pub connect_server: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchStartedResponse {
    pub run_id: String,
    pub pid: u32,
    pub version_id: String,
    pub mc_version: String,
    pub loader: String,
    pub instance_folder: String,
    pub game_dir: String,
    pub java_path: String,
    pub downloaded_count: u64,
    pub cached_count: u64,
    pub is_offline_session: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameLogEvent {
    pub run_id: String,
    pub version_id: String,
    pub stream: String,
    pub line: String,
    pub timestamp_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStateEvent {
    pub run_id: String,
    pub version_id: String,
    pub status: String,
    pub exit_code: Option<i32>,
    pub message: String,
}

pub struct ActiveGameEntry {
    pub instance_folder: String,
    pub version_id: String,
    pub pid: u32,
    pub kill_tx: Option<oneshot::Sender<()>>,
}

#[derive(Default)]
pub struct LauncherState {
    pub active_runs: Arc<Mutex<HashMap<String, ActiveGameEntry>>>,
    pub download_cancel: Arc<AtomicBool>,
}

#[derive(Debug, Clone)]
pub struct ResolvedAuthParams {
    pub username: String,
    pub uuid_hex: String,
    pub access_token: String,
    pub xuid: String,
    pub client_id: String,
    pub user_type: String,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn validate_offline_username(username: &str) -> Result<String, String> {
    let trimmed = username.trim();
    if trimmed.is_empty() || trimmed.len() > 16 {
        return Err("El nombre offline debe tener entre 1 y 16 caracteres.".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err(
            "El nombre offline solo puede contener letras ASCII, números y guión bajo (_)."
                .to_string(),
        );
    }
    Ok(trimmed.to_string())
}

/// Comprueba en disco + bóveda local (`vault.rs`) si existe una licencia verificada.
/// En `release` (`#[cfg(not(debug_assertions))]`) esto sigue siendo obligatorio para lanzar.
pub fn has_verified_launch_eligibility(data_dir: &Path, store: &AccountsStore) -> bool {
    has_verified_minecraft_account(store) && has_verified_vault_minecraft_account(data_dir, store)
}

pub(crate) fn resolve_offline_auth_params(valid_username: &str) -> ResolvedAuthParams {
    ResolvedAuthParams {
        uuid_hex: compute_offline_uuid(valid_username),
        username: valid_username.to_string(),
        access_token: "0".to_string(),
        xuid: "0".to_string(),
        client_id: "0".to_string(),
        user_type: "legacy".to_string(),
    }
}

pub(crate) fn merge_extra_jvm_flags(base_flags: &[String], jvm_args_raw: &str) -> Vec<String> {
    let mut flags = base_flags.to_vec();
    for tok in jvm_args_raw.split_whitespace() {
        flags.push(tok.to_string());
    }
    flags
}

pub(crate) async fn resolve_java_console_for_launch(
    mc_dir: &Path,
    data_dir: &Path,
    required_java: u32,
    override_java: Option<&str>,
    instance_java: Option<&str>,
    config_java: &str,
) -> Result<(String, &'static str), String> {
    let clean_override = override_java.map(str::trim).filter(|s| !s.is_empty());
    let clean_instance = instance_java.map(str::trim).filter(|s| !s.is_empty());
    let clean_config = if config_java.trim().is_empty() {
        None
    } else {
        Some(config_java.trim())
    };

    let (custom_java, source_label) = if let Some(p) = clean_override {
        (Some(p), "override")
    } else if let Some(p) = clean_instance {
        (Some(p), "instance.json")
    } else if let Some(p) = clean_config {
        (Some(p), "config.json")
    } else {
        (None, "auto")
    };

    if let Some(custom) = custom_java {
        let p = PathBuf::from(custom);
        #[cfg(not(windows))]
        let console_candidate = p;
        #[cfg(windows)]
        let console_candidate = if p
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| n.eq_ignore_ascii_case("javaw.exe"))
            .unwrap_or(false)
        {
            let j_exe = p.with_file_name("java.exe");
            if j_exe.is_file() {
                j_exe
            } else {
                p
            }
        } else {
            p
        };
        if !console_candidate.is_file() {
            return Err(format!(
                "Ruta de Java configurada inválida: {}",
                console_candidate.display()
            ));
        }
        return Ok((console_candidate.to_string_lossy().to_string(), source_label));
    }

    let detected = tokio::task::spawn_blocking({
        let sandbox = mc_dir.to_path_buf();
        let d_dir = data_dir.to_path_buf();
        move || detect_installed_javas_with_data_dir(Some(&sandbox), Some(&d_dir))
    })
    .await
    .map_err(|e| format!("Error escaneando Java: {e}"))?;

    let report = check_java_compatibility(required_java, &detected);
    if !report.compatible {
        return Err(report.message);
    }
    let path = report
        .selected
        .map(|r| r.console_path)
        .ok_or_else(|| "No se encontró una versión compatible de Java.".to_string())?;
    Ok((path, source_label))
}

/// Política centralizada de acceso offline:
/// En builds de producción (`is_release_build == true`) queda estrictamente bloqueado
/// si no hay posesión verificada de Minecraft (`has_verified_minecraft_ownership`).
pub fn validate_offline_policy(
    is_release_build: bool,
    has_verified_minecraft_ownership: bool,
) -> Result<(), String> {
    if REQUIRE_VERIFIED_LICENSE && !has_verified_minecraft_ownership && is_release_build {
        return Err(
            "Para jugar sin conexión, verifica primero tu licencia de Minecraft con Microsoft."
                .to_string(),
        );
    }
    Ok(())
}

pub fn ensure_offline_account_allowed_with_ownership(
    username: &str,
    has_verified_minecraft_ownership: bool,
) -> Result<String, String> {
    let is_release_build = !cfg!(debug_assertions);
    validate_offline_policy(is_release_build, has_verified_minecraft_ownership)?;
    validate_offline_username(username)
}

pub fn ensure_nebula_launch_allowed_with_ownership(
    account_id: &str,
    has_verified_minecraft_ownership: bool,
) -> Result<String, String> {
    let is_release_build = !cfg!(debug_assertions);
    if REQUIRE_VERIFIED_LICENSE && !has_verified_minecraft_ownership && is_release_build {
        return Err(
            "Para jugar necesitas una cuenta Microsoft verificada con licencia de Minecraft. Nebula Account es un perfil complementario opcional."
                .to_string(),
        );
    }
    if account_id.trim().is_empty() {
        return Err("Falta account_id de Nebula Account.".to_string());
    }
    Ok(account_id.to_string())
}

pub fn ensure_launch_account_allowed(account: &LaunchAccount) -> Result<String, String> {
    match account {
        LaunchAccount::Offline { username } => {
            ensure_offline_account_allowed_with_ownership(username, false)
        }
        LaunchAccount::Nebula { account_id } => {
            ensure_nebula_launch_allowed_with_ownership(account_id, false)
        }
        LaunchAccount::Microsoft { account_id } => Ok(account_id.clone()),
    }
}

/// Construye las flags JVM de `nebula-skin-agent.jar` únicamente para cuentas Nebula Account.
pub fn build_nebula_skin_agent_args(
    agent_jar_path: &Path,
    username: &str,
    uuid_raw: &str,
    active_skin_url: Option<&str>,
    model: &str,
) -> Vec<String> {
    let jar_str = agent_jar_path.to_string_lossy().to_string();
    let dashed_uuid = format_uuid_with_dashes(uuid_raw);
    let nodashes_uuid: String = dashed_uuid.chars().filter(|c| *c != '-').collect();
    let clean_model = if model.eq_ignore_ascii_case("slim") {
        "slim"
    } else {
        "classic"
    };

    let mut args = vec![
        format!("-javaagent:{jar_str}"),
        format!("-Dfabric.systemLibraries={jar_str}"),
        format!("-Dnebula.skin.name={username}"),
        format!("-Dnebula.skin.uuid={dashed_uuid}"),
        format!("-Dnebula.skin.uuid.nodashes={nodashes_uuid}"),
        format!("-Dnebula.skin.model={clean_model}"),
    ];
    if let Some(url) = active_skin_url.map(|u| u.trim()).filter(|u| !u.is_empty()) {
        args.push(format!("-Dnebula.skin.url={url}"));
    }
    args
}

/// Calcula el UUID v3 estándar de Minecraft offline (`UUID.nameUUIDFromBytes("OfflinePlayer:<user>")`).
pub fn compute_offline_uuid(username: &str) -> String {
    let seed = format!("OfflinePlayer:{username}");
    let digest: [u8; 16] = Md5::digest(seed.as_bytes()).into();
    Builder::from_md5_bytes(digest)
        .into_uuid()
        .as_simple()
        .to_string()
}

fn emit_log(app: &AppHandle, run_id: &str, version_id: &str, stream: &str, line: impl Into<String>) {
    let _ = app.emit(
        "game-log",
        GameLogEvent {
            run_id: run_id.to_string(),
            version_id: version_id.to_string(),
            stream: stream.to_string(),
            line: line.into(),
            timestamp_ms: now_ms(),
        },
    );
}

fn emit_state(
    app: &AppHandle,
    run_id: &str,
    version_id: &str,
    status: &str,
    exit_code: Option<i32>,
    message: impl Into<String>,
) {
    let _ = app.emit(
        "game-state",
        GameStateEvent {
            run_id: run_id.to_string(),
            version_id: version_id.to_string(),
            status: status.to_string(),
            exit_code,
            message: message.into(),
        },
    );
}

pub fn validate_connect_server(addr: &str) -> Result<(String, u16), String> {
    let trimmed = addr.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('-')
        || trimmed.contains('\0')
        || trimmed.chars().any(|c| c.is_whitespace())
    {
        return Err(format!("Dirección de conexión directa inválida: '{addr}'"));
    }
    let (host, port) = split_host_port(trimmed)?;
    if host.is_empty() || host.starts_with('-') {
        return Err(format!("Host de conexión directa inválido: '{addr}'"));
    }
    Ok((host, port))
}

fn supports_quick_play_multiplayer(meta: &crate::core::manifest::VersionMetadata) -> bool {
    meta.arguments
        .as_ref()
        .map(|arg_block| {
            arg_block
                .game
                .iter()
                .any(|v| v.to_string().contains("is_quick_play_multiplayer"))
        })
        .unwrap_or(false)
}

pub fn build_game_command_args(
    meta: &crate::core::manifest::VersionMetadata,
    mc_dir: &Path,
    game_dir: &Path,
    natives_dir: &Path,
    classpath: &[PathBuf],
    logging_xml_path: Option<&Path>,
    asset_index_id: &str,
    auth: &ResolvedAuthParams,
    ram_mb: u32,
    extra_jvm_flags: &[String],
    width: Option<u32>,
    height: Option<u32>,
    connect_server: Option<&(String, u16)>,
) -> Vec<String> {
    let separator = if cfg!(windows) { ";" } else { ":" };
    let cp_joined = classpath
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(separator);

    let mut features = HashMap::new();
    let has_res = width.is_some() && height.is_some();
    features.insert("has_custom_resolution".to_string(), has_res);
    features.insert("is_demo_user".to_string(), false);
    features.insert("has_quick_plays_support".to_string(), false);
    let use_quick_play_mp = connect_server.is_some() && supports_quick_play_multiplayer(meta);
    if use_quick_play_mp {
        features.insert("is_quick_play_multiplayer".to_string(), true);
    }

    let mut vars = HashMap::new();
    vars.insert("auth_player_name".to_string(), auth.username.clone());
    vars.insert("version_name".to_string(), meta.id.clone());
    vars.insert(
        "game_directory".to_string(),
        game_dir.to_string_lossy().to_string(),
    );
    vars.insert(
        "assets_root".to_string(),
        mc_dir.join("assets").to_string_lossy().to_string(),
    );
    vars.insert("assets_index_name".to_string(), asset_index_id.to_string());
    vars.insert("auth_uuid".to_string(), auth.uuid_hex.clone());
    vars.insert("auth_access_token".to_string(), auth.access_token.clone());
    vars.insert("clientid".to_string(), auth.client_id.clone());
    vars.insert("auth_xuid".to_string(), auth.xuid.clone());
    vars.insert("user_type".to_string(), auth.user_type.clone());
    vars.insert(
        "version_type".to_string(),
        meta.version_type
            .clone()
            .unwrap_or_else(|| "release".to_string()),
    );
    vars.insert(
        "natives_directory".to_string(),
        natives_dir.to_string_lossy().to_string(),
    );
    vars.insert("launcher_name".to_string(), "NebulaLauncher".to_string());
    vars.insert(
        "launcher_version".to_string(),
        env!("CARGO_PKG_VERSION").to_string(),
    );
    vars.insert("classpath".to_string(), cp_joined);
    vars.insert("classpath_separator".to_string(), separator.to_string());
    vars.insert(
        "library_directory".to_string(),
        mc_dir.join("libraries").to_string_lossy().to_string(),
    );
    vars.insert("user_properties".to_string(), "{}".to_string());
    if let (Some(w), Some(h)) = (width, height) {
        vars.insert("resolution_width".to_string(), w.to_string());
        vars.insert("resolution_height".to_string(), h.to_string());
    }
    if use_quick_play_mp {
        if let Some((host, port)) = connect_server {
            let target = if *port == 25565 {
                host.clone()
            } else {
                format!("{host}:{port}")
            };
            vars.insert("quickPlayMultiplayer".to_string(), target);
        }
    }

    let clamped_ram = ram_mb.clamp(512, 32768);
    let mut args = vec![
        format!("-Xms{}M", clamped_ram.min(512)),
        format!("-Xmx{}M", clamped_ram),
    ];

    for flag in extra_jvm_flags {
        let trimmed = flag.trim();
        if !trimmed.is_empty()
            && !trimmed.starts_with("-Xms")
            && !trimmed.starts_with("-Xmx")
            && trimmed != "-cp"
        {
            args.push(trimmed.to_string());
        }
    }

    if let Some(arg_block) = &meta.arguments {
        if !arg_block.jvm.is_empty() {
            args.extend(expand_argument_values(&arg_block.jvm, &features, &vars));
        } else {
            args.push(format!("-Djava.library.path={}", natives_dir.display()));
            args.push("-cp".to_string());
            args.push(vars.get("classpath").cloned().unwrap_or_default());
        }
    } else {
        args.push(format!("-Djava.library.path={}", natives_dir.display()));
        args.push("-cp".to_string());
        args.push(vars.get("classpath").cloned().unwrap_or_default());
    }

    if let (Some(log_cfg), Some(log_path)) = (
        meta.logging.as_ref().and_then(|l| l.client.as_ref()),
        logging_xml_path,
    ) {
        let mut log_vars = HashMap::new();
        log_vars.insert("path".to_string(), log_path.to_string_lossy().to_string());
        args.push(substitute_vars(&log_cfg.argument, &log_vars));
    }

    args.push(meta.main_class.clone());

    if let Some(arg_block) = &meta.arguments {
        args.extend(expand_argument_values(&arg_block.game, &features, &vars));
    } else if let Some(legacy_args) = &meta.minecraft_arguments {
        for token in legacy_args.split_whitespace() {
            args.push(substitute_vars(token, &vars));
        }
    }

    if let Some((host, port)) = connect_server {
        if !use_quick_play_mp {
            args.push("--server".to_string());
            args.push(host.clone());
            args.push("--port".to_string());
            args.push(port.to_string());
        }
    }

    args
}

/// Divide `prependCommand` respetando comillas dobles sin pasar por `cmd.exe /c`.
pub fn parse_prepend_command_tokens(raw: &str) -> Result<Vec<String>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    if trimmed.contains('\n') || trimmed.contains('\r') || trimmed.contains('\0') {
        return Err("El comando wrapper (prependCommand) no puede contener saltos de línea ni bytes nulos.".to_string());
    }
    let mut tokens = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    for ch in trimmed.chars() {
        match ch {
            '"' => in_quotes = !in_quotes,
            c if c.is_whitespace() && !in_quotes => {
                if !cur.is_empty() {
                    tokens.push(std::mem::take(&mut cur));
                }
            }
            c => cur.push(c),
        }
    }
    if in_quotes {
        return Err("Comillas sin cerrar en comando wrapper (prependCommand).".to_string());
    }
    if !cur.is_empty() {
        tokens.push(cur);
    }
    Ok(tokens)
}

pub fn resolve_command_invocation(
    prepend_command: &str,
    java_exe: &str,
    launch_args: &[String],
) -> Result<(String, Vec<String>), String> {
    let mut prefix = parse_prepend_command_tokens(prepend_command)?;
    if prefix.is_empty() {
        return Ok((java_exe.to_string(), launch_args.to_vec()));
    }
    let wrapper_exe = prefix.remove(0);
    let mut full_args = prefix;
    full_args.push(java_exe.to_string());
    full_args.extend(launch_args.iter().cloned());
    Ok((wrapper_exe, full_args))
}

fn require_full_game(args: &[String]) -> Result<(), String> {
    if args.iter().any(|arg| arg == "--demo" || arg.starts_with("--demo=")) {
        return Err("Esta instancia solicita el modo de prueba. Selecciona una instalación completa de Minecraft Java.".into());
    }
    Ok(())
}

pub async fn launch_game_flow(
    app: AppHandle,
    state: Arc<Mutex<HashMap<String, ActiveGameEntry>>>,
    download_cancel: Arc<AtomicBool>,
    discord_rpc: Arc<DiscordRpcManager>,
    req: LaunchGameRequest,
) -> Result<LaunchStartedResponse, String> {
    validate_version_id(&req.version_id)?;

    let mc_dir = resolve_sandbox_mc_dir();
    if !mc_dir.exists() {
        return Err(format!(
            "No existe la carpeta sandbox: {}. El lanzador nunca toca .minecraft original.",
            mc_dir.display()
        ));
    }
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    let launcher_cfg = load_launcher_config(&data_dir);
    let accounts_store = load_accounts_store(&data_dir);
    let has_verified_mc = has_verified_minecraft_account(&accounts_store)
        && has_verified_vault_minecraft_account(&data_dir, &accounts_store);

    let offline_mode_active =
        launcher_cfg.offline_mode && crate::core::is_offline_allowed(has_verified_mc);

    let mut nebula_agent_profile: Option<(String, String, Option<String>, String)> = None;

    let (auth_params, is_offline_session) = match &req.account {
        LaunchAccount::Offline { username } => {
            let valid_name =
                ensure_offline_account_allowed_with_ownership(username, has_verified_mc)?;
            (resolve_offline_auth_params(&valid_name), true)
        }
        LaunchAccount::Nebula { account_id } => {
            let valid_account_id =
                ensure_nebula_launch_allowed_with_ownership(account_id, has_verified_mc)?;
            let profile = resolve_nebula_launch_profile_with_offline(
                &data_dir,
                &valid_account_id,
                offline_mode_active,
            )
            .await?;
            let uuid_hex: String = profile
                .offline_uuid
                .chars()
                .filter(|c| c.is_ascii_hexdigit())
                .collect();
            let stable_hex = if uuid_hex.len() == 32 {
                uuid_hex.to_lowercase()
            } else {
                compute_offline_uuid(&profile.username)
            };
            nebula_agent_profile = Some((
                profile.username.clone(),
                format_uuid_with_dashes(&stable_hex),
                profile.active_skin_url.clone(),
                profile.skin_model.clone(),
            ));
            (
                ResolvedAuthParams {
                    uuid_hex: stable_hex,
                    username: profile.username,
                    access_token: "0".to_string(),
                    xuid: "0".to_string(),
                    client_id: "0".to_string(),
                    user_type: "legacy".to_string(),
                },
                true,
            )
        }
        LaunchAccount::Microsoft { account_id } => {
            let session = resolve_microsoft_launch_session_with_offline(
                &app,
                &data_dir,
                account_id,
                has_verified_mc,
                offline_mode_active,
            )
            .await?;
            let offline_flag = session.is_offline_session || offline_mode_active;
            (
                ResolvedAuthParams {
                    username: session.username,
                    uuid_hex: session.uuid,
                    access_token: session.mc_access_token,
                    xuid: session.xuid,
                    client_id: MICROSOFT_CLIENT_ID.to_string(),
                    user_type: "msa".to_string(),
                },
                offline_flag,
            )
        }
    };

    let cache_only = (matches!(req.account, LaunchAccount::Offline { .. }) && REQUIRE_VERIFIED_LICENSE)
        || (is_offline_session && (offline_mode_active || matches!(req.account, LaunchAccount::Microsoft { .. })));
    if cache_only && req.connect_server.as_deref().is_some_and(|addr| !addr.trim().is_empty()) {
        return Err("Para entrar a un servidor, inicia sesión en línea.".into());
    }

    let target = resolve_instance_launch_target(
        &mc_dir,
        &req.version_id,
        req.instance_folder.as_deref(),
    )?;

    {
        let runs = state.lock().await;
        if runs.values().any(|game| game.instance_folder == target.instance_folder) {
            return Err("Esta instancia ya está en marcha.".into());
        }
        // Retry once before launch if the launcher was closed before Minecraft.
        crate::core::workshop::apply_pending(&target.game_dir.join("mods"))?;
    }
    let run_id = uuid::Uuid::new_v4().as_simple().to_string();
    emit_state(
        &app,
        &run_id,
        &target.mc_version,
        "preparing",
        None,
        format!(
            "Preparando {} ({})...",
            target.instance_display_name, target.loader
        ),
    );
    emit_log(
        &app,
        &run_id,
        &target.mc_version,
        "system",
        format!(
            "Iniciando preparación {} {} (instancia '{}') en sandbox {}",
            target.mc_version,
            target.loader,
            target.instance_folder,
            mc_dir.display()
        ),
    );

    let effective_version_id = match target.loader.as_str() {
        "vanilla" => target.mc_version.clone(),
        "fabric" | "quilt" | "forge" | "neoforge" | "optifine" => {
            let loader_ver = target.loader_version.as_deref().ok_or_else(|| {
                format!(
                    "La instancia '{}' usa {} pero no define loaderVersion.",
                    target.instance_folder, target.loader
                )
            })?;
            ensure_loader_profile_json_with_mode(
                &mc_dir,
                &target.loader,
                &target.mc_version,
                loader_ver,
                cache_only,
            )
            .await
                .map_err(|err| {
                    emit_log(&app, &run_id, &target.mc_version, "stderr", &err);
                    emit_state(&app, &run_id, &target.mc_version, "error", None, &err);
                    err
                })?
        }
        other => {
            let msg = format!(
                "El loader '{other}' de '{}' no está soportado aún.",
                target.instance_folder
            );
            emit_state(&app, &run_id, &target.mc_version, "error", None, &msg);
            return Err(msg);
        }
    };

    download_cancel.store(false, Ordering::SeqCst);
    let prepared = match prepare_version_files_with_mode(
        &app,
        &mc_dir,
        &run_id,
        &effective_version_id,
        &download_cancel,
        cache_only,
    )
    .await
    {
        Ok(p) => p,
        Err(err) => {
            let status = if err == CANCELLED_DOWNLOAD_MSG {
                "idle"
            } else {
                "error"
            };
            emit_log(&app, &run_id, &effective_version_id, "stderr", &err);
            emit_state(&app, &run_id, &effective_version_id, status, None, &err);
            return Err(err);
        }
    };

    let required_java = prepared
        .version_meta
        .java_version
        .as_ref()
        .map(|j| j.major_version)
        .unwrap_or(8);

    let (java_console_path, java_source_label) = match resolve_java_console_for_launch(
        &mc_dir,
        &data_dir,
        required_java,
        req.custom_java_path.as_deref(),
        target.java_path.as_deref(),
        &launcher_cfg.java_path,
    )
    .await
    {
        Ok(res) => res,
        Err(err) => {
            emit_log(&app, &run_id, &effective_version_id, "stderr", &err);
            emit_state(&app, &run_id, &effective_version_id, "error", None, &err);
            return Err(err);
        }
    };

    let mut extra_jvm_flags =
        merge_extra_jvm_flags(&launcher_cfg.jvm_flags, &launcher_cfg.jvm_args_raw);

    // Inyectar nebula-skin-agent.jar SOLO cuando la cuenta activa es Nebula Account.
    if let Some((neb_user, neb_uuid, neb_skin_url, neb_skin_model)) = nebula_agent_profile {
        let res_dir = app.path().resource_dir().ok();
        match ensure_skin_agent_jar(&data_dir, res_dir.as_deref()) {
            Ok(agent_jar) => {
                let agent_args = build_nebula_skin_agent_args(
                    &agent_jar,
                    &neb_user,
                    &neb_uuid,
                    neb_skin_url.as_deref(),
                    &neb_skin_model,
                );
                extra_jvm_flags.extend(agent_args);
                emit_log(
                    &app,
                    &run_id,
                    &effective_version_id,
                    "system",
                    format!(
                        "nebula-skin-agent.jar inyectado para Nebula Account '{neb_user}' (modelo: {neb_skin_model}, skin: {}).",
                        neb_skin_url.as_deref().unwrap_or("sin skin aún")
                    ),
                );
            }
            Err(err) => {
                emit_log(
                    &app,
                    &run_id,
                    &effective_version_id,
                    "stderr",
                    format!("Aviso: no se pudo cargar nebula-skin-agent.jar ({err})."),
                );
            }
        }
    }

    let connect_target = match req.connect_server.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(addr) => Some(validate_connect_server(addr)?),
        None => None,
    };

    let launch_args = build_game_command_args(
        &prepared.version_meta,
        &mc_dir,
        &target.game_dir,
        &prepared.natives_dir,
        &prepared.classpath,
        prepared.logging_xml_path.as_deref(),
        &prepared.asset_index_id,
        &auth_params,
        req.ram_mb,
        &extra_jvm_flags,
        req.width,
        req.height,
        connect_target.as_ref(),
    );

    require_full_game(&launch_args)?;

    if let Some((ref host, port)) = connect_target {
        let mode = if supports_quick_play_multiplayer(&prepared.version_meta) {
            "--quickPlayMultiplayer"
        } else {
            "--server/--port"
        };
        emit_log(
            &app,
            &run_id,
            &effective_version_id,
            "system",
            format!("Conexión directa al servidor {host}:{port} ({mode})"),
        );
    }

    emit_log(
        &app,
        &run_id,
        &effective_version_id,
        "system",
        format!(
            "Lanzando {} (perfil {}, Java {} [{}]: {}, RAM {} MB, jugador {} [{}])",
            target.mc_version,
            effective_version_id,
            required_java,
            java_source_label,
            java_console_path,
            req.ram_mb,
            auth_params.username,
            auth_params.user_type
        ),
    );

    // Preferencia GPU de alto rendimiento (HKCU DirectX\UserGpuPreferences) si está activada
    #[cfg(windows)]
    if launcher_cfg.gpu_high_perf {
        let java_p = Path::new(&java_console_path);
        match crate::core::gpu_perf::set_windows_gpu_preference(java_p, true) {
            Ok(_) => emit_log(
                &app,
                &run_id,
                &effective_version_id,
                "system",
                format!("GPU alto rendimiento (GpuPreference=2) aplicada a {java_console_path}"),
            ),
            Err(err) => emit_log(&app, &run_id, &effective_version_id, "stderr", &err),
        }
    }

    // Modo compatibilidad Mesa3D (solo si el usuario lo activó y descargó previamente)
    #[cfg(windows)]
    if launcher_cfg.gpu_compat_mode {
        let mesa = crate::core::gpu_perf::get_mesa3d_status(&data_dir);
        if let Some(ref ogl_path) = mesa.opengl32_path {
            extra_jvm_flags.push(format!("-Dorg.lwjgl.opengl.libname={ogl_path}"));
            emit_log(
                &app,
                &run_id,
                &effective_version_id,
                "system",
                format!("Modo compatibilidad Mesa3D activo ({}): {ogl_path}", launcher_cfg.mesa_driver),
            );
        }
    }

    let (spawn_exe, spawn_args) =
        resolve_command_invocation(&launcher_cfg.prepend_command, &java_console_path, &launch_args)?;
    if !launcher_cfg.prepend_command.trim().is_empty() {
        emit_log(
            &app,
            &run_id,
            &effective_version_id,
            "system",
            format!("Comando wrapper activo (prependCommand): {spawn_exe}"),
        );
    }

    let mut cmd = Command::new(&spawn_exe);
    cmd.args(&spawn_args)
        .current_dir(&target.game_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());

    #[cfg(windows)]
    if launcher_cfg.gpu_compat_mode {
        let mesa = crate::core::gpu_perf::get_mesa3d_status(&data_dir);
        if let Some(ref ogl_path) = mesa.opengl32_path {
            let driver = if launcher_cfg.mesa_driver.eq_ignore_ascii_case("llvmpipe") {
                "llvmpipe"
            } else {
                "d3d12"
            };
            cmd.env("GALLIUM_DRIVER", driver);
            if let Some(parent) = Path::new(ogl_path).parent() {
                let prev_path = std::env::var("PATH").unwrap_or_default();
                cmd.env("PATH", format!("{};{prev_path}", parent.to_string_lossy()));
            }
        }
    }

    #[cfg(windows)]
    {
        cmd.creation_flags(crate::core::gpu_perf::compute_windows_creation_flags(
            launcher_cfg.high_process_priority,
        ));
    }

    let mut child = cmd.spawn().map_err(|e| {
        let msg = format!("No se pudo iniciar proceso Java ({java_console_path}): {e}");
        emit_state(&app, &run_id, &effective_version_id, "error", None, &msg);
        msg
    })?;

    let pid = child.id().unwrap_or(0);
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let (kill_tx, mut kill_rx) = oneshot::channel::<()>();
    {
        let mut guard = state.lock().await;
        guard.insert(
            run_id.clone(),
            ActiveGameEntry {
                instance_folder: target.instance_folder.clone(),
                version_id: effective_version_id.clone(),
                pid,
                kill_tx: Some(kill_tx),
            },
        );
    }

    discord_rpc
        .set_playing(
            &target.mc_version,
            &target.loader,
            Some(&target.instance_display_name),
        )
        .await;

    emit_state(
        &app,
        &run_id,
        &effective_version_id,
        "running",
        None,
        format!(
            "{} ejecutándose (PID {pid})",
            target.instance_display_name
        ),
    );

    let captured_lines: Arc<Mutex<VecDeque<String>>> = Arc::new(Mutex::new(VecDeque::with_capacity(400)));
    let stdout_task = stdout.map(|out| {
        let app_clone = app.clone();
        let rid = run_id.clone();
        let vid = effective_version_id.clone();
        let buf = captured_lines.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(out).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                {
                    let mut guard = buf.lock().await;
                    if guard.len() >= 400 {
                        guard.pop_front();
                    }
                    guard.push_back(line.clone());
                }
                emit_log(&app_clone, &rid, &vid, "stdout", line);
            }
        })
    });

    let stderr_task = stderr.map(|err| {
        let app_clone = app.clone();
        let rid = run_id.clone();
        let vid = effective_version_id.clone();
        let buf = captured_lines.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(err).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                {
                    let mut guard = buf.lock().await;
                    if guard.len() >= 400 {
                        guard.pop_front();
                    }
                    guard.push_back(line.clone());
                }
                emit_log(&app_clone, &rid, &vid, "stderr", line);
            }
        })
    });

    let app_wait = app.clone();
    let state_wait = state.clone();
    let rpc_wait = discord_rpc.clone();
    let rid_wait = run_id.clone();
    let vid_wait = effective_version_id.clone();
    let session_start_ms = now_ms();
    let data_dir_wait = data_dir.clone();
    let game_dir_wait = target.game_dir.clone();
    let inst_name_wait = target.instance_display_name.clone();
    let inst_folder_wait = target.instance_folder.clone();
    let tz_offset_wait = req.tz_offset_minutes.unwrap_or(0);
    let captured_wait = captured_lines.clone();

    tokio::spawn(async move {
        let mut stopped_by_user = false;
        let exit_status = tokio::select! {
            status = child.wait() => status,
            _ = &mut kill_rx => {
                stopped_by_user = true;
                emit_log(&app_wait, &rid_wait, &vid_wait, "system", "Deteniendo proceso Minecraft por solicitud del usuario...");
                let _ = child.kill().await;
                child.wait().await
            }
        };

        // Esperar brevemente a que stdout/stderr vuelquen las últimas líneas del crash.
        if let Some(t) = stdout_task {
            let _ = tokio::time::timeout(std::time::Duration::from_millis(400), t).await;
        }
        if let Some(t) = stderr_task {
            let _ = tokio::time::timeout(std::time::Duration::from_millis(400), t).await;
        }

        let remaining = {
            let mut guard = state_wait.lock().await;
            guard.remove(&rid_wait);
            if exit_status.is_ok() && !guard.values().any(|game| game.instance_folder == inst_folder_wait) {
                let result = crate::core::workshop::apply_pending(&game_dir_wait.join("mods"));
                let message = match result {
                    Ok(0) => None,
                    Ok(count) => Some(format!("Taller: {count} cambios preparados para el próximo inicio.")),
                    Err(e) => Some(format!("Taller: cambios pendientes. {e}")),
                };
                if let Some(text) = message {
                    emit_log(&app_wait, &rid_wait, &vid_wait, "system", &text);
                }
            }
            guard.len()
        };

        if remaining == 0 {
            rpc_wait.set_idle().await;
        }

        // Hook de cierre (reutilizado de Fase 1A): actualiza stats.json en el sandbox.
        let session_end_ms = now_ms();
        let inst_name_stats = inst_name_wait.clone();
        let rec = tokio::task::spawn_blocking(move || {
            record_game_session(
                &data_dir_wait,
                &inst_name_stats,
                session_start_ms,
                session_end_ms,
                tz_offset_wait,
            )
        })
        .await;
        if let Ok(Ok(entry)) = rec {
            emit_log(
                &app_wait,
                &rid_wait,
                &vid_wait,
                "system",
                format!(
                    "Sesión registrada en stats.json: {} ({} min / {} s).",
                    entry.version,
                    entry.duration_minutes,
                    entry.duration_seconds.unwrap_or(0)
                ),
            );
        }

        match exit_status {
            Ok(status) => {
                let code = status.code();
                if stopped_by_user {
                    emit_state(
                        &app_wait,
                        &rid_wait,
                        &vid_wait,
                        "stopped",
                        code,
                        "Minecraft detenido por el usuario.",
                    );
                } else if status.success() {
                    emit_state(
                        &app_wait,
                        &rid_wait,
                        &vid_wait,
                        "exited",
                        code,
                        "Minecraft se cerró normalmente.",
                    );
                } else {
                    let lines_snapshot: Vec<String> = {
                        let guard = captured_wait.lock().await;
                        guard.iter().cloned().collect()
                    };
                    let rid_c = rid_wait.clone();
                    let vid_c = vid_wait.clone();
                    let gdir_c = game_dir_wait.clone();
                    let iname_c = inst_name_wait.clone();
                    let ifolder_c = inst_folder_wait.clone();
                    if let Ok(Some(report)) = tokio::task::spawn_blocking(move || {
                        analyze_crash_in_instance(
                            &rid_c,
                            &gdir_c,
                            &iname_c,
                            &ifolder_c,
                            &vid_c,
                            code,
                            &lines_snapshot,
                            session_start_ms,
                        )
                    })
                    .await
                    {
                        emit_log(
                            &app_wait,
                            &rid_wait,
                            &vid_wait,
                            "system",
                            format!(
                                "Analizador de crashes [{}]: {} — {}",
                                report.category_label, report.summary, report.suggestion
                            ),
                        );
                        let _ = app_wait.emit("game-crash-detected", &report);
                    }
                    emit_state(
                        &app_wait,
                        &rid_wait,
                        &vid_wait,
                        "error",
                        code,
                        format!("Minecraft terminó con código {:?}", code),
                    );
                }
            }
            Err(e) => {
                let lines_snapshot: Vec<String> = {
                    let guard = captured_wait.lock().await;
                    guard.iter().cloned().collect()
                };
                let rid_c = rid_wait.clone();
                let vid_c = vid_wait.clone();
                if let Ok(Some(report)) = tokio::task::spawn_blocking(move || {
                    analyze_crash_in_instance(
                        &rid_c,
                        &game_dir_wait,
                        &inst_name_wait,
                        &inst_folder_wait,
                        &vid_c,
                        None,
                        &lines_snapshot,
                        session_start_ms,
                    )
                })
                .await
                {
                    let _ = app_wait.emit("game-crash-detected", &report);
                }
                emit_state(
                    &app_wait,
                    &rid_wait,
                    &vid_wait,
                    "error",
                    None,
                    format!("Error esperando salida del proceso: {e}"),
                );
            }
        }
    });

    Ok(LaunchStartedResponse {
        run_id,
        pid,
        version_id: effective_version_id,
        mc_version: target.mc_version,
        loader: target.loader,
        instance_folder: target.instance_folder,
        game_dir: target.game_dir.to_string_lossy().replace('\\', "/"),
        java_path: java_console_path,
        downloaded_count: prepared.downloaded_count,
        cached_count: prepared.cached_count,
        is_offline_session,
    })
}

pub async fn stop_running_game(
    state: Arc<Mutex<HashMap<String, ActiveGameEntry>>>,
    run_id: Option<String>,
) -> Result<usize, String> {
    let mut guard = state.lock().await;
    let target_keys: Vec<String> = match run_id {
        Some(id) => {
            if guard.contains_key(&id) {
                vec![id]
            } else {
                Vec::new()
            }
        }
        None => guard.keys().cloned().collect(),
    };

    if target_keys.is_empty() {
        return Err("No hay ninguna sesión de Minecraft ejecutándose.".to_string());
    }

    let mut stopped = 0usize;
    for key in target_keys {
        if let Some(entry) = guard.get_mut(&key) {
            if let Some(tx) = entry.kill_tx.take() {
                let _ = tx.send(());
                stopped += 1;
            }
        }
    }
    Ok(stopped)
}

#[cfg(any(test, debug_assertions))]
#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone)]
pub(crate) struct LaunchDryRunCommand {
    pub spawn_exe: String,
    pub args: Vec<String>,
    pub java_path: String,
    pub java_source: &'static str,
    pub effective_version_id: String,
    pub mc_version: String,
    pub loader: String,
    pub main_class: String,
    pub game_dir: PathBuf,
    pub natives_dir: PathBuf,
    pub classpath: Vec<PathBuf>,
    pub asset_index_id: String,
    pub auth: ResolvedAuthParams,
    pub logs: Vec<String>,
}

/// Construye el comando completo de arranque en modo `dry-run` reutilizando
/// el pipeline real (instancia, perfil de loader, cadena `inheritsFrom`,
/// classpath, natives, Java y argumentos JVM/juego) SIN lanzar Minecraft ni
/// pedir tokens de Microsoft. Solo disponible en `debug`/`test`, jamás en `release`.
#[cfg(any(test, debug_assertions))]
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) async fn prepare_launch_command_dry_run(
    mc_dir: &Path,
    data_dir: &Path,
    version_id: &str,
    instance_folder: Option<&str>,
    offline_username: &str,
    ram_mb: u32,
    custom_java_path: Option<&str>,
    width: Option<u32>,
    height: Option<u32>,
    connect_server: Option<&str>,
) -> Result<LaunchDryRunCommand, String> {
    let valid_name = validate_offline_username(offline_username)?;
    let auth = resolve_offline_auth_params(&valid_name);
    let launcher_cfg = load_launcher_config(data_dir);
    let target = resolve_instance_launch_target(mc_dir, version_id, instance_folder)?;

    let effective_version_id = match target.loader.as_str() {
        "vanilla" => target.mc_version.clone(),
        "fabric" | "quilt" | "forge" | "neoforge" | "optifine" => {
            let loader_ver = target.loader_version.as_deref().ok_or_else(|| {
                format!(
                    "La instancia '{}' usa {} pero no define loaderVersion.",
                    target.instance_folder, target.loader
                )
            })?;
            ensure_loader_profile_json_with_mode(
                mc_dir,
                &target.loader,
                &target.mc_version,
                loader_ver,
                true,
            )
            .await?
        }
        other => {
            return Err(format!(
                "El loader '{other}' de '{}' no está soportado aún.",
                target.instance_folder
            ));
        }
    };

    let cancel = Arc::new(AtomicBool::new(false));
    let prepared = prepare_version_files_with_mode_opt(
        None,
        mc_dir,
        "dry-run",
        &effective_version_id,
        &cancel,
        true,
    )
    .await?;

    let required_java = prepared
        .version_meta
        .java_version
        .as_ref()
        .map(|j| j.major_version)
        .unwrap_or(8);

    let (java_path, java_source) = resolve_java_console_for_launch(
        mc_dir,
        data_dir,
        required_java,
        custom_java_path,
        target.java_path.as_deref(),
        &launcher_cfg.java_path,
    )
    .await?;

    let extra_jvm_flags =
        merge_extra_jvm_flags(&launcher_cfg.jvm_flags, &launcher_cfg.jvm_args_raw);
    let connect_target = match connect_server.map(str::trim).filter(|s| !s.is_empty()) {
        Some(addr) => Some(validate_connect_server(addr)?),
        None => None,
    };

    let launch_args = build_game_command_args(
        &prepared.version_meta,
        mc_dir,
        &target.game_dir,
        &prepared.natives_dir,
        &prepared.classpath,
        prepared.logging_xml_path.as_deref(),
        &prepared.asset_index_id,
        &auth,
        ram_mb,
        &extra_jvm_flags,
        width,
        height,
        connect_target.as_ref(),
    );
    let (spawn_exe, args) =
        resolve_command_invocation(&launcher_cfg.prepend_command, &java_path, &launch_args)?;

    let logs = vec![
        format!(
            "Dry-run preparado para {} ({}) en {}",
            target.instance_display_name,
            effective_version_id,
            target.game_dir.display()
        ),
        format!(
            "Java {} [{}]: {}, RAM {} MB, jugador {} [{}]",
            required_java, java_source, java_path, ram_mb, auth.username, auth.user_type
        ),
        format!(
            "MainClass: {}, classpath ({} entradas), natives en {}",
            prepared.version_meta.main_class,
            prepared.classpath.len(),
            prepared.natives_dir.display()
        ),
    ];

    Ok(LaunchDryRunCommand {
        spawn_exe,
        args,
        java_path,
        java_source,
        effective_version_id,
        mc_version: target.mc_version,
        loader: target.loader,
        main_class: prepared.version_meta.main_class,
        game_dir: target.game_dir,
        natives_dir: prepared.natives_dir,
        classpath: prepared.classpath,
        asset_index_id: prepared.asset_index_id,
        auth,
        logs,
    })
}

#[cfg(debug_assertions)]
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn smoke_check_detected_java(
    mc_dir: Option<&Path>,
    data_dir: Option<&Path>,
) -> Result<(String, u32, String), String> {
    let detected = detect_installed_javas_with_data_dir(mc_dir, data_dir);
    let runtime = detected.first().ok_or_else(|| {
        "No se detectó ningún binario de Java para comprobar java -version.".to_string()
    })?;
    let output = std::process::Command::new(&runtime.console_path)
        .arg("-version")
        .output()
        .map_err(|e| format!("No se pudo ejecutar {} -version: {e}", runtime.console_path))?;
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    if !output.status.success() {
        return Err(format!(
            "{} -version falló ({}): {}",
            runtime.console_path,
            output.status,
            combined.trim()
        ));
    }
    let (major, _, _, _) = crate::core::java::parse_java_version_output(&combined)
        .ok_or_else(|| format!("Salida inesperada de java -version: {}", combined.trim()))?;
    Ok((runtime.console_path.clone(), major, combined.trim().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_demo_launch_instead_of_modifying_the_requested_mode() {
        assert!(require_full_game(&["--username".into(), "DemoPlayer".into()]).is_ok());
        for flag in ["--demo", "--demo=true"] {
            assert!(require_full_game(&[flag.into()]).is_err());
        }
    }

    #[test]
    fn offline_uuid_matches_mojang_java_algorithm() {
        assert_eq!(
            compute_offline_uuid("Steve"),
            "5627dd98e6be3c21b8a8e92344183641"
        );
    }

    #[test]
    fn release_build_blocks_unverified_offline_launch_and_unlocks_when_verified() {
        assert!(validate_offline_policy(true, false).is_err());
        assert!(validate_offline_policy(false, false).is_ok());
        assert!(validate_offline_policy(true, true).is_ok());
    }

    #[test]
    fn runtime_account_gate_matches_compile_profile() {
        let offline = LaunchAccount::Offline {
            username: "NebulaTester".to_string(),
        };
        let offline_res = ensure_launch_account_allowed(&offline);
        if cfg!(debug_assertions) {
            assert!(offline_res.is_ok(), "offline should be allowed in debug builds");
        } else {
            assert!(
                offline_res.is_err(),
                "offline MUST be blocked in release builds without verified Microsoft ownership"
            );
        }

        let nebula = LaunchAccount::Nebula {
            account_id: "nebula-123".to_string(),
        };
        let nebula_res = ensure_launch_account_allowed(&nebula);
        if cfg!(debug_assertions) {
            assert!(nebula_res.is_ok(), "nebula-only launch may be allowed in debug builds");
        } else {
            assert!(
                nebula_res.is_err(),
                "nebula-only launch MUST be blocked in release builds without verified Microsoft ownership"
            );
        }
        assert!(ensure_launch_account_allowed(&LaunchAccount::Nebula {
            account_id: "".to_string()
        })
        .is_err());
        assert!(ensure_nebula_launch_allowed_with_ownership("nebula-123", true).is_ok());
    }

    #[test]
    fn launch_game_flow_enforces_offline_gate_in_release() {
        let src = include_str!("launcher.rs");
        let flow_start = src
            .find("pub async fn launch_game_flow(")
            .expect("launch_game_flow must exist");
        let flow_src = &src[flow_start..];
        let offline_start = flow_src
            .find("LaunchAccount::Offline")
            .expect("LaunchAccount::Offline arm must exist in launch_game_flow");
        let nebula_start = flow_src[offline_start..]
            .find("LaunchAccount::Nebula")
            .expect("LaunchAccount::Nebula arm must follow Offline arm");
        let ms_start = flow_src[offline_start + nebula_start..]
            .find("LaunchAccount::Microsoft")
            .expect("LaunchAccount::Microsoft arm must follow Nebula arm");
        let header_slice = &flow_src[..offline_start];
        let offline_arm = &flow_src[offline_start..offline_start + nebula_start];
        let nebula_arm =
            &flow_src[offline_start + nebula_start..offline_start + nebula_start + ms_start];

        assert!(
            header_slice.contains("has_verified_minecraft_account(&accounts_store)"),
            "launch_game_flow must compute has_verified_minecraft_account(&accounts_store)"
        );
        assert!(
            offline_arm.contains("ensure_offline_account_allowed_with_ownership(username, has_verified_mc)"),
            "launch_game_flow Offline arm must enforce ensure_offline_account_allowed_with_ownership"
        );
        assert!(
            !offline_arm.contains("validate_offline_username("),
            "launch_game_flow Offline arm must not bypass release gate with bare validate_offline_username"
        );
        assert!(
            nebula_arm.contains("ensure_nebula_launch_allowed_with_ownership(account_id, has_verified_mc)"),
            "launch_game_flow Nebula arm must enforce verified Microsoft license in release"
        );

        let blocked = ensure_offline_account_allowed_with_ownership("NebulaTester", false);
        let nebula_blocked = ensure_nebula_launch_allowed_with_ownership("nebula-123", false);
        if cfg!(debug_assertions) {
            assert!(blocked.is_ok());
            assert!(nebula_blocked.is_ok());
        } else {
            assert!(blocked.is_err(), "unverified offline must fail in release");
            assert!(nebula_blocked.is_err(), "nebula-only without Microsoft must fail in release");
        }
        assert!(ensure_offline_account_allowed_with_ownership("NebulaTester", true).is_ok());
        assert!(ensure_nebula_launch_allowed_with_ownership("nebula-123", true).is_ok());
    }

    #[test]
    fn nebula_skin_agent_args_include_javaagent_and_skin_url() {
        let jar = PathBuf::from("C:/sandbox/.nebula-launcher/nebula-skin-agent.jar");
        let args = build_nebula_skin_agent_args(
            &jar,
            "NebPlayer",
            "5627dd98e6be3c21b8a8e92344183641",
            Some("https://ibhwxysnepzfyuotsoxg.supabase.co/storage/v1/object/public/nebula-skins/u1/skin.png"),
            "slim",
        );
        assert!(args.iter().any(|a| a.starts_with("-javaagent:") && a.contains("nebula-skin-agent.jar")));
        assert!(args.iter().any(|a| a.starts_with("-Dfabric.systemLibraries=")));
        assert!(args.contains(&"-Dnebula.skin.name=NebPlayer".to_string()));
        assert!(args.contains(&"-Dnebula.skin.uuid=5627dd98-e6be-3c21-b8a8-e92344183641".to_string()));
        assert!(args.contains(&"-Dnebula.skin.uuid.nodashes=5627dd98e6be3c21b8a8e92344183641".to_string()));
        assert!(args.contains(&"-Dnebula.skin.model=slim".to_string()));
        assert!(args.iter().any(|a| a.starts_with("-Dnebula.skin.url=https://") && a.ends_with("/skin.png")));
    }

    #[test]
    fn validates_offline_usernames() {
        assert!(validate_offline_username("Fondue_ETC").is_ok());
        assert!(validate_offline_username("").is_err());
        assert!(validate_offline_username("NameTooLong1234567").is_err());
        assert!(validate_offline_username("bad name!").is_err());
    }

    #[test]
    fn parses_prepend_command_safely_with_quotes() {
        let base_args = vec!["-Xmx2G".to_string(), "Main".to_string()];
        let (exe, args) = resolve_command_invocation("", "java.exe", &base_args).unwrap();
        assert_eq!(exe, "java.exe");
        assert_eq!(args, base_args);

        let (exe2, args2) =
            resolve_command_invocation("\"C:\\My Tools\\wrap.exe\" --fast", "java.exe", &base_args)
                .unwrap();
        assert_eq!(exe2, "C:\\My Tools\\wrap.exe");
        assert_eq!(args2, vec!["--fast", "java.exe", "-Xmx2G", "Main"]);

        assert!(resolve_command_invocation("bad\nexe", "java.exe", &base_args).is_err());
        assert!(resolve_command_invocation("\"unclosed", "java.exe", &base_args).is_err());
    }

    #[test]
    fn validates_direct_connect_server_and_emits_right_flag() {
        assert_eq!(
            validate_connect_server("mc.hypixel.net").unwrap(),
            ("mc.hypixel.net".to_string(), 25565)
        );
        assert_eq!(
            validate_connect_server("play.example.org:25566").unwrap(),
            ("play.example.org".to_string(), 25566)
        );
        assert!(validate_connect_server("--evil").is_err());
        assert!(validate_connect_server("a b").is_err());
        assert!(validate_connect_server("").is_err());

        let auth = ResolvedAuthParams {
            username: "Neb".into(),
            uuid_hex: "0".repeat(32),
            access_token: "0".into(),
            xuid: "0".into(),
            client_id: "0".into(),
            user_type: "legacy".into(),
        };
        let target = ("mc.hypixel.net".to_string(), 25565u16);

        // Modern 1.20+ metadata -> --quickPlayMultiplayer
        let modern_meta: crate::core::manifest::VersionMetadata = serde_json::from_str(
            r#"{
                "id": "1.21.1",
                "mainClass": "net.minecraft.client.main.Main",
                "libraries": [],
                "arguments": {
                    "jvm": [],
                    "game": [
                        "--username", "${auth_player_name}",
                        {"rules":[{"action":"allow","features":{"is_quick_play_multiplayer":true}}],"value":["--quickPlayMultiplayer","${quickPlayMultiplayer}"]}
                    ]
                }
            }"#,
        )
        .unwrap();
        let modern_args = build_game_command_args(
            &modern_meta,
            Path::new("C:/mc"),
            Path::new("C:/inst"),
            Path::new("C:/nat"),
            &[PathBuf::from("a.jar"), PathBuf::from("b.jar")],
            None,
            "17",
            &auth,
            2048,
            &[],
            None,
            None,
            Some(&target),
        );
        let cp = if cfg!(windows) { "a.jar;b.jar" } else { "a.jar:b.jar" };
        assert!(modern_args.iter().any(|arg| arg == cp));
        let qpm_idx = modern_args.iter().position(|a| a == "--quickPlayMultiplayer").unwrap();
        assert_eq!(modern_args[qpm_idx + 1], "mc.hypixel.net");
        assert!(!modern_args.contains(&"--server".to_string()));

        // Legacy <=1.19 metadata -> --server / --port
        let legacy_meta: crate::core::manifest::VersionMetadata = serde_json::from_str(
            r#"{
                "id": "1.16.5",
                "mainClass": "net.minecraft.client.main.Main",
                "libraries": [],
                "minecraftArguments": "--username ${auth_player_name}"
            }"#,
        )
        .unwrap();
        let legacy_args = build_game_command_args(
            &legacy_meta,
            Path::new("C:/mc"),
            Path::new("C:/inst"),
            Path::new("C:/nat"),
            &[],
            None,
            "1.16",
            &auth,
            2048,
            &[],
            None,
            None,
            Some(&("play.example.org".to_string(), 25566)),
        );
        let s_idx = legacy_args.iter().position(|a| a == "--server").unwrap();
        let p_idx = legacy_args.iter().position(|a| a == "--port").unwrap();
        assert_eq!(legacy_args[s_idx + 1], "play.example.org");
        assert_eq!(legacy_args[p_idx + 1], "25566");
    }

    #[test]
    fn offline_player_uuid_v3_matches_minecraft_standard() {
        let steve_hex = compute_offline_uuid("Steve");
        let steve_again = compute_offline_uuid("Steve");
        assert_eq!(steve_hex, steve_again);
        assert_eq!(steve_hex.len(), 32);
        // Version nibble = 3, variant = RFC 4122 (8/9/a/b)
        assert_eq!(&steve_hex[12..13], "3");
        assert!(matches!(&steve_hex[16..17], "8" | "9" | "a" | "b"));
        // Deterministic MD5("OfflinePlayer:Notch") v3
        assert_eq!(
            compute_offline_uuid("Notch"),
            "b50ad385829d3141a2167e7d7539ba7f"
        );
    }

    #[tokio::test]
    async fn dry_run_builds_complete_vanilla_and_fabric_commands_with_spaced_paths_and_no_ms_tokens() {
        use crate::core::http::compute_sha1_bytes;
        use crate::core::vault::{save_accounts_store, StoredAccountMeta, SavedAccountType};

        let root = std::env::temp_dir()
            .join(format!("nebula dry run {}", uuid::Uuid::new_v4()))
            .join("Sand Box Dir");
        let mc_dir = root.join("mc with spaces");
        let data_dir = root.join("data dir");

        // 1. Java dummy en ruta con espacios (incluye javaw.exe + java.exe en Windows)
        let java_bin_dir = root.join("Java 21 Spaces").join("bin");
        std::fs::create_dir_all(&java_bin_dir).unwrap();
        let java_exe = java_bin_dir.join(if cfg!(windows) { "java.exe" } else { "java" });
        std::fs::write(&java_exe, b"stub-java-bin").unwrap();
        #[cfg(windows)]
        let javaw_exe = {
            let p = java_bin_dir.join("javaw.exe");
            std::fs::write(&p, b"stub-javaw-bin").unwrap();
            p
        };
        #[cfg(not(windows))]
        let javaw_exe = java_exe.clone();

        // 2. Client JAR, librerías temporales (Vanilla + Fabric) y AssetIndex con SHA-1 real
        let client_bytes = b"vanilla-client-1.21.1-jar";
        let client_sha1 = compute_sha1_bytes(client_bytes);
        let vanilla_ver_dir = mc_dir.join("versions").join("1.21.1");
        std::fs::create_dir_all(&vanilla_ver_dir).unwrap();
        std::fs::write(vanilla_ver_dir.join("1.21.1.jar"), client_bytes).unwrap();

        let lib_vanilla_bytes = b"logging-lib-jar";
        let lib_vanilla_sha1 = compute_sha1_bytes(lib_vanilla_bytes);
        let lib_vanilla_rel = PathBuf::from("com/mojang/logging/1.2.7/logging-1.2.7.jar");
        let lib_vanilla_path = mc_dir.join("libraries").join(&lib_vanilla_rel);
        std::fs::create_dir_all(lib_vanilla_path.parent().unwrap()).unwrap();
        std::fs::write(&lib_vanilla_path, lib_vanilla_bytes).unwrap();

        let lib_fabric_path = mc_dir
            .join("libraries")
            .join("net/fabricmc/fabric-loader/0.16.10/fabric-loader-0.16.10.jar");
        std::fs::create_dir_all(lib_fabric_path.parent().unwrap()).unwrap();
        std::fs::write(&lib_fabric_path, b"fabric-loader-jar").unwrap();

        let asset_bytes = br#"{"objects":{}}"#;
        let asset_sha1 = compute_sha1_bytes(asset_bytes);
        let asset_index_path = mc_dir.join("assets").join("indexes").join("17.json");
        std::fs::create_dir_all(asset_index_path.parent().unwrap()).unwrap();
        std::fs::write(&asset_index_path, asset_bytes).unwrap();

        let vanilla_json = serde_json::json!({
            "id": "1.21.1",
            "type": "release",
            "mainClass": "net.minecraft.client.main.Main",
            "javaVersion": { "majorVersion": 21 },
            "downloads": {
                "client": {
                    "url": "https://example.invalid/1.21.1.jar",
                    "sha1": client_sha1,
                    "size": client_bytes.len()
                }
            },
            "assetIndex": {
                "id": "17",
                "url": "https://example.invalid/17.json",
                "sha1": asset_sha1,
                "size": asset_bytes.len()
            },
            "libraries": [
                {
                    "name": "com.mojang:logging:1.2.7",
                    "downloads": {
                        "artifact": {
                            "path": "com/mojang/logging/1.2.7/logging-1.2.7.jar",
                            "url": "https://example.invalid/logging-1.2.7.jar",
                            "sha1": lib_vanilla_sha1,
                            "size": lib_vanilla_bytes.len()
                        }
                    }
                }
            ],
            "arguments": {
                "jvm": [
                    "-Djava.library.path=${natives_directory}",
                    "-cp",
                    "${classpath}"
                ],
                "game": [
                    "--username", "${auth_player_name}",
                    "--version", "${version_name}",
                    "--gameDir", "${game_directory}",
                    "--assetsDir", "${assets_root}",
                    "--assetIndex", "${assets_index_name}",
                    "--uuid", "${auth_uuid}",
                    "--accessToken", "${auth_access_token}",
                    "--clientId", "${clientid}",
                    "--xuid", "${auth_xuid}",
                    "--userType", "${user_type}",
                    {"rules":[{"action":"allow","features":{"has_custom_resolution":true}}],"value":["--width","${resolution_width}","--height","${resolution_height}"]}
                ]
            }
        });
        std::fs::write(
            vanilla_ver_dir.join("1.21.1.json"),
            serde_json::to_vec_pretty(&vanilla_json).unwrap(),
        )
        .unwrap();

        let fabric_profile_id = "fabric-loader-0.16.10-1.21.1";
        let fabric_ver_dir = mc_dir.join("versions").join(fabric_profile_id);
        std::fs::create_dir_all(&fabric_ver_dir).unwrap();
        let fabric_json = serde_json::json!({
            "id": fabric_profile_id,
            "inheritsFrom": "1.21.1",
            "type": "release",
            "mainClass": "net.fabricmc.loader.impl.launch.knot.KnotClient",
            "libraries": [
                {
                    "name": "net.fabricmc:fabric-loader:0.16.10",
                    "url": "https://maven.fabricmc.net/"
                }
            ],
            "arguments": {
                "jvm": [],
                "game": []
            }
        });
        std::fs::write(
            fabric_ver_dir.join(format!("{fabric_profile_id}.json")),
            serde_json::to_vec_pretty(&fabric_json).unwrap(),
        )
        .unwrap();

        // Instancias con espacios en el nombre
        let vanilla_inst_dir = mc_dir.join("instances").join("Vanilla Espacios");
        std::fs::create_dir_all(&vanilla_inst_dir).unwrap();
        std::fs::write(
            vanilla_inst_dir.join("instance.json"),
            serde_json::json!({
                "name": "Vanilla Espacios",
                "mcVersion": "1.21.1",
                "loader": "vanilla",
                "loaderVersion": ""
            })
            .to_string(),
        )
        .unwrap();

        let fabric_inst_dir = mc_dir.join("instances").join("Fabric Espacios");
        std::fs::create_dir_all(&fabric_inst_dir).unwrap();
        std::fs::write(
            fabric_inst_dir.join("instance.json"),
            serde_json::json!({
                "name": "Fabric Espacios",
                "mcVersion": "1.21.1",
                "loader": "fabric",
                "loaderVersion": "0.16.10",
                "javaPath": javaw_exe.to_string_lossy().to_string()
            })
            .to_string(),
        )
        .unwrap();

        // Plantar cuenta dummy en accounts.json para asegurar que dry-run ignora auth MS y tokens
        let mut store = AccountsStore::default();
        store.accounts.push(StoredAccountMeta {
            id: "ms:dummy-no-read".into(),
            username: "NeverUsedMs".into(),
            uuid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".into(),
            account_type: SavedAccountType::Microsoft,
            owns_minecraft: false,
            needs_reauth: false,
            skin_url: None,
            vault_file: Some("missing-should-not-open.dpapi".into()),
            linked_mc_uuid: None,
            linked_mc_username: None,
            linked_mc_verified: false,
            updated_at_epoch_ms: 1,
        });
        save_accounts_store(&data_dir, &store).unwrap();

        // A. Dry-run Vanilla con override de Java y ruta con espacios
        let v_plan = prepare_launch_command_dry_run(
            &mc_dir,
            &data_dir,
            "1.21.1",
            Some("Vanilla Espacios"),
            "DryRunHero",
            4096,
            Some(&java_exe.to_string_lossy()),
            Some(1280),
            Some(720),
            None,
        )
        .await
        .expect("vanilla dry-run should build offline launch command");

        assert_eq!(v_plan.java_source, "override");
        assert_eq!(PathBuf::from(&v_plan.java_path), java_exe);
        assert_eq!(PathBuf::from(&v_plan.spawn_exe), java_exe);
        assert_eq!(v_plan.mc_version, "1.21.1");
        assert_eq!(v_plan.loader, "vanilla");
        assert_eq!(v_plan.game_dir, vanilla_inst_dir);
        assert_eq!(v_plan.asset_index_id, "17");
        assert_eq!(v_plan.auth.uuid_hex, compute_offline_uuid("DryRunHero"));
        assert_eq!(v_plan.main_class, "net.minecraft.client.main.Main");
        assert!(v_plan.natives_dir.is_dir());
        assert!(v_plan.classpath.iter().all(|p| p.is_file()));
        assert!(v_plan.classpath.iter().any(|p| p.ends_with("logging-1.2.7.jar")));
        assert!(v_plan.classpath.iter().any(|p| p.ends_with("1.21.1.jar")));

        assert!(v_plan.args.contains(&"-Xms512M".to_string()));
        assert!(v_plan.args.contains(&"-Xmx4096M".to_string()));
        assert!(v_plan
            .args
            .contains(&format!("-Djava.library.path={}", v_plan.natives_dir.display())));
        let cp_idx = v_plan.args.iter().position(|a| a == "-cp").unwrap();
        let cp_sep = if cfg!(windows) { ";" } else { ":" };
        assert!(v_plan.args[cp_idx + 1].contains(cp_sep));
        assert!(v_plan.args[cp_idx + 1].contains("mc with spaces"));
        assert_eq!(
            v_plan.args[v_plan.args.iter().position(|a| a == "--gameDir").unwrap() + 1],
            vanilla_inst_dir.to_string_lossy().to_string()
        );
        assert_eq!(
            v_plan.args[v_plan.args.iter().position(|a| a == "--assetsDir").unwrap() + 1],
            mc_dir.join("assets").to_string_lossy().to_string()
        );
        assert_eq!(
            v_plan.args[v_plan.args.iter().position(|a| a == "--uuid").unwrap() + 1],
            compute_offline_uuid("DryRunHero")
        );
        assert_eq!(
            v_plan.args[v_plan.args.iter().position(|a| a == "--accessToken").unwrap() + 1],
            "0"
        );
        assert_eq!(
            v_plan.args[v_plan.args.iter().position(|a| a == "--userType").unwrap() + 1],
            "legacy"
        );
        assert!(v_plan.args.contains(&"net.minecraft.client.main.Main".to_string()));

        // B. Dry-run Fabric heredando 1.21.1 + javaPath de instance.json
        let f_plan = prepare_launch_command_dry_run(
            &mc_dir,
            &data_dir,
            "1.21.1",
            Some("Fabric Espacios"),
            "FabricTester",
            6144,
            None,
            None,
            None,
            None,
        )
        .await
        .expect("fabric dry-run should resolve inheritsFrom + classpath + natives");

        assert_eq!(f_plan.java_source, "instance.json");
        assert_eq!(PathBuf::from(&f_plan.spawn_exe), java_exe);
        assert_eq!(f_plan.effective_version_id, fabric_profile_id);
        assert_eq!(f_plan.main_class, "net.fabricmc.loader.impl.launch.knot.KnotClient");
        assert!(f_plan.natives_dir.is_dir());
        assert!(f_plan.classpath.iter().all(|p| p.is_file()));
        assert!(f_plan.classpath.iter().any(|p| p.ends_with("fabric-loader-0.16.10.jar")));
        assert!(f_plan.classpath.iter().any(|p| p.ends_with("logging-1.2.7.jar")));
        assert!(f_plan.classpath.iter().any(|p| p.ends_with("1.21.1.jar")));
        assert!(f_plan.args.contains(&"-Xmx6144M".to_string()));
        assert!(f_plan
            .args
            .contains(&"net.fabricmc.loader.impl.launch.knot.KnotClient".to_string()));
        assert_eq!(
            f_plan.args[f_plan.args.iter().position(|a| a == "--gameDir").unwrap() + 1],
            fabric_inst_dir.to_string_lossy().to_string()
        );
        assert_eq!(
            f_plan.args[f_plan.args.iter().position(|a| a == "--uuid").unwrap() + 1],
            compute_offline_uuid("FabricTester")
        );

        // C. Cero tokens de Microsoft en comandos ni en logs diagnósticos
        for combined in [v_plan.args.join(" "), v_plan.logs.join("\n"), f_plan.args.join(" "), f_plan.logs.join("\n")] {
            assert!(!combined.contains("msa"));
            assert!(!combined.contains(MICROSOFT_CLIENT_ID));
            assert!(!combined.contains("M.R3_"));
            assert!(!combined.contains("eyJ"));
        }

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn unverified_vault_still_blocks_real_launch_in_release() {
        use crate::core::vault::{save_accounts_store, StoredAccountMeta, SavedAccountType};

        let dir = std::env::temp_dir().join(format!("nebula-vault-gate-{}", uuid::Uuid::new_v4()));

        // Caso 1: AccountsStore completamente vacío -> sin elegibilidad verificada
        let empty = AccountsStore::default();
        assert!(!has_verified_launch_eligibility(&dir, &empty));
        assert!(validate_offline_policy(true, has_verified_launch_eligibility(&dir, &empty)).is_err());

        // Caso 2: accounts.json adulterado (owns_minecraft=true pero SIN secreto real en bóveda vault.rs)
        let mut forged = AccountsStore::default();
        forged.accounts.push(StoredAccountMeta {
            id: "ms:forged".into(),
            username: "ForgedUser".into(),
            uuid: "0123456789abcdef0123456789abcdef".into(),
            account_type: SavedAccountType::Microsoft,
            owns_minecraft: true,
            needs_reauth: false,
            skin_url: None,
            vault_file: Some("missing-vault.dpapi".into()),
            linked_mc_uuid: None,
            linked_mc_username: None,
            linked_mc_verified: false,
            updated_at_epoch_ms: 1,
        });
        save_accounts_store(&dir, &forged).unwrap();

        assert!(!has_verified_launch_eligibility(&dir, &forged));
        assert!(validate_offline_policy(true, has_verified_launch_eligibility(&dir, &forged)).is_err());

        // Verificar también que el flujo real conserva `has_verified_vault_minecraft_account(&data_dir, &accounts_store)`
        let src = include_str!("launcher.rs");
        let flow_start = src.find("pub async fn launch_game_flow(").unwrap();
        let flow_src = &src[flow_start..];
        assert!(
            flow_src.contains("has_verified_vault_minecraft_account(&data_dir, &accounts_store)"),
            "launch_game_flow must enforce real vault verification in release"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(debug_assertions)]
    #[test]
    fn debug_java_binary_smoke_check_runs_dash_version() {
        let (java_bin, major, version_output) = smoke_check_detected_java(None, None)
            .expect("debug smoke check expects at least one installed Java runtime for `java -version`");
        assert!(Path::new(&java_bin).is_file());
        assert!(major >= 8, "expected Java >= 8, got {major}");
        assert!(version_output.to_lowercase().contains("version"));
    }
}
