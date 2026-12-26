use crate::core::stats::load_stats_file;
use crate::core::{scan_sandbox_instances, validate_instance_folder};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoLaunchInstanceEvent {
    pub folder_name: String,
}

fn strip_surrounding_quotes(raw: &str) -> &str {
    let trimmed = raw.trim();
    if trimmed.len() >= 2
        && ((trimmed.starts_with('"') && trimmed.ends_with('"'))
            || (trimmed.starts_with('\'') && trimmed.ends_with('\'')))
    {
        &trimmed[1..trimmed.len() - 1]
    } else {
        trimmed
    }
}

/// Parsea `--launch-instance=<folder>` o `--launch-instance <folder>` igual que Electron `main.js`.
/// Valida que el valor sea un nombre de carpeta de instancia seguro dentro del sandbox.
pub fn parse_launch_instance_arg(args: &[String]) -> Result<Option<String>, String> {
    let mut i = 0usize;
    while i < args.len() {
        let arg = args[i].trim();
        if let Some(rest) = arg.strip_prefix("--launch-instance=") {
            let cleaned = strip_surrounding_quotes(rest);
            return validate_instance_folder(cleaned).map(Some);
        }
        if arg == "--launch-instance" {
            let Some(next) = args.get(i + 1) else {
                return Err("Falta el nombre de instancia tras --launch-instance.".to_string());
            };
            let cleaned = strip_surrounding_quotes(next);
            return validate_instance_folder(cleaned).map(Some);
        }
        i += 1;
    }
    Ok(None)
}

/// Resuelve la última instancia jugada desde `stats.json` (o la primera instancia soportada del sandbox).
pub fn resolve_last_played_instance(mc_dir: &Path, data_dir: &Path) -> Option<String> {
    let instances = scan_sandbox_instances(mc_dir);
    if instances.is_empty() {
        return None;
    }
    let stats = load_stats_file(data_dir);
    for entry in &stats.history {
        let target = entry.version.trim();
        if target.is_empty() {
            continue;
        }
        if let Some(found) = instances.iter().find(|i| {
            i.folder_name.eq_ignore_ascii_case(target) || i.name.eq_ignore_ascii_case(target)
        }) {
            return Some(found.folder_name.clone());
        }
    }
    instances
        .iter()
        .find(|i| i.is_supported_phase1)
        .or_else(|| instances.first())
        .map(|i| i.folder_name.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| (*s).to_string()).collect()
    }

    #[test]
    fn parses_launch_instance_arg_variants() {
        assert_eq!(
            parse_launch_instance_arg(&args(&["nebula.exe"])).unwrap(),
            None
        );
        assert_eq!(
            parse_launch_instance_arg(&args(&["nebula.exe", "--launch-instance=Vanilla 1.21.1"]))
                .unwrap(),
            Some("Vanilla 1.21.1".to_string())
        );
        assert_eq!(
            parse_launch_instance_arg(&args(&[
                "nebula.exe",
                "--launch-instance=\"Fabric 1.21.1\""
            ]))
            .unwrap(),
            Some("Fabric 1.21.1".to_string())
        );
        assert_eq!(
            parse_launch_instance_arg(&args(&[
                "nebula.exe",
                "--launch-instance",
                "'NeoForge 1.21.1'"
            ]))
            .unwrap(),
            Some("NeoForge 1.21.1".to_string())
        );

        assert!(parse_launch_instance_arg(&args(&["nebula.exe", "--launch-instance"])).is_err());
        assert!(parse_launch_instance_arg(&args(&["nebula.exe", "--launch-instance="])).is_err());
        assert!(
            parse_launch_instance_arg(&args(&["nebula.exe", "--launch-instance=../evil"]))
                .is_err()
        );
        assert!(
            parse_launch_instance_arg(&args(&["nebula.exe", "--launch-instance", "a/b"]))
                .is_err()
        );
        assert!(
            parse_launch_instance_arg(&args(&["nebula.exe", "--launch-instance=C:\\evil"]))
                .is_err()
        );
    }
}
