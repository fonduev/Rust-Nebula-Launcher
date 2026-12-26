use crate::core::nbt::{decode_nbt_root, NbtTag};
use crate::core::validate_instance_folder;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

const SLP_TIMEOUT: Duration = Duration::from_secs(5);
const DEFAULT_MC_PORT: u16 = 25565;
const MAX_SLP_PACKET_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedServerEntry {
    pub name: String,
    pub ip: String,
    pub accept_textures: Option<bool>,
    pub icon_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerPingResult {
    pub ip: String,
    pub host: String,
    pub port: u16,
    pub online: bool,
    pub latency_ms: Option<u64>,
    pub version_name: Option<String>,
    pub protocol: Option<i64>,
    pub players_online: Option<i64>,
    pub players_max: Option<i64>,
    pub motd: Option<String>,
    pub favicon: Option<String>,
    pub error: Option<String>,
}

pub fn parse_servers_dat(raw_bytes: &[u8]) -> Result<Vec<SavedServerEntry>, String> {
    let root = decode_nbt_root(raw_bytes)?;
    let NbtTag::Compound(map) = root else {
        return Err("servers.dat inválido: raíz no es Compound.".to_string());
    };
    let Some(NbtTag::List(items)) = map.get("servers") else {
        return Ok(Vec::new());
    };
    let mut out = Vec::new();
    for item in items {
        let NbtTag::Compound(entry) = item else {
            continue;
        };
        let ip = match entry.get("ip") {
            Some(NbtTag::String(s)) if !s.trim().is_empty() => s.trim().to_string(),
            _ => continue,
        };
        let name = match entry.get("name") {
            Some(NbtTag::String(s)) if !s.trim().is_empty() => s.trim().to_string(),
            _ => ip.clone(),
        };
        let accept_textures = match entry.get("acceptTextures") {
            Some(NbtTag::Byte(v)) => Some(*v != 0),
            _ => None,
        };
        let icon_data_url = match entry.get("icon") {
            Some(NbtTag::String(s)) if !s.trim().is_empty() => {
                let clean = s.trim();
                if clean.starts_with("data:image/") {
                    Some(clean.to_string())
                } else {
                    Some(format!("data:image/png;base64,{clean}"))
                }
            }
            _ => None,
        };
        out.push(SavedServerEntry {
            name,
            ip,
            accept_textures,
            icon_data_url,
        });
    }
    Ok(out)
}

pub fn list_instance_servers(
    mc_dir: &Path,
    instance_folder: &str,
) -> Result<Vec<SavedServerEntry>, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let path = mc_dir.join("instances").join(&safe_inst).join("servers.dat");
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let bytes = std::fs::read(&path).map_err(|e| format!("Error leyendo servers.dat: {e}"))?;
    parse_servers_dat(&bytes)
}

pub fn split_host_port(addr: &str) -> Result<(String, u16), String> {
    let trimmed = addr.trim();
    if trimmed.is_empty() {
        return Err("Dirección de servidor vacía.".to_string());
    }
    if let Some(rest) = trimmed.strip_prefix('[') {
        let Some(end) = rest.find(']') else {
            return Err(format!("Dirección IPv6 inválida: '{addr}'"));
        };
        let host = rest[..end].to_string();
        let after = &rest[end + 1..];
        let port = if let Some(p) = after.strip_prefix(':') {
            p.parse::<u16>()
                .map_err(|_| format!("Puerto inválido en '{addr}'"))?
        } else {
            DEFAULT_MC_PORT
        };
        return Ok((host, port));
    }
    if let Some((h, p)) = trimmed.rsplit_once(':') {
        if !h.contains(':') {
            let port = p
                .parse::<u16>()
                .map_err(|_| format!("Puerto inválido en '{addr}'"))?;
            return Ok((h.trim().to_string(), port));
        }
    }
    Ok((trimmed.to_string(), DEFAULT_MC_PORT))
}

fn encode_varint(mut val: u32, out: &mut Vec<u8>) {
    loop {
        if (val & !0x7F) == 0 {
            out.push(val as u8);
            return;
        }
        out.push(((val & 0x7F) | 0x80) as u8);
        val >>= 7;
    }
}

async fn read_varint(stream: &mut TcpStream) -> Result<u32, String> {
    let mut num_read = 0u32;
    let mut result = 0u32;
    loop {
        let mut buf = [0u8; 1];
        stream
            .read_exact(&mut buf)
            .await
            .map_err(|e| format!("Error leyendo VarInt SLP: {e}"))?;
        let byte = buf[0];
        let value = (byte & 0x7F) as u32;
        result |= value << (7 * num_read);
        num_read += 1;
        if num_read > 5 {
            return Err("VarInt SLP demasiado grande.".to_string());
        }
        if (byte & 0x80) == 0 {
            return Ok(result);
        }
    }
}

fn extract_motd_text(val: &serde_json::Value) -> Option<String> {
    match val {
        serde_json::Value::String(s) => Some(s.trim().to_string()),
        serde_json::Value::Object(map) => {
            let mut buf = String::new();
            if let Some(t) = map.get("text").and_then(|v| v.as_str()) {
                buf.push_str(t);
            }
            if let Some(extras) = map.get("extra").and_then(|v| v.as_array()) {
                for item in extras {
                    if let Some(part) = extract_motd_text(item) {
                        buf.push_str(&part);
                    }
                }
            }
            let cleaned = buf.trim().to_string();
            if cleaned.is_empty() {
                None
            } else {
                Some(cleaned)
            }
        }
        _ => None,
    }
}

pub async fn ping_server_slp(addr: &str) -> ServerPingResult {
    let (host, port) = match split_host_port(addr) {
        Ok(hp) => hp,
        Err(err) => {
            return ServerPingResult {
                ip: addr.to_string(),
                host: addr.to_string(),
                port: DEFAULT_MC_PORT,
                online: false,
                latency_ms: None,
                version_name: None,
                protocol: None,
                players_online: None,
                players_max: None,
                motd: None,
                favicon: None,
                error: Some(err),
            }
        }
    };

    let host_clone = host.clone();
    let res = tokio::time::timeout(SLP_TIMEOUT, async move {
        let t0 = Instant::now();
        let mut stream = TcpStream::connect((host_clone.as_str(), port))
            .await
            .map_err(|e| format!("No se pudo conectar a {host_clone}:{port}: {e}"))?;
        let latency_ms = t0.elapsed().as_millis() as u64;

        // Handshake packet (ID=0x00, protocol=767 (1.21.1), host, port, next_state=1 status)
        let mut payload = Vec::new();
        encode_varint(0x00, &mut payload);
        encode_varint(767, &mut payload);
        encode_varint(host_clone.len() as u32, &mut payload);
        payload.extend_from_slice(host_clone.as_bytes());
        payload.extend_from_slice(&port.to_be_bytes());
        encode_varint(1, &mut payload);

        let mut packet = Vec::new();
        encode_varint(payload.len() as u32, &mut packet);
        packet.extend_from_slice(&payload);
        // Status Request packet: len=1, id=0x00
        packet.extend_from_slice(&[0x01, 0x00]);
        stream
            .write_all(&packet)
            .await
            .map_err(|e| format!("Error enviando handshake SLP: {e}"))?;

        let packet_len = read_varint(&mut stream).await? as usize;
        if packet_len == 0 || packet_len > MAX_SLP_PACKET_BYTES {
            return Err(format!("Tamaño de paquete SLP inválido: {packet_len}"));
        }
        let mut packet_buf = vec![0u8; packet_len];
        stream
            .read_exact(&mut packet_buf)
            .await
            .map_err(|e| format!("Error leyendo respuesta SLP: {e}"))?;

        // Parse packet ID (varint) + JSON length (varint)
        let mut idx = 0usize;
        let read_mem_varint = |data: &[u8], pos: &mut usize| -> Result<u32, String> {
            let mut shift = 0u32;
            let mut out = 0u32;
            loop {
                let b = *data
                    .get(*pos)
                    .ok_or_else(|| "Paquete SLP truncado.".to_string())?;
                *pos += 1;
                out |= ((b & 0x7F) as u32) << shift;
                if (b & 0x80) == 0 {
                    return Ok(out);
                }
                shift += 7;
                if shift > 28 {
                    return Err("VarInt inválido en respuesta SLP.".to_string());
                }
            }
        };

        let pkt_id = read_mem_varint(&packet_buf, &mut idx)?;
        if pkt_id != 0x00 {
            return Err(format!("ID de paquete SLP inesperado: {pkt_id}"));
        }
        let json_len = read_mem_varint(&packet_buf, &mut idx)? as usize;
        let json_slice = packet_buf
            .get(idx..idx + json_len)
            .ok_or_else(|| "JSON SLP truncado.".to_string())?;
        let val: serde_json::Value = serde_json::from_slice(json_slice)
            .map_err(|e| format!("JSON SLP inválido: {e}"))?;

        Ok::<_, String>((latency_ms, val))
    })
    .await;

    match res {
        Ok(Ok((latency_ms, val))) => ServerPingResult {
            ip: addr.to_string(),
            host,
            port,
            online: true,
            latency_ms: Some(latency_ms),
            version_name: val
                .pointer("/version/name")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            protocol: val.pointer("/version/protocol").and_then(|v| v.as_i64()),
            players_online: val.pointer("/players/online").and_then(|v| v.as_i64()),
            players_max: val.pointer("/players/max").and_then(|v| v.as_i64()),
            motd: val.get("description").and_then(extract_motd_text),
            favicon: val
                .get("favicon")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            error: None,
        },
        Ok(Err(err)) => ServerPingResult {
            ip: addr.to_string(),
            host,
            port,
            online: false,
            latency_ms: None,
            version_name: None,
            protocol: None,
            players_online: None,
            players_max: None,
            motd: None,
            favicon: None,
            error: Some(err),
        },
        Err(_) => ServerPingResult {
            ip: addr.to_string(),
            host,
            port,
            online: false,
            latency_ms: None,
            version_name: None,
            protocol: None,
            players_online: None,
            players_max: None,
            motd: None,
            favicon: None,
            error: Some("Tiempo de espera agotado (5s).".to_string()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    fn write_nbt_str(out: &mut Vec<u8>, s: &str) {
        out.extend_from_slice(&(s.len() as u16).to_be_bytes());
        out.extend_from_slice(s.as_bytes());
    }

    fn build_sample_servers_dat() -> Vec<u8> {
        let mut raw = Vec::new();
        raw.push(10); // root compound
        write_nbt_str(&mut raw, "");

        raw.push(9); // List "servers"
        write_nbt_str(&mut raw, "servers");
        raw.push(10); // elem type Compound
        raw.extend_from_slice(&1i32.to_be_bytes());

        raw.push(8);
        write_nbt_str(&mut raw, "name");
        write_nbt_str(&mut raw, "Nebula Test Server");

        raw.push(8);
        write_nbt_str(&mut raw, "ip");
        write_nbt_str(&mut raw, "play.example.org:25566");

        raw.push(1);
        write_nbt_str(&mut raw, "acceptTextures");
        raw.push(1);

        raw.push(8);
        write_nbt_str(&mut raw, "icon");
        write_nbt_str(&mut raw, "iVBORw0KGgo=");

        raw.push(0); // end entry
        raw.push(0); // end root
        raw
    }

    #[test]
    fn parses_uncompressed_servers_dat_nbt() {
        let data = build_sample_servers_dat();
        let list = parse_servers_dat(&data).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "Nebula Test Server");
        assert_eq!(list[0].ip, "play.example.org:25566");
        assert_eq!(list[0].accept_textures, Some(true));
        assert_eq!(
            list[0].icon_data_url.as_deref(),
            Some("data:image/png;base64,iVBORw0KGgo=")
        );
    }

    #[test]
    fn slp_ping_works_against_local_mock_tcp_server() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let addr = listener.local_addr().unwrap();

            tokio::spawn(async move {
                let (mut sock, _) = listener.accept().await.unwrap();
                let hs_len = read_varint(&mut sock).await.unwrap() as usize;
                let mut hs = vec![0u8; hs_len];
                sock.read_exact(&mut hs).await.unwrap();
                let req_len = read_varint(&mut sock).await.unwrap() as usize;
                let mut req = vec![0u8; req_len];
                sock.read_exact(&mut req).await.unwrap();

                let json = br#"{"version":{"name":"1.21.1","protocol":767},"players":{"max":100,"online":42},"description":{"text":"Hola ","extra":[{"text":"Galaxia"}]}}"#;
                let mut body = Vec::new();
                encode_varint(0x00, &mut body);
                encode_varint(json.len() as u32, &mut body);
                body.extend_from_slice(json);

                let mut pkt = Vec::new();
                encode_varint(body.len() as u32, &mut pkt);
                pkt.extend_from_slice(&body);
                sock.write_all(&pkt).await.unwrap();
            });

            let res = ping_server_slp(&format!("127.0.0.1:{}", addr.port())).await;
            assert!(res.online, "error={:?}", res.error);
            assert_eq!(res.version_name.as_deref(), Some("1.21.1"));
            assert_eq!(res.protocol, Some(767));
            assert_eq!(res.players_online, Some(42));
            assert_eq!(res.players_max, Some(100));
            assert_eq!(res.motd.as_deref(), Some("Hola Galaxia"));
            assert!(res.latency_ms.is_some());
        });
    }

    #[test]
    #[ignore = "Depende de red externa / proxy"]
    fn slp_ping_against_public_server() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        let res = rt.block_on(ping_server_slp("mc.hypixel.net:25565"));
        println!("PUBLIC_SLP={res:?}");
        assert!(res.online, "error={:?}", res.error);
    }
}
