use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JavaRuntime {
    pub path: String,
    pub console_path: String,
    pub major_version: u32,
    pub version_string: String,
    pub vendor: String,
    pub arch: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaCompatibilityReport {
    pub required_major: u32,
    pub compatible: bool,
    pub selected: Option<JavaRuntime>,
    pub message: String,
}

pub fn parse_java_major(version_str: &str) -> Option<u32> {
    let trimmed = version_str.trim().trim_matches('"');
    if trimmed.is_empty() {
        return None;
    }
    let clean = trimmed
        .split(['-', '_', '+'])
        .next()
        .unwrap_or(trimmed)
        .trim();
    let mut parts = clean.split('.');
    let first: u32 = parts.next()?.parse().ok()?;
    if first == 1 {
        parts.next()?.parse().ok()
    } else {
        Some(first)
    }
}

pub fn parse_java_version_output(output: &str) -> Option<(u32, String, String, String)> {
    let mut version_string = String::new();
    let mut major_version = None;
    let lower_all = output.to_lowercase();

    for line in output.lines() {
        let lower = line.to_lowercase();
        if (lower.contains("version \"") || lower.contains("version '")) && version_string.is_empty()
        {
            if let Some(start) = line.find('"') {
                if let Some(end_rel) = line[start + 1..].find('"') {
                    let ver = &line[start + 1..start + 1 + end_rel];
                    version_string = ver.to_string();
                    major_version = parse_java_major(ver);
                }
            }
        }
    }

    let vendor = if lower_all.contains("temurin") || lower_all.contains("adoptium") {
        "Eclipse Temurin".to_string()
    } else if lower_all.contains("zulu") {
        "Azul Zulu".to_string()
    } else if lower_all.contains("liberica") || lower_all.contains("bellsoft") {
        "BellSoft Liberica".to_string()
    } else if lower_all.contains("microsoft") {
        "Microsoft Build of OpenJDK".to_string()
    } else if lower_all.contains("hotspot") {
        "Oracle Java HotSpot".to_string()
    } else if lower_all.contains("openjdk") {
        "OpenJDK".to_string()
    } else {
        "Java".to_string()
    };

    let major = major_version?;
    let arch = if lower_all.contains("64-bit")
        || lower_all.contains("amd64")
        || lower_all.contains("x86_64")
    {
        "x86_64".to_string()
    } else if lower_all.contains("aarch64") {
        "aarch64".to_string()
    } else {
        "x86".to_string()
    };

    Some((major, version_string, vendor, arch))
}

fn probe_java_binary(java_exe: &Path, source: &str) -> Option<JavaRuntime> {
    if !java_exe.is_file() {
        return None;
    }

    let mut cmd = Command::new(java_exe);
    cmd.arg("-version");
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let out = cmd.output().ok()?;
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    let (major_version, version_string, vendor, arch) = parse_java_version_output(&combined)?;

    let javaw_candidate = java_exe.with_file_name("javaw.exe");
    let preferred_gui_path = if javaw_candidate.is_file() {
        javaw_candidate
    } else {
        java_exe.to_path_buf()
    };

    Some(JavaRuntime {
        path: preferred_gui_path.to_string_lossy().replace('\\', "/"),
        console_path: java_exe.to_string_lossy().replace('\\', "/"),
        major_version,
        version_string,
        vendor,
        arch,
        source: source.to_string(),
    })
}

fn push_java_home_candidate(
    home: &Path,
    source: &str,
    candidates: &mut Vec<(PathBuf, String)>,
) {
    let java_exe = home.join("bin").join("java.exe");
    if java_exe.is_file() {
        candidates.push((java_exe, source.to_string()));
    }
}

#[cfg(windows)]
fn scan_registry_jdks(candidates: &mut Vec<(PathBuf, String)>) {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let roots = [
        r"SOFTWARE\JavaSoft\JDK",
        r"SOFTWARE\JavaSoft\Java Runtime Environment",
        r"SOFTWARE\Eclipse Adoptium\JDK",
        r"SOFTWARE\BellSoft\Liberica",
        r"SOFTWARE\Azul Systems\Zulu",
        r"SOFTWARE\Microsoft\JDK",
    ];

    for root in roots {
        let Ok(base) = hklm.open_subkey(root) else {
            continue;
        };
        for name in base.enum_keys().flatten() {
            let Ok(sub) = base.open_subkey(&name) else {
                continue;
            };
            if let Ok(home) = sub.get_value::<String, _>("JavaHome") {
                push_java_home_candidate(Path::new(home.trim()), "registry", candidates);
            }
            if let Ok(hotspot_msi) = sub.open_subkey(r"hotspot\MSI") {
                if let Ok(path) = hotspot_msi.get_value::<String, _>("Path") {
                    push_java_home_candidate(Path::new(path.trim()), "registry", candidates);
                }
            }
        }
    }
}

#[cfg(not(windows))]
fn scan_registry_jdks(_candidates: &mut Vec<(PathBuf, String)>) {}

pub fn detect_installed_javas(sandbox_mc_dir: Option<&Path>) -> Vec<JavaRuntime> {
    let mut candidates: Vec<(PathBuf, String)> = Vec::new();

    // 1. Registro de Windows (JDKs concretos tienen prioridad sobre javapath)
    scan_registry_jdks(&mut candidates);

    // 2. JAVA_HOME
    if let Ok(java_home) = std::env::var("JAVA_HOME") {
        if !java_home.trim().is_empty() {
            push_java_home_candidate(Path::new(java_home.trim()), "env", &mut candidates);
        }
    }

    // 3. Directorios estándar en Windows + runtime dentro del sandbox
    let mut search_roots: Vec<(PathBuf, &str)> = vec![
        (PathBuf::from(r"C:\Program Files\Java"), "standard-dir"),
        (PathBuf::from(r"C:\Program Files\Eclipse Adoptium"), "standard-dir"),
        (PathBuf::from(r"C:\Program Files\Zulu"), "standard-dir"),
        (PathBuf::from(r"C:\Program Files\Microsoft"), "standard-dir"),
        (PathBuf::from(r"C:\Program Files\BellSoft"), "standard-dir"),
        (PathBuf::from(r"C:\Program Files (x86)\Java"), "standard-dir"),
    ];
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        search_roots.push((PathBuf::from(local_app).join("Programs").join("Eclipse Adoptium"), "standard-dir"));
    }
    if let Some(mc_dir) = sandbox_mc_dir {
        search_roots.push((mc_dir.join("runtime"), "sandbox-runtime"));
    }

    for (root, source) in search_roots {
        let Ok(entries) = std::fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                push_java_home_candidate(&path, source, &mut candidates);
                // Algunos runtimes (como runtimes Mojang) usan subdirectorio Windows-x64/bin
                if let Ok(sub_entries) = std::fs::read_dir(&path) {
                    for sub in sub_entries.flatten() {
                        if sub.path().is_dir() {
                            push_java_home_candidate(&sub.path(), source, &mut candidates);
                            let nested = sub.path().join("windows-x64");
                            push_java_home_candidate(&nested, source, &mut candidates);
                        }
                    }
                }
            }
        }
    }

    // 4. PATH del sistema (incluyendo Oracle javapath como respaldo)
    if let Ok(path_env) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_env) {
            let java_exe = dir.join("java.exe");
            if java_exe.is_file() {
                candidates.push((java_exe, "path".to_string()));
            }
        }
    }

    let mut seen_paths = HashSet::new();
    let mut results: Vec<JavaRuntime> = Vec::new();

    for (exe, source) in candidates {
        let canonical = std::fs::canonicalize(&exe)
            .unwrap_or_else(|_| exe.clone())
            .to_string_lossy()
            .to_lowercase();
        if !seen_paths.insert(canonical) {
            continue;
        }
        if let Some(runtime) = probe_java_binary(&exe, &source) {
            // Si ya tenemos el mismo (major, versionString, vendor, arch) desde registry/standard-dir,
            // evitar duplicar wrappers como Common Files\Oracle\Java\javapath\java.exe.
            let already_same_runtime = source == "path"
                && results.iter().any(|r| {
                    r.major_version == runtime.major_version
                        && r.version_string == runtime.version_string
                        && r.arch == runtime.arch
                });
            if !already_same_runtime {
                results.push(runtime);
            }
        }
    }

    results.sort_by(|a, b| {
        b.major_version
            .cmp(&a.major_version)
            .then_with(|| (b.arch == "x86_64").cmp(&(a.arch == "x86_64")))
            .then_with(|| a.console_path.cmp(&b.console_path))
    });
    results
}

pub fn check_java_compatibility(
    required_major: u32,
    runtimes: &[JavaRuntime],
) -> JavaCompatibilityReport {
    if runtimes.is_empty() {
        return JavaCompatibilityReport {
            required_major,
            compatible: false,
            selected: None,
            message: format!(
                "No se detectó ningún Java instalado. Esta versión requiere Java {required_major} (la descarga automática entra en Fase 1B)."
            ),
        };
    }

    // 1. Coincidencia exacta (preferida, 64-bit primero)
    if let Some(exact) = runtimes
        .iter()
        .find(|r| r.major_version == required_major && r.arch == "x86_64")
        .or_else(|| runtimes.iter().find(|r| r.major_version == required_major))
    {
        return JavaCompatibilityReport {
            required_major,
            compatible: true,
            selected: Some(exact.clone()),
            message: format!(
                "Compatible: {} ({}) en {}",
                exact.vendor, exact.version_string, exact.console_path
            ),
        };
    }

    // 2. Para versiones modernas (17 <= req <= 21), Java 21 es retrocompatible en Vanilla
    if (17..=21).contains(&required_major) {
        if let Some(newer_lts) = runtimes
            .iter()
            .filter(|r| r.major_version >= required_major && r.major_version <= 21)
            .min_by_key(|r| r.major_version)
        {
            return JavaCompatibilityReport {
                required_major,
                compatible: true,
                selected: Some(newer_lts.clone()),
                message: format!(
                    "Compatible (Java {} detectado para requisito {}): {}",
                    newer_lts.major_version, required_major, newer_lts.console_path
                ),
            };
        }
    }

    let highest = runtimes.first().map(|r| r.major_version).unwrap_or(0);
    JavaCompatibilityReport {
        required_major,
        compatible: false,
        selected: None,
        message: format!(
            "Java incompatible: esta versión requiere Java {required_major}, pero la versión detectada es Java {highest}. En Fase 1A no se descarga Java automáticamente."
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_legacy_and_modern_java_versions() {
        let legacy = "java version \"1.8.0_402\"\nJava(TM) SE Runtime Environment\nJava HotSpot(TM) 64-Bit Server VM";
        let (maj, ver, vendor, arch) = parse_java_version_output(legacy).unwrap();
        assert_eq!(maj, 8);
        assert_eq!(ver, "1.8.0_402");
        assert_eq!(vendor, "Oracle Java HotSpot");
        assert_eq!(arch, "x86_64");

        let modern = "openjdk version \"21.0.12.1\" 2026-08-18 LTS\nOpenJDK Runtime Environment Temurin-21.0.12+1\nOpenJDK 64-Bit Server VM";
        let (maj2, ver2, vendor2, arch2) = parse_java_version_output(modern).unwrap();
        assert_eq!(maj2, 21);
        assert_eq!(ver2, "21.0.12.1");
        assert_eq!(vendor2, "Eclipse Temurin");
        assert_eq!(arch2, "x86_64");
    }

    #[test]
    fn compatibility_checks_major_version_bounds() {
        let j21 = JavaRuntime {
            path: "C:/Program Files/Java/jdk-21.0.12.1/bin/javaw.exe".into(),
            console_path: "C:/Program Files/Java/jdk-21.0.12.1/bin/java.exe".into(),
            major_version: 21,
            version_string: "21.0.12.1".into(),
            vendor: "Oracle Java HotSpot".into(),
            arch: "x86_64".into(),
            source: "registry".into(),
        };
        let list = [j21];

        assert!(check_java_compatibility(21, &list).compatible);
        assert!(check_java_compatibility(17, &list).compatible);
        assert!(!check_java_compatibility(25, &list).compatible);
        assert!(!check_java_compatibility(8, &list).compatible);
    }
}
