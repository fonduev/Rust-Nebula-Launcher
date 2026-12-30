use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{watch, Mutex};

pub const DISCORD_CLIENT_ID: &str = "1492726711752851466";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordRpcActivity {
    pub details: String,
    pub state: String,
    pub large_image: String,
    pub large_text: String,
    pub small_image: String,
    pub small_text: String,
    pub start_timestamp_sec: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordRpcStatus {
    pub enabled: bool,
    pub connected: bool,
    pub client_id: String,
    pub current_details: String,
}

#[derive(Clone)]
pub struct DiscordRpcManager {
    state_tx: watch::Sender<Option<DiscordRpcActivity>>,
    enabled: Arc<Mutex<bool>>,
    connected: Arc<Mutex<bool>>,
    launcher_start_sec: u64,
}

fn now_sec() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn build_idle_activity(start_sec: u64) -> DiscordRpcActivity {
    DiscordRpcActivity {
        details: "En el menú principal".to_string(),
        state: format!("Nebula Launcher v{}", env!("CARGO_PKG_VERSION")),
        large_image: "launcher_logo".to_string(),
        large_text: "Nebula Launcher".to_string(),
        small_image: "mc_logo".to_string(),
        small_text: "Minecraft".to_string(),
        start_timestamp_sec: start_sec,
    }
}

pub fn build_playing_activity(
    mc_version: &str,
    loader: &str,
    instance_name: Option<&str>,
    start_sec: u64,
) -> DiscordRpcActivity {
    let loader_label = match loader.to_lowercase().as_str() {
        "fabric" => "Fabric",
        "quilt" => "Quilt",
        "forge" => "Forge",
        "neoforge" => "NeoForge",
        "optifine" => "OptiFine",
        _ => "Vanilla",
    };

    let details = match instance_name {
        Some(name) if !name.trim().is_empty() => format!("{name} ({mc_version} {loader_label})"),
        _ => format!("Minecraft {mc_version} ({loader_label})"),
    };

    DiscordRpcActivity {
        details,
        state: "Jugando en Minecraft".to_string(),
        large_image: "mc_logo".to_string(),
        large_text: format!("Minecraft {mc_version}"),
        small_image: "launcher_logo".to_string(),
        small_text: "Nebula Launcher".to_string(),
        start_timestamp_sec: start_sec,
    }
}

pub fn encode_ipc_frame(opcode: u32, payload_json: &str) -> Vec<u8> {
    let bytes = payload_json.as_bytes();
    let mut out = Vec::with_capacity(8 + bytes.len());
    out.extend_from_slice(&opcode.to_le_bytes());
    out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(bytes);
    out
}

impl DiscordRpcManager {
    pub fn spawn(initial_enabled: bool) -> Self {
        let start_sec = now_sec();
        let initial_activity = if initial_enabled {
            Some(build_idle_activity(start_sec))
        } else {
            None
        };
        let (state_tx, mut state_rx) = watch::channel(initial_activity);
        let enabled = Arc::new(Mutex::new(initial_enabled));
        let connected = Arc::new(Mutex::new(false));

        let enabled_bg = enabled.clone();
        let connected_bg = connected.clone();

        tokio::spawn(async move {
            loop {
                let is_on = *enabled_bg.lock().await;
                if !is_on {
                    *connected_bg.lock().await = false;
                    let _ = state_rx.changed().await;
                    continue;
                }

                match connect_any_discord_pipe().await {
                    Ok(mut pipe) => {
                        let handshake = serde_json::json!({
                            "v": 1,
                            "client_id": DISCORD_CLIENT_ID
                        })
                        .to_string();
                        if write_frame(&mut pipe, 0, &handshake).await.is_ok()
                            && read_frame_drain(&mut pipe).await.is_ok()
                        {
                            *connected_bg.lock().await = true;

                            loop {
                                let act_opt = state_rx.borrow_and_update().clone();
                                if let Some(act) = act_opt {
                                    let frame_json = build_set_activity_json(&act);
                                    if write_frame(&mut pipe, 1, &frame_json).await.is_err()
                                        || read_frame_drain(&mut pipe).await.is_err()
                                    {
                                        break;
                                    }
                                } else {
                                    let clear_json = build_clear_activity_json();
                                    let _ = write_frame(&mut pipe, 1, &clear_json).await;
                                }

                                if state_rx.changed().await.is_err() {
                                    return;
                                }
                            }
                        }
                        *connected_bg.lock().await = false;
                    }
                    Err(_) => {
                        *connected_bg.lock().await = false;
                    }
                }

                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_secs(30)) => {}
                    changed = state_rx.changed() => {
                        if changed.is_err() {
                            return;
                        }
                    }
                }
            }

        });

        Self {
            state_tx,
            enabled,
            connected,
            launcher_start_sec: start_sec,
        }
    }

    pub async fn set_enabled(&self, on: bool) {
        *self.enabled.lock().await = on;
        if on {
            let _ = self
                .state_tx
                .send(Some(build_idle_activity(self.launcher_start_sec)));
        } else {
            let _ = self.state_tx.send(None);
        }
    }

    pub async fn set_idle(&self) {
        if *self.enabled.lock().await {
            let _ = self
                .state_tx
                .send(Some(build_idle_activity(self.launcher_start_sec)));
        }
    }

    pub async fn set_playing(&self, mc_version: &str, loader: &str, instance_name: Option<&str>) {
        if *self.enabled.lock().await {
            let _ = self.state_tx.send(Some(build_playing_activity(
                mc_version,
                loader,
                instance_name,
                now_sec(),
            )));
        }
    }

    pub async fn status(&self) -> DiscordRpcStatus {
        let on = *self.enabled.lock().await;
        let conn = *self.connected.lock().await;
        let details = self
            .state_tx
            .borrow()
            .as_ref()
            .map(|a| a.details.clone())
            .unwrap_or_else(|| "Desactivado".to_string());
        DiscordRpcStatus {
            enabled: on,
            connected: conn,
            client_id: DISCORD_CLIENT_ID.to_string(),
            current_details: details,
        }
    }
}

fn build_set_activity_json(act: &DiscordRpcActivity) -> String {
    let pid = std::process::id();
    let nonce = uuid::Uuid::new_v4().to_string();
    serde_json::json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": {
                "details": act.details,
                "state": act.state,
                "timestamps": {
                    "start": act.start_timestamp_sec
                },
                "assets": {
                    "large_image": act.large_image,
                    "large_text": act.large_text,
                    "small_image": act.small_image,
                    "small_text": act.small_text
                },
                "buttons": [
                    { "label": "Nebula Launcher", "url": "https://nebuladevstudios.com/" }
                ]
            }
        },
        "nonce": nonce
    })
    .to_string()
}

fn build_clear_activity_json() -> String {
    let pid = std::process::id();
    let nonce = uuid::Uuid::new_v4().to_string();
    serde_json::json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": serde_json::Value::Null
        },
        "nonce": nonce
    })
    .to_string()
}

#[cfg(windows)]
async fn connect_any_discord_pipe(
) -> Result<tokio::net::windows::named_pipe::NamedPipeClient, String> {
    use tokio::net::windows::named_pipe::ClientOptions;

    for i in 0..10 {
        let pipe_name = format!(r"\\.\pipe\discord-ipc-{i}");
        if let Ok(client) = ClientOptions::new().open(&pipe_name) {
            return Ok(client);
        }
    }
    Err("Discord IPC no encontrado.".to_string())
}

#[cfg(target_os = "linux")]
async fn connect_any_discord_pipe() -> Result<tokio::net::UnixStream, String> {
    let root = dirs::runtime_dir().ok_or("No hay sesión de escritorio")?;
    for base in [root.clone(), root.join("app/com.discordapp.Discord"), root.join("snap.discord")] {
        for i in 0..10 {
            if let Ok(socket) = tokio::net::UnixStream::connect(base.join(format!("discord-ipc-{i}"))).await {
                return Ok(socket);
            }
        }
    }
    Err("Discord no está abierto.".into())
}

async fn write_frame(
    pipe: &mut (impl tokio::io::AsyncWrite + Unpin),
    opcode: u32,
    payload: &str,
) -> Result<(), String> {
    let frame = encode_ipc_frame(opcode, payload);
    pipe.write_all(&frame)
        .await
        .map_err(|e| format!("Error escribiendo frame Discord IPC: {e}"))?;
    pipe.flush()
        .await
        .map_err(|e| format!("Error haciendo flush Discord IPC: {e}"))
}

async fn read_frame_drain(
    pipe: &mut (impl tokio::io::AsyncRead + Unpin),
) -> Result<(), String> {
    let mut header = [0u8; 8];
    tokio::time::timeout(Duration::from_secs(4), pipe.read_exact(&mut header))
        .await
        .map_err(|_| "Timeout leyendo respuesta Discord IPC".to_string())?
        .map_err(|e| format!("Error leyendo cabecera Discord IPC: {e}"))?;
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if len > 0 && len < 262_144 {
        let mut body = vec![0u8; len];
        let _ = pipe.read_exact(&mut body).await;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_discord_ipc_frame_with_little_endian_header() {
        let payload = r#"{"v":1,"client_id":"1492726711752851466"}"#;
        let frame = encode_ipc_frame(0, payload);
        assert_eq!(&frame[0..4], &0u32.to_le_bytes());
        assert_eq!(&frame[4..8], &(payload.len() as u32).to_le_bytes());
        assert_eq!(&frame[8..], payload.as_bytes());
    }

    #[test]
    fn formats_playing_activity_for_vanilla_and_modded_loaders() {
        let f = build_playing_activity("1.21.11", "fabric", Some("Motion Studio"), 100);
        assert!(f.details.contains("Fabric"));
        assert!(f.details.contains("1.21.11"));

        let q = build_playing_activity("1.20.1", "quilt", None, 100);
        assert_eq!(q.details, "Minecraft 1.20.1 (Quilt)");
    }
}
