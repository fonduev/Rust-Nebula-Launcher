#[cfg(windows)]
use crate::core::http::build_http_client;
use crate::core::validate_instance_folder;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::process::Stdio;
#[cfg(windows)]
use tokio::process::Command;

#[cfg(windows)]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;
#[cfg(windows)]
pub const HIGH_PRIORITY_CLASS: u32 = 0x0000_0080;

pub const GPU_PREFS_SUBKEY: &str = r"Software\Microsoft\DirectX\UserGpuPreferences";
pub const MESA3D_RELEASES_API: &str =
    "https://api.github.com/repos/pal1000/mesa-dist-win/releases/latest";

pub fn compute_windows_creation_flags(high_priority: bool) -> u32 {
    #[cfg(windows)]
    {
        if high_priority {
            CREATE_NO_WINDOW | HIGH_PRIORITY_CLASS
        } else {
            CREATE_NO_WINDOW
        }
    }
    #[cfg(not(windows))]
    {
        let _ = high_priority;
        0
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VulkanStatus {
    pub supported: bool,
    pub dll_path: Option<String>,
    pub vulkaninfo_available: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RenderModConflict {
    pub rule_id: String,
    pub mod_a_label: String,
    pub mod_a_file: String,
    pub mod_b_label: String,
    pub mod_b_file: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mesa3dStatus {
    pub installed: bool,
    pub install_dir: String,
    pub opengl32_path: Option<String>,
    pub opengl32_bytes: u64,
    pub has_native_extractor: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuDiagnosticsSnapshot {
    pub launcher_exe_path: String,
    pub launcher_gpu_pref: Option<String>,
    pub vulkan: VulkanStatus,
    pub mesa3d: Mesa3dStatus,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    size: u64,
    browser_download_url: String,
}

fn normalize_win_exe_key(exe_path: &Path) -> String {
    exe_path.to_string_lossy().replace('/', "\\")
}

#[cfg(windows)]
pub fn set_windows_gpu_preference(exe_path: &Path, high_perf: bool) -> Result<Option<String>, String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let key_name = normalize_win_exe_key(exe_path);
    if key_name.trim().is_empty() {
        return Err("Ruta de ejecutable vacía para preferencia GPU.".to_string());
    }
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (key, _) = hkcu
        .create_subkey(GPU_PREFS_SUBKEY)
        .map_err(|e| format!("No se pudo abrir Registro DirectX\\UserGpuPreferences: {e}"))?;

    if high_perf {
        let val = "GpuPreference=2;".to_string();
        key.set_value(&key_name, &val)
            .map_err(|e| format!("No se pudo escribir preferencia GPU en Registro: {e}"))?;
        Ok(Some(val))
    } else {
        match key.get_value::<String, _>(&key_name) {
            Ok(cur) if cur.eq_ignore_ascii_case("GpuPreference=2;") => {
                if let Err(err) = key.delete_value(&key_name) {
                    if err.kind() != std::io::ErrorKind::NotFound {
                        return Err(format!(
                            "No se pudo eliminar preferencia GPU del Registro: {err}"
                        ));
                    }
                }
            }
            Ok(_) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => {
                return Err(format!(
                    "No se pudo leer preferencia GPU existente en Registro: {err}"
                ));
            }
        }
        Ok(None)
    }
}

#[cfg(not(windows))]
pub fn set_windows_gpu_preference(_exe_path: &Path, _high_perf: bool) -> Result<Option<String>, String> {
    Err("Esta opción solo está disponible en Windows.".into())
}

#[cfg(windows)]
pub fn read_windows_gpu_preference(exe_path: &Path) -> Option<String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let key_name = normalize_win_exe_key(exe_path);
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let key = hkcu.open_subkey(GPU_PREFS_SUBKEY).ok()?;
    key.get_value::<String, _>(&key_name).ok()
}

#[cfg(not(windows))]
pub fn read_windows_gpu_preference(_exe_path: &Path) -> Option<String> {
    None
}

pub fn detect_vulkan_status() -> VulkanStatus {
    #[cfg(windows)]
    {
        let sys32 = std::env::var("SystemRoot")
            .map(|r| PathBuf::from(r).join("System32"))
            .unwrap_or_else(|_| PathBuf::from(r"C:\Windows\System32"));
        let dll = sys32.join("vulkan-1.dll");
        let vulkaninfo = sys32.join("vulkaninfo.exe").is_file();
        let dll_present = dll.is_file();
        VulkanStatus {
            supported: dll_present,
            dll_path: dll_present.then(|| dll.to_string_lossy().replace('\\', "/")),
            vulkaninfo_available: vulkaninfo,
        }
    }
    #[cfg(not(windows))]
    {
        VulkanStatus {
            supported: Path::new("/usr/lib/libvulkan.so.1").exists(),
            dll_path: None,
            vulkaninfo_available: false,
        }
    }
}

fn match_render_mod_tag(filename: &str) -> Option<(&'static str, &'static str)> {
    let low = filename.to_lowercase();
    if !low.ends_with(".jar") {
        return None;
    }
    if low.starts_with("vulkanmod") || low.contains("-vulkanmod") || low.contains("_vulkanmod") {
        return Some(("vulkanmod", "VulkanMod"));
    }
    if low.starts_with("sodium-")
        || low.starts_with("sodium_")
        || low.starts_with("sodium.")
        || low.contains("embeddium")
        || low.contains("rubidium")
    {
        return Some(("sodium", "Sodium"));
    }
    if low.starts_with("iris-") || low.starts_with("iris_") || low.starts_with("iris.") || low.starts_with("oculus-") {
        return Some(("iris", "Iris"));
    }
    if low.starts_with("moreculling") || low.contains("more-culling") || low.contains("more_culling") {
        return Some(("moreculling", "MoreCulling"));
    }
    if low.starts_with("optifine") || low.starts_with("optifabric") {
        return Some(("optifine", "OptiFine"));
    }
    None
}

pub fn detect_incompatible_render_mods_from_filenames(files: &[String]) -> Vec<RenderModConflict> {
    let mut found: Vec<(&'static str, &'static str, String)> = Vec::new();
    for f in files {
        if let Some((tag, label)) = match_render_mod_tag(f) {
            if !found.iter().any(|(t, _, _)| *t == tag) {
                found.push((tag, label, f.clone()));
            }
        }
    }

    const RULES: &[(&str, &str, &str, &str)] = &[
        (
            "vulkan_vs_sodium",
            "vulkanmod",
            "sodium",
            "VulkanMod reemplaza OpenGL por Vulkan y es incompatible con Sodium/Embeddium.",
        ),
        (
            "vulkan_vs_iris",
            "vulkanmod",
            "iris",
            "Iris/Oculus requiere el pipeline OpenGL de Sodium y crashea junto con VulkanMod.",
        ),
        (
            "vulkan_vs_moreculling",
            "vulkanmod",
            "moreculling",
            "MoreCulling entra en conflicto conocido con el renderer de VulkanMod.",
        ),
        (
            "optifine_vs_sodium",
            "optifine",
            "sodium",
            "OptiFine/OptiFabric es incompatible con Sodium.",
        ),
        (
            "optifine_vs_iris",
            "optifine",
            "iris",
            "OptiFine es incompatible con Iris Shaders.",
        ),
        (
            "optifine_vs_vulkanmod",
            "optifine",
            "vulkanmod",
            "OptiFine es incompatible con VulkanMod.",
        ),
    ];

    let mut conflicts = Vec::new();
    for (rule_id, a_tag, b_tag, reason) in RULES {
        let a = found.iter().find(|(t, _, _)| t == a_tag);
        let b = found.iter().find(|(t, _, _)| t == b_tag);
        if let (Some((_, a_lbl, a_file)), Some((_, b_lbl, b_file))) = (a, b) {
            conflicts.push(RenderModConflict {
                rule_id: (*rule_id).to_string(),
                mod_a_label: (*a_lbl).to_string(),
                mod_a_file: a_file.clone(),
                mod_b_label: (*b_lbl).to_string(),
                mod_b_file: b_file.clone(),
                reason: (*reason).to_string(),
            });
        }
    }
    conflicts
}

pub fn detect_incompatible_render_mods(
    mc_dir: &Path,
    instance_folder: &str,
) -> Result<Vec<RenderModConflict>, String> {
    let safe = validate_instance_folder(instance_folder)?;
    let mods_dir = mc_dir.join("instances").join(&safe).join("mods");
    if !mods_dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut active_files = Vec::new();
    let rd = fs::read_dir(&mods_dir).map_err(|e| format!("Error leyendo mods/: {e}"))?;
    for entry in rd.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.ends_with(".jar") && !name.ends_with(".disabled") {
            active_files.push(name);
        }
    }
    active_files.sort();
    Ok(detect_incompatible_render_mods_from_filenames(&active_files))
}

pub fn mesa3d_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("mesa3d")
}

fn find_opengl32_in_dir(dir: &Path) -> Option<PathBuf> {
    for candidate in [
        dir.join("opengl32.dll"),
        dir.join("x64").join("opengl32.dll"),
    ] {
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn has_native_7z_extractor() -> bool {
    #[cfg(windows)]
    {
        std::process::Command::new("tar.exe")
            .arg("--version")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
            || std::process::Command::new("7z.exe")
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .is_ok()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

pub fn get_mesa3d_status(data_dir: &Path) -> Mesa3dStatus {
    let dir = mesa3d_dir(data_dir);
    let ogl = find_opengl32_in_dir(&dir);
    let bytes = ogl
        .as_ref()
        .and_then(|p| fs::metadata(p).ok())
        .map(|m| m.len())
        .unwrap_or(0);
    Mesa3dStatus {
        installed: ogl.is_some() && bytes > 100_000,
        install_dir: dir.to_string_lossy().replace('\\', "/"),
        opengl32_path: ogl.map(|p| p.to_string_lossy().replace('\\', "/")),
        opengl32_bytes: bytes,
        has_native_extractor: has_native_7z_extractor(),
    }
}

pub fn remove_mesa3d_compat(data_dir: &Path) -> Result<Mesa3dStatus, String> {
    let dir = mesa3d_dir(data_dir);
    if dir.file_name().and_then(|n| n.to_str()) != Some("mesa3d") {
        return Err("Ruta Mesa3D inválida; se canceló la eliminación por seguridad.".to_string());
    }
    if dir.exists() {
        fs::remove_dir_all(&dir)
            .map_err(|e| format!("No se pudo eliminar la carpeta mesa3d/: {e}"))?;
    }
    Ok(get_mesa3d_status(data_dir))
}

pub fn select_mesa3d_asset_url(release_json: &str) -> Result<(String, String, u64), String> {
    let rel: GitHubRelease = serde_json::from_str(release_json)
        .map_err(|e| format!("JSON inválido de Mesa3D releases/latest: {e}"))?;
    let asset = rel
        .assets
        .iter()
        .find(|a| {
            let low = a.name.to_lowercase();
            low.contains("release-mingw") && (low.ends_with(".7z") || low.ends_with(".zip"))
        })
        .or_else(|| {
            rel.assets.iter().find(|a| {
                let low = a.name.to_lowercase();
                low.contains("release-msvc") && (low.ends_with(".7z") || low.ends_with(".zip"))
            })
        })
        .ok_or_else(|| format!("No se encontró paquete release de Mesa3D en {}.", rel.tag_name))?;
    if !asset.browser_download_url.starts_with("https://") {
        return Err("URL de descarga Mesa3D rechazada: no usa HTTPS.".to_string());
    }
    Ok((
        rel.tag_name,
        asset.browser_download_url.clone(),
        asset.size,
    ))
}

#[cfg(not(windows))]
pub async fn download_and_install_mesa3d(_: &Path) -> Result<Mesa3dStatus, String> {
    Err("En Linux, instala el controlador de tu distribución.".to_string())
}

#[cfg(windows)]
pub async fn download_and_install_mesa3d(data_dir: &Path) -> Result<Mesa3dStatus, String> {
    let client = build_http_client()?;
    let resp = client
        .get(MESA3D_RELEASES_API)
        .header("User-Agent", concat!("NebulaLauncher/", env!("CARGO_PKG_VERSION")))
        .send()
        .await
        .map_err(|e| format!("Error consultando releases de Mesa3D: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API Mesa3D respondió HTTP {}", resp.status()));
    }
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Error leyendo respuesta Mesa3D: {e}"))?;
    let (tag, url, expected_size) = select_mesa3d_asset_url(&body)?;

    let install_root = mesa3d_dir(data_dir);
    fs::create_dir_all(&install_root)
        .map_err(|e| format!("Error creando carpeta mesa3d/: {e}"))?;
    let archive_path = install_root.join(format!("mesa3d-{tag}.7z"));

    let dl_resp = client
        .get(&url)
        .header("User-Agent", concat!("NebulaLauncher/", env!("CARGO_PKG_VERSION")))
        .send()
        .await
        .map_err(|e| format!("Error descargando Mesa3D {tag}: {e}"))?;
    if !dl_resp.status().is_success() {
        return Err(format!("Descarga Mesa3D falló con HTTP {}", dl_resp.status()));
    }
    let bytes = dl_resp
        .bytes()
        .await
        .map_err(|e| format!("Error leyendo archivo Mesa3D: {e}"))?;
    if expected_size > 0 && bytes.len() as u64 != expected_size {
        return Err(format!(
            "Tamaño inesperado en Mesa3D ({} vs {expected_size} B).",
            bytes.len()
        ));
    }
    fs::write(&archive_path, &bytes)
        .map_err(|e| format!("Error guardando paquete Mesa3D: {e}"))?;

    // Extraer con bsdtar nativo de Windows (libarchive + LZMA)
    let mut cmd = Command::new("tar.exe");
    cmd.args([
        "-xf",
        &archive_path.to_string_lossy(),
        "-C",
        &install_root.to_string_lossy(),
    ])
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let out = cmd
        .output()
        .await
        .map_err(|e| format!("Error ejecutando tar.exe para extraer Mesa3D (.7z): {e}"))?;
    let _ = fs::remove_file(&archive_path);
    if !out.status.success() {
        return Err(format!(
            "tar.exe no pudo extraer Mesa3D .7z: {}. Instala 7-Zip o usa una versión de Windows con bsdtar/liblzma.",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }

    let status = get_mesa3d_status(data_dir);
    if !status.installed {
        return Err("Mesa3D se extrajo pero no se encontró x64/opengl32.dll válido.".to_string());
    }
    Ok(status)
}

pub fn get_gpu_diagnostics(data_dir: &Path) -> GpuDiagnosticsSnapshot {
    let exe_path = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("nebula-launcher.exe"));
    GpuDiagnosticsSnapshot {
        launcher_exe_path: exe_path.to_string_lossy().replace('\\', "/"),
        launcher_gpu_pref: read_windows_gpu_preference(&exe_path),
        vulkan: detect_vulkan_status(),
        mesa3d: get_mesa3d_status(data_dir),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_high_priority_creation_flags() {
        #[cfg(windows)]
        {
            assert_eq!(compute_windows_creation_flags(false), CREATE_NO_WINDOW);
            assert_eq!(
                compute_windows_creation_flags(true),
                CREATE_NO_WINDOW | HIGH_PRIORITY_CLASS
            );
        }
    }

    #[test]
    fn detects_incompatible_render_mods_without_false_positives() {
        let clean = vec![
            "sodium-fabric-0.6.0.jar".to_string(),
            "iris-fabric-1.8.0.jar".to_string(),
            "moreculling-1.0.0.jar".to_string(),
            "vulkanmod-0.5.0.jar.disabled".to_string(), // desactivado => NO conflicto
        ];
        assert!(detect_incompatible_render_mods_from_filenames(&clean).is_empty());

        let bad = vec![
            "sodium-fabric-0.6.0.jar".to_string(),
            "iris-fabric-1.8.0.jar".to_string(),
            "VulkanMod_1.21.1-0.5.0.jar".to_string(),
            "moreculling-1.0.0.jar".to_string(),
        ];
        let conflicts = detect_incompatible_render_mods_from_filenames(&bad);
        assert!(conflicts.iter().any(|c| c.rule_id == "vulkan_vs_sodium"));
        assert!(conflicts.iter().any(|c| c.rule_id == "vulkan_vs_iris"));
        assert!(conflicts.iter().any(|c| c.rule_id == "vulkan_vs_moreculling"));
    }

    #[test]
    fn selects_https_release_mingw_mesa3d_asset() {
        let sample = r#"{
            "tag_name": "26.3.3",
            "assets": [
                {"name": "mesa3d-26.3.3-debug-mingw.7z", "size": 100, "browser_download_url": "https://github.com/a/debug.7z"},
                {"name": "mesa3d-26.3.3-release-mingw.7z", "size": 56009367, "browser_download_url": "https://github.com/pal1000/mesa-dist-win/releases/download/26.3.3/mesa3d-26.3.3-release-mingw.7z"}
            ]
        }"#;
        let (tag, url, size) = select_mesa3d_asset_url(sample).unwrap();
        assert_eq!(tag, "26.3.3");
        assert!(url.starts_with("https://") && url.contains("release-mingw"));
        assert_eq!(size, 56009367);
    }

    #[test]
    #[ignore = "Escribe y limpia una entrada de prueba en HKCU DirectX UserGpuPreferences"]
    fn live_windows_registry_gpu_pref_roundtrip() {
        let dummy = Path::new(r"C:\NebulaTest\nebula_gpu_pref_test.exe");
        let set_val = set_windows_gpu_preference(dummy, true).unwrap();
        assert_eq!(set_val.as_deref(), Some("GpuPreference=2;"));
        let read_back = read_windows_gpu_preference(dummy);
        println!("GPU_REG_READBACK={read_back:?}");
        assert_eq!(read_back.as_deref(), Some("GpuPreference=2;"));
        let cleared = set_windows_gpu_preference(dummy, false).unwrap();
        assert!(cleared.is_none());
        assert!(read_windows_gpu_preference(dummy).is_none());
    }

    #[test]
    fn remove_mesa3d_compat_clears_mesa3d_dir() {
        let base = std::env::temp_dir().join(format!(
            "nebula_mesa_rm_{}",
            uuid::Uuid::new_v4().as_simple()
        ));
        let dir = mesa3d_dir(&base);
        fs::create_dir_all(&dir).unwrap();
        let dummy_dll = dir.join("opengl32.dll");
        fs::write(&dummy_dll, vec![0u8; 150_000]).unwrap();
        assert!(get_mesa3d_status(&base).installed);

        let after = remove_mesa3d_compat(&base).unwrap();
        assert!(!after.installed);
        assert!(!dir.exists());

        // Idempotente si ya no existe
        let second = remove_mesa3d_compat(&base).unwrap();
        assert!(!second.installed);
        let _ = fs::remove_dir_all(&base);
    }
}
