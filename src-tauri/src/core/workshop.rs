//! Per-instance mod inventory and changes deferred until the game exits.
use super::modpacks::InstalledModEntry;
use super::validate_instance_folder;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::Value;
use std::collections::BTreeSet;
use std::fs::{self, File};
use std::io::{Cursor, Read, Seek, Write};
use std::path::{Path, PathBuf};
use tempfile::NamedTempFile;
use zip::ZipArchive;

pub const MAX_JAR_BYTES: usize = 256 * 1024 * 1024;
const PENDING: &str = ".nebula-pending-mods.json";

pub fn validate_name(name: &str) -> Result<&str, String> {
    let stem = name.strip_suffix(".disabled").unwrap_or(name);
    if !stem.ends_with(".jar")
        || stem.len() <= 4
        || name.trim() != name
        || name.contains("..")
        || name.contains(['/', '\\', ':'])
        || name.chars().any(char::is_control)
    {
        return Err("Selecciona un archivo .jar válido.".into());
    }
    Ok(name)
}

pub fn mods_dir(root: &Path, folder: &str) -> Result<PathBuf, String> {
    let folder = validate_instance_folder(folder)?;
    let instance = root.join("instances").join(&folder);
    if folder == "." || !instance.is_dir() || instance.is_symlink() {
        return Err("La instancia ya no está disponible.".into());
    }
    let mods = instance.join("mods");
    if mods.is_symlink() || mods.join(".quarantine").is_symlink() {
        return Err("La carpeta de mods debe estar dentro de la instancia.".into());
    }
    Ok(mods)
}

pub fn ensure_free(dir: &Path, name: &str) -> Result<(), String> {
    let stem = validate_name(name)?.trim_end_matches(".disabled");
    for file in [dir.join(stem), dir.join(format!("{stem}.disabled"))] {
        if fs::symlink_metadata(file).is_ok() {
            return Err(format!(
                "Ya existe una copia de {stem}. Revisa los mods activos y desactivados."
            ));
        }
    }
    Ok(())
}

// Only read small metadata entries. A mod is never extracted or executed here.
fn read_entry<R: Read + Seek>(jar: &mut ZipArchive<R>, name: &str, max: u64) -> Option<Vec<u8>> {
    let file = jar.by_name(name).ok()?;
    if file.size() > max {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(max + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 <= max).then_some(bytes)
}

fn read_metadata<R: Read + Seek>(jar: &mut ZipArchive<R>, entry: &mut InstalledModEntry) {
    for filename in ["fabric.mod.json", "quilt.mod.json"] {
        let Some(bytes) = read_entry(jar, filename, 128 * 1024) else {
            continue;
        };
        let Ok(json) = serde_json::from_slice::<Value>(&bytes) else {
            continue;
        };
        let data = json.get("quilt_loader").unwrap_or(&json);
        let meta = data.get("metadata").unwrap_or(data);
        entry.display_name = meta["name"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() < 160)
            .map(str::to_owned);
        entry.version = data["version"]
            .as_str()
            .filter(|s| s.len() < 80)
            .map(str::to_owned);
        let icon = &meta["icon"];
        if let Some(path) = icon
            .as_str()
            .or_else(|| icon["64"].as_str())
            .or_else(|| icon["128"].as_str())
        {
            if let Some(bytes) = read_entry(jar, path, 48 * 1024) {
                if bytes.len() >= 24
                    && bytes.starts_with(b"\x89PNG\r\n\x1a\n")
                    && bytes[16..24]
                        .chunks_exact(4)
                        .all(|dim| u32::from_be_bytes(dim.try_into().unwrap()) <= 512)
                {
                    entry.icon = Some(format!("data:image/png;base64,{}", STANDARD.encode(bytes)));
                }
            }
        }
        return;
    }
}

pub fn inspect(path: &Path, pending: bool) -> Result<InstalledModEntry, String> {
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("Nombre de archivo inválido.")?;
    if path.is_symlink() || !path.is_file() {
        return Err(format!("No se encontró {name}."));
    }
    let info = fs::metadata(path).map_err(|e| e.to_string())?;
    let mut item = InstalledModEntry {
        filename: validate_name(name)?.to_owned(),
        enabled: name.ends_with(".jar"),
        pending,
        size_bytes: info.len(),
        display_name: None,
        version: None,
        icon: None,
    };
    if let Ok(file) = File::open(path) {
        if let Ok(mut jar) = ZipArchive::new(std::io::BufReader::new(file)) {
            read_metadata(&mut jar, &mut item);
        }
    }
    Ok(item)
}

pub fn import_jar(
    root: &Path,
    folder: &str,
    name: &str,
    bytes: &[u8],
) -> Result<InstalledModEntry, String> {
    let dir = mods_dir(root, folder)?;
    if !validate_name(name)?.ends_with(".jar") || bytes.len() > MAX_JAR_BYTES {
        return Err("Elige un .jar de hasta 256 MB.".into());
    }
    ensure_free(&dir, name)?;
    ensure_free(&dir.join(".quarantine"), name)?;
    let archive =
        ZipArchive::new(Cursor::new(bytes)).map_err(|_| "El archivo no es un JAR válido.")?;
    if !archive.file_names_raw().any(|s| {
        s.ends_with(b".class")
            || matches!(
                s,
                b"fabric.mod.json"
                    | b"quilt.mod.json"
                    | b"META-INF/mods.toml"
                    | b"META-INF/neoforge.mods.toml"
                    | b"mcmod.info"
            )
    }) {
        return Err("No se encontró contenido de mod en el JAR.".into());
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut temp = NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    temp.write_all(bytes).map_err(|e| e.to_string())?;
    let dest = dir.join(name);
    temp.persist_noclobber(&dest)
        .map_err(|e| e.error.to_string())?;
    inspect(&dest, false)
}

fn read_pending(dir: &Path) -> Result<BTreeSet<String>, String> {
    match fs::read(dir.join(PENDING)) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|_| "No se pudieron leer los cambios de mods pendientes.".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(BTreeSet::new()),
        Err(e) => Err(e.to_string()),
    }
}

fn write_pending(dir: &Path, pending: &BTreeSet<String>) -> Result<(), String> {
    let path = dir.join(PENDING);
    if pending.is_empty() {
        if path.exists() {
            fs::remove_file(path).map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    let mut temp = NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    serde_json::to_writer(&mut temp, pending).map_err(|e| e.to_string())?;
    temp.persist(path).map_err(|e| e.error.to_string())?;
    Ok(())
}

pub async fn inventory(
    root: &Path,
    folder: &str,
    quarantine: bool,
) -> Result<Vec<InstalledModEntry>, String> {
    let mods = mods_dir(root, folder)?;
    tokio::task::spawn_blocking(move || {
        let dir = if quarantine {
            mods.join(".quarantine")
        } else {
            mods.clone()
        };
        if !dir.exists() {
            return Ok(Vec::new());
        }
        let pending = if quarantine {
            BTreeSet::new()
        } else {
            read_pending(&mods)?
        };
        let mut result = vec![];
        for file in fs::read_dir(dir).map_err(|e| e.to_string())? {
            let file = file.map_err(|e| e.to_string())?;
            let path = file.path();
            let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if validate_name(name).is_err() || !path.is_file() || path.is_symlink() {
                continue;
            }
            let mut item = inspect(&path, pending.contains(name))?;
            if quarantine {
                item.enabled = false;
            }
            result.push(item);
        }
        result.sort_by_cached_key(|item| item.filename.to_lowercase());
        Ok(result)
    })
    .await
    .map_err(|_| "No se pudo leer la carpeta de mods.".to_string())?
}

fn rename_jar(dir: &Path, name: &str) -> Result<PathBuf, String> {
    let source = dir.join(validate_name(name)?);
    if !source.is_file() || source.is_symlink() {
        return Err(format!("No se encontró {name}."));
    }
    let target = match name.strip_suffix(".disabled") {
        Some(stem) => dir.join(stem),
        None => dir.join(format!("{name}.disabled")),
    };
    if fs::symlink_metadata(&target).is_ok() {
        return Err(format!(
            "Hay dos copias de {name}. Aparta una antes de continuar."
        ));
    }
    fs::rename(source, &target).map_err(|e| format!("No se pudo cambiar {name}. {e}"))?;
    Ok(target)
}

// Each queued name describes the exact original state. A retry never reverses an applied change.
pub fn toggle(
    root: &Path,
    folder: &str,
    name: &str,
    running: bool,
) -> Result<InstalledModEntry, String> {
    let dir = mods_dir(root, folder)?;
    let path = dir.join(validate_name(name)?);
    let mut pending = read_pending(&dir)?;
    if pending.remove(name) {
        write_pending(&dir, &pending)?;
        return inspect(&path, false);
    }
    if running {
        let item = inspect(&path, true)?;
        pending.insert(name.into());
        write_pending(&dir, &pending)?;
        return Ok(item);
    }
    inspect(&rename_jar(&dir, name)?, false)
}

pub fn apply_pending(dir: &Path) -> Result<usize, String> {
    if !dir.join(PENDING).exists() {
        return Ok(0);
    }
    if dir.is_symlink() || dir.join(PENDING).is_symlink() {
        return Err("No se pudieron verificar los mods de la instancia.".into());
    }
    let mut pending = read_pending(dir)?;
    let mut applied = 0;
    for name in pending.clone() {
        validate_name(&name)?;
        if dir.join(&name).exists() {
            if let Err(e) = rename_jar(dir, &name) {
                write_pending(dir, &pending)?;
                return Err(e);
            }
            applied += 1;
        }
        pending.remove(&name);
    }
    write_pending(dir, &pending)?;
    Ok(applied)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::zip_extract::{build_zip_bytes, ZipWriteEntry};

    fn sample() -> (tempfile::TempDir, Vec<u8>) {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir_all(root.path().join("instances/A")).unwrap();
        fs::create_dir_all(root.path().join("instances/B")).unwrap();
        let bytes = build_zip_bytes(&[ZipWriteEntry {
            path: "fabric.mod.json".into(),
            data: br#"{"name":"Example","version":"2.1.0"}"#.to_vec(),
        }])
        .unwrap();
        (root, bytes)
    }

    #[tokio::test]
    async fn queued_switch_is_persistent_reversible_and_scoped_to_one_instance() {
        let (sandbox, bytes) = sample();
        let root = sandbox.path();
        let a = mods_dir(root, "A").unwrap();
        let b = mods_dir(root, "B").unwrap();
        let installed = import_jar(root, "A", "example.jar", &bytes).unwrap();
        assert_eq!(installed.display_name.as_deref(), Some("Example"));
        assert_eq!(installed.version.as_deref(), Some("2.1.0"));
        import_jar(root, "B", "example.jar", &bytes).unwrap();
        assert!(toggle(root, "A", "example.jar", true).unwrap().pending);
        assert!(inventory(root, "A", false).await.unwrap()[0].pending);
        assert!(!inventory(root, "B", false).await.unwrap()[0].pending);
        assert!(a.join("example.jar").exists());
        assert!(!toggle(root, "A", "example.jar", true).unwrap().pending);
        assert_eq!(apply_pending(&a).unwrap(), 0);
        toggle(root, "A", "example.jar", true).unwrap();
        assert_eq!(apply_pending(&a).unwrap(), 1);
        assert_eq!(apply_pending(&a).unwrap(), 0);
        assert_eq!(fs::read(a.join("example.jar.disabled")).unwrap(), bytes);
        assert!(b.join("example.jar").exists());
        assert!(import_jar(root, "A", "example.jar", &bytes).is_err());
        toggle(root, "A", "example.jar.disabled", true).unwrap();
        assert_eq!(apply_pending(&a).unwrap(), 1);
        assert!(a.join("example.jar").exists());
    }

    #[test]
    fn local_import_rejects_invalid_content_and_existing_destinations() {
        let (root, bytes) = sample();
        let root = root.path();
        for name in [
            "../x.jar",
            "wrong.zip",
            "example.jar.disabled",
            "x.jar:abc",
            "dir\\x.jar",
        ] {
            assert!(import_jar(root, "A", name, &bytes).is_err());
        }
        assert!(import_jar(root, "A", "x.jar", b"not a jar").is_err());
        assert!(import_jar(root, ".", "x.jar", &bytes).is_err());
        assert!(import_jar(root, "missing", "x.jar", &bytes).is_err());
        import_jar(root, "A", "x.jar", &bytes).unwrap();
        assert!(import_jar(root, "A", "x.jar", &bytes).is_err());
        let dir = mods_dir(root, "A").unwrap();
        fs::write(dir.join("x.jar.disabled"), b"keep").unwrap();
        assert!(toggle(root, "A", "x.jar", false).is_err());
        toggle(root, "A", "x.jar", true).unwrap();
        assert!(apply_pending(&dir).is_err());
        assert_eq!(fs::read(dir.join("x.jar.disabled")).unwrap(), b"keep");
        assert_eq!(fs::read(dir.join("x.jar")).unwrap(), bytes);
        assert!(!toggle(root, "A", "x.jar", false).unwrap().pending);
    }
}
