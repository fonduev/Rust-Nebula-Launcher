use std::{env, process::Command};

fn main() {
    // Only the portable workshop bridge is embedded in the launcher.
    // Loom's game files, Gradle caches and development runs are independent.
    for source in [
        "Build.java", "LiveModule.java", "NebulaClient.java", "Overlay.java",
        "Switchboard.java", "fabric.mod.json",
    ] {
        println!("cargo:rerun-if-changed=../client/{source}");
    }
    let status = Command::new("java")
        .args(["-Dfile.encoding=UTF-8", "Build.java"])
        .arg(env::var_os("OUT_DIR").unwrap())
        .current_dir("../client")
        .status()
        .expect("Nebula Client requires JDK 17 or later on PATH");
    assert!(status.success(), "Could not compile Nebula Client");
    tauri_build::build()
}
