use std::{env, process::Command};

fn main() {
    println!("cargo:rerun-if-changed=../client");
    let status = Command::new("java")
        .args(["-Dfile.encoding=UTF-8", "Build.java"])
        .arg(env::var_os("OUT_DIR").unwrap())
        .current_dir("../client")
        .status()
        .expect("Nebula Client requires JDK 17 or later on PATH");
    assert!(status.success(), "Could not compile Nebula Client");
    tauri_build::build()
}
