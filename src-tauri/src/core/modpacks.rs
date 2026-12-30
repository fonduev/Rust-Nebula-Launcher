use crate::core::http::{
    build_http_client, compute_sha1_bytes, compute_sha512_bytes, download_verified_file,
    download_verified_file_with_hashes,
};
use crate::core::loaders::ensure_loader_profile_json;
use crate::core::modrinth::{get_modrinth_project_versions, get_modrinth_version_by_id, lookup_modrinth_by_sha1};
use crate::core::zip_extract::{build_zip_bytes, read_zip_entries_bytes, ZipWriteEntry};
use crate::core::{validate_instance_folder, workshop};
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use flate2::Compression;
use futures_util::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tokio::fs;

const BYTEBIN_BASE: &str = "https://bytebin.lucko.me";
pub const MAX_SHARE_EMBEDDED_MOD_BYTES: u64 = 2 * 1024 * 1024;
pub const MAX_SHARE_EMBEDDED_TOTAL_BYTES: u64 = 4 * 1024 * 1024;
pub const MAX_SHARE_CONFIG_FILE_BYTES: u64 = 60_000;
pub const MAX_SHARE_PAYLOAD_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_SHARE_MODS: usize = 300;
pub const MAX_SHARE_CONFIGS: usize = 500;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledModEntry {
    pub filename: String,
    pub enabled: bool,
    pub size_bytes: u64,
    pub pending: bool,
    pub display_name: Option<String>,
    pub version: Option<String>,
    pub icon: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModpackImportResult {
    pub format: String, // "mrpack" | "curseforge-zip" | "nebula-share"
    pub instance_folder: String,
    pub name: String,
    pub mc_version: String,
    pub loader: String,
    pub loader_version: String,
    pub downloaded_mods: usize,
    pub extracted_overrides: usize,
    pub pending_proxy_cf_files: usize,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportInstanceZipResult {
    pub output_path: String,
    pub entries_count: usize,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareCodeResult {
    pub code: String,
    pub source: String, // "bytebin" | "inline-deflate"
    pub name: String,
    pub online_mods: usize,
    pub embedded_mods: usize,
    pub config_files: usize,
}

const ALLOWED_MRPACK_HOSTS: &[&str] = &[
    "cdn.modrinth.com",
    "cdn-raw.modrinth.com",
    "api.modrinth.com",
    "maven.modrinth.com",
];
const MAX_MRPACK_OVERRIDES_FILES: usize = 5_000;
const MAX_MRPACK_OVERRIDES_BYTES: usize = 512 * 1024 * 1024;

pub fn is_allowed_mrpack_url(raw: &str) -> bool {
    let Ok(parsed) = url::Url::parse(raw.trim()) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    let Some(host) = parsed.host_str().map(|h| h.to_ascii_lowercase()) else {
        return false;
    };
    ALLOWED_MRPACK_HOSTS.iter().any(|allowed| host == *allowed)
}

pub fn should_exclude_from_mrpack_override(rel_path: &str) -> bool {
    let norm = rel_path.replace('\\', "/").to_ascii_lowercase();
    let first = norm.split('/').next().unwrap_or("");
    matches!(
        first,
        "logs"
            | "crash-reports"
            | "screenshots"
            | "cache"
            | "webcache"
            | "webcache2"
            | "saves"
            | ".nebula-client"
            | ".nebula-pending-mods.json"
            | ".quarantine"
            | ".update-backup"
            | "accounts.json"
            | "vault"
            | "sessions"
            | "instance.json"
    ) || norm.ends_with(".log")
        || norm.ends_with(".log.gz")
        || norm.ends_with(".tmp")
        || norm.ends_with(".part")
        || norm.contains("accounts.json")
        || norm.contains("/vault/")
        || norm.contains("/sessions/")
}

#[derive(Debug, Deserialize)]
struct MrpackHashes {
    sha1: Option<String>,
    sha512: Option<String>,
}

#[derive(Debug, Deserialize)]
struct MrpackEnv {
    client: Option<String>,
}

#[derive(Debug, Deserialize)]
struct MrpackFile {
    path: String,
    hashes: Option<MrpackHashes>,
    env: Option<MrpackEnv>,
    downloads: Vec<String>,
    #[serde(default)]
    file_size: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MrpackIndex {
    name: String,
    #[serde(default)]
    summary: String,
    #[serde(default)]
    version_id: String,
    #[serde(default)]
    files: Vec<MrpackFile>,
    #[serde(default)]
    dependencies: HashMap<String, String>,
}

#[derive(Debug, Deserialize)]
struct CfMinecraft {
    version: String,
    #[serde(rename = "modLoaders", default)]
    mod_loaders: Vec<CfModLoader>,
}

#[derive(Debug, Deserialize)]
struct CfModLoader {
    id: String,
}

#[derive(Debug, Deserialize)]
struct CfManifestFile {
    #[serde(rename = "projectID")]
    project_id: u64,
    #[serde(rename = "fileID")]
    file_id: u64,
}

#[derive(Debug, Deserialize)]
struct CfManifest {
    name: String,
    #[serde(default)]
    version: String,
    #[serde(default)]
    overrides: Option<String>,
    minecraft: CfMinecraft,
    #[serde(default)]
    files: Vec<CfManifestFile>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ShareOnlineMod {
    name: String,
    url: String,
    sha1: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ShareEmbeddedMod {
    name: String,
    data: String,
    sha1: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NebulaSharePayload {
    v: u32,
    #[serde(rename = "type")]
    kind: String,
    name: String,
    mc_version: String,
    loader: String,
    loader_version: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    mods: Vec<ShareOnlineMod>,
    #[serde(default)]
    embedded_mods: Vec<ShareEmbeddedMod>,
    #[serde(default)]
    configs: HashMap<String, String>,
}

fn require_safe_relative_subpath(raw: &str) -> Result<PathBuf, String> {
    crate::core::zip_extract::validate_archive_entry_path(raw)?
        .ok_or_else(|| format!("Ruta de archivo vacía en paquete: '{raw}'"))
}

fn validate_sha1_hex(raw: &str, label: &str) -> Result<String, String> {
    let trimmed = raw.trim().to_lowercase();
    if trimmed.len() != 40 || !trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(format!("SHA-1 ausente o inválido para '{label}'."));
    }
    Ok(trimmed)
}

fn sanitize_instance_name(raw: &str, fallback: &str) -> String {
    let filtered: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.'))
        .collect();
    let trimmed = filtered.trim().trim_matches('.').to_string();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed
    }
}

fn allocate_unique_folder(mc_dir: &Path, desired: &str) -> String {
    let instances_dir = mc_dir.join("instances");
    let mut candidate = desired.to_string();
    let mut counter = 1u32;
    while instances_dir.join(&candidate).exists() {
        candidate = format!("{desired} ({counter})");
        counter += 1;
    }
    candidate
}

fn detect_mrpack_loader(deps: &HashMap<String, String>) -> (String, String, String) {
    let mc_ver = deps
        .get("minecraft")
        .cloned()
        .unwrap_or_else(|| "1.21.1".to_string());
    if let Some(v) = deps.get("fabric-loader") {
        (mc_ver, "fabric".to_string(), v.clone())
    } else if let Some(v) = deps.get("quilt-loader") {
        (mc_ver, "quilt".to_string(), v.clone())
    } else if let Some(v) = deps.get("neoforge") {
        (mc_ver, "neoforge".to_string(), v.clone())
    } else if let Some(v) = deps.get("forge") {
        (mc_ver, "forge".to_string(), v.clone())
    } else {
        (mc_ver, "vanilla".to_string(), String::new())
    }
}

pub async fn install_mrpack_bytes(
    mc_dir: &Path,
    zip_bytes: &[u8],
    custom_name: Option<&str>,
    source_project_id: Option<&str>,
    source_version_id: Option<&str>,
) -> Result<ModpackImportResult, String> {
    let entries = read_zip_entries_bytes(zip_bytes)?;
    let idx_entry = entries
        .iter()
        .find(|e| e.path == "modrinth.index.json")
        .ok_or_else(|| "El archivo .mrpack no contiene modrinth.index.json.".to_string())?;
    let index: MrpackIndex = serde_json::from_slice(&idx_entry.data)
        .map_err(|e| format!("modrinth.index.json inválido: {e}"))?;

    let (mc_version, loader, loader_version) = detect_mrpack_loader(&index.dependencies);

    // Validar estrictamente rutas, dominios permitidos, límites de overrides y hashes ANTES de crear nada
    let mut overrides_to_write: Vec<(PathBuf, Vec<u8>)> = Vec::new();
    let mut total_override_bytes = 0usize;
    for entry in &entries {
        let rel = entry
            .path
            .strip_prefix("overrides/")
            .or_else(|| entry.path.strip_prefix("client-overrides/"));
        if let Some(sub) = rel {
            if overrides_to_write.len() >= MAX_MRPACK_OVERRIDES_FILES {
                return Err("El archivo .mrpack supera el límite máximo de archivos en overrides.".to_string());
            }
            total_override_bytes = total_override_bytes.saturating_add(entry.data.len());
            if total_override_bytes > MAX_MRPACK_OVERRIDES_BYTES {
                return Err("El contenido extraído de overrides supera el límite permitido (512 MB).".to_string());
            }
            let safe = require_safe_relative_subpath(sub)?;
            overrides_to_write.push((safe, entry.data.clone()));
        }
    }

    let mut dl_tasks: Vec<(PathBuf, Vec<String>, String, Option<String>, Option<u64>)> = Vec::new();
    for f in &index.files {
        let is_client = f
            .env
            .as_ref()
            .and_then(|e| e.client.as_deref())
            .map(|c| c != "unsupported")
            .unwrap_or(true);
        if !is_client {
            continue;
        }
        let safe = require_safe_relative_subpath(&f.path)?;
        let sha1 = validate_sha1_hex(
            f.hashes.as_ref().and_then(|h| h.sha1.as_deref()).unwrap_or(""),
            &f.path,
        )?;
        let sha512 = f
            .hashes
            .as_ref()
            .and_then(|h| h.sha512.as_deref())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(|s| {
                if s.len() != 128 || !s.chars().all(|c| c.is_ascii_hexdigit()) {
                    Err(format!("SHA-512 inválido en .mrpack para '{}'.", f.path))
                } else {
                    Ok(s.to_ascii_lowercase())
                }
            })
            .transpose()?;
        if f.downloads.is_empty() {
            return Err(format!("Archivo .mrpack '{}' no define URL de descarga.", f.path));
        }
        for u in &f.downloads {
            if !is_allowed_mrpack_url(u) {
                return Err(format!(
                    "Dominio no permitido en .mrpack para '{}': {u}",
                    f.path
                ));
            }
        }
        dl_tasks.push((
            safe,
            f.downloads.clone(),
            sha1,
            sha512,
            if f.file_size > 0 { Some(f.file_size) } else { None },
        ));
    }

    let base_name = sanitize_instance_name(
        custom_name.unwrap_or(&index.name),
        "Modrinth Modpack",
    );
    let folder = allocate_unique_folder(mc_dir, &base_name);
    let inst_dir = mc_dir.join("instances").join(&folder);
    fs::create_dir_all(inst_dir.join("mods"))
        .await
        .map_err(|e| format!("Error creando instancia {}: {e}", inst_dir.display()))?;

    let mut extracted_overrides = 0usize;
    for (safe, data) in overrides_to_write {
        let dest = inst_dir.join(safe);
        if let Some(parent) = dest.parent() {
            let _ = fs::create_dir_all(parent).await;
        }
        fs::write(&dest, &data)
            .await
            .map_err(|e| format!("Error extrayendo override {}: {e}", dest.display()))?;
        extracted_overrides += 1;
    }

    let client = build_http_client()?;
    let mut warnings = Vec::new();
    let results: Vec<Result<(), String>> = stream::iter(dl_tasks.into_iter().map(
        |(safe, urls, sha1, sha512, size)| {
            let dest = inst_dir.join(safe);
            let client = client.clone();
            async move {
                let mut last_err = String::new();
                for url in &urls {
                    match download_verified_file_with_hashes(
                        &client,
                        url,
                        &dest,
                        Some(&sha1),
                        sha512.as_deref(),
                        size,
                    )
                    .await
                    {
                        Ok(_) => return Ok(()),
                        Err(e) => last_err = e,
                    }
                }
                Err(format!(
                    "No se pudo descargar {}: {}",
                    dest.file_name().and_then(|n| n.to_str()).unwrap_or("archivo"),
                    last_err
                ))
            }
        },
    ))
    .buffer_unordered(6)
    .collect()
    .await;

    let mut downloaded_mods = 0usize;
    for r in results {
        match r {
            Ok(()) => downloaded_mods += 1,
            Err(e) => warnings.push(e),
        }
    }

    if loader != "vanilla" && !loader_version.is_empty() {
        if let Err(e) = ensure_loader_profile_json(mc_dir, &loader, &mc_version, &loader_version).await {
            warnings.push(format!(
                "Loader {loader} {loader_version} pendiente de instalar al lanzar: {e}"
            ));
        }
    }

    let inst_meta = serde_json::json!({
        "name": folder,
        "folderName": folder,
        "mcVersion": mc_version,
        "loader": loader,
        "loaderVersion": loader_version,
        "description": index.summary,
        "source": "modrinth",
        "projectId": source_project_id.unwrap_or(""),
        "versionId": source_version_id.unwrap_or(""),
        "versionNumber": index.version_id,
        "totalPlaytimeMinutes": 0
    });
    fs::write(
        inst_dir.join("instance.json"),
        serde_json::to_string_pretty(&inst_meta).unwrap_or_default(),
    )
    .await
    .map_err(|e| format!("Error guardando instance.json: {e}"))?;

    Ok(ModpackImportResult {
        format: "mrpack".to_string(),
        instance_folder: folder.clone(),
        name: folder,
        mc_version,
        loader,
        loader_version,
        downloaded_mods,
        extracted_overrides,
        pending_proxy_cf_files: 0,
        warnings,
    })
}

pub async fn install_curseforge_zip_bytes(
    mc_dir: &Path,
    zip_bytes: &[u8],
    custom_name: Option<&str>,
) -> Result<ModpackImportResult, String> {
    let entries = read_zip_entries_bytes(zip_bytes)?;
    let manifest_entry = entries
        .iter()
        .find(|e| e.path == "manifest.json" || e.path.ends_with("/manifest.json"))
        .ok_or_else(|| "El ZIP no contiene manifest.json de CurseForge válido.".to_string())?;
    let manifest: CfManifest = serde_json::from_slice(&manifest_entry.data)
        .map_err(|e| format!("manifest.json de CurseForge inválido: {e}"))?;

    let mc_version = manifest.minecraft.version;
    let loader_id = manifest
        .minecraft
        .mod_loaders
        .first()
        .map(|l| l.id.clone())
        .unwrap_or_default();
    let loader_low = loader_id.to_lowercase();
    let (loader, loader_version) = if let Some(v) = loader_low.strip_prefix("fabric-") {
        ("fabric".to_string(), v.to_string())
    } else if let Some(v) = loader_low.strip_prefix("quilt-") {
        ("quilt".to_string(), v.to_string())
    } else if let Some(v) = loader_low.strip_prefix("neoforge-") {
        ("neoforge".to_string(), v.to_string())
    } else if let Some(v) = loader_low.strip_prefix("forge-") {
        ("forge".to_string(), v.to_string())
    } else {
        ("vanilla".to_string(), String::new())
    };

    let base_name = sanitize_instance_name(
        custom_name.unwrap_or(&manifest.name),
        "CurseForge Modpack",
    );
    let folder = allocate_unique_folder(mc_dir, &base_name);
    let inst_dir = mc_dir.join("instances").join(&folder);
    fs::create_dir_all(inst_dir.join("mods"))
        .await
        .map_err(|e| format!("Error creando instancia {}: {e}", inst_dir.display()))?;

    let overrides_prefix = format!(
        "{}/",
        manifest
            .overrides
            .as_deref()
            .unwrap_or("overrides")
            .trim_matches('/')
    );
    let mut extracted_overrides = 0usize;
    let mut bundled_mods = 0usize;
    for entry in &entries {
        if let Some(sub) = entry.path.strip_prefix(&overrides_prefix) {
            let safe = require_safe_relative_subpath(sub)?;
            let dest = inst_dir.join(safe);
            if let Some(parent) = dest.parent() {
                let _ = fs::create_dir_all(parent).await;
            }
            fs::write(&dest, &entry.data)
                .await
                .map_err(|e| format!("Error extrayendo {}: {e}", dest.display()))?;
            extracted_overrides += 1;
        } else if entry.path.starts_with("mods/") && entry.path.ends_with(".jar") {
            let safe = require_safe_relative_subpath(&entry.path)?;
            let dest = inst_dir.join(safe);
            if let Some(parent) = dest.parent() {
                let _ = fs::create_dir_all(parent).await;
            }
            fs::write(&dest, &entry.data)
                .await
                .map_err(|e| format!("Error extrayendo mod {}: {e}", dest.display()))?;
            bundled_mods += 1;
        }
    }

    let mut warnings = Vec::new();
    let pending_cf = manifest.files.len();
    if pending_cf > 0 {
        let preview: Vec<String> = manifest
            .files
            .iter()
            .take(5)
            .map(|f| format!("{}/{}", f.project_id, f.file_id))
            .collect();
        warnings.push(format!(
            "{pending_cf} mod(s) referenciados por CurseForge requieren el proxy remoto futuro (sin API key en el cliente). Ejemplos: {}.",
            preview.join(", ")
        ));
    }

    let inst_meta = serde_json::json!({
        "name": folder,
        "folderName": folder,
        "mcVersion": mc_version,
        "loader": loader,
        "loaderVersion": loader_version,
        "description": format!("Importado localmente desde CurseForge ZIP ({}).", manifest.name),
        "source": "curseforge-local",
        "versionNumber": manifest.version,
        "totalPlaytimeMinutes": 0
    });
    fs::write(
        inst_dir.join("instance.json"),
        serde_json::to_string_pretty(&inst_meta).unwrap_or_default(),
    )
    .await
    .map_err(|e| format!("Error guardando instance.json: {e}"))?;

    Ok(ModpackImportResult {
        format: "curseforge-zip".to_string(),
        instance_folder: folder.clone(),
        name: folder,
        mc_version,
        loader,
        loader_version,
        downloaded_mods: bundled_mods,
        extracted_overrides,
        pending_proxy_cf_files: pending_cf,
        warnings,
    })
}

pub async fn import_local_modpack_path(
    mc_dir: &Path,
    file_path: &str,
    custom_name: Option<&str>,
) -> Result<ModpackImportResult, String> {
    let p = Path::new(file_path.trim());
    if !p.is_file() {
        return Err(format!("No se encontró el archivo '{}'.", p.display()));
    }
    let bytes = fs::read(p)
        .await
        .map_err(|e| format!("No se pudo leer '{}': {e}", p.display()))?;
    import_local_modpack_bytes(mc_dir, &bytes, custom_name).await
}

pub async fn import_local_modpack_bytes(
    mc_dir: &Path,
    bytes: &[u8],
    custom_name: Option<&str>,
) -> Result<ModpackImportResult, String> {
    let entries = read_zip_entries_bytes(bytes)?;
    if entries.iter().any(|e| e.path == "modrinth.index.json") {
        install_mrpack_bytes(mc_dir, bytes, custom_name, None, None).await
    } else if entries
        .iter()
        .any(|e| e.path == "manifest.json" || e.path.ends_with("/manifest.json"))
    {
        install_curseforge_zip_bytes(mc_dir, bytes, custom_name).await
    } else {
        Err("El paquete no contiene modrinth.index.json (.mrpack) ni manifest.json (CurseForge ZIP).".to_string())
    }
}

pub async fn install_modrinth_modpack(
    mc_dir: &Path,
    project_id: &str,
    version_id: Option<&str>,
    custom_name: Option<&str>,
    mc_version: Option<&str>,
    loader: Option<&str>,
) -> Result<ModpackImportResult, String> {
    let selected_ver = match version_id.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        Some(vid) => get_modrinth_version_by_id(vid).await?,
        None => {
            let versions = get_modrinth_project_versions(project_id, mc_version, loader).await?;
            versions
                .iter()
                .find(|v| v.version_type == "release")
                .or_else(|| versions.first())
                .cloned()
                .ok_or_else(|| "No se encontró versión compatible del modpack en Modrinth.".to_string())?
        }
    };
    let file = selected_ver
        .files
        .iter()
        .find(|f| f.filename.ends_with(".mrpack"))
        .or_else(|| selected_ver.files.first())
        .ok_or_else(|| "La versión del modpack no incluye archivo .mrpack.".to_string())?;

    let client = build_http_client()?;
    let temp_dir = mc_dir.join(".nebula-launcher").join("temp");
    let mrpack_path = temp_dir.join(format!("modpack-{}.mrpack", selected_ver.id));
    let _ = download_verified_file(
        &client,
        &file.url,
        &mrpack_path,
        file.sha1.as_deref(),
        if file.size > 0 { Some(file.size) } else { None },
    )
    .await?;
    let bytes = fs::read(&mrpack_path)
        .await
        .map_err(|e| format!("Error leyendo .mrpack descargado: {e}"))?;
    let _ = fs::remove_file(&mrpack_path).await;

    install_mrpack_bytes(
        mc_dir,
        &bytes,
        custom_name,
        Some(project_id),
        Some(&selected_ver.id),
    )
    .await
}

fn collect_zip_dir_recursive(base: &Path, dir: &Path, prefix: &str, out: &mut Vec<ZipWriteEntry>) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".nebula-client" || name == ".nebula-pending-mods.json" || name == ".quarantine" || name == "saves" || name == "logs" || name == "crash-reports" {
            continue;
        }
        let rel = if prefix.is_empty() {
            name
        } else {
            format!("{prefix}/{name}")
        };
        if p.is_dir() {
            collect_zip_dir_recursive(base, &p, &rel, out);
        } else if let Ok(data) = std::fs::read(&p) {
            out.push(ZipWriteEntry { path: rel, data });
        }
    }
}

fn collect_mrpack_overrides(dir: &Path, prefix: &str, out: &mut Vec<ZipWriteEntry>) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        if std::fs::symlink_metadata(&p)
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(true)
        {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let rel = if prefix.is_empty() {
            name.clone()
        } else {
            format!("{prefix}/{name}")
        };
        if should_exclude_from_mrpack_override(&rel) {
            continue;
        }
        if p.is_dir() {
            collect_mrpack_overrides(&p, &rel, out);
        } else if let Ok(data) = std::fs::read(&p) {
            out.push(ZipWriteEntry {
                path: format!("overrides/{rel}"),
                data,
            });
        }
    }
}

pub async fn export_instance_mrpack(
    mc_dir: &Path,
    instance_folder: &str,
    include_overrides: bool,
) -> Result<ExportInstanceZipResult, String> {
    let safe = validate_instance_folder(instance_folder)?;
    let inst_dir = mc_dir.join("instances").join(&safe);
    if !inst_dir.is_dir() {
        return Err(format!("La instancia '{safe}' no existe."));
    }

    let meta_raw = std::fs::read_to_string(inst_dir.join("instance.json")).unwrap_or_default();
    let meta: serde_json::Value = serde_json::from_str(&meta_raw).unwrap_or_default();
    let pack_name = meta
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(&safe)
        .to_string();
    let mc_version = meta
        .get("mcVersion")
        .and_then(|v| v.as_str())
        .unwrap_or("1.21.1")
        .to_string();
    let loader = meta
        .get("loader")
        .and_then(|v| v.as_str())
        .unwrap_or("vanilla")
        .to_lowercase();
    let loader_version = meta
        .get("loaderVersion")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let mods_dir = inst_dir.join("mods");
    let mut local_mods: Vec<(String, Vec<u8>, String, String)> = Vec::new();
    if mods_dir.is_dir() {
        if let Ok(rd) = std::fs::read_dir(&mods_dir) {
            for entry in rd.flatten() {
                let p = entry.path();
                if !p.is_file() || p.is_symlink() {
                    continue;
                }
                let fname = entry.file_name().to_string_lossy().to_string();
                if !fname.ends_with(".jar") {
                    continue;
                }
                if let Ok(bytes) = std::fs::read(&p) {
                    let sha1 = compute_sha1_bytes(&bytes);
                    let sha512 = compute_sha512_bytes(&bytes);
                    local_mods.push((fname, bytes, sha1, sha512));
                }
            }
        }
    }

    let sha1s: Vec<String> = local_mods.iter().map(|m| m.2.clone()).collect();
    let online_map = lookup_modrinth_by_sha1(&sha1s).await.unwrap_or_default();

    let mut files_json: Vec<serde_json::Value> = Vec::new();
    let mut entries: Vec<ZipWriteEntry> = Vec::new();
    for (fname, bytes, sha1, sha512) in local_mods {
        if let Some(hit) = online_map.get(&sha1) {
            if is_allowed_mrpack_url(&hit.url) {
                files_json.push(serde_json::json!({
                    "path": format!("mods/{fname}"),
                    "hashes": { "sha1": sha1, "sha512": sha512 },
                    "env": { "client": "required", "server": "optional" },
                    "downloads": [hit.url],
                    "fileSize": bytes.len()
                }));
                continue;
            }
        }
        if include_overrides {
            entries.push(ZipWriteEntry {
                path: format!("overrides/mods/{fname}"),
                data: bytes,
            });
        }
    }

    if include_overrides {
        for top in ["config", "resourcepacks", "shaderpacks", "options.txt"] {
            let p = inst_dir.join(top);
            if p.is_file() && !should_exclude_from_mrpack_override(top) {
                if let Ok(data) = std::fs::read(&p) {
                    entries.push(ZipWriteEntry {
                        path: format!("overrides/{top}"),
                        data,
                    });
                }
            } else if p.is_dir() {
                collect_mrpack_overrides(&p, top, &mut entries);
            }
        }
    }

    let mut deps = serde_json::Map::new();
    deps.insert("minecraft".to_string(), serde_json::Value::String(mc_version.clone()));
    if !loader_version.is_empty() {
        match loader.as_str() {
            "fabric" => {
                deps.insert("fabric-loader".into(), serde_json::Value::String(loader_version));
            }
            "quilt" => {
                deps.insert("quilt-loader".into(), serde_json::Value::String(loader_version));
            }
            "neoforge" => {
                deps.insert("neoforge".into(), serde_json::Value::String(loader_version));
            }
            "forge" => {
                deps.insert("forge".into(), serde_json::Value::String(loader_version));
            }
            _ => {}
        }
    }

    let index = serde_json::json!({
        "formatVersion": 1,
        "game": "minecraft",
        "versionId": "1.0.0",
        "name": pack_name,
        "summary": "Exportado desde Nebula Launcher",
        "files": files_json,
        "dependencies": deps,
    });
    entries.insert(
        0,
        ZipWriteEntry {
            path: "modrinth.index.json".to_string(),
            data: serde_json::to_vec_pretty(&index).map_err(|e| e.to_string())?,
        },
    );

    let exports_dir = mc_dir.join(".nebula-launcher").join("exports");
    let out_path = exports_dir.join(format!("{safe}-{mc_version}.mrpack"));
    let bytes = build_zip_bytes(&entries)?;
    std::fs::create_dir_all(&exports_dir).map_err(|e| format!("Error creando exports: {e}"))?;
    std::fs::write(&out_path, &bytes).map_err(|e| format!("Error guardando .mrpack: {e}"))?;

    Ok(ExportInstanceZipResult {
        output_path: out_path.to_string_lossy().replace('\\', "/"),
        entries_count: entries.len(),
        size_bytes: bytes.len() as u64,
    })
}

pub async fn export_instance_zip(
    mc_dir: &Path,
    instance_folder: &str,
) -> Result<ExportInstanceZipResult, String> {
    let safe = validate_instance_folder(instance_folder)?;
    let inst_dir = mc_dir.join("instances").join(&safe);
    if !inst_dir.is_dir() {
        return Err(format!("La instancia '{safe}' no existe en el sandbox."));
    }

    let exports_dir = mc_dir.join(".nebula-launcher").join("exports");
    let out_path = exports_dir.join(format!("{safe}-portable.zip"));

    let res = tokio::task::spawn_blocking(move || -> Result<ExportInstanceZipResult, String> {
        let mut entries = Vec::new();
        for top in ["instance.json", "mods", "config", "resourcepacks", "shaderpacks"] {
            let p = inst_dir.join(top);
            if p.is_file() {
                if let Ok(data) = std::fs::read(&p) {
                    entries.push(ZipWriteEntry {
                        path: top.to_string(),
                        data,
                    });
                }
            } else if p.is_dir() {
                collect_zip_dir_recursive(&inst_dir, &p, top, &mut entries);
            }
        }
        let bytes = build_zip_bytes(&entries)?;
        std::fs::create_dir_all(&exports_dir)
            .map_err(|e| format!("Error creando carpeta exports: {e}"))?;
        std::fs::write(&out_path, &bytes)
            .map_err(|e| format!("Error escribiendo ZIP exportado: {e}"))?;
        Ok(ExportInstanceZipResult {
            output_path: out_path.to_string_lossy().replace('\\', "/"),
            entries_count: entries.len(),
            size_bytes: bytes.len() as u64,
        })
    })
    .await
    .map_err(|e| format!("Error exportando instancia: {e}"))??;

    Ok(res)
}

fn collect_configs_for_share(dir: &Path, rel: &str, out: &mut HashMap<String, String>) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let rpath = if rel.is_empty() { name } else { format!("{rel}/{name}") };
        if p.is_dir() {
            collect_configs_for_share(&p, &rpath, out);
        } else if let Ok(meta) = entry.metadata() {
            if meta.len() < 60_000 {
                if let Ok(text) = std::fs::read_to_string(&p) {
                    out.insert(rpath, text);
                }
            }
        }
    }
}

pub fn encode_inline_share_code(raw_json: &str) -> Result<String, String> {
    let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
    enc.write_all(raw_json.as_bytes())
        .map_err(|e| format!("Error comprimiendo share code: {e}"))?;
    let compressed = enc
        .finish()
        .map_err(|e| format!("Error cerrando stream zlib: {e}"))?;
    Ok(format!("NEBULA:{}", BASE64_STD.encode(compressed)))
}

pub fn decode_inline_share_code(code: &str) -> Result<String, String> {
    let b64 = code.strip_prefix("NEBULA:").unwrap_or(code).trim();
    if b64.len() > (MAX_SHARE_PAYLOAD_BYTES * 4) / 3 + 16 {
        return Err("El share code comprimido excede el límite permitido (8 MB).".to_string());
    }
    let compressed = BASE64_STD
        .decode(b64)
        .map_err(|e| format!("Base64 de share code inválido: {e}"))?;
    let dec = ZlibDecoder::new(compressed.as_slice());
    let mut buf = Vec::new();
    dec.take((MAX_SHARE_PAYLOAD_BYTES as u64) + 1)
        .read_to_end(&mut buf)
        .map_err(|e| format!("No se pudo descomprimir share code: {e}"))?;
    if buf.len() > MAX_SHARE_PAYLOAD_BYTES {
        return Err("El share code descomprimido excede el límite de 8 MB (posible zip bomb).".to_string());
    }
    String::from_utf8(buf).map_err(|e| format!("El share code no es UTF-8 válido: {e}"))
}

pub async fn generate_share_code(
    mc_dir: &Path,
    instance_folder: &str,
) -> Result<ShareCodeResult, String> {
    let safe = validate_instance_folder(instance_folder)?;
    let inst_dir = mc_dir.join("instances").join(&safe);
    if !inst_dir.is_dir() {
        return Err(format!("No existe la instancia '{safe}'."));
    }

    let inst_json: serde_json::Value = fs::read_to_string(inst_dir.join("instance.json"))
        .await
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({}));

    let mods_dir = inst_dir.join("mods");
    let mut hash_to_file: HashMap<String, (String, PathBuf, u64)> = HashMap::new();
    if let Ok(mut rd) = fs::read_dir(&mods_dir).await {
        while let Ok(Some(entry)) = rd.next_entry().await {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.ends_with(".jar") && !name.ends_with(".disabled") {
                if let Ok(bytes) = fs::read(entry.path()).await {
                    let sha1 = compute_sha1_bytes(&bytes);
                    hash_to_file.insert(sha1, (name, entry.path(), bytes.len() as u64));
                }
            }
        }
    }

    let hashes: Vec<String> = hash_to_file.keys().cloned().collect();
    let found_online = lookup_modrinth_by_sha1(&hashes).await.unwrap_or_default();

    let mut online_mods = Vec::new();
    let mut embedded_mods = Vec::new();
    let mut embedded_bytes_total = 0u64;

    for (sha1, (name, path, sz)) in hash_to_file {
        if let Some(entry) = found_online.get(&sha1) {
            online_mods.push(ShareOnlineMod {
                name,
                url: entry.url.clone(),
                sha1,
            });
        } else if sz < 2 * 1024 * 1024 && embedded_bytes_total + sz < 4 * 1024 * 1024 {
            if let Ok(data) = fs::read(&path).await {
                embedded_mods.push(ShareEmbeddedMod {
                    name,
                    data: BASE64_STD.encode(data),
                    sha1,
                });
                embedded_bytes_total += sz;
            }
        }
    }

    let mut configs = HashMap::new();
    let cfg_dir = inst_dir.join("config");
    if cfg_dir.is_dir() {
        let cfg_clone = cfg_dir.clone();
        configs = tokio::task::spawn_blocking(move || {
            let mut m = HashMap::new();
            collect_configs_for_share(&cfg_clone, "", &mut m);
            m
        })
        .await
        .unwrap_or_default();
    }

    let name = inst_json
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(&safe)
        .to_string();
    let payload = NebulaSharePayload {
        v: 2,
        kind: "nebula-share-package".to_string(),
        name: name.clone(),
        mc_version: inst_json
            .get("mcVersion")
            .and_then(|v| v.as_str())
            .unwrap_or("1.21.1")
            .to_string(),
        loader: inst_json
            .get("loader")
            .and_then(|v| v.as_str())
            .unwrap_or("fabric")
            .to_string(),
        loader_version: inst_json
            .get("loaderVersion")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        description: inst_json
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        mods: online_mods,
        embedded_mods,
        configs,
    };

    let raw_json = serde_json::to_string(&payload)
        .map_err(|e| format!("Error serializando share code: {e}"))?;

    let client = build_http_client()?;
    let bytebin_res = client
        .post(format!("{BYTEBIN_BASE}/post"))
        .header("Content-Type", "application/json")
        .body(raw_json.clone())
        .send()
        .await;

    let (code, source) = match bytebin_res {
        Ok(resp) if resp.status().is_success() => {
            if let Ok(body) = resp.json::<serde_json::Value>().await {
                if let Some(key) = body.get("key").and_then(|k| k.as_str()) {
                    (format!("NEBULA-{key}"), "bytebin".to_string())
                } else {
                    (encode_inline_share_code(&raw_json)?, "inline-deflate".to_string())
                }
            } else {
                (encode_inline_share_code(&raw_json)?, "inline-deflate".to_string())
            }
        }
        _ => (encode_inline_share_code(&raw_json)?, "inline-deflate".to_string()),
    };

    Ok(ShareCodeResult {
        code,
        source,
        name,
        online_mods: payload.mods.len(),
        embedded_mods: payload.embedded_mods.len(),
        config_files: payload.configs.len(),
    })
}

pub async fn redeem_share_code(
    mc_dir: &Path,
    raw_code: &str,
) -> Result<ModpackImportResult, String> {
    let trimmed = raw_code.trim();
    if trimmed.is_empty() {
        return Err("Ingresa un código NEBULA-... o NEBULA:...".to_string());
    }
    if trimmed.to_lowercase().contains("curseforge.com/minecraft/") {
        return Err("Los enlaces compartidos de CurseForge requieren el proxy propio futuro (sin API key en el cliente).".to_string());
    }

    let raw_json = if trimmed.starts_with("NEBULA:") {
        decode_inline_share_code(trimmed)?
    } else {
        let key = trimmed
            .strip_prefix("NEBULA-")
            .or_else(|| trimmed.split("bytebin.lucko.me/").nth(1))
            .unwrap_or(trimmed)
            .trim();
        if key.is_empty() || key.contains('/') || key.contains("..") {
            return Err("Código NEBULA inválido.".to_string());
        }
        let client = build_http_client()?;
        let resp = client
            .get(format!("{BYTEBIN_BASE}/{key}"))
            .send()
            .await
            .map_err(|e| format!("Error consultando bytebin: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!(
                "Código 'NEBULA-{key}' no encontrado en bytebin (HTTP {}).",
                resp.status()
            ));
        }
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Error leyendo respuesta de bytebin: {e}"))?;
        if bytes.len() > MAX_SHARE_PAYLOAD_BYTES {
            return Err("La receta descargada de bytebin excede el límite de 8 MB.".to_string());
        }
        String::from_utf8(bytes.to_vec())
            .map_err(|e| format!("Respuesta de bytebin no es UTF-8 válido: {e}"))?
    };

    let payload: NebulaSharePayload = serde_json::from_str(&raw_json)
        .map_err(|e| format!("El contenido del share code es inválido: {e}"))?;

    // Validación estricta ANTES de crear la instancia en disco
    if payload.mods.len() + payload.embedded_mods.len() > MAX_SHARE_MODS {
        return Err(format!(
            "El share code excede el máximo de {} mods.",
            MAX_SHARE_MODS
        ));
    }
    if payload.configs.len() > MAX_SHARE_CONFIGS {
        return Err(format!(
            "El share code excede el máximo de {} archivos de configuración.",
            MAX_SHARE_CONFIGS
        ));
    }
    for (rel, content) in &payload.configs {
        require_safe_relative_subpath(rel)?;
        if content.len() as u64 > MAX_SHARE_CONFIG_FILE_BYTES {
            return Err(format!(
                "Archivo de config '{rel}' excede el límite de {} bytes.",
                MAX_SHARE_CONFIG_FILE_BYTES
            ));
        }
    }
    for m in &payload.mods {
        require_safe_relative_subpath(&m.name)?;
        validate_sha1_hex(&m.sha1, &m.name)?;
        if !m.url.starts_with("https://") {
            return Err(format!("URL no HTTPS rechazada en share code para '{}'.", m.name));
        }
    }
    let mut embedded_total = 0u64;
    for em in &payload.embedded_mods {
        require_safe_relative_subpath(&em.name)?;
        let expected_sha1 = validate_sha1_hex(&em.sha1, &em.name)?;
        let bytes = BASE64_STD
            .decode(&em.data)
            .map_err(|e| format!("Base64 inválido en mod incrustado '{}': {e}", em.name))?;
        if bytes.len() as u64 > MAX_SHARE_EMBEDDED_MOD_BYTES {
            return Err(format!(
                "Mod incrustado '{}' excede el límite de 2 MB.",
                em.name
            ));
        }
        embedded_total = embedded_total.saturating_add(bytes.len() as u64);
        if embedded_total > MAX_SHARE_EMBEDDED_TOTAL_BYTES {
            return Err("El total de mods incrustados excede 4 MB.".to_string());
        }
        let actual = compute_sha1_bytes(&bytes);
        if actual != expected_sha1 {
            return Err(format!(
                "SHA-1 inválido en mod incrustado '{}': esperado {expected_sha1}, obtenido {actual}.",
                em.name
            ));
        }
    }

    let base_name = sanitize_instance_name(&payload.name, "Nebula Share");
    let folder = allocate_unique_folder(mc_dir, &base_name);
    let inst_dir = mc_dir.join("instances").join(&folder);
    let mods_dir = inst_dir.join("mods");
    fs::create_dir_all(&mods_dir)
        .await
        .map_err(|e| format!("Error creando instancia {}: {e}", inst_dir.display()))?;

    let mut extracted_overrides = 0usize;
    for (rel, content) in &payload.configs {
        let safe = require_safe_relative_subpath(rel)?;
        let dest = inst_dir.join("config").join(safe);
        if let Some(parent) = dest.parent() {
            let _ = fs::create_dir_all(parent).await;
        }
        fs::write(&dest, content)
            .await
            .map_err(|e| format!("Error escribiendo config '{}': {e}", dest.display()))?;
        extracted_overrides += 1;
    }

    let mut downloaded_mods = 0usize;
    let mut warnings = Vec::new();
    let client = build_http_client()?;

    for m in &payload.mods {
        let safe = require_safe_relative_subpath(&m.name)?;
        let expected_sha1 = validate_sha1_hex(&m.sha1, &m.name)?;
        let dest = mods_dir.join(safe);
        match download_verified_file(&client, &m.url, &dest, Some(&expected_sha1), None).await {
            Ok(_) => downloaded_mods += 1,
            Err(e) => warnings.push(format!("Mod {} falló: {e}", m.name)),
        }
    }

    for em in &payload.embedded_mods {
        let safe = require_safe_relative_subpath(&em.name)?;
        let bytes = BASE64_STD
            .decode(&em.data)
            .map_err(|e| format!("Base64 inválido en '{}': {e}", em.name))?;
        fs::write(mods_dir.join(safe), bytes)
            .await
            .map_err(|e| format!("Error escribiendo mod incrustado '{}': {e}", em.name))?;
        downloaded_mods += 1;
    }

    if payload.loader != "vanilla" && !payload.loader_version.is_empty() {
        if let Err(e) = ensure_loader_profile_json(
            mc_dir,
            &payload.loader,
            &payload.mc_version,
            &payload.loader_version,
        )
        .await
        {
            warnings.push(format!(
                "Loader {} {} pendiente de instalar al lanzar: {e}",
                payload.loader, payload.loader_version
            ));
        }
    }

    let inst_meta = serde_json::json!({
        "name": folder,
        "folderName": folder,
        "mcVersion": payload.mc_version,
        "loader": payload.loader,
        "loaderVersion": payload.loader_version,
        "description": payload.description,
        "source": "nebula-share",
        "totalPlaytimeMinutes": 0
    });
    fs::write(
        inst_dir.join("instance.json"),
        serde_json::to_string_pretty(&inst_meta).unwrap_or_default(),
    )
    .await
    .map_err(|e| format!("Error guardando instance.json: {e}"))?;

    Ok(ModpackImportResult {
        format: "nebula-share".to_string(),
        instance_folder: folder.clone(),
        name: folder,
        mc_version: payload.mc_version,
        loader: payload.loader,
        loader_version: payload.loader_version,
        downloaded_mods,
        extracted_overrides,
        pending_proxy_cf_files: 0,
        warnings,
    })
}


pub async fn list_instance_mods(
    mc_dir: &Path,
    instance_folder: &str,
) -> Result<Vec<InstalledModEntry>, String> {
    workshop::inventory(mc_dir, instance_folder, false).await
}


pub async fn quarantine_instance_mod(
    mc_dir: &Path,
    instance_folder: &str,
    filename: &str,
) -> Result<String, String> {
    let mods_dir = workshop::mods_dir(mc_dir, instance_folder)?;
    let safe_file = workshop::validate_name(filename)?;
    let src = mods_dir.join(safe_file);
    if !src.is_file() {
        return Err(format!("No existe el mod '{safe_file}'."));
    }
    let q_dir = mods_dir.join(".quarantine");
    fs::create_dir_all(&q_dir)
        .await
        .map_err(|e| format!("Error creando .quarantine: {e}"))?;
    workshop::ensure_free(&q_dir, safe_file)?;
    let dst = q_dir.join(safe_file);
    fs::rename(&src, &dst)
        .await
        .map_err(|e| format!("Error moviendo mod a cuarentena: {e}"))?;
    Ok(dst.to_string_lossy().replace('\\', "/"))
}

pub async fn list_quarantined_mods(
    mc_dir: &Path,
    instance_folder: &str,
) -> Result<Vec<InstalledModEntry>, String> {
    workshop::inventory(mc_dir, instance_folder, true).await
}

pub async fn restore_quarantined_mod(
    mc_dir: &Path,
    instance_folder: &str,
    filename: &str,
) -> Result<InstalledModEntry, String> {
    let mods_dir = workshop::mods_dir(mc_dir, instance_folder)?;
    let safe_file = workshop::validate_name(filename)?;
    let src = mods_dir.join(".quarantine").join(safe_file);
    if !src.is_file() {
        return Err(format!("No existe '{safe_file}' en cuarentena."));
    }
    workshop::ensure_free(&mods_dir, safe_file)?;
    let dst = mods_dir.join(safe_file);
    fs::rename(&src, &dst)
        .await
        .map_err(|e| format!("Error restaurando mod desde cuarentena: {e}"))?;
    workshop::inspect(&dst, false)
}

pub async fn delete_quarantined_mod(
    mc_dir: &Path,
    instance_folder: &str,
    filename: &str,
) -> Result<(), String> {
    let safe_file = workshop::validate_name(filename)?;
    let path = workshop::mods_dir(mc_dir, instance_folder)?
        .join(".quarantine")
        .join(safe_file);
    if !path.is_file() {
        return Err(format!("No existe '{safe_file}' en cuarentena."));
    }
    fs::remove_file(&path)
        .await
        .map_err(|e| format!("Error eliminando mod en cuarentena: {e}"))
}

pub async fn delete_instance_mod(
    mc_dir: &Path,
    instance_folder: &str,
    filename: &str,
) -> Result<(), String> {
    let safe_file = workshop::validate_name(filename)?;
    let path = workshop::mods_dir(mc_dir, instance_folder)?
        .join(safe_file);
    if !path.is_file() {
        return Err(format!("No existe el mod '{safe_file}'."));
    }
    fs::remove_file(&path)
        .await
        .map_err(|e| format!("Error eliminando mod: {e}"))
}

pub async fn delete_instance_in_sandbox(
    mc_dir: &Path,
    instance_folder: &str,
) -> Result<(), String> {
    let safe_folder = validate_instance_folder(instance_folder)?;
    let path = mc_dir.join("instances").join(&safe_folder);
    if !path.is_dir() {
        return Err(format!("La instancia '{safe_folder}' no existe."));
    }
    fs::remove_dir_all(&path)
        .await
        .map_err(|e| format!("Error eliminando instancia '{safe_folder}': {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn tmp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("nebula_modpacks_{tag}_{nanos}"))
    }

    #[test]
    fn share_code_deflate_round_trips() {
        let json = r#"{"v":2,"type":"nebula-share-package","name":"Galaxia Pack","mcVersion":"1.21.1","loader":"fabric","loaderVersion":"0.20.1"}"#;
        let code = encode_inline_share_code(json).unwrap();
        assert!(code.starts_with("NEBULA:"));
        let decoded = decode_inline_share_code(&code).unwrap();
        assert_eq!(decoded, json);
    }

    #[test]
    fn imports_curseforge_zip_and_blocks_zip_slip_without_api_key() {
        let sandbox = tmp_dir("cf");
        let manifest = r#"{
            "name": "TestCF",
            "version": "1.0.0",
            "minecraft": { "version": "1.20.1", "modLoaders": [{ "id": "forge-47.2.0" }] },
            "files": [{ "projectID": 238222, "fileID": 5100001 }],
            "overrides": "overrides"
        }"#;
        let zip = build_zip_bytes(&[
            ZipWriteEntry {
                path: "manifest.json".to_string(),
                data: manifest.as_bytes().to_vec(),
            },
            ZipWriteEntry {
                path: "overrides/config/jei.toml".to_string(),
                data: b"enabled = true\n".to_vec(),
            },
            ZipWriteEntry {
                path: "mods/bundled.jar".to_string(),
                data: b"fakejar".to_vec(),
            },
        ])
        .unwrap();

        let rt = tokio::runtime::Runtime::new().unwrap();
        let res = rt
            .block_on(install_curseforge_zip_bytes(&sandbox, &zip, None))
            .unwrap();
        assert_eq!(res.format, "curseforge-zip");
        assert_eq!(res.loader, "forge");
        assert_eq!(res.loader_version, "47.2.0");
        assert_eq!(res.downloaded_mods, 1);
        assert_eq!(res.extracted_overrides, 1);
        assert_eq!(res.pending_proxy_cf_files, 1);
        assert!(sandbox.join("instances/TestCF/config/jei.toml").is_file());
        assert!(sandbox.join("instances/TestCF/mods/bundled.jar").is_file());

        // Cuarentena: mover -> listar -> restaurar -> cuarentena -> eliminar definitivo
        let q_path = rt
            .block_on(quarantine_instance_mod(&sandbox, "TestCF", "bundled.jar"))
            .unwrap();
        assert!(Path::new(&q_path).is_file());
        let q_list = rt.block_on(list_quarantined_mods(&sandbox, "TestCF")).unwrap();
        assert_eq!(q_list.len(), 1);
        assert_eq!(q_list[0].filename, "bundled.jar");
        rt.block_on(restore_quarantined_mod(&sandbox, "TestCF", "bundled.jar")).unwrap();
        assert!(sandbox.join("instances/TestCF/mods/bundled.jar").is_file());
        rt.block_on(quarantine_instance_mod(&sandbox, "TestCF", "bundled.jar")).unwrap();
        rt.block_on(delete_quarantined_mod(&sandbox, "TestCF", "bundled.jar")).unwrap();
        assert!(rt.block_on(list_quarantined_mods(&sandbox, "TestCF")).unwrap().is_empty());

        let _ = std::fs::remove_dir_all(&sandbox);
    }

    #[test]
    fn manages_mods_toggle_quarantine_and_delete() {
        let sandbox = tmp_dir("mods");
        let mods_dir = sandbox.join("instances/PackA/mods");
        std::fs::create_dir_all(&mods_dir).unwrap();
        std::fs::write(mods_dir.join("sodium.jar"), b"abc123").unwrap();

        let rt = tokio::runtime::Runtime::new().unwrap();
        let list = rt.block_on(list_instance_mods(&sandbox, "PackA")).unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].enabled);

        let toggled = workshop::toggle(&sandbox, "PackA", "sodium.jar", false).unwrap();
        assert!(!toggled.enabled);
        assert_eq!(toggled.filename, "sodium.jar.disabled");

        let q = rt
            .block_on(quarantine_instance_mod(
                &sandbox,
                "PackA",
                "sodium.jar.disabled",
            ))
            .unwrap();
        assert!(q.contains(".quarantine"));
        assert!(rt.block_on(list_instance_mods(&sandbox, "PackA")).unwrap().is_empty());

        let _ = std::fs::remove_dir_all(&sandbox);
    }

    #[test]
    fn rejects_malicious_mrpack_and_zip_paths_and_missing_sha1() {
        let sandbox = tmp_dir("malicious");
        let rt = tokio::runtime::Runtime::new().unwrap();

        // 1. .mrpack con ../ en index.files[].path
        let bad_mrpack_idx = r#"{
            "name": "EvilPack",
            "files": [{
                "path": "../evil.jar",
                "hashes": { "sha1": "da39a3ee5e6b4b0d3255bfef95601890afd80709" },
                "downloads": ["https://cdn.modrinth.com/evil.jar"]
            }],
            "dependencies": { "minecraft": "1.21.1" }
        }"#;
        let bad_mrpack = build_zip_bytes(&[ZipWriteEntry {
            path: "modrinth.index.json".to_string(),
            data: bad_mrpack_idx.as_bytes().to_vec(),
        }])
        .unwrap();
        assert!(rt
            .block_on(install_mrpack_bytes(&sandbox, &bad_mrpack, None, None, None))
            .is_err());

        // 2. .mrpack con ruta absoluta en index.files[].path
        let abs_mrpack_idx = r#"{
            "name": "AbsPack",
            "files": [{
                "path": "C:\\Windows\\System32\\evil.dll",
                "hashes": { "sha1": "da39a3ee5e6b4b0d3255bfef95601890afd80709" },
                "downloads": ["https://cdn.modrinth.com/evil.jar"]
            }],
            "dependencies": { "minecraft": "1.21.1" }
        }"#;
        let abs_mrpack = build_zip_bytes(&[ZipWriteEntry {
            path: "modrinth.index.json".to_string(),
            data: abs_mrpack_idx.as_bytes().to_vec(),
        }])
        .unwrap();
        assert!(rt
            .block_on(install_mrpack_bytes(&sandbox, &abs_mrpack, None, None, None))
            .is_err());

        // 3. .mrpack sin hash SHA-1
        let nosha_mrpack_idx = r#"{
            "name": "NoShaPack",
            "files": [{
                "path": "mods/test.jar",
                "downloads": ["https://cdn.modrinth.com/test.jar"]
            }],
            "dependencies": { "minecraft": "1.21.1" }
        }"#;
        let nosha_mrpack = build_zip_bytes(&[ZipWriteEntry {
            path: "modrinth.index.json".to_string(),
            data: nosha_mrpack_idx.as_bytes().to_vec(),
        }])
        .unwrap();
        assert!(rt
            .block_on(install_mrpack_bytes(&sandbox, &nosha_mrpack, None, None, None))
            .is_err());

        // 4. ZIP malicioso con entrada ../ y ruta absoluta Unix
        let mut raw_traversal = Vec::new();
        let mut cd = Vec::new();
        for evil_name in ["../escape.txt", "/etc/evil.conf"] {
            raw_traversal.clear();
            cd.clear();
            let nb = evil_name.as_bytes();
            let data = b"boom";
            raw_traversal.extend_from_slice(b"PK\x03\x04");
            raw_traversal.extend_from_slice(&20u16.to_le_bytes());
            raw_traversal.extend_from_slice(&0u16.to_le_bytes());
            raw_traversal.extend_from_slice(&0u16.to_le_bytes());
            raw_traversal.extend_from_slice(&0u16.to_le_bytes());
            raw_traversal.extend_from_slice(&0u16.to_le_bytes());
            raw_traversal.extend_from_slice(&0u32.to_le_bytes());
            raw_traversal.extend_from_slice(&(data.len() as u32).to_le_bytes());
            raw_traversal.extend_from_slice(&(data.len() as u32).to_le_bytes());
            raw_traversal.extend_from_slice(&(nb.len() as u16).to_le_bytes());
            raw_traversal.extend_from_slice(&0u16.to_le_bytes());
            raw_traversal.extend_from_slice(nb);
            raw_traversal.extend_from_slice(data);
            let cd_off = raw_traversal.len() as u32;
            cd.extend_from_slice(b"PK\x01\x02");
            cd.extend_from_slice(&20u16.to_le_bytes());
            cd.extend_from_slice(&20u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u32.to_le_bytes());
            cd.extend_from_slice(&(data.len() as u32).to_le_bytes());
            cd.extend_from_slice(&(data.len() as u32).to_le_bytes());
            cd.extend_from_slice(&(nb.len() as u16).to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u32.to_le_bytes());
            cd.extend_from_slice(&0u32.to_le_bytes());
            cd.extend_from_slice(nb);
            let cd_sz = cd.len() as u32;
            raw_traversal.extend_from_slice(&cd);
            raw_traversal.extend_from_slice(b"PK\x05\x06");
            raw_traversal.extend_from_slice(&0u16.to_le_bytes());
            raw_traversal.extend_from_slice(&0u16.to_le_bytes());
            raw_traversal.extend_from_slice(&1u16.to_le_bytes());
            raw_traversal.extend_from_slice(&1u16.to_le_bytes());
            raw_traversal.extend_from_slice(&cd_sz.to_le_bytes());
            raw_traversal.extend_from_slice(&cd_off.to_le_bytes());
            raw_traversal.extend_from_slice(&0u16.to_le_bytes());
            assert!(rt
                .block_on(import_local_modpack_bytes(&sandbox, &raw_traversal, None))
                .is_err());
        }

        // 5. Share code con path traversal / http / SHA-1 inválido
        let bad_share = encode_inline_share_code(
            r#"{"v":2,"type":"nebula-share-package","name":"Bad","mcVersion":"1.21.1","loader":"fabric","loaderVersion":"0.20.1","mods":[{"name":"../bad.jar","url":"http://evil.com/a.jar","sha1":"1234"}]}"#,
        )
        .unwrap();
        assert!(rt.block_on(redeem_share_code(&sandbox, &bad_share)).is_err());

        assert!(!sandbox.join("evil.jar").exists());
        assert!(!sandbox.join("escape.txt").exists());
        let _ = std::fs::remove_dir_all(&sandbox);
    }

    #[test]
    fn mrpack_validator_checks_allowed_hosts_sha512_and_export_exclusions() {
        assert!(is_allowed_mrpack_url("https://cdn.modrinth.com/data/abc/mod.jar"));
        assert!(is_allowed_mrpack_url("https://maven.modrinth.com/test.jar"));
        assert!(!is_allowed_mrpack_url("http://cdn.modrinth.com/data/abc/mod.jar"));
        assert!(!is_allowed_mrpack_url("https://evil.example.com/mod.jar"));
        assert!(!is_allowed_mrpack_url("https://cdn.modrinth.com.evil.com/mod.jar"));

        assert!(should_exclude_from_mrpack_override("logs/latest.log"));
        assert!(should_exclude_from_mrpack_override("crash-reports/crash-1.txt"));
        assert!(should_exclude_from_mrpack_override("screenshots/a.png"));
        assert!(should_exclude_from_mrpack_override("accounts.json"));
        assert!(should_exclude_from_mrpack_override("vault/secret.bin"));
        assert!(should_exclude_from_mrpack_override("sessions/tok.json"));
        assert!(!should_exclude_from_mrpack_override("config/sodium.json"));
        assert!(!should_exclude_from_mrpack_override("options.txt"));

        let sandbox = tempfile::tempdir().unwrap();
        let bad_host_mrpack = build_zip_bytes(&[ZipWriteEntry {
            path: "modrinth.index.json".into(),
            data: serde_json::json!({
                "formatVersion": 1,
                "game": "minecraft",
                "name": "BadHost",
                "dependencies": { "minecraft": "1.21.1" },
                "files": [{
                    "path": "mods/evil.jar",
                    "hashes": { "sha1": "da39a3ee5e6b4b0d3255bfef95601890afd80709" },
                    "downloads": ["https://evil.example.com/evil.jar"],
                    "fileSize": 0
                }]
            })
            .to_string()
            .into_bytes(),
        }])
        .unwrap();
        let rt = tokio::runtime::Runtime::new().unwrap();
        assert!(rt
            .block_on(install_mrpack_bytes(sandbox.path(), &bad_host_mrpack, None, None, None))
            .is_err());

        let bad_sha512_mrpack = build_zip_bytes(&[ZipWriteEntry {
            path: "modrinth.index.json".into(),
            data: serde_json::json!({
                "formatVersion": 1,
                "game": "minecraft",
                "name": "BadSha512",
                "dependencies": { "minecraft": "1.21.1" },
                "files": [{
                    "path": "mods/test.jar",
                    "hashes": {
                        "sha1": "da39a3ee5e6b4b0d3255bfef95601890afd80709",
                        "sha512": "short"
                    },
                    "downloads": ["https://cdn.modrinth.com/test.jar"],
                    "fileSize": 0
                }]
            })
            .to_string()
            .into_bytes(),
        }])
        .unwrap();
        assert!(rt
            .block_on(install_mrpack_bytes(sandbox.path(), &bad_sha512_mrpack, None, None, None))
            .is_err());
    }
}
