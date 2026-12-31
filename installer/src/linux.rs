#![allow(dead_code)]

use crate::core::{
    build_http_client, parse_latest_json_for_platform, validate_allowed_https_url,
    verify_minisign_signature, ParsedRelease, EMBEDDED_PUBKEY_B64, LATEST_JSON_URL,
    SHA256SUMS_LATEST_URL,
};
use reqwest::blocking::Client;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

pub const LINUX_APPIMAGE_BASENAME: &str = "NebulaLauncher.AppImage";
pub const DESKTOP_ENTRY_FILENAME: &str = "nebula-launcher.desktop";
pub const ICON_BASENAME: &str = "nebula-launcher.png";
pub const GITHUB_RELEASES_PREFIX: &str =
    "https://github.com/fonduev/Rust-Nebula-Launcher/releases/";

pub const ICON_32_PNG: &[u8] = include_bytes!("../../src-tauri/icons/32x32.png");
pub const ICON_128_PNG: &[u8] = include_bytes!("../../src-tauri/icons/128x128.png");
pub const ICON_256_PNG: &[u8] = include_bytes!("../../src-tauri/icons/128x128@2x.png");

#[derive(Debug, Clone, Copy)]
pub struct LinuxCopySet {
    pub subtitle: &'static str,
    pub badge: &'static str,
    pub step_welcome: &'static str,
    pub step_options: &'static str,
    pub step_install: &'static str,
    pub step_done: &'static str,
    pub version_label: &'static str,
    pub version_loading: &'static str,
    pub version_error: &'static str,
    pub welcome_body: &'static str,
    pub continue_btn: &'static str,
    pub back_btn: &'static str,
    pub install_dir_label: &'static str,
    pub choose_folder: &'static str,
    pub picker_fallback: &'static str,
    pub opt_app_menu: &'static str,
    pub opt_desktop: &'static str,
    pub opt_protocol: &'static str,
    pub terms_prefix: &'static str,
    pub terms_link: &'static str,
    pub terms_mid: &'static str,
    pub privacy_link: &'static str,
    pub install_btn: &'static str,
    pub cancel_btn: &'static str,
    pub cancelled_msg: &'static str,
    pub retry_btn: &'static str,
    pub direct_downloads: &'static str,
    pub close_btn: &'static str,
    pub checking: &'static str,
    pub downloading_prefix: &'static str,
    pub verifying: &'static str,
    pub installing: &'static str,
    pub done_title: &'static str,
    pub done_body: &'static str,
    pub launch_btn: &'static str,
    pub disclaimer: &'static str,
    pub uninstall_title: &'static str,
    pub uninstall_body: &'static str,
    pub uninstall_keep_data: &'static str,
    pub uninstall_purge: &'static str,
    pub uninstall_btn: &'static str,
    pub uninstall_done: &'static str,
    pub err_invalid_dir: &'static str,
    pub err_manifest: &'static str,
    pub err_download: &'static str,
    pub err_checksum: &'static str,
    pub err_signature: &'static str,
    pub err_install: &'static str,
    pub err_launch: &'static str,
    pub desktop_comment: &'static str,
}

pub fn linux_copy_for_lang(is_spanish: bool) -> LinuxCopySet {
    if is_spanish {
        LinuxCopySet {
            subtitle: "Instalador para Linux (sin permisos de administrador)",
            badge: "Linux x64",
            step_welcome: "Bienvenida",
            step_options: "Opciones",
            step_install: "Instalación",
            step_done: "Listo",
            version_label: "Versión disponible",
            version_loading: "Consultando...",
            version_error: "Sin conexión",
            welcome_body: "Descargará e instalará Nebula Launcher en tu carpeta personal, listo para abrir desde tu menú de aplicaciones.",
            continue_btn: "Continuar",
            back_btn: "Atrás",
            install_dir_label: "CARPETA DE INSTALACIÓN",
            choose_folder: "Elegir",
            picker_fallback: "No se encontró selector gráfico; puedes escribir la ruta directamente.",
            opt_app_menu: "Crear acceso directo en el menú de aplicaciones",
            opt_desktop: "Crear acceso directo en el Escritorio",
            opt_protocol: "Registrar enlaces nebula:// para verificar tu correo",
            terms_prefix: "Acepto los ",
            terms_link: "Términos y EULA",
            terms_mid: " y la ",
            privacy_link: "Política de Privacidad",
            install_btn: "Instalar Nebula Launcher",
            cancel_btn: "Cancelar",
            cancelled_msg: "Instalación cancelada. No se realizaron cambios.",
            retry_btn: "Reintentar",
            direct_downloads: "Descargas directas",
            close_btn: "Cerrar",
            checking: "Buscando la última versión...",
            downloading_prefix: "Descargando Nebula Launcher",
            verifying: "Verificando seguridad e integridad...",
            installing: "Instalando en tu carpeta personal...",
            done_title: "Nebula Launcher está listo",
            done_body: "Ya puedes abrirlo desde aquí o desde tu menú de aplicaciones.",
            launch_btn: "Abrir Nebula Launcher",
            disclaimer: "No es un producto oficial de Minecraft · No afiliado con Mojang ni Microsoft.",
            uninstall_title: "Desinstalar Nebula Launcher",
            uninstall_body: "Se quitará la aplicación, los accesos directos y los iconos instalados.",
            uninstall_keep_data: "Tus instancias, mundos, cuentas y ajustes se conservarán.",
            uninstall_purge: "También borrar mis datos guardados (irreversible)",
            uninstall_btn: "Desinstalar",
            uninstall_done: "Nebula Launcher fue desinstalado correctamente.",
            err_invalid_dir: "La carpeta de instalación no es válida. Elige una ruta absoluta dentro de tu usuario.",
            err_manifest: "No se pudo consultar la última versión. Revisa tu conexión o usa Descargas directas.",
            err_download: "No se pudo descargar Nebula Launcher. Revisa tu conexión o usa Descargas directas.",
            err_checksum: "La comprobación del archivo falló. El archivo temporal fue eliminado.",
            err_signature: "No se pudo confirmar la autenticidad del archivo. El archivo temporal fue eliminado.",
            err_install: "No se pudo completar la instalación en la carpeta elegida.",
            err_launch: "No se pudo abrir Nebula Launcher automáticamente.",
            desktop_comment: "Launcher independiente de Minecraft",
        }
    } else {
        LinuxCopySet {
            subtitle: "Linux installer (user space, no admin password needed)",
            badge: "Linux x64",
            step_welcome: "Welcome",
            step_options: "Options",
            step_install: "Install",
            step_done: "Done",
            version_label: "Available version",
            version_loading: "Checking...",
            version_error: "Offline",
            welcome_body: "Downloads and installs Nebula Launcher inside your home folder, ready to open from your applications menu.",
            continue_btn: "Continue",
            back_btn: "Back",
            install_dir_label: "INSTALL LOCATION",
            choose_folder: "Browse",
            picker_fallback: "No graphical folder picker found; you can type the path directly.",
            opt_app_menu: "Create application menu shortcut",
            opt_desktop: "Create Desktop shortcut",
            opt_protocol: "Register nebula:// links for email verification",
            terms_prefix: "I agree to the ",
            terms_link: "Terms & EULA",
            terms_mid: " and ",
            privacy_link: "Privacy Policy",
            install_btn: "Install Nebula Launcher",
            cancel_btn: "Cancel",
            cancelled_msg: "Installation cancelled. No changes were made.",
            retry_btn: "Retry",
            direct_downloads: "Direct downloads",
            close_btn: "Close",
            checking: "Checking for the latest version...",
            downloading_prefix: "Downloading Nebula Launcher",
            verifying: "Verifying integrity and authenticity...",
            installing: "Installing in your home folder...",
            done_title: "Nebula Launcher is ready",
            done_body: "You can open it now or from your applications menu.",
            launch_btn: "Open Nebula Launcher",
            disclaimer: "Not an official Minecraft product · Not affiliated with Mojang or Microsoft.",
            uninstall_title: "Uninstall Nebula Launcher",
            uninstall_body: "Removes the application, shortcuts, and installed icons.",
            uninstall_keep_data: "Your instances, worlds, accounts, and settings will be kept.",
            uninstall_purge: "Also delete my saved data (irreversible)",
            uninstall_btn: "Uninstall",
            uninstall_done: "Nebula Launcher was uninstalled cleanly.",
            err_invalid_dir: "Invalid install folder. Choose an absolute path inside your home folder.",
            err_manifest: "Could not check for the latest release. Check your connection or use Direct downloads.",
            err_download: "Failed to download Nebula Launcher. Check your connection or use Direct downloads.",
            err_checksum: "File verification failed. The temporary file was removed.",
            err_signature: "Could not confirm file authenticity. The temporary file was removed.",
            err_install: "Could not finish installing into the chosen folder.",
            err_launch: "Could not open Nebula Launcher automatically.",
            desktop_comment: "Independent Minecraft launcher",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinuxPaths {
    pub default_install_dir: PathBuf,
    pub applications_dir: PathBuf,
    pub icons_hicolor_dir: PathBuf,
    pub desktop_dir: PathBuf,
    pub sandbox_data_dir: PathBuf,
    pub config_data_dir: PathBuf,
    pub webview_data_dir: PathBuf,
}

#[derive(Debug, Clone)]
pub struct LinuxInstallOptions {
    pub install_dir: PathBuf,
    pub create_app_menu: bool,
    pub create_desktop_shortcut: bool,
    pub register_protocol: bool,
    pub is_spanish: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinuxInstallReport {
    pub appimage_path: PathBuf,
    pub desktop_menu_path: Option<PathBuf>,
    pub desktop_shortcut_path: Option<PathBuf>,
    pub icons_installed: Vec<PathBuf>,
    pub version: String,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinuxUninstallReport {
    pub removed_paths: Vec<PathBuf>,
    pub user_data_preserved: bool,
}

/// Validates user-supplied install directories against traversal, control chars, relative paths, and roots.
pub fn validate_install_dir(dir: &Path) -> Result<PathBuf, String> {
    let raw = dir.to_string_lossy();
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Empty install path".to_string());
    }
    if trimmed.chars().any(|c| c == '\0' || c == '\n' || c == '\r' || c.is_control()) {
        return Err("Install path contains invalid control characters".to_string());
    }
    let candidate = PathBuf::from(trimmed);
    if !candidate.is_absolute() {
        return Err("Install path must be absolute".to_string());
    }
    for comp in candidate.components() {
        if matches!(comp, Component::ParentDir) {
            return Err("Install path must not contain '..'".to_string());
        }
    }
    let non_root_parts = candidate
        .components()
        .filter(|c| matches!(c, Component::Normal(_)))
        .count();
    if non_root_parts == 0 {
        return Err("Install path cannot be the filesystem root".to_string());
    }
    let s = candidate.to_string_lossy().replace('\\', "/");
    let low = s.trim_end_matches('/').to_ascii_lowercase();
    for forbidden in [
        "/bin", "/sbin", "/usr", "/etc", "/lib", "/lib64", "/var", "/opt", "/boot", "/dev",
        "/proc", "/sys",
    ] {
        if low == forbidden {
            return Err("Install path cannot be a system directory".to_string());
        }
    }
    let normalized = candidate
        .to_string_lossy()
        .trim_end_matches(['/', '\\'])
        .to_string();
    Ok(PathBuf::from(normalized))
}

/// Pure XDG/Desktop path resolver so unit tests cover all fallbacks on Windows and Linux.
pub fn resolve_linux_paths_from_env(
    home: &Path,
    xdg_data_home: Option<&str>,
    xdg_config_home: Option<&str>,
    xdg_user_desktop: Option<&str>,
    existing_desktop_names: &[&str],
) -> LinuxPaths {
    let data_home = xdg_data_home
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".local").join("share"));
    let config_home = xdg_config_home
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".config"));

    let home_norm = home.to_string_lossy().trim_end_matches(['/', '\\']).to_string();
    let desktop_dir = xdg_user_desktop
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.trim_end_matches(['/', '\\']) != home_norm)
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            for name in ["Desktop", "Escritorio"] {
                if existing_desktop_names.contains(&name) {
                    return home.join(name);
                }
            }
            home.join("Desktop")
        });

    let default_install_dir = data_home.join("nebula-launcher");
    let sandbox_data_dir = default_install_dir.join("Nebula-Minecraft-Sandbox");

    LinuxPaths {
        default_install_dir,
        applications_dir: data_home.join("applications"),
        icons_hicolor_dir: data_home.join("icons").join("hicolor"),
        desktop_dir,
        sandbox_data_dir,
        config_data_dir: config_home.join("nebula-launcher"),
        webview_data_dir: data_home.join("com.nebula.launcher"),
    }
}

pub fn resolve_linux_paths() -> LinuxPaths {
    let home = std::env::var("HOME")
        .ok()
        .or_else(|| std::env::var("USERPROFILE").ok())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/tmp"));

    let xdg_data_home = std::env::var("XDG_DATA_HOME").ok();
    let xdg_config_home = std::env::var("XDG_CONFIG_HOME").ok();

    let xdg_user_desktop = Command::new("xdg-user-dir")
        .arg("DESKTOP")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string());

    let mut existing = Vec::new();
    for name in ["Desktop", "Escritorio"] {
        if home.join(name).is_dir() {
            existing.push(name);
        }
    }

    resolve_linux_paths_from_env(
        &home,
        xdg_data_home.as_deref(),
        xdg_config_home.as_deref(),
        xdg_user_desktop.as_deref(),
        &existing,
    )
}

/// Escapes an executable path for a double-quoted field in a freedesktop `.desktop` `Exec=` key.
/// Specification rules: escape `\`, `"`, `` ` ``, `$`, and double `%` to prevent field-code injection.
pub fn escape_desktop_exec_arg(path: &Path) -> Result<String, String> {
    let raw = path.to_string_lossy();
    if raw.is_empty() || raw.chars().any(|c| c == '\0' || c == '\n' || c == '\r' || c.is_control()) {
        return Err("Executable path contains invalid control characters".to_string());
    }
    let mut out = String::with_capacity(raw.len() + 8);
    for ch in raw.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '`' => out.push_str("\\`"),
            '$' => out.push_str("\\$"),
            '%' => out.push_str("%%"),
            _ => out.push(ch),
        }
    }
    Ok(out)
}

pub fn generate_desktop_entry(
    appimage_path: &Path,
    register_protocol: bool,
    is_spanish: bool,
) -> Result<String, String> {
    let escaped = escape_desktop_exec_arg(appimage_path)?;
    let comment = linux_copy_for_lang(is_spanish).desktop_comment;
    let mut lines = vec![
        "[Desktop Entry]".to_string(),
        "Type=Application".to_string(),
        "Version=1.0".to_string(),
        "Name=Nebula Launcher".to_string(),
        format!("Comment={comment}"),
        format!("Exec=\"{escaped}\" %U"),
        "Icon=nebula-launcher".to_string(),
        "Terminal=false".to_string(),
        "Categories=Game;".to_string(),
        "StartupWMClass=nebula-launcher".to_string(),
    ];
    if register_protocol {
        lines.push("MimeType=x-scheme-handler/nebula;".to_string());
    }
    lines.push(String::new());
    Ok(lines.join("\n"))
}

pub fn compute_sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

pub fn parse_sha256sums(raw: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.splitn(2, char::is_whitespace);
        let Some(hash) = parts.next() else { continue };
        let Some(rest) = parts.next() else { continue };
        let hash = hash.trim().to_ascii_lowercase();
        if hash.len() != 64 || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
            continue;
        }
        let file = rest.trim().trim_start_matches('*').trim();
        let name = Path::new(file)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(file);
        if !name.is_empty() {
            map.insert(name.to_string(), hash);
        }
    }
    map
}

pub fn verify_bytes_sha256_against_sums(
    bytes: &[u8],
    asset_filename: &str,
    sums_text: &str,
) -> Result<(), String> {
    let sums = parse_sha256sums(sums_text);
    let base = Path::new(asset_filename)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(asset_filename);
    let normalized = base.replace(' ', ".");
    let expected = sums
        .get(base)
        .or_else(|| sums.get(&normalized))
        .ok_or_else(|| format!("Asset '{base}' not found in SHA256SUMS.txt"))?;
    let actual = compute_sha256_hex(bytes);
    if !actual.eq_ignore_ascii_case(expected) {
        return Err(format!(
            "SHA-256 mismatch for '{base}': expected {expected}, got {actual}"
        ));
    }
    Ok(())
}

/// Strict validation ensuring online-only artifacts come strictly from official HTTPS GitHub Releases.
pub fn validate_github_release_url(url: &str) -> Result<(), String> {
    validate_allowed_https_url(url)?;
    if !url.trim().starts_with(GITHUB_RELEASES_PREFIX) {
        return Err(format!(
            "Release URL must start with {GITHUB_RELEASES_PREFIX}"
        ));
    }
    Ok(())
}

pub fn parse_latest_linux_json(raw: &str) -> Result<ParsedRelease, String> {
    let rel = parse_latest_json_for_platform(raw, &["linux-x86_64-appimage", "linux-x86_64"])?;
    validate_github_release_url(&rel.url)?;
    Ok(rel)
}

pub fn fetch_latest_linux_release(client: &Client) -> Result<ParsedRelease, String> {
    validate_github_release_url(LATEST_JSON_URL)?;
    let resp = client
        .get(LATEST_JSON_URL)
        .header("Accept", "application/json")
        .send()
        .map_err(|e| format!("Network error: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    let body = resp.text().map_err(|e| format!("Body read error: {e}"))?;
    parse_latest_linux_json(&body)
}

pub fn fetch_sha256sums(client: &Client) -> Result<String, String> {
    validate_github_release_url(SHA256SUMS_LATEST_URL)?;
    let resp = client
        .get(SHA256SUMS_LATEST_URL)
        .send()
        .map_err(|e| format!("SHA256SUMS network error: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("SHA256SUMS HTTP {}", resp.status()));
    }
    resp.text().map_err(|e| format!("SHA256SUMS read error: {e}"))
}

pub fn fetch_signature_fallback(client: &Client, asset_url: &str) -> Result<String, String> {
    let sig_url = format!("{}.sig", asset_url.trim());
    validate_github_release_url(&sig_url)?;
    let resp = client
        .get(&sig_url)
        .send()
        .map_err(|e| format!("Signature network error: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Signature HTTP {}", resp.status()));
    }
    let text = resp.text().map_err(|e| format!("Signature read error: {e}"))?;
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return Err("Empty signature file".to_string());
    }
    Ok(trimmed)
}

/// Verifies BOTH SHA-256 against `SHA256SUMS.txt` AND the Ed25519 minisign signature (fail-closed).
pub fn verify_double(
    bytes: &[u8],
    asset_filename: &str,
    sums_text: &str,
    signature_b64: &str,
    pubkey_b64: &str,
) -> Result<(), String> {
    verify_bytes_sha256_against_sums(bytes, asset_filename, sums_text)
        .map_err(|e| format!("SHA256_ERR: {e}"))?;
    if signature_b64.trim().is_empty() {
        return Err("SIG_ERR: Missing signature".to_string());
    }
    verify_minisign_signature(bytes, signature_b64, pubkey_b64)
        .map_err(|e| format!("SIG_ERR: {e}"))?;
    Ok(())
}

pub fn download_and_verify_linux_appimage<F>(
    release: &ParsedRelease,
    cancel: &Arc<AtomicBool>,
    mut on_progress: F,
) -> Result<(PathBuf, Vec<u8>), String>
where
    F: FnMut(u64, u64),
{
    validate_github_release_url(&release.url)?;
    let client = build_http_client()?;
    let sums_text = fetch_sha256sums(&client)?;
    let sig_b64 = if release.signature.trim().is_empty() {
        fetch_signature_fallback(&client, &release.url)?
    } else {
        release.signature.trim().to_string()
    };

    let mut resp = client
        .get(&release.url)
        .send()
        .map_err(|e| format!("Download request error: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("AppImage HTTP {}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(0);
    let temp_path = std::env::temp_dir().join(format!(
        "NebulaLauncher-{}.AppImage.part",
        release
            .version
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-'))
            .collect::<String>()
    ));
    let mut file = File::create(&temp_path).map_err(|e| format!("Temp file error: {e}"))?;
    let mut bytes = Vec::with_capacity(total.min(192 * 1024 * 1024) as usize);
    let mut buf = [0u8; 64 * 1024];
    let mut downloaded = 0u64;
    let mut last_reported = 0u64;

    on_progress(0, total);
    loop {
        if cancel.load(Ordering::SeqCst) {
            let _ = fs::remove_file(&temp_path);
            return Err("__CANCELLED__".to_string());
        }
        let n = resp.read(&mut buf).map_err(|e| {
            let _ = fs::remove_file(&temp_path);
            format!("Read error: {e}")
        })?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| {
            let _ = fs::remove_file(&temp_path);
            format!("Write error: {e}")
        })?;
        bytes.extend_from_slice(&buf[..n]);
        downloaded += n as u64;
        if downloaded - last_reported >= 64 * 1024 || (total > 0 && downloaded >= total) {
            last_reported = downloaded;
            on_progress(downloaded, total);
        }
    }
    file.flush().map_err(|e| format!("Flush error: {e}"))?;
    drop(file);

    let asset_name = release
        .url
        .rsplit('/')
        .next()
        .unwrap_or(LINUX_APPIMAGE_BASENAME);

    if let Err(e) = verify_double(&bytes, asset_name, &sums_text, &sig_b64, EMBEDDED_PUBKEY_B64) {
        let _ = fs::remove_file(&temp_path);
        return Err(e);
    }

    on_progress(downloaded, total.max(downloaded));
    Ok((temp_path, bytes))
}

fn write_file_atomic(dest: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("mkdir {}: {e}", parent.display()))?;
    }
    let tmp = dest.with_extension(format!(
        "{}.tmp",
        dest.extension().and_then(|e| e.to_str()).unwrap_or("part")
    ));
    let mut f = File::create(&tmp).map_err(|e| format!("create {}: {e}", tmp.display()))?;
    f.write_all(bytes)
        .map_err(|e| format!("write {}: {e}", tmp.display()))?;
    f.flush().map_err(|e| format!("flush {}: {e}", tmp.display()))?;
    drop(f);
    fs::rename(&tmp, dest).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("rename {}: {e}", dest.display())
    })
}

#[cfg(unix)]
fn chmod_0755(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    let mut perms = fs::metadata(path)
        .map_err(|e| format!("stat {}: {e}", path.display()))?
        .permissions();
    perms.set_mode(0o755);
    fs::set_permissions(path, perms).map_err(|e| format!("chmod {}: {e}", path.display()))
}

#[cfg(not(unix))]
fn chmod_0755(_path: &Path) -> Result<(), String> {
    Ok(())
}

pub fn install_linux_from_bytes(
    appimage_bytes: &[u8],
    options: &LinuxInstallOptions,
    paths: &LinuxPaths,
    version: &str,
    run_desktop_hooks: bool,
) -> Result<LinuxInstallReport, String> {
    let valid_dir = validate_install_dir(&options.install_dir)?;
    fs::create_dir_all(&valid_dir)
        .map_err(|e| format!("mkdir {}: {e}", valid_dir.display()))?;

    let appimage_path = valid_dir.join(LINUX_APPIMAGE_BASENAME);
    write_file_atomic(&appimage_path, appimage_bytes)?;
    chmod_0755(&appimage_path)?;

    let desktop_content = generate_desktop_entry(
        &appimage_path,
        options.register_protocol,
        options.is_spanish,
    )?;

    let mut icons_installed = Vec::new();
    let mut desktop_menu_path = None;
    let mut desktop_shortcut_path = None;
    let mut warnings = Vec::new();

    if options.create_app_menu || options.register_protocol {
        for (size_dir, png) in [
            ("32x32", ICON_32_PNG),
            ("128x128", ICON_128_PNG),
            ("256x256", ICON_256_PNG),
        ] {
            let icon_dest = paths
                .icons_hicolor_dir
                .join(size_dir)
                .join("apps")
                .join(ICON_BASENAME);
            write_file_atomic(&icon_dest, png)?;
            icons_installed.push(icon_dest);
        }

        let menu_path = paths.applications_dir.join(DESKTOP_ENTRY_FILENAME);
        write_file_atomic(&menu_path, desktop_content.as_bytes())?;
        desktop_menu_path = Some(menu_path);
    }

    if options.create_desktop_shortcut {
        let shortcut_path = paths.desktop_dir.join(DESKTOP_ENTRY_FILENAME);
        write_file_atomic(&shortcut_path, desktop_content.as_bytes())?;
        chmod_0755(&shortcut_path)?;
        desktop_shortcut_path = Some(shortcut_path);
    }

    if run_desktop_hooks {
        if options.register_protocol {
            if Command::new("xdg-mime")
                .args(["default", DESKTOP_ENTRY_FILENAME, "x-scheme-handler/nebula"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .is_err()
            {
                warnings.push("xdg-mime not available".to_string());
            }
        }
        if Command::new("update-desktop-database")
            .arg(&paths.applications_dir)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_err()
        {
            warnings.push("update-desktop-database not available".to_string());
        }
    }

    Ok(LinuxInstallReport {
        appimage_path,
        desktop_menu_path,
        desktop_shortcut_path,
        icons_installed,
        version: version.to_string(),
        warnings,
    })
}

/// Removes Nebula binaries, shortcuts, and icons.
/// Protects user instances, worlds, accounts, and config unless `delete_user_data` is explicitly true.
pub fn uninstall_linux_at_paths(
    install_dir: &Path,
    paths: &LinuxPaths,
    home: &Path,
    delete_user_data: bool,
    run_desktop_hooks: bool,
) -> Result<LinuxUninstallReport, String> {
    let mut removed = Vec::new();
    let appimage = install_dir.join(LINUX_APPIMAGE_BASENAME);
    if appimage.is_file() {
        fs::remove_file(&appimage).map_err(|e| format!("remove {}: {e}", appimage.display()))?;
        removed.push(appimage);
    }

    let menu_entry = paths.applications_dir.join(DESKTOP_ENTRY_FILENAME);
    if menu_entry.is_file() {
        fs::remove_file(&menu_entry)
            .map_err(|e| format!("remove {}: {e}", menu_entry.display()))?;
        removed.push(menu_entry);
    }

    for shortcut in [
        paths.desktop_dir.join(DESKTOP_ENTRY_FILENAME),
        home.join("Desktop").join(DESKTOP_ENTRY_FILENAME),
        home.join("Escritorio").join(DESKTOP_ENTRY_FILENAME),
    ] {
        if shortcut.is_file() && !removed.contains(&shortcut) {
            fs::remove_file(&shortcut)
                .map_err(|e| format!("remove {}: {e}", shortcut.display()))?;
            removed.push(shortcut);
        }
    }

    for size_dir in ["32x32", "128x128", "256x256"] {
        let icon = paths
            .icons_hicolor_dir
            .join(size_dir)
            .join("apps")
            .join(ICON_BASENAME);
        if icon.is_file() {
            fs::remove_file(&icon).map_err(|e| format!("remove {}: {e}", icon.display()))?;
            removed.push(icon);
        }
    }

    if delete_user_data {
        for dir in [
            &paths.sandbox_data_dir,
            &paths.config_data_dir,
            &paths.webview_data_dir,
        ] {
            if dir.is_dir() {
                fs::remove_dir_all(dir).map_err(|e| format!("remove {}: {e}", dir.display()))?;
                removed.push(dir.clone());
            }
        }
        if install_dir.is_dir()
            && fs::read_dir(install_dir)
                .map(|mut d| d.next().is_none())
                .unwrap_or(false)
        {
            let _ = fs::remove_dir(install_dir);
        }
    }

    if run_desktop_hooks {
        let _ = Command::new("update-desktop-database")
            .arg(&paths.applications_dir)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }

    Ok(LinuxUninstallReport {
        removed_paths: removed,
        user_data_preserved: !delete_user_data,
    })
}

pub fn pick_linux_folder(current: &Path, title: &str) -> Result<Option<PathBuf>, String> {
    let start = current.to_string_lossy();
    if let Ok(out) = Command::new("zenity")
        .args([
            "--file-selection",
            "--directory",
            "--title",
            title,
            "--filename",
            &format!("{start}/"),
        ])
        .output()
    {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            return Ok(if s.is_empty() { None } else { Some(PathBuf::from(s)) });
        }
        if out.status.code() == Some(1) {
            return Ok(None);
        }
    }
    if let Ok(out) = Command::new("kdialog")
        .args(["--getexistingdirectory", start.as_ref(), "--title", title])
        .output()
    {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            return Ok(if s.is_empty() { None } else { Some(PathBuf::from(s)) });
        }
        if out.status.code() == Some(1) {
            return Ok(None);
        }
    }
    Err("picker_unavailable".to_string())
}

pub fn open_url_linux(url: &str) {
    let _ = Command::new("xdg-open")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

pub fn launch_appimage_detached(appimage_path: &Path) -> Result<(), String> {
    let mut cmd = Command::new(appimage_path);
    if let Some(parent) = appimage_path.parent() {
        cmd.current_dir(parent);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("launch {}: {e}", appimage_path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::engine::general_purpose::STANDARD;
    use base64::Engine;
    use blake2::{Blake2b512, Digest as Blake2Digest};
    use ed25519_dalek::{Signer, SigningKey};

    fn make_temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "nebula_linux_inst_{}_{}",
            name,
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Generates an ephemeral test-only minisign Ed25519 keypair and prehashed `ED` signature.
    fn make_ephemeral_minisign_pair(data: &[u8]) -> (String, String) {
        let seed = [0x42u8; 32]; // Ephemeral deterministic unit-test seed (not a real secret)
        let signing_key = SigningKey::from_bytes(&seed);
        let verifying_key = signing_key.verifying_key();
        let key_id: [u8; 8] = [0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08];

        // Pubkey binary: "Ed" (2) + key_id (8) + pk (32) = 42 bytes
        let mut pk_bin = Vec::with_capacity(42);
        pk_bin.extend_from_slice(b"Ed");
        pk_bin.extend_from_slice(&key_id);
        pk_bin.extend_from_slice(verifying_key.as_bytes());
        let pk_text = format!(
            "untrusted comment: ephemeral test key\n{}\n",
            STANDARD.encode(&pk_bin)
        );
        let pk_b64 = STANDARD.encode(pk_text.as_bytes());

        // Prehash data with Blake2b-512 (minisign "ED")
        let mut hasher = Blake2b512::new();
        hasher.update(data);
        let digest = hasher.finalize();
        let sig = signing_key.sign(&digest);

        let mut sig_bin = Vec::with_capacity(74);
        sig_bin.extend_from_slice(b"ED");
        sig_bin.extend_from_slice(&key_id);
        sig_bin.extend_from_slice(&sig.to_bytes());

        let trusted_comment = "ephemeral-test";
        let mut global_msg = Vec::with_capacity(64 + trusted_comment.len());
        global_msg.extend_from_slice(&sig.to_bytes());
        global_msg.extend_from_slice(trusted_comment.as_bytes());
        let global_sig = signing_key.sign(&global_msg);

        let sig_text = format!(
            "untrusted comment: ephemeral test signature\n{}\ntrusted comment: {trusted_comment}\n{}\n",
            STANDARD.encode(&sig_bin),
            STANDARD.encode(global_sig.to_bytes())
        );
        let sig_b64 = STANDARD.encode(sig_text.as_bytes());
        (pk_b64, sig_b64)
    }

    #[test]
    fn parses_linux_latest_json_and_rejects_bad_entries() {
        let valid = r#"{
            "version": "v0.1.6",
            "notes": "Nebula Launcher v0.1.6",
            "pub_date": "2026-12-30T20:00:00Z",
            "platforms": {
                "linux-x86_64": {
                    "signature": "c2ln",
                    "url": "https://github.com/fonduev/Rust-Nebula-Launcher/releases/download/v0.1.6/Nebula.Launcher_0.1.6_amd64.AppImage"
                }
            }
        }"#;
        let parsed = parse_latest_linux_json(valid).unwrap();
        assert_eq!(parsed.version, "0.1.6");
        assert!(parsed.url.ends_with(".AppImage"));
        assert_eq!(parsed.signature, "c2ln");

        assert!(parse_latest_linux_json("{corrupt").is_err());
        let missing = r#"{"version":"0.1.6","platforms":{"windows-x86_64":{"url":"https://github.com/fonduev/Rust-Nebula-Launcher/releases/download/v0.1.6/a.exe","signature":"x"}}}"#;
        assert!(parse_latest_linux_json(missing).is_err());
    }

    #[test]
    fn enforces_strict_https_and_github_domain_allowlist() {
        assert!(validate_allowed_https_url("https://github.com/fonduev/Rust-Nebula-Launcher/releases/latest/download/latest.json").is_ok());
        assert!(validate_allowed_https_url("https://objects.githubusercontent.com/github-production-release-asset/123").is_ok());
        assert!(validate_allowed_https_url("https://release-assets.githubusercontent.com/assets/123").is_ok());

        assert!(validate_allowed_https_url("http://github.com/fonduev/Rust-Nebula-Launcher/releases/x").is_err());
        assert!(validate_allowed_https_url("https://evil.example/Nebula.AppImage").is_err());
        assert!(validate_allowed_https_url("https://github.com.evil.example/a").is_err());
        assert!(validate_allowed_https_url("https://user:pass@github.com/a").is_err());
        assert!(validate_github_release_url("https://objects.githubusercontent.com/file").is_err());
    }

    #[test]
    fn validates_sha256sums_and_double_signature_with_ephemeral_key() {
        let payload = b"nebula linux appimage test payload";
        let (pk_b64, sig_b64) = make_ephemeral_minisign_pair(payload);
        let good_hash = compute_sha256_hex(payload);
        let sums = format!(
            "# release checksums\n{good_hash}  Nebula.Launcher_0.1.6_amd64.AppImage\n"
        );

        // Valid SHA-256 + valid signature
        assert!(verify_double(
            payload,
            "Nebula.Launcher_0.1.6_amd64.AppImage",
            &sums,
            &sig_b64,
            &pk_b64
        )
        .is_ok());

        // Space -> dot normalization
        assert!(verify_bytes_sha256_against_sums(
            payload,
            "Nebula Launcher_0.1.6_amd64.AppImage",
            &sums
        )
        .is_ok());

        // Tampered file fails SHA-256 AND signature
        assert!(verify_double(
            b"tampered appimage",
            "Nebula.Launcher_0.1.6_amd64.AppImage",
            &sums,
            &sig_b64,
            &pk_b64
        )
        .is_err());
        assert!(verify_minisign_signature(b"tampered appimage", &sig_b64, &pk_b64).is_err());

        // Missing file in SHA256SUMS
        assert!(verify_bytes_sha256_against_sums(payload, "Missing.AppImage", &sums).is_err());

        // Corrupt or missing signature fails closed even with valid SHA-256
        assert!(verify_double(
            payload,
            "Nebula.Launcher_0.1.6_amd64.AppImage",
            &sums,
            "not-a-valid-signature",
            &pk_b64
        )
        .is_err());
        assert!(verify_double(
            payload,
            "Nebula.Launcher_0.1.6_amd64.AppImage",
            &sums,
            "",
            &pk_b64
        )
        .is_err());
    }

    #[test]
    fn generates_and_escapes_desktop_entry_safely() {
        let tricky = Path::new("/home/José \"Pro\"/Apps $1/Nebula `Test` %f/NebulaLauncher.AppImage");
        let entry = generate_desktop_entry(tricky, true, true).unwrap();
        assert!(entry.contains("Type=Application"));
        assert!(entry.contains("Icon=nebula-launcher"));
        assert!(entry.contains("MimeType=x-scheme-handler/nebula;"));
        assert!(entry.contains(
            "Exec=\"/home/José \\\"Pro\\\"/Apps \\$1/Nebula \\`Test\\` %%f/NebulaLauncher.AppImage\" %U"
        ));
        assert!(entry.contains("Comment=Launcher independiente de Minecraft"));

        let no_proto = generate_desktop_entry(
            Path::new("/home/u/nebula/NebulaLauncher.AppImage"),
            false,
            false,
        )
        .unwrap();
        assert!(!no_proto.contains("MimeType="));
        assert!(no_proto.contains("Comment=Independent Minecraft launcher"));

        assert!(escape_desktop_exec_arg(Path::new("/home/u/bad\nExec=evil")).is_err());
    }

    #[test]
    fn resolves_xdg_and_desktop_fallbacks() {
        let home = Path::new("/home/alex");
        let p_xdg = resolve_linux_paths_from_env(
            home,
            Some("/custom/data"),
            Some("/custom/config"),
            Some("/home/alex/MiEscritorio"),
            &["Desktop"],
        );
        assert_eq!(p_xdg.default_install_dir, PathBuf::from("/custom/data/nebula-launcher"));
        assert_eq!(p_xdg.applications_dir, PathBuf::from("/custom/data/applications"));
        assert_eq!(p_xdg.desktop_dir, PathBuf::from("/home/alex/MiEscritorio"));
        assert_eq!(p_xdg.config_data_dir, PathBuf::from("/custom/config/nebula-launcher"));

        let p_es =
            resolve_linux_paths_from_env(home, None, None, Some("/home/alex"), &["Escritorio"]);
        assert_eq!(p_es.desktop_dir, home.join("Escritorio"));

        let p_en = resolve_linux_paths_from_env(home, None, None, None, &[]);
        assert_eq!(p_en.desktop_dir, home.join("Desktop"));
        assert_eq!(
            p_en.default_install_dir,
            home.join(".local").join("share").join("nebula-launcher")
        );
    }

    #[test]
    fn uninstall_protects_user_data_by_default() {
        let tmp = make_temp("uninstall");
        let home = tmp.join("home");
        let paths = resolve_linux_paths_from_env(&home, None, None, None, &["Escritorio"]);
        let install_dir = paths.default_install_dir.clone();

        let world_file = paths
            .sandbox_data_dir
            .join("instances/Demo/saves/World1/level.dat");
        fs::create_dir_all(world_file.parent().unwrap()).unwrap();
        fs::write(&world_file, b"world-bytes").unwrap();
        let cfg_file = paths.config_data_dir.join("sessions/acc.bin");
        fs::create_dir_all(cfg_file.parent().unwrap()).unwrap();
        fs::write(&cfg_file, b"session").unwrap();

        let opts = LinuxInstallOptions {
            install_dir: install_dir.clone(),
            create_app_menu: true,
            create_desktop_shortcut: true,
            register_protocol: true,
            is_spanish: true,
        };
        let report =
            install_linux_from_bytes(b"fake-appimage", &opts, &paths, "0.1.6", false).unwrap();
        assert!(report.appimage_path.is_file());
        assert!(report.desktop_menu_path.as_ref().unwrap().is_file());
        assert!(report.desktop_shortcut_path.as_ref().unwrap().is_file());
        assert_eq!(report.icons_installed.len(), 3);

        let un = uninstall_linux_at_paths(&install_dir, &paths, &home, false, false).unwrap();
        assert!(un.user_data_preserved);
        assert!(!report.appimage_path.exists());
        assert!(!report.desktop_menu_path.as_ref().unwrap().exists());
        assert!(!report.desktop_shortcut_path.as_ref().unwrap().exists());
        for ic in &report.icons_installed {
            assert!(!ic.exists());
        }
        assert!(world_file.is_file());
        assert!(cfg_file.is_file());

        let purged = uninstall_linux_at_paths(&install_dir, &paths, &home, true, false).unwrap();
        assert!(!purged.user_data_preserved);
        assert!(!world_file.exists());
        assert!(!cfg_file.exists());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn rejects_invalid_or_traversal_install_dirs() {
        assert!(validate_install_dir(Path::new("")).is_err());
        assert!(validate_install_dir(Path::new("relative/nebula")).is_err());
        assert!(validate_install_dir(Path::new("/home/user/../etc")).is_err());
        assert!(validate_install_dir(Path::new("/")).is_err());
        assert!(validate_install_dir(Path::new("/usr")).is_err());
        assert!(validate_install_dir(Path::new("/home/user/bad\nname")).is_err());
        #[cfg(not(windows))]
        assert!(validate_install_dir(Path::new("/home/user/Nebula Launcher")).is_ok());
        #[cfg(windows)]
        assert!(validate_install_dir(Path::new(r"C:\Users\Demo\Nebula Launcher")).is_ok());
    }
}
