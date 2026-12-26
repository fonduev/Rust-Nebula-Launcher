use flate2::read::DeflateDecoder;
use flate2::write::DeflateEncoder;
use flate2::Compression;
use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

/// Calcula CRC-32 (IEEE 802.3) en Rust puro sin añadir dependencias externas.
pub fn crc32_ieee(bytes: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in bytes {
        crc ^= b as u32;
        for _ in 0..8 {
            if (crc & 1) != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
        }
    }
    !crc
}

#[derive(Debug, Clone)]
pub struct ZipWriteEntry {
    pub path: String,
    pub data: Vec<u8>,
}

/// Construye un archivo ZIP válido (método Deflate=8, CRC-32 IEEE) en memoria.
pub fn build_zip_bytes(entries: &[ZipWriteEntry]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut central = Vec::new();

    for entry in entries {
        let norm_name = entry.path.replace('\\', "/").trim_start_matches('/').to_string();
        if norm_name.is_empty() || norm_name.contains("..") {
            return Err(format!("Ruta inválida en ZIP de salida: '{}'", entry.path));
        }

        let crc = crc32_ieee(&entry.data);
        let mut enc = DeflateEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&entry.data)
            .map_err(|e| format!("Error comprimiendo '{norm_name}': {e}"))?;
        let compressed = enc
            .finish()
            .map_err(|e| format!("Error finalizando Deflate de '{norm_name}': {e}"))?;

        let (method, payload) = if compressed.len() < entry.data.len() {
            (8u16, compressed)
        } else {
            (0u16, entry.data.clone())
        };

        let local_offset = out.len() as u32;
        let name_bytes = norm_name.as_bytes();

        // Local file header
        out.extend_from_slice(b"PK\x03\x04");
        out.extend_from_slice(&20u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&method.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        out.extend_from_slice(&(entry.data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(name_bytes);
        out.extend_from_slice(&payload);

        // Central directory header
        central.extend_from_slice(b"PK\x01\x02");
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&method.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&crc.to_le_bytes());
        central.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        central.extend_from_slice(&(entry.data.len() as u32).to_le_bytes());
        central.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u32.to_le_bytes());
        central.extend_from_slice(&local_offset.to_le_bytes());
        central.extend_from_slice(name_bytes);
    }

    let cd_offset = out.len() as u32;
    let cd_size = central.len() as u32;
    out.extend_from_slice(&central);

    // EOCD
    out.extend_from_slice(b"PK\x05\x06");
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    out.extend_from_slice(&cd_size.to_le_bytes());
    out.extend_from_slice(&cd_offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());

    Ok(out)
}

/// Lee entradas de un archivo ZIP en memoria con nombres normalizados (sin Zip-Slip).
pub fn read_zip_entries_bytes(data: &[u8]) -> Result<Vec<ZipWriteEntry>, String> {
    if data.len() < 22 {
        return Err("Archivo ZIP inválido (menor a 22 bytes)".to_string());
    }
    let search_start = data.len().saturating_sub(22 + 65_535);
    let mut eocd_offset = None;
    for i in (search_start..=data.len() - 22).rev() {
        if &data[i..i + 4] == b"PK\x05\x06" {
            let comment_len = read_u16_le(data, i + 20)? as usize;
            if i + 22 + comment_len == data.len() {
                eocd_offset = Some(i);
                break;
            }
        }
    }
    let eocd =
        eocd_offset.ok_or_else(|| "No se encontró End of Central Directory ZIP".to_string())?;
    let entry_count = read_u16_le(data, eocd + 10)? as usize;
    let cd_offset = read_u32_le(data, eocd + 16)? as usize;

    let mut cursor = cd_offset;
    let mut out = Vec::new();

    for _ in 0..entry_count {
        if data.get(cursor..cursor + 4) != Some(b"PK\x01\x02") {
            return Err("Cabecera Central Directory ZIP inválida".to_string());
        }
        let compression_method = read_u16_le(data, cursor + 10)?;
        let compressed_size = read_u32_le(data, cursor + 20)? as usize;
        let uncompressed_size = read_u32_le(data, cursor + 24)? as usize;
        let name_len = read_u16_le(data, cursor + 28)? as usize;
        let extra_len = read_u16_le(data, cursor + 30)? as usize;
        let comment_len = read_u16_le(data, cursor + 32)? as usize;
        let local_header_offset = read_u32_le(data, cursor + 42)? as usize;

        let name_start = cursor + 46;
        let name_end = name_start + name_len;
        let entry_name_bytes = data
            .get(name_start..name_end)
            .ok_or_else(|| "Nombre de entrada ZIP truncado".to_string())?;
        let entry_name = String::from_utf8_lossy(entry_name_bytes).to_string();
        cursor = name_end + extra_len + comment_len;

        let Some(rel_path) = validate_archive_entry_path(&entry_name)? else {
            continue;
        };

        if data.get(local_header_offset..local_header_offset + 4) != Some(b"PK\x03\x04") {
            return Err("Cabecera local ZIP inválida".to_string());
        }
        let local_name_len = read_u16_le(data, local_header_offset + 26)? as usize;
        let local_extra_len = read_u16_le(data, local_header_offset + 28)? as usize;
        let data_start = local_header_offset + 30 + local_name_len + local_extra_len;
        let data_end = data_start
            .checked_add(compressed_size)
            .ok_or_else(|| "Overflow en tamaño comprimido ZIP".to_string())?;
        let raw_payload = data
            .get(data_start..data_end)
            .ok_or_else(|| "Contenido comprimido ZIP truncado".to_string())?;

        let payload = match compression_method {
            0 => raw_payload.to_vec(),
            8 => {
                let mut decoder = DeflateDecoder::new(raw_payload);
                let mut buf = Vec::with_capacity(uncompressed_size);
                decoder
                    .read_to_end(&mut buf)
                    .map_err(|e| format!("Error descomprimiendo entrada ZIP {entry_name}: {e}"))?;
                buf
            }
            other => {
                return Err(format!(
                    "Método de compresión ZIP no soportado ({other}) en {entry_name}"
                ))
            }
        };

        out.push(ZipWriteEntry {
            path: rel_path.to_string_lossy().replace('\\', "/"),
            data: payload,
        });
    }

    Ok(out)
}

fn read_u16_le(buf: &[u8], offset: usize) -> Result<u16, String> {
    let slice = buf
        .get(offset..offset + 2)
        .ok_or_else(|| "Archivo ZIP truncado (u16)".to_string())?;
    Ok(u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_u32_le(buf: &[u8], offset: usize) -> Result<u32, String> {
    let slice = buf
        .get(offset..offset + 4)
        .ok_or_else(|| "Archivo ZIP truncado (u32)".to_string())?;
    Ok(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

/// Valida estrictamente una ruta interna de archivo ZIP/MRPACK.
/// - Devuelve `Ok(None)` solo para entradas de directorio vacías (`foo/`).
/// - Rechaza con `Err(...)` cualquier ruta maliciosa (`..`, absoluta `/`/`\`, prefijo de unidad `C:\` o `\0`).
pub fn validate_archive_entry_path(entry_name: &str) -> Result<Option<PathBuf>, String> {
    if entry_name.contains('\0') {
        return Err(format!("Ruta ZIP maliciosa (byte nulo): '{entry_name}'"));
    }
    if entry_name.is_empty() || entry_name.ends_with('/') || entry_name.ends_with('\\') {
        // Aun en directorios bloqueamos traversal o rutas absolutas
        if entry_name.starts_with('/')
            || entry_name.starts_with('\\')
            || entry_name.contains("..")
            || (entry_name.len() >= 2 && entry_name.as_bytes()[1] == b':')
        {
            return Err(format!("Directorio ZIP malicioso rechazado: '{entry_name}'"));
        }
        return Ok(None);
    }
    if entry_name.starts_with('/') || entry_name.starts_with('\\') {
        return Err(format!("Ruta absoluta ZIP rechazada: '{entry_name}'"));
    }
    if entry_name.len() >= 2 && entry_name.as_bytes()[1] == b':' {
        return Err(format!("Ruta con unidad Windows rechazada en ZIP: '{entry_name}'"));
    }

    let normalized = entry_name.replace('\\', "/");
    let rel = Path::new(&normalized);
    let mut clean = PathBuf::new();
    for comp in rel.components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!("Ruta traversal/absoluta rechazada en ZIP: '{entry_name}'"));
            }
        }
    }
    if clean.as_os_str().is_empty() {
        Ok(None)
    } else {
        Ok(Some(clean))
    }
}

/// Extrae librerías nativas desde un JAR/ZIP (métodos Stored=0 y Deflate=8),
/// validando contra Zip-Slip y omitiendo rutas en `excludes` (p. ej. `META-INF/`).
pub fn extract_zip_natives(
    archive_path: &Path,
    dest_dir: &Path,
    excludes: &[String],
) -> Result<usize, String> {
    let data = fs::read(archive_path)
        .map_err(|e| format!("No se pudo leer JAR nativo {}: {e}", archive_path.display()))?;

    extract_zip_bytes(&data, dest_dir, excludes)
}

pub fn extract_zip_bytes(
    data: &[u8],
    dest_dir: &Path,
    excludes: &[String],
) -> Result<usize, String> {
    if data.len() < 22 {
        return Err("Archivo ZIP inválido (menor a 22 bytes)".to_string());
    }

    let search_start = data.len().saturating_sub(22 + 65_535);
    let mut eocd_offset = None;
    for i in (search_start..=data.len() - 22).rev() {
        if &data[i..i + 4] == b"PK\x05\x06" {
            let comment_len = read_u16_le(data, i + 20)? as usize;
            if i + 22 + comment_len == data.len() {
                eocd_offset = Some(i);
                break;
            }
        }
    }
    let eocd = eocd_offset.ok_or_else(|| "No se encontró End of Central Directory ZIP".to_string())?;
    let entry_count = read_u16_le(data, eocd + 10)? as usize;
    let cd_offset = read_u32_le(data, eocd + 16)? as usize;

    fs::create_dir_all(dest_dir)
        .map_err(|e| format!("No se pudo crear directorio natives {}: {e}", dest_dir.display()))?;

    let mut cursor = cd_offset;
    let mut extracted = 0usize;

    for _ in 0..entry_count {
        if data.get(cursor..cursor + 4) != Some(b"PK\x01\x02") {
            return Err("Cabecera Central Directory ZIP inválida".to_string());
        }

        let compression_method = read_u16_le(data, cursor + 10)?;
        let compressed_size = read_u32_le(data, cursor + 20)? as usize;
        let uncompressed_size = read_u32_le(data, cursor + 24)? as usize;
        let name_len = read_u16_le(data, cursor + 28)? as usize;
        let extra_len = read_u16_le(data, cursor + 30)? as usize;
        let comment_len = read_u16_le(data, cursor + 32)? as usize;
        let local_header_offset = read_u32_le(data, cursor + 42)? as usize;

        let name_start = cursor + 46;
        let name_end = name_start + name_len;
        let entry_name_bytes = data
            .get(name_start..name_end)
            .ok_or_else(|| "Nombre de entrada ZIP truncado".to_string())?;
        let entry_name = String::from_utf8_lossy(entry_name_bytes).to_string();

        cursor = name_end + extra_len + comment_len;

        let should_exclude = excludes.iter().any(|ex| {
            let ex_norm = ex.replace('\\', "/");
            entry_name.starts_with(&ex_norm)
        });
        if should_exclude {
            continue;
        }

        let Some(rel_path) = validate_archive_entry_path(&entry_name)? else {
            continue;
        };

        if data.get(local_header_offset..local_header_offset + 4) != Some(b"PK\x03\x04") {
            return Err("Cabecera local ZIP inválida".to_string());
        }
        let local_name_len = read_u16_le(data, local_header_offset + 26)? as usize;
        let local_extra_len = read_u16_le(data, local_header_offset + 28)? as usize;
        let data_start = local_header_offset + 30 + local_name_len + local_extra_len;
        let data_end = data_start
            .checked_add(compressed_size)
            .ok_or_else(|| "Overflow en tamaño comprimido ZIP".to_string())?;
        let raw_payload = data
            .get(data_start..data_end)
            .ok_or_else(|| "Contenido comprimido ZIP truncado".to_string())?;

        let out_bytes: Vec<u8> = match compression_method {
            0 => raw_payload.to_vec(),
            8 => {
                let mut decoder = DeflateDecoder::new(raw_payload);
                let mut buf = Vec::with_capacity(uncompressed_size);
                decoder
                    .read_to_end(&mut buf)
                    .map_err(|e| format!("Error descomprimiendo entrada ZIP {entry_name}: {e}"))?;
                buf
            }
            other => {
                return Err(format!(
                    "Método de compresión ZIP no soportado ({other}) en {entry_name}"
                ))
            }
        };

        let out_path = dest_dir.join(rel_path);
        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Error creando subcarpeta: {e}"))?;
        }
        fs::write(&out_path, out_bytes)
            .map_err(|e| format!("Error escribiendo {}: {e}", out_path.display()))?;
        extracted += 1;
    }

    Ok(extracted)
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::DeflateEncoder;
    use flate2::Compression;
    use std::io::Write;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn build_test_zip(entries: &[(&str, &[u8], u16)]) -> Vec<u8> {
        let mut out = Vec::new();
        let mut central = Vec::new();

        for &(name, content, method) in entries {
            let compressed = if method == 8 {
                let mut enc = DeflateEncoder::new(Vec::new(), Compression::default());
                enc.write_all(content).unwrap();
                enc.finish().unwrap()
            } else {
                content.to_vec()
            };

            let local_offset = out.len() as u32;
            let name_bytes = name.as_bytes();

            // Local file header
            out.extend_from_slice(b"PK\x03\x04");
            out.extend_from_slice(&20u16.to_le_bytes());
            out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(&method.to_le_bytes());
            out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(&0u32.to_le_bytes());
            out.extend_from_slice(&(compressed.len() as u32).to_le_bytes());
            out.extend_from_slice(&(content.len() as u32).to_le_bytes());
            out.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
            out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(name_bytes);
            out.extend_from_slice(&compressed);

            // Central directory header
            central.extend_from_slice(b"PK\x01\x02");
            central.extend_from_slice(&20u16.to_le_bytes());
            central.extend_from_slice(&20u16.to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&method.to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&0u32.to_le_bytes());
            central.extend_from_slice(&(compressed.len() as u32).to_le_bytes());
            central.extend_from_slice(&(content.len() as u32).to_le_bytes());
            central.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&0u32.to_le_bytes());
            central.extend_from_slice(&local_offset.to_le_bytes());
            central.extend_from_slice(name_bytes);
        }

        let cd_offset = out.len() as u32;
        let cd_size = central.len() as u32;
        out.extend_from_slice(&central);

        // EOCD
        out.extend_from_slice(b"PK\x05\x06");
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
        out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
        out.extend_from_slice(&cd_size.to_le_bytes());
        out.extend_from_slice(&cd_offset.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());

        out
    }

    #[test]
    fn extracts_stored_and_deflated_and_blocks_zip_slip() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dest = std::env::temp_dir().join(format!("nebula_zip_test_{nanos}"));

        let zip = build_test_zip(&[
            ("META-INF/MANIFEST.MF", b"ignored", 0),
            ("lwjgl.dll", b"stored-dll", 0),
            ("sub/openal.dll", b"deflated-dll-content", 8),
        ]);

        let count = extract_zip_bytes(&zip, &dest, &["META-INF/".to_string()]).unwrap();
        assert_eq!(count, 2);
        assert_eq!(fs::read(dest.join("lwjgl.dll")).unwrap(), b"stored-dll");
        assert_eq!(
            fs::read(dest.join("sub").join("openal.dll")).unwrap(),
            b"deflated-dll-content"
        );
        assert!(!dest.join("META-INF").exists());

        let evil_traversal = build_test_zip(&[("../escape.dll", b"malicious", 0)]);
        assert!(extract_zip_bytes(&evil_traversal, &dest, &[]).is_err());
        assert!(!dest.parent().unwrap().join("escape.dll").exists());

        let evil_abs = build_test_zip(&[("C:\\Windows\\evil.dll", b"malicious", 0)]);
        assert!(extract_zip_bytes(&evil_abs, &dest, &[]).is_err());

        let evil_unix_abs = build_test_zip(&[("/etc/passwd", b"malicious", 0)]);
        assert!(extract_zip_bytes(&evil_unix_abs, &dest, &[]).is_err());

        let _ = fs::remove_dir_all(&dest);
    }

    #[test]
    fn builds_and_reads_zip_with_valid_crc32() {
        assert_eq!(crc32_ieee(b"123456789"), 0xCBF4_3926);
        let entries = vec![
            ZipWriteEntry {
                path: "instance.json".to_string(),
                data: br#"{"name":"Test"}"#.to_vec(),
            },
            ZipWriteEntry {
                path: "config/sample.toml".to_string(),
                data: b"key = true\nkey = true\nkey = true\n".to_vec(),
            },
        ];
        let bytes = build_zip_bytes(&entries).unwrap();
        let read_back = read_zip_entries_bytes(&bytes).unwrap();
        assert_eq!(read_back.len(), 2);
        assert_eq!(read_back[0].path, "instance.json");
        assert_eq!(read_back[0].data, entries[0].data);
        assert_eq!(read_back[1].path, "config/sample.toml");
        assert_eq!(read_back[1].data, entries[1].data);
    }
}
