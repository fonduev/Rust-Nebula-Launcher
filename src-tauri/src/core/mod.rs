pub mod auth;
pub mod cleaner;
pub mod cli_args;
pub mod crash_analyzer;
pub mod curseforge;
pub mod discord_rpc;
pub mod downloader;
pub mod http;
pub mod java;
pub mod launcher;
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
pub mod vault;
pub mod worlds;
pub mod zip_extract;

use crate::core::auth::{build_accounts_snapshot, AccountsSnapshot};
use crate::core::discord_rpc::DiscordRpcStatus;
use crate::core::java::{detect_installed_javas, JavaRuntime};
use crate::core::manifest::{scan_local_versions, validate_version_id, LocalVersionSummary};
use crate::core::migration::{
    inspect_electron_migration, load_launcher_config, ElectronMigrationStatus, LauncherConfig,
};
use crate::core::vault::{has_verified_minecraft_account, load_accounts_store};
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
    pub is_supported_phase1: bool,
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
    pub launcher_data_dir: String,
    pub sandbox_exists: bool,
    pub galaxy_wallpapers: Vec<String>,
    pub instances: Vec<SandboxInstance>,
    pub local_versions: Vec<LocalVersionSummary>,
    pub detected_javas: Vec<JavaRuntime>,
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

        let loader_low = loader.to_lowercase();
        let is_vanilla = loader_low == "vanilla";
        let is_supported_phase1 = matches!(
            loader_low.as_str(),
            "vanilla" | "fabric" | "quilt" | "forge" | "neoforge" | "optifine"
        );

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

                return Ok(InstanceLaunchTarget {
                    instance_folder: folder,
                    instance_display_name: display,
                    game_dir,
                    mc_version,
                    loader,
                    loader_version,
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
        description: Some(format!("Instancia Vanilla {version_id} en sandbox")),
        source: Some("mojang".to_string()),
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
    })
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
    let detected_javas = detect_installed_javas(Some(&sandbox_dir));
    let accounts_store = load_accounts_store(&data_dir);
    let verified_ownership = has_verified_minecraft_account(&accounts_store);
    let accounts = build_accounts_snapshot(&data_dir);
    let config = load_launcher_config(&data_dir);
    let electron_migration = inspect_electron_migration(&data_dir, None);

    AppBootstrap {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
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
}
