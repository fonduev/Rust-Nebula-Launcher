use crate::core::http::{build_http_client, compute_sha1_bytes, download_verified_file};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use tokio::fs;

pub const VERSION_MANIFEST_V2_URL: &str =
    "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteVersionSummary {
    pub id: String,
    pub version_type: String,
    pub url: String,
    pub release_time: String,
    pub sha1: String,
    pub installed_locally: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionManifestOverview {
    pub latest_release: String,
    pub latest_snapshot: String,
    pub source: String, // "remote" | "cache"
    pub versions: Vec<RemoteVersionSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalVersionSummary {
    pub id: String,
    pub version_type: String,
    pub release_time: String,
    pub main_class: String,
    pub java_major_version: u32,
    pub is_vanilla: bool,
    pub client_jar_exists: bool,
    pub inherits_from: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawManifestV2 {
    latest: RawLatest,
    versions: Vec<RawManifestVersion>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawLatest {
    release: String,
    snapshot: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawManifestVersion {
    id: String,
    #[serde(rename = "type")]
    version_type: String,
    url: String,
    release_time: String,
    sha1: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DownloadArtifact {
    pub path: Option<String>,
    pub sha1: Option<String>,
    pub size: Option<u64>,
    #[serde(default)]
    pub url: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LibraryDownloads {
    pub artifact: Option<DownloadArtifact>,
    pub classifiers: Option<HashMap<String, DownloadArtifact>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LibraryExtract {
    #[serde(default)]
    pub exclude: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RuleOs {
    pub name: Option<String>,
    pub arch: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MojangRule {
    pub action: String,
    pub os: Option<RuleOs>,
    pub features: Option<HashMap<String, bool>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VersionLibrary {
    pub name: String,
    pub downloads: Option<LibraryDownloads>,
    pub url: Option<String>,
    pub sha1: Option<String>,
    pub size: Option<u64>,
    pub rules: Option<Vec<MojangRule>>,
    pub natives: Option<HashMap<String, String>>,
    pub extract: Option<LibraryExtract>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AssetIndexMeta {
    pub id: String,
    pub sha1: String,
    pub size: u64,
    #[serde(rename = "totalSize")]
    pub total_size: Option<u64>,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VersionDownloads {
    pub client: Option<DownloadArtifact>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LoggingClientFile {
    pub id: String,
    pub sha1: String,
    pub size: u64,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LoggingClient {
    pub argument: String,
    pub file: LoggingClientFile,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VersionLogging {
    pub client: Option<LoggingClient>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VersionJavaVersion {
    #[serde(rename = "majorVersion")]
    pub major_version: u32,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VersionArguments {
    #[serde(default)]
    pub game: Vec<Value>,
    #[serde(default)]
    pub jvm: Vec<Value>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionMetadata {
    pub id: String,
    #[serde(rename = "type")]
    pub version_type: Option<String>,
    pub release_time: Option<String>,
    pub main_class: String,
    pub assets: Option<String>,
    pub asset_index: Option<AssetIndexMeta>,
    pub downloads: Option<VersionDownloads>,
    pub java_version: Option<VersionJavaVersion>,
    pub libraries: Vec<VersionLibrary>,
    pub arguments: Option<VersionArguments>,
    pub minecraft_arguments: Option<String>,
    pub logging: Option<VersionLogging>,
    pub inherits_from: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ResolvedLibrary {
    pub name: String,
    pub jar_path: PathBuf,
    pub url: Option<String>,
    pub sha1: Option<String>,
    pub size: Option<u64>,
    pub add_to_classpath: bool,
    pub extract_natives: bool,
    pub extract_excludes: Vec<String>,
}

pub fn validate_version_id(id: &str) -> Result<(), String> {
    let trimmed = id.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains(':')
    {
        return Err(format!("ID de versión inválido: '{id}'"));
    }
    Ok(())
}

pub fn scan_local_versions(mc_dir: &Path) -> Vec<LocalVersionSummary> {
    let versions_dir = mc_dir.join("versions");
    let Ok(entries) = std::fs::read_dir(&versions_dir) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for entry in entries.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let Some(folder_id) = entry.file_name().into_string().ok() else {
            continue;
        };
        let json_path = dir.join(format!("{folder_id}.json"));
        let Ok(raw) = std::fs::read_to_string(&json_path) else {
            continue;
        };
        let Ok(meta) = serde_json::from_str::<VersionMetadata>(&raw) else {
            continue;
        };
        let jar_exists = dir.join(format!("{folder_id}.jar")).is_file();
        let is_vanilla = meta.inherits_from.is_none()
            && meta.main_class == "net.minecraft.client.main.Main";

        out.push(LocalVersionSummary {
            id: meta.id,
            version_type: meta.version_type.unwrap_or_else(|| "release".to_string()),
            release_time: meta.release_time.unwrap_or_default(),
            main_class: meta.main_class,
            java_major_version: meta.java_version.map(|j| j.major_version).unwrap_or(8),
            is_vanilla,
            client_jar_exists: jar_exists,
            inherits_from: meta.inherits_from,
        });
    }

    out.sort_by(|a, b| b.release_time.cmp(&a.release_time).then_with(|| a.id.cmp(&b.id)));
    out
}

pub async fn fetch_version_manifest_v2(
    mc_dir: &Path,
    force_refresh: bool,
) -> Result<VersionManifestOverview, String> {
    let cache_path = mc_dir.join("versions").join("version_manifest_v2.json");

    let (raw_json, source) = if !force_refresh && cache_path.is_file() {
        if let Ok(cached) = fs::read_to_string(&cache_path).await {
            if serde_json::from_str::<RawManifestV2>(&cached).is_ok() {
                (cached, "cache".to_string())
            } else {
                let remote = download_manifest_json().await?;
                save_manifest_cache(&cache_path, &remote).await;
                (remote, "remote".to_string())
            }
        } else {
            let remote = download_manifest_json().await?;
            save_manifest_cache(&cache_path, &remote).await;
            (remote, "remote".to_string())
        }
    } else {
        match download_manifest_json().await {
            Ok(remote) => {
                save_manifest_cache(&cache_path, &remote).await;
                (remote, "remote".to_string())
            }
            Err(remote_err) => {
                if let Ok(cached) = fs::read_to_string(&cache_path).await {
                    (cached, "cache".to_string())
                } else {
                    return Err(remote_err);
                }
            }
        }
    };

    let parsed: RawManifestV2 = serde_json::from_str(&raw_json)
        .map_err(|e| format!("version_manifest_v2.json inválido: {e}"))?;

    let versions_dir = mc_dir.join("versions");
    let versions = parsed
        .versions
        .into_iter()
        .map(|v| {
            let local_json = versions_dir.join(&v.id).join(format!("{}.json", v.id));
            RemoteVersionSummary {
                id: v.id,
                version_type: v.version_type,
                url: v.url,
                release_time: v.release_time,
                sha1: v.sha1,
                installed_locally: local_json.is_file(),
            }
        })
        .collect();

    Ok(VersionManifestOverview {
        latest_release: parsed.latest.release,
        latest_snapshot: parsed.latest.snapshot,
        source,
        versions,
    })
}

async fn download_manifest_json() -> Result<String, String> {
    let client = build_http_client()?;
    let resp = client
        .get(VERSION_MANIFEST_V2_URL)
        .send()
        .await
        .map_err(|e| format!("No se pudo consultar version_manifest_v2: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Mojang API respondió HTTP {}", resp.status()));
    }
    resp.text()
        .await
        .map_err(|e| format!("Error leyendo version_manifest_v2: {e}"))
}

async fn save_manifest_cache(cache_path: &Path, body: &str) {
    if let Some(parent) = cache_path.parent() {
        let _ = fs::create_dir_all(parent).await;
    }
    let _ = fs::write(cache_path, body).await;
}

#[derive(Debug, Clone)]
pub struct MergedVersionResult {
    pub meta: VersionMetadata,
    pub client_jar_version_id: String,
}

fn maven_identity_key(name: &str) -> String {
    let parts: Vec<&str> = name.split(':').collect();
    if parts.len() >= 3 {
        let group = parts[0];
        let artifact = parts[1];
        let classifier = parts.get(3).copied().unwrap_or("");
        format!("{group}:{artifact}:{classifier}").to_lowercase()
    } else {
        name.to_lowercase()
    }
}

pub fn merge_version_metadata(
    parent: VersionMetadata,
    child: VersionMetadata,
    parent_client_jar_id: String,
) -> MergedVersionResult {
    let mut merged_libs = Vec::new();
    let mut seen_keys = HashSet::new();

    // Las librerías del loader hijo (Fabric/Quilt) tienen prioridad en caso de conflicto de versión
    for lib in child.libraries.into_iter().chain(parent.libraries.into_iter()) {
        let key = maven_identity_key(&lib.name);
        if seen_keys.insert(key) {
            merged_libs.push(lib);
        }
    }

    let merged_arguments = match (parent.arguments, child.arguments) {
        (Some(p_args), Some(c_args)) => {
            let mut jvm = p_args.jvm;
            jvm.extend(c_args.jvm);
            let mut game = p_args.game;
            game.extend(c_args.game);
            Some(VersionArguments { jvm, game })
        }
        (Some(p_args), None) => Some(p_args),
        (None, Some(c_args)) => Some(c_args),
        (None, None) => None,
    };

    let meta = VersionMetadata {
        id: child.id,
        version_type: child.version_type.or(parent.version_type),
        release_time: child.release_time.or(parent.release_time),
        main_class: child.main_class,
        assets: child.assets.or(parent.assets),
        asset_index: child.asset_index.or(parent.asset_index),
        downloads: child.downloads.or(parent.downloads),
        java_version: child.java_version.or(parent.java_version),
        libraries: merged_libs,
        arguments: merged_arguments,
        minecraft_arguments: child.minecraft_arguments.or(parent.minecraft_arguments),
        logging: child.logging.or(parent.logging),
        inherits_from: None,
    };

    MergedVersionResult {
        meta,
        client_jar_version_id: parent_client_jar_id,
    }
}

pub async fn ensure_version_metadata(
    client: &reqwest::Client,
    mc_dir: &Path,
    version_id: &str,
) -> Result<VersionMetadata, String> {
    ensure_version_metadata_with_mode(client, mc_dir, version_id, false).await
}

pub async fn ensure_version_metadata_with_mode(
    client: &reqwest::Client,
    mc_dir: &Path,
    version_id: &str,
    offline_mode: bool,
) -> Result<VersionMetadata, String> {
    validate_version_id(version_id)?;
    let local_path = mc_dir
        .join("versions")
        .join(version_id)
        .join(format!("{version_id}.json"));

    if offline_mode {
        if local_path.is_file() {
            if let Ok(raw) = fs::read_to_string(&local_path).await {
                if let Ok(meta) = serde_json::from_str::<VersionMetadata>(&raw) {
                    return Ok(meta);
                }
            }
        }
        return Err(format!(
            "Modo sin conexión activo: falta en caché la versión '{version_id}'. Conéctate una vez para prepararla."
        ));
    }

    let manifest_res = fetch_version_manifest_v2(mc_dir, false).await;
    let manifest_entry = manifest_res
        .as_ref()
        .ok()
        .and_then(|m| m.versions.iter().find(|v| v.id == version_id).cloned());

    if local_path.is_file() {
        let sha1_matches = match (
            &manifest_entry,
            crate::core::http::file_matches_expected(
                &local_path,
                manifest_entry.as_ref().map(|e| e.sha1.as_str()),
                None,
            )
            .await,
        ) {
            (Some(_), None) => false,
            _ => true,
        };

        if sha1_matches {
            if let Ok(raw) = fs::read_to_string(&local_path).await {
                if let Ok(meta) = serde_json::from_str::<VersionMetadata>(&raw) {
                    return Ok(meta);
                }
            }
        }
    }

    let entry = match manifest_entry {
        Some(e) => e,
        None => {
            let manifest = manifest_res?;
            manifest
                .versions
                .into_iter()
                .find(|v| v.id == version_id)
                .ok_or_else(|| {
                    format!("Versión '{version_id}' no encontrada en sandbox ni en version_manifest_v2.")
                })?
        }
    };

    let (_, _) = download_verified_file(
        client,
        &entry.url,
        &local_path,
        Some(&entry.sha1),
        None,
    )
    .await?;

    let raw = fs::read_to_string(&local_path)
        .await
        .map_err(|e| format!("Error leyendo {}: {e}", local_path.display()))?;
    serde_json::from_str::<VersionMetadata>(&raw)
        .map_err(|e| format!("JSON de versión '{version_id}' inválido: {e}"))
}

pub async fn ensure_version_chain_merged(
    client: &reqwest::Client,
    mc_dir: &Path,
    version_id: &str,
) -> Result<MergedVersionResult, String> {
    ensure_version_chain_merged_with_mode(client, mc_dir, version_id, false).await
}

pub async fn ensure_version_chain_merged_with_mode(
    client: &reqwest::Client,
    mc_dir: &Path,
    version_id: &str,
    offline_mode: bool,
) -> Result<MergedVersionResult, String> {
    let mut chain = Vec::new();
    let mut current_id = version_id.to_string();
    let mut visited = HashSet::new();

    loop {
        if !visited.insert(current_id.clone()) {
            return Err(format!("Ciclo inheritsFrom detectado en '{current_id}'."));
        }
        let meta =
            ensure_version_metadata_with_mode(client, mc_dir, &current_id, offline_mode).await?;
        let next = meta.inherits_from.clone();
        chain.push(meta);
        match next {
            Some(parent_id) => current_id = parent_id,
            None => break,
        }
    }

    let base = chain
        .pop()
        .ok_or_else(|| "Cadena de versión vacía.".to_string())?;
    let base_jar_id = base.id.clone();
    let mut merged = MergedVersionResult {
        meta: base,
        client_jar_version_id: base_jar_id,
    };

    while let Some(child) = chain.pop() {
        let client_id = merged.client_jar_version_id.clone();
        merged = merge_version_metadata(merged.meta, child, client_id);
    }

    Ok(merged)
}

pub fn evaluate_rules(
    rules: Option<&Vec<MojangRule>>,
    features: &HashMap<String, bool>,
) -> bool {
    let Some(rules) = rules else {
        return true;
    };
    if rules.is_empty() {
        return true;
    }

    let mut allowed = false;
    for rule in rules {
        if rule_matches(rule, features) {
            allowed = rule.action == "allow";
        }
    }
    allowed
}

fn rule_matches(rule: &MojangRule, features: &HashMap<String, bool>) -> bool {
    if let Some(os) = &rule.os {
        if let Some(name) = &os.name {
            if name != std::env::consts::OS {
                return false;
            }
        }
        if let Some(arch) = &os.arch {
            let current_is_x64 = cfg!(target_arch = "x86_64");
            let matches_arch = if current_is_x64 {
                arch == "x86_64" || arch == "amd64"
            } else {
                arch == "x86"
            };
            if !matches_arch {
                return false;
            }
        }
        if let Some(ver) = &os.version {
            #[cfg(target_os = "linux")]
            {
                let kernel = sysinfo::System::kernel_version().unwrap_or_default();
                if !regex::Regex::new(ver).is_ok_and(|re| re.is_match(&kernel)) {
                    return false;
                }
            }
            #[cfg(windows)]
            // Reglas de Mojang suelen usar "^10\\." para Windows 10/11
            if ver.contains("10") && ver.starts_with('^') {
                // Windows 10/11 cumple >= 10
            } else if ver.contains("max") {
                return false;
            }
        }
    }

    if let Some(rule_features) = &rule.features {
        for (k, expected_val) in rule_features {
            let actual = features.get(k).copied().unwrap_or(false);
            if actual != *expected_val {
                return false;
            }
        }
    }

    true
}

fn incompatible_native(name_or_path: &str) -> bool {
    let lower = name_or_path.to_ascii_lowercase();
    let Some((_, classifier)) = lower.rsplit_once("natives-") else { return false };
    let classifier = classifier.trim_end_matches(".jar");
    let os = std::env::consts::OS;
    if classifier == os || classifier == format!("{os}-64")
        || classifier == format!("{os}-x86_64") || classifier == format!("{os}-x64") {
        return false;
    }
    ["windows", "linux", "macos", "osx", "freebsd"]
        .iter().any(|platform| classifier.starts_with(*platform))
}

fn maven_coords_to_rel_path(name: &str) -> Option<String> {
    let parts: Vec<&str> = name.split(':').collect();
    if parts.len() < 3 {
        return None;
    }
    let group_path = parts[0].replace('.', "/");
    let artifact = parts[1];
    let version = parts[2];
    let classifier = parts.get(3).copied().unwrap_or("");
    let filename = if classifier.is_empty() {
        format!("{artifact}-{version}.jar")
    } else {
        format!("{artifact}-{version}-{classifier}.jar")
    };
    Some(format!("{group_path}/{artifact}/{version}/{filename}"))
}

pub fn resolve_libraries(
    mc_dir: &Path,
    meta: &VersionMetadata,
) -> Vec<ResolvedLibrary> {
    let empty_features = HashMap::new();
    let libraries_dir = mc_dir.join("libraries");
    let mut resolved = Vec::new();
    let mut seen_paths = HashSet::new();

    for lib in &meta.libraries {
        if !evaluate_rules(lib.rules.as_ref(), &empty_features) {
            continue;
        }

        if cfg!(target_arch = "x86_64") && incompatible_native(&lib.name) {
            continue;
        }

        let extract_excludes = lib
            .extract
            .as_ref()
            .map(|e| e.exclude.clone())
            .unwrap_or_default();
        let has_extract = lib.extract.is_some() && lib.natives.is_none();

        // 1. Artifact principal (incluye LWJGL 3.3+ `-natives-windows` en versiones 1.19+)
        if let Some(artifact) = lib.downloads.as_ref().and_then(|d| d.artifact.as_ref()) {
            let rel_path = artifact
                .path
                .clone()
                .or_else(|| maven_coords_to_rel_path(&lib.name));

            if let Some(rel) = rel_path {
                if !(cfg!(target_arch = "x86_64") && incompatible_native(&rel)) {
                    let full_path = libraries_dir.join(rel.replace('/', std::path::MAIN_SEPARATOR_STR));
                    if seen_paths.insert(full_path.clone()) {
                        let clean_url = artifact.url.trim();
                        resolved.push(ResolvedLibrary {
                            name: lib.name.clone(),
                            jar_path: full_path,
                            url: if clean_url.is_empty() {
                                None
                            } else {
                                Some(clean_url.to_string())
                            },
                            sha1: artifact.sha1.clone(),
                            size: artifact.size,
                            add_to_classpath: true,
                            extract_natives: has_extract,
                            extract_excludes: extract_excludes.clone(),
                        });
                    }
                }
            }
        } else if lib.downloads.is_none() {
            if let Some(rel) = maven_coords_to_rel_path(&lib.name) {
                let full_path = libraries_dir.join(rel.replace('/', std::path::MAIN_SEPARATOR_STR));
                if seen_paths.insert(full_path.clone()) {
                    let base = lib
                        .url
                        .as_deref()
                        .unwrap_or("https://libraries.minecraft.net/");
                    let url = format!("{}{}", base.trim_end_matches('/'), format!("/{rel}"));
                    resolved.push(ResolvedLibrary {
                        name: lib.name.clone(),
                        jar_path: full_path,
                        url: Some(url),
                        sha1: lib.sha1.clone(),
                        size: lib.size,
                        add_to_classpath: true,
                        extract_natives: has_extract,
                        extract_excludes: extract_excludes.clone(),
                    });
                }
            }
        }

        // 2. Classifiers nativos heredados (versiones < 1.19 con `natives: { "windows": "natives-windows" }`)
        if let (Some(natives_map), Some(classifiers)) = (
            lib.natives.as_ref(),
            lib.downloads.as_ref().and_then(|d| d.classifiers.as_ref()),
        ) {
            if let Some(raw_key) = natives_map.get(std::env::consts::OS) {
                let arch_num = if cfg!(target_arch = "x86_64") {
                    "64"
                } else {
                    "32"
                };
                let key = raw_key.replace("${arch}", arch_num);
                if let Some(native_art) = classifiers.get(&key) {
                    if let Some(rel) = native_art.path.as_ref() {
                        let full_path =
                            libraries_dir.join(rel.replace('/', std::path::MAIN_SEPARATOR_STR));
                        if seen_paths.insert(full_path.clone()) {
                            resolved.push(ResolvedLibrary {
                                name: format!("{}:{key}", lib.name),
                                jar_path: full_path,
                                url: Some(native_art.url.clone()),
                                sha1: native_art.sha1.clone(),
                                size: native_art.size,
                                add_to_classpath: false,
                                extract_natives: true,
                                extract_excludes: if extract_excludes.is_empty() {
                                    vec!["META-INF/".to_string()]
                                } else {
                                    extract_excludes
                                },
                            });
                        }
                    }
                }
            }
        }
    }

    resolved
}

pub fn expand_argument_values(
    items: &[Value],
    features: &HashMap<String, bool>,
    vars: &HashMap<String, String>,
) -> Vec<String> {
    let mut out = Vec::new();
    for item in items {
        match item {
            Value::String(s) => out.push(substitute_vars(s, vars)),
            Value::Object(obj) => {
                let rules_val = obj.get("rules").cloned();
                let parsed_rules: Option<Vec<MojangRule>> =
                    rules_val.and_then(|v| serde_json::from_value(v).ok());
                if !evaluate_rules(parsed_rules.as_ref(), features) {
                    continue;
                }
                if let Some(val) = obj.get("value") {
                    match val {
                        Value::String(s) => out.push(substitute_vars(s, vars)),
                        Value::Array(arr) => {
                            for entry in arr {
                                if let Some(s) = entry.as_str() {
                                    out.push(substitute_vars(s, vars));
                                }
                            }
                        }
                        _ => {}
                    }
                }
            }
            _ => {}
        }
    }
    out
}

pub fn substitute_vars(input: &str, vars: &HashMap<String, String>) -> String {
    let mut result = input.to_string();
    for (k, v) in vars {
        let placeholder = format!("${{{k}}}");
        if result.contains(&placeholder) {
            result = result.replace(&placeholder, v);
        }
    }
    result
}

pub fn sha1_for_asset_check(bytes: &[u8]) -> String {
    compute_sha1_bytes(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_version_id_blocks_traversal() {
        assert!(validate_version_id("1.21.1").is_ok());
        assert!(validate_version_id("26.4-pre-3").is_ok());
        assert!(validate_version_id("../1.21.1").is_err());
        assert!(validate_version_id("1.21/1").is_err());
        assert!(validate_version_id("").is_err());
    }

    #[test]
    fn resolves_host_x64_libraries_and_skips_arm64_and_x86_natives() {
        let json = r#"{
            "id": "1.21.1",
            "mainClass": "net.minecraft.client.main.Main",
            "libraries": [
                {
                    "name": "org.lwjgl:lwjgl:3.3.3",
                    "downloads": {"artifact": {"path": "org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3.jar", "sha1": "aaa", "size": 10, "url": "https://example.com/1"}}
                },
                {
                    "name": "org.lwjgl:lwjgl:3.3.3:natives-windows",
                    "rules": [{"action": "allow", "os": {"name": "windows"}}],
                    "downloads": {"artifact": {"path": "org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows.jar", "sha1": "bbb", "size": 10, "url": "https://example.com/2"}}
                },
                {
                    "name": "org.lwjgl:lwjgl:3.3.3:natives-windows-arm64",
                    "rules": [{"action": "allow", "os": {"name": "windows"}}],
                    "downloads": {"artifact": {"path": "org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows-arm64.jar", "sha1": "ccc", "size": 10, "url": "https://example.com/3"}}
                },
                {
                    "name": "org.lwjgl:lwjgl:3.3.3:natives-windows-x86",
                    "rules": [{"action": "allow", "os": {"name": "windows"}}],
                    "downloads": {"artifact": {"path": "org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows-x86.jar", "sha1": "ddd", "size": 10, "url": "https://example.com/4"}}
                },
                {
                    "name": "ca.weblite:java-objc-bridge:1.1",
                    "rules": [{"action": "allow", "os": {"name": "osx"}}],
                    "downloads": {"artifact": {"path": "ca/weblite/java-objc-bridge/1.1/java-objc-bridge-1.1.jar", "sha1": "eee", "size": 10, "url": "https://example.com/5"}}
                }
            ]
        }"#;
        let json = json.replace("windows", std::env::consts::OS);
        let meta: VersionMetadata = serde_json::from_str(&json).unwrap();
        let libs = resolve_libraries(Path::new("C:/NebulaSandbox"), &meta);
        let names: Vec<&str> = libs.iter().map(|l| l.name.as_str()).collect();
        assert_eq!(
            names,
            vec!["org.lwjgl:lwjgl:3.3.3", &format!("org.lwjgl:lwjgl:3.3.3:natives-{}", std::env::consts::OS)]
        );
    }

    #[test]
    fn legacy_classifier_matches_host_and_is_extracted_separately() {
        let meta: VersionMetadata = serde_json::from_value(serde_json::json!({
            "id":"1.12.2", "mainClass":"Main",
            "libraries":[{
                "name":"org.lwjgl:lwjgl-platform:2.9.4",
                "natives":{"linux":"natives-linux-${arch}","windows":"natives-windows"},
                "downloads":{"classifiers":{
                    "natives-linux-64":{"url":"https://example.com/l","path":"linux.jar"},
                    "natives-windows":{"url":"https://example.com/w","path":"windows.jar"}
                }}
            }]
        })).unwrap();
        let libs = resolve_libraries(Path::new("mc"), &meta);
        assert_eq!(libs.len(), 1);
        assert!(libs[0].jar_path.ends_with(format!("{}.jar", std::env::consts::OS)));
        assert!(libs[0].extract_natives && !libs[0].add_to_classpath);
        assert!(incompatible_native(if cfg!(windows) {"natives-linux"} else {"natives-windows"}));
    }

    #[test]
    fn expands_arguments_and_rules_correctly() {
        let mut features = HashMap::new();
        features.insert("has_custom_resolution".to_string(), true);

        let mut vars = HashMap::new();
        vars.insert("auth_player_name".to_string(), "Steve".to_string());
        vars.insert("resolution_width".to_string(), "1280".to_string());
        vars.insert("resolution_height".to_string(), "720".to_string());

        let args = vec![
            Value::String("--username".to_string()),
            Value::String("${auth_player_name}".to_string()),
            serde_json::json!({
                "rules": [{"action": "allow", "features": {"is_demo_user": true}}],
                "value": "--demo"
            }),
            serde_json::json!({
                "rules": [{"action": "allow", "features": {"has_custom_resolution": true}}],
                "value": ["--width", "${resolution_width}", "--height", "${resolution_height}"]
            }),
        ];

        let expanded = expand_argument_values(&args, &features, &vars);
        assert_eq!(
            expanded,
            vec!["--username", "Steve", "--width", "1280", "--height", "720"]
        );
    }

    #[test]
    fn merges_fabric_child_with_vanilla_parent_keeping_child_libs_priority() {
        let parent_json = r#"{
            "id": "1.21.11",
            "mainClass": "net.minecraft.client.main.Main",
            "javaVersion": {"majorVersion": 21},
            "arguments": {
                "jvm": ["-cp", "${classpath}"],
                "game": ["--username", "${auth_player_name}"]
            },
            "libraries": [
                {"name": "org.ow2.asm:asm:9.6", "url": "https://libraries.minecraft.net/"},
                {"name": "org.lwjgl:lwjgl:3.3.3", "url": "https://libraries.minecraft.net/"}
            ]
        }"#;
        let child_json = r#"{
            "id": "fabric-loader-0.19.3-1.21.11",
            "inheritsFrom": "1.21.11",
            "mainClass": "net.fabricmc.loader.impl.launch.knot.KnotClient",
            "arguments": {
                "jvm": ["-DFabricMcEmu= net.minecraft.client.main.Main "],
                "game": ["--userProperties", "${user_properties}"]
            },
            "libraries": [
                {"name": "org.ow2.asm:asm:9.10.1", "sha1": "ada2141c0cc52ee8f5c48cd5fa4ce0e794f22236", "size": 126151, "url": "https://maven.fabricmc.net/"},
                {"name": "net.fabricmc:fabric-loader:0.19.3", "url": "https://maven.fabricmc.net/"}
            ]
        }"#;

        let parent: VersionMetadata = serde_json::from_str(parent_json).unwrap();
        let child: VersionMetadata = serde_json::from_str(child_json).unwrap();
        let merged = merge_version_metadata(parent, child, "1.21.11".to_string());

        assert_eq!(merged.client_jar_version_id, "1.21.11");
        assert_eq!(
            merged.meta.main_class,
            "net.fabricmc.loader.impl.launch.knot.KnotClient"
        );
        let libs = resolve_libraries(Path::new("C:/NebulaSandbox"), &merged.meta);
        let names: Vec<&str> = libs.iter().map(|l| l.name.as_str()).collect();
        assert_eq!(
            names,
            vec![
                "org.ow2.asm:asm:9.10.1",
                "net.fabricmc:fabric-loader:0.19.3",
                "org.lwjgl:lwjgl:3.3.3"
            ]
        );
        assert_eq!(
            libs[0].sha1.as_deref(),
            Some("ada2141c0cc52ee8f5c48cd5fa4ce0e794f22236")
        );
    }
}
