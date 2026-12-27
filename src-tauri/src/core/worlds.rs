use crate::core::nbt::parse_level_dat;
use crate::core::validate_instance_folder;
use crate::core::zip_extract::{build_zip_bytes, validate_archive_entry_path, ZipWriteEntry};
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_ICON_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedWorldSummary {
    pub folder_name: String,
    pub name: String,
    pub game_type: i32,
    pub game_mode_label: String,
    pub hardcore: bool,
    pub last_played_ms: i64,
    pub version_name: String,
    pub size_bytes: u64,
    pub size_mb: f64,
    pub icon_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldArchiveResult {
    pub world_folder: String,
    pub output_path: String,
    pub archive_name: String,
    pub entries_count: usize,
    pub size_bytes: u64,
}

pub fn validate_world_folder(name: &str) -> Result<String, String> {
    if name.contains('\0')
        || name.trim().is_empty()
        || name.contains("..")
        || name.contains('/')
        || name.contains('\\')
        || name.contains(':')
        || name.trim() == "."
    {
        return Err(format!("Nombre de carpeta de mundo malicioso o inválido: '{name}'"));
    }
    Ok(name.trim().to_string())
}

fn game_mode_label(game_type: i32, hardcore: bool) -> String {
    if hardcore {
        return "Hardcore".to_string();
    }
    match game_type {
        1 => "Creativo".to_string(),
        2 => "Aventura".to_string(),
        3 => "Espectador".to_string(),
        _ => "Supervivencia".to_string(),
    }
}

fn resolve_world_dir_checked(
    mc_dir: &Path,
    instance_folder: &str,
    world_folder: &str,
) -> Result<(PathBuf, PathBuf), String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let safe_world = validate_world_folder(world_folder)?;
    let saves_dir = mc_dir.join("instances").join(&safe_inst).join("saves");
    let world_dir = saves_dir.join(&safe_world);
    if !world_dir.is_dir() {
        return Err(format!("El mundo '{safe_world}' no existe en '{safe_inst}'."));
    }
    let canon_saves = std::fs::canonicalize(&saves_dir)
        .map_err(|e| format!("No se pudo resolver carpeta saves: {e}"))?;
    let canon_world = std::fs::canonicalize(&world_dir)
        .map_err(|e| format!("No se pudo resolver carpeta del mundo: {e}"))?;
    if !canon_world.starts_with(&canon_saves) {
        return Err(format!(
            "Ruta de mundo rechazada por salir de saves/: '{world_folder}'"
        ));
    }
    Ok((canon_saves, canon_world))
}

fn folder_size_bytes_safe(canon_root: &Path, dir: &Path) -> u64 {
    let mut total = 0u64;
    let Ok(rd) = std::fs::read_dir(dir) else {
        return 0;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        let Ok(meta) = std::fs::symlink_metadata(&p) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            if let Ok(cp) = std::fs::canonicalize(&p) {
                if cp.starts_with(canon_root) {
                    total = total.saturating_add(folder_size_bytes_safe(canon_root, &cp));
                }
            }
        } else if meta.is_file() {
            total = total.saturating_add(meta.len());
        }
    }
    total
}

fn collect_world_zip_entries_safe(
    canon_world_root: &Path,
    dir: &Path,
    prefix: &str,
    out: &mut Vec<ZipWriteEntry>,
) -> Result<(), String> {
    let rd = std::fs::read_dir(dir)
        .map_err(|e| format!("Error leyendo carpeta del mundo {}: {e}", dir.display()))?;
    for entry in rd.flatten() {
        let p = entry.path();
        let meta = std::fs::symlink_metadata(&p)
            .map_err(|e| format!("Error leyendo metadatos {}: {e}", p.display()))?;
        if meta.file_type().is_symlink() {
            return Err(format!(
                "Enlace simbólico rechazado dentro del mundo por seguridad: '{}'",
                p.display()
            ));
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name == "session.lock" {
            continue;
        }
        let rel = if prefix.is_empty() {
            name
        } else {
            format!("{prefix}/{name}")
        };
        if validate_archive_entry_path(&rel)?.is_none() {
            continue;
        }
        let canon_p = std::fs::canonicalize(&p)
            .map_err(|e| format!("No se pudo verificar ruta real de {}: {e}", p.display()))?;
        if !canon_p.starts_with(canon_world_root) {
            return Err(format!(
                "Ruta fuera de la carpeta del mundo rechazada: '{rel}'"
            ));
        }
        if meta.is_dir() {
            collect_world_zip_entries_safe(canon_world_root, &canon_p, &rel, out)?;
        } else if meta.is_file() {
            let data = std::fs::read(&canon_p)
                .map_err(|e| format!("Error leyendo archivo '{rel}': {e}"))?;
            out.push(ZipWriteEntry { path: rel, data });
        }
    }
    Ok(())
}

pub async fn list_instance_worlds(
    mc_dir: &Path,
    instance_folder: &str,
) -> Result<Vec<SavedWorldSummary>, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let saves_dir = mc_dir.join("instances").join(&safe_inst).join("saves");
    if !saves_dir.is_dir() {
        return Ok(Vec::new());
    }

    tokio::task::spawn_blocking(move || -> Result<Vec<SavedWorldSummary>, String> {
        let canon_saves = std::fs::canonicalize(&saves_dir)
            .map_err(|e| format!("No se pudo leer saves/: {e}"))?;
        let rd = std::fs::read_dir(&canon_saves)
            .map_err(|e| format!("Error listando saves/: {e}"))?;
        let mut worlds = Vec::new();
        for entry in rd.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let folder_name = entry.file_name().to_string_lossy().to_string();
            if validate_world_folder(&folder_name).is_err() {
                continue;
            }
            let Ok(canon_world) = std::fs::canonicalize(&path) else {
                continue;
            };
            if !canon_world.starts_with(&canon_saves) {
                continue;
            }

            let level_dat_path = canon_world.join("level.dat");
            let parsed = std::fs::read(&level_dat_path)
                .ok()
                .and_then(|bytes| parse_level_dat(&bytes).ok());

            let dir_mtime_ms = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);

            let (name, game_type, hardcore, last_played_ms, version_name) = match parsed {
                Some(info) => (
                    info.level_name
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or_else(|| folder_name.clone()),
                    info.game_type,
                    info.hardcore,
                    info.last_played_ms.unwrap_or(dir_mtime_ms),
                    info.version_name.unwrap_or_else(|| "Desconocida".to_string()),
                ),
                None => (
                    folder_name.clone(),
                    0,
                    false,
                    dir_mtime_ms,
                    "Desconocida".to_string(),
                ),
            };

            let icon_path = canon_world.join("icon.png");
            let icon_data_url = match std::fs::metadata(&icon_path) {
                Ok(m) if m.is_file() && m.len() <= MAX_ICON_BYTES => std::fs::read(&icon_path)
                    .ok()
                    .map(|b| format!("data:image/png;base64,{}", BASE64_STD.encode(b))),
                _ => None,
            };

            let size_bytes = folder_size_bytes_safe(&canon_world, &canon_world);
            let size_mb = ((size_bytes as f64) / (1024.0 * 1024.0) * 100.0).round() / 100.0;

            worlds.push(SavedWorldSummary {
                folder_name,
                name,
                game_type,
                game_mode_label: game_mode_label(game_type, hardcore),
                hardcore,
                last_played_ms,
                version_name,
                size_bytes,
                size_mb,
                icon_data_url,
            });
        }
        worlds.sort_by(|a, b| b.last_played_ms.cmp(&a.last_played_ms));
        Ok(worlds)
    })
    .await
    .map_err(|e| format!("Error escaneando mundos: {e}"))?
}

fn sanitize_archive_stem(raw: &str) -> String {
    let s: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let t = s.trim_matches('_');
    if t.is_empty() {
        "world".to_string()
    } else {
        t.to_string()
    }
}

pub async fn backup_world_async(
    mc_dir: &Path,
    instance_folder: &str,
    world_folder: &str,
) -> Result<WorldArchiveResult, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let safe_world = validate_world_folder(world_folder)?;
    let mc_owned = mc_dir.to_path_buf();

    tokio::task::spawn_blocking(move || -> Result<WorldArchiveResult, String> {
        let (_, canon_world) = resolve_world_dir_checked(&mc_owned, &safe_inst, &safe_world)?;
        let stem = sanitize_archive_stem(&safe_world);
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let archive_name = format!("{stem}_Backup_{ts}.zip");
        let backups_dir = mc_owned
            .join(".nebula-launcher")
            .join("backups")
            .join(sanitize_archive_stem(&safe_inst));
        std::fs::create_dir_all(&backups_dir)
            .map_err(|e| format!("Error creando carpeta backups: {e}"))?;
        let out_path = backups_dir.join(&archive_name);

        let mut entries = Vec::new();
        collect_world_zip_entries_safe(&canon_world, &canon_world, &stem, &mut entries)?;
        let zip_bytes = build_zip_bytes(&entries)?;
        std::fs::write(&out_path, &zip_bytes)
            .map_err(|e| format!("Error guardando backup ZIP: {e}"))?;

        Ok(WorldArchiveResult {
            world_folder: safe_world,
            output_path: out_path.to_string_lossy().replace('\\', "/"),
            archive_name,
            entries_count: entries.len(),
            size_bytes: zip_bytes.len() as u64,
        })
    })
    .await
    .map_err(|e| format!("Error generando backup: {e}"))?
}

pub async fn backup_all_worlds_async(
    mc_dir: &Path,
    instance_folder: &str,
) -> Result<WorldArchiveResult, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let mc_owned = mc_dir.to_path_buf();

    tokio::task::spawn_blocking(move || -> Result<WorldArchiveResult, String> {
        let saves_dir = mc_owned.join("instances").join(&safe_inst).join("saves");
        if !saves_dir.is_dir() {
            return Err(format!("La instancia '{safe_inst}' no tiene carpeta saves/."));
        }
        let canon_saves = std::fs::canonicalize(&saves_dir)
            .map_err(|e| format!("No se pudo resolver carpeta saves/: {e}"))?;
        let rd = std::fs::read_dir(&canon_saves)
            .map_err(|e| format!("Error leyendo saves/: {e}"))?;

        let mut world_dirs: Vec<(String, PathBuf)> = Vec::new();
        for entry in rd.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            let meta = match std::fs::symlink_metadata(&p) {
                Ok(m) => m,
                Err(_) => continue,
            };
            if meta.file_type().is_symlink() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if validate_world_folder(&name).is_err() {
                continue;
            }
            if let Ok(canon_world) = std::fs::canonicalize(&p) {
                if canon_world.starts_with(&canon_saves) {
                    world_dirs.push((name, canon_world));
                }
            }
        }
        if world_dirs.is_empty() {
            return Err("No hay mundos para respaldar en saves/.".to_string());
        }
        world_dirs.sort_by(|a, b| a.0.cmp(&b.0));

        let mut entries = Vec::new();
        for (name, canon_world) in &world_dirs {
            let stem = sanitize_archive_stem(name);
            collect_world_zip_entries_safe(canon_world, canon_world, &stem, &mut entries)?;
        }
        let inst_stem = sanitize_archive_stem(&safe_inst);
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let archive_name = format!("{inst_stem}_AllWorlds_Backup_{ts}.zip");
        let backups_dir = mc_owned
            .join(".nebula-launcher")
            .join("backups")
            .join(&inst_stem);
        std::fs::create_dir_all(&backups_dir)
            .map_err(|e| format!("Error creando carpeta backups: {e}"))?;
        let out_path = backups_dir.join(&archive_name);
        let zip_bytes = build_zip_bytes(&entries)?;
        std::fs::write(&out_path, &zip_bytes)
            .map_err(|e| format!("Error guardando backup global ZIP: {e}"))?;

        Ok(WorldArchiveResult {
            world_folder: format!("{} mundos", world_dirs.len()),
            output_path: out_path.to_string_lossy().replace('\\', "/"),
            archive_name,
            entries_count: entries.len(),
            size_bytes: zip_bytes.len() as u64,
        })
    })
    .await
    .map_err(|e| format!("Error generando backup de todos los mundos: {e}"))?
}

pub async fn delete_world_async(
    mc_dir: &Path,
    instance_folder: &str,
    world_folder: &str,
) -> Result<(), String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let safe_world = validate_world_folder(world_folder)?;
    let mc_owned = mc_dir.to_path_buf();

    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let saves_dir = mc_owned.join("instances").join(&safe_inst).join("saves");
        let world_path = saves_dir.join(&safe_world);
        let meta = std::fs::symlink_metadata(&world_path)
            .map_err(|_| format!("El mundo '{safe_world}' no existe en '{safe_inst}'."))?;
        if meta.file_type().is_symlink() || !meta.is_dir() {
            return Err(format!(
                "Ruta de mundo inválida o enlace simbólico rechazado: '{safe_world}'."
            ));
        }
        let (_, canon_world) = resolve_world_dir_checked(&mc_owned, &safe_inst, &safe_world)?;
        std::fs::remove_dir_all(&canon_world)
            .map_err(|e| format!("Error eliminando mundo '{safe_world}': {e}"))
    })
    .await
    .map_err(|e| format!("Error eliminando mundo: {e}"))?
}

pub async fn export_world_async(
    mc_dir: &Path,
    instance_folder: &str,
    world_folder: &str,
    dest_path: Option<&str>,
) -> Result<WorldArchiveResult, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let safe_world = validate_world_folder(world_folder)?;
    let dest_override = dest_path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Some(ref d) = dest_override {
        if d.contains('\0') || d.contains("..") {
            return Err(format!("Ruta de exportación rechazada por seguridad: '{d}'"));
        }
        if !d.to_lowercase().ends_with(".zip") {
            return Err("La ruta de exportación debe terminar en .zip".to_string());
        }
    }
    let mc_owned = mc_dir.to_path_buf();

    tokio::task::spawn_blocking(move || -> Result<WorldArchiveResult, String> {
        let (_, canon_world) = resolve_world_dir_checked(&mc_owned, &safe_inst, &safe_world)?;
        let stem = sanitize_archive_stem(&safe_world);
        let out_path = match dest_override {
            Some(p) => PathBuf::from(p),
            None => {
                let exports_dir = mc_owned.join(".nebula-launcher").join("exports");
                std::fs::create_dir_all(&exports_dir)
                    .map_err(|e| format!("Error creando carpeta exports: {e}"))?;
                exports_dir.join(format!("{stem}_Export.zip"))
            }
        };
        if let Some(parent) = out_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Error creando directorio destino: {e}"))?;
        }
        let archive_name = out_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("world_export.zip")
            .to_string();

        let mut entries = Vec::new();
        collect_world_zip_entries_safe(&canon_world, &canon_world, &stem, &mut entries)?;
        let zip_bytes = build_zip_bytes(&entries)?;
        std::fs::write(&out_path, &zip_bytes)
            .map_err(|e| format!("Error escribiendo exportación ZIP: {e}"))?;

        Ok(WorldArchiveResult {
            world_folder: safe_world,
            output_path: out_path.to_string_lossy().replace('\\', "/"),
            archive_name,
            entries_count: entries.len(),
            size_bytes: zip_bytes.len() as u64,
        })
    })
    .await
    .map_err(|e| format!("Error exportando mundo: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::zip_extract::read_zip_entries_bytes;

    fn tmp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("nebula_worlds_{tag}_{nanos}"))
    }

    #[test]
    fn rejects_malicious_world_and_export_paths() {
        for bad in ["../other", "a/b", "a\\b", "C:\\evil", "bad\0name", ""] {
            assert!(validate_world_folder(bad).is_err(), "debía rechazar {bad:?}");
        }
        let sandbox = tmp_dir("mal");
        let rt = tokio::runtime::Runtime::new().unwrap();
        assert!(rt
            .block_on(backup_world_async(&sandbox, "Pack", "../outside"))
            .is_err());
        assert!(rt
            .block_on(export_world_async(
                &sandbox,
                "Pack",
                "World1",
                Some("C:\\temp\\..\\evil.zip")
            ))
            .is_err());
        let _ = std::fs::remove_dir_all(&sandbox);
    }

    #[test]
    fn lists_world_nbt_and_creates_extractable_backup_zip() {
        let sandbox = tmp_dir("ok");
        let world_dir = sandbox.join("instances/Pack/saves/MyWorld");
        std::fs::create_dir_all(world_dir.join("region")).unwrap();
        let gz = crate::core::nbt::tests::build_sample_level_dat_gzip(
            "Galaxia Test",
            0,
            false,
            1_735_111_222_333,
            "1.21.1",
        );
        std::fs::write(world_dir.join("level.dat"), &gz).unwrap();
        std::fs::write(world_dir.join("icon.png"), b"\x89PNG\r\n\x1a\n").unwrap();
        std::fs::write(world_dir.join("region/r.0.0.mca"), b"chunk-data-payload").unwrap();
        std::fs::write(world_dir.join("session.lock"), b"lock").unwrap();

        let rt = tokio::runtime::Runtime::new().unwrap();
        let worlds = rt.block_on(list_instance_worlds(&sandbox, "Pack")).unwrap();
        assert_eq!(worlds.len(), 1);
        assert_eq!(worlds[0].name, "Galaxia Test");
        assert_eq!(worlds[0].game_mode_label, "Supervivencia");
        assert_eq!(worlds[0].version_name, "1.21.1");
        assert!(worlds[0].icon_data_url.as_deref().unwrap().starts_with("data:image/png;base64,"));
        assert!(worlds[0].size_bytes > 0);

        let backup = rt
            .block_on(backup_world_async(&sandbox, "Pack", "MyWorld"))
            .unwrap();
        let raw_zip = std::fs::read(&backup.output_path).unwrap();
        let entries = read_zip_entries_bytes(&raw_zip).unwrap();
        assert!(entries.iter().any(|e| e.path == "MyWorld/level.dat"));
        let region = entries
            .iter()
            .find(|e| e.path == "MyWorld/region/r.0.0.mca")
            .unwrap();
        assert_eq!(region.data, b"chunk-data-payload");
        assert!(!entries.iter().any(|e| e.path.ends_with("session.lock")));

        let exported = rt
            .block_on(export_world_async(&sandbox, "Pack", "MyWorld", None))
            .unwrap();
        assert!(Path::new(&exported.output_path).is_file());

        // Segundo mundo + backup global + borrado seguro
        let w2 = sandbox.join("instances/Pack/saves/SecondWorld");
        std::fs::create_dir_all(&w2).unwrap();
        let gz2 = crate::core::nbt::tests::build_sample_level_dat_gzip(
            "Segundo",
            1,
            false,
            1_735_222_333_444,
            "1.21.1",
        );
        std::fs::write(w2.join("level.dat"), &gz2).unwrap();
        std::fs::write(w2.join("session.lock"), b"lock").unwrap();

        let all_bk = rt.block_on(backup_all_worlds_async(&sandbox, "Pack")).unwrap();
        let all_entries = read_zip_entries_bytes(&std::fs::read(&all_bk.output_path).unwrap()).unwrap();
        assert!(all_entries.iter().any(|e| e.path == "MyWorld/level.dat"));
        assert!(all_entries.iter().any(|e| e.path == "SecondWorld/level.dat"));
        assert!(!all_entries.iter().any(|e| e.path.ends_with("session.lock")));

        assert!(rt.block_on(delete_world_async(&sandbox, "Pack", "../other")).is_err());
        rt.block_on(delete_world_async(&sandbox, "Pack", "SecondWorld")).unwrap();
        assert!(!w2.exists());

        let _ = std::fs::remove_dir_all(&sandbox);
    }

    #[test]
    #[ignore = "Prueba manual sobre mundo real en Nebula-Minecraft-Sandbox"]
    fn verify_real_sandbox_new_world() {
        let sandbox = crate::core::resolve_sandbox_mc_dir();
        let rt = tokio::runtime::Runtime::new().unwrap();
        let worlds = rt
            .block_on(list_instance_worlds(&sandbox, "Vanilla 1.21.1"))
            .expect("error listando mundos reales del sandbox");
        assert!(!worlds.is_empty(), "no se encontraron mundos en Vanilla 1.21.1/saves");
        let w = &worlds[0];
        println!(
            "REAL_WORLD name={:?} folder={:?} game_type={} mode={:?} hardcore={} last_played_ms={} version={:?} size_bytes={} size_mb={} has_icon={}",
            w.name,
            w.folder_name,
            w.game_type,
            w.game_mode_label,
            w.hardcore,
            w.last_played_ms,
            w.version_name,
            w.size_bytes,
            w.size_mb,
            w.icon_data_url.is_some()
        );
        assert_eq!(w.folder_name, "New World");
        assert_eq!(w.name, "New World");
        assert_eq!(w.version_name, "1.21.1");
        assert!(w.last_played_ms > 1_700_000_000_000);
        assert!(w.size_bytes > 1_000_000);
        assert!(w.icon_data_url.as_deref().unwrap_or("").starts_with("data:image/png;base64,"));

        let backup = rt
            .block_on(backup_world_async(&sandbox, "Vanilla 1.21.1", "New World"))
            .expect("error creando backup real");
        println!(
            "REAL_BACKUP path={} entries={} zip_bytes={}",
            backup.output_path, backup.entries_count, backup.size_bytes
        );
        let raw_zip = std::fs::read(&backup.output_path).unwrap();
        let entries = read_zip_entries_bytes(&raw_zip).unwrap();
        assert!(entries.iter().any(|e| e.path == "New_World/level.dat"));
        assert!(!entries.iter().any(|e| e.path.ends_with("session.lock")));
    }
}
