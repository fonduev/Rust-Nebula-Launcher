pub mod auth;
pub mod cleaner;
pub mod cli_args;
pub mod crash_analyzer;
pub mod curseforge;
pub mod diagnostics;
pub mod discord_rpc;
pub mod downloader;
pub mod export;
pub mod gpu_perf;
pub mod http;
pub mod importer;
pub mod java;
pub mod launcher;
pub mod live_client;
pub mod loaders;
pub mod manifest;
pub mod migration;
pub mod modpacks;
pub mod modrinth;
pub mod nbt;
pub mod options;
pub mod screenshots;
pub mod servers;
pub mod skins;
pub mod social;
pub mod stats;
pub mod supabase;
pub mod updater;
#[cfg(target_os = "linux")]
mod linux_vault;
pub mod vault;
pub mod version_panoramas;
pub mod workshop;
pub mod worlds;
pub mod zip_extract;

use crate::core::auth::{build_accounts_snapshot, AccountsSnapshot};
use crate::core::discord_rpc::DiscordRpcStatus;
use crate::core::java::{
    detect_installed_javas_with_data_dir, infer_required_java_major, JavaRuntime,
};
use crate::core::manifest::{scan_local_versions, validate_version_id, LocalVersionSummary};
use crate::core::migration::{
    inspect_electron_migration, load_launcher_config, ElectronMigrationStatus, LauncherConfig,
};
use crate::core::stats::{compute_recommended_ram_mb, read_total_ram_mb};
use crate::core::vault::{has_verified_minecraft_account, load_accounts_store};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

#[cfg(windows)]
pub const DEFAULT_SANDBOX_MC_DIR: &str = "C:/Users/renee/Documents/Web/Nebula-Minecraft-Sandbox";

pub const GALAXY_WALLPAPERS: &[&str] = &[
    "nebula.jpg",
    "galaxy.jpg",
    "cosmos.jpg",
    "starry_night.jpg",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SandboxInstance {
    pub folder_name: String,
    pub name: String,
    pub mc_version: String,
    pub loader: String,
    pub loader_version: String,
    pub is_vanilla: bool,
    pub is_supported_phase1: bool,
    pub playtime_minutes: u64,
    pub banner_wallpaper: String,
    #[serde(default)]
    pub java_path: Option<String>,
    pub required_java_major: u32,
    #[serde(default)]
    pub custom_banner_url: Option<String>,
    #[serde(default)]
    pub custom_icon_url: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppBootstrap {
    pub app_version: String,
    pub build_mode: String,
    pub platform: String,
    pub native_updates: bool,
    pub session_storage_fallback: bool,
    pub active_theme: String,
    pub offline_dev_unlocked: bool,
    pub sandbox_mc_dir: String,
    pub launcher_data_dir: String,
    pub sandbox_exists: bool,
    pub galaxy_wallpapers: Vec<String>,
    pub instances: Vec<SandboxInstance>,
    pub local_versions: Vec<LocalVersionSummary>,
    pub detected_javas: Vec<JavaRuntime>,
    pub system_ram_total_mb: u64,
    pub recommended_ram_mb: u32,
    pub accounts: AccountsSnapshot,
    pub config: LauncherConfig,
    pub electron_migration: ElectronMigrationStatus,
    pub discord_rpc: DiscordRpcStatus,
}

#[derive(Debug, Clone)]
pub struct InstanceLaunchTarget {
    pub instance_folder: String,
    pub instance_display_name: String,
    pub game_dir: PathBuf,
    pub mc_version: String,
    pub loader: String,
    pub loader_version: Option<String>,
    pub java_path: Option<String>,
}

pub fn is_offline_allowed(has_verified_minecraft_ownership: bool) -> bool {
    has_verified_minecraft_ownership || cfg!(debug_assertions)
}

pub fn resolve_sandbox_mc_dir() -> PathBuf {
    if let Ok(override_dir) = std::env::var("NEBULA_SANDBOX_MC_DIR") {
        let trimmed = override_dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    #[cfg(windows)]
    return PathBuf::from(DEFAULT_SANDBOX_MC_DIR);

    #[cfg(target_os = "linux")]
    dirs::data_local_dir()
        .expect("No se pudo localizar el directorio de datos de usuario")
        .join("nebula-launcher")
        .join("Nebula-Minecraft-Sandbox")
}

pub fn resolve_launcher_data_dir(mc_dir: &Path) -> PathBuf {
    if let Ok(override_dir) = std::env::var("NEBULA_DATA_DIR") {
        let trimmed = override_dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    mc_dir.join(".nebula-launcher")
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct RawInstanceJson {
    name: Option<String>,
    mc_version: Option<String>,
    loader: Option<String>,
    loader_version: Option<String>,
    total_playtime_minutes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    java_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    screenshot_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    banner_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    icon_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    source: Option<String>,
    #[serde(flatten)]
    extra: BTreeMap<String, serde_json::Value>,
}

fn pick_galaxy_wallpaper(index: usize) -> String {
    GALAXY_WALLPAPERS[index % GALAXY_WALLPAPERS.len()].to_string()
}

fn resolve_local_image_data_url(inst_dir: &Path, stem: &str, max_bytes: u64) -> Option<String> {
    for ext in ["png", "jpg", "jpeg", "webp"] {
        let local = inst_dir.join(format!("{stem}.{ext}"));
        if local.is_file() {
            if let Ok(meta) = fs::metadata(&local) {
                if meta.len() > 0 && meta.len() <= max_bytes {
                    if let Ok(bytes) = fs::read(&local) {
                        use base64::engine::general_purpose::STANDARD as BASE64_STD;
                        use base64::Engine;
                        let mime = match ext {
                            "png" => "image/png",
                            "webp" => "image/webp",
                            _ => "image/jpeg",
                        };
                        return Some(format!("data:{mime};base64,{}", BASE64_STD.encode(bytes)));
                    }
                }
            }
        }
    }
    None
}

fn resolve_custom_banner_url(inst_dir: &Path, meta: Option<&RawInstanceJson>) -> Option<String> {
    if let Some(m) = meta {
        for raw in [m.banner_url.as_deref(), m.screenshot_url.as_deref()]
            .into_iter()
            .flatten()
        {
            let trimmed = raw.trim();
            if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
                return Some(trimmed.to_string());
            }
        }
    }
    resolve_local_image_data_url(inst_dir, "banner", 4 * 1024 * 1024)
}

fn resolve_custom_icon_url(inst_dir: &Path, meta: Option<&RawInstanceJson>) -> Option<String> {
    if let Some(m) = meta {
        if let Some(raw) = m.icon_url.as_deref() {
            let trimmed = raw.trim();
            if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
                return Some(trimmed.to_string());
            }
        }
    }
    resolve_local_image_data_url(inst_dir, "icon", 2 * 1024 * 1024)
}

fn detect_image_ext_from_bytes(bytes: &[u8]) -> Result<&'static str, String> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Ok("png")
    } else if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        Ok("jpg")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Ok("webp")
    } else {
        Err("Formato de imagen no soportado (usa PNG, JPEG o WebP).".to_string())
    }
}

fn apply_instance_media_input(
    inst_dir: &Path,
    stem: &str,
    input: &str,
    max_bytes: usize,
) -> Result<Option<String>, String> {
    let trimmed = input.trim();
    if trimmed == "__clear__" {
        for ext in ["png", "jpg", "jpeg", "webp"] {
            let p = inst_dir.join(format!("{stem}.{ext}"));
            if p.is_file() {
                let _ = fs::remove_file(&p);
            }
        }
        return Ok(None);
    }
    if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
        for ext in ["png", "jpg", "jpeg", "webp"] {
            let p = inst_dir.join(format!("{stem}.{ext}"));
            if p.is_file() {
                let _ = fs::remove_file(&p);
            }
        }
        return Ok(Some(trimmed.to_string()));
    }
    use base64::engine::general_purpose::STANDARD as BASE64_STD;
    use base64::Engine;
    let b64 = trimmed
        .split_once(',')
        .map(|(_, rest)| rest)
        .unwrap_or(trimmed);
    let bytes = BASE64_STD
        .decode(b64.trim())
        .map_err(|e| format!("Imagen base64 inválida para {stem}: {e}"))?;
    if bytes.is_empty() || bytes.len() > max_bytes {
        return Err(format!(
            "La imagen de {stem} debe pesar entre 1 B y {} MB.",
            max_bytes / (1024 * 1024)
        ));
    }
    let ext = detect_image_ext_from_bytes(&bytes)?;
    for old_ext in ["png", "jpg", "jpeg", "webp"] {
        let p = inst_dir.join(format!("{stem}.{old_ext}"));
        if p.is_file() {
            let _ = fs::remove_file(&p);
        }
    }
    fs::write(inst_dir.join(format!("{stem}.{ext}")), &bytes)
        .map_err(|e| format!("Error guardando {stem}.{ext}: {e}"))?;
    Ok(None)
}

pub fn update_instance_appearance(
    mc_dir: &Path,
    instance_folder: &str,
    description: Option<&str>,
    banner_input: Option<&str>,
    icon_input: Option<&str>,
) -> Result<SandboxInstance, String> {
    let folder = validate_instance_folder(instance_folder)?;
    let inst_dir = mc_dir.join("instances").join(&folder);
    let inst_json_path = inst_dir.join("instance.json");
    if !inst_json_path.is_file() {
        return Err(format!("No existe instance.json para '{folder}'."));
    }
    let raw = fs::read_to_string(&inst_json_path)
        .map_err(|e| format!("Error leyendo instance.json: {e}"))?;
    let mut meta: RawInstanceJson = serde_json::from_str(&raw)
        .map_err(|e| format!("instance.json inválido en '{folder}': {e}"))?;

    if let Some(desc) = description {
        let clean = desc.trim();
        meta.description = if clean.is_empty() {
            None
        } else {
            Some(clean.chars().take(400).collect())
        };
    }
    if let Some(b_in) = banner_input.filter(|s| !s.trim().is_empty()) {
        meta.banner_url = apply_instance_media_input(&inst_dir, "banner", b_in, 4 * 1024 * 1024)?;
        if b_in.trim() == "__clear__" {
            meta.screenshot_url = None;
        }
    }
    if let Some(i_in) = icon_input.filter(|s| !s.trim().is_empty()) {
        meta.icon_url = apply_instance_media_input(&inst_dir, "icon", i_in, 2 * 1024 * 1024)?;
    }

    let payload = serde_json::to_string_pretty(&meta)
        .map_err(|e| format!("Error serializando instance.json: {e}"))?;
    let tmp = inst_json_path.with_extension("json.tmp");
    fs::write(&tmp, payload).map_err(|e| format!("Error escribiendo {}: {e}", tmp.display()))?;
    if inst_json_path.exists() {
        let _ = fs::remove_file(&inst_json_path);
    }
    fs::rename(&tmp, &inst_json_path)
        .map_err(|e| format!("Error actualizando instance.json: {e}"))?;

    scan_sandbox_instances(mc_dir)
        .into_iter()
        .find(|i| i.folder_name == folder)
        .ok_or_else(|| format!("Instancia '{folder}' no encontrada tras actualizar apariencia."))
}

pub fn scan_sandbox_instances(mc_dir: &Path) -> Vec<SandboxInstance> {
    let instances_dir = mc_dir.join("instances");
    let Ok(entries) = fs::read_dir(&instances_dir) else {
        return Vec::new();
    };

    let mut folder_names: Vec<String> = entries
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_dir())
        .filter_map(|e| e.file_name().into_string().ok())
        .collect();
    folder_names.sort();

    let mut out = Vec::new();
    for (idx, folder) in folder_names.into_iter().enumerate() {
        let inst_dir = instances_dir.join(&folder);
        let inst_json_path = inst_dir.join("instance.json");
        let parsed = fs::read_to_string(&inst_json_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<RawInstanceJson>(&raw).ok());

        let custom_banner_url = resolve_custom_banner_url(&inst_dir, parsed.as_ref());
        let custom_icon_url = resolve_custom_icon_url(&inst_dir, parsed.as_ref());

        let (name, mc_version, loader, loader_version, playtime_minutes, java_path, description) = match parsed {
            Some(meta) => (
                meta.name
                    .filter(|s| !s.trim().is_empty() && s.trim() != "—")
                    .unwrap_or_else(|| folder.clone()),
                meta.mc_version
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| "1.21.1".to_string()),
                meta.loader
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| "vanilla".to_string()),
                meta.loader_version.unwrap_or_default(),
                meta.total_playtime_minutes.unwrap_or(0),
                meta.java_path
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty()),
                meta.description
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty()),
            ),
            None => (
                folder.clone(),
                "1.21.1".to_string(),
                "vanilla".to_string(),
                String::new(),
                0,
                None,
                None,
            ),
        };

        let loader_low = loader.to_lowercase();
        let is_vanilla = loader_low == "vanilla";
        let is_supported_phase1 = matches!(
            loader_low.as_str(),
            "vanilla" | "fabric" | "quilt" | "forge" | "neoforge" | "optifine"
        );
        let required_java_major = infer_required_java_major(Some(mc_dir), &mc_version);

        out.push(SandboxInstance {
            folder_name: folder,
            name,
            mc_version,
            loader,
            loader_version,
            is_vanilla,
            is_supported_phase1,
            playtime_minutes,
            banner_wallpaper: pick_galaxy_wallpaper(idx),
            java_path,
            required_java_major,
            custom_banner_url,
            custom_icon_url,
            description,
        });
    }

    out.sort_by(|a, b| {
        b.is_supported_phase1
            .cmp(&a.is_supported_phase1)
            .then_with(|| b.is_vanilla.cmp(&a.is_vanilla))
            .then_with(|| b.playtime_minutes.cmp(&a.playtime_minutes))
            .then_with(|| a.name.cmp(&b.name))
    });
    out
}

pub fn validate_instance_folder(folder: &str) -> Result<String, String> {
    let trimmed = folder.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains(':')
    {
        return Err(format!("Nombre de carpeta de instancia inválido: '{folder}'"));
    }
    Ok(trimmed.to_string())
}

pub fn resolve_instance_launch_target(
    mc_dir: &Path,
    version_id: &str,
    requested_folder: Option<&str>,
) -> Result<InstanceLaunchTarget, String> {
    validate_version_id(version_id)?;
    let folder = match requested_folder {
        Some(f) if !f.trim().is_empty() => validate_instance_folder(f)?,
        _ => validate_instance_folder(&format!("Vanilla {version_id}"))?,
    };

    let game_dir = mc_dir.join("instances").join(&folder);
    let inst_json_path = game_dir.join("instance.json");

    if inst_json_path.is_file() {
        if let Ok(raw) = fs::read_to_string(&inst_json_path) {
            if let Ok(meta) = serde_json::from_str::<RawInstanceJson>(&raw) {
                let loader = meta
                    .loader
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| "vanilla".to_string())
                    .to_lowercase();
                let mc_version = meta
                    .mc_version
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| version_id.to_string());
                let loader_version = meta
                    .loader_version
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                let display = meta
                    .name
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| folder.clone());

                let java_path = meta
                    .java_path
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());

                return Ok(InstanceLaunchTarget {
                    instance_folder: folder,
                    instance_display_name: display,
                    game_dir,
                    mc_version,
                    loader,
                    loader_version,
                    java_path,
                });
            }
        }
    }

    fs::create_dir_all(&game_dir)
        .map_err(|e| format!("No se pudo crear carpeta de instancia: {e}"))?;
    let new_meta = RawInstanceJson {
        name: Some(folder.clone()),
        mc_version: Some(version_id.to_string()),
        loader: Some("vanilla".to_string()),
        loader_version: Some(String::new()),
        total_playtime_minutes: Some(0),
        java_path: None,
        screenshot_url: None,
        banner_url: None,
        icon_url: None,
        description: Some(format!("Instancia Vanilla {version_id} en sandbox")),
        source: Some("mojang".to_string()),
        extra: BTreeMap::new(),
    };
    let payload = serde_json::to_string_pretty(&new_meta)
        .map_err(|e| format!("Error serializando instance.json: {e}"))?;
    fs::write(&inst_json_path, payload)
        .map_err(|e| format!("Error guardando {}: {e}", inst_json_path.display()))?;

    Ok(InstanceLaunchTarget {
        instance_folder: folder.clone(),
        instance_display_name: folder,
        game_dir,
        mc_version: version_id.to_string(),
        loader: "vanilla".to_string(),
        loader_version: None,
        java_path: None,
    })
}

/// Guarda (o limpia con `None`/vacío) el binario Java manual de una instancia en su `instance.json`,
/// preservando el resto de claves existentes.
pub fn set_instance_java_path(
    mc_dir: &Path,
    instance_folder: &str,
    java_path: Option<&str>,
) -> Result<SandboxInstance, String> {
    let folder = validate_instance_folder(instance_folder)?;
    let inst_json_path = mc_dir.join("instances").join(&folder).join("instance.json");
    if !inst_json_path.is_file() {
        return Err(format!(
            "No existe instance.json para la instancia '{folder}'."
        ));
    }

    let cleaned = java_path
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.replace('\\', "/"));

    if let Some(ref p) = cleaned {
        if !Path::new(p).is_file() {
            return Err(format!("El binario Java seleccionado no existe: '{p}'"));
        }
    }

    let raw = fs::read_to_string(&inst_json_path)
        .map_err(|e| format!("Error leyendo {}: {e}", inst_json_path.display()))?;
    let mut meta: RawInstanceJson = serde_json::from_str(&raw)
        .map_err(|e| format!("instance.json inválido en '{folder}': {e}"))?;
    meta.java_path = cleaned;

    let payload = serde_json::to_string_pretty(&meta)
        .map_err(|e| format!("Error serializando instance.json: {e}"))?;
    let tmp = inst_json_path.with_extension("json.tmp");
    fs::write(&tmp, payload)
        .map_err(|e| format!("Error escribiendo {}: {e}", tmp.display()))?;
    if inst_json_path.exists() {
        let _ = fs::remove_file(&inst_json_path);
    }
    fs::rename(&tmp, &inst_json_path)
        .map_err(|e| format!("Error actualizando {}: {e}", inst_json_path.display()))?;

    let list = scan_sandbox_instances(mc_dir);
    list.into_iter()
        .find(|i| i.folder_name == folder)
        .ok_or_else(|| format!("Instancia '{folder}' no encontrada tras guardar javaPath."))
}

pub fn create_vanilla_instance_in_sandbox(
    mc_dir: &Path,
    version_id: &str,
    display_name: Option<&str>,
) -> Result<SandboxInstance, String> {
    validate_version_id(version_id)?;
    let raw_folder = display_name
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("Vanilla {version_id}"));
    let target = resolve_instance_launch_target(mc_dir, version_id, Some(&raw_folder))?;

    let list = scan_sandbox_instances(mc_dir);
    list.into_iter()
        .find(|i| i.folder_name == target.instance_folder)
        .ok_or_else(|| "La instancia se creó pero no pudo leerse del sandbox.".to_string())
}

pub fn build_bootstrap(discord_rpc: DiscordRpcStatus) -> AppBootstrap {
    let sandbox_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&sandbox_dir);
    let instances = scan_sandbox_instances(&sandbox_dir);
    let local_versions = scan_local_versions(&sandbox_dir);
    let detected_javas = detect_installed_javas_with_data_dir(Some(&sandbox_dir), Some(&data_dir));
    let system_ram_total_mb = read_total_ram_mb();
    let recommended_ram_mb = compute_recommended_ram_mb(system_ram_total_mb);
    let accounts_store = load_accounts_store(&data_dir);
    let verified_ownership = has_verified_minecraft_account(&accounts_store)
        && crate::core::vault::has_verified_vault_minecraft_account(&data_dir, &accounts_store);
    let accounts = build_accounts_snapshot(&data_dir);
    let config = load_launcher_config(&data_dir);
    let electron_migration = inspect_electron_migration(&data_dir, None);

    AppBootstrap {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        platform: std::env::consts::OS.to_string(),
        native_updates: cfg!(windows) || std::env::var_os("APPIMAGE").is_some(),
        session_storage_fallback: crate::core::vault::is_session_storage_fallback_active(),
        build_mode: if cfg!(debug_assertions) {
            "development".to_string()
        } else {
            "release".to_string()
        },
        active_theme: "galaxy".to_string(),
        offline_dev_unlocked: is_offline_allowed(verified_ownership),
        sandbox_mc_dir: sandbox_dir.to_string_lossy().replace('\\', "/"),
        launcher_data_dir: data_dir.to_string_lossy().replace('\\', "/"),
        sandbox_exists: sandbox_dir.exists(),
        galaxy_wallpapers: GALAXY_WALLPAPERS.iter().map(|s| (*s).to_string()).collect(),
        instances,
        local_versions,
        detected_javas,
        system_ram_total_mb,
        recommended_ram_mb,
        accounts,
        config,
        electron_migration,
        discord_rpc,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("nebula_phase1b_{name}_{nanos}"))
    }

    #[test]
    fn sandbox_path_never_uses_roaming_dot_minecraft() {
        let dir = resolve_sandbox_mc_dir();
        let normalized = dir.to_string_lossy().to_lowercase();
        assert!(!normalized.contains("appdata\\roaming\\.minecraft"));
        assert!(!normalized.contains("appdata/roaming/.minecraft"));
        assert!(normalized.contains("nebula-minecraft-sandbox"));
    }

    #[test]
    fn galaxy_wallpapers_contain_only_four_expected_backgrounds() {
        assert_eq!(
            GALAXY_WALLPAPERS,
            &["nebula.jpg", "galaxy.jpg", "cosmos.jpg", "starry_night.jpg"]
        );
    }

    #[test]
    fn offline_policy_respects_build_mode() {
        assert!(is_offline_allowed(true));
        assert_eq!(is_offline_allowed(false), cfg!(debug_assertions));
    }

    #[test]
    fn scan_sandbox_instances_marks_fabric_and_quilt_supported_in_phase1() {
        let tmp = unique_temp_dir("scan");
        let valid = tmp.join("instances").join("Nebula 26.3");
        let quilt = tmp.join("instances").join("Quilt Pack");
        let forge = tmp.join("instances").join("Forge Pack");
        fs::create_dir_all(&valid).unwrap();
        fs::create_dir_all(&quilt).unwrap();
        fs::create_dir_all(&forge).unwrap();

        fs::write(
            valid.join("instance.json"),
            r#"{"name":"Nebula 26.3","mcVersion":"26.3","loader":"fabric","loaderVersion":"0.20.1","totalPlaytimeMinutes":42}"#,
        )
        .unwrap();
        fs::write(
            quilt.join("instance.json"),
            r#"{"name":"Quilt Pack","mcVersion":"1.20.1","loader":"quilt","loaderVersion":"0.26.0"}"#,
        )
        .unwrap();
        fs::write(
            forge.join("instance.json"),
            r#"{"name":"Forge Pack","mcVersion":"1.20.1","loader":"forge","loaderVersion":"47.2.0"}"#,
        )
        .unwrap();

        let list = scan_sandbox_instances(&tmp);
        assert_eq!(list.len(), 3);
        let fab = list.iter().find(|i| i.name == "Nebula 26.3").unwrap();
        let qlt = list.iter().find(|i| i.name == "Quilt Pack").unwrap();
        let frg = list.iter().find(|i| i.name == "Forge Pack").unwrap();
        assert!(fab.is_supported_phase1);
        assert!(qlt.is_supported_phase1);
        assert!(frg.is_supported_phase1);

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn resolves_fabric_instance_target_without_overwriting_loader() {
        let tmp = unique_temp_dir("fabric_target");
        let fabric_dir = tmp.join("instances").join("FabricPack");
        fs::create_dir_all(&fabric_dir).unwrap();
        fs::write(
            fabric_dir.join("instance.json"),
            r#"{"name":"FabricPack","mcVersion":"1.21.1","loader":"fabric","loaderVersion":"0.16.5"}"#,
        )
        .unwrap();

        let target = resolve_instance_launch_target(&tmp, "1.21.1", Some("FabricPack")).unwrap();
        assert_eq!(target.loader, "fabric");
        assert_eq!(target.loader_version.as_deref(), Some("0.16.5"));
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn set_instance_java_path_preserves_unknown_keys_and_validates_binary() {
        let tmp = unique_temp_dir("java_path");
        let inst_dir = tmp.join("instances").join("CustomJava");
        fs::create_dir_all(&inst_dir).unwrap();
        let fake_java = tmp.join("java.exe");
        fs::write(&fake_java, b"stub").unwrap();
        fs::write(
            inst_dir.join("instance.json"),
            r#"{"name":"CustomJava","mcVersion":"1.21.1","loader":"vanilla","customKey":"keep-me"}"#,
        )
        .unwrap();

        let missing = tmp.join("missing_java.exe");
        assert!(set_instance_java_path(&tmp, "CustomJava", Some(&missing.to_string_lossy())).is_err());

        let updated =
            set_instance_java_path(&tmp, "CustomJava", Some(&fake_java.to_string_lossy())).unwrap();
        assert_eq!(
            updated.java_path.as_deref(),
            Some(fake_java.to_string_lossy().replace('\\', "/").as_str())
        );

        let raw: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(inst_dir.join("instance.json")).unwrap()).unwrap();
        assert_eq!(raw["customKey"], "keep-me");

        let cleared = set_instance_java_path(&tmp, "CustomJava", None).unwrap();
        assert!(cleared.java_path.is_none());
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn update_instance_appearance_saves_media_and_preserves_unknown_keys() {
        use base64::engine::general_purpose::STANDARD as BASE64_STD;
        use base64::Engine;
        let tmp = unique_temp_dir("appearance");
        let inst_dir = tmp.join("instances").join("StyledPack");
        fs::create_dir_all(&inst_dir).unwrap();
        fs::write(
            inst_dir.join("instance.json"),
            r#"{"name":"StyledPack","mcVersion":"1.21.1","loader":"fabric","extraField":42}"#,
        )
        .unwrap();
        let tiny_png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde";
        let data_url = format!("data:image/png;base64,{}", BASE64_STD.encode(tiny_png));

        let updated = update_instance_appearance(
            &tmp,
            "StyledPack",
            Some("Mi pack de galaxia"),
            Some(&data_url),
            Some(&data_url),
        )
        .unwrap();
        assert_eq!(updated.description.as_deref(), Some("Mi pack de galaxia"));
        assert!(updated.custom_banner_url.as_deref().unwrap().starts_with("data:image/png;base64,"));
        assert!(updated.custom_icon_url.as_deref().unwrap().starts_with("data:image/png;base64,"));
        assert!(inst_dir.join("banner.png").is_file());
        assert!(inst_dir.join("icon.png").is_file());

        let raw: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(inst_dir.join("instance.json")).unwrap()).unwrap();
        assert_eq!(raw["extraField"], 42);

        let cleared =
            update_instance_appearance(&tmp, "StyledPack", None, Some("__clear__"), Some("__clear__"))
                .unwrap();
        assert!(cleared.custom_banner_url.is_none());
        assert!(cleared.custom_icon_url.is_none());
        assert!(!inst_dir.join("banner.png").exists());
        assert!(!inst_dir.join("icon.png").exists());
        let _ = fs::remove_dir_all(&tmp);
    }
}
