pub mod downloader;
pub mod http;
pub mod java;
pub mod launcher;
pub mod manifest;
pub mod zip_extract;

use crate::core::java::{detect_installed_javas, JavaRuntime};
use crate::core::manifest::{scan_local_versions, validate_version_id, LocalVersionSummary};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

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
    pub playtime_minutes: u64,
    pub banner_wallpaper: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppBootstrap {
    pub app_version: String,
    pub build_mode: String,
    pub active_theme: String,
    pub offline_dev_unlocked: bool,
    pub sandbox_mc_dir: String,
    pub sandbox_exists: bool,
    pub galaxy_wallpapers: Vec<String>,
    pub instances: Vec<SandboxInstance>,
    pub local_versions: Vec<LocalVersionSummary>,
    pub detected_javas: Vec<JavaRuntime>,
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
    PathBuf::from(DEFAULT_SANDBOX_MC_DIR)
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
    description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    source: Option<String>,
}

fn pick_galaxy_wallpaper(index: usize) -> String {
    GALAXY_WALLPAPERS[index % GALAXY_WALLPAPERS.len()].to_string()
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
        let inst_json_path = instances_dir.join(&folder).join("instance.json");
        let parsed = fs::read_to_string(&inst_json_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<RawInstanceJson>(&raw).ok());

        let (name, mc_version, loader, loader_version, playtime_minutes) = match parsed {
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
            ),
            None => (
                folder.clone(),
                "1.21.1".to_string(),
                "vanilla".to_string(),
                String::new(),
                0,
            ),
        };

        let is_vanilla = loader.eq_ignore_ascii_case("vanilla");

        out.push(SandboxInstance {
            folder_name: folder,
            name,
            mc_version,
            loader,
            loader_version,
            is_vanilla,
            playtime_minutes,
            banner_wallpaper: pick_galaxy_wallpaper(idx),
        });
    }

    out.sort_by(|a, b| {
        b.is_vanilla
            .cmp(&a.is_vanilla)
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

pub fn ensure_vanilla_instance_dir(
    mc_dir: &Path,
    version_id: &str,
    requested_folder: Option<&str>,
) -> Result<(String, PathBuf), String> {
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
                if let Some(loader) = meta.loader {
                    if !loader.eq_ignore_ascii_case("vanilla") {
                        return Err(format!(
                            "La instancia '{folder}' usa el loader '{loader}'. En Fase 1A solo se lanza Vanilla (loaders en Fase 1B)."
                        ));
                    }
                }
            }
        }
    } else {
        fs::create_dir_all(&game_dir)
            .map_err(|e| format!("No se pudo crear carpeta de instancia: {e}"))?;
        let new_meta = RawInstanceJson {
            name: Some(folder.clone()),
            mc_version: Some(version_id.to_string()),
            loader: Some("vanilla".to_string()),
            loader_version: Some(String::new()),
            total_playtime_minutes: Some(0),
            description: Some(format!("Instancia Vanilla {version_id} en sandbox")),
            source: Some("mojang".to_string()),
        };
        let payload = serde_json::to_string_pretty(&new_meta)
            .map_err(|e| format!("Error serializando instance.json: {e}"))?;
        fs::write(&inst_json_path, payload)
            .map_err(|e| format!("Error guardando {}: {e}", inst_json_path.display()))?;
    }

    Ok((folder, game_dir))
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
    let (folder, _) = ensure_vanilla_instance_dir(mc_dir, version_id, Some(&raw_folder))?;

    let list = scan_sandbox_instances(mc_dir);
    list.into_iter()
        .find(|i| i.folder_name == folder)
        .ok_or_else(|| "La instancia se creó pero no pudo leerse del sandbox.".to_string())
}

pub fn build_bootstrap() -> AppBootstrap {
    let sandbox_dir = resolve_sandbox_mc_dir();
    let instances = scan_sandbox_instances(&sandbox_dir);
    let local_versions = scan_local_versions(&sandbox_dir);
    let detected_javas = detect_installed_javas(Some(&sandbox_dir));

    AppBootstrap {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        build_mode: if cfg!(debug_assertions) {
            "development".to_string()
        } else {
            "release".to_string()
        },
        active_theme: "galaxy".to_string(),
        offline_dev_unlocked: is_offline_allowed(false),
        sandbox_mc_dir: sandbox_dir.to_string_lossy().replace('\\', "/"),
        sandbox_exists: sandbox_dir.exists(),
        galaxy_wallpapers: GALAXY_WALLPAPERS.iter().map(|s| (*s).to_string()).collect(),
        instances,
        local_versions,
        detected_javas,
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
        std::env::temp_dir().join(format!("nebula_phase1a_{name}_{nanos}"))
    }

    #[test]
    fn sandbox_path_never_uses_roaming_dot_minecraft() {
        let dir = PathBuf::from(DEFAULT_SANDBOX_MC_DIR);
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
    fn scan_sandbox_instances_reads_valid_and_falls_back_on_corrupt_json() {
        let tmp = unique_temp_dir("scan");
        let valid = tmp.join("instances").join("Nebula 26.3");
        let broken = tmp.join("instances").join("Broken Pack");
        fs::create_dir_all(&valid).unwrap();
        fs::create_dir_all(&broken).unwrap();

        fs::write(
            valid.join("instance.json"),
            r#"{"name":"Nebula 26.3","mcVersion":"26.3","loader":"fabric","loaderVersion":"0.20.1","totalPlaytimeMinutes":42}"#,
        )
        .unwrap();
        fs::write(broken.join("instance.json"), "{not-json").unwrap();

        let list = scan_sandbox_instances(&tmp);
        assert_eq!(list.len(), 2);
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn creates_vanilla_instance_and_rejects_fabric_on_vanilla_launch() {
        let tmp = unique_temp_dir("vanilla_inst");
        let created = create_vanilla_instance_in_sandbox(&tmp, "1.21.1", None).unwrap();
        assert_eq!(created.folder_name, "Vanilla 1.21.1");
        assert!(created.is_vanilla);

        let fabric_dir = tmp.join("instances").join("FabricPack");
        fs::create_dir_all(&fabric_dir).unwrap();
        fs::write(
            fabric_dir.join("instance.json"),
            r#"{"name":"FabricPack","mcVersion":"1.21.1","loader":"fabric","loaderVersion":"0.20.1"}"#,
        )
        .unwrap();

        let err = ensure_vanilla_instance_dir(&tmp, "1.21.1", Some("FabricPack")).unwrap_err();
        assert!(err.contains("Fase 1B"));
        let _ = fs::remove_dir_all(&tmp);
    }
}
