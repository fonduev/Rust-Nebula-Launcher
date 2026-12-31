use crate::core::auth::{
    build_accounts_snapshot, remove_account, set_active_account, start_microsoft_pkce_login,
    AccountsSnapshot, AuthFlowState,
};
use crate::core::vault::{
    has_verified_minecraft_account, has_verified_vault_minecraft_account, load_accounts_store,
};
use crate::core::cleaner::{
    clean_sandbox_targets, preview_sandbox_cleanup, CleanerPreview, CleanerResult,
};
use crate::core::curseforge::{get_default_curseforge_status, CurseForgeProxyStatus};
use crate::core::discord_rpc::{DiscordRpcManager, DiscordRpcStatus};
use crate::core::java::{
    check_java_compatibility, detect_installed_javas_with_data_dir,
    download_and_install_adoptium_java, JavaCompatibilityReport, JavaRuntime,
};
use crate::core::launcher::{
    launch_game_flow, stop_running_game, LaunchGameRequest, LaunchStartedResponse, LauncherState,
};
use crate::core::loaders::{
    fetch_loader_versions, install_loader_instance, InstallLoaderRequest, LoaderVersionOption,
};
use crate::core::manifest::{fetch_version_manifest_v2, VersionManifestOverview};
use crate::core::migration::{
    inspect_electron_migration, migrate_from_electron, save_launcher_config,
    ElectronMigrationResult, ElectronMigrationStatus, LauncherConfig,
};
use crate::core::modpacks::{
    delete_instance_in_sandbox, delete_instance_mod, delete_quarantined_mod,
    export_instance_mrpack, export_instance_zip,
    generate_share_code, import_local_modpack_bytes, import_local_modpack_path,
    install_modrinth_modpack, list_instance_mods, list_quarantined_mods, quarantine_instance_mod,
    redeem_share_code, restore_quarantined_mod, ExportInstanceZipResult,
    InstalledModEntry, ModpackImportResult, ShareCodeResult,
};
use crate::core::modrinth::{
    check_instance_mod_updates, get_modrinth_project_versions,
    install_modrinth_project_with_deps, search_modrinth, update_instance_mods,
    ModBulkUpdateResult, ModUpdateEntry, ModrinthInstallResult, ModrinthProjectSummary,
    ModrinthSearchRequest, ModrinthVersionEntry,
};
use crate::core::options::{
    apply_fps_preset, get_game_options, save_game_options, GameOptions,
};
use crate::core::screenshots::{
    copy_screenshot_to_clipboard, delete_screenshot, list_all_screenshots, list_screenshots,
    reveal_screenshot, upload_screenshot_catbox, MultiInstanceScreenshotEntry, ScreenshotEntry,
};
use crate::core::servers::{
    add_instance_server, delete_instance_server, list_instance_servers, ping_server_slp,
    reorder_instance_servers, save_instance_servers, update_instance_server, SavedServerEntry,
    ServerPingResult,
};
use crate::core::skins::{
    fetch_player_skin_from_mojang, save_local_skin_png, upload_skin_to_mojang,
    validate_skin_png_bytes, FetchedSkinResult, SavedSkinResult,
};
use crate::core::social::{build_mock_social_snapshot, SocialSnapshot};
use crate::core::stats::{
    compute_instances_disk_usage, load_stats_dashboard, read_system_hardware, reset_stats_file,
    InstanceDiskUsage, StatsDashboard, SystemHardwareInfo,
};
use crate::core::supabase::{
    get_nebula_frontend_session, link_microsoft_to_nebula_account, login_nebula_account,
    request_nebula_password_reset, resend_nebula_verification, signup_nebula_account,
    unlink_microsoft_from_nebula_account, update_nebula_username, upload_nebula_skin,
    MicrosoftLinkResult, NebulaAuthResponse, NebulaFrontendSession,
};
use crate::core::updater::{check_for_updates, UpdateCheckResult};
use crate::core::worlds::{
    backup_all_worlds_async, backup_world_async, delete_world_async, export_world_async,
    list_instance_worlds, validate_world_folder, SavedWorldSummary, WorldArchiveResult,
};
use crate::core::{
    self, create_vanilla_instance_in_sandbox, resolve_launcher_data_dir, resolve_sandbox_mc_dir,
    AppBootstrap, SandboxInstance,
};
use std::sync::Arc;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn get_app_bootstrap(
    rpc: State<'_, Arc<DiscordRpcManager>>,
) -> Result<AppBootstrap, String> {
    let rpc_status = rpc.status().await;
    tokio::task::spawn_blocking(move || core::build_bootstrap(rpc_status))
        .await
        .map_err(|e| format!("Error construyendo bootstrap: {e}"))
}

#[tauri::command]
pub fn is_offline_mode_unlocked(has_verified_minecraft_ownership: bool) -> bool {
    core::is_offline_allowed(has_verified_minecraft_ownership)
}

#[tauri::command]
pub async fn fetch_vanilla_versions(force_refresh: bool) -> Result<VersionManifestOverview, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    fetch_version_manifest_v2(&mc_dir, force_refresh).await
}

#[tauri::command]
pub async fn detect_javas() -> Result<Vec<JavaRuntime>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    tokio::task::spawn_blocking(move || {
        detect_installed_javas_with_data_dir(Some(&mc_dir), Some(&data_dir))
    })
    .await
    .map_err(|e| format!("Error escaneando Java: {e}"))
}

#[tauri::command]
pub async fn check_version_java(required_major: u32) -> Result<JavaCompatibilityReport, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    let runtimes = tokio::task::spawn_blocking(move || {
        detect_installed_javas_with_data_dir(Some(&mc_dir), Some(&data_dir))
    })
    .await
    .map_err(|e| format!("Error escaneando Java: {e}"))?;
    Ok(check_java_compatibility(required_major, &runtimes))
}

#[tauri::command]
pub async fn set_instance_java_path_cmd(
    instance_folder: String,
    java_path: Option<String>,
) -> Result<SandboxInstance, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    tokio::task::spawn_blocking(move || {
        core::set_instance_java_path(&mc_dir, &instance_folder, java_path.as_deref())
    })
    .await
    .map_err(|e| format!("Error guardando Java de la instancia: {e}"))?
}

#[tauri::command]
pub async fn download_adoptium_java_cmd(
    app: AppHandle,
    major_version: u32,
) -> Result<JavaRuntime, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    download_and_install_adoptium_java(Some(&app), &data_dir, major_version).await
}

#[tauri::command]
pub async fn get_version_panoramas_cmd(
    mc_versions: Vec<String>,
) -> Result<std::collections::HashMap<String, String>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    tokio::task::spawn_blocking(move || {
        crate::core::version_panoramas::load_version_panoramas_map(&mc_dir, &data_dir, &mc_versions)
    })
    .await
    .map_err(|e| format!("Error extrayendo panoramas de versión: {e}"))
}

#[tauri::command]
pub async fn create_vanilla_instance(
    version_id: String,
    name: Option<String>,
) -> Result<SandboxInstance, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    tokio::task::spawn_blocking(move || {
        create_vanilla_instance_in_sandbox(&mc_dir, &version_id, name.as_deref())
    })
    .await
    .map_err(|e| format!("Error creando instancia: {e}"))?
}

#[tauri::command]
pub async fn launch_game(
    app: AppHandle,
    state: State<'_, LauncherState>,
    rpc: State<'_, Arc<DiscordRpcManager>>,
    req: LaunchGameRequest,
) -> Result<LaunchStartedResponse, String> {
    launch_game_flow(
        app,
        state.active_runs.clone(),
        state.download_cancel.clone(),
        rpc.inner().clone(),
        req,
    )
    .await
}

#[tauri::command]
pub fn cancel_download_cmd(state: State<'_, LauncherState>) -> Result<(), String> {
    state
        .download_cancel
        .store(true, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub async fn launch_vanilla(
    app: AppHandle,
    state: State<'_, LauncherState>,
    rpc: State<'_, Arc<DiscordRpcManager>>,
    req: LaunchGameRequest,
) -> Result<LaunchStartedResponse, String> {
    launch_game_flow(
        app,
        state.active_runs.clone(),
        state.download_cancel.clone(),
        rpc.inner().clone(),
        req,
    )
    .await
}

#[tauri::command]
pub async fn stop_game(
    state: State<'_, LauncherState>,
    run_id: Option<String>,
) -> Result<usize, String> {
    stop_running_game(state.active_runs.clone(), run_id).await
}

#[tauri::command]
pub async fn start_microsoft_login(
    app: AppHandle,
    flow: State<'_, AuthFlowState>,
) -> Result<AccountsSnapshot, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    start_microsoft_pkce_login(&app, &flow, &data_dir).await
}

#[tauri::command]
pub async fn cancel_microsoft_login(flow: State<'_, AuthFlowState>) -> Result<(), String> {
    let mut guard = flow.cancel_tx.lock().await;
    if let Some(tx) = guard.take() {
        let _ = tx.send(());
    }
    Ok(())
}

#[tauri::command]
pub async fn get_accounts_snapshot() -> Result<AccountsSnapshot, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    Ok(build_accounts_snapshot(&data_dir))
}

#[tauri::command]
pub async fn select_active_account(account_id: Option<String>) -> Result<AccountsSnapshot, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    set_active_account(&data_dir, account_id)
}

#[tauri::command]
pub async fn remove_saved_account(account_id: String) -> Result<AccountsSnapshot, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    remove_account(&data_dir, &account_id)
}

#[tauri::command]
pub async fn get_electron_migration_status() -> Result<ElectronMigrationStatus, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    Ok(inspect_electron_migration(&data_dir, None))
}

#[tauri::command]
pub async fn run_electron_migration() -> Result<ElectronMigrationResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    tokio::task::spawn_blocking(move || migrate_from_electron(&data_dir, None))
        .await
        .map_err(|e| format!("Error migrando datos desde Electron: {e}"))?
}

#[tauri::command]
pub async fn update_launcher_config(
    rpc: State<'_, Arc<DiscordRpcManager>>,
    config: LauncherConfig,
) -> Result<LauncherConfig, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    let to_save = config.clone();
    if to_save.offline_mode {
        let store = load_accounts_store(&data_dir);
        let verified = has_verified_minecraft_account(&store)
            && has_verified_vault_minecraft_account(&data_dir, &store);
        if !core::is_offline_allowed(verified) {
            return Err("Conecta una cuenta Microsoft con Minecraft una vez en este equipo para usar el modo sin conexión.".to_string());
        }
    }
    tokio::task::spawn_blocking(move || save_launcher_config(&data_dir, &to_save))
        .await
        .map_err(|e| format!("Error guardando configuración: {e}"))??;
    rpc.set_enabled(config.discord_rpc && config.social_show_activity).await;
    Ok(config)
}

#[tauri::command]
pub async fn fetch_loader_versions_cmd(
    loader: String,
    mc_version: String,
) -> Result<Vec<LoaderVersionOption>, String> {
    fetch_loader_versions(&loader, &mc_version).await
}

#[tauri::command]
pub async fn install_loader_instance_cmd(
    req: InstallLoaderRequest,
) -> Result<SandboxInstance, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    install_loader_instance(&mc_dir, req).await
}

#[tauri::command]
pub async fn install_fabric_fps_boost_cmd(
    instance_folder: String,
) -> Result<crate::core::loaders::FabricPackInstallReport, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let safe = crate::core::validate_instance_folder(&instance_folder)?;
    let target = crate::core::scan_sandbox_instances(&mc_dir)
        .into_iter()
        .find(|i| i.folder_name == safe)
        .ok_or_else(|| format!("La instancia '{safe}' no existe."))?;
    if target.loader.to_lowercase() != "fabric" {
        return Err("El pack FPS Boost (Sodium+Lithium+FerriteCore+EntityCulling) solo aplica a instancias Fabric.".to_string());
    }
    crate::core::loaders::install_fabric_optimization_pack(&mc_dir, &safe, &target.mc_version).await
}

#[tauri::command]
pub async fn get_discord_rpc_status(
    rpc: State<'_, Arc<DiscordRpcManager>>,
) -> Result<DiscordRpcStatus, String> {
    Ok(rpc.status().await)
}

#[tauri::command]
pub async fn set_discord_rpc_enabled(
    rpc: State<'_, Arc<DiscordRpcManager>>,
    enabled: bool,
) -> Result<DiscordRpcStatus, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    let mut cfg = crate::core::migration::load_launcher_config(&data_dir);
    cfg.discord_rpc = enabled;
    save_launcher_config(&data_dir, &cfg)?;
    rpc.set_enabled(enabled && cfg.social_show_activity).await;
    Ok(rpc.status().await)
}

#[tauri::command]
pub fn get_curseforge_proxy_status() -> CurseForgeProxyStatus {
    get_default_curseforge_status()
}

#[tauri::command]
pub async fn search_modrinth_cmd(
    req: ModrinthSearchRequest,
) -> Result<Vec<ModrinthProjectSummary>, String> {
    search_modrinth(&req).await
}

#[tauri::command]
pub async fn get_modrinth_versions_cmd(
    project_id: String,
    mc_version: Option<String>,
    loader: Option<String>,
) -> Result<Vec<ModrinthVersionEntry>, String> {
    get_modrinth_project_versions(&project_id, mc_version.as_deref(), loader.as_deref()).await
}

#[tauri::command]
pub async fn install_modrinth_project_cmd(
    instance_folder: String,
    project_id: String,
    project_type: String,
    version_id: Option<String>,
    mc_version: Option<String>,
    loader: Option<String>,
    install_deps: Option<bool>,
) -> Result<ModrinthInstallResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    install_modrinth_project_with_deps(
        &mc_dir,
        &instance_folder,
        &project_id,
        &project_type,
        version_id.as_deref(),
        mc_version.as_deref(),
        loader.as_deref(),
        install_deps.unwrap_or(true),
    )
    .await
}

#[tauri::command]
pub async fn check_instance_mod_updates_cmd(
    instance_folder: String,
    mc_version: String,
    loader: String,
) -> Result<Vec<ModUpdateEntry>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    check_instance_mod_updates(&mc_dir, &instance_folder, &mc_version, &loader).await
}

#[tauri::command]
pub async fn update_instance_mods_cmd(
    instance_folder: String,
    updates: Vec<ModUpdateEntry>,
) -> Result<ModBulkUpdateResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    update_instance_mods(&mc_dir, &instance_folder, &updates).await
}

#[tauri::command]
pub async fn export_instance_mrpack_cmd(
    instance_folder: String,
    include_overrides: Option<bool>,
) -> Result<ExportInstanceZipResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    export_instance_mrpack(&mc_dir, &instance_folder, include_overrides.unwrap_or(true)).await
}

#[tauri::command]
pub fn detect_external_instances_cmd() -> Vec<crate::core::importer::DetectedExternalInstance> {
    crate::core::importer::detect_external_instances()
}

#[tauri::command]
pub async fn import_external_instance_cmd(
    source_path: String,
    target_name: String,
    mc_version: String,
    loader: String,
    loader_version: Option<String>,
    selection: crate::core::importer::ImportSelection,
    overwrite_existing: Option<bool>,
) -> Result<crate::core::importer::ImportInstanceResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    tokio::task::spawn_blocking(move || {
        crate::core::importer::import_external_instance(
            &mc_dir,
            &source_path,
            &target_name,
            &mc_version,
            &loader,
            loader_version.as_deref().unwrap_or(""),
            &selection,
            overwrite_existing.unwrap_or(false),
        )
    })
    .await
    .map_err(|e| format!("Error importando instancia: {e}"))?
}

#[tauri::command]
pub async fn install_modrinth_modpack_cmd(
    project_id: String,
    version_id: Option<String>,
    custom_name: Option<String>,
    mc_version: Option<String>,
    loader: Option<String>,
) -> Result<ModpackImportResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    install_modrinth_modpack(
        &mc_dir,
        &project_id,
        version_id.as_deref(),
        custom_name.as_deref(),
        mc_version.as_deref(),
        loader.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn import_local_modpack_path_cmd(
    file_path: String,
    custom_name: Option<String>,
) -> Result<ModpackImportResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    import_local_modpack_path(&mc_dir, &file_path, custom_name.as_deref()).await
}

#[tauri::command]
pub async fn import_local_modpack_base64_cmd(
    data_base64: String,
    custom_name: Option<String>,
) -> Result<ModpackImportResult, String> {
    use base64::engine::general_purpose::STANDARD as BASE64_STD;
    use base64::Engine;
    let mc_dir = resolve_sandbox_mc_dir();
    let bytes = BASE64_STD
        .decode(data_base64.trim())
        .map_err(|e| format!("Datos base64 inválidos: {e}"))?;
    import_local_modpack_bytes(&mc_dir, &bytes, custom_name.as_deref()).await
}

#[tauri::command]
pub async fn export_instance_zip_cmd(
    instance_folder: String,
) -> Result<ExportInstanceZipResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    export_instance_zip(&mc_dir, &instance_folder).await
}

#[tauri::command]
pub async fn generate_share_code_cmd(
    instance_folder: String,
) -> Result<ShareCodeResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    generate_share_code(&mc_dir, &instance_folder).await
}

#[tauri::command]
pub async fn redeem_share_code_cmd(code: String) -> Result<ModpackImportResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    redeem_share_code(&mc_dir, &code).await
}

#[tauri::command]
pub async fn nebula_client_cmd(
    state: State<'_, LauncherState>,
    instance_folder: String,
    action: String,
    module: Option<String>,
    enabled: Option<bool>,
) -> Result<crate::core::live_client::ClientState, String> {
    use crate::core::live_client;
    let root = resolve_sandbox_mc_dir();
    let runs = state.active_runs.lock().await;
    let pid = runs
        .values()
        .find(|run| run.instance_folder == instance_folder)
        .map(|run| run.pid);
    match action.as_str() {
        "status" => live_client::status(&root, &instance_folder, pid),
        "install" if pid.is_none() => live_client::install(&root, &instance_folder),
        "install" => Err("Cierra Minecraft para instalar el cliente.".into()),
        "set" => live_client::set(
            &root,
            &instance_folder,
            pid,
            module.as_deref().ok_or("Falta un módulo.")?,
            enabled.ok_or("Falta el estado.")?,
        ),
        _ => Err("Acción de cliente desconocida.".into()),
    }
}

#[tauri::command]
pub async fn import_instance_mod_cmd(request: tauri::ipc::Request<'_>) -> Result<InstalledModEntry, String> {
    use crate::core::workshop::{import_jar, MAX_JAR_BYTES};
    use base64::{engine::general_purpose::STANDARD, Engine};

    let header = |key: &str| {
        request.headers().get(key)
            .and_then(|value| STANDARD.decode(value.as_bytes()).ok())
            .and_then(|bytes| String::from_utf8(bytes).ok())
            .ok_or_else(|| "Falta el nombre del archivo o de la instancia.".to_string())
    };
    let folder = header("x-instance")?;
    let filename = header("x-filename")?;
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("Selecciona un archivo .jar.".into());
    };
    if data.len() > MAX_JAR_BYTES {
        return Err("El mod supera los 256 MB.".into());
    }
    let bytes = data.clone();
    tauri::async_runtime::spawn_blocking(move || {
        import_jar(&resolve_sandbox_mc_dir(), &folder, &filename, &bytes)
    }).await.map_err(|_| "No se pudo leer el mod.".to_string())?
}

#[tauri::command]
pub async fn list_instance_mods_cmd(
    instance_folder: String,
) -> Result<Vec<InstalledModEntry>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    list_instance_mods(&mc_dir, &instance_folder).await
}

#[tauri::command]
pub async fn toggle_instance_mod_cmd(
    state: State<'_, LauncherState>,
    instance_folder: String,
    filename: String,
) -> Result<InstalledModEntry, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let runs = state.active_runs.lock().await;
    let running = runs.values().any(|game| game.instance_folder == instance_folder);
    crate::core::workshop::toggle(&mc_dir, &instance_folder, &filename, running)
}

#[tauri::command]
pub async fn quarantine_instance_mod_cmd(
    instance_folder: String,
    filename: String,
) -> Result<String, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    quarantine_instance_mod(&mc_dir, &instance_folder, &filename).await
}

#[tauri::command]
pub async fn delete_instance_mod_cmd(
    instance_folder: String,
    filename: String,
) -> Result<(), String> {
    let mc_dir = resolve_sandbox_mc_dir();
    delete_instance_mod(&mc_dir, &instance_folder, &filename).await
}

#[tauri::command]
pub async fn list_quarantined_mods_cmd(
    instance_folder: String,
) -> Result<Vec<InstalledModEntry>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    list_quarantined_mods(&mc_dir, &instance_folder).await
}

#[tauri::command]
pub async fn restore_quarantined_mod_cmd(
    instance_folder: String,
    filename: String,
) -> Result<InstalledModEntry, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    restore_quarantined_mod(&mc_dir, &instance_folder, &filename).await
}

#[tauri::command]
pub async fn delete_quarantined_mod_cmd(
    instance_folder: String,
    filename: String,
) -> Result<(), String> {
    let mc_dir = resolve_sandbox_mc_dir();
    delete_quarantined_mod(&mc_dir, &instance_folder, &filename).await
}

#[tauri::command]
pub fn update_instance_appearance_cmd(
    instance_folder: String,
    description: Option<String>,
    banner_input: Option<String>,
    icon_input: Option<String>,
) -> Result<SandboxInstance, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    crate::core::update_instance_appearance(
        &mc_dir,
        &instance_folder,
        description.as_deref(),
        banner_input.as_deref(),
        icon_input.as_deref(),
    )
}

#[tauri::command]
pub async fn delete_instance_cmd(instance_folder: String) -> Result<(), String> {
    let mc_dir = resolve_sandbox_mc_dir();
    delete_instance_in_sandbox(&mc_dir, &instance_folder).await
}

#[tauri::command]
pub async fn list_instance_worlds_cmd(
    instance_folder: String,
) -> Result<Vec<SavedWorldSummary>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    list_instance_worlds(&mc_dir, &instance_folder).await
}

#[tauri::command]
pub async fn backup_world_cmd(
    instance_folder: String,
    world_folder: String,
) -> Result<WorldArchiveResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    backup_world_async(&mc_dir, &instance_folder, &world_folder).await
}

#[tauri::command]
pub async fn export_world_cmd(
    instance_folder: String,
    world_folder: String,
    dest_path: Option<String>,
) -> Result<WorldArchiveResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    export_world_async(&mc_dir, &instance_folder, &world_folder, dest_path.as_deref()).await
}

#[tauri::command]
pub fn get_game_options_cmd(instance_folder: String) -> Result<GameOptions, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    get_game_options(&mc_dir, &instance_folder)
}

#[tauri::command]
pub fn save_game_options_cmd(
    instance_folder: String,
    options: GameOptions,
) -> Result<GameOptions, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    save_game_options(&mc_dir, &instance_folder, &options)
}

#[tauri::command]
pub fn apply_fps_preset_cmd(instance_folder: String) -> Result<GameOptions, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    apply_fps_preset(&mc_dir, &instance_folder)
}

#[tauri::command]
pub async fn list_screenshots_cmd(
    instance_folder: String,
) -> Result<Vec<ScreenshotEntry>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    list_screenshots(&mc_dir, &instance_folder).await
}

#[tauri::command]
pub async fn list_all_screenshots_cmd() -> Result<Vec<MultiInstanceScreenshotEntry>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    list_all_screenshots(&mc_dir).await
}

#[tauri::command]
pub async fn copy_screenshot_cmd(
    instance_folder: String,
    filename: String,
) -> Result<(), String> {
    let mc_dir = resolve_sandbox_mc_dir();
    copy_screenshot_to_clipboard(&mc_dir, &instance_folder, &filename).await
}

#[tauri::command]
pub async fn upload_screenshot_catbox_cmd(
    instance_folder: String,
    filename: String,
) -> Result<String, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    upload_screenshot_catbox(&mc_dir, &instance_folder, &filename).await
}

#[tauri::command]
pub fn list_instance_servers_cmd(
    instance_folder: String,
) -> Result<Vec<SavedServerEntry>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    list_instance_servers(&mc_dir, &instance_folder)
}

#[tauri::command]
pub async fn ping_server_slp_cmd(addr: String) -> Result<ServerPingResult, String> {
    Ok(ping_server_slp(&addr).await)
}

#[tauri::command]
pub fn save_instance_servers_cmd(
    instance_folder: String,
    servers: Vec<SavedServerEntry>,
) -> Result<Vec<SavedServerEntry>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    save_instance_servers(&mc_dir, &instance_folder, &servers)
}

#[tauri::command]
pub fn add_instance_server_cmd(
    instance_folder: String,
    name: String,
    ip: String,
    accept_textures: Option<bool>,
) -> Result<Vec<SavedServerEntry>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    add_instance_server(&mc_dir, &instance_folder, &name, &ip, accept_textures)
}

#[tauri::command]
pub fn update_instance_server_cmd(
    instance_folder: String,
    index: usize,
    name: String,
    ip: String,
    accept_textures: Option<bool>,
) -> Result<Vec<SavedServerEntry>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    update_instance_server(&mc_dir, &instance_folder, index, &name, &ip, accept_textures)
}

#[tauri::command]
pub fn delete_instance_server_cmd(
    instance_folder: String,
    index: usize,
) -> Result<Vec<SavedServerEntry>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    delete_instance_server(&mc_dir, &instance_folder, index)
}

#[tauri::command]
pub fn reorder_instance_servers_cmd(
    instance_folder: String,
    from_index: usize,
    to_index: usize,
) -> Result<Vec<SavedServerEntry>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    reorder_instance_servers(&mc_dir, &instance_folder, from_index, to_index)
}

#[tauri::command]
pub fn validate_skin_png_cmd(data_base64: String) -> Result<(u32, u32), String> {
    use base64::engine::general_purpose::STANDARD as BASE64_STD;
    use base64::Engine;
    let clean = data_base64
        .split_once(',')
        .map(|(_, rest)| rest)
        .unwrap_or(&data_base64)
        .trim();
    let bytes = BASE64_STD
        .decode(clean)
        .map_err(|e| format!("Base64 inválido para skin PNG: {e}"))?;
    validate_skin_png_bytes(&bytes)
}

#[tauri::command]
pub async fn fetch_mojang_skin_cmd(query: String) -> Result<FetchedSkinResult, String> {
    fetch_player_skin_from_mojang(&query).await
}

#[tauri::command]
pub fn save_local_skin_cmd(data_base64: String) -> Result<SavedSkinResult, String> {
    use base64::engine::general_purpose::STANDARD as BASE64_STD;
    use base64::Engine;
    let clean = data_base64
        .split_once(',')
        .map(|(_, rest)| rest)
        .unwrap_or(&data_base64)
        .trim();
    let bytes = BASE64_STD
        .decode(clean)
        .map_err(|e| format!("Base64 inválido para guardar skin: {e}"))?;
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    save_local_skin_png(&data_dir, &bytes)
}

#[tauri::command]
pub fn load_local_skin_cmd() -> Option<String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    crate::core::skins::load_local_skin_data_url(&data_dir)
}

#[tauri::command]
pub async fn upload_skin_to_mojang_cmd(
    app: AppHandle,
    account_id: String,
    variant: String,
    data_base64: String,
) -> Result<String, String> {
    use base64::engine::general_purpose::STANDARD as BASE64_STD;
    use base64::Engine;
    let clean = data_base64
        .split_once(',')
        .map(|(_, rest)| rest)
        .unwrap_or(&data_base64)
        .trim();
    let bytes = BASE64_STD
        .decode(clean)
        .map_err(|e| format!("Base64 inválido para subir skin: {e}"))?;
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    upload_skin_to_mojang(&app, &data_dir, &account_id, &variant, &bytes).await
}

#[tauri::command]
pub async fn get_system_hardware_cmd() -> Result<SystemHardwareInfo, String> {
    tokio::task::spawn_blocking(read_system_hardware)
        .await
        .map_err(|e| format!("Error leyendo hardware del sistema: {e}"))
}

#[tauri::command]
pub async fn get_stats_dashboard_cmd(
    tz_offset_minutes: Option<i32>,
) -> Result<StatsDashboard, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    let offset = tz_offset_minutes.unwrap_or(0);
    tokio::task::spawn_blocking(move || load_stats_dashboard(&data_dir, offset))
        .await
        .map_err(|e| format!("Error cargando estadísticas: {e}"))
}

#[tauri::command]
pub async fn reset_stats_cmd() -> Result<(), String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    tokio::task::spawn_blocking(move || reset_stats_file(&data_dir))
        .await
        .map_err(|e| format!("Error reiniciando estadísticas: {e}"))?
}

#[tauri::command]
pub async fn get_instances_disk_usage_cmd() -> Result<Vec<InstanceDiskUsage>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    tokio::task::spawn_blocking(move || compute_instances_disk_usage(&mc_dir))
        .await
        .map_err(|e| format!("Error analizando espacio en disco: {e}"))
}

#[tauri::command]
pub fn perform_close_action_cmd(
    app: AppHandle,
    action: String,
    remember: bool,
) -> Result<(), String> {
    use tauri::Manager;
    let clean = action.trim().to_lowercase();
    if clean != "tray" && clean != "exit" {
        return Err(format!("Acción de cierre no válida: '{action}'"));
    }
    if remember {
        let mc_dir = resolve_sandbox_mc_dir();
        let data_dir = resolve_launcher_data_dir(&mc_dir);
        let mut cfg = crate::core::migration::load_launcher_config(&data_dir);
        cfg.close_action = clean.clone();
        cfg.close_to_tray = clean == "tray";
        save_launcher_config(&data_dir, &cfg)?;
    }
    if clean == "tray" {
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.hide();
        }
    } else {
        app.state::<crate::AppExitFlag>()
            .0
            .store(true, std::sync::atomic::Ordering::SeqCst);
        app.exit(0);
    }
    Ok(())
}

#[tauri::command]
pub async fn preview_cleanup_cmd() -> Result<CleanerPreview, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    tokio::task::spawn_blocking(move || preview_sandbox_cleanup(&mc_dir))
        .await
        .map_err(|e| format!("Error analizando cache/temporales: {e}"))
}

#[tauri::command]
pub async fn execute_cleanup_cmd(
    rel_paths: Option<Vec<String>>,
) -> Result<CleanerResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    tokio::task::spawn_blocking(move || {
        clean_sandbox_targets(&mc_dir, rel_paths.as_deref())
    })
    .await
    .map_err(|e| format!("Error ejecutando limpieza: {e}"))?
}

#[tauri::command]
pub fn get_social_snapshot_cmd(profile_name: Option<String>) -> SocialSnapshot {
    build_mock_social_snapshot(profile_name.as_deref().unwrap_or("NebulaPlayer"))
}

#[tauri::command]
pub async fn consume_pending_auto_launch_cmd(
    pending: State<'_, crate::PendingAutoLaunch>,
) -> Result<Option<String>, String> {
    let mut guard = pending.0.lock().await;
    Ok(guard.take())
}

#[tauri::command]
pub fn consume_pending_email_verified_cmd(
    pending: State<'_, crate::PendingEmailVerified>,
) -> bool {
    pending
        .0
        .swap(false, std::sync::atomic::Ordering::SeqCst)
}

#[tauri::command]
pub async fn restore_active_session_cmd(
    app: AppHandle,
) -> Result<crate::core::auth::SessionRestoreResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    crate::core::auth::restore_active_session(&app, &data_dir).await
}

#[tauri::command]
pub fn set_local_session_cmd(username: String) -> Result<AccountsSnapshot, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    crate::core::vault::set_last_local_session(&data_dir, &username)?;
    Ok(build_accounts_snapshot(&data_dir))
}

#[tauri::command]
pub fn clear_active_session_cmd() -> Result<AccountsSnapshot, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    crate::core::vault::clear_active_session_state(&data_dir)?;
    Ok(build_accounts_snapshot(&data_dir))
}

#[tauri::command]
pub async fn check_for_updates_cmd() -> Result<UpdateCheckResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    check_for_updates(&data_dir, env!("CARGO_PKG_VERSION")).await
}

#[tauri::command]
pub async fn nebula_signup_cmd(
    email: String,
    password: String,
    username: String,
) -> Result<NebulaAuthResponse, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    signup_nebula_account(&data_dir, &email, &password, &username).await
}

#[tauri::command]
pub async fn nebula_login_cmd(
    email: String,
    password: String,
) -> Result<NebulaAuthResponse, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    login_nebula_account(&data_dir, &email, &password).await
}

#[tauri::command]
pub async fn upload_nebula_skin_cmd(
    account_id: String,
    data_base64: String,
    skin_model: Option<String>,
) -> Result<crate::core::vault::StoredAccountMeta, String> {
    use base64::engine::general_purpose::STANDARD as BASE64_STD;
    use base64::Engine;
    let clean = data_base64
        .split_once(',')
        .map(|(_, rest)| rest)
        .unwrap_or(&data_base64)
        .trim();
    let bytes = BASE64_STD
        .decode(clean)
        .map_err(|e| format!("Base64 inválido para skin Nebula: {e}"))?;
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    upload_nebula_skin(
        &data_dir,
        &account_id,
        &bytes,
        skin_model.as_deref().unwrap_or("classic"),
    )
    .await
}

pub fn resolve_safe_instance_folder(
    mc_dir: &std::path::Path,
    instance_folder: &str,
    target: &str,
    sub_name: Option<&str>,
) -> Result<std::path::PathBuf, String> {
    let safe_inst = crate::core::validate_instance_folder(instance_folder)?;
    let instances_root = mc_dir.join("instances");
    let inst_dir = instances_root.join(&safe_inst);
    if !inst_dir.is_dir() {
        return Err(format!("La instancia '{safe_inst}' no existe."));
    }
    let dir = match target.trim().to_lowercase().as_str() {
        "instance" => inst_dir.clone(),
        "mods" => {
            let p = inst_dir.join("mods");
            std::fs::create_dir_all(&p)
                .map_err(|e| format!("No se pudo crear carpeta mods/: {e}"))?;
            p
        }
        "screenshots" => {
            let p = inst_dir.join("screenshots");
            std::fs::create_dir_all(&p)
                .map_err(|e| format!("No se pudo crear carpeta screenshots/: {e}"))?;
            p
        }
        "saves" => {
            let p = inst_dir.join("saves");
            std::fs::create_dir_all(&p)
                .map_err(|e| format!("No se pudo crear carpeta saves/: {e}"))?;
            p
        }
        "world" => {
            let name = sub_name
                .ok_or_else(|| "Falta el nombre de la carpeta del mundo.".to_string())?;
            let safe_world = validate_world_folder(name)?;
            let p = inst_dir.join("saves").join(&safe_world);
            if !p.is_dir() {
                return Err(format!("El mundo '{safe_world}' no existe."));
            }
            p
        }
        other => return Err(format!("Destino de carpeta no válido: '{other}'")),
    };
    let canon_root = std::fs::canonicalize(&instances_root)
        .map_err(|e| format!("Error resolviendo instances/: {e}"))?;
    let canon_dir = std::fs::canonicalize(&dir)
        .map_err(|e| format!("Error resolviendo carpeta destino: {e}"))?;
    if !canon_dir.starts_with(&canon_root) {
        return Err("Ruta rechazada por salir del directorio de instancias.".to_string());
    }
    Ok(canon_dir)
}

#[tauri::command]
pub fn open_instance_folder_cmd(
    instance_folder: String,
    target: String,
    sub_name: Option<String>,
) -> Result<String, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let dir = resolve_safe_instance_folder(&mc_dir, &instance_folder, &target, sub_name.as_deref())?;
    #[cfg(not(windows))]
    let path_str = dir.to_string_lossy().to_string();
    #[cfg(windows)]
    let path_str = dir.to_string_lossy().replace('/', "\\");
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(&path_str)
            .spawn()
            .map_err(|e| format!("No se pudo abrir el Explorador de Windows: {e}"))?;
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("No se pudo abrir la carpeta: {e}"))?;
    }
    Ok(path_str)
}

#[tauri::command]
pub async fn backup_all_worlds_cmd(instance_folder: String) -> Result<WorldArchiveResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    backup_all_worlds_async(&mc_dir, &instance_folder).await
}

#[tauri::command]
pub async fn delete_world_cmd(
    instance_folder: String,
    world_folder: String,
) -> Result<(), String> {
    let mc_dir = resolve_sandbox_mc_dir();
    delete_world_async(&mc_dir, &instance_folder, &world_folder).await
}

#[tauri::command]
pub fn delete_screenshot_cmd(
    instance_folder: String,
    filename: String,
) -> Result<(), String> {
    let mc_dir = resolve_sandbox_mc_dir();
    delete_screenshot(&mc_dir, &instance_folder, &filename)
}

#[tauri::command]
pub fn reveal_screenshot_cmd(
    instance_folder: String,
    filename: String,
) -> Result<(), String> {
    let mc_dir = resolve_sandbox_mc_dir();
    reveal_screenshot(&mc_dir, &instance_folder, &filename)
}

#[tauri::command]
pub async fn nebula_reset_password_cmd(email: String) -> Result<String, String> {
    request_nebula_password_reset(&email).await
}

#[tauri::command]
pub async fn nebula_resend_verification_cmd(email: String) -> Result<String, String> {
    resend_nebula_verification(&email).await
}

#[tauri::command]
pub async fn update_nebula_username_cmd(
    account_id: String,
    new_username: String,
) -> Result<crate::core::vault::StoredAccountMeta, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    update_nebula_username(&data_dir, &account_id, &new_username).await
}

#[tauri::command]
pub async fn get_nebula_realtime_session_cmd(
    account_id: String,
) -> Result<NebulaFrontendSession, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    get_nebula_frontend_session(&data_dir, &account_id).await
}

#[tauri::command]
pub async fn link_microsoft_to_nebula_cmd(
    nebula_account_id: String,
    ms_account_id: String,
) -> Result<MicrosoftLinkResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    link_microsoft_to_nebula_account(&data_dir, &nebula_account_id, &ms_account_id).await
}

#[tauri::command]
pub async fn unlink_microsoft_from_nebula_cmd(
    nebula_account_id: String,
) -> Result<MicrosoftLinkResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    unlink_microsoft_from_nebula_account(&data_dir, &nebula_account_id).await
}

#[tauri::command]
pub async fn get_gpu_diagnostics_cmd() -> Result<crate::core::gpu_perf::GpuDiagnosticsSnapshot, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    tokio::task::spawn_blocking(move || crate::core::gpu_perf::get_gpu_diagnostics(&data_dir))
        .await
        .map_err(|e| format!("Error leyendo diagnóstico GPU: {e}"))
}

#[tauri::command]
pub async fn set_launcher_high_perf_gpu_cmd(enabled: bool) -> Result<Option<String>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    tokio::task::spawn_blocking(move || {
        let exe_path = std::env::current_exe()
            .map_err(|e| format!("No se pudo obtener ruta de nebula-launcher.exe: {e}"))?;
        let val = crate::core::gpu_perf::set_windows_gpu_preference(&exe_path, enabled)?;
        let mut cfg = crate::core::migration::load_launcher_config(&data_dir);
        cfg.gpu_high_perf = enabled;
        save_launcher_config(&data_dir, &cfg)?;
        Ok(val)
    })
    .await
    .map_err(|e| format!("Error actualizando preferencia GPU: {e}"))?
}

#[tauri::command]
pub fn detect_render_mod_conflicts_cmd(
    instance_folder: String,
) -> Result<Vec<crate::core::gpu_perf::RenderModConflict>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    crate::core::gpu_perf::detect_incompatible_render_mods(&mc_dir, &instance_folder)
}

#[tauri::command]
pub async fn download_mesa3d_compat_cmd(
    driver: Option<String>,
) -> Result<crate::core::gpu_perf::Mesa3dStatus, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    let status = crate::core::gpu_perf::download_and_install_mesa3d(&data_dir).await?;
    let mut cfg = crate::core::migration::load_launcher_config(&data_dir);
    cfg.gpu_compat_mode = true;
    if let Some(d) = driver {
        cfg.mesa_driver = if d.eq_ignore_ascii_case("llvmpipe") {
            "llvmpipe".to_string()
        } else {
            "d3d12".to_string()
        };
    }
    save_launcher_config(&data_dir, &cfg)?;
    Ok(status)
}

#[tauri::command]
pub fn disable_mesa3d_compat_cmd(
    uninstall: bool,
) -> Result<crate::core::gpu_perf::Mesa3dStatus, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    let mut cfg = crate::core::migration::load_launcher_config(&data_dir);
    cfg.gpu_compat_mode = false;
    save_launcher_config(&data_dir, &cfg)?;
    if uninstall {
        crate::core::gpu_perf::remove_mesa3d_compat(&data_dir)
    } else {
        Ok(crate::core::gpu_perf::get_mesa3d_status(&data_dir))
    }
}

#[tauri::command]
pub async fn export_diagnostics_zip_cmd(
    dest_dir: Option<String>,
) -> Result<crate::core::diagnostics::DiagnosticsExportResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    let custom = dest_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(std::path::PathBuf::from);
    tokio::task::spawn_blocking(move || {
        crate::core::diagnostics::export_diagnostics_zip(&mc_dir, &data_dir, custom.as_deref())
    })
    .await
    .map_err(|e| format!("Error exportando diagnóstico: {e}"))?
}

#[tauri::command]
pub async fn export_profile_json_cmd(
    account_id: Option<String>,
    dest_dir: Option<String>,
) -> Result<String, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let data_dir = resolve_launcher_data_dir(&mc_dir);
    let custom = dest_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(std::path::PathBuf::from);
    tokio::task::spawn_blocking(move || {
        crate::core::diagnostics::export_profile_json(
            &data_dir,
            account_id.as_deref(),
            custom.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Error exportando perfil: {e}"))?
}

#[tauri::command]
pub fn detect_external_launchers_cmd() -> crate::core::diagnostics::ExternalLaunchersStatus {
    crate::core::diagnostics::detect_external_launchers()
}

#[tauri::command]
pub async fn scan_unused_versions_cmd(
) -> Result<Vec<crate::core::cleaner::UnusedVersionEntry>, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    tokio::task::spawn_blocking(move || crate::core::cleaner::scan_unused_versions(&mc_dir))
        .await
        .map_err(|e| format!("Error escaneando versiones sin usar: {e}"))
}

#[tauri::command]
pub async fn clean_unused_versions_cmd(ids: Vec<String>) -> Result<CleanerResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    tokio::task::spawn_blocking(move || crate::core::cleaner::clean_unused_versions(&mc_dir, &ids))
        .await
        .map_err(|e| format!("Error limpiando versiones sin usar: {e}"))?
}

fn format_picker_unavailable_message() -> String {
    "Selector gráfico no disponible. Escribe la ruta manualmente.".to_string()
}

fn validate_open_directory_path(raw: &str) -> Result<std::path::PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("La ruta de carpeta está vacía.".to_string());
    }
    let dir = std::path::PathBuf::from(trimmed);
    if !dir.exists() || !dir.is_dir() {
        return Err("La carpeta aún no existe en este equipo.".to_string());
    }
    Ok(dir)
}

#[tauri::command]
pub async fn pick_directory_cmd(initial_dir: Option<String>) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let init = initial_dir
                .filter(|s| !s.trim().is_empty())
                .map(|s| s.replace('\'', "''"))
                .unwrap_or_default();
            let script = format!(
                "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; \
                 Add-Type -AssemblyName System.Windows.Forms | Out-Null; \
                 $d = New-Object System.Windows.Forms.FolderBrowserDialog; \
                 $d.ShowNewFolderButton = $true; \
                 $d.Description = 'Selecciona la carpeta de datos e instancias de Nebula'; \
                 if ('{init}' -and (Test-Path -LiteralPath '{init}')) {{ $d.SelectedPath = '{init}' }}; \
                 if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ Write-Output $d.SelectedPath }}"
            );
            let output = std::process::Command::new("powershell.exe")
                .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", &script])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|_| format_picker_unavailable_message())?;
            if !output.status.success() {
                return Err(format_picker_unavailable_message());
            }
            let selected = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if selected.is_empty() {
                return Ok(None);
            }
            return Ok(Some(selected));
        }
        #[cfg(not(windows))]
        {
            let mut zenity = std::process::Command::new("zenity");
            zenity.args(["--file-selection", "--directory", "--title=Nebula Launcher"]);
            if let Some(ref init) = initial_dir {
                if !init.trim().is_empty() && std::path::Path::new(init).is_dir() {
                    zenity.arg(format!("--filename={}/", init.trim_end_matches('/')));
                }
            }
            if let Ok(output) = zenity.output() {
                if output.status.success() {
                    let selected = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    return Ok(if selected.is_empty() { None } else { Some(selected) });
                }
                if output.status.code() == Some(1) {
                    return Ok(None);
                }
            }
            let mut kdialog = std::process::Command::new("kdialog");
            kdialog.arg("--getexistingdirectory");
            if let Some(ref init) = initial_dir {
                if !init.trim().is_empty() && std::path::Path::new(init).is_dir() {
                    kdialog.arg(init);
                }
            }
            if let Ok(output) = kdialog.output() {
                if output.status.success() {
                    let selected = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    return Ok(if selected.is_empty() { None } else { Some(selected) });
                }
                if output.status.code() == Some(1) {
                    return Ok(None);
                }
            }
            Err(format_picker_unavailable_message())
        }
    })
    .await
    .map_err(|_| format_picker_unavailable_message())?
}

#[tauri::command]
pub async fn preview_server_pack_mods_cmd(
    instance_folder: String,
) -> Result<crate::core::export::ServerPackPreview, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    tokio::task::spawn_blocking(move || {
        crate::core::export::preview_server_pack_mods(&mc_dir, &instance_folder)
    })
    .await
    .map_err(|e| format!("Error analizando mods de servidor: {e}"))?
}

#[tauri::command]
pub async fn nebula_verify_otp_cmd(email: String, otp_code: String) -> Result<String, String> {
    crate::core::supabase::verify_nebula_email_otp(&email, &otp_code).await
}

#[tauri::command]
pub async fn export_universal_cmd(
    instance_folder: String,
    options: crate::core::export::ExportOptions,
) -> Result<crate::core::export::ExportSuiteResult, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    crate::core::export::export_universal(&mc_dir, &instance_folder, &options).await
}

#[tauri::command]
pub async fn import_universal_pack_cmd(
    zip_base64: String,
    custom_name: Option<String>,
) -> Result<ModpackImportResult, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(zip_base64.trim())
        .map_err(|_| "El archivo seleccionado no pudo leerse correctamente.".to_string())?;
    let mc_dir = resolve_sandbox_mc_dir();
    crate::core::export::import_universal_pack_bytes(&mc_dir, &bytes, custom_name.as_deref()).await
}

#[tauri::command]
pub async fn pick_save_file_cmd(
    default_name: String,
    extension: String,
) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        let safe_name = crate::core::export::sanitize_windows_filename(&default_name);
        let ext = extension.trim().trim_start_matches('.').to_ascii_lowercase();
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let script = format!(
                "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; \
                 Add-Type -AssemblyName System.Windows.Forms | Out-Null; \
                 $d = New-Object System.Windows.Forms.SaveFileDialog; \
                 $d.FileName = '{safe_name}'; \
                 $d.Filter = 'Archivo (*.{ext})|*.{ext}|Todos (*.*)|*.*'; \
                 if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ Write-Output $d.FileName }}"
            );
            let output = std::process::Command::new("powershell.exe")
                .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", &script])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|_| format_picker_unavailable_message())?;
            if !output.status.success() {
                return Err(format_picker_unavailable_message());
            }
            let selected = String::from_utf8_lossy(&output.stdout).trim().to_string();
            return Ok(if selected.is_empty() { None } else { Some(selected) });
        }
        #[cfg(not(windows))]
        {
            let mut zenity = std::process::Command::new("zenity");
            zenity.args([
                "--file-selection",
                "--save",
                "--confirm-overwrite",
                &format!("--filename={safe_name}"),
            ]);
            if let Ok(output) = zenity.output() {
                if output.status.success() {
                    let s = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    return Ok(if s.is_empty() { None } else { Some(s) });
                }
                if output.status.code() == Some(1) {
                    return Ok(None);
                }
            }
            let mut kdialog = std::process::Command::new("kdialog");
            kdialog.args(["--getsavefilename", &safe_name]);
            if let Ok(output) = kdialog.output() {
                if output.status.success() {
                    let s = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    return Ok(if s.is_empty() { None } else { Some(s) });
                }
                if output.status.code() == Some(1) {
                    return Ok(None);
                }
            }
            Err(format_picker_unavailable_message())
        }
    })
    .await
    .map_err(|_| format_picker_unavailable_message())?
}

#[tauri::command]
pub fn open_directory_cmd(path: String) -> Result<String, String> {
    let dir = validate_open_directory_path(&path)?;
    #[cfg(windows)]
    let display = dir.to_string_lossy().replace('/', "\\");
    #[cfg(not(windows))]
    let display = dir.to_string_lossy().to_string();
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(&display)
            .spawn()
            .map_err(|_| "No se pudo abrir la carpeta en el sistema.".to_string())?;
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|_| "No se encontró un gestor de archivos (xdg-open) para abrir la carpeta.".to_string())?;
    }
    Ok(display)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn resolves_only_safe_instance_subfolders() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let sandbox = std::env::temp_dir().join(format!("nebula_openfolder_{nanos}"));
        std::fs::create_dir_all(sandbox.join("instances/Pack/saves/MyWorld")).unwrap();
        assert!(resolve_safe_instance_folder(&sandbox, "Pack", "instance", None).is_ok());
        assert!(resolve_safe_instance_folder(&sandbox, "Pack", "mods", None).is_ok());
        assert!(resolve_safe_instance_folder(&sandbox, "Pack", "screenshots", None).is_ok());
        assert!(resolve_safe_instance_folder(&sandbox, "Pack", "world", Some("MyWorld")).is_ok());
        assert!(resolve_safe_instance_folder(&sandbox, "Pack", "world", Some("../evil")).is_err());
        assert!(resolve_safe_instance_folder(&sandbox, "../outside", "instance", None).is_err());
        assert!(resolve_safe_instance_folder(&sandbox, "Pack", "unknown", None).is_err());
        let _ = std::fs::remove_dir_all(&sandbox);
    }

    #[test]
    fn directory_helpers_return_clean_messages_without_panicking() {
        let msg = format_picker_unavailable_message();
        assert!(msg.contains("ruta manualmente"));
        assert!(validate_open_directory_path("   ").is_err());
        assert!(validate_open_directory_path("Z:/definitely_missing_nebula_dir_xyz").is_err());
        let tmp = tempfile::tempdir().unwrap();
        assert!(validate_open_directory_path(tmp.path().to_str().unwrap()).is_ok());
    }
}
