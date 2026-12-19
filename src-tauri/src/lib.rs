pub mod commands;
pub mod core;

use crate::core::launcher::LauncherState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(LauncherState::default())
        .invoke_handler(tauri::generate_handler![
            commands::get_app_bootstrap,
            commands::is_offline_mode_unlocked,
            commands::fetch_vanilla_versions,
            commands::detect_javas,
            commands::check_version_java,
            commands::create_vanilla_instance,
            commands::launch_vanilla,
            commands::stop_game,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Nebula Launcher");
}
