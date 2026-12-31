use crate::core::vault::{
    load_accounts_store, save_accounts_store, SavedAccountType, StoredAccountMeta,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherConfig {
    pub ram_mb: u32,
    pub ram_min_mb: u32,
    pub java_path: String,
    pub jvm_flags: Vec<String>,
    pub jvm_args_raw: String,
    #[serde(default)]
    pub prepend_command: String,
    pub language: String,
    pub multi_instance: bool,
    pub gpu_compat_mode: bool,
    #[serde(default = "default_mesa_driver")]
    pub mesa_driver: String,
    #[serde(default)]
    pub gpu_high_perf: bool,
    #[serde(default)]
    pub high_process_priority: bool,
    pub discord_rpc: bool,
    pub close_action: String,
    pub close_to_tray: bool,
    pub auto_close_launcher: bool,
    pub auto_update: bool,
    #[serde(default)]
    pub performance_mode: bool,
    #[serde(default)]
    pub onboarding_completed: bool,
    #[serde(default)]
    pub walkthrough_completed: bool,
    #[serde(default)]
    pub import_deferred: bool,
    #[serde(default)]
    pub import_hint_pending: bool,
    #[serde(default = "default_true")]
    pub social_show_activity: bool,
    #[serde(default)]
    pub offline_mode: bool,
    #[serde(default)]
    pub featured_server_address: String,
    #[serde(default)]
    pub custom_data_dir: String,
    pub migrated_from_electron_at: Option<u64>,
    pub omitted_plaintext_secrets_count: usize,
}

fn default_mesa_driver() -> String {
    "d3d12".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeferredImportEvent {
    Defer,
    DismissHint,
    Imported,
}

pub fn apply_deferred_import_event(cfg: &mut LauncherConfig, event: DeferredImportEvent) {
    match event {
        DeferredImportEvent::Defer => {
            cfg.import_deferred = true;
            cfg.import_hint_pending = true;
        }
        DeferredImportEvent::DismissHint => {
            cfg.import_hint_pending = false;
        }
        DeferredImportEvent::Imported => {
            cfg.import_deferred = false;
            cfg.import_hint_pending = false;
        }
    }
}

impl Default for LauncherConfig {
    fn default() -> Self {
        Self {
            ram_mb: 4096,
            ram_min_mb: 512,
            java_path: String::new(),
            jvm_flags: Vec::new(),
            jvm_args_raw: String::new(),
            prepend_command: String::new(),
            language: "es".to_string(),
            multi_instance: true,
            gpu_compat_mode: false,
            mesa_driver: default_mesa_driver(),
            gpu_high_perf: false,
            high_process_priority: false,
            discord_rpc: true,
            close_action: "ask".to_string(),
            close_to_tray: false,
            auto_close_launcher: false,
            auto_update: true,
            performance_mode: false,
            onboarding_completed: false,
            walkthrough_completed: false,
            import_deferred: false,
            import_hint_pending: false,
            social_show_activity: true,
            offline_mode: false,
            featured_server_address: String::new(),
            custom_data_dir: String::new(),
            migrated_from_electron_at: None,
            omitted_plaintext_secrets_count: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ElectronMigrationStatus {
    pub electron_dir: String,
    pub electron_detected: bool,
    pub has_settings: bool,
    pub has_stats: bool,
    pub has_plaintext_auth_tokens: bool,
    pub already_migrated_at: Option<u64>,
    pub last_auth_username: Option<String>,
    pub detected_ram_mb: Option<u32>,
    pub detected_playtime_minutes: Option<u64>,
    pub detected_sessions: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ElectronMigrationResult {
    pub migrated_settings: bool,
    pub migrated_stats: bool,
    pub migrated_reference_account: Option<String>,
    pub omitted_plaintext_secrets_count: usize,
    pub config: LauncherConfig,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn resolve_electron_data_dir() -> PathBuf {
    #[cfg(target_os = "linux")]
    if let Some(config) = dirs::config_dir() {
        return config.join("astral-nebula-launcher");
    }
    #[cfg(windows)]
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata).join("astral-nebula-launcher");
    }
    PathBuf::from("astral-nebula-launcher")
}

pub fn config_json_path(data_dir: &Path) -> PathBuf {
    data_dir.join("config.json")
}

pub fn stats_json_path(data_dir: &Path) -> PathBuf {
    data_dir.join("stats.json")
}

pub fn load_launcher_config(data_dir: &Path) -> LauncherConfig {
    let Ok(raw) = fs::read_to_string(config_json_path(data_dir)) else {
        return LauncherConfig::default();
    };
    serde_json::from_str::<LauncherConfig>(&raw).unwrap_or_default()
}

pub fn save_launcher_config(data_dir: &Path, cfg: &LauncherConfig) -> Result<(), String> {
    fs::create_dir_all(data_dir)
        .map_err(|e| format!("No se pudo crear directorio de configuración: {e}"))?;
    let json = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("Error serializando config.json: {e}"))?;
    fs::write(config_json_path(data_dir), json)
        .map_err(|e| format!("Error guardando config.json: {e}"))
}

fn parse_ram_mb_value(val: Option<&Value>, default_mb: u32) -> u32 {
    match val {
        Some(Value::Number(n)) => {
            if let Some(v) = n.as_u64() {
                if v > 0 && v <= 64 {
                    (v as u32) * 1024
                } else {
                    (v as u32).clamp(512, 32768)
                }
            } else {
                default_mb
            }
        }
        Some(Value::String(s)) => {
            let digits: String = s.chars().filter(|c| c.is_ascii_digit()).collect();
            if let Ok(v) = digits.parse::<u32>() {
                if s.to_lowercase().contains('g') || (v > 0 && v <= 64) {
                    (v * 1024).clamp(512, 32768)
                } else {
                    v.clamp(512, 32768)
                }
            } else {
                default_mb
            }
        }
        _ => default_mb,
    }
}

pub fn inspect_electron_migration(
    rust_data_dir: &Path,
    electron_dir_override: Option<&Path>,
) -> ElectronMigrationStatus {
    let electron_dir = electron_dir_override
        .map(|p| p.to_path_buf())
        .unwrap_or_else(resolve_electron_data_dir);
    let settings_path = electron_dir.join("settings.json");
    let stats_path = electron_dir.join("stats.json");
    let current_cfg = load_launcher_config(rust_data_dir);

    let settings_val: Option<Value> = fs::read_to_string(&settings_path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok());
    let stats_val: Option<Value> = fs::read_to_string(&stats_path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok());

    let last_auth = settings_val
        .as_ref()
        .and_then(|v| v.get("lastAuthData"))
        .and_then(|v| v.as_object());

    let has_plaintext_auth_tokens = last_auth
        .map(|obj| {
            obj.get("refreshToken")
                .and_then(|v| v.as_str())
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false)
                || obj
                    .get("accessToken")
                    .and_then(|v| v.as_str())
                    .map(|s| !s.trim().is_empty())
                    .unwrap_or(false)
        })
        .unwrap_or(false);

    let last_auth_username = last_auth
        .and_then(|obj| obj.get("name"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .filter(|s| !s.trim().is_empty());

    let detected_ram_mb = settings_val.as_ref().map(|v| {
        parse_ram_mb_value(v.get("ramMax").or_else(|| v.get("ram")), 4096)
    });

    let detected_playtime_minutes = stats_val
        .as_ref()
        .and_then(|v| v.get("totalPlayTimeMinutes"))
        .and_then(|v| v.as_u64());
    let detected_sessions = stats_val
        .as_ref()
        .and_then(|v| v.get("totalSessions"))
        .and_then(|v| v.as_u64());

    ElectronMigrationStatus {
        electron_dir: electron_dir.to_string_lossy().replace('\\', "/"),
        electron_detected: electron_dir.exists() && (settings_path.is_file() || stats_path.is_file()),
        has_settings: settings_path.is_file(),
        has_stats: stats_path.is_file(),
        has_plaintext_auth_tokens,
        already_migrated_at: current_cfg.migrated_from_electron_at,
        last_auth_username,
        detected_ram_mb,
        detected_playtime_minutes,
        detected_sessions,
    }
}

/// Migra preferencias no sensibles, estadísticas y referencia de cuenta desde Electron
/// (`AppData/Roaming/astral-nebula-launcher/`).
/// NUNCA copia `refreshToken` ni `accessToken` en texto plano.
pub fn migrate_from_electron(
    rust_data_dir: &Path,
    electron_dir_override: Option<&Path>,
) -> Result<ElectronMigrationResult, String> {
    let electron_dir = electron_dir_override
        .map(|p| p.to_path_buf())
        .unwrap_or_else(resolve_electron_data_dir);

    if !electron_dir.exists() {
        return Err(format!(
            "No se encontró carpeta previa de Electron en {}",
            electron_dir.display()
        ));
    }

    fs::create_dir_all(rust_data_dir)
        .map_err(|e| format!("No se pudo preparar directorio de datos: {e}"))?;

    let mut cfg = load_launcher_config(rust_data_dir);
    let mut migrated_settings = false;
    let mut omitted_secrets = 0usize;
    let mut migrated_ref_name: Option<String> = None;

    let settings_path = electron_dir.join("settings.json");
    if settings_path.is_file() {
        let raw = fs::read_to_string(&settings_path)
            .map_err(|e| format!("Error leyendo settings.json de Electron: {e}"))?;
        let val: Value = serde_json::from_str(&raw)
            .map_err(|e| format!("settings.json de Electron inválido: {e}"))?;

        cfg.ram_mb = parse_ram_mb_value(val.get("ramMax").or_else(|| val.get("ram")), cfg.ram_mb);
        cfg.ram_min_mb = parse_ram_mb_value(val.get("ramMin"), cfg.ram_min_mb);
        if let Some(java) = val.get("javaPath").and_then(|v| v.as_str()) {
            let trimmed = java.trim();
            if !trimmed.is_empty() && Path::new(trimmed).is_file() {
                cfg.java_path = trimmed.to_string();
            }
        }
        if let Some(flags) = val.get("jvmFlags").and_then(|v| v.as_array()) {
            cfg.jvm_flags = flags
                .iter()
                .filter_map(|item| item.as_str().map(|s| s.to_string()))
                .collect();
        }
        if let Some(raw_args) = val.get("jvmArgs").and_then(|v| v.as_str()) {
            cfg.jvm_args_raw = raw_args.to_string();
        }
        if let Some(lang) = val.get("language").and_then(|v| v.as_str()) {
            if matches!(lang, "es" | "en" | "pt") {
                cfg.language = lang.to_string();
            }
        }
        if let Some(b) = val.get("multiInstance").and_then(|v| v.as_bool()) {
            cfg.multi_instance = b;
        }
        if let Some(b) = val.get("gpuCompatMode").and_then(|v| v.as_bool()) {
            cfg.gpu_compat_mode = b;
        }
        if let Some(b) = val.get("discordRpc").and_then(|v| v.as_bool()) {
            cfg.discord_rpc = b;
        }
        if let Some(ca) = val.get("closeAction").and_then(|v| v.as_str()) {
            cfg.close_action = ca.to_string();
        }
        if let Some(b) = val.get("closeToTray").and_then(|v| v.as_bool()) {
            cfg.close_to_tray = b;
        }
        if let Some(b) = val.get("autoCloseLauncher").and_then(|v| v.as_bool()) {
            cfg.auto_close_launcher = b;
        }
        if let Some(b) = val.get("autoUpdate").and_then(|v| v.as_bool()) {
            cfg.auto_update = b;
        }

        // Cuenta de referencia NO secreta: omitir estrictamente refreshToken y accessToken planos
        if let Some(auth_obj) = val.get("lastAuthData").and_then(|v| v.as_object()) {
            if auth_obj
                .get("refreshToken")
                .and_then(|v| v.as_str())
                .map(|s| !s.is_empty())
                .unwrap_or(false)
            {
                omitted_secrets += 1;
            }
            if auth_obj
                .get("accessToken")
                .and_then(|v| v.as_str())
                .map(|s| !s.is_empty())
                .unwrap_or(false)
            {
                omitted_secrets += 1;
            }

            if let Some(name) = auth_obj
                .get("name")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
            {
                let uuid = auth_obj
                    .get("uuid")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let mut store = load_accounts_store(rust_data_dir);
                let already_verified = store.accounts.iter().any(|a| {
                    a.account_type == SavedAccountType::Microsoft
                        && (a.uuid.eq_ignore_ascii_case(&uuid) || a.username.eq_ignore_ascii_case(name))
                });
                if !already_verified {
                    let stub_id = format!("migrated-{}", name.to_lowercase());
                    store.accounts.retain(|a| a.id != stub_id);
                    store.accounts.push(StoredAccountMeta {
                        id: stub_id,
                        username: name.to_string(),
                        uuid,
                        account_type: SavedAccountType::MigratedMicrosoftReauth,
                        owns_minecraft: false,
                        needs_reauth: true,
                        skin_url: None,
                        vault_file: None,
                        linked_mc_uuid: None,
                        linked_mc_username: None,
                        linked_mc_verified: false,
                        updated_at_epoch_ms: now_ms(),
                    });
                    save_accounts_store(rust_data_dir, &store)?;
                    migrated_ref_name = Some(name.to_string());
                }
            }
        }

        migrated_settings = true;
    }

    let stats_src = electron_dir.join("stats.json");
    let mut migrated_stats = false;
    if stats_src.is_file() {
        let raw_stats = fs::read_to_string(&stats_src)
            .map_err(|e| format!("Error leyendo stats.json de Electron: {e}"))?;
        let parsed: Value = serde_json::from_str(&raw_stats)
            .map_err(|e| format!("stats.json de Electron inválido: {e}"))?;
        let pretty = serde_json::to_string_pretty(&parsed)
            .map_err(|e| format!("Error serializando stats.json migrado: {e}"))?;
        fs::write(stats_json_path(rust_data_dir), pretty)
            .map_err(|e| format!("Error escribiendo stats.json migrado: {e}"))?;
        migrated_stats = true;
    }

    cfg.migrated_from_electron_at = Some(now_ms());
    cfg.omitted_plaintext_secrets_count = omitted_secrets;
    save_launcher_config(rust_data_dir, &cfg)?;

    Ok(ElectronMigrationResult {
        migrated_settings,
        migrated_stats,
        migrated_reference_account: migrated_ref_name,
        omitted_plaintext_secrets_count: omitted_secrets,
        config: cfg,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_tmp(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("nebula_mig_{name}_{nanos}"))
    }

    #[test]
    fn migration_copies_preferences_and_stats_but_never_plaintext_tokens() {
        let electron_dir = unique_tmp("electron_src");
        let rust_dir = unique_tmp("rust_dst");
        fs::create_dir_all(&electron_dir).unwrap();

        let fake_refresh = "PLAINTEXT_REFRESH_SECRET_DO_NOT_MIGRATE";
        let fake_access = "PLAINTEXT_ACCESS_SECRET_DO_NOT_MIGRATE";

        fs::write(
            electron_dir.join("settings.json"),
            format!(
                r#"{{
                    "ramMax": 6144,
                    "ramMin": 1024,
                    "language": "en",
                    "discordRpc": false,
                    "gpuCompatMode": true,
                    "jvmArgs": "-XX:+UseG1GC",
                    "lastAuthData": {{
                        "name": "FondueETC",
                        "uuid": "1234567890abcdef",
                        "accessToken": "{fake_access}",
                        "refreshToken": "{fake_refresh}",
                        "userType": "msa"
                    }}
                }}"#
            ),
        )
        .unwrap();

        fs::write(
            electron_dir.join("stats.json"),
            r#"{"totalPlayTimeMinutes": 500, "totalSessions": 12}"#,
        )
        .unwrap();

        let status = inspect_electron_migration(&rust_dir, Some(&electron_dir));
        assert!(status.electron_detected);
        assert!(status.has_plaintext_auth_tokens);
        assert_eq!(status.detected_ram_mb, Some(6144));

        let res = migrate_from_electron(&rust_dir, Some(&electron_dir)).unwrap();
        assert!(res.migrated_settings);
        assert!(res.migrated_stats);
        assert_eq!(res.omitted_plaintext_secrets_count, 2);
        assert_eq!(res.config.ram_mb, 6144);
        assert_eq!(res.config.language, "en");
        assert!(!res.config.discord_rpc);
        assert!(res.config.gpu_compat_mode);
        assert_eq!(res.migrated_reference_account.as_deref(), Some("FondueETC"));

        // Ningún archivo en destino puede contener el refresh_token ni access_token plano
        for file in ["config.json", "accounts.json", "stats.json"] {
            let content = fs::read_to_string(rust_dir.join(file)).unwrap();
            assert!(!content.contains(fake_refresh), "{file} leaked refreshToken!");
            assert!(!content.contains(fake_access), "{file} leaked accessToken!");
        }

        let store = load_accounts_store(&rust_dir);
        assert_eq!(store.accounts.len(), 1);
        assert_eq!(store.accounts[0].account_type, SavedAccountType::MigratedMicrosoftReauth);
        assert!(store.accounts[0].needs_reauth);
        assert!(!store.accounts[0].owns_minecraft);

        let _ = fs::remove_dir_all(&electron_dir);
        let _ = fs::remove_dir_all(&rust_dir);
    }

    #[test]
    fn gpu_high_perf_defaults_to_false_and_respects_explicit_true() {
        assert!(!LauncherConfig::default().gpu_high_perf);

        let missing_key = r#"{
            "ramMb": 4096,
            "ramMinMb": 512,
            "javaPath": "",
            "jvmFlags": [],
            "jvmArgsRaw": "",
            "language": "es",
            "multiInstance": true,
            "gpuCompatMode": false,
            "discordRpc": true,
            "closeAction": "ask",
            "closeToTray": false,
            "autoCloseLauncher": false,
            "autoUpdate": true,
            "omittedPlaintextSecretsCount": 0
        }"#;
        let parsed_default: LauncherConfig = serde_json::from_str(missing_key).unwrap();
        assert!(!parsed_default.gpu_high_perf);

        let explicit_true = missing_key.replace(
            r#""gpuCompatMode": false,"#,
            r#""gpuCompatMode": false, "gpuHighPerf": true,"#,
        );
        let parsed_true: LauncherConfig = serde_json::from_str(&explicit_true).unwrap();
        assert!(parsed_true.gpu_high_perf);
    }

    #[test]
    fn deferred_import_state_transitions_cleanly() {
        let mut cfg = LauncherConfig::default();
        assert!(!cfg.import_deferred && !cfg.import_hint_pending);
        assert!(cfg.social_show_activity);
        apply_deferred_import_event(&mut cfg, DeferredImportEvent::Defer);
        assert!(cfg.import_deferred && cfg.import_hint_pending);
        apply_deferred_import_event(&mut cfg, DeferredImportEvent::DismissHint);
        assert!(cfg.import_deferred && !cfg.import_hint_pending);
        apply_deferred_import_event(&mut cfg, DeferredImportEvent::Imported);
        assert!(!cfg.import_deferred && !cfg.import_hint_pending);
    }
}
