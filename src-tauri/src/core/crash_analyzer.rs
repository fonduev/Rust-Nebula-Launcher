use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_READ_BYTES: u64 = 128 * 1024;
const MAX_EXCERPT_LINES: usize = 18;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum CrashCategory {
    JavaVersion,
    OpenGlGpu,
    Ram,
    ModConflict,
    NetworkDownload,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateModPair {
    pub mod_key: String,
    pub files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrashReport {
    pub run_id: String,
    pub instance_name: String,
    pub instance_folder: String,
    pub version_id: String,
    pub exit_code: Option<i32>,
    pub category: CrashCategory,
    pub category_label: String,
    pub summary: String,
    pub suggestion: String,
    #[serde(default)]
    pub recommended_action: Option<String>,
    pub log_excerpt: String,
    pub hs_err_path: Option<String>,
    pub duplicate_mods: Vec<DuplicateModPair>,
    pub detected_at_ms: u64,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn file_mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn read_text_tail(path: &Path, max_bytes: u64) -> Option<String> {
    let data = fs::read(path).ok()?;
    if data.is_empty() {
        return None;
    }
    let slice = if (data.len() as u64) > max_bytes {
        &data[data.len() - max_bytes as usize..]
    } else {
        &data[..]
    };
    Some(String::from_utf8_lossy(slice).into_owned())
}

fn read_text_head_or_tail(path: &Path, max_bytes: u64) -> Option<String> {
    let data = fs::read(path).ok()?;
    if data.is_empty() {
        return None;
    }
    // En hs_err_pid*.log el motivo del fallo y el frame problemático están al inicio.
    let slice = if (data.len() as u64) > max_bytes {
        &data[..max_bytes as usize]
    } else {
        &data[..]
    };
    Some(String::from_utf8_lossy(slice).into_owned())
}

/// Busca el archivo `hs_err_pid*.log` (o `.jar` si existiera con ese patrón) más reciente en la instancia.
pub fn find_latest_hs_err_file(game_dir: &Path, min_mtime_ms: u64) -> Option<PathBuf> {
    let entries = fs::read_dir(game_dir).ok()?;
    let mut best: Option<(u64, PathBuf)> = None;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let low = name.to_ascii_lowercase();
        let matches_pattern =
            low.starts_with("hs_err_pid") && (low.ends_with(".log") || low.ends_with(".jar"));
        if !matches_pattern {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let mtime = file_mtime_ms(&meta);
        if mtime < min_mtime_ms {
            continue;
        }
        if best.as_ref().map(|(b, _)| mtime > *b).unwrap_or(true) {
            best = Some((mtime, path));
        }
    }
    best.map(|(_, p)| p)
}

fn is_version_or_build_token(tok: &str) -> bool {
    if tok.is_empty() {
        return false;
    }
    if matches!(
        tok,
        "fabric"
            | "forge"
            | "neoforge"
            | "quilt"
            | "liteloader"
            | "mc"
            | "release"
            | "snapshot"
            | "alpha"
            | "beta"
            | "pre"
            | "rc"
            | "dev"
            | "copy"
            | "copia"
            | "dup"
            | "duplicate"
            | "backup"
            | "hotfix"
            | "old"
            | "new"
            | "universal"
            | "client"
            | "all"
            | "jar"
            | "build"
    ) {
        return true;
    }
    if tok.starts_with("mc1.") || tok.starts_with("mc2") {
        return true;
    }
    let stripped_v = tok.strip_prefix('v').unwrap_or(tok);
    let has_digit = stripped_v.chars().any(|c| c.is_ascii_digit());
    let only_ver_chars = stripped_v
        .chars()
        .all(|c| c.is_ascii_digit() || c == '.' || c == '+' || c == 'x');
    if has_digit && only_ver_chars {
        return true;
    }
    // Etiquetas como "b1", "r2", "hotfix3", "build12"
    if has_digit
        && (tok.starts_with("rc")
            || tok.starts_with("pre")
            || tok.starts_with("beta")
            || tok.starts_with("alpha")
            || tok.starts_with("build")
            || tok.starts_with("hotfix")
            || (tok.len() <= 3 && tok.starts_with(['b', 'r', 'v'])))
    {
        return true;
    }
    false
}

/// Normaliza el nombre de un `.jar` para agrupar dos copias/versiones del mismo mod
/// sin mezclar mods distintos (ej. `sodium` vs `sodium-extra`, `fabric-api` vs `fabric-language-kotlin`).
pub fn normalize_mod_key(filename: &str) -> Option<String> {
    let lower = filename.trim().to_ascii_lowercase();
    if !lower.ends_with(".jar") {
        return None;
    }
    let mut stem = lower.strip_suffix(".jar")?.trim().to_string();

    // Quitar marcadores tipo " (1)", " (2)" al final.
    while let Some(open) = stem.rfind('(') {
        if stem.ends_with(')') && stem[open + 1..stem.len() - 1].chars().all(|c| c.is_ascii_digit()) {
            stem.truncate(open);
            stem = stem.trim_end().to_string();
        } else {
            break;
        }
    }

    // Separar por '-', '_', '+', o espacio y recortar solo sufijos de versión/loader/copia al final.
    let mut parts: Vec<String> = stem
        .split(|c: char| c == '-' || c == '_' || c == '+' || c.is_whitespace())
        .filter(|p| !p.is_empty())
        .map(|p| p.to_string())
        .collect();

    while parts.len() > 1 {
        let last = parts.last().map(|s| s.as_str()).unwrap_or("");
        if is_version_or_build_token(last) {
            parts.pop();
        } else {
            break;
        }
    }

    if parts.is_empty() {
        return None;
    }
    Some(parts.join("-"))
}

/// Escanea `mods/` buscando duplicados evidentes (mismo mod con dos versiones o copias activas).
pub fn find_duplicate_mods(mods_dir: &Path) -> Vec<DuplicateModPair> {
    let Ok(entries) = fs::read_dir(mods_dir) else {
        return Vec::new();
    };
    let mut groups: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if let Some(key) = normalize_mod_key(name) {
            groups.entry(key).or_default().push(name.to_string());
        }
    }

    groups
        .into_iter()
        .filter_map(|(mod_key, mut files)| {
            if files.len() >= 2 {
                files.sort();
                Some(DuplicateModPair { mod_key, files })
            } else {
                None
            }
        })
        .collect()
}

fn extract_excerpt(text: &str, match_idx: usize) -> String {
    let lines: Vec<&str> = text.lines().collect();
    if lines.is_empty() {
        return String::new();
    }
    let start = match_idx.saturating_sub(3);
    let end = (start + MAX_EXCERPT_LINES).min(lines.len());
    lines[start..end].join("\n")
}

fn tail_excerpt(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    if lines.is_empty() {
        return String::new();
    }
    let start = lines.len().saturating_sub(MAX_EXCERPT_LINES);
    lines[start..].join("\n")
}

fn find_line_index<F>(text: &str, predicate: F) -> Option<usize>
where
    F: Fn(&str) -> bool,
{
    text.lines().position(|line| predicate(&line.to_ascii_lowercase()))
}

fn extract_conflicting_mod_names(text: &str) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    for line in text.lines() {
        let low = line.to_ascii_lowercase();
        for marker in ["from mod ", "by mod ", "mod '", "mod \""] {
            if let Some(pos) = low.find(marker) {
                let rest = &line[pos + marker.len()..];
                let token: String = rest
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                    .collect();
                if token.len() >= 2 && !found.iter().any(|x| x.eq_ignore_ascii_case(&token)) {
                    found.push(token);
                }
            }
        }
        if found.len() >= 2 {
            break;
        }
    }
    found
}

/// Analiza logs en memoria, `latest.log`, `hs_err_pid*` y duplicados en `mods/`.
/// Devuelve `None` si el cierre fue normal (`exit_code == Some(0)`).
pub fn analyze_crash_text(
    run_id: &str,
    instance_name: &str,
    instance_folder: &str,
    version_id: &str,
    exit_code: Option<i32>,
    combined_log: &str,
    hs_err_path: Option<String>,
    duplicate_mods: Vec<DuplicateModPair>,
) -> Option<CrashReport> {
    if exit_code == Some(0) {
        return None;
    }

    let low = combined_log.to_ascii_lowercase();

    // 0. Versión de Java incompatible
    let java_patterns = [
        "unsupportedclassversionerror",
        "has been compiled by a more recent version of the java runtime",
        "class file version",
        "requires java",
        "incompatible java version",
    ];
    if let Some(idx) = find_line_index(combined_log, |l| {
        java_patterns.iter().any(|p| l.contains(p))
    }) {
        return Some(CrashReport {
            run_id: run_id.to_string(),
            instance_name: instance_name.to_string(),
            instance_folder: instance_folder.to_string(),
            version_id: version_id.to_string(),
            exit_code,
            category: CrashCategory::JavaVersion,
            category_label: "Java incompatible".to_string(),
            summary: "La versión de Java usada no es compatible con esta versión de Minecraft.".to_string(),
            suggestion: "Descarga o selecciona la versión de Java recomendada para esta instancia e inténtalo de nuevo.".to_string(),
            recommended_action: Some("download-java".to_string()),
            log_excerpt: extract_excerpt(combined_log, idx),
            hs_err_path,
            duplicate_mods,
            detected_at_ms: now_ms(),
        });
    }

    // 1. Crash gráfico OpenGL / GLFW / driver GPU
    let has_access_violation = low.contains("exception_access_violation");
    let has_gl_driver_ref = [
        "opengl",
        "glfw",
        "lwjgl_opengl",
        "nvoglv",
        "atio6axx",
        "ig75icd",
        "ig9icd",
        "igxelpicd",
        "libgl",
        "mesa",
        "gl11",
    ]
    .iter()
    .any(|tok| low.contains(tok));
    let has_direct_gl_error = [
        "glfw error 65542",
        "wgl: the driver does not appear to support opengl",
        "pixel format not accelerated",
        "openglon12",
    ]
    .iter()
    .any(|tok| low.contains(tok));

    if (has_access_violation && has_gl_driver_ref) || has_direct_gl_error {
        let idx = find_line_index(combined_log, |l| {
            l.contains("exception_access_violation")
                || l.contains("glfw error 65542")
                || l.contains("pixel format not accelerated")
                || l.contains("opengl")
                || l.contains("glfw")
        })
        .unwrap_or(0);
        return Some(CrashReport {
            run_id: run_id.to_string(),
            instance_name: instance_name.to_string(),
            instance_folder: instance_folder.to_string(),
            version_id: version_id.to_string(),
            exit_code,
            category: CrashCategory::OpenGlGpu,
            category_label: "OpenGL / GPU".to_string(),
            summary: "Se detectó un fallo gráfico o de driver OpenGL/GLFW.".to_string(),
            suggestion: "Actualiza los drivers de tu GPU, baja la asignación de video/shaders o desactiva mods gráficos pesados antes de relanzar.".to_string(),
            recommended_action: Some("export-diagnostics".to_string()),
            log_excerpt: extract_excerpt(combined_log, idx),
            hs_err_path,
            duplicate_mods,
            detected_at_ms: now_ms(),
        });
    }

    // 2. Falta de memoria RAM / heap JVM
    let ram_patterns = [
        "outofmemoryerror",
        "not enough memory",
        "java heap space",
        "gc overhead limit exceeded",
        "could not reserve enough space for",
        "insufficient memory for the java runtime",
    ];
    if let Some(idx) = find_line_index(combined_log, |l| {
        ram_patterns.iter().any(|p| l.contains(p))
    }) {
        return Some(CrashReport {
            run_id: run_id.to_string(),
            instance_name: instance_name.to_string(),
            instance_folder: instance_folder.to_string(),
            version_id: version_id.to_string(),
            exit_code,
            category: CrashCategory::Ram,
            category_label: "RAM".to_string(),
            summary: "Minecraft se quedó sin memoria RAM disponible.".to_string(),
            suggestion: "Sube la RAM asignada en Inicio o Ajustes (por ejemplo 4–6 GB si usas mods) o cierra aplicaciones pesadas en segundo plano.".to_string(),
            recommended_action: Some("adjust-ram".to_string()),
            log_excerpt: extract_excerpt(combined_log, idx),
            hs_err_path,
            duplicate_mods,
            detected_at_ms: now_ms(),
        });
    }

    // 3. Mods duplicados o conflicto de mixins/dependencias
    if let Some(first_dup) = duplicate_mods.first() {
        let pair_names = first_dup.files.join(", ");
        let log_idx = find_line_index(combined_log, |l| {
            l.contains("duplicate")
                || l.contains("incompatible")
                || l.contains("modresolutionexception")
                || l.contains("exception")
        });
        let excerpt = match log_idx {
            Some(idx) => extract_excerpt(combined_log, idx),
            None => format!(
                "Duplicados detectados en mods/ para '{}': {}",
                first_dup.mod_key, pair_names
            ),
        };
        return Some(CrashReport {
            run_id: run_id.to_string(),
            instance_name: instance_name.to_string(),
            instance_folder: instance_folder.to_string(),
            version_id: version_id.to_string(),
            exit_code,
            category: CrashCategory::ModConflict,
            category_label: "Mods en conflicto".to_string(),
            summary: format!(
                "Se encontraron copias o versiones duplicadas de '{}'.",
                first_dup.mod_key
            ),
            suggestion: format!(
                "Desactiva o elimina uno de estos mods duplicados en Instancias → Mods: {pair_names}."
            ),
            recommended_action: Some("open-mods".to_string()),
            log_excerpt: excerpt,
            hs_err_path,
            duplicate_mods,
            detected_at_ms: now_ms(),
        });
    }

    let mod_conflict_patterns = [
        "duplicatemodexception",
        "incompatiblemodexception",
        "incompatible mods found",
        "modresolutionexception",
        "mixinapplyerror",
        "mixintransformererror",
        "critical injection failure",
        "injectionerror",
        "duplicate mod",
    ];
    if let Some(idx) = find_line_index(combined_log, |l| {
        mod_conflict_patterns.iter().any(|p| l.contains(p))
    }) {
        let mods = extract_conflicting_mod_names(combined_log);
        let suggestion = if mods.len() >= 2 {
            format!(
                "Desactiva uno de estos 2 mods y prueba de nuevo: {}, {}.",
                mods[0], mods[1]
            )
        } else if let Some(m) = mods.first() {
            format!("Revisa o desactiva temporalmente el mod '{m}' y sus dependencias en Instancias → Mods.")
        } else {
            "Revisa los mods mencionados en el fragmento del log y desactiva temporalmente el último mod añadido.".to_string()
        };
        return Some(CrashReport {
            run_id: run_id.to_string(),
            instance_name: instance_name.to_string(),
            instance_folder: instance_folder.to_string(),
            version_id: version_id.to_string(),
            exit_code,
            category: CrashCategory::ModConflict,
            category_label: "Mods en conflicto".to_string(),
            summary: "Se detectó un conflicto de mods o mixins al iniciar.".to_string(),
            suggestion,
            recommended_action: Some("open-mods".to_string()),
            log_excerpt: extract_excerpt(combined_log, idx),
            hs_err_path,
            duplicate_mods,
            detected_at_ms: now_ms(),
        });
    }

    // 4. Error de red o descarga interrumpida
    let net_patterns = [
        "unknownhostexception",
        "sockettimeoutexception",
        "connectexception",
        "sslexception",
        "failed to download",
        "connection reset",
        "error de red",
    ];
    if let Some(idx) = find_line_index(combined_log, |l| {
        net_patterns.iter().any(|p| l.contains(p))
    }) {
        return Some(CrashReport {
            run_id: run_id.to_string(),
            instance_name: instance_name.to_string(),
            instance_folder: instance_folder.to_string(),
            version_id: version_id.to_string(),
            exit_code,
            category: CrashCategory::NetworkDownload,
            category_label: "Red / Descarga".to_string(),
            summary: "Se interrumpió la conexión o una descarga necesaria al iniciar.".to_string(),
            suggestion: "Comprueba tu conexión a internet e inténtalo de nuevo. Si persiste, exporta el diagnóstico.".to_string(),
            recommended_action: Some("export-diagnostics".to_string()),
            log_excerpt: extract_excerpt(combined_log, idx),
            hs_err_path,
            duplicate_mods,
            detected_at_ms: now_ms(),
        });
    }

    // 5. Desconocido
    Some(CrashReport {
        run_id: run_id.to_string(),
        instance_name: instance_name.to_string(),
        instance_folder: instance_folder.to_string(),
        version_id: version_id.to_string(),
        exit_code,
        category: CrashCategory::Unknown,
        category_label: "Desconocido".to_string(),
        summary: match exit_code {
            Some(code) => format!("Minecraft terminó inesperadamente (código {code})."),
            None => "El proceso de Minecraft murió sin cierre normal.".to_string(),
        },
        suggestion: "Abre «Ver detalles» o exporta el diagnóstico para revisar qué ocurrió.".to_string(),
        recommended_action: Some("export-diagnostics".to_string()),
        log_excerpt: tail_excerpt(combined_log),
        hs_err_path,
        duplicate_mods,
        detected_at_ms: now_ms(),
    })
}

/// Escanea la carpeta de la instancia (`logs/latest.log`, `hs_err_pid*`, `mods/`) más los logs en memoria.
pub fn analyze_crash_in_instance(
    run_id: &str,
    game_dir: &Path,
    instance_name: &str,
    instance_folder: &str,
    version_id: &str,
    exit_code: Option<i32>,
    captured_lines: &[String],
    session_start_ms: u64,
) -> Option<CrashReport> {
    if exit_code == Some(0) {
        return None;
    }

    let mut sections: Vec<String> = Vec::new();
    let min_mtime = session_start_ms.saturating_sub(5_000);

    let hs_err_path_buf = find_latest_hs_err_file(game_dir, min_mtime);
    let hs_err_path = hs_err_path_buf
        .as_ref()
        .map(|p| p.to_string_lossy().replace('\\', "/"));
    if let Some(ref hs) = hs_err_path_buf {
        if let Some(txt) = read_text_head_or_tail(hs, MAX_READ_BYTES) {
            sections.push(format!("=== {} ===\n{txt}", hs.file_name().and_then(|n| n.to_str()).unwrap_or("hs_err_pid")));
        }
    }

    if !captured_lines.is_empty() {
        sections.push(captured_lines.join("\n"));
    }

    let latest_log = game_dir.join("logs").join("latest.log");
    if latest_log.is_file() {
        let include = fs::metadata(&latest_log)
            .map(|m| file_mtime_ms(&m) >= min_mtime)
            .unwrap_or(false);
        if include {
            if let Some(txt) = read_text_tail(&latest_log, MAX_READ_BYTES) {
                sections.push(txt);
            }
        }
    }

    let combined = sections.join("\n");
    let duplicate_mods = find_duplicate_mods(&game_dir.join("mods"));

    analyze_crash_text(
        run_id,
        instance_name,
        instance_folder,
        version_id,
        exit_code,
        &combined,
        hs_err_path,
        duplicate_mods,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_tmp(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("nebula_crash_{label}_{nanos}"))
    }

    #[test]
    fn detects_opengl_gpu_crash() {
        let log = "\
# A fatal error has been detected by the Java Runtime Environment:
#  EXCEPTION_ACCESS_VIOLATION (0xc0000005) at pc=0x00007ffb12345678
# Problematic frame:
# C  [nvoglv64.dll+0x12345] OpenGL context lost on GLFW window";
        let report = analyze_crash_text(
            "r1",
            "Vanilla",
            "Vanilla 1.21.1",
            "1.21.1",
            Some(-1073741819),
            log,
            Some("hs_err_pid123.log".to_string()),
            vec![],
        )
        .expect("should detect GPU crash");
        assert_eq!(report.category, CrashCategory::OpenGlGpu);
        assert!(report.log_excerpt.contains("EXCEPTION_ACCESS_VIOLATION"));
        assert!(report.suggestion.to_lowercase().contains("gpu"));
    }

    #[test]
    fn detects_ram_crash_from_out_of_memory_and_not_enough_memory() {
        let oom = "Exception in thread \"Render thread\" java.lang.OutOfMemoryError: Java heap space";
        let r1 = analyze_crash_text("r2", "Fabric", "Fabric", "1.21.1", Some(1), oom, None, vec![])
            .expect("should detect OutOfMemoryError");
        assert_eq!(r1.category, CrashCategory::Ram);

        let nem = "Error occurred during initialization of VM: Not enough memory to allocate heap";
        let r2 = analyze_crash_text("r3", "Fabric", "Fabric", "1.21.1", Some(1), nem, None, vec![])
            .expect("should detect Not enough memory");
        assert_eq!(r2.category, CrashCategory::Ram);
    }

    #[test]
    fn detects_mod_conflict_from_mixin_stack_trace() {
        let log = "\
org.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError: An unexpected critical error was encountered
Caused by: org.spongepowered.asm.mixin.injection.throwables.InjectionError: Critical injection failure from mod sodium conflicted by mod rubidium";
        let report =
            analyze_crash_text("r4", "Modded", "Modded", "1.21.1", Some(1), log, None, vec![])
                .expect("should detect mod conflict");
        assert_eq!(report.category, CrashCategory::ModConflict);
        assert!(report.suggestion.contains("sodium"));
        assert!(report.suggestion.contains("rubidium"));
    }

    #[test]
    fn detects_duplicate_mods_without_false_positives() {
        let dir = unique_tmp("dups");
        let mods = dir.join("mods");
        fs::create_dir_all(&mods).unwrap();
        for f in [
            "sodium-fabric-0.5.11+mc1.21.1.jar",
            "sodium-fabric-0.6.0+mc1.21.1.jar",
            "sodium-extra-0.5.7+mc1.21.1.jar",
            "fabric-api-0.102.0+1.21.1.jar",
            "fabric-language-kotlin-1.11.0.jar",
            "iris-fabric-1.7.3.jar.disabled",
            "iris-fabric-1.7.5.jar",
        ] {
            fs::write(mods.join(f), b"jar").unwrap();
        }
        let dups = find_duplicate_mods(&mods);
        assert_eq!(dups.len(), 1, "only sodium should be duplicated: {dups:?}");
        assert_eq!(dups[0].mod_key, "sodium");
        assert_eq!(dups[0].files.len(), 2);

        let report = analyze_crash_in_instance("r5", &dir, "Test", "Test", "1.21.1", Some(1), &[], 0)
            .expect("should report duplicate mod conflict");
        assert_eq!(report.category, CrashCategory::ModConflict);
        assert!(report.suggestion.contains("sodium-fabric-0.5.11+mc1.21.1.jar"));
        assert!(report.suggestion.contains("sodium-fabric-0.6.0+mc1.21.1.jar"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn classifies_unknown_crash_on_nonzero_exit() {
        let log = "Something completely unexpected happened.\nProcess aborted abruptly.";
        let report =
            analyze_crash_text("r6", "Vanilla", "Vanilla", "1.21.1", Some(42), log, None, vec![])
                .expect("should classify unknown crash");
        assert_eq!(report.category, CrashCategory::Unknown);
        assert!(report.summary.contains("42"));
    }

    #[test]
    fn detects_java_version_and_network_crashes() {
        let jlog = "java.lang.UnsupportedClassVersionError: net/minecraft/client/main/Main has been compiled by a more recent version of the Java Runtime (class file version 65.0)";
        let jr = analyze_crash_text("rj", "V", "V", "1.21.1", Some(1), jlog, None, vec![]).unwrap();
        assert_eq!(jr.category, CrashCategory::JavaVersion);
        assert_eq!(jr.recommended_action.as_deref(), Some("download-java"));

        let nlog = "java.net.UnknownHostException: libraries.minecraft.net";
        let nr = analyze_crash_text("rn", "V", "V", "1.21.1", Some(1), nlog, None, vec![]).unwrap();
        assert_eq!(nr.category, CrashCategory::NetworkDownload);
        assert_eq!(nr.recommended_action.as_deref(), Some("export-diagnostics"));
    }

    #[test]
    fn clean_log_with_zero_exit_triggers_no_false_positive() {
        let clean = "\
[12:00:00] [Render thread/INFO]: Setting user: Steve
[12:00:05] [Render thread/INFO]: Stopping!
[12:00:05] [Render thread/INFO]: SoundSystem shutting down";
        assert!(analyze_crash_text("r7", "Vanilla", "Vanilla", "1.21.1", Some(0), clean, None, vec![]).is_none());
    }

    #[test]
    fn reads_most_recent_hs_err_log_and_jar() {
        let dir = unique_tmp("hserr");
        fs::create_dir_all(&dir).unwrap();
        let old = dir.join("hs_err_pid111.log");
        fs::write(&old, "OutOfMemoryError").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(30));
        let newer = dir.join("hs_err_pid222.jar");
        fs::write(&newer, "EXCEPTION_ACCESS_VIOLATION in glfw.dll OpenGL").unwrap();

        let report = analyze_crash_in_instance("r8", &dir, "V", "V", "1.21.1", Some(1), &[], 0)
            .expect("should read latest hs_err");
        assert_eq!(report.category, CrashCategory::OpenGlGpu);
        assert!(report.hs_err_path.unwrap_or_default().contains("hs_err_pid222.jar"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    #[ignore = "Prueba real sobre crash provocado en Nebula-Minecraft-Sandbox"]
    fn verify_real_sandbox_crash_from_env() {
        let dir = PathBuf::from(std::env::var("NEBULA_REAL_CRASH_DIR").expect("missing dir"));
        let exit_code: Option<i32> = std::env::var("NEBULA_REAL_CRASH_EXIT")
            .ok()
            .and_then(|s| s.parse().ok());
        let captured = std::env::var("NEBULA_REAL_CRASH_LOG")
            .ok()
            .and_then(|p| fs::read_to_string(p).ok())
            .map(|s| s.lines().map(|l| l.to_string()).collect::<Vec<_>>())
            .unwrap_or_default();
        let report = analyze_crash_in_instance(
            "real-test",
            &dir,
            "SandboxTest",
            dir.file_name().and_then(|n| n.to_str()).unwrap_or("sandbox"),
            "1.21.1",
            exit_code,
            &captured,
            0,
        )
        .expect("real crash must produce a CrashReport");
        println!("REAL_CRASH_REPORT={}", serde_json::to_string_pretty(&report).unwrap());
    }
}
