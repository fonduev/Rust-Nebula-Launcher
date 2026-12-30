use crate::core::http::build_http_client;
use crate::core::validate_instance_folder;
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::UNIX_EPOCH;
use tokio::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const MAX_UPLOAD_BYTES: u64 = 200 * 1024 * 1024;
const MAX_THUMB_BYTES: u64 = 12 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotEntry {
    pub filename: String,
    pub size_bytes: u64,
    pub created_ms: i64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub preview_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiInstanceScreenshotEntry {
    pub instance_folder: String,
    pub instance_name: String,
    pub filename: String,
    pub size_bytes: u64,
    pub created_ms: i64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub preview_data_url: Option<String>,
}

pub fn validate_screenshot_filename(filename: &str) -> Result<String, String> {
    let trimmed = filename.trim();
    if trimmed.is_empty()
        || filename.contains('\0')
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains(':')
    {
        return Err(format!("Nombre de captura malicioso o inválido: '{filename}'"));
    }
    if !trimmed.to_lowercase().ends_with(".png") {
        return Err(format!("Solo se permiten capturas .png: '{filename}'"));
    }
    Ok(trimmed.to_string())
}

/// Lee `(width, height)` del chunk IHDR de un archivo PNG (24 primeros bytes).
pub fn parse_png_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    const PNG_SIG: &[u8; 8] = b"\x89PNG\r\n\x1a\n";
    if bytes.len() < 24 || &bytes[0..8] != PNG_SIG || &bytes[12..16] != b"IHDR" {
        return None;
    }
    let width = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let height = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    Some((width, height))
}

fn resolve_screenshot_checked(
    mc_dir: &Path,
    instance_folder: &str,
    filename: &str,
) -> Result<PathBuf, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let safe_file = validate_screenshot_filename(filename)?;
    let shots_dir = mc_dir.join("instances").join(&safe_inst).join("screenshots");
    let file_path = shots_dir.join(&safe_file);

    let meta = std::fs::symlink_metadata(&file_path)
        .map_err(|_| format!("No se encontró la captura '{safe_file}'."))?;
    if meta.file_type().is_symlink() || !meta.is_file() {
        return Err(format!(
            "Captura inválida o enlace simbólico rechazado: '{safe_file}'."
        ));
    }
    let canon_dir = std::fs::canonicalize(&shots_dir)
        .map_err(|e| format!("Error resolviendo screenshots/: {e}"))?;
    let canon_file = std::fs::canonicalize(&file_path)
        .map_err(|e| format!("Error resolviendo captura: {e}"))?;
    if !canon_file.starts_with(&canon_dir) {
        return Err(format!(
            "Ruta fuera de screenshots/ rechazada por seguridad: '{filename}'"
        ));
    }
    Ok(canon_file)
}

pub async fn list_screenshots(
    mc_dir: &Path,
    instance_folder: &str,
) -> Result<Vec<ScreenshotEntry>, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let shots_dir = mc_dir.join("instances").join(&safe_inst).join("screenshots");
    if !shots_dir.is_dir() {
        return Ok(Vec::new());
    }

    tokio::task::spawn_blocking(move || -> Result<Vec<ScreenshotEntry>, String> {
        let canon_dir = std::fs::canonicalize(&shots_dir)
            .map_err(|e| format!("Error resolviendo screenshots/: {e}"))?;
        let rd = std::fs::read_dir(&canon_dir)
            .map_err(|e| format!("Error leyendo screenshots/: {e}"))?;
        let mut out = Vec::new();
        for entry in rd.flatten() {
            let p = entry.path();
            let Ok(meta) = std::fs::symlink_metadata(&p) else {
                continue;
            };
            if meta.file_type().is_symlink() || !meta.is_file() {
                continue;
            }
            let filename = entry.file_name().to_string_lossy().to_string();
            if validate_screenshot_filename(&filename).is_err() {
                continue;
            }
            let Ok(canon_file) = std::fs::canonicalize(&p) else {
                continue;
            };
            if !canon_file.starts_with(&canon_dir) {
                continue;
            }
            let size_bytes = meta.len();
            let created_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);

            let (width, height, preview_data_url) = match std::fs::read(&canon_file) {
                Ok(bytes) => {
                    let dims = parse_png_dimensions(&bytes);
                    let preview = if size_bytes <= MAX_THUMB_BYTES {
                        Some(format!("data:image/png;base64,{}", BASE64_STD.encode(&bytes)))
                    } else {
                        None
                    };
                    (dims.map(|d| d.0), dims.map(|d| d.1), preview)
                }
                Err(_) => (None, None, None),
            };

            out.push(ScreenshotEntry {
                filename,
                size_bytes,
                created_ms,
                width,
                height,
                preview_data_url,
            });
        }
        out.sort_by(|a, b| b.created_ms.cmp(&a.created_ms));
        Ok(out)
    })
    .await
    .map_err(|e| format!("Error listando capturas: {e}"))?
}

pub async fn list_all_screenshots(mc_dir: &Path) -> Result<Vec<MultiInstanceScreenshotEntry>, String> {
    let instances = crate::core::scan_sandbox_instances(mc_dir);
    let mut combined = Vec::new();
    for inst in instances {
        if let Ok(entries) = list_screenshots(mc_dir, &inst.folder_name).await {
            for e in entries {
                combined.push(MultiInstanceScreenshotEntry {
                    instance_folder: inst.folder_name.clone(),
                    instance_name: inst.name.clone(),
                    filename: e.filename,
                    size_bytes: e.size_bytes,
                    created_ms: e.created_ms,
                    width: e.width,
                    height: e.height,
                    preview_data_url: e.preview_data_url,
                });
            }
        }
    }
    combined.sort_by(|a, b| b.created_ms.cmp(&a.created_ms));
    Ok(combined)
}

pub async fn copy_screenshot_to_clipboard(
    mc_dir: &Path,
    instance_folder: &str,
    filename: &str,
) -> Result<(), String> {
    let checked_path = resolve_screenshot_checked(mc_dir, instance_folder, filename)?;
    #[cfg(windows)]
    {
        let mut cmd = Command::new("powershell");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-Sta",
            "-Command",
            "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $img = [System.Drawing.Image]::FromFile($env:NEBULA_CLIP_PATH); try { [System.Windows.Forms.Clipboard]::SetImage($img) } finally { $img.Dispose() }",
        ])
        .env("NEBULA_CLIP_PATH", checked_path.as_os_str())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());
        cmd.creation_flags(CREATE_NO_WINDOW);

        let output = cmd
            .output()
            .await
            .map_err(|e| format!("Error copiando imagen al portapapeles: {e}"))?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("No se pudo copiar al portapapeles: {}", err.trim()));
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
        let (program, args): (&str, &[&str]) = if wayland {
            ("wl-copy", &["--type", "image/png"])
        } else {
            ("xclip", &["-selection", "clipboard", "-t", "image/png", "-i"])
        };
        let file = std::fs::File::open(checked_path).map_err(|e| e.to_string())?;
        let status = Command::new(program).args(args).stdin(Stdio::from(file))
            .stdout(Stdio::null()).stderr(Stdio::null()).status().await
            .map_err(|_| format!("Instala {program} para copiar imágenes."))?;
        if !status.success() { return Err("No se pudo copiar la imagen.".into()); }
        Ok(())
    }
}

/// Construye un cuerpo `multipart/form-data` RFC 7578 sin depender del feature `multipart`.
pub fn build_catbox_multipart(filename: &str, png_bytes: &[u8], boundary: &str) -> Vec<u8> {
    let mut body = Vec::with_capacity(png_bytes.len() + 640);
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(b"Content-Disposition: form-data; name=\"reqtype\"\r\n\r\n");
    body.extend_from_slice(b"fileupload\r\n");
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(b"Content-Disposition: form-data; name=\"userhash\"\r\n\r\n");
    body.extend_from_slice(b"\r\n");
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(
        format!(
            "Content-Disposition: form-data; name=\"fileToUpload\"; filename=\"{}\"\r\n",
            filename.replace('"', "_")
        )
        .as_bytes(),
    );
    body.extend_from_slice(b"Content-Type: image/png\r\n\r\n");
    body.extend_from_slice(png_bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    body
}

pub async fn upload_screenshot_catbox(
    mc_dir: &Path,
    instance_folder: &str,
    filename: &str,
) -> Result<String, String> {
    let checked_path = resolve_screenshot_checked(mc_dir, instance_folder, filename)?;
    let meta = tokio::fs::metadata(&checked_path)
        .await
        .map_err(|e| format!("Error leyendo metadatos de captura: {e}"))?;
    if meta.len() > MAX_UPLOAD_BYTES {
        return Err("La captura supera el límite de 200 MB de catbox.moe.".to_string());
    }
    let bytes = tokio::fs::read(&checked_path)
        .await
        .map_err(|e| format!("Error leyendo captura: {e}"))?;
    let safe_name = validate_screenshot_filename(filename)?;
    let boundary = format!("----NebulaBoundary{}", uuid::Uuid::new_v4().as_simple());
    let body = build_catbox_multipart(&safe_name, &bytes, &boundary);

    let client = build_http_client()?;
    let resp = client
        .post("https://catbox.moe/user/api.php")
        .header("User-Agent", concat!("NebulaLauncher/", env!("CARGO_PKG_VERSION")))
        .header(
            "Content-Type",
            format!("multipart/form-data; boundary={boundary}"),
        )
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Error subiendo a catbox.moe: {e}"))?;
    let status = resp.status();
    let headers = format!("{:?}", resp.headers());
    let text = resp
        .text()
        .await
        .map_err(|e| format!("Error leyendo respuesta de catbox.moe (status={status}, headers={headers}): {e}"))?;
    let url = text.trim().to_string();
    if !status.is_success() || !url.starts_with("https://") {
        return Err(format!(
            "catbox.moe fallo (status={status}, headers={headers}, body={:?})",
            text
        ));
    }
    Ok(url)
}

pub fn delete_screenshot(
    mc_dir: &Path,
    instance_folder: &str,
    filename: &str,
) -> Result<(), String> {
    let checked_path = resolve_screenshot_checked(mc_dir, instance_folder, filename)?;
    std::fs::remove_file(&checked_path)
        .map_err(|e| format!("Error eliminando captura '{filename}': {e}"))
}

#[cfg(windows)]
pub fn reveal_file_in_explorer(path: &Path) -> Result<(), String> {
    let raw = path.to_string_lossy().replace('/', "\\");
    let mut cmd = std::process::Command::new("explorer.exe");
    cmd.arg(format!("/select,{raw}"));
    cmd.spawn()
        .map_err(|e| format!("No se pudo abrir el Explorador de Windows: {e}"))?;
    Ok(())
}

#[cfg(not(windows))]
pub fn reveal_file_in_explorer(path: &Path) -> Result<(), String> {
    let target = path.parent().unwrap_or(path);
    std::process::Command::new("xdg-open")
        .arg(target)
        .spawn()
        .map_err(|e| format!("No se pudo abrir el gestor de archivos: {e}"))?;
    Ok(())
}

pub fn reveal_screenshot(
    mc_dir: &Path,
    instance_folder: &str,
    filename: &str,
) -> Result<(), String> {
    let checked = resolve_screenshot_checked(mc_dir, instance_folder, filename)?;
    reveal_file_in_explorer(&checked)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn rejects_malicious_screenshot_paths() {
        for bad in [
            "../secret.png",
            "sub/a.png",
            "sub\\a.png",
            "C:\\Windows\\a.png",
            "bad\0.png",
            "not_png.jpg",
            "",
        ] {
            assert!(validate_screenshot_filename(bad).is_err(), "debía rechazar {bad:?}");
        }
        assert!(validate_screenshot_filename("2026-12-25_22.00.00.png").is_ok());

        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let sandbox = std::env::temp_dir().join(format!("nebula_shots_{nanos}"));
        std::fs::create_dir_all(sandbox.join("instances/Pack/screenshots")).unwrap();
        std::fs::write(sandbox.join("instances/Pack/secret.png"), b"nope").unwrap();
        assert!(resolve_screenshot_checked(&sandbox, "Pack", "../secret.png").is_err());
        let valid_shot = sandbox.join("instances/Pack/screenshots/ok.png");
        std::fs::write(&valid_shot, b"\x89PNG\r\n\x1a\n").unwrap();
        assert!(delete_screenshot(&sandbox, "Pack", "../secret.png").is_err());
        delete_screenshot(&sandbox, "Pack", "ok.png").unwrap();
        assert!(!valid_shot.exists());

        // Multi-instancia
        std::fs::create_dir_all(sandbox.join("instances/PackA/screenshots")).unwrap();
        std::fs::create_dir_all(sandbox.join("instances/PackB/screenshots")).unwrap();
        std::fs::write(sandbox.join("instances/PackA/screenshots/a.png"), b"\x89PNG\r\n\x1a\n").unwrap();
        std::fs::write(sandbox.join("instances/PackB/screenshots/b.png"), b"\x89PNG\r\n\x1a\n").unwrap();
        let rt = tokio::runtime::Runtime::new().unwrap();
        let multi = rt.block_on(list_all_screenshots(&sandbox)).unwrap();
        assert_eq!(multi.len(), 2);
        let _ = std::fs::remove_dir_all(&sandbox);
    }

    #[test]
    fn parses_png_dimensions_and_builds_catbox_multipart() {
        let mut png = Vec::new();
        png.extend_from_slice(b"\x89PNG\r\n\x1a\n");
        png.extend_from_slice(&13u32.to_be_bytes());
        png.extend_from_slice(b"IHDR");
        png.extend_from_slice(&1920u32.to_be_bytes());
        png.extend_from_slice(&1080u32.to_be_bytes());
        assert_eq!(parse_png_dimensions(&png), Some((1920, 1080)));
        assert_eq!(parse_png_dimensions(b"not-a-png"), None);

        let body = build_catbox_multipart("shot.png", b"PNGDATA", "BND123");
        let text = String::from_utf8_lossy(&body);
        assert!(text.contains("name=\"reqtype\"\r\n\r\nfileupload"));
        assert!(text.contains("name=\"userhash\"\r\n\r\n\r\n"));
        assert!(text.contains("Content-Type: image/png\r\n\r\n"));
        assert!(text.contains("filename=\"shot.png\""));
        assert!(text.contains("PNGDATA"));
        assert!(text.contains("--BND123--"));
    }

    #[test]
    #[ignore = "Prueba real de red contra catbox.moe"]
    fn upload_test_png_to_catbox_live() {
        let src_png = Path::new(
            "C:\\Users\\renee\\.gemini\\antigravity\\brain\\92583eef-9b1b-4ec1-8123-efc514335ce6\\scratch\\nebula_test_shot.png",
        );
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let sandbox = std::env::temp_dir().join(format!("nebula_catbox_{nanos}"));
        let shots = sandbox.join("instances/Pack/screenshots");
        std::fs::create_dir_all(&shots).unwrap();
        std::fs::copy(src_png, shots.join("nebula_test_shot.png")).unwrap();

        let rt = tokio::runtime::Runtime::new().unwrap();
        let res = rt.block_on(upload_screenshot_catbox(
            &sandbox,
            "Pack",
            "nebula_test_shot.png",
        ));
        let _ = std::fs::remove_dir_all(&sandbox);
        println!("CATBOX_LIVE_RESULT={res:?}");
        assert!(res.is_ok(), "{}", res.unwrap_err());
    }
}
