use crate::core::http::{build_http_client, download_verified_file};
use crate::core::validate_instance_folder;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

pub const MODRINTH_API_BASE: &str = "https://api.modrinth.com/v2";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthProjectSummary {
    pub project_id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub project_type: String,
    pub author: String,
    pub downloads: u64,
    pub icon_url: Option<String>,
    pub latest_version: Option<String>,
    pub categories: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthFileEntry {
    pub filename: String,
    pub url: String,
    pub primary: bool,
    pub size: u64,
    pub sha1: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthVersionEntry {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub version_number: String,
    pub version_type: String,
    pub date_published: String,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub files: Vec<ModrinthFileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthSearchRequest {
    pub query: String,
    pub project_type: String, // "modpack" | "mod" | "resourcepack" | "shader"
    pub mc_version: Option<String>,
    pub loader: Option<String>,
    pub index: Option<String>, // "relevance" | "downloads" | "newest" | "updated"
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthInstallResult {
    pub project_id: String,
    pub version_id: String,
    pub version_number: String,
    pub file_name: String,
    pub target_dir: String,
    pub bytes: u64,
    pub downloaded: bool,
}

#[derive(Debug, Deserialize)]
struct RawSearchResponse {
    hits: Vec<RawSearchHit>,
}

#[derive(Debug, Deserialize)]
struct RawSearchHit {
    project_id: String,
    slug: String,
    title: String,
    description: String,
    project_type: String,
    #[serde(default)]
    author: String,
    #[serde(default)]
    downloads: u64,
    icon_url: Option<String>,
    latest_version: Option<String>,
    #[serde(default)]
    categories: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct RawVersionHashes {
    sha1: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawVersionFile {
    filename: String,
    url: String,
    #[serde(default)]
    primary: bool,
    #[serde(default)]
    size: u64,
    hashes: Option<RawVersionHashes>,
}

#[derive(Debug, Deserialize)]
struct RawVersion {
    id: String,
    project_id: String,
    name: String,
    version_number: String,
    version_type: String,
    date_published: String,
    #[serde(default)]
    game_versions: Vec<String>,
    #[serde(default)]
    loaders: Vec<String>,
    #[serde(default)]
    files: Vec<RawVersionFile>,
}

fn sanitize_project_type(raw: &str) -> Result<&'static str, String> {
    match raw.trim().to_lowercase().as_str() {
        "modpack" => Ok("modpack"),
        "mod" => Ok("mod"),
        "resourcepack" => Ok("resourcepack"),
        "shader" => Ok("shader"),
        other => Err(format!("Tipo de proyecto Modrinth no válido: '{other}'")),
    }
}

pub fn build_modrinth_search_url(req: &ModrinthSearchRequest) -> Result<String, String> {
    let ptype = sanitize_project_type(&req.project_type)?;
    let mut facets: Vec<Vec<String>> = vec![vec![format!("project_type:{ptype}")]];

    if let Some(mc) = req.mc_version.as_deref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        facets.push(vec![format!("versions:{mc}")]);
    }
    if let Some(ldr) = req.loader.as_deref().map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty() && s != "all" && s != "vanilla") {
        facets.push(vec![format!("categories:{ldr}")]);
    }

    let facets_json = serde_json::to_string(&facets)
        .map_err(|e| format!("Error serializando facets Modrinth: {e}"))?;
    let index = match req.index.as_deref().unwrap_or("downloads") {
        "relevance" | "downloads" | "follows" | "newest" | "updated" => {
            req.index.as_deref().unwrap_or("downloads")
        }
        _ => "downloads",
    };
    let limit = req.limit.unwrap_or(20).clamp(1, 50);

    let mut url = url::Url::parse(&format!("{MODRINTH_API_BASE}/search"))
        .map_err(|e| format!("URL Modrinth inválida: {e}"))?;
    url.query_pairs_mut()
        .append_pair("query", req.query.trim())
        .append_pair("facets", &facets_json)
        .append_pair("index", index)
        .append_pair("limit", &limit.to_string());
    Ok(url.to_string())
}

pub async fn search_modrinth(
    req: &ModrinthSearchRequest,
) -> Result<Vec<ModrinthProjectSummary>, String> {
    let url = build_modrinth_search_url(req)?;
    let client = build_http_client()?;
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Error consultando Modrinth: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Modrinth API respondió HTTP {}", resp.status()));
    }
    let parsed: RawSearchResponse = resp
        .json()
        .await
        .map_err(|e| format!("JSON inválido de Modrinth search: {e}"))?;

    Ok(parsed
        .hits
        .into_iter()
        .map(|h| ModrinthProjectSummary {
            project_id: h.project_id,
            slug: h.slug,
            title: h.title,
            description: h.description,
            project_type: h.project_type,
            author: h.author,
            downloads: h.downloads,
            icon_url: h.icon_url,
            latest_version: h.latest_version,
            categories: h.categories,
        })
        .collect())
}

pub async fn get_modrinth_project_versions(
    project_id: &str,
    mc_version: Option<&str>,
    loader: Option<&str>,
) -> Result<Vec<ModrinthVersionEntry>, String> {
    let pid = project_id.trim();
    if pid.is_empty() || pid.contains('/') || pid.contains("..") {
        return Err("ID de proyecto Modrinth inválido.".to_string());
    }
    let mut url = url::Url::parse(&format!("{MODRINTH_API_BASE}/project/{pid}/version"))
        .map_err(|e| format!("URL Modrinth version inválida: {e}"))?;
    {
        let mut pairs = url.query_pairs_mut();
        if let Some(mc) = mc_version.map(|s| s.trim()).filter(|s| !s.is_empty()) {
            let arr = serde_json::to_string(&[mc]).unwrap_or_default();
            pairs.append_pair("game_versions", &arr);
        }
        if let Some(ldr) = loader
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty() && s != "all" && s != "vanilla")
        {
            let arr = serde_json::to_string(&[ldr]).unwrap_or_default();
            pairs.append_pair("loaders", &arr);
        }
    }

    let client = build_http_client()?;
    let resp = client
        .get(url.to_string())
        .send()
        .await
        .map_err(|e| format!("Error consultando versiones de Modrinth ({pid}): {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "Modrinth API version respondió HTTP {} para '{pid}'",
            resp.status()
        ));
    }

    let raw: Vec<RawVersion> = resp
        .json()
        .await
        .map_err(|e| format!("JSON inválido de Modrinth versions: {e}"))?;

    Ok(raw
        .into_iter()
        .map(|v| ModrinthVersionEntry {
            id: v.id,
            project_id: v.project_id,
            name: v.name,
            version_number: v.version_number,
            version_type: v.version_type,
            date_published: v.date_published,
            game_versions: v.game_versions,
            loaders: v.loaders,
            files: v
                .files
                .into_iter()
                .map(|f| ModrinthFileEntry {
                    filename: f.filename,
                    url: f.url,
                    primary: f.primary,
                    size: f.size,
                    sha1: f.hashes.and_then(|h| h.sha1),
                })
                .collect(),
        })
        .collect())
}

pub async fn get_modrinth_version_by_id(version_id: &str) -> Result<ModrinthVersionEntry, String> {
    let vid = version_id.trim();
    if vid.is_empty() || vid.contains('/') || vid.contains("..") {
        return Err("ID de versión Modrinth inválido.".to_string());
    }
    let client = build_http_client()?;
    let resp = client
        .get(format!("{MODRINTH_API_BASE}/version/{vid}"))
        .send()
        .await
        .map_err(|e| format!("Error consultando versión {vid} en Modrinth: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Modrinth respondió HTTP {} para versión '{vid}'", resp.status()));
    }
    let v: RawVersion = resp
        .json()
        .await
        .map_err(|e| format!("JSON inválido de versión Modrinth: {e}"))?;
    Ok(ModrinthVersionEntry {
        id: v.id,
        project_id: v.project_id,
        name: v.name,
        version_number: v.version_number,
        version_type: v.version_type,
        date_published: v.date_published,
        game_versions: v.game_versions,
        loaders: v.loaders,
        files: v
            .files
            .into_iter()
            .map(|f| ModrinthFileEntry {
                filename: f.filename,
                url: f.url,
                primary: f.primary,
                size: f.size,
                sha1: f.hashes.and_then(|h| h.sha1),
            })
            .collect(),
    })
}

pub async fn lookup_modrinth_by_sha1(
    hashes: &[String],
) -> Result<HashMap<String, ModrinthFileEntry>, String> {
    if hashes.is_empty() {
        return Ok(HashMap::new());
    }
    let client = build_http_client()?;
    let payload = serde_json::json!({
        "hashes": hashes,
        "algorithm": "sha1"
    });
    let resp = client
        .post(format!("{MODRINTH_API_BASE}/version_files"))
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Error consultando hashes SHA-1 en Modrinth: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Modrinth version_files respondió HTTP {}", resp.status()));
    }
    let map: HashMap<String, RawVersion> = resp
        .json()
        .await
        .map_err(|e| format!("JSON inválido de Modrinth version_files: {e}"))?;

    let mut out = HashMap::new();
    for (sha1, ver) in map {
        if let Some(f) = ver
            .files
            .iter()
            .find(|f| f.primary)
            .or_else(|| ver.files.first())
        {
            out.insert(
                sha1,
                ModrinthFileEntry {
                    filename: f.filename.clone(),
                    url: f.url.clone(),
                    primary: f.primary,
                    size: f.size,
                    sha1: f.hashes.as_ref().and_then(|h| h.sha1.clone()),
                },
            );
        }
    }
    Ok(out)
}

pub async fn install_modrinth_project_to_instance(
    mc_dir: &Path,
    instance_folder: &str,
    project_id: &str,
    project_type: &str,
    version_id: Option<&str>,
    mc_version: Option<&str>,
    loader: Option<&str>,
) -> Result<ModrinthInstallResult, String> {
    let safe_folder = validate_instance_folder(instance_folder)?;
    let ptype = sanitize_project_type(project_type)?;
    if ptype == "modpack" {
        return Err("Usa install_modrinth_modpack para proyectos de tipo modpack.".to_string());
    }

    let subdir = match ptype {
        "mod" => "mods",
        "resourcepack" => "resourcepacks",
        "shader" => "shaderpacks",
        _ => return Err("Tipo de recurso no soportado.".to_string()),
    };

    let selected_ver = match version_id.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        Some(vid) => get_modrinth_version_by_id(vid).await?,
        None => {
            let versions = get_modrinth_project_versions(project_id, mc_version, loader).await?;
            versions
                .into_iter()
                .find(|v| v.version_type == "release")
                .or_else(|| None)
                .ok_or_else(|| {
                    "No se encontró ninguna versión release compatible en Modrinth.".to_string()
                })?
        }
    };

    let file = selected_ver
        .files
        .iter()
        .find(|f| f.primary)
        .or_else(|| selected_ver.files.first())
        .ok_or_else(|| "La versión de Modrinth no contiene archivos descargables.".to_string())?;

    if file.filename.contains('/') || file.filename.contains('\\') || file.filename.contains("..") {
        return Err(format!("Nombre de archivo sospechoso desde Modrinth: {}", file.filename));
    }

    let expected_sha1 = file
        .sha1
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| s.len() == 40 && s.chars().all(|c| c.is_ascii_hexdigit()))
        .ok_or_else(|| {
            format!(
                "Modrinth no proporcionó un SHA-1 válido para '{}'; descarga bloqueada por integridad.",
                file.filename
            )
        })?;

    let target_dir = if ptype == "mod" {
        if !file.filename.ends_with(".jar") {
            return Err("Esta versión no ofrece un archivo .jar.".into());
        }
        if mc_version.is_some_and(|v| !v.is_empty() && !selected_ver.game_versions.iter().any(|g| g == v))
            || loader.is_some_and(|l| !matches!(l, "" | "all" | "vanilla") && !selected_ver.loaders.iter().any(|x| x.eq_ignore_ascii_case(l))) {
            return Err("La versión elegida no coincide con la instancia.".into());
        }
        super::workshop::mods_dir(mc_dir, &safe_folder)?
    } else {
        mc_dir.join("instances").join(&safe_folder).join(subdir)
    };
    let dest = target_dir.join(&file.filename);
    let client = build_http_client()?;
    let expected_size = (file.size > 0).then_some(file.size);
    let (bytes, downloaded) = if ptype == "mod" {
        if let Some(size) = super::http::file_matches_expected(&dest, Some(expected_sha1), expected_size).await {
            (size, false)
        } else {
            super::workshop::ensure_free(&target_dir, &file.filename)?;
            super::workshop::ensure_free(&target_dir.join(".quarantine"), &file.filename)?;
            tokio::fs::create_dir_all(&target_dir).await.map_err(|e| e.to_string())?;
            let stage = tempfile::NamedTempFile::new_in(&target_dir)
                .map_err(|e| e.to_string())?.into_temp_path();
            let result = download_verified_file(&client, &file.url, &stage, Some(expected_sha1), expected_size).await?;
            super::workshop::ensure_free(&target_dir, &file.filename)?;
            stage.persist_noclobber(&dest).map_err(|e| e.error.to_string())?;
            result
        }
    } else {
        download_verified_file(&client, &file.url, &dest, Some(expected_sha1), expected_size).await?
    };

    Ok(ModrinthInstallResult {
        project_id: selected_ver.project_id,
        version_id: selected_ver.id,
        version_number: selected_ver.version_number,
        file_name: file.filename.clone(),
        target_dir: target_dir.to_string_lossy().replace('\\', "/"),
        bytes,
        downloaded,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_modrinth_search_url_with_facets() {
        let req = ModrinthSearchRequest {
            query: "sodium".to_string(),
            project_type: "mod".to_string(),
            mc_version: Some("1.21.1".to_string()),
            loader: Some("fabric".to_string()),
            index: Some("downloads".to_string()),
            limit: Some(15),
        };
        let url = build_modrinth_search_url(&req).unwrap();
        assert!(url.starts_with("https://api.modrinth.com/v2/search?"));
        assert!(url.contains("query=sodium"));
        assert!(url.contains("project_type%3Amod"));
        assert!(url.contains("versions%3A1.21.1"));
        assert!(url.contains("categories%3Afabric"));
    }

    #[test]
    fn rejects_invalid_project_type() {
        let req = ModrinthSearchRequest {
            query: "test".to_string(),
            project_type: "plugin_invalid".to_string(),
            mc_version: None,
            loader: None,
            index: None,
            limit: None,
        };
        assert!(build_modrinth_search_url(&req).is_err());
    }
}
