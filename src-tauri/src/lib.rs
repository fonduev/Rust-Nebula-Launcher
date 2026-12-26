pub mod commands;
pub mod core;

use crate::core::auth::AuthFlowState;
use crate::core::discord_rpc::DiscordRpcManager;
use crate::core::launcher::LauncherState;
use crate::core::migration::load_launcher_config;
use crate::core::{resolve_launcher_data_dir, resolve_sandbox_mc_dir};
use std::sync::Arc;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(LauncherState::default())
        .manage(AuthFlowState::default())
        .setup(|app| {
            let mc_dir = resolve_sandbox_mc_dir();
            let data_dir = resolve_launcher_data_dir(&mc_dir);
            let cfg = load_launcher_config(&data_dir);
            let rpc_manager = tauri::async_runtime::block_on(async {
                Arc::new(DiscordRpcManager::spawn(cfg.discord_rpc))
            });
            app.manage(rpc_manager);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_bootstrap,
            commands::is_offline_mode_unlocked,
            commands::fetch_vanilla_versions,
            commands::detect_javas,
            commands::check_version_java,
            commands::create_vanilla_instance,
            commands::launch_game,
            commands::launch_vanilla,
            commands::stop_game,
            commands::start_microsoft_login,
            commands::cancel_microsoft_login,
            commands::get_accounts_snapshot,
            commands::select_active_account,
            commands::remove_saved_account,
            commands::get_electron_migration_status,
            commands::run_electron_migration,
            commands::update_launcher_config,
            commands::fetch_loader_versions_cmd,
            commands::install_loader_instance_cmd,
            commands::get_discord_rpc_status,
            commands::set_discord_rpc_enabled,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Nebula Launcher");
}
