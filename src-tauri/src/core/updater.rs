use crate::core::http::build_http_client;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

pub const GITHUB_LATEST_RELEASE_URL: &str =
    "https://api.github.com/repos/fonduev/Rust-Nebula-Launcher/releases/latest";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateManifest {
    pub version: String,
    #[serde(default = "default_channel")]
    pub channel: String,
    #[serde(default)]
    pub published_at: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub download_url: String,
    #[serde(default)]
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
    #[serde(default)]
    digest: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct GithubRelease {
    tag_name: String,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    html_url: Option<String>,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

fn default_channel() -> String {
    "stable".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub channel: String,
    pub published_at: String,
    pub notes: String,
    pub download_url: String,
    pub sha256: Option<String>,
    pub is_mock_source: bool,
    pub source_label: String,
}

/// Parsea una versión semver simple `MAJOR.MINOR.PATCH` (admite prefijo `v` y sufijo `-...`).
pub fn parse_semver(raw: &str) -> Result<(u64, u64, u64), String> {
    let trimmed = raw.trim();
    let no_prefix = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed);
    let core = no_prefix.split('-').next().unwrap_or(no_prefix);
    let core = core.split('+').next().unwrap_or(core);
    let parts: Vec<&str> = core.split('.').collect();
    if parts.len() != 3 {
        return Err(format!("Versión semver inválida: '{raw}'"));
    }
    let major = parts[0]
        .parse::<u64>()
        .map_err(|_| format!("Major inválido en '{raw}'"))?;
    let minor = parts[1]
        .parse::<u64>()
        .map_err(|_| format!("Minor inválido en '{raw}'"))?;
    let patch = parts[2]
        .parse::<u64>()
        .map_err(|_| format!("Patch inválido en '{raw}'"))?;
    Ok((major, minor, patch))
}

pub fn is_newer_version(current: &str, candidate: &str) -> Result<bool, String> {
    let cur = parse_semver(current)?;
    let cand = parse_semver(candidate)?;
    Ok(cand > cur)
}

pub fn evaluate_update_manifest(
    current_version: &str,
    raw_json: &str,
    is_mock_source: bool,
    source_label: String,
) -> Result<UpdateCheckResult, String> {
    let manifest: UpdateManifest =
        serde_json::from_str(raw_json).map_err(|e| format!("update.json inválido: {e}"))?;
    let update_available = is_newer_version(current_version, &manifest.version)?;
    if !manifest.download_url.is_empty() && !manifest.download_url.starts_with("https://") {
        return Err("La URL de actualización debe usar https://.".to_string());
    }
    Ok(UpdateCheckResult {
        current_version: current_version.to_string(),
        latest_version: manifest.version,
        update_available,
        channel: manifest.channel,
        published_at: manifest.published_at,
        notes: manifest.notes,
        download_url: manifest.download_url,
        sha256: manifest.sha256,
        is_mock_source,
        source_label,
    })
}

pub fn parse_github_release_json(
    current_version: &str,
    raw_json: &str,
) -> Result<UpdateCheckResult, String> {
    let rel: GithubRelease = serde_json::from_str(raw_json)
        .map_err(|e| format!("Respuesta inválida de GitHub Releases API: {e}"))?;
    let latest_clean = rel
        .tag_name
        .trim()
        .strip_prefix('v')
        .or_else(|| rel.tag_name.trim().strip_prefix('V'))
        .unwrap_or(rel.tag_name.trim())
        .to_string();
    let update_available = is_newer_version(current_version, &rel.tag_name)?;

    #[cfg(target_os = "linux")]
    let preferred_asset = rel.assets.iter().find(|a| a.name.ends_with(".AppImage"));
    #[cfg(windows)]
    let preferred_asset = rel
        .assets
        .iter()
        .find(|a| a.name.to_ascii_lowercase().ends_with("-setup.exe"))
        .or_else(|| {
            rel.assets
                .iter()
                .find(|a| a.name.to_ascii_lowercase().ends_with(".exe"))
        });

    let download_url = preferred_asset
        .map(|a| a.browser_download_url.clone())
        .or_else(|| rel.html_url.clone())
        .unwrap_or_default();
    if !download_url.is_empty() && !download_url.starts_with("https://") {
        return Err("La URL de descarga de GitHub Release debe usar https://.".to_string());
    }

    let sha256 = preferred_asset
        .and_then(|a| a.digest.as_deref())
        .map(|d| d.strip_prefix("sha256:").unwrap_or(d).to_string());

    Ok(UpdateCheckResult {
        current_version: current_version.to_string(),
        latest_version: latest_clean,
        update_available,
        channel: if rel.prerelease {
            "prerelease".to_string()
        } else {
            "stable".to_string()
        },
        published_at: rel.published_at.unwrap_or_default(),
        notes: rel
            .body
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Release publicada en GitHub.".to_string()),
        download_url,
        sha256,
        is_mock_source: false,
        source_label: GITHUB_LATEST_RELEASE_URL.to_string(),
    })
}

/// Comprueba actualizaciones contra `<data_dir>/update.json` (si existe como override local)
/// o directamente contra GitHub Releases (`releases/latest`) con verificación TLS estricta.
pub async fn check_for_updates(
    data_dir: &Path,
    current_version: &str,
) -> Result<UpdateCheckResult, String> {
    let local_manifest = data_dir.join("update.json");
    if local_manifest.is_file() {
        let raw = fs::read_to_string(&local_manifest)
            .map_err(|e| format!("Error leyendo {}: {e}", local_manifest.display()))?;
        return evaluate_update_manifest(
            current_version,
            &raw,
            true,
            local_manifest.to_string_lossy().replace('\\', "/"),
        );
    }

    let client = build_http_client()?;
    let resp = client
        .get(GITHUB_LATEST_RELEASE_URL)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(|e| format!("Error consultando GitHub Releases: {e}"))?;

    let status = resp.status();
    if status.as_u16() == 404 {
        return Err(
            "No hay ninguna release publicada todavía en GitHub (HTTP 404).".to_string(),
        );
    }
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("GitHub Releases API respondió HTTP {status}: {body}"));
    }

    let body = resp
        .text()
        .await
        .map_err(|e| format!("Error leyendo cuerpo de GitHub Releases API: {e}"))?;
    parse_github_release_json(current_version, &body)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_tmp(name: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("nebula_updater_{name}_{nanos}"))
    }

    #[test]
    fn compares_semver_versions_correctly() {
        assert!(is_newer_version("0.1.0", "0.2.0").unwrap());
        assert!(is_newer_version("0.1.0", "v0.1.1").unwrap());
        assert!(is_newer_version("0.2.0", "0.10.0").unwrap());
        assert!(is_newer_version("0.9.9", "1.0.0").unwrap());
        assert!(!is_newer_version("0.1.0", "0.1.0").unwrap());
        assert!(!is_newer_version("0.2.0", "0.1.9").unwrap());
        assert!(is_newer_version("0.1.0", "abc").is_err());
        assert!(is_newer_version("0.1.0", "1.2").is_err());
    }

    #[test]
    fn parses_github_latest_release_json() {
        let sample = r#"{
            "tag_name": "v0.2.0",
            "prerelease": false,
            "published_at": "2026-12-26T21:00:00Z",
            "body": "Notas de release de prueba",
            "html_url": "https://github.com/fonduev/Rust-Nebula-Launcher/releases/tag/v0.2.0",
            "assets": [
                {
                    "name": "Nebula_amd64.AppImage",
                    "browser_download_url": "https://example.com/Nebula_amd64.AppImage",
                    "digest": "sha256:abcdef123456"
                },
                {
                    "name": "Nebula Launcher_0.2.0_x64-setup.exe",
                    "browser_download_url": "https://github.com/fonduev/Rust-Nebula-Launcher/releases/download/v0.2.0/Nebula.Launcher_0.2.0_x64-setup.exe",
                    "digest": "sha256:abcdef123456"
                }
            ]
        }"#;
        let res = parse_github_release_json("0.1.0", sample).unwrap();
        assert_eq!(res.latest_version, "0.2.0");
        assert!(res.update_available);
        assert_eq!(res.channel, "stable");
        assert_eq!(res.sha256.as_deref(), Some("abcdef123456"));
        assert!(!res.is_mock_source);
        assert!(res.download_url.ends_with(if cfg!(windows) { "_x64-setup.exe" } else { ".AppImage" }));

        let same = parse_github_release_json("0.2.0", sample).unwrap();
        assert!(!same.update_available);
    }

    #[tokio::test]
    async fn local_update_json_override_and_https_check() {
        let dir = unique_tmp("manifest");
        fs::create_dir_all(&dir).unwrap();

        fs::write(
            dir.join("update.json"),
            r#"{"version":"0.1.0","channel":"stable","publishedAt":"2026-12-26","notes":"Al día","downloadUrl":"https://updates.nebula-launcher.example/v0.1.0.exe"}"#,
        )
        .unwrap();
        let same_res = check_for_updates(&dir, "0.1.0").await.unwrap();
        assert!(same_res.is_mock_source);
        assert!(!same_res.update_available);

        fs::write(
            dir.join("update.json"),
            r#"{"version":"0.3.0","downloadUrl":"http://evil.example/a.exe"}"#,
        )
        .unwrap();
        assert!(check_for_updates(&dir, "0.1.0").await.is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    #[ignore = "Prueba real de red contra GitHub Releases API"]
    async fn check_github_latest_release_live() {
        let dir = unique_tmp("gh_live");
        fs::create_dir_all(&dir).unwrap();
        let res = check_for_updates(&dir, env!("CARGO_PKG_VERSION")).await;
        let _ = fs::remove_dir_all(&dir);
        println!("GITHUB_UPDATER_LIVE={res:?}");
        res.expect("GitHub latest release check failed");
    }
}
