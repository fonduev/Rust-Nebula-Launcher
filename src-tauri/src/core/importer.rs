//! Importador seguro en modo solo copia desde otros launchers locales.
//! Nunca mueve, modifica ni borra archivos de la carpeta de origen.

use crate::core::validate_instance_folder;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};

const MAX_COPY_DEPTH: usize = 16;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedExternalInstance {
    pub id: String,
    pub source: String, // "minecraft" | "modrinth" | "prism" | "multimc" | "curseforge"
    pub source_label: String,
    pub name: String,
    pub path: String,
    pub mc_version: Option<String>,
    pub has_worlds: bool,
    pub has_mods: bool,
    pub has_resourcepacks: bool,
    pub has_shaders: bool,
    pub has_options: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSelection {
    pub worlds: bool,
    pub mods: bool,
    pub resourcepacks: bool,
    pub shaders: bool,
    pub options: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportInstanceResult {
    pub instance_folder: String,
    pub instance_name: String,
    pub worlds_copied: usize,
    pub mods_copied: usize,
    pub resourcepacks_copied: usize,
    pub shaders_copied: usize,
    pub options_copied: bool,
    pub skipped_existing: usize,
    pub warnings: Vec<String>,
}

fn dir_has_entries(path: &Path) -> bool {
    fs::read_dir(path)
        .ok()
        .and_then(|mut rd| rd.next())
        .is_some()
}

fn inspect_game_dir(
    source: &str,
    source_label: &str,
    name: &str,
    dir: &Path,
    mc_version: Option<String>,
) -> Option<DetectedExternalInstance> {
    if !dir.is_dir() {
        return None;
    }
    let path_str = dir.to_string_lossy().to_string();
    let id = format!("{source}:{name}:{}", path_str.len());
    Some(DetectedExternalInstance {
        id,
        source: source.to_string(),
        source_label: source_label.to_string(),
        name: name.to_string(),
        path: path_str,
        mc_version,
        has_worlds: dir_has_entries(&dir.join("saves")),
        has_mods: dir_has_entries(&dir.join("mods")),
        has_resourcepacks: dir_has_entries(&dir.join("resourcepacks")),
        has_shaders: dir_has_entries(&dir.join("shaderpacks")),
        has_options: dir.join("options.txt").is_file(),
    })
}

fn read_prism_mc_version(instance_root: &Path) -> Option<String> {
    let raw = fs::read_to_string(instance_root.join("mmc-pack.json")).ok()?;
    let json: serde_json::Value = serde_json::from_str(&raw).ok()?;
    json.get("components")?.as_array()?.iter().find_map(|c| {
        if c.get("uid")?.as_str()? == "net.minecraft" {
            c.get("version")?.as_str().map(str::to_string)
        } else {
            None
        }
    })
}

fn read_cf_mc_version(instance_root: &Path) -> Option<String> {
    let raw = fs::read_to_string(instance_root.join("minecraftinstance.json")).ok()?;
    let json: serde_json::Value = serde_json::from_str(&raw).ok()?;
    json.get("baseModLoader")
        .and_then(|b| b.get("minecraftVersion"))
        .or_else(|| json.get("gameVersion"))
        .and_then(|v| v.as_str())
        .map(str::to_string)
}

pub fn detect_external_instances() -> Vec<DetectedExternalInstance> {
    let mut found = Vec::new();
    let mut candidates: Vec<(String, String, PathBuf)> = Vec::new();

    #[cfg(windows)]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let ad = PathBuf::from(&appdata);
            candidates.push(("minecraft".into(), "Minecraft Launcher".into(), ad.join(".minecraft")));
            candidates.push(("modrinth".into(), "Modrinth App".into(), ad.join("ModrinthApp").join("profiles")));
            candidates.push(("prism".into(), "Prism Launcher".into(), ad.join("PrismLauncher").join("instances")));
            candidates.push(("multimc".into(), "MultiMC".into(), ad.join("MultiMC").join("instances")));
        }
        if let Ok(profile) = std::env::var("USERPROFILE") {
            let up = PathBuf::from(&profile);
            candidates.push((
                "curseforge".into(),
                "CurseForge".into(),
                up.join("curseforge").join("minecraft").join("Instances"),
            ));
            candidates.push((
                "curseforge".into(),
                "CurseForge".into(),
                up.join("Documents").join("curseforge").join("minecraft").join("Instances"),
            ));
        }
    }

    #[cfg(not(windows))]
    {
        if let Ok(home) = std::env::var("HOME") {
            let h = PathBuf::from(&home);
            candidates.push(("minecraft".into(), "Minecraft Launcher".into(), h.join(".minecraft")));
            candidates.push((
                "modrinth".into(),
                "Modrinth App".into(),
                h.join(".local/share/ModrinthApp/profiles"),
            ));
            candidates.push((
                "prism".into(),
                "Prism Launcher".into(),
                h.join(".local/share/PrismLauncher/instances"),
            ));
            candidates.push((
                "prism".into(),
                "Prism Launcher".into(),
                h.join(".var/app/org.prismlauncher.PrismLauncher/data/PrismLauncher/instances"),
            ));
            candidates.push(("multimc".into(), "MultiMC".into(), h.join(".local/share/multimc/instances")));
            candidates.push((
                "curseforge".into(),
                "CurseForge".into(),
                h.join("Documents/curseforge/minecraft/Instances"),
            ));
        }
    }

    for (source, label, root) in candidates {
        if !root.is_dir() {
            continue;
        }
        if source == "minecraft" {
            if let Some(item) = inspect_game_dir(&source, &label, "Minecraft oficial (.minecraft)", &root, None) {
                found.push(item);
            }
            continue;
        }
        let Ok(rd) = fs::read_dir(&root) else {
            continue;
        };
        for entry in rd.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || name == "_LAUNCHER_TEMP" {
                continue;
            }
            let (game_dir, mc_ver) = if source == "prism" || source == "multimc" {
                let g = if p.join(".minecraft").is_dir() {
                    p.join(".minecraft")
                } else {
                    p.join("minecraft")
                };
                (g, read_prism_mc_version(&p))
            } else if source == "curseforge" {
                (p.clone(), read_cf_mc_version(&p))
            } else {
                (p.clone(), None)
            };
            if let Some(item) = inspect_game_dir(&source, &label, &name, &game_dir, mc_ver) {
                found.push(item);
            }
        }
    }

    found
}

fn validate_safe_entry_name(name: &str) -> Result<(), String> {
    if name.trim().is_empty()
        || name == "."
        || name == ".."
        || name.contains("..")
        || name.contains(['/', '\\', ':', '\0'])
    {
        return Err(format!("Nombre inseguro rechazado: '{name}'"));
    }
    Ok(())
}

fn validate_source_dir(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Selecciona una carpeta de origen.".to_string());
    }
    let p = Path::new(trimmed);
    for comp in p.components() {
        if matches!(comp, Component::ParentDir) {
            return Err("La ruta de origen no puede contener '..'.".to_string());
        }
    }
    if !p.is_dir() {
        return Err("La carpeta de origen no existe.".to_string());
    }
    fs::canonicalize(p).map_err(|e| format!("No se pudo acceder a la carpeta de origen: {e}"))
}

fn copy_dir_recursive_safe(
    src_root: &Path,
    src_dir: &Path,
    dst_dir: &Path,
    depth: usize,
    overwrite: bool,
    skipped: &mut usize,
) -> Result<usize, String> {
    if depth > MAX_COPY_DEPTH {
        return Err("Demasiados subdirectorios anidados en la carpeta de origen.".to_string());
    }
    let meta = fs::symlink_metadata(src_dir).map_err(|e| e.to_string())?;
    if meta.file_type().is_symlink() {
        return Ok(0); // nunca seguir symlinks fuera del origen
    }
    fs::create_dir_all(dst_dir).map_err(|e| format!("Error creando destino: {e}"))?;
    let mut copied = 0usize;
    let rd = fs::read_dir(src_dir).map_err(|e| format!("Error leyendo origen: {e}"))?;
    for entry in rd.flatten() {
        let fname = entry.file_name().to_string_lossy().to_string();
        validate_safe_entry_name(&fname)?;
        let sp = entry.path();
        let fmeta = match fs::symlink_metadata(&sp) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if fmeta.file_type().is_symlink() {
            continue;
        }
        let canon_sp = match fs::canonicalize(&sp) {
            Ok(c) => c,
            Err(_) => continue,
        };
        if !canon_sp.starts_with(src_root) {
            return Err("Se detectó un archivo fuera de la carpeta de origen.".to_string());
        }
        let dp = dst_dir.join(&fname);
        if fmeta.is_dir() {
            copied += copy_dir_recursive_safe(src_root, &canon_sp, &dp, depth + 1, overwrite, skipped)?;
        } else if fmeta.is_file() {
            if dp.exists() && !overwrite {
                *skipped += 1;
                continue;
            }
            fs::copy(&canon_sp, &dp).map_err(|e| format!("Error copiando '{fname}': {e}"))?;
            copied += 1;
        }
    }
    Ok(copied)
}

fn copy_top_items(
    src_root: &Path,
    subdir: &str,
    dst_root: &Path,
    is_worlds: bool,
    overwrite: bool,
    skipped: &mut usize,
) -> Result<usize, String> {
    let src_sub = src_root.join(subdir);
    if !src_sub.is_dir() {
        return Ok(0);
    }
    let meta = fs::symlink_metadata(&src_sub).map_err(|e| e.to_string())?;
    if meta.file_type().is_symlink() {
        return Ok(0);
    }
    let dst_sub = dst_root.join(subdir);
    fs::create_dir_all(&dst_sub).map_err(|e| format!("Error creando '{subdir}': {e}"))?;
    let mut count = 0usize;
    for entry in fs::read_dir(&src_sub).map_err(|e| e.to_string())?.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if validate_safe_entry_name(&name).is_err() {
            continue;
        }
        let sp = entry.path();
        let fmeta = match fs::symlink_metadata(&sp) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if fmeta.file_type().is_symlink() {
            continue;
        }
        let dp = dst_sub.join(&name);
        if is_worlds {
            if !fmeta.is_dir() {
                continue;
            }
            if dp.exists() && !overwrite {
                *skipped += 1;
                continue;
            }
            let _ = copy_dir_recursive_safe(src_root, &sp, &dp, 1, overwrite, skipped)?;
            count += 1;
        } else if fmeta.is_file() {
            if dp.exists() && !overwrite {
                *skipped += 1;
                continue;
            }
            fs::copy(&sp, &dp).map_err(|e| format!("Error copiando '{name}': {e}"))?;
            count += 1;
        } else if fmeta.is_dir() && subdir != "mods" {
            if dp.exists() && !overwrite {
                *skipped += 1;
                continue;
            }
            let _ = copy_dir_recursive_safe(src_root, &sp, &dp, 1, overwrite, skipped)?;
            count += 1;
        }
    }
    Ok(count)
}

pub fn sanitize_import_folder_name(raw: &str) -> Result<String, String> {
    let raw_trimmed = raw.trim();
    if raw_trimmed.is_empty()
        || raw_trimmed == "."
        || raw_trimmed == ".."
        || raw_trimmed.contains("..")
        || raw_trimmed.contains(['/', '\\', ':', '\0'])
    {
        return Err("Nombre de instancia inválido o inseguro.".to_string());
    }
    let cleaned: String = raw_trimmed
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.') {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').trim().to_string();
    if trimmed.is_empty() {
        return Err("Escribe un nombre válido para la instancia importada.".to_string());
    }
    validate_instance_folder(&trimmed)
}

pub fn import_external_instance(
    mc_dir: &Path,
    source_path: &str,
    target_name: &str,
    mc_version: &str,
    loader: &str,
    loader_version: &str,
    selection: &ImportSelection,
    overwrite_existing: bool,
) -> Result<ImportInstanceResult, String> {
    let src_root = validate_source_dir(source_path)?;
    let safe_name = sanitize_import_folder_name(target_name)?;
    let instances_dir = mc_dir.join("instances");
    fs::create_dir_all(&instances_dir).map_err(|e| e.to_string())?;
    let dst_root = instances_dir.join(&safe_name);
    fs::create_dir_all(&dst_root).map_err(|e| e.to_string())?;
    let canon_dst = fs::canonicalize(&dst_root).map_err(|e| e.to_string())?;
    if canon_dst == src_root || canon_dst.starts_with(&src_root) || src_root.starts_with(&canon_dst) {
        return Err("La carpeta de origen y la instancia destino no pueden solaparse.".to_string());
    }

    let mut skipped_existing = 0usize;
    let mut warnings = Vec::new();
    let worlds_copied = if selection.worlds {
        copy_top_items(&src_root, "saves", &canon_dst, true, overwrite_existing, &mut skipped_existing)?
    } else {
        0
    };
    let mods_copied = if selection.mods {
        copy_top_items(&src_root, "mods", &canon_dst, false, overwrite_existing, &mut skipped_existing)?
    } else {
        0
    };
    let resourcepacks_copied = if selection.resourcepacks {
        copy_top_items(&src_root, "resourcepacks", &canon_dst, false, overwrite_existing, &mut skipped_existing)?
    } else {
        0
    };
    let shaders_copied = if selection.shaders {
        copy_top_items(&src_root, "shaderpacks", &canon_dst, false, overwrite_existing, &mut skipped_existing)?
    } else {
        0
    };
    let mut options_copied = false;
    if selection.options {
        let src_opt = src_root.join("options.txt");
        if src_opt.is_file() && !fs::symlink_metadata(&src_opt).map(|m| m.file_type().is_symlink()).unwrap_or(true) {
            let dst_opt = canon_dst.join("options.txt");
            if dst_opt.exists() && !overwrite_existing {
                skipped_existing += 1;
            } else {
                fs::copy(&src_opt, &dst_opt).map_err(|e| format!("Error copiando options.txt: {e}"))?;
                options_copied = true;
            }
        }
    }

    let meta_path = canon_dst.join("instance.json");
    if !meta_path.exists() {
        let clean_mc = if mc_version.trim().is_empty() {
            "1.21.1"
        } else {
            mc_version.trim()
        };
        let clean_loader = match loader.trim().to_lowercase().as_str() {
            "fabric" | "forge" | "neoforge" | "quilt" => loader.trim().to_lowercase(),
            _ => "vanilla".to_string(),
        };
        let meta = serde_json::json!({
            "name": safe_name,
            "folderName": safe_name,
            "mcVersion": clean_mc,
            "loader": clean_loader,
            "loaderVersion": loader_version.trim(),
            "source": "imported",
            "totalPlaytimeMinutes": 0
        });
        fs::write(&meta_path, serde_json::to_string_pretty(&meta).unwrap_or_default())
            .map_err(|e| format!("Error creando instance.json: {e}"))?;
    }

    if skipped_existing > 0 {
        warnings.push(format!(
            "Se omitieron {skipped_existing} elementos que ya existían en la instancia destino."
        ));
    }

    Ok(ImportInstanceResult {
        instance_folder: safe_name.clone(),
        instance_name: safe_name,
        worlds_copied,
        mods_copied,
        resourcepacks_copied,
        shaders_copied,
        options_copied,
        skipped_existing,
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn importer_copies_selected_only_and_never_modifies_source() {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("external_mc");
        let sandbox = tmp.path().join("sandbox");
        fs::create_dir_all(src.join("saves/MyWorld")).unwrap();
        fs::write(src.join("saves/MyWorld/level.dat"), b"worlddata").unwrap();
        fs::create_dir_all(src.join("mods")).unwrap();
        fs::write(src.join("mods/sodium.jar"), b"modjar").unwrap();
        fs::create_dir_all(src.join("resourcepacks")).unwrap();
        fs::write(src.join("resourcepacks/pack.zip"), b"rp").unwrap();
        fs::write(src.join("options.txt"), b"fov:1.0").unwrap();

        let sel = ImportSelection {
            worlds: true,
            mods: true,
            resourcepacks: false,
            shaders: false,
            options: true,
        };
        let res = import_external_instance(
            &sandbox,
            src.to_str().unwrap(),
            "ImportTest",
            "1.21.4",
            "fabric",
            "",
            &sel,
            false,
        )
        .unwrap();

        assert_eq!(res.worlds_copied, 1);
        assert_eq!(res.mods_copied, 1);
        assert_eq!(res.resourcepacks_copied, 0);
        assert!(res.options_copied);
        assert_eq!(res.skipped_existing, 0);
        // Origen intacto
        assert_eq!(fs::read(src.join("saves/MyWorld/level.dat")).unwrap(), b"worlddata");
        assert_eq!(fs::read(src.join("mods/sodium.jar")).unwrap(), b"modjar");
        // Destino sin resourcepacks no seleccionados
        assert!(!sandbox.join("instances/ImportTest/resourcepacks").exists());
        assert!(sandbox.join("instances/ImportTest/saves/MyWorld/level.dat").exists());

        // Reimportar sin overwrite no pisa el mundo existente
        fs::write(src.join("saves/MyWorld/level.dat"), b"new_data").unwrap();
        let res2 = import_external_instance(
            &sandbox,
            src.to_str().unwrap(),
            "ImportTest",
            "1.21.4",
            "fabric",
            "",
            &sel,
            false,
        )
        .unwrap();
        assert_eq!(res2.skipped_existing, 3);
        assert_eq!(
            fs::read(sandbox.join("instances/ImportTest/saves/MyWorld/level.dat")).unwrap(),
            b"worlddata"
        );
    }

    #[test]
    fn importer_rejects_traversal_and_overlap() {
        let tmp = tempfile::tempdir().unwrap();
        let sandbox = tmp.path().join("sandbox");
        let sel = ImportSelection {
            worlds: true,
            mods: false,
            resourcepacks: false,
            shaders: false,
            options: false,
        };
        assert!(validate_source_dir("../escape").is_err());
        assert!(validate_safe_entry_name("..").is_err());
        assert!(validate_safe_entry_name("a/b").is_err());
        let src = tmp.path().join("src");
        fs::create_dir_all(&src).unwrap();
        assert!(import_external_instance(
            &sandbox,
            src.to_str().unwrap(),
            "../evil",
            "1.21.4",
            "vanilla",
            "",
            &sel,
            false
        )
        .is_err());
        let nested = sandbox.join("instances/Self");
        fs::create_dir_all(&nested).unwrap();
        assert!(import_external_instance(
            &sandbox,
            nested.to_str().unwrap(),
            "Self",
            "1.21.4",
            "vanilla",
            "",
            &sel,
            false
        )
        .is_err());
    }
}
