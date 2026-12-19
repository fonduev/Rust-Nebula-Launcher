use crate::core::java::{
    check_java_compatibility, detect_installed_javas, JavaCompatibilityReport, JavaRuntime,
};
use crate::core::launcher::{
    launch_vanilla_game, stop_running_game, LaunchStartedResponse, LaunchVanillaRequest,
    LauncherState,
};
use crate::core::manifest::{fetch_version_manifest_v2, VersionManifestOverview};
use crate::core::{
    self, create_vanilla_instance_in_sandbox, resolve_sandbox_mc_dir, AppBootstrap,
    SandboxInstance,
};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn get_app_bootstrap() -> Result<AppBootstrap, String> {
    tokio::task::spawn_blocking(core::build_bootstrap)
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
    tokio::task::spawn_blocking(move || detect_installed_javas(Some(&mc_dir)))
        .await
        .map_err(|e| format!("Error escaneando Java: {e}"))
}

#[tauri::command]
pub async fn check_version_java(required_major: u32) -> Result<JavaCompatibilityReport, String> {
    let mc_dir = resolve_sandbox_mc_dir();
    let runtimes = tokio::task::spawn_blocking(move || detect_installed_javas(Some(&mc_dir)))
        .await
        .map_err(|e| format!("Error escaneando Java: {e}"))?;
    Ok(check_java_compatibility(required_major, &runtimes))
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
pub async fn launch_vanilla(
    app: AppHandle,
    state: State<'_, LauncherState>,
    req: LaunchVanillaRequest,
) -> Result<LaunchStartedResponse, String> {
    launch_vanilla_game(app, state.active_runs.clone(), req).await
}

#[tauri::command]
pub async fn stop_game(
    state: State<'_, LauncherState>,
    run_id: Option<String>,
) -> Result<usize, String> {
    stop_running_game(state.active_runs.clone(), run_id).await
}
