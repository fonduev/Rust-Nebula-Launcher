use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use sysinfo::{System, MINIMUM_CPU_UPDATE_INTERVAL};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub name: String,
    pub vram_mb: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemHardwareInfo {
    pub cpu_name: String,
    pub cpu_cores: usize,
    pub cpu_physical_cores: Option<usize>,
    pub cpu_usage_percent: f32,
    pub cpu_frequency_mhz: u64,
    pub gpus: Vec<GpuInfo>,
    pub ram_total_mb: u64,
    pub ram_used_mb: u64,
    pub ram_usage_percent: f32,
    pub uptime_seconds: u64,
    pub os_version: String,
    pub cpu_arch: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionHistoryEntry {
    pub date: String,
    #[serde(default)]
    pub duration_minutes: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_seconds: Option<u64>,
    #[serde(default)]
    pub start_time: u64,
    #[serde(default)]
    pub end_time: u64,
    #[serde(default)]
    pub version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VersionStatsEntry {
    #[serde(default)]
    pub last_played: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub play_time_minutes: u64,
    #[serde(default)]
    pub sessions: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatsFile {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub first_launch_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_played_date: Option<String>,
    #[serde(default)]
    pub total_play_time_minutes: u64,
    #[serde(default)]
    pub total_sessions: u64,
    #[serde(default)]
    pub history: Vec<SessionHistoryEntry>,
    #[serde(default)]
    pub versions: BTreeMap<String, VersionStatsEntry>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DailyPlaytimePoint {
    pub date_key: String, // YYYY-MM-DD
    pub label: String,    // DD/MM
    pub minutes: u64,
    pub sessions: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatsDashboard {
    pub first_launch_date: Option<String>,
    pub last_played_date: Option<String>,
    pub total_play_time_minutes: u64,
    pub total_sessions: u64,
    pub last_7_days_minutes: u64,
    pub last_7_days_sessions: u64,
    pub daily_7_days: Vec<DailyPlaytimePoint>,
    pub top_versions: Vec<VersionStatsEntry>,
    pub recent_sessions: Vec<SessionHistoryEntry>,
}

const MS_PER_DAY: i64 = 86_400_000;
const MAX_HISTORY_ENTRIES: usize = 500;

pub fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn stats_file_path(data_dir: &Path) -> PathBuf {
    data_dir.join("stats.json")
}

/// Howard Hinnant: convierte días desde 1970-01-01 a fecha civil (año, mes 1..12, día 1..31).
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64; // [0, 146096]
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365; // [0, 399]
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); // [0, 365]
    let mp = (5 * doy + 2) / 153; // [0, 11]
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32; // [1, 31]
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32; // [1, 12]
    let y = y + i64::from(m <= 2);
    (y, m, d)
}

/// Howard Hinnant: convierte fecha civil (año, mes 1..12, día 1..31) a días desde 1970-01-01.
fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = y - i64::from(m <= 2);
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = m as u64;
    let d = d as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe as i64 - 719_468
}

/// `tz_offset_minutes` sigue la convención de JS `Date.getTimezoneOffset()` (p. ej. UTC-5 => +300).
fn local_day_index(epoch_ms: u64, tz_offset_minutes: i32) -> i64 {
    let shifted_ms = epoch_ms as i64 - i64::from(tz_offset_minutes) * 60_000;
    shifted_ms.div_euclid(MS_PER_DAY)
}

fn format_iso_utc(epoch_ms: u64) -> String {
    let total_secs = (epoch_ms / 1000) as i64;
    let ms = epoch_ms % 1000;
    let days = total_secs.div_euclid(86_400);
    let sec_of_day = total_secs.rem_euclid(86_400);
    let hour = sec_of_day / 3600;
    let min = (sec_of_day % 3600) / 60;
    let sec = sec_of_day % 60;
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02}T{hour:02}:{min:02}:{sec:02}.{ms:03}Z")
}

fn format_dmy(epoch_ms: u64, tz_offset_minutes: i32) -> String {
    let (y, m, d) = civil_from_days(local_day_index(epoch_ms, tz_offset_minutes));
    format!("{d}/{m}/{y}")
}

fn parse_dmy_to_day_index(raw: &str) -> Option<i64> {
    let parts: Vec<&str> = raw.trim().split('/').collect();
    if parts.len() != 3 {
        return None;
    }
    let d: u32 = parts[0].parse().ok()?;
    let m: u32 = parts[1].parse().ok()?;
    let y: i64 = parts[2].parse().ok()?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) || y < 1970 {
        return None;
    }
    Some(days_from_civil(y, m, d))
}

#[cfg(windows)]
fn read_windows_gpus() -> Vec<GpuInfo> {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let Ok(class_key) = hklm.open_subkey(
        r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}",
    ) else {
        return Vec::new();
    };

    let mut gpus = Vec::new();
    for sub_name in class_key.enum_keys().filter_map(|k| k.ok()) {
        if sub_name.len() != 4 || !sub_name.chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        let Ok(adapter) = class_key.open_subkey(&sub_name) else {
            continue;
        };
        let Ok(desc) = adapter.get_value::<String, _>("DriverDesc") else {
            continue;
        };
        let trimmed = desc.trim();
        if trimmed.is_empty() {
            continue;
        }
        let vram_bytes = adapter
            .get_value::<u64, _>("HardwareInformation.qwMemorySize")
            .ok()
            .or_else(|| {
                adapter
                    .get_value::<u32, _>("HardwareInformation.MemorySize")
                    .ok()
                    .map(u64::from)
            });
        let vram_mb = vram_bytes.filter(|b| *b > 0).map(|b| b / (1024 * 1024));
        if !gpus.iter().any(|g: &GpuInfo| g.name.eq_ignore_ascii_case(trimmed)) {
            gpus.push(GpuInfo {
                name: trimmed.to_string(),
                vram_mb,
            });
        }
    }
    gpus
}

#[cfg(not(windows))]
fn read_windows_gpus() -> Vec<GpuInfo> {
    Vec::new()
}

pub fn read_total_ram_mb() -> u64 {
    let mut sys = System::new();
    sys.refresh_memory();
    sys.total_memory() / (1024 * 1024)
}

/// Calcula la RAM recomendada para Minecraft (~30% de la RAM total del sistema,
/// redondeado a múltiplos de 1024 MB, acotado entre 2 GB [2048 MB] y 12 GB [12288 MB]).
pub fn compute_recommended_ram_mb(total_ram_mb: u64) -> u32 {
    if total_ram_mb == 0 {
        return 4096;
    }
    let target = (total_ram_mb as f64) * 0.30;
    let rounded_gb = ((target / 1024.0).round() as u32).clamp(2, 12);
    rounded_gb * 1024
}

pub fn read_system_hardware() -> SystemHardwareInfo {
    let mut sys = System::new();
    sys.refresh_cpu_all();
    sys.refresh_memory();
    // Pequeña pausa requerida por sysinfo para medir uso real de CPU en vez de 0%.
    std::thread::sleep(MINIMUM_CPU_UPDATE_INTERVAL.max(Duration::from_millis(200)));
    sys.refresh_cpu_usage();
    sys.refresh_memory();

    let cpus = sys.cpus();
    let cpu_name = cpus
        .first()
        .map(|c| c.brand().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "CPU desconocida".to_string());
    let cpu_frequency_mhz = cpus.first().map(|c| c.frequency()).unwrap_or(0);
    let ram_total_mb = sys.total_memory() / (1024 * 1024);
    let ram_used_mb = sys.used_memory() / (1024 * 1024);
    let ram_usage_percent = if ram_total_mb > 0 {
        ((ram_used_mb as f32 / ram_total_mb as f32) * 100.0).clamp(0.0, 100.0)
    } else {
        0.0
    };

    SystemHardwareInfo {
        cpu_name,
        cpu_cores: cpus.len(),
        cpu_physical_cores: sys.physical_core_count(),
        cpu_usage_percent: sys.global_cpu_usage().clamp(0.0, 100.0),
        cpu_frequency_mhz,
        gpus: read_windows_gpus(),
        ram_total_mb,
        ram_used_mb,
        ram_usage_percent,
        uptime_seconds: System::uptime(),
        os_version: System::long_os_version()
            .or_else(System::os_version)
            .or_else(System::name)
            .unwrap_or_else(|| "OS desconocido".to_string()),
        cpu_arch: System::cpu_arch(),
    }
}

pub fn load_stats_file(data_dir: &Path) -> StatsFile {
    let Ok(raw) = fs::read_to_string(stats_file_path(data_dir)) else {
        return StatsFile::default();
    };
    serde_json::from_str::<StatsFile>(&raw).unwrap_or_default()
}

pub fn save_stats_file(data_dir: &Path, stats: &StatsFile) -> Result<(), String> {
    fs::create_dir_all(data_dir)
        .map_err(|e| format!("No se pudo crear directorio para stats.json: {e}"))?;
    let json = serde_json::to_string_pretty(stats)
        .map_err(|e| format!("Error serializando stats.json: {e}"))?;
    let path = stats_file_path(data_dir);
    let tmp = data_dir.join("stats.json.tmp");
    fs::write(&tmp, json).map_err(|e| format!("Error escribiendo stats.json.tmp: {e}"))?;
    if path.exists() {
        let _ = fs::remove_file(&path);
    }
    fs::rename(&tmp, &path).map_err(|e| format!("Error guardando stats.json: {e}"))
}

/// Registra una sesión cerrada en `stats.json` (llamado desde el hook de salida de `launcher.rs`).
pub fn record_game_session(
    data_dir: &Path,
    version_name: &str,
    start_ms: u64,
    end_ms: u64,
    tz_offset_minutes: i32,
) -> Result<SessionHistoryEntry, String> {
    let mut stats = load_stats_file(data_dir);
    let safe_end = end_ms.max(start_ms);
    let elapsed_ms = safe_end - start_ms;
    let duration_seconds = elapsed_ms / 1000;
    let duration_minutes = elapsed_ms / 60_000;
    let iso_end = format_iso_utc(safe_end);
    let clean_name = version_name.trim();
    let label = if clean_name.is_empty() {
        "Vanilla".to_string()
    } else {
        clean_name.to_string()
    };

    if stats.first_launch_date.is_none() {
        stats.first_launch_date = Some(format_iso_utc(start_ms));
    }
    stats.last_played_date = Some(iso_end.clone());
    stats.total_play_time_minutes = stats.total_play_time_minutes.saturating_add(duration_minutes);
    stats.total_sessions = stats.total_sessions.saturating_add(1);

    let entry = SessionHistoryEntry {
        date: format_dmy(safe_end, tz_offset_minutes),
        duration_minutes,
        duration_seconds: Some(duration_seconds),
        start_time: start_ms,
        end_time: safe_end,
        version: label.clone(),
    };
    stats.history.insert(0, entry.clone());
    if stats.history.len() > MAX_HISTORY_ENTRIES {
        stats.history.truncate(MAX_HISTORY_ENTRIES);
    }

    let ver = stats
        .versions
        .entry(label.clone())
        .or_insert_with(|| VersionStatsEntry {
            last_played: iso_end.clone(),
            name: label,
            play_time_minutes: 0,
            sessions: 0,
        });
    ver.last_played = iso_end;
    ver.play_time_minutes = ver.play_time_minutes.saturating_add(duration_minutes);
    ver.sessions = ver.sessions.saturating_add(1);

    save_stats_file(data_dir, &stats)?;
    Ok(entry)
}

pub fn compute_stats_dashboard(
    stats: &StatsFile,
    now_ms: u64,
    tz_offset_minutes: i32,
) -> StatsDashboard {
    let today_idx = local_day_index(now_ms, tz_offset_minutes);
    let start_idx = today_idx - 6;

    let mut daily_7_days: Vec<DailyPlaytimePoint> = (0..7)
        .map(|offset| {
            let idx = start_idx + offset;
            let (y, m, d) = civil_from_days(idx);
            DailyPlaytimePoint {
                date_key: format!("{y:04}-{m:02}-{d:02}"),
                label: format!("{d:02}/{m:02}"),
                minutes: 0,
                sessions: 0,
            }
        })
        .collect();

    let mut last_7_days_minutes = 0u64;
    let mut last_7_days_sessions = 0u64;

    for item in &stats.history {
        let day_idx_opt = if item.end_time > 0 {
            Some(local_day_index(item.end_time, tz_offset_minutes))
        } else {
            parse_dmy_to_day_index(&item.date)
        };
        let Some(day_idx) = day_idx_opt else {
            continue;
        };
        if day_idx >= start_idx && day_idx <= today_idx {
            let slot = (day_idx - start_idx) as usize;
            if let Some(bucket) = daily_7_days.get_mut(slot) {
                bucket.minutes = bucket.minutes.saturating_add(item.duration_minutes);
                bucket.sessions = bucket.sessions.saturating_add(1);
                last_7_days_minutes = last_7_days_minutes.saturating_add(item.duration_minutes);
                last_7_days_sessions = last_7_days_sessions.saturating_add(1);
            }
        }
    }

    let mut top_versions: Vec<VersionStatsEntry> = stats.versions.values().cloned().collect();
    top_versions.sort_by(|a, b| {
        b.play_time_minutes
            .cmp(&a.play_time_minutes)
            .then_with(|| b.sessions.cmp(&a.sessions))
            .then_with(|| a.name.cmp(&b.name))
    });
    top_versions.truncate(8);

    let recent_sessions = stats.history.iter().take(50).cloned().collect();

    StatsDashboard {
        first_launch_date: stats.first_launch_date.clone(),
        last_played_date: stats.last_played_date.clone(),
        total_play_time_minutes: stats.total_play_time_minutes,
        total_sessions: stats.total_sessions,
        last_7_days_minutes,
        last_7_days_sessions,
        daily_7_days,
        top_versions,
        recent_sessions,
    }
}

pub fn load_stats_dashboard(data_dir: &Path, tz_offset_minutes: i32) -> StatsDashboard {
    let stats = load_stats_file(data_dir);
    compute_stats_dashboard(&stats, now_epoch_ms(), tz_offset_minutes)
}

pub fn reset_stats_file(data_dir: &Path) -> Result<(), String> {
    let current = load_stats_file(data_dir);
    let clean = StatsFile {
        first_launch_date: None,
        last_played_date: None,
        total_play_time_minutes: 0,
        total_sessions: 0,
        history: Vec::new(),
        versions: BTreeMap::new(),
        extra: current.extra,
    };
    save_stats_file(data_dir, &clean)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceDiskUsage {
    pub folder_name: String,
    pub name: String,
    pub total_bytes: u64,
    pub saves_bytes: u64,
    pub mods_bytes: u64,
    pub other_bytes: u64,
}

fn dir_size_no_symlinks(dir: &Path) -> u64 {
    let mut total = 0u64;
    let Ok(rd) = fs::read_dir(dir) else {
        return 0;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        let Ok(meta) = fs::symlink_metadata(&p) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            total = total.saturating_add(dir_size_no_symlinks(&p));
        } else if meta.is_file() {
            total = total.saturating_add(meta.len());
        }
    }
    total
}

pub fn compute_instances_disk_usage(mc_dir: &Path) -> Vec<InstanceDiskUsage> {
    let instances = crate::core::scan_sandbox_instances(mc_dir);
    let mut out = Vec::new();
    for inst in instances {
        let inst_dir = mc_dir.join("instances").join(&inst.folder_name);
        let saves_bytes = dir_size_no_symlinks(&inst_dir.join("saves"));
        let mods_bytes = dir_size_no_symlinks(&inst_dir.join("mods"));
        let total_bytes = dir_size_no_symlinks(&inst_dir);
        let other_bytes = total_bytes.saturating_sub(saves_bytes.saturating_add(mods_bytes));
        out.push(InstanceDiskUsage {
            folder_name: inst.folder_name,
            name: inst.name,
            total_bytes,
            saves_bytes,
            mods_bytes,
            other_bytes,
        });
    }
    out.sort_by(|a, b| b.total_bytes.cmp(&a.total_bytes));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_tmp(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("nebula_stats_{name}_{nanos}"))
    }

    #[test]
    fn computes_7_day_aggregates_accurately() {
        // 2026-12-26T18:00:00Z
        let base_day = days_from_civil(2026, 12, 26);
        let now_ms = (base_day * MS_PER_DAY + 18 * 3_600_000) as u64;

        let stats = StatsFile {
            total_play_time_minutes: 500,
            total_sessions: 10,
            history: vec![
                // Hoy (slot 6): 2 sesiones => 45 + 15 = 60 min
                SessionHistoryEntry {
                    date: "26/12/2026".to_string(),
                    duration_minutes: 45,
                    duration_seconds: Some(2700),
                    start_time: now_ms - 3_600_000,
                    end_time: now_ms - 900_000,
                    version: "Vanilla 1.21.1".to_string(),
                },
                SessionHistoryEntry {
                    date: "26/12/2026".to_string(),
                    duration_minutes: 15,
                    duration_seconds: Some(900),
                    start_time: now_ms - 7_200_000,
                    end_time: now_ms - 6_300_000,
                    version: "Fabric 1.21.1".to_string(),
                },
                // Ayer (slot 5): 30 min
                SessionHistoryEntry {
                    date: "25/12/2026".to_string(),
                    duration_minutes: 30,
                    duration_seconds: None,
                    start_time: ((base_day - 1) * MS_PER_DAY + 10 * 3_600_000) as u64,
                    end_time: ((base_day - 1) * MS_PER_DAY + 10 * 3_600_000 + 1_800_000) as u64,
                    version: "Vanilla 1.21.1".to_string(),
                },
                // Hace 3 días (slot 3): fallback solo con campo date DD/MM/YYYY
                SessionHistoryEntry {
                    date: "23/12/2026".to_string(),
                    duration_minutes: 90,
                    duration_seconds: None,
                    start_time: 0,
                    end_time: 0,
                    version: "Fabric 1.21.1".to_string(),
                },
                // Hace 6 días (slot 0, borde inclusivo): 12 min
                SessionHistoryEntry {
                    date: "20/12/2026".to_string(),
                    duration_minutes: 12,
                    duration_seconds: None,
                    start_time: ((base_day - 6) * MS_PER_DAY + 12 * 3_600_000) as u64,
                    end_time: ((base_day - 6) * MS_PER_DAY + 12 * 3_600_000 + 720_000) as u64,
                    version: "Forge 1.21.1".to_string(),
                },
                // Hace 7 días (fuera de ventana): NO debe sumarse
                SessionHistoryEntry {
                    date: "19/12/2026".to_string(),
                    duration_minutes: 200,
                    duration_seconds: None,
                    start_time: ((base_day - 7) * MS_PER_DAY + 12 * 3_600_000) as u64,
                    end_time: ((base_day - 7) * MS_PER_DAY + 15 * 3_600_000) as u64,
                    version: "Forge 1.21.1".to_string(),
                },
            ],
            versions: BTreeMap::from([
                (
                    "Vanilla 1.21.1".to_string(),
                    VersionStatsEntry {
                        name: "Vanilla 1.21.1".to_string(),
                        play_time_minutes: 75,
                        sessions: 2,
                        last_played: "2026-12-26T17:45:00.000Z".to_string(),
                    },
                ),
                (
                    "Fabric 1.21.1".to_string(),
                    VersionStatsEntry {
                        name: "Fabric 1.21.1".to_string(),
                        play_time_minutes: 105,
                        sessions: 2,
                        last_played: "2026-12-26T16:15:00.000Z".to_string(),
                    },
                ),
            ]),
            ..Default::default()
        };

        let dash = compute_stats_dashboard(&stats, now_ms, 0);
        assert_eq!(dash.daily_7_days.len(), 7);
        assert_eq!(dash.daily_7_days[0].date_key, "2026-12-20");
        assert_eq!(dash.daily_7_days[0].minutes, 12);
        assert_eq!(dash.daily_7_days[0].sessions, 1);
        assert_eq!(dash.daily_7_days[1].minutes, 0);
        assert_eq!(dash.daily_7_days[2].minutes, 0);
        assert_eq!(dash.daily_7_days[3].date_key, "2026-12-23");
        assert_eq!(dash.daily_7_days[3].minutes, 90);
        assert_eq!(dash.daily_7_days[4].minutes, 0);
        assert_eq!(dash.daily_7_days[5].minutes, 30);
        assert_eq!(dash.daily_7_days[6].date_key, "2026-12-26");
        assert_eq!(dash.daily_7_days[6].minutes, 60);
        assert_eq!(dash.daily_7_days[6].sessions, 2);

        assert_eq!(dash.last_7_days_minutes, 192);
        assert_eq!(dash.last_7_days_sessions, 5);
        assert_eq!(dash.top_versions[0].name, "Fabric 1.21.1");
        assert_eq!(dash.top_versions[1].name, "Vanilla 1.21.1");
    }

    #[test]
    fn record_game_session_persists_and_preserves_unknown_fields() {
        let dir = unique_tmp("record");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("stats.json"),
            r#"{"totalPlayTimeMinutes":10,"totalSessions":2,"customFlag":true,"history":[],"versions":{}}"#,
        )
        .unwrap();

        let start = (days_from_civil(2026, 12, 26) * MS_PER_DAY + 1_000_000) as u64;
        let end = start + 125_000; // 2 min 5 s
        let entry = record_game_session(&dir, "Vanilla 1.21.1", start, end, 0).unwrap();
        assert_eq!(entry.duration_minutes, 2);
        assert_eq!(entry.duration_seconds, Some(125));

        let loaded = load_stats_file(&dir);
        assert_eq!(loaded.total_play_time_minutes, 12);
        assert_eq!(loaded.total_sessions, 3);
        assert_eq!(loaded.history.len(), 1);
        assert_eq!(loaded.versions["Vanilla 1.21.1"].sessions, 1);
        assert_eq!(loaded.extra.get("customFlag"), Some(&Value::Bool(true)));

        reset_stats_file(&dir).unwrap();
        let wiped = load_stats_file(&dir);
        assert_eq!(wiped.total_play_time_minutes, 0);
        assert_eq!(wiped.total_sessions, 0);
        assert!(wiped.history.is_empty());
        assert!(wiped.versions.is_empty());
        assert_eq!(wiped.extra.get("customFlag"), Some(&Value::Bool(true)));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn computes_instance_disk_usage_breakdown() {
        let mc = unique_tmp("disk");
        let a = mc.join("instances/PackA");
        fs::create_dir_all(a.join("saves/W1")).unwrap();
        fs::create_dir_all(a.join("mods")).unwrap();
        fs::write(a.join("saves/W1/r.mca"), vec![0u8; 1000]).unwrap();
        fs::write(a.join("mods/a.jar"), vec![0u8; 500]).unwrap();
        fs::write(a.join("options.txt"), vec![0u8; 200]).unwrap();
        let usage = compute_instances_disk_usage(&mc);
        assert_eq!(usage.len(), 1);
        assert_eq!(usage[0].saves_bytes, 1000);
        assert_eq!(usage[0].mods_bytes, 500);
        assert_eq!(usage[0].other_bytes, 200);
        assert_eq!(usage[0].total_bytes, 1700);
        let _ = fs::remove_dir_all(&mc);
    }

    #[test]
    fn computes_recommended_ram_within_bounds() {
        assert_eq!(compute_recommended_ram_mb(0), 4096);
        assert_eq!(compute_recommended_ram_mb(2048), 2048); // min 2 GB
        assert_eq!(compute_recommended_ram_mb(4096), 2048); // 30% = 1.2 GB -> min 2 GB
        assert_eq!(compute_recommended_ram_mb(8192), 2048); // 30% = 2.4 GB -> 2 GB
        assert_eq!(compute_recommended_ram_mb(12288), 4096); // 30% = 3.6 GB -> 4 GB
        assert_eq!(compute_recommended_ram_mb(16384), 5120); // 30% = 4.8 GB -> 5 GB
        assert_eq!(compute_recommended_ram_mb(24576), 7168); // 30% = 7.2 GB -> 7 GB
        assert_eq!(compute_recommended_ram_mb(32768), 10240); // 30% = 9.6 GB -> 10 GB
        assert_eq!(compute_recommended_ram_mb(49152), 12288); // 30% = 14.4 GB -> max 12 GB
        assert_eq!(compute_recommended_ram_mb(65536), 12288); // max 12 GB
        assert_eq!(compute_recommended_ram_mb(131072), 12288); // max 12 GB
    }

    #[test]
    #[ignore = "Prueba real en vivo de hardware con sysinfo + Registro GPU"]
    fn verify_live_system_hardware() {
        let hw = read_system_hardware();
        println!(
            "HW_LIVE cpu=\"{}\" cores={} phys={:?} usage={:.1}% freq={}MHz ram={}/{}MB ({:.1}%) uptime={}s os=\"{}\" arch={} gpus={:?}",
            hw.cpu_name,
            hw.cpu_cores,
            hw.cpu_physical_cores,
            hw.cpu_usage_percent,
            hw.cpu_frequency_mhz,
            hw.ram_used_mb,
            hw.ram_total_mb,
            hw.ram_usage_percent,
            hw.uptime_seconds,
            hw.os_version,
            hw.cpu_arch,
            hw.gpus
        );
        assert!(!hw.cpu_name.trim().is_empty() && hw.cpu_name != "CPU desconocida");
        assert!(hw.cpu_cores > 0);
        assert!(!hw.gpus.is_empty(), "No se detectó GPU real");
        assert!(hw.ram_total_mb > 0 && hw.ram_used_mb > 0);
        assert!(hw.uptime_seconds > 0);
    }
}