use crate::core::downloader::prepare_vanilla_files;
use crate::core::java::{check_java_compatibility, detect_installed_javas};
use crate::core::manifest::{expand_argument_values, substitute_vars, validate_version_id};
use crate::core::{ensure_vanilla_instance_dir, resolve_sandbox_mc_dir};
use md5::{Digest, Md5};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{oneshot, Mutex};
use uuid::Builder;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub enum LaunchAccount {
    Offline { username: String },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchVanillaRequest {
    pub version_id: String,
    pub instance_folder: Option<String>,
    pub account: LaunchAccount,
    pub ram_mb: u32,
    pub custom_java_path: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchStartedResponse {
    pub run_id: String,
    pub pid: u32,
    pub version_id: String,
    pub instance_folder: String,
    pub game_dir: String,
    pub java_path: String,
    pub downloaded_count: u64,
    pub cached_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameLogEvent {
    pub run_id: String,
    pub version_id: String,
    pub stream: String, // "stdout" | "stderr" | "system"
    pub line: String,
    pub timestamp_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStateEvent {
    pub run_id: String,
    pub version_id: String,
    pub status: String, // "preparing" | "running" | "stopped" | "exited" | "error"
    pub exit_code: Option<i32>,
    pub message: String,
}

pub struct ActiveGameEntry {
    pub version_id: String,
    pub pid: u32,
    pub kill_tx: Option<oneshot::Sender<()>>,
}

#[derive(Default)]
pub struct LauncherState {
    pub active_runs: Arc<Mutex<HashMap<String, ActiveGameEntry>>>,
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
            "El modo offline está bloqueado en compilaciones release hasta verificar una cuenta Microsoft con Minecraft."
                .to_string(),
        );
    }
    Ok(())
}

pub fn ensure_launch_account_allowed(account: &LaunchAccount) -> Result<String, String> {
    match account {
        LaunchAccount::Offline { username } => {
            let is_release_build = !cfg!(debug_assertions);
            validate_offline_policy(is_release_build, false)?;
            validate_offline_username(username)
        }
    }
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

pub fn build_vanilla_command_args(
    meta: &crate::core::manifest::VersionMetadata,
    mc_dir: &Path,
    game_dir: &Path,
    natives_dir: &Path,
    classpath: &[PathBuf],
    logging_xml_path: Option<&Path>,
    asset_index_id: &str,
    username: &str,
    uuid_hex: &str,
    ram_mb: u32,
    width: Option<u32>,
    height: Option<u32>,
) -> Vec<String> {
    let cp_joined = classpath
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(";");

    let mut features = HashMap::new();
    let has_res = width.is_some() && height.is_some();
    features.insert("has_custom_resolution".to_string(), has_res);
    features.insert("is_demo_user".to_string(), false);
    features.insert("has_quick_plays_support".to_string(), false);

    let mut vars = HashMap::new();
    vars.insert("auth_player_name".to_string(), username.to_string());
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
    vars.insert("auth_uuid".to_string(), uuid_hex.to_string());
    vars.insert("auth_access_token".to_string(), "0".to_string());
    vars.insert("clientid".to_string(), "0".to_string());
    vars.insert("auth_xuid".to_string(), "0".to_string());
    vars.insert("user_type".to_string(), "legacy".to_string());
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
    vars.insert("classpath_separator".to_string(), ";".to_string());
    vars.insert(
        "library_directory".to_string(),
        mc_dir.join("libraries").to_string_lossy().to_string(),
    );
    vars.insert("user_properties".to_string(), "{}".to_string());
    if let (Some(w), Some(h)) = (width, height) {
        vars.insert("resolution_width".to_string(), w.to_string());
        vars.insert("resolution_height".to_string(), h.to_string());
    }

    let clamped_ram = ram_mb.clamp(512, 32768);
    let mut args = vec![
        format!("-Xms{}M", clamped_ram.min(512)),
        format!("-Xmx{}M", clamped_ram),
    ];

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

    args
}

pub async fn launch_vanilla_game(
    app: AppHandle,
    state: Arc<Mutex<HashMap<String, ActiveGameEntry>>>,
    req: LaunchVanillaRequest,
) -> Result<LaunchStartedResponse, String> {
    validate_version_id(&req.version_id)?;
    let username = ensure_launch_account_allowed(&req.account)?;
    let uuid_hex = compute_offline_uuid(&username);

    let mc_dir = resolve_sandbox_mc_dir();
    if !mc_dir.exists() {
        return Err(format!(
            "No existe la carpeta sandbox: {}. Fase 1A nunca toca .minecraft original.",
            mc_dir.display()
        ));
    }

    let run_id = uuid::Uuid::new_v4().as_simple().to_string();
    emit_state(
        &app,
        &run_id,
        &req.version_id,
        "preparing",
        None,
        format!("Preparando Minecraft Vanilla {}...", req.version_id),
    );
    emit_log(
        &app,
        &run_id,
        &req.version_id,
        "system",
        format!(
            "Iniciando preparación Vanilla {} en sandbox {}",
            req.version_id,
            mc_dir.display()
        ),
    );

    let (instance_folder, game_dir) = ensure_vanilla_instance_dir(
        &mc_dir,
        &req.version_id,
        req.instance_folder.as_deref(),
    )?;

    let prepared = match prepare_vanilla_files(&app, &mc_dir, &run_id, &req.version_id).await {
        Ok(p) => p,
        Err(err) => {
            emit_log(&app, &run_id, &req.version_id, "stderr", &err);
            emit_state(&app, &run_id, &req.version_id, "error", None, &err);
            return Err(err);
        }
    };

    let required_java = prepared
        .version_meta
        .java_version
        .as_ref()
        .map(|j| j.major_version)
        .unwrap_or(8);

    let java_console_path = if let Some(custom) = &req.custom_java_path {
        let p = PathBuf::from(custom.trim());
        if !p.is_file() {
            let err = format!("Ruta de Java personalizada inválida: {}", p.display());
            emit_state(&app, &run_id, &req.version_id, "error", None, &err);
            return Err(err);
        }
        p.to_string_lossy().to_string()
    } else {
        let detected = tokio::task::spawn_blocking({
            let sandbox = mc_dir.clone();
            move || detect_installed_javas(Some(&sandbox))
        })
        .await
        .map_err(|e| format!("Error escaneando Java: {e}"))?;

        let report = check_java_compatibility(required_java, &detected);
        if !report.compatible {
            emit_log(&app, &run_id, &req.version_id, "stderr", &report.message);
            emit_state(&app, &run_id, &req.version_id, "error", None, &report.message);
            return Err(report.message);
        }
        report
            .selected
            .map(|r| r.console_path)
            .ok_or_else(|| "No se encontró binario java.exe compatible.".to_string())?
    };

    let launch_args = build_vanilla_command_args(
        &prepared.version_meta,
        &mc_dir,
        &game_dir,
        &prepared.natives_dir,
        &prepared.classpath,
        prepared.logging_xml_path.as_deref(),
        &prepared.asset_index_id,
        &username,
        &uuid_hex,
        req.ram_mb,
        req.width,
        req.height,
    );

    emit_log(
        &app,
        &run_id,
        &req.version_id,
        "system",
        format!(
            "Lanzando {} (Java {}, RAM {} MB, jugador {} [offline dev])",
            req.version_id, required_java, req.ram_mb, username
        ),
    );

    let mut cmd = Command::new(&java_console_path);
    cmd.args(&launch_args)
        .current_dir(&game_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());

    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd.spawn().map_err(|e| {
        let msg = format!("No se pudo iniciar proceso Java ({java_console_path}): {e}");
        emit_state(&app, &run_id, &req.version_id, "error", None, &msg);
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
                version_id: req.version_id.clone(),
                pid,
                kill_tx: Some(kill_tx),
            },
        );
    }

    emit_state(
        &app,
        &run_id,
        &req.version_id,
        "running",
        None,
        format!("Minecraft {} ejecutándose (PID {pid})", req.version_id),
    );

    if let Some(out) = stdout {
        let app_clone = app.clone();
        let rid = run_id.clone();
        let vid = req.version_id.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(out).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                emit_log(&app_clone, &rid, &vid, "stdout", line);
            }
        });
    }

    if let Some(err) = stderr {
        let app_clone = app.clone();
        let rid = run_id.clone();
        let vid = req.version_id.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(err).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                emit_log(&app_clone, &rid, &vid, "stderr", line);
            }
        });
    }

    let app_wait = app.clone();
    let state_wait = state.clone();
    let rid_wait = run_id.clone();
    let vid_wait = req.version_id.clone();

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

        {
            let mut guard = state_wait.lock().await;
            guard.remove(&rid_wait);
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
        version_id: req.version_id,
        instance_folder,
        game_dir: game_dir.to_string_lossy().replace('\\', "/"),
        java_path: java_console_path,
        downloaded_count: prepared.downloaded_count,
        cached_count: prepared.cached_count,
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
    fn release_build_blocks_unverified_offline_launch() {
        assert!(validate_offline_policy(true, false).is_err());
        assert!(validate_offline_policy(false, false).is_ok());
        assert!(validate_offline_policy(true, true).is_ok());
    }

    #[test]
    fn runtime_account_gate_matches_compile_profile() {
        let acc = LaunchAccount::Offline {
            username: "NebulaTester".to_string(),
        };
        let res = ensure_launch_account_allowed(&acc);
        if cfg!(debug_assertions) {
            assert!(res.is_ok());
        } else {
            assert!(res.is_err());
        }
    }

    #[test]
    fn validates_offline_usernames() {
        assert!(validate_offline_username("Fondue_ETC").is_ok());
        assert!(validate_offline_username("").is_err());
        assert!(validate_offline_username("NameTooLong1234567").is_err());
        assert!(validate_offline_username("bad name!").is_err());
    }
}
