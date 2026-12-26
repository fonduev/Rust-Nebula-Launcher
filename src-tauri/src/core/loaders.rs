use crate::core::http::build_http_client;
use crate::core::manifest::{validate_version_id, VersionMetadata};
use crate::core::{scan_sandbox_instances, validate_instance_folder, SandboxInstance};
use serde::{Deserialize, Serialize};
use std::path::Path;
use tokio::fs;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoaderVersionOption {
    pub version: String,
    pub stable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallLoaderRequest {
    pub loader: String, // "fabric" | "quilt"
    pub mc_version: String,
    pub loader_version: Option<String>,
    pub instance_name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawFabricLoaderEntry {
    loader: RawLoaderInner,
}

#[derive(Debug, Deserialize)]
struct RawLoaderInner {
    version: String,
    #[serde(default)]
    stable: bool,
}

pub async fn fetch_loader_versions(
    loader: &str,
    mc_version: &str,
) -> Result<Vec<LoaderVersionOption>, String> {
    validate_version_id(mc_version)?;
    let loader_lower = loader.trim().to_lowercase();
    let url = match loader_lower.as_str() {
        "fabric" => format!("https://meta.fabricmc.net/v2/versions/loader/{mc_version}"),
        "quilt" => format!("https://meta.quiltmc.org/v3/versions/loader/{mc_version}"),
        other => return Err(format!("Loader '{other}' aún no soportado (solo fabric/quilt en Fase 1B).")),
    };

    let client = build_http_client()?;
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("No se pudo consultar versiones de {loader_lower} ({mc_version}): {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "API {loader_lower} respondió HTTP {} para Minecraft {mc_version}",
            resp.status()
        ));
    }

    let parsed: Vec<RawFabricLoaderEntry> = resp
        .json()
        .await
        .map_err(|e| format!("JSON inválido de {loader_lower} meta: {e}"))?;

    Ok(parsed
        .into_iter()
        .map(|entry| LoaderVersionOption {
            version: entry.loader.version,
            stable: entry.loader.stable,
        })
        .collect())
}

pub async fn ensure_loader_profile_json(
    mc_dir: &Path,
    loader: &str,
    mc_version: &str,
    loader_version: &str,
) -> Result<String, String> {
    validate_version_id(mc_version)?;
    validate_version_id(loader_version)?;

    let loader_lower = loader.trim().to_lowercase();
    let (profile_id, url) = match loader_lower.as_str() {
        "fabric" => (
            format!("fabric-loader-{loader_version}-{mc_version}"),
            format!(
                "https://meta.fabricmc.net/v2/versions/loader/{mc_version}/{loader_version}/profile/json"
            ),
        ),
        "quilt" => (
            format!("quilt-loader-{loader_version}-{mc_version}"),
            format!(
                "https://meta.quiltmc.org/v3/versions/loader/{mc_version}/{loader_version}/profile/json"
            ),
        ),
        other => return Err(format!("Loader '{other}' no soportado en Fase 1B.")),
    };

    let json_path = mc_dir
        .join("versions")
        .join(&profile_id)
        .join(format!("{profile_id}.json"));

    if json_path.is_file() {
        if let Ok(raw) = fs::read_to_string(&json_path).await {
            if serde_json::from_str::<VersionMetadata>(&raw).is_ok() {
                return Ok(profile_id);
            }
        }
    }

    let client = build_http_client()?;
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Error descargando perfil {profile_id}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "No se pudo obtener el perfil JSON de {loader_lower} ({mc_version}/{loader_version}): HTTP {}",
            resp.status()
        ));
    }

    let raw_profile = resp
        .text()
        .await
        .map_err(|e| format!("Error leyendo perfil {profile_id}: {e}"))?;
    let parsed: VersionMetadata = serde_json::from_str(&raw_profile)
        .map_err(|e| format!("Perfil JSON de {profile_id} inválido: {e}"))?;

    if parsed.inherits_from.is_none() {
        return Err(format!("Perfil {profile_id} no declara inheritsFrom."));
    }

    if let Some(parent) = json_path.parent() {
        fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Error creando carpeta {}: {e}", parent.display()))?;
    }
    fs::write(&json_path, raw_profile)
        .await
        .map_err(|e| format!("Error guardando {}: {e}", json_path.display()))?;

    Ok(profile_id)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoaderInstanceFile {
    name: String,
    folder_name: String,
    mc_version: String,
    loader: String,
    loader_version: String,
    description: String,
    source: String,
    total_playtime_minutes: u64,
}

pub async fn install_loader_instance(
    mc_dir: &Path,
    req: InstallLoaderRequest,
) -> Result<SandboxInstance, String> {
    let loader_lower = req.loader.trim().to_lowercase();
    if loader_lower != "fabric" && loader_lower != "quilt" {
        return Err(format!(
            "Loader '{}' no soportado en Fase 1B (solo Fabric y Quilt).",
            req.loader
        ));
    }

    let selected_loader_ver = match req.loader_version.filter(|s| !s.trim().is_empty()) {
        Some(v) => v,
        None => {
            let options = fetch_loader_versions(&loader_lower, &req.mc_version).await?;
            options
                .iter()
                .find(|o| o.stable)
                .or_else(|| options.first())
                .map(|o| o.version.clone())
                .ok_or_else(|| {
                    format!(
                        "No hay versiones de {loader_lower} disponibles para Minecraft {}.",
                        req.mc_version
                    )
                })?
        }
    };

    let _profile_id =
        ensure_loader_profile_json(mc_dir, &loader_lower, &req.mc_version, &selected_loader_ver)
            .await?;

    let default_name = format!(
        "{} {}",
        if loader_lower == "fabric" {
            "Fabric"
        } else {
            "Quilt"
        },
        req.mc_version
    );
    let raw_folder = req
        .instance_name
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or(&default_name);
    let folder = validate_instance_folder(raw_folder)?;

    let inst_dir = mc_dir.join("instances").join(&folder);
    fs::create_dir_all(inst_dir.join("mods"))
        .await
        .map_err(|e| format!("Error creando carpeta mods en {}: {e}", inst_dir.display()))?;

    let meta_file = LoaderInstanceFile {
        name: folder.clone(),
        folder_name: folder.clone(),
        mc_version: req.mc_version,
        loader: loader_lower,
        loader_version: selected_loader_ver,
        description: "Instancia moddeada instalada con Nebula Launcher Rust.".to_string(),
        source: "nebula-meta".to_string(),
        total_playtime_minutes: 0,
    };

    let json = serde_json::to_string_pretty(&meta_file)
        .map_err(|e| format!("Error serializando instance.json: {e}"))?;
    fs::write(inst_dir.join("instance.json"), json)
        .await
        .map_err(|e| format!("Error guardando instance.json: {e}"))?;

    let all = scan_sandbox_instances(mc_dir);
    all.into_iter()
        .find(|i| i.folder_name == folder)
        .ok_or_else(|| "Instancia instalada pero no detectada al re-escanear.".to_string())
}
