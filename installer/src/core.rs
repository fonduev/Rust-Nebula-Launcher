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
pub const SHA256SUMS_LATEST_URL: &str =
    "https://github.com/fonduev/Rust-Nebula-Launcher/releases/latest/download/SHA256SUMS.txt";
pub const DIRECT_RELEASES_URL: &str =
    "https://github.com/fonduev/Rust-Nebula-Launcher/releases/latest";
pub const ALLOWED_DOWNLOAD_HOSTS: &[&str] = &[
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
];
pub const DOWNLOAD_PAGE_URL: &str = "https://nebuladevstudios.com/download.html";
pub const TERMS_URL: &str = "https://nebuladevstudios.com/terms.html";
pub const PRIVACY_URL: &str = "https://nebuladevstudios.com/privacy.html";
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
    pub setup_badge: &'static str,
    pub install_dir_label: &'static str,
    pub change_dir: &'static str,
    pub pick_folder_title: &'static str,
    pub terms_prefix: &'static str,
    pub terms_link: &'static str,
    pub terms_middle: &'static str,
    pub privacy_link: &'static str,
    pub install_btn: &'static str,
    pub disclaimer: &'static str,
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
            setup_badge: "Windows x64",
            install_dir_label: "CARPETA DE INSTALACIÓN",
            change_dir: "Cambiar",
            pick_folder_title: "Elige la carpeta donde instalar Nebula Launcher",
            terms_prefix: "Acepto los ",
            terms_link: "Términos y EULA",
            terms_middle: " y la ",
            privacy_link: "Política de Privacidad",
            install_btn: "Instalar Nebula Launcher",
            disclaimer: "No es un producto oficial de Minecraft · No afiliado con Mojang ni Microsoft.",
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
            setup_badge: "Windows x64",
            install_dir_label: "INSTALL LOCATION",
            change_dir: "Change",
            pick_folder_title: "Choose the folder to install Nebula Launcher",
            terms_prefix: "I agree to the ",
            terms_link: "Terms & EULA",
            terms_middle: " and ",
            privacy_link: "Privacy Policy",
            install_btn: "Install Nebula Launcher",
            disclaimer: "Not an official Minecraft product · Not affiliated with Mojang or Microsoft.",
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

pub fn can_start_install(accepted_terms: bool) -> bool {
    accepted_terms
}

pub fn default_install_dir() -> PathBuf {
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let trimmed = local.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed).join("Nebula Launcher");
        }
    }
    PathBuf::from(r"C:\Nebula Launcher")
}

/// Normalizes a user-chosen install directory so NSIS receives a clean path without trailing slashes
/// or embedded quotes. If `None` or identical to the default path, returns `None` so NSIS uses default.
pub fn normalize_custom_install_dir(chosen: Option<&Path>, default_dir: &Path) -> Option<PathBuf> {
    let dir = chosen?;
    let raw = dir.to_string_lossy().trim().trim_matches('"').to_string();
    if raw.is_empty() {
        return None;
    }
    let trimmed = if raw.len() > 3 {
        raw.trim_end_matches(['\\', '/']).to_string()
    } else {
        raw
    };
    let def_raw = default_dir
        .to_string_lossy()
        .trim()
        .trim_matches('"')
        .trim_end_matches(['\\', '/'])
        .to_string();
    if trimmed.eq_ignore_ascii_case(&def_raw) {
        return None;
    }
    Some(PathBuf::from(trimmed))
}

/// Builds the exact raw command line string for NSIS silent installation.
/// Strict NSIS rule: `/D=<path>` MUST always be the last argument and MUST NOT be quoted,
/// even when `<path>` contains spaces.
pub fn build_nsis_raw_args(custom_dir: Option<&Path>) -> String {
    match custom_dir {
        Some(dir) => {
            let cleaned = dir
                .to_string_lossy()
                .trim()
                .replace('"', "");
            let cleaned = if cleaned.len() > 3 {
                cleaned.trim_end_matches(['\\', '/']).to_string()
            } else {
                cleaned
            };
            if cleaned.is_empty() {
                "/S".to_string()
            } else {
                format!("/S /D={cleaned}")
            }
        }
        None => "/S".to_string(),
    }
}

pub fn shorten_display_path(path: &Path, max_chars: usize) -> String {
    let s = path.to_string_lossy();
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= max_chars || max_chars < 14 {
        return s.into_owned();
    }
    let keep_head = 14.min(max_chars / 2);
    let keep_tail = max_chars - keep_head - 3;
    let head: String = chars[..keep_head].iter().collect();
    let tail: String = chars[chars.len() - keep_tail..].iter().collect();
    format!("{head}...{tail}")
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
        for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
            if let Ok(val) = std::env::var(key) {
                let lower = val.trim().to_ascii_lowercase();
                if !lower.is_empty() && lower != "c" && lower != "posix" {
                    return lower.starts_with("es");
                }
            }
        }
        true
    }
}

pub fn validate_allowed_https_url(url: &str) -> Result<(), String> {
    let parsed = reqwest::Url::parse(url.trim()).map_err(|e| format!("Invalid URL: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("Download URL must use https://".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Download URL must not contain embedded credentials".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "Download URL is missing host".to_string())?
        .to_ascii_lowercase();
    if !ALLOWED_DOWNLOAD_HOSTS.iter().any(|allowed| host == *allowed) {
        return Err(format!("Untrusted download host: {host}"));
    }
    Ok(())
}

pub fn parse_latest_json_for_platform(
    raw: &str,
    platform_keys: &[&str],
) -> Result<ParsedRelease, String> {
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

    let asset = platform_keys
        .iter()
        .find_map(|key| manifest.platforms.get(*key))
        .ok_or_else(|| {
            format!(
                "Missing {} entry in latest.json",
                platform_keys.first().copied().unwrap_or("platform")
            )
        })?;

    let url = asset.url.trim().to_string();
    validate_allowed_https_url(&url)?;
    let signature = asset.signature.trim().to_string();

    Ok(ParsedRelease {
        version,
        url,
        signature,
        notes: manifest.notes,
        pub_date: manifest.pub_date,
    })
}

pub fn parse_latest_json(raw: &str) -> Result<ParsedRelease, String> {
    let parsed = parse_latest_json_for_platform(raw, &["windows-x86_64-nsis", "windows-x86_64"])?;
    if parsed.signature.is_empty() {
        return Err("Missing Ed25519 signature in latest.json".to_string());
    }
    Ok(parsed)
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
    let policy = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 8 {
            return attempt.error("Too many redirects");
        }
        if let Err(err) = validate_allowed_https_url(attempt.url().as_str()) {
            return attempt.error(err);
        }
        attempt.follow()
    });
    Client::builder()
        .user_agent(USER_AGENT)
        .redirect(policy)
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
        let n = resp.read(&mut buf).map_err(|e| {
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

pub fn run_silent_nsis(installer_path: &Path, custom_dir: Option<&Path>) -> Result<(), String> {
    let raw_args = build_nsis_raw_args(custom_dir);
    let mut cmd = Command::new(installer_path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.raw_arg(&raw_args);
    }
    #[cfg(not(windows))]
    {
        cmd.arg("/S");
    }
    let status = cmd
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
    let candidate = if p
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.eq_ignore_ascii_case("exe"))
        .unwrap_or(false)
    {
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

pub fn find_installed_launcher_exe(preferred_dir: Option<&Path>) -> Option<PathBuf> {
    // 1. Always check the user-selected custom directory first.
    if let Some(dir) = preferred_dir {
        if let Some(found) = check_exe_in_dir(&dir.to_string_lossy()) {
            return Some(found);
        }
    }

    // 2. Check Windows Uninstall Registry (HKCU then HKLM).
    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        use winreg::RegKey;

        for root in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
            let base = RegKey::predef(root);
            if let Ok(uninst) =
                base.open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall")
            {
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

    // 3. Fallback to default per-user directory (%LOCALAPPDATA%\Nebula Launcher).
    let def = default_install_dir();
    check_exe_in_dir(&def.to_string_lossy())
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

#[cfg(windows)]
pub fn pick_install_folder(owner: windows_sys::Win32::Foundation::HWND, title: &str, current: &Path) -> Option<PathBuf> {
    use std::ffi::OsString;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use windows_sys::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows_sys::Win32::UI::Shell::{
        SHBrowseForFolderW, SHGetPathFromIDListW, BIF_NEWDIALOGSTYLE, BIF_RETURNONLYFSDIRS,
        BROWSEINFOW,
    };

    const BFFM_INITIALIZED: u32 = 1;
    const BFFM_SETSELECTIONW: u32 = 0x0400 + 103;

    unsafe extern "system" fn browse_callback(
        hwnd: windows_sys::Win32::Foundation::HWND,
        msg: u32,
        _lparam: windows_sys::Win32::Foundation::LPARAM,
        data: windows_sys::Win32::Foundation::LPARAM,
    ) -> i32 {
        if msg == BFFM_INITIALIZED && data != 0 {
            windows_sys::Win32::UI::WindowsAndMessaging::SendMessageW(
                hwnd,
                BFFM_SETSELECTIONW,
                1,
                data,
            );
        }
        0
    }

    let title_w: Vec<u16> = std::ffi::OsStr::new(title).encode_wide().chain(Some(0)).collect();
    let init_w: Vec<u16> = current
        .as_os_str()
        .encode_wide()
        .chain(Some(0))
        .collect();
    let mut display_buf = [0u16; 260];

    unsafe {
        let hr = CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32);
        let bi = BROWSEINFOW {
            hwndOwner: owner,
            pidlRoot: std::ptr::null_mut(),
            pszDisplayName: display_buf.as_mut_ptr(),
            lpszTitle: title_w.as_ptr(),
            ulFlags: BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE,
            lpfn: Some(browse_callback),
            lParam: init_w.as_ptr() as isize,
            iImage: 0,
        };
        let pidl = SHBrowseForFolderW(&bi);
        let result = if !pidl.is_null() {
            let mut path_buf = [0u16; 512];
            let ok = SHGetPathFromIDListW(pidl, path_buf.as_mut_ptr());
            CoTaskMemFree(pidl as *const std::ffi::c_void);
            if ok != 0 {
                let len = path_buf.iter().position(|&c| c == 0).unwrap_or(path_buf.len());
                let os = OsString::from_wide(&path_buf[..len]);
                let p = PathBuf::from(os);
                if p.as_os_str().is_empty() {
                    None
                } else {
                    Some(p)
                }
            } else {
                None
            }
        } else {
            None
        };
        if hr >= 0 {
            CoUninitialize();
        }
        result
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

        let missing_plat =
            r#"{"version":"0.1.2","platforms":{"linux-x86_64":{"url":"https://a","signature":"b"}}}"#;
        assert!(parse_latest_json(missing_plat).is_err());
    }

    #[test]
    fn rejects_invalid_and_tampered_signatures_against_embedded_pubkey() {
        assert!(!EMBEDDED_PUBKEY_B64.is_empty());
        let pub_decoded = decode_base64_utf8(EMBEDDED_PUBKEY_B64).unwrap();
        assert!(pub_decoded.contains("minisign public key"));

        assert!(verify_minisign_signature(b"hello", "not-valid-sig", EMBEDDED_PUBKEY_B64).is_err());

        let v012_sig = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVTRW92ZFR5ZnlxMUgzUmFXYW5EWi8wZWgyeDVmdnV3SlpkU2FpbkRqQllFK3ppcnB2TFdVRSs2UUFSNzJLZnRac0NJRDZIa2Nwbmwvd1I3K1h4MnFSV3ZRRjhsZitZQUFZPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4NTg5ODA5CWZpbGU6TmVidWxhIExhdW5jaGVyXzAuMS4yX3g2NC1zZXR1cC5leGUJdmVyc2lvbjowLjEuMgpraTlTanhPdnk3Rkl1SWI1K3RKOUh5azFvOGJHY054UFdUMmdEK0FDRWx2N0J6UzVwbjZsbG1BdFBUQVJCREN1VVBMK2Y0b0E0UWwrYnBlUlU4UE9DUT09Cg==";
        assert!(verify_minisign_signature(b"tampered installer bytes", v012_sig, EMBEDDED_PUBKEY_B64).is_err());
    }

    #[test]
    fn builds_exact_nsis_args_with_unquoted_spaces_in_d_flag() {
        assert_eq!(build_nsis_raw_args(None), "/S");

        let custom = Path::new(r"D:\My Games\Nebula Launcher Custom\");
        let args = build_nsis_raw_args(Some(custom));
        assert_eq!(args, r"/S /D=D:\My Games\Nebula Launcher Custom");
        assert!(!args.contains('"'), "NSIS /D= argument must never contain quotes");
        assert!(args.ends_with(r"Nebula Launcher Custom"));

        // Ensure default dir normalizes to None so NSIS keeps default registry behavior.
        let def = Path::new(r"C:\Users\Demo\AppData\Local\Nebula Launcher");
        assert_eq!(normalize_custom_install_dir(Some(def), def), None);
        assert_eq!(
            normalize_custom_install_dir(Some(Path::new(r"D:\My Games\Nebula\")), def),
            Some(PathBuf::from(r"D:\My Games\Nebula"))
        );
    }

    #[test]
    fn blocks_install_start_until_terms_accepted() {
        assert!(!can_start_install(false));
        assert!(can_start_install(true));

        // Preferred custom folder check finds nebula-launcher.exe there before fallback/registry.
        let tmp = std::env::temp_dir().join("nebula_setup_hint_test");
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let fake_exe = tmp.join("nebula-launcher.exe");
        fs::write(&fake_exe, b"stub").unwrap();
        assert_eq!(find_installed_launcher_exe(Some(&tmp)), Some(fake_exe));
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    #[ignore = "Live network test downloading real v0.1.2 NSIS to verify Ed25519 signature"]
    fn verifies_real_v012_signature_and_rejects_tampered_bytes() {
        let client = build_http_client().unwrap();
        let rel = fetch_latest_release(&client).unwrap();
        let (path, mut bytes) = download_installer(&client, &rel, |_, _| {}).unwrap();
        let ok = verify_minisign_signature(&bytes, &rel.signature, EMBEDDED_PUBKEY_B64);
        assert!(ok.is_ok(), "Real release signature failed: {ok:?}");
        bytes[0] ^= 0xFF;
        assert!(verify_minisign_signature(&bytes, &rel.signature, EMBEDDED_PUBKEY_B64).is_err());
        let _ = fs::remove_file(path);
    }
}
