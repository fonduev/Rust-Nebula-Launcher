use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

pub const PROTECTED_FOLDER_NAMES: &[&str] = &[
    "saves",
    "mods",
    "config",
    "defaultconfigs",
    "resourcepacks",
    "shaderpacks",
    "screenshots",
    "world",
    "worlds",
    "vault",
    "sessions",
    "options.txt",
    "accounts.json",
];

const TEMP_EXTENSIONS: &[&str] = &["tmp", "temp", "part"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CleanerEntry {
    pub rel_path: String,
    pub scope: String,    // nombre de instancia o ".nebula-launcher"
    pub category: String, // "cache" | "temp"
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CleanerGroupSummary {
    pub scope: String,
    pub file_count: usize,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanerPreview {
    pub items: Vec<CleanerEntry>,
    pub by_scope: Vec<CleanerGroupSummary>,
    pub total_files: usize,
    pub total_bytes: u64,
    pub protected_folders: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CleanerRejected {
    pub rel_path: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanerResult {
    pub deleted_files: usize,
    pub freed_bytes: u64,
    pub rejected_paths: Vec<CleanerRejected>,
    pub errors: Vec<String>,
}

fn is_protected_component(name: &str) -> bool {
    let low = name.trim().to_ascii_lowercase();
    PROTECTED_FOLDER_NAMES.iter().any(|p| *p == low)
}

fn is_cache_dir_name(name: &str) -> bool {
    let low = name.trim().to_ascii_lowercase();
    low == "cache" || low == ".cache"
}

fn has_temp_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| {
            let low = ext.to_ascii_lowercase();
            TEMP_EXTENSIONS.iter().any(|t| *t == low)
        })
        .unwrap_or(false)
}

fn to_rel_slash(base: &Path, full: &Path) -> Option<String> {
    let rel = full.strip_prefix(base).ok()?;
    Some(rel.to_string_lossy().replace('\\', "/"))
}

fn walk_collect_files(
    mc_dir: &Path,
    dir: &Path,
    scope: &str,
    category: &str,
    out: &mut Vec<CleanerEntry>,
) {
    let Ok(meta) = fs::symlink_metadata(dir) else {
        return;
    };
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.filter_map(|e| e.ok()) {
        let path = entry.path();
        let Ok(e_meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if e_meta.file_type().is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if e_meta.is_dir() {
            if is_protected_component(&name) {
                continue;
            }
            walk_collect_files(mc_dir, &path, scope, category, out);
        } else if e_meta.is_file() {
            if let Some(rel_path) = to_rel_slash(mc_dir, &path) {
                out.push(CleanerEntry {
                    rel_path,
                    scope: scope.to_string(),
                    category: category.to_string(),
                    size_bytes: e_meta.len(),
                });
            }
        }
    }
}

/// Valida estrictamente que una ruta relativa pertenezca al sandbox y NO toque `saves/`, `mods/`, `config/`, etc.
pub fn validate_cleanup_rel_path(mc_dir: &Path, rel_path: &str) -> Result<PathBuf, String> {
    let trimmed = rel_path.trim();
    if trimmed.is_empty()
        || trimmed.contains('\0')
        || trimmed.starts_with('/')
        || trimmed.starts_with('\\')
        || trimmed.contains(':')
    {
        return Err("Ruta fuera del sandbox o absoluta rechazada.".to_string());
    }

    let normalized = trimmed.replace('\\', "/");
    let mut parts: Vec<&str> = Vec::new();
    for seg in normalized.split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            return Err("Ruta traversal ('..') rechazada.".to_string());
        }
        if is_protected_component(seg) {
            return Err(format!("Carpeta protegida '{seg}/' nunca puede limpiarse."));
        }
        parts.push(seg);
    }

    if parts.len() < 3 {
        return Err("La ruta no corresponde a cache/ ni a un archivo temporal válido.".to_string());
    }

    let allowed_scope = if parts[0].eq_ignore_ascii_case("instances") {
        // instances/<inst>/cache/... | instances/<inst>/.cache/... | instances/<inst>/<archivo.tmp> | instances/<inst>/logs/<archivo.tmp>
        let in_cache = is_cache_dir_name(parts[2]);
        let is_inst_temp = parts.len() == 3 && has_temp_extension(Path::new(parts[2]));
        let is_log_temp = parts.len() == 4
            && parts[2].eq_ignore_ascii_case("logs")
            && has_temp_extension(Path::new(parts[3]));
        in_cache || is_inst_temp || is_log_temp
    } else {
        parts[0].eq_ignore_ascii_case(".nebula-launcher")
            && parts[1].eq_ignore_ascii_case("temp")
    };

    if !allowed_scope {
        return Err("Solo se permite limpiar cache/, .cache/ y temporales (.tmp/.temp/.part).".to_string());
    }

    let mut candidate = mc_dir.to_path_buf();
    for seg in &parts {
        if matches!(Path::new(seg).components().next(), Some(Component::ParentDir | Component::RootDir | Component::Prefix(_))) {
            return Err("Componente de ruta inseguro.".to_string());
        }
        candidate.push(seg);
    }

    let sym_meta = fs::symlink_metadata(&candidate)
        .map_err(|_| "El archivo ya no existe.".to_string())?;
    if sym_meta.file_type().is_symlink() || !sym_meta.is_file() {
        return Err("No se permiten enlaces simbólicos ni directorios directos.".to_string());
    }

    let canon_base = fs::canonicalize(mc_dir)
        .map_err(|e| format!("No se pudo canonicalizar el sandbox: {e}"))?;
    let canon_target = fs::canonicalize(&candidate)
        .map_err(|e| format!("No se pudo canonicalizar destino: {e}"))?;
    if !canon_target.starts_with(&canon_base) {
        return Err("La ruta canonicalizada sale del sandbox.".to_string());
    }

    Ok(canon_target)
}

pub fn preview_sandbox_cleanup(mc_dir: &Path) -> CleanerPreview {
    let mut items = Vec::new();

    let instances_dir = mc_dir.join("instances");
    if let Ok(inst_entries) = fs::read_dir(&instances_dir) {
        for inst_entry in inst_entries.filter_map(|e| e.ok()) {
            let inst_path = inst_entry.path();
            let Ok(inst_meta) = fs::symlink_metadata(&inst_path) else {
                continue;
            };
            if inst_meta.file_type().is_symlink() || !inst_meta.is_dir() {
                continue;
            }
            let inst_name = inst_entry.file_name().to_string_lossy().to_string();
            let Ok(children) = fs::read_dir(&inst_path) else {
                continue;
            };
            for child in children.filter_map(|e| e.ok()) {
                let c_path = child.path();
                let Ok(c_meta) = fs::symlink_metadata(&c_path) else {
                    continue;
                };
                if c_meta.file_type().is_symlink() {
                    continue;
                }
                let c_name = child.file_name().to_string_lossy().to_string();
                if c_meta.is_dir() {
                    if is_protected_component(&c_name) {
                        continue;
                    }
                    if is_cache_dir_name(&c_name) {
                        walk_collect_files(mc_dir, &c_path, &inst_name, "cache", &mut items);
                    } else if c_name.eq_ignore_ascii_case("logs") {
                        if let Ok(log_entries) = fs::read_dir(&c_path) {
                            for le in log_entries.filter_map(|e| e.ok()) {
                                let lp = le.path();
                                if let Ok(lm) = fs::symlink_metadata(&lp) {
                                    if lm.is_file() && !lm.file_type().is_symlink() && has_temp_extension(&lp) {
                                        if let Some(rel_path) = to_rel_slash(mc_dir, &lp) {
                                            items.push(CleanerEntry {
                                                rel_path,
                                                scope: inst_name.clone(),
                                                category: "temp".to_string(),
                                                size_bytes: lm.len(),
                                            });
                                        }
                                    }
                                }
                            }
                        }
                    }
                } else if c_meta.is_file() && has_temp_extension(&c_path) {
                    if let Some(rel_path) = to_rel_slash(mc_dir, &c_path) {
                        items.push(CleanerEntry {
                            rel_path,
                            scope: inst_name.clone(),
                            category: "temp".to_string(),
                            size_bytes: c_meta.len(),
                        });
                    }
                }
            }
        }
    }

    // Temporales internos del launcher en sandbox (.nebula-launcher/temp)
    let launcher_temp = mc_dir.join(".nebula-launcher").join("temp");
    walk_collect_files(
        mc_dir,
        &launcher_temp,
        ".nebula-launcher",
        "temp",
        &mut items,
    );

    // Doble barrera defensiva
    items.retain(|entry| validate_cleanup_rel_path(mc_dir, &entry.rel_path).is_ok());
    items.sort_by(|a, b| {
        b.size_bytes
            .cmp(&a.size_bytes)
            .then_with(|| a.rel_path.cmp(&b.rel_path))
    });

    let mut grouped: BTreeMap<String, (usize, u64)> = BTreeMap::new();
    let mut total_bytes = 0u64;
    for item in &items {
        total_bytes = total_bytes.saturating_add(item.size_bytes);
        let entry = grouped.entry(item.scope.clone()).or_insert((0, 0));
        entry.0 += 1;
        entry.1 = entry.1.saturating_add(item.size_bytes);
    }

    let mut by_scope: Vec<CleanerGroupSummary> = grouped
        .into_iter()
        .map(|(scope, (file_count, size_bytes))| CleanerGroupSummary {
            scope,
            file_count,
            size_bytes,
        })
        .collect();
    by_scope.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes).then_with(|| a.scope.cmp(&b.scope)));

    CleanerPreview {
        total_files: items.len(),
        total_bytes,
        items,
        by_scope,
        protected_folders: vec![
            "saves/".to_string(),
            "mods/".to_string(),
            "config/".to_string(),
        ],
    }
}

fn remove_empty_parents_within_cache(canon_base: &Path, mut dir: Option<&Path>) {
    while let Some(d) = dir {
        if !d.starts_with(canon_base) {
            break;
        }
        let Some(name) = d.file_name().and_then(|n| n.to_str()) else {
            break;
        };
        if name.eq_ignore_ascii_case("instances") || is_protected_component(name) {
            break;
        }
        let is_empty = fs::read_dir(d)
            .map(|mut it| it.next().is_none())
            .unwrap_or(false);
        if !is_empty {
            break;
        }
        // Solo borrar subcarpetas vacías dentro de cache/.cache/.nebula-launcher/temp
        let rel_low = d
            .strip_prefix(canon_base)
            .map(|r| r.to_string_lossy().replace('\\', "/").to_ascii_lowercase())
            .unwrap_or_default();
        let safe_empty = rel_low.contains("/cache")
            || rel_low.contains("/.cache")
            || rel_low.starts_with(".nebula-launcher/temp");
        if !safe_empty {
            break;
        }
        let _ = fs::remove_dir(d);
        dir = d.parent();
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnusedVersionEntry {
    pub id: String,
    pub size_bytes: u64,
}

fn dir_size_bytes(path: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    entries
        .filter_map(Result::ok)
        .map(|e| {
            let p = e.path();
            let Ok(m) = fs::symlink_metadata(&p) else { return 0 };
            if m.file_type().is_symlink() {
                0
            } else if m.is_dir() {
                dir_size_bytes(&p)
            } else {
                m.len()
            }
        })
        .sum()
}

pub fn scan_unused_versions(mc_dir: &Path) -> Vec<UnusedVersionEntry> {
    let active_versions: std::collections::HashSet<String> =
        crate::core::scan_sandbox_instances(mc_dir)
            .into_iter()
            .map(|i| i.mc_version.to_ascii_lowercase())
            .collect();
    let versions_dir = mc_dir.join("versions");
    let Ok(entries) = fs::read_dir(&versions_dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let id = entry.file_name().to_string_lossy().to_string();
        if id.contains("..") || id.contains('/') || id.contains('\\') {
            continue;
        }
        let low = id.to_ascii_lowercase();
        let is_used = active_versions.iter().any(|v| low == *v || low.contains(v));
        if !is_used {
            out.push(UnusedVersionEntry {
                id,
                size_bytes: dir_size_bytes(&p),
            });
        }
    }
    out.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    out
}

pub fn clean_unused_versions(mc_dir: &Path, ids: &[String]) -> Result<CleanerResult, String> {
    let allowed: std::collections::HashSet<String> = scan_unused_versions(mc_dir)
        .into_iter()
        .map(|v| v.id)
        .collect();
    let versions_dir = mc_dir.join("versions");
    let mut deleted_files = 0usize;
    let mut freed_bytes = 0u64;
    let mut rejected_paths = Vec::new();
    let mut errors = Vec::new();

    for id in ids {
        if id.contains("..") || id.contains('/') || id.contains('\\') || !allowed.contains(id) {
            rejected_paths.push(CleanerRejected {
                rel_path: format!("versions/{id}"),
                reason: "Versión activa o inválida; protegida.".to_string(),
            });
            continue;
        }
        let target = versions_dir.join(id);
        let size = dir_size_bytes(&target);
        match fs::remove_dir_all(&target) {
            Ok(()) => {
                deleted_files += 1;
                freed_bytes = freed_bytes.saturating_add(size);
            }
            Err(e) => errors.push(format!("Error borrando versión '{id}': {e}")),
        }
    }

    Ok(CleanerResult {
        deleted_files,
        freed_bytes,
        rejected_paths,
        errors,
    })
}

pub fn clean_sandbox_targets(
    mc_dir: &Path,
    requested_rel_paths: Option<&[String]>,
) -> Result<CleanerResult, String> {
    let canon_base = fs::canonicalize(mc_dir)
        .map_err(|e| format!("Sandbox inaccesible para limpieza: {e}"))?;

    let targets: Vec<String> = match requested_rel_paths {
        Some(list) => list.to_vec(),
        None => preview_sandbox_cleanup(mc_dir)
            .items
            .into_iter()
            .map(|e| e.rel_path)
            .collect(),
    };

    let mut deleted_files = 0usize;
    let mut freed_bytes = 0u64;
    let mut rejected_paths = Vec::new();
    let mut errors = Vec::new();

    for rel in targets {
        match validate_cleanup_rel_path(mc_dir, &rel) {
            Ok(canon_file) => {
                let size = fs::metadata(&canon_file).map(|m| m.len()).unwrap_or(0);
                match fs::remove_file(&canon_file) {
                    Ok(()) => {
                        deleted_files += 1;
                        freed_bytes = freed_bytes.saturating_add(size);
                        remove_empty_parents_within_cache(&canon_base, canon_file.parent());
                    }
                    Err(e) => errors.push(format!("Error borrando '{rel}': {e}")),
                }
            }
            Err(reason) => {
                rejected_paths.push(CleanerRejected {
                    rel_path: rel,
                    reason,
                });
            }
        }
    }

    Ok(CleanerResult {
        deleted_files,
        freed_bytes,
        rejected_paths,
        errors,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_tmp(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("nebula_cleaner_{name}_{nanos}"))
    }

    #[test]
    fn cleaner_never_deletes_saves_mods_or_config_even_if_requested() {
        let sandbox = unique_tmp("protect");
        let inst = sandbox.join("instances").join("TestInst");
        fs::create_dir_all(inst.join("saves").join("MyWorld")).unwrap();
        fs::create_dir_all(inst.join("mods")).unwrap();
        fs::create_dir_all(inst.join("config").join("cache")).unwrap();
        fs::create_dir_all(inst.join("cache").join("sub")).unwrap();
        fs::create_dir_all(inst.join(".cache")).unwrap();
        fs::create_dir_all(inst.join("logs")).unwrap();
        fs::create_dir_all(sandbox.join(".nebula-launcher").join("temp")).unwrap();

        let save_file = inst.join("saves").join("MyWorld").join("level.dat");
        let mod_file = inst.join("mods").join("sodium.jar");
        let mod_tmp = inst.join("mods").join("keep.tmp");
        let cfg_file = inst.join("config").join("settings.toml");
        let cfg_cache = inst.join("config").join("cache").join("never.tmp");
        let valid_cache = inst.join("cache").join("sub").join("a.bin");
        let valid_dotcache = inst.join(".cache").join("b.bin");
        let valid_inst_tmp = inst.join("orphan.tmp");
        let valid_log_tmp = inst.join("logs").join("old.part");
        let valid_log_keep = inst.join("logs").join("latest.log");
        let valid_launcher_tmp = sandbox.join(".nebula-launcher").join("temp").join("dl.tmp");

        fs::write(&save_file, b"SAVE").unwrap();
        fs::write(&mod_file, b"MOD").unwrap();
        fs::write(&mod_tmp, b"MODTMP").unwrap();
        fs::write(&cfg_file, b"CFG").unwrap();
        fs::write(&cfg_cache, b"CFGCACHE").unwrap();
        fs::write(&valid_cache, vec![1u8; 100]).unwrap();
        fs::write(&valid_dotcache, vec![2u8; 200]).unwrap();
        fs::write(&valid_inst_tmp, vec![3u8; 30]).unwrap();
        fs::write(&valid_log_tmp, vec![4u8; 40]).unwrap();
        fs::write(&valid_log_keep, b"LOGKEEP").unwrap();
        fs::write(&valid_launcher_tmp, vec![5u8; 50]).unwrap();

        let preview = preview_sandbox_cleanup(&sandbox);
        assert_eq!(preview.total_files, 5);
        assert_eq!(preview.total_bytes, 420);
        for item in &preview.items {
            let low = item.rel_path.to_lowercase();
            assert!(!low.contains("/saves/"));
            assert!(!low.contains("/mods/"));
            assert!(!low.contains("/config/"));
            assert!(!low.ends_with("latest.log"));
        }

        // Solicitar explícitamente borrar archivos protegidos + traversal + válidos
        let requested = vec![
            "instances/TestInst/saves/MyWorld/level.dat".to_string(),
            "instances/TestInst/mods/sodium.jar".to_string(),
            "instances/TestInst/mods/keep.tmp".to_string(),
            "instances/TestInst/config/settings.toml".to_string(),
            "instances/TestInst/config/cache/never.tmp".to_string(),
            "instances/TestInst/logs/latest.log".to_string(),
            "../outside.tmp".to_string(),
            "C:/Windows/Temp/evil.tmp".to_string(),
            "instances/TestInst/cache/sub/a.bin".to_string(),
            "instances/TestInst/.cache/b.bin".to_string(),
            "instances/TestInst/orphan.tmp".to_string(),
            "instances/TestInst/logs/old.part".to_string(),
            ".nebula-launcher/temp/dl.tmp".to_string(),
        ];

        let res = clean_sandbox_targets(&sandbox, Some(&requested)).unwrap();
        assert_eq!(res.deleted_files, 5);
        assert_eq!(res.freed_bytes, 420);
        assert_eq!(res.rejected_paths.len(), 8);
        assert!(res.errors.is_empty());

        // Todos los protegidos deben seguir intactos
        assert!(save_file.is_file());
        assert!(mod_file.is_file());
        assert!(mod_tmp.is_file());
        assert!(cfg_file.is_file());
        assert!(cfg_cache.is_file());
        assert!(valid_log_keep.is_file());

        // Los cache/temp válidos fueron eliminados
        assert!(!valid_cache.exists());
        assert!(!valid_dotcache.exists());
        assert!(!valid_inst_tmp.exists());
        assert!(!valid_log_tmp.exists());
        assert!(!valid_launcher_tmp.exists());

        let _ = fs::remove_dir_all(&sandbox);
    }

    #[test]
    fn cleaner_rejects_paths_outside_sandbox() {
        let parent = unique_tmp("escape");
        let sandbox = parent.join("sandbox");
        fs::create_dir_all(sandbox.join("instances").join("A").join("cache")).unwrap();
        let outside = parent.join("secret.tmp");
        fs::write(&outside, b"NO_DELETE").unwrap();

        let requested = vec![
            "../secret.tmp".to_string(),
            "instances/A/cache/../../../secret.tmp".to_string(),
            outside.to_string_lossy().to_string(),
            "/etc/passwd".to_string(),
            "\\server\\share\\file.tmp".to_string(),
        ];

        let res = clean_sandbox_targets(&sandbox, Some(&requested)).unwrap();
        assert_eq!(res.deleted_files, 0);
        assert_eq!(res.rejected_paths.len(), 5);
        assert!(outside.is_file());

        let _ = fs::remove_dir_all(&parent);
    }

    #[test]
    fn unused_version_cleaner_protects_active_instances_and_saves() {
        let sandbox = unique_tmp("unused_ver");
        fs::create_dir_all(sandbox.join("instances/ActiveInst/saves/W1")).unwrap();
        fs::write(
            sandbox.join("instances/ActiveInst/instance.json"),
            r#"{"name":"ActiveInst","mcVersion":"1.21.1","loader":"vanilla"}"#,
        )
        .unwrap();
        fs::write(sandbox.join("instances/ActiveInst/saves/W1/level.dat"), b"KEEP").unwrap();
        fs::create_dir_all(sandbox.join("versions/1.21.1")).unwrap();
        fs::write(sandbox.join("versions/1.21.1/1.21.1.jar"), b"ACT").unwrap();
        fs::create_dir_all(sandbox.join("versions/1.19.4")).unwrap();
        fs::write(sandbox.join("versions/1.19.4/1.19.4.jar"), vec![7u8; 50]).unwrap();

        let unused = scan_unused_versions(&sandbox);
        assert_eq!(unused.len(), 1);
        assert_eq!(unused[0].id, "1.19.4");

        let res = clean_unused_versions(&sandbox, &["1.21.1".into(), "1.19.4".into(), "../saves".into()]).unwrap();
        assert_eq!(res.deleted_files, 1);
        assert_eq!(res.rejected_paths.len(), 2);
        assert!(sandbox.join("versions/1.21.1/1.21.1.jar").is_file());
        assert!(sandbox.join("instances/ActiveInst/saves/W1/level.dat").is_file());
        assert!(!sandbox.join("versions/1.19.4").exists());

        let _ = fs::remove_dir_all(&sandbox);
    }

    #[test]
    #[ignore = "Solo vista previa en vivo sobre Nebula-Minecraft-Sandbox"]
    fn preview_real_sandbox_cleanup_only() {
        let sandbox = crate::core::resolve_sandbox_mc_dir();
        let preview = preview_sandbox_cleanup(&sandbox);
        println!(
            "CLEANER_PREVIEW total_files={} total_bytes={} by_scope={:?}",
            preview.total_files, preview.total_bytes, preview.by_scope
        );
        for item in &preview.items {
            println!("  ITEM {} [{}] {} B", item.rel_path, item.category, item.size_bytes);
        }
        assert!(preview.total_files > 0);
    }

    #[test]
    #[ignore = "Ejecuta borrado real tras confirmar vista previa en Nebula-Minecraft-Sandbox"]
    fn execute_real_sandbox_cleanup_after_preview() {
        let sandbox = crate::core::resolve_sandbox_mc_dir();
        let preview = preview_sandbox_cleanup(&sandbox);
        let paths: Vec<String> = preview.items.iter().map(|i| i.rel_path.clone()).collect();
        let res = clean_sandbox_targets(&sandbox, Some(&paths)).unwrap();
        println!(
            "CLEANER_EXEC deleted_files={} freed_bytes={} rejected={} errors={:?}",
            res.deleted_files, res.freed_bytes, res.rejected_paths.len(), res.errors
        );
        assert!(res.errors.is_empty());
        assert!(res.rejected_paths.is_empty());
    }
}