use crate::core::nbt::{decode_nbt_root, encode_nbt_root, NbtTag};
use crate::core::validate_instance_folder;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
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
    #[serde(default)]
    pub accept_textures: Option<bool>,
    #[serde(default)]
    pub hidden: Option<bool>,
    #[serde(default)]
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
        let hidden = match entry.get("hidden") {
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
            hidden,
            icon_data_url,
        });
    }
    Ok(out)
}

fn strip_data_url_prefix(icon: &str) -> &str {
    let trimmed = icon.trim();
    if let Some((_, rest)) = trimmed.split_once(";base64,") {
        rest.trim()
    } else {
        trimmed
    }
}

pub fn validate_server_fields(name: &str, ip: &str) -> Result<(String, String), String> {
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Err("El nombre del servidor no puede estar vacío.".to_string());
    }
    if clean_name.len() > 128 || clean_name.contains('\0') {
        return Err("El nombre del servidor es inválido o demasiado largo.".to_string());
    }
    let clean_ip = ip.trim();
    if clean_ip.is_empty() {
        return Err("La dirección IP/dominio del servidor no puede estar vacía.".to_string());
    }
    if clean_ip.starts_with('-') || clean_ip.contains('\0') || clean_ip.chars().any(|c| c.is_whitespace()) {
        return Err(format!("Dirección de servidor inválida: '{ip}'"));
    }
    let (host, _port) = split_host_port(clean_ip)?;
    if host.is_empty() || host.starts_with('-') {
        return Err(format!("Host de servidor inválido: '{ip}'"));
    }
    Ok((clean_name.to_string(), clean_ip.to_string()))
}

fn load_raw_servers_nbt(path: &Path) -> Result<(HashMap<String, NbtTag>, Vec<HashMap<String, NbtTag>>), String> {
    if !path.is_file() {
        return Ok((HashMap::new(), Vec::new()));
    }
    let bytes = fs::read(path).map_err(|e| format!("Error leyendo servers.dat: {e}"))?;
    let root = decode_nbt_root(&bytes)?;
    let NbtTag::Compound(mut map) = root else {
        return Err("servers.dat inválido: raíz no es Compound.".to_string());
    };
    let mut entries = Vec::new();
    if let Some(NbtTag::List(items)) = map.remove("servers") {
        for item in items {
            if let NbtTag::Compound(c) = item {
                entries.push(c);
            }
        }
    }
    Ok((map, entries))
}

fn entry_compound_to_saved(entry: &HashMap<String, NbtTag>) -> Option<SavedServerEntry> {
    let ip = match entry.get("ip") {
        Some(NbtTag::String(s)) if !s.trim().is_empty() => s.trim().to_string(),
        _ => return None,
    };
    let name = match entry.get("name") {
        Some(NbtTag::String(s)) if !s.trim().is_empty() => s.trim().to_string(),
        _ => ip.clone(),
    };
    let accept_textures = match entry.get("acceptTextures") {
        Some(NbtTag::Byte(v)) => Some(*v != 0),
        _ => None,
    };
    let hidden = match entry.get("hidden") {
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
    Some(SavedServerEntry {
        name,
        ip,
        accept_textures,
        hidden,
        icon_data_url,
    })
}

fn write_raw_servers_nbt_atomic(
    path: &Path,
    mut root_map: HashMap<String, NbtTag>,
    entries: Vec<HashMap<String, NbtTag>>,
) -> Result<Vec<SavedServerEntry>, String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo crear carpeta de instancia: {e}"))?;
    }
    let list: Vec<NbtTag> = entries.iter().cloned().map(NbtTag::Compound).collect();
    root_map.insert("servers".to_string(), NbtTag::List(list));
    let encoded = encode_nbt_root("", &NbtTag::Compound(root_map))?;

    // Backup .bak antes de sobrescribir un servers.dat existente
    if path.is_file() {
        let bak_path = path.with_extension("dat.bak");
        fs::copy(path, &bak_path)
            .map_err(|e| format!("No se pudo crear backup {}: {e}", bak_path.display()))?;
    }

    // Escritura atómica (.tmp + sync_all + rename)
    let tmp_path = path.with_extension("dat.tmp");
    {
        let mut f = fs::File::create(&tmp_path)
            .map_err(|e| format!("Error creando archivo temporal {}: {e}", tmp_path.display()))?;
        f.write_all(&encoded)
            .map_err(|e| format!("Error escribiendo {}: {e}", tmp_path.display()))?;
        let _ = f.sync_all();
    }
    if path.exists() {
        fs::remove_file(path)
            .map_err(|e| format!("No se pudo reemplazar {}: {e}", path.display()))?;
    }
    fs::rename(&tmp_path, path)
        .map_err(|e| format!("Error moviendo {} a {}: {e}", tmp_path.display(), path.display()))?;

    Ok(entries.iter().filter_map(entry_compound_to_saved).collect())
}

pub fn save_instance_servers(
    mc_dir: &Path,
    instance_folder: &str,
    servers: &[SavedServerEntry],
) -> Result<Vec<SavedServerEntry>, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let path = mc_dir.join("instances").join(&safe_inst).join("servers.dat");
    let (root_map, existing_entries) = load_raw_servers_nbt(&path)?;

    let mut next_entries = Vec::with_capacity(servers.len());
    for srv in servers {
        let (clean_name, clean_ip) = validate_server_fields(&srv.name, &srv.ip)?;
        // Si ya existía una entrada con la misma IP, conserva sus campos desconocidos (p. ej. icon/hidden/tags de mods)
        let mut entry = existing_entries
            .iter()
            .find(|e| matches!(e.get("ip"), Some(NbtTag::String(s)) if s.trim().eq_ignore_ascii_case(&clean_ip)))
            .cloned()
            .unwrap_or_default();

        entry.insert("name".to_string(), NbtTag::String(clean_name));
        entry.insert("ip".to_string(), NbtTag::String(clean_ip));
        match srv.accept_textures {
            Some(val) => {
                entry.insert("acceptTextures".to_string(), NbtTag::Byte(if val { 1 } else { 0 }));
            }
            None => {
                entry.remove("acceptTextures");
            }
        }
        if let Some(h) = srv.hidden {
            entry.insert("hidden".to_string(), NbtTag::Byte(if h { 1 } else { 0 }));
        }
        if let Some(ref icon_url) = srv.icon_data_url {
            let raw_b64 = strip_data_url_prefix(icon_url);
            if !raw_b64.is_empty() {
                entry.insert("icon".to_string(), NbtTag::String(raw_b64.to_string()));
            }
        }
        next_entries.push(entry);
    }

    write_raw_servers_nbt_atomic(&path, root_map, next_entries)
}

pub fn add_instance_server(
    mc_dir: &Path,
    instance_folder: &str,
    name: &str,
    ip: &str,
    accept_textures: Option<bool>,
) -> Result<Vec<SavedServerEntry>, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let (clean_name, clean_ip) = validate_server_fields(name, ip)?;
    let path = mc_dir.join("instances").join(&safe_inst).join("servers.dat");
    let (root_map, mut entries) = load_raw_servers_nbt(&path)?;

    let mut entry = HashMap::new();
    entry.insert("name".to_string(), NbtTag::String(clean_name));
    entry.insert("ip".to_string(), NbtTag::String(clean_ip));
    if let Some(val) = accept_textures {
        entry.insert("acceptTextures".to_string(), NbtTag::Byte(if val { 1 } else { 0 }));
    }
    entries.push(entry);
    write_raw_servers_nbt_atomic(&path, root_map, entries)
}

pub fn update_instance_server(
    mc_dir: &Path,
    instance_folder: &str,
    index: usize,
    name: &str,
    ip: &str,
    accept_textures: Option<bool>,
) -> Result<Vec<SavedServerEntry>, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let (clean_name, clean_ip) = validate_server_fields(name, ip)?;
    let path = mc_dir.join("instances").join(&safe_inst).join("servers.dat");
    let (root_map, mut entries) = load_raw_servers_nbt(&path)?;
    let Some(entry) = entries.get_mut(index) else {
        return Err(format!("Índice de servidor fuera de rango: {index}."));
    };
    entry.insert("name".to_string(), NbtTag::String(clean_name));
    entry.insert("ip".to_string(), NbtTag::String(clean_ip));
    match accept_textures {
        Some(val) => {
            entry.insert("acceptTextures".to_string(), NbtTag::Byte(if val { 1 } else { 0 }));
        }
        None => {
            entry.remove("acceptTextures");
        }
    }
    write_raw_servers_nbt_atomic(&path, root_map, entries)
}

pub fn delete_instance_server(
    mc_dir: &Path,
    instance_folder: &str,
    index: usize,
) -> Result<Vec<SavedServerEntry>, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let path = mc_dir.join("instances").join(&safe_inst).join("servers.dat");
    let (root_map, mut entries) = load_raw_servers_nbt(&path)?;
    if index >= entries.len() {
        return Err(format!("Índice de servidor fuera de rango: {index}."));
    }
    entries.remove(index);
    write_raw_servers_nbt_atomic(&path, root_map, entries)
}

pub fn reorder_instance_servers(
    mc_dir: &Path,
    instance_folder: &str,
    from_index: usize,
    to_index: usize,
) -> Result<Vec<SavedServerEntry>, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let path = mc_dir.join("instances").join(&safe_inst).join("servers.dat");
    let (root_map, mut entries) = load_raw_servers_nbt(&path)?;
    if from_index >= entries.len() || to_index >= entries.len() {
        return Err(format!(
            "Índices de reordenamiento fuera de rango: {from_index} -> {to_index}."
        ));
    }
    if from_index != to_index {
        let moved = entries.remove(from_index);
        entries.insert(to_index, moved);
    }
    write_raw_servers_nbt_atomic(&path, root_map, entries)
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

    #[test]
    fn round_trips_servers_dat_preserving_icon_hidden_accept_textures_and_bak() {
        let tmp = std::env::temp_dir().join(format!(
            "nebula_srv_edit_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let inst_dir = tmp.join("instances").join("TestInst");
        fs::create_dir_all(&inst_dir).unwrap();
        let initial = build_sample_servers_dat();
        // Inject hidden=1 and unknown custom tag "customFlag"="keep"
        let (mut root_map, mut entries) = load_raw_servers_nbt(&inst_dir.join("servers.dat")).unwrap_or_default();
        let parsed = decode_nbt_root(&initial).unwrap();
        if let NbtTag::Compound(mut m) = parsed {
            if let Some(NbtTag::List(mut items)) = m.remove("servers") {
                if let Some(NbtTag::Compound(c)) = items.pop() {
                    let mut entry = c;
                    entry.insert("hidden".to_string(), NbtTag::Byte(1));
                    entry.insert("customFlag".to_string(), NbtTag::String("keep".to_string()));
                    entries.push(entry);
                }
            }
            root_map = m;
        }
        write_raw_servers_nbt_atomic(&inst_dir.join("servers.dat"), root_map, entries).unwrap();

        // Update name/ip -> icon, hidden, customFlag MUST stay preserved, and .bak MUST exist!
        let updated = update_instance_server(
            &tmp,
            "TestInst",
            0,
            "Renamed Server",
            "play.example.org:25565",
            Some(false),
        )
        .unwrap();
        assert_eq!(updated.len(), 1);
        assert_eq!(updated[0].name, "Renamed Server");
        assert_eq!(updated[0].accept_textures, Some(false));
        assert_eq!(updated[0].hidden, Some(true));
        assert_eq!(
            updated[0].icon_data_url.as_deref(),
            Some("data:image/png;base64,iVBORw0KGgo=")
        );
        assert!(inst_dir.join("servers.dat.bak").is_file());

        // Verify raw NBT still keeps customFlag and raw base64 icon without data URL prefix
        let (_rm, raw_entries) = load_raw_servers_nbt(&inst_dir.join("servers.dat")).unwrap();
        assert_eq!(raw_entries[0].get("customFlag"), Some(&NbtTag::String("keep".to_string())));
        assert_eq!(raw_entries[0].get("icon"), Some(&NbtTag::String("iVBORw0KGgo=".to_string())));

        // Add + Reorder + Delete
        let after_add = add_instance_server(&tmp, "TestInst", "Second", "mc.hypixel.net", Some(true)).unwrap();
        assert_eq!(after_add.len(), 2);
        let after_move = reorder_instance_servers(&tmp, "TestInst", 1, 0).unwrap();
        assert_eq!(after_move[0].name, "Second");
        assert_eq!(after_move[1].name, "Renamed Server");
        let after_del = delete_instance_server(&tmp, "TestInst", 0).unwrap();
        assert_eq!(after_del.len(), 1);
        assert_eq!(after_del[0].name, "Renamed Server");

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn validates_server_entries_and_rejects_traversal() {
        assert!(validate_server_fields("", "mc.hypixel.net").is_err());
        assert!(validate_server_fields("Valid", "").is_err());
        assert!(validate_server_fields("Valid", "--inject").is_err());
        assert!(validate_server_fields("Valid", "host with spaces").is_err());
        assert!(validate_server_fields("Valid", "mc.hypixel.net:99999").is_err());
        let tmp = std::env::temp_dir();
        assert!(add_instance_server(&tmp, "../escape", "Test", "mc.hypixel.net", None).is_err());
        assert!(save_instance_servers(&tmp, "C:/Windows", &[]).is_err());
    }

    #[test]
    fn ping_server_handles_invalid_and_unreachable_safely() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        let bad = rt.block_on(ping_server_slp("   "));
        assert!(!bad.online && bad.error.is_some());
        let bad_port = rt.block_on(ping_server_slp("127.0.0.1:99999"));
        assert!(!bad_port.online && bad_port.error.is_some());
    }
}
