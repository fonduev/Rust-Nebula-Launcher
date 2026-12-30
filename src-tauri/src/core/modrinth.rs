use crate::core::http::{
    build_http_client, compute_sha1_file_sync, download_verified_file_with_hashes,
};
use crate::core::validate_instance_folder;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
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
    #[serde(default)]
    pub sha512: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthDependency {
    pub project_id: Option<String>,
    pub version_id: Option<String>,
    pub dependency_type: String, // "required" | "optional" | "incompatible" | "embedded"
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
    #[serde(default)]
    pub dependencies: Vec<ModrinthDependency>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModUpdateEntry {
    pub current_filename: String,
    pub project_id: String,
    pub current_version: String,
    pub latest_version: String,
    pub latest_version_id: String,
    pub latest_filename: String,
    pub download_url: String,
    pub size: u64,
    pub sha1: String,
    pub sha512: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModBulkUpdateResult {
    pub updated: Vec<String>,
    pub skipped: Vec<String>,
    pub failed: Option<String>,
    pub rolled_back: bool,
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
    #[serde(default)]
    pub dependencies_installed: Vec<String>,
    #[serde(default)]
    pub dependencies_skipped: Vec<String>,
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
    sha512: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawDependency {
    project_id: Option<String>,
    version_id: Option<String>,
    #[serde(default)]
    dependency_type: String,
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
    #[serde(default)]
    dependencies: Vec<RawDependency>,
}

fn convert_raw_version(v: RawVersion) -> ModrinthVersionEntry {
    ModrinthVersionEntry {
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
                sha1: f.hashes.as_ref().and_then(|h| h.sha1.clone()),
                sha512: f.hashes.and_then(|h| h.sha512),
            })
            .collect(),
        dependencies: v
            .dependencies
            .into_iter()
            .map(|d| ModrinthDependency {
                project_id: d.project_id,
                version_id: d.version_id,
                dependency_type: d.dependency_type,
            })
            .collect(),
    }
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

    Ok(raw.into_iter().map(convert_raw_version).collect())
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
    Ok(convert_raw_version(v))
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
                    sha512: f.hashes.as_ref().and_then(|h| h.sha512.clone()),
                },
            );
        }
    }
    Ok(out)
}

/// Planifica el orden de instalación de dependencias requeridas evitando ciclos y duplicados.
pub fn plan_required_dependencies(
    root_project_id: &str,
    root_deps: &[ModrinthDependency],
    graph: &HashMap<String, Vec<ModrinthDependency>>,
    already_installed_projects: &HashSet<String>,
) -> (Vec<String>, Vec<String>) {
    let mut visited: HashSet<String> = HashSet::new();
    visited.insert(root_project_id.to_string());
    let mut queue: VecDeque<String> = VecDeque::new();
    let mut to_install: Vec<String> = Vec::new();
    let mut skipped: Vec<String> = Vec::new();

    for dep in root_deps {
        if dep.dependency_type.eq_ignore_ascii_case("required") {
            if let Some(pid) = dep.project_id.as_deref().filter(|s| !s.trim().is_empty()) {
                if visited.insert(pid.to_string()) {
                    queue.push_back(pid.to_string());
                }
            }
        }
    }

    while let Some(pid) = queue.pop_front() {
        if already_installed_projects.contains(&pid) {
            skipped.push(pid);
            continue;
        }
        to_install.push(pid.clone());
        if let Some(children) = graph.get(&pid) {
            for dep in children {
                if dep.dependency_type.eq_ignore_ascii_case("required") {
                    if let Some(cid) = dep.project_id.as_deref().filter(|s| !s.trim().is_empty()) {
                        if visited.insert(cid.to_string()) {
                            queue.push_back(cid.to_string());
                        }
                    }
                }
            }
        }
    }

    (to_install, skipped)
}

async fn download_mod_file_verified(
    client: &reqwest::Client,
    target_dir: &Path,
    file: &ModrinthFileEntry,
    is_mod: bool,
) -> Result<(u64, bool), String> {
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
    let expected_sha512 = file
        .sha512
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| s.len() == 128 && s.chars().all(|c| c.is_ascii_hexdigit()));
    let dest = target_dir.join(&file.filename);
    let expected_size = (file.size > 0).then_some(file.size);
    if is_mod {
        if let Some(size) =
            super::http::file_matches_expected_with_hashes(&dest, Some(expected_sha1), expected_sha512, expected_size)
                .await
        {
            return Ok((size, false));
        }
        super::workshop::ensure_free(target_dir, &file.filename)?;
        super::workshop::ensure_free(&target_dir.join(".quarantine"), &file.filename)?;
        tokio::fs::create_dir_all(target_dir)
            .await
            .map_err(|e| e.to_string())?;
        let stage = tempfile::NamedTempFile::new_in(target_dir)
            .map_err(|e| e.to_string())?
            .into_temp_path();
        let result = download_verified_file_with_hashes(
            client,
            &file.url,
            &stage,
            Some(expected_sha1),
            expected_sha512,
            expected_size,
        )
        .await?;
        super::workshop::ensure_free(target_dir, &file.filename)?;
        stage
            .persist_noclobber(&dest)
            .map_err(|e| e.error.to_string())?;
        Ok(result)
    } else {
        download_verified_file_with_hashes(
            client,
            &file.url,
            &dest,
            Some(expected_sha1),
            expected_sha512,
            expected_size,
        )
        .await
    }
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
    install_modrinth_project_with_deps(
        mc_dir,
        instance_folder,
        project_id,
        project_type,
        version_id,
        mc_version,
        loader,
        true,
    )
    .await
}

pub async fn install_modrinth_project_with_deps(
    mc_dir: &Path,
    instance_folder: &str,
    project_id: &str,
    project_type: &str,
    version_id: Option<&str>,
    mc_version: Option<&str>,
    loader: Option<&str>,
    install_deps: bool,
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

    let client = build_http_client()?;
    let (bytes, downloaded) =
        download_mod_file_verified(&client, &target_dir, file, ptype == "mod").await?;

    let mut dependencies_installed = Vec::new();
    let mut dependencies_skipped = Vec::new();

    if ptype == "mod" && install_deps && !selected_ver.dependencies.is_empty() {
        let mut installed_sha1s: HashSet<String> = HashSet::new();
        if let Ok(rd) = std::fs::read_dir(&target_dir) {
            for e in rd.flatten() {
                let p = e.path();
                if p.is_file() && p.extension().and_then(|s| s.to_str()) == Some("jar") {
                    if let Ok(h) = compute_sha1_file_sync(&p) {
                        installed_sha1s.insert(h.to_ascii_lowercase());
                    }
                }
            }
        }
        let mut visited: HashSet<String> = HashSet::new();
        visited.insert(selected_ver.project_id.clone());
        let mut queue: VecDeque<(Option<String>, Option<String>)> = VecDeque::new();
        for dep in &selected_ver.dependencies {
            if dep.dependency_type.eq_ignore_ascii_case("required") {
                queue.push_back((dep.project_id.clone(), dep.version_id.clone()));
            }
        }
        let mut steps = 0usize;
        while let Some((dep_pid_opt, dep_vid_opt)) = queue.pop_front() {
            if steps >= 24 {
                break;
            }
            let dep_ver = if let Some(vid) = dep_vid_opt.as_deref().filter(|s| !s.trim().is_empty()) {
                match get_modrinth_version_by_id(vid).await {
                    Ok(v) => v,
                    Err(_) => continue,
                }
            } else if let Some(pid) = dep_pid_opt.as_deref().filter(|s| !s.trim().is_empty()) {
                if !visited.insert(pid.to_string()) {
                    continue;
                }
                let Ok(vers) = get_modrinth_project_versions(pid, mc_version, loader).await else {
                    continue;
                };
                match vers
                    .into_iter()
                    .find(|v| v.version_type == "release")
                {
                    Some(v) => v,
                    None => continue,
                }
            } else {
                continue;
            };
            visited.insert(dep_ver.project_id.clone());
            steps += 1;
            let Some(df) = dep_ver.files.iter().find(|f| f.primary).or_else(|| dep_ver.files.first()) else {
                continue;
            };
            let sha_lower = df.sha1.as_deref().map(|s| s.to_ascii_lowercase());
            if !df.filename.ends_with(".jar") {
                continue;
            }
            if sha_lower.as_deref().is_some_and(|h| installed_sha1s.contains(h))
                || target_dir.join(&df.filename).exists()
                || target_dir.join(format!("{}.disabled", df.filename)).exists()
            {
                dependencies_skipped.push(df.filename.clone());
                continue;
            }
            if let Ok((_, true)) = download_mod_file_verified(&client, &target_dir, df, true).await {
                if let Some(h) = sha_lower {
                    installed_sha1s.insert(h);
                }
                dependencies_installed.push(df.filename.clone());
                for sub_dep in &dep_ver.dependencies {
                    if sub_dep.dependency_type.eq_ignore_ascii_case("required") {
                        queue.push_back((sub_dep.project_id.clone(), sub_dep.version_id.clone()));
                    }
                }
            }
        }
    }

    Ok(ModrinthInstallResult {
        project_id: selected_ver.project_id,
        version_id: selected_ver.id,
        version_number: selected_ver.version_number,
        file_name: file.filename.clone(),
        target_dir: target_dir.to_string_lossy().replace('\\', "/"),
        bytes,
        downloaded,
        dependencies_installed,
        dependencies_skipped,
    })
}

pub async fn check_instance_mod_updates(
    mc_dir: &Path,
    instance_folder: &str,
    mc_version: &str,
    loader: &str,
) -> Result<Vec<ModUpdateEntry>, String> {
    let dir = super::workshop::mods_dir(mc_dir, instance_folder)?;
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let ldr = loader.trim().to_lowercase();
    if !matches!(ldr.as_str(), "fabric" | "quilt" | "forge" | "neoforge") {
        return Ok(Vec::new());
    }

    let hashes_and_files: Vec<(String, String)> = tokio::task::spawn_blocking(move || {
        let mut out = Vec::new();
        if let Ok(rd) = std::fs::read_dir(&dir) {
            for entry in rd.flatten() {
                let p = entry.path();
                if !p.is_file() || p.is_symlink() {
                    continue;
                }
                let Some(fname) = p.file_name().and_then(|s| s.to_str()).map(str::to_string) else {
                    continue;
                };
                if !fname.ends_with(".jar") {
                    continue;
                }
                if let Ok(sha1) = compute_sha1_file_sync(&p) {
                    out.push((sha1.to_ascii_lowercase(), fname));
                }
            }
        }
        out
    })
    .await
    .map_err(|e| format!("Error leyendo mods locales: {e}"))?;

    if hashes_and_files.is_empty() {
        return Ok(Vec::new());
    }
    let hash_to_file: HashMap<String, String> = hashes_and_files.iter().cloned().collect();
    let hashes: Vec<String> = hash_to_file.keys().cloned().collect();
    let client = build_http_client()?;

    // 1. Versiones actuales instaladas
    let cur_resp = client
        .post(format!("{MODRINTH_API_BASE}/version_files"))
        .json(&serde_json::json!({ "hashes": hashes, "algorithm": "sha1" }))
        .send()
        .await
        .map_err(|e| format!("Error consultando versiones actuales en Modrinth: {e}"))?;
    if !cur_resp.status().is_success() {
        return Err(format!("Modrinth version_files respondió HTTP {}", cur_resp.status()));
    }
    let current_map: HashMap<String, RawVersion> = cur_resp
        .json()
        .await
        .map_err(|e| format!("JSON inválido de version_files: {e}"))?;

    // 2. Últimas versiones compatibles
    let upd_resp = client
        .post(format!("{MODRINTH_API_BASE}/version_files/update"))
        .json(&serde_json::json!({
            "hashes": hashes,
            "algorithm": "sha1",
            "loaders": [ldr],
            "game_versions": [mc_version.trim()]
        }))
        .send()
        .await
        .map_err(|e| format!("Error buscando actualizaciones en Modrinth: {e}"))?;
    if !upd_resp.status().is_success() {
        return Err(format!("Modrinth update respondió HTTP {}", upd_resp.status()));
    }
    let latest_map: HashMap<String, RawVersion> = upd_resp
        .json()
        .await
        .map_err(|e| format!("JSON inválido de version_files/update: {e}"))?;

    let mut updates = Vec::new();
    for (sha1, latest) in latest_map {
        let Some(current) = current_map.get(&sha1) else {
            continue;
        };
        if latest.id == current.id {
            continue;
        }
        let Some(fname) = hash_to_file.get(&sha1) else {
            continue;
        };
        let Some(lf) = latest.files.iter().find(|f| f.primary).or_else(|| latest.files.first()) else {
            continue;
        };
        if !lf.filename.ends_with(".jar") {
            continue;
        }
        let Some(new_sha1) = lf.hashes.as_ref().and_then(|h| h.sha1.clone()) else {
            continue;
        };
        if new_sha1.eq_ignore_ascii_case(&sha1) {
            continue;
        }
        updates.push(ModUpdateEntry {
            current_filename: fname.clone(),
            project_id: latest.project_id.clone(),
            current_version: current.version_number.clone(),
            latest_version: latest.version_number.clone(),
            latest_version_id: latest.id.clone(),
            latest_filename: lf.filename.clone(),
            download_url: lf.url.clone(),
            size: lf.size,
            sha1: new_sha1,
            sha512: lf.hashes.as_ref().and_then(|h| h.sha512.clone()),
        });
    }
    updates.sort_by(|a, b| a.current_filename.to_lowercase().cmp(&b.current_filename.to_lowercase()));
    Ok(updates)
}

pub async fn update_instance_mods(
    mc_dir: &Path,
    instance_folder: &str,
    updates: &[ModUpdateEntry],
) -> Result<ModBulkUpdateResult, String> {
    let dir = super::workshop::mods_dir(mc_dir, instance_folder)?;
    if updates.is_empty() {
        return Ok(ModBulkUpdateResult {
            updated: Vec::new(),
            skipped: Vec::new(),
            failed: None,
            rolled_back: false,
        });
    }
    let client = build_http_client()?;
    let backup_dir = dir.join(".update-backup");
    let _ = tokio::fs::remove_dir_all(&backup_dir).await;
    tokio::fs::create_dir_all(&backup_dir)
        .await
        .map_err(|e| format!("No se pudo preparar respaldo temporal: {e}"))?;

    // Descargar y verificar TODOS antes de tocar los archivos actuales
    let mut staged: Vec<(ModUpdateEntry, std::path::PathBuf)> = Vec::new();
    for upd in updates {
        if super::workshop::validate_name(&upd.current_filename).is_err()
            || super::workshop::validate_name(&upd.latest_filename).is_err()
            || !upd.download_url.starts_with("https://")
        {
            let _ = tokio::fs::remove_dir_all(&backup_dir).await;
            return Err(format!("Actualización rechazada por seguridad: {}", upd.latest_filename));
        }
        let stage_path = backup_dir.join(format!("new-{}", upd.latest_filename));
        match download_verified_file_with_hashes(
            &client,
            &upd.download_url,
            &stage_path,
            Some(&upd.sha1),
            upd.sha512.as_deref(),
            (upd.size > 0).then_some(upd.size),
        )
        .await
        {
            Ok(_) => staged.push((upd.clone(), stage_path)),
            Err(err) => {
                let _ = tokio::fs::remove_dir_all(&backup_dir).await;
                return Ok(ModBulkUpdateResult {
                    updated: Vec::new(),
                    skipped: updates.iter().map(|u| u.current_filename.clone()).collect(),
                    failed: Some(err),
                    rolled_back: true,
                });
            }
        }
    }

    // Reemplazo con respaldo temporal para revertir si falla algún movimiento
    let mut applied_backups: Vec<(std::path::PathBuf, std::path::PathBuf, std::path::PathBuf)> = Vec::new();
    let mut updated = Vec::new();
    for (upd, stage_path) in staged {
        let old_dest = dir.join(&upd.current_filename);
        let new_dest = dir.join(&upd.latest_filename);
        let bkp_path = backup_dir.join(format!("old-{}", upd.current_filename));
        if old_dest.exists() {
            if let Err(err) = tokio::fs::rename(&old_dest, &bkp_path).await {
                for (bkp, old_d, new_d) in applied_backups.into_iter().rev() {
                    let _ = tokio::fs::remove_file(&new_d).await;
                    let _ = tokio::fs::rename(&bkp, &old_d).await;
                }
                let _ = tokio::fs::remove_dir_all(&backup_dir).await;
                return Ok(ModBulkUpdateResult {
                    updated: Vec::new(),
                    skipped: Vec::new(),
                    failed: Some(format!("No se pudo respaldar {}: {err}", upd.current_filename)),
                    rolled_back: true,
                });
            }
        }
        if let Err(err) = tokio::fs::rename(&stage_path, &new_dest).await {
            if bkp_path.exists() {
                let _ = tokio::fs::rename(&bkp_path, &old_dest).await;
            }
            for (bkp, old_d, new_d) in applied_backups.into_iter().rev() {
                let _ = tokio::fs::remove_file(&new_d).await;
                let _ = tokio::fs::rename(&bkp, &old_d).await;
            }
            let _ = tokio::fs::remove_dir_all(&backup_dir).await;
            return Ok(ModBulkUpdateResult {
                updated: Vec::new(),
                skipped: Vec::new(),
                failed: Some(format!("No se pudo aplicar {}: {err}", upd.latest_filename)),
                rolled_back: true,
            });
        }
        applied_backups.push((bkp_path, old_dest, new_dest));
        updated.push(format!("{} → {}", upd.current_filename, upd.latest_filename));
    }

    let _ = tokio::fs::remove_dir_all(&backup_dir).await;
    Ok(ModBulkUpdateResult {
        updated,
        skipped: Vec::new(),
        failed: None,
        rolled_back: false,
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

    #[test]
    fn dependency_planner_detects_cycles_duplicates_and_skips_installed() {
        let root_deps = vec![
            ModrinthDependency {
                project_id: Some("fabric-api".into()),
                version_id: None,
                dependency_type: "required".into(),
            },
            ModrinthDependency {
                project_id: Some("opt-mod".into()),
                version_id: None,
                dependency_type: "optional".into(),
            },
            ModrinthDependency {
                project_id: Some("already-here".into()),
                version_id: None,
                dependency_type: "required".into(),
            },
        ];
        let mut graph = HashMap::new();
        graph.insert(
            "fabric-api".to_string(),
            vec![
                ModrinthDependency {
                    project_id: Some("root-mod".into()), // cycle to root
                    version_id: None,
                    dependency_type: "required".into(),
                },
                ModrinthDependency {
                    project_id: Some("cloth-config".into()),
                    version_id: None,
                    dependency_type: "required".into(),
                },
            ],
        );
        graph.insert(
            "cloth-config".to_string(),
            vec![ModrinthDependency {
                project_id: Some("fabric-api".into()), // cycle back to sibling
                version_id: None,
                dependency_type: "required".into(),
            }],
        );
        let installed: HashSet<String> = ["already-here".to_string()].into_iter().collect();
        let (to_install, skipped) =
            plan_required_dependencies("root-mod", &root_deps, &graph, &installed);
        assert_eq!(to_install, vec!["fabric-api", "cloth-config"]);
        assert_eq!(skipped, vec!["already-here"]);
    }
}
