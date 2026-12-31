pub mod commands;
pub mod core;

use crate::core::auth::AuthFlowState;
use crate::core::cli_args::{
    parse_launch_instance_arg, resolve_last_played_instance, AutoLaunchInstanceEvent,
};
use crate::core::discord_rpc::DiscordRpcManager;
use crate::core::launcher::LauncherState;
use crate::core::migration::load_launcher_config;
use crate::core::{resolve_launcher_data_dir, resolve_sandbox_mc_dir};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tokio::sync::Mutex;

pub struct AppExitFlag(pub AtomicBool);

pub struct PendingEmailVerified(pub AtomicBool);

#[derive(Default)]
pub struct PendingAutoLaunch(pub Mutex<Option<String>>);

pub fn is_valid_email_verified_deep_link(raw: &str) -> bool {
    let Ok(parsed) = url::Url::parse(raw.trim()) else {
        return false;
    };
    if parsed.scheme() != "nebula"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.port().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return false;
    }
    matches!(
        (parsed.host_str(), parsed.path()),
        (Some("verified"), "" | "/") | (Some("auth"), "/verified" | "/verified/")
    )
}

pub fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        #[cfg(windows)]
        {
            let _ = window.set_always_on_top(true);
            let _ = window.set_focus();
            let _ = window.set_always_on_top(false);
        }
        #[cfg(not(windows))]
        {
            let _ = window.set_focus();
        }
    }
}

fn handle_email_verified_deep_links(
    app: &AppHandle,
    urls: &[url::Url],
    queue_if_startup: bool,
) {
    if urls
        .iter()
        .any(|u| is_valid_email_verified_deep_link(u.as_str()))
    {
        focus_main_window(app);
        if queue_if_startup {
            app.state::<PendingEmailVerified>()
                .0
                .store(true, Ordering::SeqCst);
        }
        let _ = app.emit("nebula://email-verified", ());
    }
}

fn emit_auto_launch(app: &AppHandle, folder_name: String) {
    let _ = app.emit("auto-launch-instance", AutoLaunchInstanceEvent { folder_name });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_args: Vec<String> = std::env::args().collect();
    let initial_auto_launch = parse_launch_instance_arg(&startup_args).ok().flatten();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            focus_main_window(app);
            if let Ok(Some(folder)) = parse_launch_instance_arg(&argv) {
                emit_auto_launch(app, folder);
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .manage(LauncherState::default())
        .manage(AuthFlowState::default())
        .manage(AppExitFlag(AtomicBool::new(false)))
        .manage(PendingEmailVerified(AtomicBool::new(false)))
        .manage(PendingAutoLaunch(Mutex::new(initial_auto_launch)))
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let exit_flag = window.state::<AppExitFlag>();
                if !exit_flag.0.load(Ordering::SeqCst) {
                    let mc_dir = resolve_sandbox_mc_dir();
                    let data_dir = resolve_launcher_data_dir(&mc_dir);
                    let cfg = load_launcher_config(&data_dir);
                    match cfg.close_action.trim().to_lowercase().as_str() {
                        "tray" => {
                            api.prevent_close();
                            let _ = window.hide();
                        }
                        "exit" => {
                            // Permitir cierre normal del proceso.
                        }
                        _ => {
                            if cfg.close_to_tray {
                                api.prevent_close();
                                let _ = window.hide();
                            } else {
                                api.prevent_close();
                                let _ = window.app_handle().emit("close-requested-ask", ());
                            }
                        }
                    }
                }
            }
        })
        .setup(|app| {
            #[cfg(desktop)]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
                if let Err(err) = app.deep_link().register_all() {
                    eprintln!("[deep-link] Aviso: no se pudo registrar el esquema nebula://: {err}");
                }
                if let Ok(Some(urls)) = app.deep_link().get_current() {
                    handle_email_verified_deep_links(app.handle(), &urls, true);
                }
                let dl_handle = app.handle().clone();
                app.deep_link().on_open_url(move |event| {
                    handle_email_verified_deep_links(&dl_handle, &event.urls(), false);
                });
            }
            let mc_dir = resolve_sandbox_mc_dir();
            let data_dir = resolve_launcher_data_dir(&mc_dir);
            let cfg = load_launcher_config(&data_dir);
            let rpc_manager = tauri::async_runtime::block_on(async {
                Arc::new(DiscordRpcManager::spawn(cfg.discord_rpc))
            });
            app.manage(rpc_manager);

            // System Tray: Abrir, Jugar última instancia, Salir
            let open_item = MenuItem::with_id(app, "tray_open", "Abrir Nebula Launcher", true, None::<&str>)?;
            let play_last_item = MenuItem::with_id(
                app,
                "tray_play_last",
                "Jugar última instancia",
                true,
                None::<&str>,
            )?;
            let separator = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "tray_quit", "Salir", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &play_last_item, &separator, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("nebula-tray")
                .menu(&menu)
                .tooltip("Nebula Launcher")
                .show_menu_on_left_click(false)
                .on_menu_event(|app_handle, ev| match ev.id().as_ref() {
                    "tray_open" => focus_main_window(app_handle),
                    "tray_play_last" => {
                        focus_main_window(app_handle);
                        let mc = resolve_sandbox_mc_dir();
                        let data = resolve_launcher_data_dir(&mc);
                        if let Some(folder) = resolve_last_played_instance(&mc, &data) {
                            emit_auto_launch(app_handle, folder);
                        }
                    }
                    "tray_quit" => {
                        app_handle.state::<AppExitFlag>().0.store(true, Ordering::SeqCst);
                        app_handle.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        focus_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_bootstrap,
            commands::is_offline_mode_unlocked,
            commands::fetch_vanilla_versions,
            commands::detect_javas,
            commands::check_version_java,
            commands::set_instance_java_path_cmd,
            commands::download_adoptium_java_cmd,
            commands::get_version_panoramas_cmd,
            commands::create_vanilla_instance,
            commands::launch_game,
            commands::launch_vanilla,
            commands::stop_game,
            commands::cancel_download_cmd,
            commands::install_fabric_fps_boost_cmd,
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
            commands::import_instance_mod_cmd,
            commands::nebula_client_cmd,
            commands::toggle_instance_mod_cmd,
            commands::quarantine_instance_mod_cmd,
            commands::delete_instance_mod_cmd,
            commands::list_quarantined_mods_cmd,
            commands::restore_quarantined_mod_cmd,
            commands::delete_quarantined_mod_cmd,
            commands::update_instance_appearance_cmd,
            commands::delete_instance_cmd,
            commands::list_instance_worlds_cmd,
            commands::backup_world_cmd,
            commands::export_world_cmd,
            commands::get_game_options_cmd,
            commands::save_game_options_cmd,
            commands::apply_fps_preset_cmd,
            commands::list_screenshots_cmd,
            commands::list_all_screenshots_cmd,
            commands::copy_screenshot_cmd,
            commands::upload_screenshot_catbox_cmd,
            commands::list_instance_servers_cmd,
            commands::ping_server_slp_cmd,
            commands::save_instance_servers_cmd,
            commands::add_instance_server_cmd,
            commands::update_instance_server_cmd,
            commands::delete_instance_server_cmd,
            commands::reorder_instance_servers_cmd,
            commands::validate_skin_png_cmd,
            commands::fetch_mojang_skin_cmd,
            commands::save_local_skin_cmd,
            commands::load_local_skin_cmd,
            commands::upload_skin_to_mojang_cmd,
            commands::get_system_hardware_cmd,
            commands::get_stats_dashboard_cmd,
            commands::reset_stats_cmd,
            commands::get_instances_disk_usage_cmd,
            commands::perform_close_action_cmd,
            commands::preview_cleanup_cmd,
            commands::execute_cleanup_cmd,
            commands::scan_unused_versions_cmd,
            commands::clean_unused_versions_cmd,
            commands::pick_directory_cmd,
            commands::pick_save_file_cmd,
            commands::open_directory_cmd,
            commands::export_universal_cmd,
            commands::import_universal_pack_cmd,
            commands::preview_server_pack_mods_cmd,
            commands::nebula_verify_otp_cmd,
            commands::check_instance_mod_updates_cmd,
            commands::update_instance_mods_cmd,
            commands::export_instance_mrpack_cmd,
            commands::detect_external_instances_cmd,
            commands::import_external_instance_cmd,
            commands::export_diagnostics_zip_cmd,
            commands::export_profile_json_cmd,
            commands::detect_external_launchers_cmd,
            commands::get_social_snapshot_cmd,
            commands::consume_pending_auto_launch_cmd,
            commands::consume_pending_email_verified_cmd,
            commands::restore_active_session_cmd,
            commands::set_local_session_cmd,
            commands::clear_active_session_cmd,
            commands::check_for_updates_cmd,
            commands::nebula_signup_cmd,
            commands::nebula_login_cmd,
            commands::upload_nebula_skin_cmd,
            commands::open_instance_folder_cmd,
            commands::backup_all_worlds_cmd,
            commands::delete_world_cmd,
            commands::delete_screenshot_cmd,
            commands::reveal_screenshot_cmd,
            commands::nebula_reset_password_cmd,
            commands::nebula_resend_verification_cmd,
            commands::update_nebula_username_cmd,
            commands::get_nebula_realtime_session_cmd,
            commands::link_microsoft_to_nebula_cmd,
            commands::unlink_microsoft_from_nebula_cmd,
            commands::get_gpu_diagnostics_cmd,
            commands::set_launcher_high_perf_gpu_cmd,
            commands::detect_render_mod_conflicts_cmd,
            commands::download_mesa3d_compat_cmd,
            commands::disable_mesa3d_compat_cmd,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Nebula Launcher");
}

#[cfg(test)]
mod tests {
    use super::is_valid_email_verified_deep_link;

    #[test]
    fn deep_link_validator_accepts_only_verified_nebula_urls() {
        assert!(is_valid_email_verified_deep_link("nebula://verified"));
        assert!(is_valid_email_verified_deep_link("nebula://verified/"));
        assert!(is_valid_email_verified_deep_link("nebula://auth/verified"));
        assert!(is_valid_email_verified_deep_link("nebula://auth/verified/"));
        assert!(is_valid_email_verified_deep_link("NEBULA://verified"));

        for invalid in [
            "https://nebuladevstudios.com/verified.html",
            "http://verified",
            "javascript:alert(1)",
            "nebula://evil",
            "nebula://auth/other",
            "nebula://verified/extra",
            "nebula://verified?access_token=secret",
            "nebula://verified#token=abc",
            "nebula://user:pass@verified",
            "nebula://verified:1234",
            "",
        ] {
            assert!(
                !is_valid_email_verified_deep_link(invalid),
                "should reject invalid deep link: {invalid}"
            );
        }
    }
}
