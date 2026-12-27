use crate::core::auth::resolve_microsoft_launch_session;
use crate::core::http::build_http_client;
use crate::core::screenshots::parse_png_dimensions;
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::AppHandle;

pub const EXAMPLE_OFFLINE_MOJANG_UUID: &str = "069a79f444e94726a5befca90e38aaf5";
const MAX_SKIN_PNG_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClothingItem {
    pub id: String,
    pub name: String,
    pub category: String,
    #[serde(default)]
    pub icon: String,
    pub file: String,
    #[serde(default)]
    pub desc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchedSkinResult {
    pub username: String,
    pub uuid: String,
    pub model: String, // "classic" | "slim"
    pub width: u32,
    pub height: u32,
    pub data_url: String,
    pub used_example_uuid: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedSkinResult {
    pub path: String,
    pub width: u32,
    pub height: u32,
    pub size_bytes: usize,
}

/// Valida que los bytes correspondan a un PNG válido de skin Minecraft (`64x64` o `64x32`).
pub fn validate_skin_png_bytes(bytes: &[u8]) -> Result<(u32, u32), String> {
    if bytes.is_empty() || bytes.len() > MAX_SKIN_PNG_BYTES {
        return Err("El PNG de la skin debe pesar entre 1 byte y 1 MB.".to_string());
    }
    let Some((width, height)) = parse_png_dimensions(bytes) else {
        return Err("El archivo no es un PNG válido con cabecera IHDR.".to_string());
    };
    if (width == 64 && height == 64) || (width == 64 && height == 32) {
        Ok((width, height))
    } else {
        Err(format!(
            "Dimensión de skin no soportada ({width}x{height}). Solo se permiten PNG de 64x64 o 64x32."
        ))
    }
}

/// Parsea y valida estrictamente `assets/clothing/catalog.json`.
pub fn parse_clothing_catalog_json(raw: &str) -> Result<Vec<ClothingItem>, String> {
    let items: Vec<ClothingItem> = serde_json::from_str(raw)
        .map_err(|e| format!("catalog.json malformado: {e}"))?;
    if items.is_empty() {
        return Err("catalog.json no contiene prendas.".to_string());
    }
    for item in &items {
        if item.id.trim().is_empty()
            || item.name.trim().is_empty()
            || item.category.trim().is_empty()
        {
            return Err("catalog.json contiene una prenda con campos obligatorios vacíos.".to_string());
        }
        let f = item.file.trim();
        if f.is_empty()
            || f.contains('\0')
            || f.contains("..")
            || f.contains('/')
            || f.contains('\\')
            || f.contains(':')
            || !f.to_lowercase().ends_with(".png")
        {
            return Err(format!("Archivo de prenda inválido en catalog.json: '{}'", item.file));
        }
    }
    Ok(items)
}

fn normalize_uuid_or_username(raw: &str) -> Result<(String, bool, bool), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok((EXAMPLE_OFFLINE_MOJANG_UUID.to_string(), true, true));
    }
    let nodash: String = trimmed.chars().filter(|c| *c != '-').collect();
    if nodash.len() == 32 && nodash.chars().all(|c| c.is_ascii_hexdigit()) {
        return Ok((nodash.to_lowercase(), true, false));
    }
    if (3..=16).contains(&trimmed.len())
        && trimmed.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Ok((trimmed.to_string(), false, false));
    }
    Err("Introduce un username válido (3–16 caracteres ASCII/_) o un UUID de 32 hex.".to_string())
}

pub async fn fetch_player_skin_from_mojang(query: &str) -> Result<FetchedSkinResult, String> {
    let (token, is_uuid, used_example_uuid) = normalize_uuid_or_username(query)?;
    let client = build_http_client()?;

    let (uuid_hex, resolved_name) = if is_uuid {
        (token, String::new())
    } else {
        let resp = client
            .get(format!(
                "https://api.mojang.com/users/profiles/minecraft/{token}"
            ))
            .send()
            .await
            .map_err(|e| format!("Error consultando UUID en Mojang API: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!(
                "No se encontró el jugador '{token}' en Mojang (HTTP {}).",
                resp.status()
            ));
        }
        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Respuesta inválida de Mojang profiles: {e}"))?;
        let id = body
            .get("id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Mojang no devolvió UUID.".to_string())?
            .to_lowercase();
        let name = body
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or(&token)
            .to_string();
        (id, name)
    };

    let sess_resp = client
        .get(format!(
            "https://sessionserver.mojang.com/session/minecraft/profile/{uuid_hex}"
        ))
        .send()
        .await
        .map_err(|e| format!("Error consultando sessionserver.mojang.com: {e}"))?;
    if !sess_resp.status().is_success() {
        return Err(format!(
            "sessionserver.mojang.com respondió HTTP {} para UUID '{uuid_hex}'.",
            sess_resp.status()
        ));
    }
    let profile: serde_json::Value = sess_resp
        .json()
        .await
        .map_err(|e| format!("JSON inválido de sessionserver: {e}"))?;

    let final_name = if resolved_name.is_empty() {
        profile
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or(&uuid_hex)
            .to_string()
    } else {
        resolved_name
    };

    let props = profile
        .get("properties")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "El perfil de Mojang no incluye propiedades.".to_string())?;
    let tex_b64 = props
        .iter()
        .find(|p| p.get("name").and_then(|n| n.as_str()) == Some("textures"))
        .and_then(|p| p.get("value").and_then(|v| v.as_str()))
        .ok_or_else(|| "El perfil no contiene propiedad 'textures'.".to_string())?;

    let tex_json_bytes = BASE64_STD
        .decode(tex_b64)
        .map_err(|e| format!("Base64 de textures inválido: {e}"))?;
    let tex_json: serde_json::Value = serde_json::from_slice(&tex_json_bytes)
        .map_err(|e| format!("JSON interno de textures inválido: {e}"))?;

    let skin_url = tex_json
        .pointer("/textures/SKIN/url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "El perfil de Mojang no tiene URL de skin.".to_string())?;
    let safe_skin_url = if let Some(rest) = skin_url.strip_prefix("http://") {
        format!("https://{rest}")
    } else if skin_url.starts_with("https://") {
        skin_url.to_string()
    } else {
        return Err("URL de textura de Mojang con esquema no soportado.".to_string());
    };
    let model = tex_json
        .pointer("/textures/SKIN/metadata/model")
        .and_then(|v| v.as_str())
        .map(|m| if m == "slim" { "slim" } else { "classic" })
        .unwrap_or("classic")
        .to_string();

    let img_resp = client
        .get(&safe_skin_url)
        .send()
        .await
        .map_err(|e| format!("Error descargando PNG de skin desde Mojang: {e}"))?;
    if !img_resp.status().is_success() {
        return Err(format!("No se pudo descargar skin PNG: HTTP {}", img_resp.status()));
    }
    let png_bytes = img_resp
        .bytes()
        .await
        .map_err(|e| format!("Error leyendo bytes de skin PNG: {e}"))?;
    let (width, height) = validate_skin_png_bytes(&png_bytes)?;

    Ok(FetchedSkinResult {
        username: final_name,
        uuid: uuid_hex,
        model,
        width,
        height,
        data_url: format!("data:image/png;base64,{}", BASE64_STD.encode(&png_bytes)),
        used_example_uuid,
    })
}

pub fn save_local_skin_png(data_dir: &Path, png_bytes: &[u8]) -> Result<SavedSkinResult, String> {
    let (width, height) = validate_skin_png_bytes(png_bytes)?;
    let wardrobe_dir = data_dir.join("wardrobe");
    std::fs::create_dir_all(&wardrobe_dir)
        .map_err(|e| format!("Error creando carpeta wardrobe: {e}"))?;
    let out_path = wardrobe_dir.join("active_skin.png");
    std::fs::write(&out_path, png_bytes)
        .map_err(|e| format!("Error guardando active_skin.png: {e}"))?;
    Ok(SavedSkinResult {
        path: out_path.to_string_lossy().replace('\\', "/"),
        width,
        height,
        size_bytes: png_bytes.len(),
    })
}

pub fn load_local_skin_data_url(data_dir: &Path) -> Option<String> {
    let path = data_dir.join("wardrobe").join("active_skin.png");
    let bytes = std::fs::read(&path).ok()?;
    validate_skin_png_bytes(&bytes).ok()?;
    Some(format!("data:image/png;base64,{}", BASE64_STD.encode(&bytes)))
}

pub fn build_mojang_skin_upload_multipart(
    variant: &str,
    png_bytes: &[u8],
    boundary: &str,
) -> Result<Vec<u8>, String> {
    let clean_variant = match variant.trim().to_lowercase().as_str() {
        "classic" => "classic",
        "slim" => "slim",
        other => return Err(format!("Variante de skin inválida: '{other}' (usa classic o slim).")),
    };
    validate_skin_png_bytes(png_bytes)?;

    let mut body = Vec::with_capacity(png_bytes.len() + 512);
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(b"Content-Disposition: form-data; name=\"variant\"\r\n\r\n");
    body.extend_from_slice(format!("{clean_variant}\r\n").as_bytes());
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(
        b"Content-Disposition: form-data; name=\"file\"; filename=\"skin.png\"\r\n",
    );
    body.extend_from_slice(b"Content-Type: image/png\r\n\r\n");
    body.extend_from_slice(png_bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    Ok(body)
}

/// Sube una skin PNG a `https://api.minecraftservices.com/minecraft/profile/skins`.
/// Requiere una sesión Microsoft verificada (token obtenido vía DPAPI en `auth.rs`).
pub async fn upload_skin_to_mojang(
    app: &AppHandle,
    data_dir: &Path,
    account_id: &str,
    variant: &str,
    png_bytes: &[u8],
) -> Result<String, String> {
    let boundary = format!("----NebulaSkin{}", uuid::Uuid::new_v4().as_simple());
    let body = build_mojang_skin_upload_multipart(variant, png_bytes, &boundary)?;
    let session = resolve_microsoft_launch_session(app, data_dir, account_id).await?;

    let client = build_http_client()?;
    let resp = client
        .post("https://api.minecraftservices.com/minecraft/profile/skins")
        .bearer_auth(&session.mc_access_token)
        .header(
            "Content-Type",
            format!("multipart/form-data; boundary={boundary}"),
        )
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Error subiendo skin a Mojang API: {e}"))?;

    let status = resp.status();
    if !status.is_success() {
        let err_body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Mojang rechazó la subida de skin (HTTP {status}): {err_body}"
        ));
    }

    Ok(format!(
        "Skin ({variant}) subida correctamente a la cuenta {}.",
        session.username
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::zip_extract::crc32_ieee;
    use flate2::write::ZlibEncoder;
    use flate2::Compression;
    use std::io::Write;

    fn png_chunk(chunk_type: &[u8; 4], data: &[u8], out: &mut Vec<u8>) {
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        out.extend_from_slice(chunk_type);
        out.extend_from_slice(data);
        let mut crc_buf = Vec::with_capacity(4 + data.len());
        crc_buf.extend_from_slice(chunk_type);
        crc_buf.extend_from_slice(data);
        out.extend_from_slice(&crc32_ieee(&crc_buf).to_be_bytes());
    }

    /// Genera un PNG RGBA real en memoria y permite componer píxeles base + capa overlay.
    fn encode_rgba_png(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
        let mut png = Vec::from(b"\x89PNG\r\n\x1a\n".as_slice());
        let mut ihdr = Vec::with_capacity(13);
        ihdr.extend_from_slice(&width.to_be_bytes());
        ihdr.extend_from_slice(&height.to_be_bytes());
        ihdr.extend_from_slice(&[8, 6, 0, 0, 0]); // 8-bit RGBA
        png_chunk(b"IHDR", &ihdr, &mut png);

        let stride = (width * 4) as usize;
        let mut raw_scanlines = Vec::with_capacity((stride + 1) * height as usize);
        for y in 0..height as usize {
            raw_scanlines.push(0); // filter type 0
            raw_scanlines.extend_from_slice(&rgba[y * stride..(y + 1) * stride]);
        }
        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&raw_scanlines).unwrap();
        let idat = enc.finish().unwrap();
        png_chunk(b"IDAT", &idat, &mut png);
        png_chunk(b"IEND", &[], &mut png);
        png
    }

    #[test]
    fn rejects_unsupported_skin_png_dimensions() {
        let bad_128 = encode_rgba_png(128, 128, &vec![0u8; 128 * 128 * 4]);
        let bad_32 = encode_rgba_png(32, 32, &vec![0u8; 32 * 32 * 4]);
        assert!(validate_skin_png_bytes(&bad_128).is_err());
        assert!(validate_skin_png_bytes(&bad_32).is_err());
        assert!(validate_skin_png_bytes(b"not a png").is_err());
        assert!(validate_skin_png_bytes(&[]).is_err());

        let ok_64 = encode_rgba_png(64, 64, &vec![255u8; 64 * 64 * 4]);
        let ok_32 = encode_rgba_png(64, 32, &vec![255u8; 64 * 32 * 4]);
        assert_eq!(validate_skin_png_bytes(&ok_64).unwrap(), (64, 64));
        assert_eq!(validate_skin_png_bytes(&ok_32).unwrap(), (64, 32));
    }

    #[test]
    fn validates_composed_64x64_png_and_mojang_multipart() {
        let mut base = vec![80u8; 64 * 64 * 4];
        // Simula superponer una prenda (alpha 255) en la primera fila
        for x in 0..8 {
            let idx = x * 4;
            base[idx] = 160;
            base[idx + 1] = 80;
            base[idx + 2] = 255;
            base[idx + 3] = 255;
        }
        let composed = encode_rgba_png(64, 64, &base);
        assert_eq!(validate_skin_png_bytes(&composed).unwrap(), (64, 64));

        assert!(build_mojang_skin_upload_multipart("invalid", &composed, "B1").is_err());
        let mp = build_mojang_skin_upload_multipart("slim", &composed, "B1").unwrap();
        let text = String::from_utf8_lossy(&mp);
        assert!(text.contains("name=\"variant\"\r\n\r\nslim\r\n"));
        assert!(text.contains("Content-Type: image/png\r\n\r\n"));
        assert!(text.contains("--B1--"));
    }

    #[test]
    fn rejects_malformed_clothing_catalog_json() {
        assert!(parse_clothing_catalog_json("{not valid json").is_err());
        assert!(parse_clothing_catalog_json("[]").is_err());
        assert!(
            parse_clothing_catalog_json(
                r#"[{"id":"x","name":"Evil","category":"acc","file":"../evil.png"}]"#
            )
            .is_err()
        );
        assert!(
            parse_clothing_catalog_json(
                r#"[{"id":"x","name":"BadExt","category":"acc","file":"shirt.jpg"}]"#
            )
            .is_err()
        );
        assert!(
            parse_clothing_catalog_json(r#"[{"id":"","name":"NoId","category":"acc","file":"a.png"}]"#)
                .is_err()
        );

        let real_json = include_str!("../../../public/clothing/catalog.json");
        let parsed = parse_clothing_catalog_json(real_json).unwrap();
        assert_eq!(parsed.len(), 12);
    }

    #[tokio::test]
    #[ignore = "Prueba real de red contra sessionserver.mojang.com (API publica sin login)"]
    async fn fetch_mojang_skin_live_example_uuid() {
        let res = fetch_player_skin_from_mojang("").await.expect("Mojang public fetch failed");
        println!(
            "MOJANG_LIVE_OK username={} uuid={} model={} dims={}x{} used_example_uuid={} data_url_len={}",
            res.username,
            res.uuid,
            res.model,
            res.width,
            res.height,
            res.used_example_uuid,
            res.data_url.len()
        );
        assert!(res.used_example_uuid);
        assert_eq!(res.uuid, EXAMPLE_OFFLINE_MOJANG_UUID);
        assert!((res.width == 64 && res.height == 64) || (res.width == 64 && res.height == 32));
        assert!(res.data_url.starts_with("data:image/png;base64,"));
        let b64 = res.data_url.strip_prefix("data:image/png;base64,").unwrap();
        let bytes = BASE64_STD.decode(b64).unwrap();
        assert_eq!(validate_skin_png_bytes(&bytes).unwrap(), (res.width, res.height));
        println!("MOJANG_LIVE_PNG_BYTES={}", bytes.len());
    }

    #[test]
    fn local_skin_save_and_load_round_trips_valid_png_dimensions() {
        let dir = std::env::temp_dir().join(format!(
            "nebula_skin_persist_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        assert!(load_local_skin_data_url(&dir).is_none());
        let png = encode_rgba_png(64, 64, &vec![180u8; 64 * 64 * 4]);
        let saved = save_local_skin_png(&dir, &png).unwrap();
        assert_eq!((saved.width, saved.height), (64, 64));

        let loaded = load_local_skin_data_url(&dir).expect("should reload saved active_skin.png");
        let b64 = loaded.strip_prefix("data:image/png;base64,").expect("data URL prefix");
        let decoded = BASE64_STD.decode(b64).unwrap();
        assert_eq!(validate_skin_png_bytes(&decoded).unwrap(), (64, 64));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
