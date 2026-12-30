use crate::core::http::build_http_client;
#[cfg(windows)]
use crate::core::zip_extract::extract_zip_bytes;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const JAVA_BIN: &str = if cfg!(windows) { "java.exe" } else { "java" };

pub const SUPPORTED_JAVA_MAJORS: &[u32] = &[8, 17, 21, 25];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AdoptiumAssetInfo {
    pub major_version: u32,
    pub release_name: String,
    pub file_name: String,
    pub download_url: String,
    pub sha256: String,
    pub size_bytes: u64,
    pub image_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaDownloadProgressEvent {
    pub major_version: u32,
    pub stage: String,
    pub message: String,
    pub bytes_downloaded: u64,
    pub total_bytes: u64,
    pub percent: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JavaRuntime {
    pub path: String,
    pub console_path: String,
    pub major_version: u32,
    pub version_string: String,
    pub vendor: String,
    pub arch: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaCompatibilityReport {
    pub required_major: u32,
    pub compatible: bool,
    pub selected: Option<JavaRuntime>,
    pub message: String,
}

pub fn parse_java_major(version_str: &str) -> Option<u32> {
    let trimmed = version_str.trim().trim_matches('"');
    if trimmed.is_empty() {
        return None;
    }
    let clean = trimmed
        .split(['-', '_', '+'])
        .next()
        .unwrap_or(trimmed)
        .trim();
    let mut parts = clean.split('.');
    let first: u32 = parts.next()?.parse().ok()?;
    if first == 1 {
        parts.next()?.parse().ok()
    } else {
        Some(first)
    }
}

pub fn parse_java_version_output(output: &str) -> Option<(u32, String, String, String)> {
    let mut version_string = String::new();
    let mut major_version = None;
    let lower_all = output.to_lowercase();

    for line in output.lines() {
        let lower = line.to_lowercase();
        if (lower.contains("version \"") || lower.contains("version '")) && version_string.is_empty()
        {
            if let Some(start) = line.find('"') {
                if let Some(end_rel) = line[start + 1..].find('"') {
                    let ver = &line[start + 1..start + 1 + end_rel];
                    version_string = ver.to_string();
                    major_version = parse_java_major(ver);
                }
            }
        }
    }

    let vendor = if lower_all.contains("temurin") || lower_all.contains("adoptium") {
        "Eclipse Temurin".to_string()
    } else if lower_all.contains("zulu") {
        "Azul Zulu".to_string()
    } else if lower_all.contains("liberica") || lower_all.contains("bellsoft") {
        "BellSoft Liberica".to_string()
    } else if lower_all.contains("microsoft") {
        "Microsoft Build of OpenJDK".to_string()
    } else if lower_all.contains("hotspot") {
        "Oracle Java HotSpot".to_string()
    } else if lower_all.contains("openjdk") {
        "OpenJDK".to_string()
    } else {
        "Java".to_string()
    };

    let major = major_version?;
    let arch = if lower_all.contains("64-bit")
        || lower_all.contains("amd64")
        || lower_all.contains("x86_64")
    {
        "x86_64".to_string()
    } else if lower_all.contains("aarch64") {
        "aarch64".to_string()
    } else {
        "x86".to_string()
    };

    Some((major, version_string, vendor, arch))
}

fn probe_java_binary(java_exe: &Path, source: &str) -> Option<JavaRuntime> {
    if !java_exe.is_file() {
        return None;
    }

    let mut cmd = Command::new(java_exe);
    cmd.arg("-version");
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let out = cmd.output().ok()?;
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    let (major_version, version_string, vendor, arch) = parse_java_version_output(&combined)?;

    #[cfg(windows)]
    let javaw_candidate = java_exe.with_file_name("javaw.exe");
    #[cfg(not(windows))]
    let preferred_gui_path = java_exe;
    #[cfg(windows)]
    let preferred_gui_path = if javaw_candidate.is_file() {
        javaw_candidate
    } else {
        java_exe.to_path_buf()
    };

    Some(JavaRuntime {
        path: preferred_gui_path.to_string_lossy().replace('\\', "/"),
        console_path: java_exe.to_string_lossy().replace('\\', "/"),
        major_version,
        version_string,
        vendor,
        arch,
        source: source.to_string(),
    })
}

fn push_java_home_candidate(
    home: &Path,
    source: &str,
    candidates: &mut Vec<(PathBuf, String)>,
) {
    let java_exe = home.join("bin").join(JAVA_BIN);
    if java_exe.is_file() {
        candidates.push((java_exe, source.to_string()));
    }
}

#[cfg(windows)]
fn scan_registry_jdks(candidates: &mut Vec<(PathBuf, String)>) {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let roots = [
        r"SOFTWARE\JavaSoft\JDK",
        r"SOFTWARE\JavaSoft\Java Runtime Environment",
        r"SOFTWARE\Eclipse Adoptium\JDK",
        r"SOFTWARE\BellSoft\Liberica",
        r"SOFTWARE\Azul Systems\Zulu",
        r"SOFTWARE\Microsoft\JDK",
    ];

    for root in roots {
        let Ok(base) = hklm.open_subkey(root) else {
            continue;
        };
        for name in base.enum_keys().flatten() {
            let Ok(sub) = base.open_subkey(&name) else {
                continue;
            };
            if let Ok(home) = sub.get_value::<String, _>("JavaHome") {
                push_java_home_candidate(Path::new(home.trim()), "registry", candidates);
            }
            if let Ok(hotspot_msi) = sub.open_subkey(r"hotspot\MSI") {
                if let Ok(path) = hotspot_msi.get_value::<String, _>("Path") {
                    push_java_home_candidate(Path::new(path.trim()), "registry", candidates);
                }
            }
        }
    }
}

#[cfg(not(windows))]
fn scan_registry_jdks(_candidates: &mut Vec<(PathBuf, String)>) {}

pub fn detect_installed_javas(sandbox_mc_dir: Option<&Path>) -> Vec<JavaRuntime> {
    let data_dir = sandbox_mc_dir.map(|p| p.join(".nebula-launcher"));
    detect_installed_javas_with_data_dir(sandbox_mc_dir, data_dir.as_deref())
}

pub fn detect_installed_javas_with_data_dir(
    sandbox_mc_dir: Option<&Path>,
    data_dir: Option<&Path>,
) -> Vec<JavaRuntime> {
    let mut candidates: Vec<(PathBuf, String)> = Vec::new();

    // 1. Runtimes gestionados por Nebula (Adoptium Temurin)
    if let Some(d_dir) = data_dir {
        let managed_root = d_dir.join("runtimes");
        if let Ok(entries) = fs::read_dir(&managed_root) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    push_java_home_candidate(&path, "managed-adoptium", &mut candidates);
                    if let Ok(sub_entries) = fs::read_dir(&path) {
                        for sub in sub_entries.flatten() {
                            if sub.path().is_dir() {
                                push_java_home_candidate(
                                    &sub.path(),
                                    "managed-adoptium",
                                    &mut candidates,
                                );
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. Registro de Windows (JDKs concretos tienen prioridad sobre javapath)
    scan_registry_jdks(&mut candidates);

    // 3. JAVA_HOME
    if let Ok(java_home) = std::env::var("JAVA_HOME") {
        if !java_home.trim().is_empty() {
            push_java_home_candidate(Path::new(java_home.trim()), "env", &mut candidates);
        }
    }

    // 4. Directorios estándar en Windows + runtime dentro del sandbox
    #[cfg(windows)]
    let mut search_roots: Vec<(PathBuf, &str)> = vec![
        (PathBuf::from(r"C:\Program Files\Java"), "standard-dir"),
        (PathBuf::from(r"C:\Program Files\Eclipse Adoptium"), "standard-dir"),
        (PathBuf::from(r"C:\Program Files\Zulu"), "standard-dir"),
        (PathBuf::from(r"C:\Program Files\Microsoft"), "standard-dir"),
        (PathBuf::from(r"C:\Program Files\BellSoft"), "standard-dir"),
        (PathBuf::from(r"C:\Program Files (x86)\Java"), "standard-dir"),
    ];
    #[cfg(windows)]
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        search_roots.push((PathBuf::from(local_app).join("Programs").join("Eclipse Adoptium"), "standard-dir"));
    }
    #[cfg(target_os = "linux")]
    let mut search_roots = vec![(PathBuf::from("/usr/lib/jvm"), "standard-dir")];
    #[cfg(target_os = "linux")]
    if let Some(home) = dirs::home_dir() {
        search_roots.push((home.join(".jdks"), "standard-dir"));
        search_roots.push((home.join(".sdkman/candidates/java"), "standard-dir"));
    }
    if let Some(mc_dir) = sandbox_mc_dir {
        search_roots.push((mc_dir.join("runtime"), "sandbox-runtime"));
    }

    for (root, source) in search_roots {
        let Ok(entries) = std::fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                push_java_home_candidate(&path, source, &mut candidates);
                // Algunos runtimes (como runtimes Mojang) usan subdirectorio Windows-x64/bin
                if let Ok(sub_entries) = std::fs::read_dir(&path) {
                    for sub in sub_entries.flatten() {
                        if sub.path().is_dir() {
                            push_java_home_candidate(&sub.path(), source, &mut candidates);
                            let nested = sub.path().join(if cfg!(windows) { "windows-x64" } else { "linux" });
                            push_java_home_candidate(&nested, source, &mut candidates);
                        }
                    }
                }
            }
        }
    }

    // 4. PATH del sistema (incluyendo Oracle javapath como respaldo)
    if let Ok(path_env) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_env) {
            let java_exe = dir.join(JAVA_BIN);
            if java_exe.is_file() {
                candidates.push((java_exe, "path".to_string()));
            }
        }
    }

    let mut seen_paths = HashSet::new();
    let mut results: Vec<JavaRuntime> = Vec::new();

    for (exe, source) in candidates {
        let canonical = std::fs::canonicalize(&exe)
            .unwrap_or_else(|_| exe.clone())
            .to_string_lossy()
            .into_owned();
        #[cfg(windows)]
        let canonical = canonical.to_lowercase();
        if !seen_paths.insert(canonical) {
            continue;
        }
        if let Some(runtime) = probe_java_binary(&exe, &source) {
            // Si ya tenemos el mismo (major, versionString, vendor, arch) desde registry/standard-dir,
            // evitar duplicar wrappers como Common Files\Oracle\Java\javapath\java.exe.
            let already_same_runtime = source == "path"
                && results.iter().any(|r| {
                    r.major_version == runtime.major_version
                        && r.version_string == runtime.version_string
                        && r.arch == runtime.arch
                });
            if !already_same_runtime {
                results.push(runtime);
            }
        }
    }

    results.sort_by(|a, b| {
        b.major_version
            .cmp(&a.major_version)
            .then_with(|| (b.arch == "x86_64").cmp(&(a.arch == "x86_64")))
            .then_with(|| a.console_path.cmp(&b.console_path))
    });
    results
}

pub fn infer_required_java_major(mc_dir: Option<&Path>, mc_version: &str) -> u32 {
    if let Some(dir) = mc_dir {
        let ver_json = dir
            .join("versions")
            .join(mc_version)
            .join(format!("{mc_version}.json"));
        if let Ok(raw) = fs::read_to_string(&ver_json) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(maj) = val
                    .get("javaVersion")
                    .and_then(|j| j.get("majorVersion"))
                    .and_then(|m| m.as_u64())
                {
                    return maj as u32;
                }
            }
        }
    }

    let clean = mc_version.trim();
    let mut parts = clean.split(['.', '-', '_']);
    let first: u32 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(1);
    if first >= 26 {
        return 25;
    }
    let minor: u32 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let patch: u32 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    if minor >= 21 || (minor == 20 && patch >= 5) {
        21
    } else if minor >= 17 {
        17
    } else {
        8
    }
}

pub fn check_java_compatibility(
    required_major: u32,
    runtimes: &[JavaRuntime],
) -> JavaCompatibilityReport {
    if runtimes.is_empty() {
        return JavaCompatibilityReport {
            required_major,
            compatible: false,
            selected: None,
            message: format!(
                "No se detectó ningún Java instalado. Esta versión requiere Java {required_major}. Pulsa \"Descargar Java {required_major}\" para instalar Adoptium Temurin."
            ),
        };
    }

    // 1. Coincidencia exacta (preferida, 64-bit primero)
    if let Some(exact) = runtimes
        .iter()
        .find(|r| r.major_version == required_major && r.arch == "x86_64")
        .or_else(|| runtimes.iter().find(|r| r.major_version == required_major))
    {
        return JavaCompatibilityReport {
            required_major,
            compatible: true,
            selected: Some(exact.clone()),
            message: format!(
                "Compatible: {} ({}) en {}",
                exact.vendor, exact.version_string, exact.console_path
            ),
        };
    }

    // 2. Para versiones modernas (17 <= req <= 21), Java 21 es retrocompatible en Vanilla
    if (17..=21).contains(&required_major) {
        if let Some(newer_lts) = runtimes
            .iter()
            .filter(|r| r.major_version >= required_major && r.major_version <= 21)
            .min_by_key(|r| r.major_version)
        {
            return JavaCompatibilityReport {
                required_major,
                compatible: true,
                selected: Some(newer_lts.clone()),
                message: format!(
                    "Compatible (Java {} detectado para requisito {}): {}",
                    newer_lts.major_version, required_major, newer_lts.console_path
                ),
            };
        }
    }

    let highest = runtimes.first().map(|r| r.major_version).unwrap_or(0);
    JavaCompatibilityReport {
        required_major,
        compatible: false,
        selected: None,
        message: format!(
            "Java incompatible: esta versión requiere Java {required_major}, pero la versión detectada es Java {highest}. Pulsa \"Descargar Java {required_major}\" para instalar Adoptium Temurin."
        ),
    }
}

pub fn adoptium_arch() -> &'static str {
    if cfg!(target_arch = "aarch64") {
        "aarch64"
    } else {
        "x64"
    }
}

pub fn adoptium_latest_asset_url(major: u32, image_type: &str) -> Result<String, String> {
    if !SUPPORTED_JAVA_MAJORS.contains(&major) {
        return Err(format!(
            "Versión de Java no soportada para descarga automática: {major}. Soportadas: {:?}.",
            SUPPORTED_JAVA_MAJORS
        ));
    }
    let img = if image_type == "jdk" { "jdk" } else { "jre" };
    Ok(format!(
        "https://api.adoptium.net/v3/assets/latest/{major}/hotspot?architecture={}&image_type={img}&os={}&vendor=eclipse",
        adoptium_arch(), std::env::consts::OS
    ))
}

pub fn parse_adoptium_asset_json(
    body: &str,
    major_version: u32,
    image_type: &str,
) -> Result<AdoptiumAssetInfo, String> {
    let arr: serde_json::Value = serde_json::from_str(body)
        .map_err(|e| format!("Respuesta JSON inválida de Adoptium: {e}"))?;
    let first = arr
        .as_array()
        .and_then(|a| a.first())
        .ok_or_else(|| format!("Adoptium no devolvió builds para Java {major_version} ({image_type})."))?;

    let release_name = first
        .get("release_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let pkg = first
        .get("binary")
        .and_then(|b| b.get("package"))
        .ok_or_else(|| "Adoptium no incluyó binary.package en la respuesta.".to_string())?;
    let download_url = pkg
        .get("link")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if !download_url.starts_with("https://") {
        return Err(format!(
            "URL de descarga Adoptium rechazada (debe usar https://): '{download_url}'"
        ));
    }
    let sha256 = pkg
        .get("checksum")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if sha256.len() != 64 || !sha256.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(format!(
            "Adoptium no proporcionó un checksum SHA-256 válido para Java {major_version}."
        ));
    }
    let file_name = pkg
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("temurin.zip")
        .trim()
        .to_string();
    let size_bytes = pkg.get("size").and_then(|v| v.as_u64()).unwrap_or(0);

    Ok(AdoptiumAssetInfo {
        major_version,
        release_name,
        file_name,
        download_url,
        sha256,
        size_bytes,
        image_type: image_type.to_string(),
    })
}

pub fn verify_sha256_hex(bytes: &[u8], expected_hex: &str) -> Result<String, String> {
    let expected = expected_hex.trim().to_ascii_lowercase();
    if expected.len() != 64 || !expected.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Checksum SHA-256 esperado inválido (debe tener 64 dígitos hex).".to_string());
    }
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let actual = hex::encode(hasher.finalize());
    if actual != expected {
        return Err(format!(
            "Verificación SHA-256 fallida para Java descargado (esperado: {expected}, recibido: {actual}). Archivo descartado."
        ));
    }
    Ok(actual)
}

fn find_java_exe_in_dir(root: &Path) -> Option<PathBuf> {
    let direct = root.join("bin").join(JAVA_BIN);
    if direct.is_file() {
        return Some(direct);
    }
    if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                let candidate = path.join("bin").join(JAVA_BIN);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

fn emit_java_progress(app: Option<&AppHandle>, evt: JavaDownloadProgressEvent) {
    if let Some(handle) = app {
        let _ = handle.emit("java-download-progress", evt);
    }
}

#[cfg(windows)]
fn extract_runtime(bytes: &[u8], dest: &Path) -> Result<(), String> {
    extract_zip_bytes(bytes, dest, &[]).map(|_| ())
}

#[cfg(target_os = "linux")]
fn extract_runtime(bytes: &[u8], dest: &Path) -> Result<(), String> {
    let mut archive = tar::Archive::new(flate2::read::GzDecoder::new(bytes));
    archive.set_mask(0o022);
    archive.unpack(dest).map_err(|err| err.to_string())
}

/// Valida SHA-256 ANTES de extraer, descomprime con protección Zip-Slip dentro de
/// `runtimes_root/temurin-<major>` y verifica el binario `bin/java.exe`.
pub fn install_java_archive_bytes(
    archive_bytes: &[u8],
    expected_sha256: &str,
    runtimes_root: &Path,
    major_version: u32,
) -> Result<JavaRuntime, String> {
    verify_sha256_hex(archive_bytes, expected_sha256)?;

    let staging_dir = runtimes_root.join(format!("temurin-{major_version}.staging"));
    let final_dir = runtimes_root.join(format!("temurin-{major_version}"));
    if staging_dir.exists() {
        let _ = fs::remove_dir_all(&staging_dir);
    }
    fs::create_dir_all(&staging_dir)
        .map_err(|e| format!("No se pudo crear carpeta temporal para Java {major_version}: {e}"))?;

    if let Err(err) = extract_runtime(archive_bytes, &staging_dir) {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(format!("Error extrayendo archivo Java {major_version}: {err}"));
    }

    if find_java_exe_in_dir(&staging_dir).is_none() {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(format!(
            "El archivo descomprimido de Java {major_version} no contiene bin/{JAVA_BIN}."
        ));
    }

    if final_dir.exists() {
        fs::remove_dir_all(&final_dir).map_err(|e| {
            format!("No se pudo reemplazar carpeta previa {}: {e}", final_dir.display())
        })?;
    }
    fs::rename(&staging_dir, &final_dir).map_err(|e| {
        let _ = fs::remove_dir_all(&staging_dir);
        format!("No se pudo mover Java {major_version} a {}: {e}", final_dir.display())
    })?;

    let java_exe = find_java_exe_in_dir(&final_dir)
        .ok_or_else(|| format!("No se encontró {JAVA_BIN} tras instalar Java {major_version}."))?;
    probe_java_binary(&java_exe, "managed-adoptium").ok_or_else(|| {
        format!(
            "Java {major_version} se extrajo en {} pero falló al ejecutar java -version.",
            java_exe.display()
        )
    })
}

pub async fn download_and_install_adoptium_java(
    app: Option<&AppHandle>,
    data_dir: &Path,
    major_version: u32,
) -> Result<JavaRuntime, String> {
    if !SUPPORTED_JAVA_MAJORS.contains(&major_version) {
        return Err(format!(
            "Versión de Java no soportada: {major_version}. Usa 8, 17, 21 o 25."
        ));
    }

    let client = build_http_client()?;
    emit_java_progress(
        app,
        JavaDownloadProgressEvent {
            major_version,
            stage: "metadata".to_string(),
            message: format!("Consultando Adoptium Temurin {major_version}..."),
            bytes_downloaded: 0,
            total_bytes: 0,
            percent: 2.0,
        },
    );

    let mut asset: Option<AdoptiumAssetInfo> = None;
    for image_type in ["jre", "jdk"] {
        let api_url = adoptium_latest_asset_url(major_version, image_type)?;
        let resp = client
            .get(&api_url)
            .send()
            .await
            .map_err(|e| format!("Error consultando API de Adoptium para Java {major_version}: {e}"))?;
        if !resp.status().is_success() {
            continue;
        }
        let body = resp.text().await.unwrap_or_default();
        if let Ok(parsed) = parse_adoptium_asset_json(&body, major_version, image_type) {
            asset = Some(parsed);
            break;
        }
    }
    let asset = asset.ok_or_else(|| {
        format!(
            "No se encontró un paquete {} de Adoptium Temurin para Java {major_version}.",
            adoptium_arch()
        )
    })?;

    let resp = client
        .get(&asset.download_url)
        .send()
        .await
        .map_err(|e| format!("Error descargando {}: {e}", asset.file_name))?;
    if !resp.status().is_success() {
        return Err(format!(
            "Adoptium devolvió HTTP {} descargando Java {major_version}.",
            resp.status()
        ));
    }

    let total_bytes = resp.content_length().unwrap_or(asset.size_bytes);
    let mut archive_bytes = Vec::with_capacity(total_bytes.min(128 * 1024 * 1024) as usize);
    let mut stream = resp.bytes_stream();
    let mut last_pct: u32 = 0;

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res
            .map_err(|e| format!("Error leyendo flujo de descarga de Java {major_version}: {e}"))?;
        archive_bytes.write_all(&chunk)
            .map_err(|e| format!("Error acumulando archivo Java {major_version}: {e}"))?;
        let downloaded = archive_bytes.len() as u64;
        let pct = if total_bytes > 0 {
            ((downloaded as f64 / total_bytes as f64) * 80.0).min(80.0) as f32 + 5.0
        } else {
            30.0
        };
        if (pct as u32) >= last_pct + 2 || downloaded == total_bytes {
            last_pct = pct as u32;
            emit_java_progress(
                app,
                JavaDownloadProgressEvent {
                    major_version,
                    stage: "downloading".to_string(),
                    message: format!(
                        "Descargando {} ({:.1}/{:.1} MB)...",
                        asset.release_name,
                        downloaded as f64 / (1024.0 * 1024.0),
                        total_bytes as f64 / (1024.0 * 1024.0)
                    ),
                    bytes_downloaded: downloaded,
                    total_bytes,
                    percent: pct,
                },
            );
        }
    }

    emit_java_progress(
        app,
        JavaDownloadProgressEvent {
            major_version,
            stage: "verifying".to_string(),
            message: format!("Verificando checksum SHA-256 de Temurin {major_version}..."),
            bytes_downloaded: archive_bytes.len() as u64,
            total_bytes,
            percent: 88.0,
        },
    );

    let runtimes_root = data_dir.join("runtimes");
    let expected_sha = asset.sha256.clone();
    let runtime = tokio::task::spawn_blocking(move || {
        install_java_archive_bytes(&archive_bytes, &expected_sha, &runtimes_root, major_version)
    })
    .await
    .map_err(|e| format!("Error en tarea de instalación Java {major_version}: {e}"))??;

    emit_java_progress(
        app,
        JavaDownloadProgressEvent {
            major_version,
            stage: "done".to_string(),
            message: format!(
                "Java {} instalado y listo ({}).",
                runtime.major_version, runtime.version_string
            ),
            bytes_downloaded: total_bytes,
            total_bytes,
            percent: 100.0,
        },
    );

    Ok(runtime)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_legacy_and_modern_java_versions() {
        let legacy = "java version \"1.8.0_402\"\nJava(TM) SE Runtime Environment\nJava HotSpot(TM) 64-Bit Server VM";
        let (maj, ver, vendor, arch) = parse_java_version_output(legacy).unwrap();
        assert_eq!(maj, 8);
        assert_eq!(ver, "1.8.0_402");
        assert_eq!(vendor, "Oracle Java HotSpot");
        assert_eq!(arch, "x86_64");

        let modern = "openjdk version \"21.0.12.1\" 2026-08-18 LTS\nOpenJDK Runtime Environment Temurin-21.0.12+1\nOpenJDK 64-Bit Server VM";
        let (maj2, ver2, vendor2, arch2) = parse_java_version_output(modern).unwrap();
        assert_eq!(maj2, 21);
        assert_eq!(ver2, "21.0.12.1");
        assert_eq!(vendor2, "Eclipse Temurin");
        assert_eq!(arch2, "x86_64");
    }

    #[test]
    fn compatibility_checks_major_version_bounds() {
        let j21 = JavaRuntime {
            path: "C:/Program Files/Java/jdk-21.0.12.1/bin/javaw.exe".into(),
            console_path: "C:/Program Files/Java/jdk-21.0.12.1/bin/java.exe".into(),
            major_version: 21,
            version_string: "21.0.12.1".into(),
            vendor: "Oracle Java HotSpot".into(),
            arch: "x86_64".into(),
            source: "registry".into(),
        };
        let list = [j21];

        assert!(check_java_compatibility(21, &list).compatible);
        assert!(check_java_compatibility(17, &list).compatible);
        assert!(!check_java_compatibility(25, &list).compatible);
        assert!(!check_java_compatibility(8, &list).compatible);
    }

    #[test]
    fn infers_required_java_major_from_mc_version() {
        assert_eq!(infer_required_java_major(None, "26.3"), 25);
        assert_eq!(infer_required_java_major(None, "1.21.1"), 21);
        assert_eq!(infer_required_java_major(None, "1.20.6"), 21);
        assert_eq!(infer_required_java_major(None, "1.20.1"), 17);
        assert_eq!(infer_required_java_major(None, "1.18.2"), 17);
        assert_eq!(infer_required_java_major(None, "1.16.5"), 8);
        assert_eq!(infer_required_java_major(None, "1.12.2"), 8);
    }

    #[test]
    fn parses_adoptium_asset_json_and_validates_https_and_sha256() {
        let valid = r#"[{
            "release_name": "jdk-25.0.5.1+2",
            "binary": {
                "package": {
                    "name": "OpenJDK25U-jre_x64_windows_hotspot_25.0.5.1_2.zip",
                    "link": "https://github.com/adoptium/temurin25-binaries/releases/download/test.zip",
                    "checksum": "3260a1b9899f3260a1b9899f3260a1b9899f3260a1b9899f3260a1b9899f3260",
                    "size": 58600000
                }
            }
        }]"#;
        let parsed = parse_adoptium_asset_json(valid, 25, "jre").unwrap();
        assert_eq!(parsed.major_version, 25);
        assert_eq!(parsed.size_bytes, 58600000);

        let insecure = valid.replace("https://", "http://");
        assert!(parse_adoptium_asset_json(&insecure, 25, "jre").is_err());

        let bad_hash = valid.replace(
            "3260a1b9899f3260a1b9899f3260a1b9899f3260a1b9899f3260a1b9899f3260",
            "deadbeef",
        );
        assert!(parse_adoptium_asset_json(&bad_hash, 25, "jre").is_err());
        assert!(adoptium_latest_asset_url(11, "jre").is_err());
    }

    #[test]
    fn requests_platform_runtime() {
        let url = adoptium_latest_asset_url(21, "jre").unwrap();
        assert!(url.contains(&format!("os={}&", std::env::consts::OS)));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_runtime_keeps_executable_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let dest = tempfile::tempdir().unwrap();
        let mut tar = tar::Builder::new(flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default()));
        let mut header = tar::Header::new_gnu();
        header.set_size(4);
        header.set_mode(0o755);
        header.set_cksum();
        tar.append_data(&mut header, "jdk/bin/java", &b"test"[..]).unwrap();
        let bytes = tar.into_inner().unwrap().finish().unwrap();
        extract_runtime(&bytes, dest.path()).unwrap();
        let exe = find_java_exe_in_dir(dest.path()).unwrap();
        assert_ne!(fs::metadata(exe).unwrap().permissions().mode() & 0o100, 0);
    }

    #[test]
    fn verify_sha256_accepts_valid_and_rejects_tampered_java_archive() {
        use crate::core::zip_extract::{build_zip_bytes, ZipWriteEntry};
        let zip = build_zip_bytes(&[ZipWriteEntry {
            path: "temurin-25/bin/java.exe".to_string(),
            data: b"fake-java-binary".to_vec(),
        }])
        .unwrap();

        let mut hasher = Sha256::new();
        hasher.update(&zip);
        let good_sha = hex::encode(hasher.finalize());
        assert!(verify_sha256_hex(&zip, &good_sha).is_ok());

        let mut tampered = zip.clone();
        tampered[0] ^= 0xFF;
        let err = verify_sha256_hex(&tampered, &good_sha).unwrap_err();
        assert!(err.contains("SHA-256"));

        let tmp = std::env::temp_dir().join(format!(
            "nebula_java_sha_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let install_err = install_java_archive_bytes(&tampered, &good_sha, &tmp, 25).unwrap_err();
        assert!(install_err.contains("SHA-256"));
        assert!(!tmp.join("temurin-25").exists(), "No debe extraer si falla el hash");
        let _ = fs::remove_dir_all(&tmp);
    }
}
