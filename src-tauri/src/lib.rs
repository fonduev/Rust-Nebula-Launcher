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
            commands::get_curseforge_proxy_status,
            commands::search_modrinth_cmd,
            commands::get_modrinth_versions_cmd,
            commands::install_modrinth_project_cmd,
            commands::install_modrinth_modpack_cmd,
            commands::import_local_modpack_path_cmd,
            commands::import_local_modpack_base64_cmd,
            commands::export_instance_zip_cmd,
            commands::generate_share_code_cmd,
            commands::redeem_share_code_cmd,
            commands::list_instance_mods_cmd,
            commands::toggle_instance_mod_cmd,
            commands::quarantine_instance_mod_cmd,
            commands::delete_instance_mod_cmd,
            commands::delete_instance_cmd,
            commands::list_instance_worlds_cmd,
            commands::backup_world_cmd,
            commands::export_world_cmd,
            commands::get_game_options_cmd,
            commands::save_game_options_cmd,
            commands::apply_fps_preset_cmd,
            commands::list_screenshots_cmd,
            commands::copy_screenshot_cmd,
            commands::upload_screenshot_catbox_cmd,
            commands::list_instance_servers_cmd,
            commands::ping_server_slp_cmd,
            commands::validate_skin_png_cmd,
            commands::fetch_mojang_skin_cmd,
            commands::save_local_skin_cmd,
            commands::upload_skin_to_mojang_cmd,
            commands::get_system_hardware_cmd,
            commands::get_stats_dashboard_cmd,
            commands::preview_cleanup_cmd,
            commands::execute_cleanup_cmd,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Nebula Launcher");
}
