use crate::core::http::{build_http_client, download_verified_file, file_matches_expected};
use crate::core::manifest::{
    ensure_version_chain_merged_with_mode, resolve_libraries, VersionMetadata,
};
use crate::core::zip_extract::extract_zip_natives;
use futures_util::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::fs;

pub const CANCELLED_DOWNLOAD_MSG: &str = "Descarga cancelada por el usuario.";

pub fn check_download_cancelled(cancel_flag: &AtomicBool) -> Result<(), String> {
    if cancel_flag.load(Ordering::Relaxed) {
        Err(CANCELLED_DOWNLOAD_MSG.to_string())
    } else {
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchProgressEvent {
    pub run_id: String,
    pub version_id: String,
    pub stage: String,
    pub message: String,
    pub completed: u64,
    pub total: u64,
    pub bytes_downloaded: u64,
    pub total_bytes: u64,
    pub percent: f64,
}

#[derive(Debug, Deserialize)]
struct AssetObject {
    hash: String,
    size: u64,
}

#[derive(Debug, Deserialize)]
struct AssetIndexJson {
    objects: HashMap<String, AssetObject>,
}

#[derive(Debug, Clone)]
pub struct PreparedVanillaFiles {
    pub version_meta: VersionMetadata,
    pub client_jar: PathBuf,
    pub natives_dir: PathBuf,
    pub classpath: Vec<PathBuf>,
    pub logging_xml_path: Option<PathBuf>,
    pub asset_index_id: String,
    pub downloaded_count: u64,
    pub cached_count: u64,
}

#[derive(Debug, Clone)]
struct DownloadItem {
    url: String,
    dest: PathBuf,
    sha1: Option<String>,
    size: Option<u64>,
}

fn emit_progress(
    app: Option<&AppHandle>,
    run_id: &str,
    version_id: &str,
    stage: &str,
    message: impl Into<String>,
    completed: u64,
    total: u64,
    bytes_downloaded: u64,
    total_bytes: u64,
) {
    let Some(app) = app else {
        return;
    };
    let percent = if total_bytes > 0 {
        ((bytes_downloaded as f64 / total_bytes as f64) * 100.0).clamp(0.0, 100.0)
    } else if total > 0 {
        ((completed as f64 / total as f64) * 100.0).clamp(0.0, 100.0)
    } else {
        0.0
    };

    let _ = app.emit(
        "launch-progress",
        LaunchProgressEvent {
            run_id: run_id.to_string(),
            version_id: version_id.to_string(),
            stage: stage.to_string(),
            message: message.into(),
            completed,
            total,
            bytes_downloaded,
            total_bytes,
            percent,
        },
    );
}

async fn ensure_file_with_offline_mode(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    expected_sha1: Option<&str>,
    expected_size: Option<u64>,
    offline_mode: bool,
    label: &str,
) -> Result<(u64, bool), String> {
    if offline_mode {
        if let Some(sz) = file_matches_expected(dest, expected_sha1, expected_size).await {
            return Ok((sz, false));
        }
        let name = dest
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("archivo");
        return Err(format!(
            "Modo sin conexión activo: falta '{label}' ({name}) en caché local. Conéctate una vez para prepararlo."
        ));
    }
    download_verified_file(client, url, dest, expected_sha1, expected_size).await
}

async fn run_parallel_downloads(
    app: Option<&AppHandle>,
    client: &reqwest::Client,
    run_id: &str,
    version_id: &str,
    stage: &str,
    stage_label: &str,
    items: Vec<DownloadItem>,
    concurrency: usize,
    cancel_flag: &Arc<AtomicBool>,
    offline_mode: bool,
) -> Result<(u64, u64), String> {
    check_download_cancelled(cancel_flag)?;
    let total_files = items.len() as u64;
    if total_files == 0 {
        return Ok((0, 0));
    }

    let total_bytes: u64 = items.iter().filter_map(|i| i.size).sum();
    let completed = Arc::new(AtomicU64::new(0));
    let bytes_done = Arc::new(AtomicU64::new(0));
    let downloaded_fresh = Arc::new(AtomicU64::new(0));
    let reused_cached = Arc::new(AtomicU64::new(0));

    emit_progress(
        app,
        run_id,
        version_id,
        stage,
        format!("{stage_label} (0/{total_files})..."),
        0,
        total_files,
        0,
        total_bytes,
    );

    let results: Vec<Result<(), String>> = stream::iter(items.into_iter().map(|item| {
        let app = app.cloned();
        let client = client.clone();
        let completed = completed.clone();
        let bytes_done = bytes_done.clone();
        let downloaded_fresh = downloaded_fresh.clone();
        let reused_cached = reused_cached.clone();
        let cancel_flag = cancel_flag.clone();
        let run_id = run_id.to_string();
        let version_id = version_id.to_string();
        let stage = stage.to_string();
        let stage_label = stage_label.to_string();

        async move {
            check_download_cancelled(&cancel_flag)?;
            let (sz, was_downloaded) = ensure_file_with_offline_mode(
                &client,
                &item.url,
                &item.dest,
                item.sha1.as_deref(),
                item.size,
                offline_mode,
                &stage,
            )
            .await?;
            check_download_cancelled(&cancel_flag)?;

            if was_downloaded {
                downloaded_fresh.fetch_add(1, Ordering::Relaxed);
            } else {
                reused_cached.fetch_add(1, Ordering::Relaxed);
            }

            let cur_done = completed.fetch_add(1, Ordering::Relaxed) + 1;
            let cur_bytes = bytes_done.fetch_add(item.size.unwrap_or(sz), Ordering::Relaxed)
                + item.size.unwrap_or(sz);

            // Emite periódicamente para mantener fluidez sin saturar IPC con miles de assets
            if cur_done == total_files || cur_done % 10 == 0 || total_files <= 60 {
                emit_progress(
                    app.as_ref(),
                    &run_id,
                    &version_id,
                    &stage,
                    format!("{stage_label} ({cur_done}/{total_files})"),
                    cur_done,
                    total_files,
                    cur_bytes,
                    total_bytes,
                );
            }

            Ok(())
        }
    }))
    .buffer_unordered(concurrency)
    .collect()
    .await;

    for res in results {
        res?;
    }

    Ok((
        downloaded_fresh.load(Ordering::Relaxed),
        reused_cached.load(Ordering::Relaxed),
    ))
}

/// NeoForge (BootstrapLauncher) carga el JAR SRG de Minecraft como módulo `minecraft`.
/// Si se añade `versions/<mc>/<mc>.jar` al classpath con nombre distinto a `ignoreList`,
/// Java lo convierte en un módulo automático (`_1._21._1`) causando `ResolutionException`.
pub fn should_include_client_jar_in_classpath(version_id: &str, main_class: &str) -> bool {
    let id_low = version_id.to_lowercase();
    let is_neoforge = id_low.contains("neoforge")
        && main_class == "cpw.mods.bootstraplauncher.BootstrapLauncher";
    !is_neoforge
}

pub async fn prepare_version_files(
    app: &AppHandle,
    mc_dir: &Path,
    run_id: &str,
    version_id: &str,
    cancel_flag: &Arc<AtomicBool>,
) -> Result<PreparedVanillaFiles, String> {
    prepare_version_files_with_mode(app, mc_dir, run_id, version_id, cancel_flag, false).await
}

pub async fn prepare_version_files_with_mode(
    app: &AppHandle,
    mc_dir: &Path,
    run_id: &str,
    version_id: &str,
    cancel_flag: &Arc<AtomicBool>,
    offline_mode: bool,
) -> Result<PreparedVanillaFiles, String> {
    prepare_version_files_with_mode_opt(Some(app), mc_dir, run_id, version_id, cancel_flag, offline_mode).await
}

pub(crate) async fn prepare_version_files_with_mode_opt(
    app: Option<&AppHandle>,
    mc_dir: &Path,
    run_id: &str,
    version_id: &str,
    cancel_flag: &Arc<AtomicBool>,
    offline_mode: bool,
) -> Result<PreparedVanillaFiles, String> {
    check_download_cancelled(cancel_flag)?;
    let client = build_http_client()?;

    emit_progress(
        app,
        run_id,
        version_id,
        "manifest",
        format!("Leyendo metadatos y cadena inheritsFrom de {version_id}..."),
        0,
        1,
        0,
        0,
    );

    let merged =
        ensure_version_chain_merged_with_mode(&client, mc_dir, version_id, offline_mode).await?;
    let meta = merged.meta;
    let client_jar_id = merged.client_jar_version_id;
    let mut downloaded_count = 0u64;
    let mut cached_count = 0u64;

    // 1. Client JAR (usa el ID base heredado cuando es Fabric/Quilt)
    let client_dl = meta
        .downloads
        .as_ref()
        .and_then(|d| d.client.as_ref())
        .ok_or_else(|| format!("La versión '{version_id}' no define descarga de client.jar."))?;
    let client_jar = mc_dir
        .join("versions")
        .join(&client_jar_id)
        .join(format!("{client_jar_id}.jar"));

    emit_progress(
        app,
        run_id,
        version_id,
        "client",
        format!("Verificando/descargando client.jar de {client_jar_id}..."),
        0,
        1,
        0,
        client_dl.size.unwrap_or(0),
    );
    let (client_sz, client_fresh) = ensure_file_with_offline_mode(
        &client,
        &client_dl.url,
        &client_jar,
        client_dl.sha1.as_deref(),
        client_dl.size,
        offline_mode,
        "client.jar",
    )
    .await?;
    if client_fresh {
        downloaded_count += 1;
    } else {
        cached_count += 1;
    }
    emit_progress(
        app,
        run_id,
        version_id,
        "client",
        format!("client.jar verificado (SHA-1 OK, {} MB)", client_sz / (1024 * 1024)),
        1,
        1,
        client_sz,
        client_sz,
    );

    // 2. Logging XML (opcional)
    let logging_xml_path = if let Some(logging_client) =
        meta.logging.as_ref().and_then(|l| l.client.as_ref())
    {
        let log_path = mc_dir
            .join("assets")
            .join("log_configs")
            .join(&logging_client.file.id);
        let (_, fresh) = ensure_file_with_offline_mode(
            &client,
            &logging_client.file.url,
            &log_path,
            Some(&logging_client.file.sha1),
            Some(logging_client.file.size),
            offline_mode,
            "log_config",
        )
        .await?;
        if fresh {
            downloaded_count += 1;
        } else {
            cached_count += 1;
        }
        Some(log_path)
    } else {
        None
    };

    // 3. Librerías del sistema + extracción de nativos heredados si existen
    let resolved_libs = resolve_libraries(mc_dir, &meta);
    let lib_items: Vec<DownloadItem> = resolved_libs
        .iter()
        .filter_map(|lib| {
            lib.url.as_ref().map(|u| DownloadItem {
                url: u.clone(),
                dest: lib.jar_path.clone(),
                sha1: lib.sha1.clone(),
                size: lib.size,
            })
        })
        .collect();

    let (lib_dl, lib_cached) = run_parallel_downloads(
        app,
        &client,
        run_id,
        version_id,
        "libraries",
        "Verificando/descargando librerías",
        lib_items,
        12,
        cancel_flag,
        offline_mode,
    )
    .await?;
    downloaded_count += lib_dl;
    cached_count += lib_cached;

    let natives_dir = mc_dir.join("versions").join(&meta.id).join("natives");
    fs::create_dir_all(&natives_dir)
        .await
        .map_err(|e| format!("No se pudo crear carpeta natives {}: {e}", natives_dir.display()))?;

    for lib in &resolved_libs {
        if lib.extract_natives && lib.jar_path.is_file() {
            let jar_path = lib.jar_path.clone();
            let dest = natives_dir.clone();
            let excludes = lib.extract_excludes.clone();
            tokio::task::spawn_blocking(move || extract_zip_natives(&jar_path, &dest, &excludes))
                .await
                .map_err(|e| format!("Fallo en hilo de extracción nativa: {e}"))??;
        }
    }

    // 4. Índice de Assets y descarga paralela con SHA-1
    let asset_index_meta = meta
        .asset_index
        .as_ref()
        .ok_or_else(|| format!("La versión '{}' no contiene assetIndex.", meta.id))?;
    let asset_index_path = mc_dir
        .join("assets")
        .join("indexes")
        .join(format!("{}.json", asset_index_meta.id));

    let (_, idx_fresh) = ensure_file_with_offline_mode(
        &client,
        &asset_index_meta.url,
        &asset_index_path,
        Some(&asset_index_meta.sha1),
        Some(asset_index_meta.size),
        offline_mode,
        "asset_index",
    )
    .await?;
    if idx_fresh {
        downloaded_count += 1;
    } else {
        cached_count += 1;
    }

    let raw_asset_index = fs::read_to_string(&asset_index_path)
        .await
        .map_err(|e| format!("Error leyendo índice de assets: {e}"))?;
    let parsed_assets: AssetIndexJson = serde_json::from_str(&raw_asset_index)
        .map_err(|e| format!("Índice de assets inválido: {e}"))?;

    let mut seen_hashes: HashMap<String, DownloadItem> = HashMap::new();
    for obj in parsed_assets.objects.into_values() {
        if obj.hash.len() < 2 {
            continue;
        }
        let prefix = &obj.hash[..2];
        seen_hashes.entry(obj.hash.clone()).or_insert_with(|| DownloadItem {
            url: format!("https://resources.download.minecraft.net/{prefix}/{}", obj.hash),
            dest: mc_dir.join("assets").join("objects").join(prefix).join(&obj.hash),
            sha1: Some(obj.hash.clone()),
            size: Some(obj.size),
        });
    }
    let asset_items: Vec<DownloadItem> = seen_hashes.into_values().collect();
    let (asset_dl, asset_cached) = run_parallel_downloads(
        app,
        &client,
        run_id,
        version_id,
        "assets",
        "Verificando/descargando assets",
        asset_items,
        16,
        cancel_flag,
        offline_mode,
    )
    .await?;
    downloaded_count += asset_dl;
    cached_count += asset_cached;

    let mut classpath: Vec<PathBuf> = resolved_libs
        .into_iter()
        .filter(|l| l.add_to_classpath)
        .map(|l| l.jar_path)
        .collect();
    if should_include_client_jar_in_classpath(&meta.id, &meta.main_class) {
        classpath.push(client_jar.clone());
    }

    emit_progress(
        app,
        run_id,
        version_id,
        "ready",
        format!(
            "Archivos listos ({downloaded_count} descargados, {cached_count} en caché SHA-1)"
        ),
        1,
        1,
        1,
        1,
    );

    Ok(PreparedVanillaFiles {
        version_meta: meta.clone(),
        client_jar,
        natives_dir,
        classpath,
        logging_xml_path,
        asset_index_id: asset_index_meta.id.clone(),
        downloaded_count,
        cached_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn omits_vanilla_client_jar_for_neoforge_bootstraplauncher() {
        assert!(!should_include_client_jar_in_classpath(
            "neoforge-21.1.268",
            "cpw.mods.bootstraplauncher.BootstrapLauncher"
        ));
        assert!(should_include_client_jar_in_classpath(
            "1.21.1",
            "net.minecraft.client.main.Main"
        ));
        assert!(should_include_client_jar_in_classpath(
            "fabric-loader-0.20.1-1.21.1",
            "net.fabricmc.loader.impl.launch.knot.KnotClient"
        ));
    }

    #[test]
    fn check_download_cancelled_respects_atomic_flag() {
        let flag = AtomicBool::new(false);
        assert!(check_download_cancelled(&flag).is_ok());
        flag.store(true, Ordering::SeqCst);
        assert_eq!(check_download_cancelled(&flag).unwrap_err(), CANCELLED_DOWNLOAD_MSG);
    }
}
