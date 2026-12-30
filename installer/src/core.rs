use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use minisign_verify::{PublicKey, Signature};
use reqwest::blocking::Client;
use serde::Deserialize;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

pub const LATEST_JSON_URL: &str =
    "https://github.com/fonduev/Rust-Nebula-Launcher/releases/latest/download/latest.json";
pub const DOWNLOAD_PAGE_URL: &str = "https://nebuladevstudios.com/download.html";
pub const EMBEDDED_PUBKEY_B64: &str = env!("NEBULA_UPDATER_PUBKEY");
pub const USER_AGENT: &str = concat!("NebulaSetup/", env!("CARGO_PKG_VERSION"));

#[derive(Debug, Clone, Deserialize)]
struct RawLatestManifest {
    version: String,
    #[serde(default)]
    notes: String,
    #[serde(default)]
    pub_date: String,
    platforms: HashMap<String, PlatformAsset>,
}

#[derive(Debug, Clone, Deserialize)]
struct PlatformAsset {
    url: String,
    signature: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedRelease {
    pub version: String,
    pub url: String,
    pub signature: String,
    pub notes: String,
    pub pub_date: String,
}

#[derive(Debug, Clone, Copy)]
pub struct CopySet {
    pub checking: &'static str,
    pub downloading_prefix: &'static str,
    pub verifying: &'static str,
    pub installing: &'static str,
    pub launching: &'static str,
    pub retry: &'static str,
    pub open_download: &'static str,
    pub err_manifest: &'static str,
    pub err_download: &'static str,
    pub err_signature: &'static str,
    pub err_install: &'static str,
    pub err_launch: &'static str,
}

pub fn copy_for_lang(is_spanish: bool) -> CopySet {
    if is_spanish {
        CopySet {
            checking: "Buscando la última versión...",
            downloading_prefix: "Descargando Nebula Launcher",
            verifying: "Verificando firma Ed25519...",
            installing: "Instalando...",
            launching: "Iniciando Nebula Launcher...",
            retry: "Reintentar",
            open_download: "Abrir página de descarga",
            err_manifest: "No se pudo consultar la última versión. Revisa tu conexión.",
            err_download: "Error descargando el instalador oficial.",
            err_signature: "La firma Ed25519 no es válida. El archivo temporal fue eliminado.",
            err_install: "La instalación silenciosa no terminó correctamente.",
            err_launch: "No se pudo iniciar Nebula Launcher automáticamente.",
        }
    } else {
        CopySet {
            checking: "Checking for the latest version...",
            downloading_prefix: "Downloading Nebula Launcher",
            verifying: "Verifying Ed25519 signature...",
            installing: "Installing...",
            launching: "Launching Nebula Launcher...",
            retry: "Retry",
            open_download: "Open download page",
            err_manifest: "Could not check for the latest release. Check your connection.",
            err_download: "Failed to download the official installer.",
            err_signature: "Ed25519 signature check failed. The temporary file was removed.",
            err_install: "Silent installation did not finish cleanly.",
            err_launch: "Could not launch Nebula Launcher automatically.",
        }
    }
}

pub fn detect_is_spanish() -> bool {
    #[cfg(windows)]
    {
        // Primary language ID 0x0A is LANG_SPANISH.
        let lang_id = unsafe { windows_sys::Win32::Globalization::GetUserDefaultUILanguage() };
        (lang_id & 0x03FF) == 0x0A
    }
    #[cfg(not(windows))]
    {
        true
    }
}

pub fn parse_latest_json(raw: &str) -> Result<ParsedRelease, String> {
    let manifest: RawLatestManifest =
        serde_json::from_str(raw).map_err(|e| format!("Invalid latest.json: {e}"))?;
    let version = manifest.version.trim().trim_start_matches(['v', 'V']).to_string();
    if version.is_empty()
        || !version
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '+'))
    {
        return Err(format!("Invalid version string in latest.json: '{version}'"));
    }

    let asset = manifest
        .platforms
        .get("windows-x86_64-nsis")
        .or_else(|| manifest.platforms.get("windows-x86_64"))
        .ok_or_else(|| "Missing windows-x86_64 entry in latest.json".to_string())?;

    let url = asset.url.trim().to_string();
    if !url.starts_with("https://") {
        return Err("Installer URL in latest.json must use https://".to_string());
    }
    let signature = asset.signature.trim().to_string();
    if signature.is_empty() {
        return Err("Missing Ed25519 signature in latest.json".to_string());
    }

    Ok(ParsedRelease {
        version,
        url,
        signature,
        notes: manifest.notes,
        pub_date: manifest.pub_date,
    })
}

fn decode_base64_utf8(input: &str) -> Result<String, String> {
    let bytes = STANDARD
        .decode(input.trim())
        .map_err(|e| format!("Base64 decode failed: {e}"))?;
    String::from_utf8(bytes).map_err(|e| format!("Invalid UTF-8 inside base64 payload: {e}"))
}

/// Verifies Tauri minisign Ed25519 signatures (identical to tauri-plugin-updater).
pub fn verify_minisign_signature(
    data: &[u8],
    signature_b64: &str,
    pubkey_b64: &str,
) -> Result<(), String> {
    let pubkey_text = decode_base64_utf8(pubkey_b64)?;
    let public_key =
        PublicKey::decode(&pubkey_text).map_err(|e| format!("Invalid public key: {e}"))?;
    let sig_text = decode_base64_utf8(signature_b64)?;
    let signature =
        Signature::decode(&sig_text).map_err(|e| format!("Invalid signature format: {e}"))?;
    public_key
        .verify(data, &signature, true)
        .map_err(|e| format!("Ed25519 verification failed: {e}"))
}

pub fn build_http_client() -> Result<Client, String> {
    Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(120))
        .connect_timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))
}

pub fn fetch_latest_release(client: &Client) -> Result<ParsedRelease, String> {
    let resp = client
        .get(LATEST_JSON_URL)
        .header("Accept", "application/json")
        .send()
        .map_err(|e| format!("Network error: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    let body = resp.text().map_err(|e| format!("Body read error: {e}"))?;
    parse_latest_json(&body)
}

pub fn temp_installer_path(version: &str) -> PathBuf {
    let safe_ver: String = version
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-'))
        .collect();
    let filename = format!("NebulaSetup-{safe_ver}.exe");
    std::env::temp_dir().join(filename)
}

pub fn download_installer<F>(
    client: &Client,
    release: &ParsedRelease,
    mut on_progress: F,
) -> Result<(PathBuf, Vec<u8>), String>
where
    F: FnMut(u64, u64),
{
    let mut resp = client
        .get(&release.url)
        .send()
        .map_err(|e| format!("Download request error: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Installer HTTP {}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(0);
    let dest = temp_installer_path(&release.version);
    let mut file = File::create(&dest).map_err(|e| format!("Temp file error: {e}"))?;

    let mut all_bytes = Vec::with_capacity(total.min(64 * 1024 * 1024) as usize);
    let mut buf = [0u8; 32 * 1024];
    let mut downloaded: u64 = 0;
    let mut last_reported: u64 = 0;

    on_progress(0, total);
    loop {
        let n = resp
            .read(&mut buf)
            .map_err(|e| {
                let _ = fs::remove_file(&dest);
                format!("Stream read error: {e}")
            })?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| {
            let _ = fs::remove_file(&dest);
            format!("Temp write error: {e}")
        })?;
        all_bytes.extend_from_slice(&buf[..n]);
        downloaded += n as u64;
        if downloaded - last_reported >= 64 * 1024 || (total > 0 && downloaded >= total) {
            last_reported = downloaded;
            on_progress(downloaded, total);
        }
    }
    file.flush().map_err(|e| format!("Flush error: {e}"))?;
    drop(file);
    on_progress(downloaded, total.max(downloaded));
    Ok((dest, all_bytes))
}

pub fn run_silent_nsis(installer_path: &Path) -> Result<(), String> {
    let status = Command::new(installer_path)
        .arg("/S")
        .status()
        .map_err(|e| format!("Failed to start NSIS installer: {e}"))?;
    if !status.success() {
        return Err(format!("NSIS exited with status: {status}"));
    }
    Ok(())
}

fn check_exe_in_dir(dir: &str) -> Option<PathBuf> {
    let cleaned = dir.trim().trim_matches('"');
    if cleaned.is_empty() {
        return None;
    }
    let p = Path::new(cleaned);
    let candidate = if p.extension().and_then(|e| e.to_str()).map(|s| s.eq_ignore_ascii_case("exe")).unwrap_or(false) {
        p.to_path_buf()
    } else {
        p.join("nebula-launcher.exe")
    };
    if candidate.is_file() {
        Some(candidate)
    } else {
        None
    }
}

pub fn find_installed_launcher_exe() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        use winreg::RegKey;

        for root in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
            let base = RegKey::predef(root);
            if let Ok(uninst) = base.open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall") {
                for name in uninst.enum_keys().flatten() {
                    if let Ok(sub) = uninst.open_subkey(&name) {
                        let display: String = sub.get_value("DisplayName").unwrap_or_default();
                        if display.to_lowercase().contains("nebula launcher")
                            || name.to_lowercase().contains("nebula")
                        {
                            if let Ok(loc) = sub.get_value::<String, _>("InstallLocation") {
                                if let Some(found) = check_exe_in_dir(&loc) {
                                    return Some(found);
                                }
                            }
                            if let Ok(icon) = sub.get_value::<String, _>("DisplayIcon") {
                                let icon_path = icon.split(',').next().unwrap_or("");
                                if let Some(found) = check_exe_in_dir(icon_path) {
                                    return Some(found);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        if let Some(found) = check_exe_in_dir(&format!("{local}\\Nebula Launcher")) {
            return Some(found);
        }
    }
    None
}

pub fn launch_detached(exe_path: &Path) -> Result<(), String> {
    let mut cmd = Command::new(exe_path);
    if let Some(parent) = exe_path.parent() {
        cmd.current_dir(parent);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Failed to launch {}: {e}", exe_path.display()))
}

#[cfg(windows)]
pub fn open_url_in_browser(url: &str) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let op: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
    let target: Vec<u16> = OsStr::new(url).encode_wide().chain(Some(0)).collect();
    unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            op.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_latest_json_and_rejects_invalid_entries() {
        let valid = r#"{
            "version": "v0.1.2",
            "notes": "Release notes",
            "pub_date": "2026-12-30T00:16:49Z",
            "platforms": {
                "windows-x86_64": {
                    "signature": "YWJj",
                    "url": "https://github.com/fonduev/Rust-Nebula-Launcher/releases/download/v0.1.2/Nebula.Launcher_0.1.2_x64-setup.exe"
                }
            }
        }"#;
        let parsed = parse_latest_json(valid).unwrap();
        assert_eq!(parsed.version, "0.1.2");
        assert!(parsed.url.ends_with("Nebula.Launcher_0.1.2_x64-setup.exe"));
        assert_eq!(parsed.signature, "YWJj");

        let http_bad = valid.replace("https://", "http://");
        assert!(parse_latest_json(&http_bad).is_err());

        let missing_plat = r#"{"version":"0.1.2","platforms":{"linux-x86_64":{"url":"https://a","signature":"b"}}}"#;
        assert!(parse_latest_json(missing_plat).is_err());
    }

    #[test]
    fn rejects_invalid_and_tampered_signatures_against_embedded_pubkey() {
        assert!(!EMBEDDED_PUBKEY_B64.is_empty());
        let pub_decoded = decode_base64_utf8(EMBEDDED_PUBKEY_B64).unwrap();
        assert!(pub_decoded.contains("minisign public key"));

        // Invalid signature format must fail
        assert!(verify_minisign_signature(b"hello", "not-valid-sig", EMBEDDED_PUBKEY_B64).is_err());

        // Real v0.1.2 signature must reject arbitrary/tampered payload bytes
        let v012_sig = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVTRW92ZFR5ZnlxMUgzUmFXYW5EWi8wZWgyeDVmdnV3SlpkU2FpbkRqQllFK3ppcnB2TFdVRSs2UUFSNzJLZnRac0NJRDZIa2Nwbmwvd1I3K1h4MnFSV3ZRRjhsZitZQUFZPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4NTg5ODA5CWZpbGU6TmVidWxhIExhdW5jaGVyXzAuMS4yX3g2NC1zZXR1cC5leGUJdmVyc2lvbjowLjEuMgpraTlTanhPdnk3Rkl1SWI1K3RKOUh5azFvOGJHY054UFdUMmdEK0FDRWx2N0J6UzVwbjZsbG1BdFBUQVJCREN1VVBMK2Y0b0E0UWwrYnBlUlU4UE9DUT09Cg==";
        assert!(verify_minisign_signature(b"tampered installer bytes", v012_sig, EMBEDDED_PUBKEY_B64).is_err());
    }

    #[test]
    #[ignore = "Live network test downloading real v0.1.2 NSIS to verify Ed25519 signature"]
    fn verifies_real_v012_signature_and_rejects_tampered_bytes() {
        let client = build_http_client().unwrap();
        let rel = fetch_latest_release(&client).unwrap();
        let (path, mut bytes) = download_installer(&client, &rel, |_, _| {}).unwrap();
        let ok = verify_minisign_signature(&bytes, &rel.signature, EMBEDDED_PUBKEY_B64);
        assert!(ok.is_ok(), "Real release signature failed: {ok:?}");
        // Flip one byte and prove verification strictly rejects tampered data.
        bytes[0] ^= 0xFF;
        assert!(verify_minisign_signature(&bytes, &rel.signature, EMBEDDED_PUBKEY_B64).is_err());
        let _ = fs::remove_file(path);
    }
}
