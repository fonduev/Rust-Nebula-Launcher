use crate::core::auth::{resolve_microsoft_launch_session_with_offline, MICROSOFT_CLIENT_ID};
use crate::core::crash_analyzer::analyze_crash_in_instance;
use crate::core::discord_rpc::DiscordRpcManager;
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

/// Política centralizada de acceso offline:
/// En builds de producción (`is_release_build == true`) queda estrictamente bloqueado
/// si no hay posesión verificada de Minecraft (`has_verified_minecraft_ownership`).
pub fn validate_offline_policy(
    is_release_build: bool,
    has_verified_minecraft_ownership: bool,
) -> Result<(), String> {
    if !has_verified_minecraft_ownership && is_release_build {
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
    if !has_verified_minecraft_ownership && is_release_build {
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
            (
                ResolvedAuthParams {
                    uuid_hex: compute_offline_uuid(&valid_name),
                    username: valid_name,
                    access_token: "0".to_string(),
                    xuid: "0".to_string(),
                    client_id: "0".to_string(),
                    user_type: "legacy".to_string(),
                },
                true,
            )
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
                is_offline_session && launcher_cfg.offline_mode,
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
        is_offline_session && launcher_cfg.offline_mode,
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

    let custom_java = req
        .custom_java_path
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| target.java_path.as_deref().filter(|s| !s.trim().is_empty()))
        .or_else(|| {
            if launcher_cfg.java_path.trim().is_empty() {
                None
            } else {
                Some(launcher_cfg.java_path.as_str())
            }
        });

    let java_source_label = if req
        .custom_java_path
        .as_deref()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
    {
        "override"
    } else if target
        .java_path
        .as_deref()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
    {
        "instance.json"
    } else if !launcher_cfg.java_path.trim().is_empty() {
        "config.json"
    } else {
        "auto"
    };

    let java_console_path = if let Some(custom) = custom_java {
        let p = PathBuf::from(custom.trim());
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
            let err = format!(
                "Ruta de Java configurada inválida: {}",
                console_candidate.display()
            );
            emit_state(&app, &run_id, &effective_version_id, "error", None, &err);
            return Err(err);
        }
        console_candidate.to_string_lossy().to_string()
    } else {
        let detected = tokio::task::spawn_blocking({
            let sandbox = mc_dir.clone();
            let d_dir = data_dir.clone();
            move || detect_installed_javas_with_data_dir(Some(&sandbox), Some(&d_dir))
        })
        .await
        .map_err(|e| format!("Error escaneando Java: {e}"))?;

        let report = check_java_compatibility(required_java, &detected);
        if !report.compatible {
            emit_log(&app, &run_id, &effective_version_id, "stderr", &report.message);
            emit_state(
                &app,
                &run_id,
                &effective_version_id,
                "error",
                None,
                &report.message,
            );
            return Err(report.message);
        }
        report
            .selected
            .map(|r| r.console_path)
            .ok_or_else(|| "No se encontró una versión compatible de Java.".to_string())?
    };

    let mut extra_jvm_flags = launcher_cfg.jvm_flags.clone();
    for tok in launcher_cfg.jvm_args_raw.split_whitespace() {
        extra_jvm_flags.push(tok.to_string());
    }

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

#[cfg(test)]
mod tests {
    use super::*;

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
}
