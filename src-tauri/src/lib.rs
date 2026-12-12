pub mod commands;
pub mod core;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::get_app_bootstrap,
            commands::is_offline_mode_unlocked,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Nebula Launcher");
}
