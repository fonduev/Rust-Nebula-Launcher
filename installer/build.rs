use std::fs;
use std::path::Path;

fn main() {
    let tauri_conf_path = Path::new("../src-tauri/tauri.conf.json");
    println!("cargo:rerun-if-changed={}", tauri_conf_path.display());
    println!("cargo:rerun-if-changed=../src-tauri/icons/icon.ico");
    println!("cargo:rerun-if-changed=../src-tauri/icons/128x128@2x.png");

    let raw = fs::read_to_string(tauri_conf_path)
        .expect("Failed to read ../src-tauri/tauri.conf.json (single source of truth for pubkey)");
    let parsed: serde_json::Value =
        serde_json::from_str(&raw).expect("Invalid JSON in ../src-tauri/tauri.conf.json");
    let pubkey = parsed
        .pointer("/plugins/updater/pubkey")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .expect("Missing plugins.updater.pubkey in ../src-tauri/tauri.conf.json");

    println!("cargo:rustc-env=NEBULA_UPDATER_PUBKEY={pubkey}");

    #[cfg(windows)]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("../src-tauri/icons/icon.ico");
        res.set("ProductName", "Nebula Launcher Setup");
        res.set("FileDescription", "Nebula Launcher Installer");
        res.set("CompanyName", "Nebula Studios");
        res.set("OriginalFilename", "NebulaSetup.exe");
        res.set("InternalName", "NebulaSetup");
        if let Err(e) = res.compile() {
            panic!("Failed to embed Windows icon/version resource: {e}");
        }
    }
}
