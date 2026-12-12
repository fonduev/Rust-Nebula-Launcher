use crate::core::{self, AppBootstrap};

#[tauri::command]
pub fn get_app_bootstrap() -> Result<AppBootstrap, String> {
    Ok(core::build_bootstrap())
}

#[tauri::command]
pub fn is_offline_mode_unlocked(has_verified_minecraft_ownership: bool) -> bool {
    core::is_offline_allowed(has_verified_minecraft_ownership)
}
