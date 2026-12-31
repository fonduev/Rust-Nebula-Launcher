//! Motor universal de exportación e importación multiplataforma (Windows ↔ Linux).
//! Empaqueta por streaming (BufWriter + ZipWriter) sin cargar mundos enteros en RAM.

use crate::core::http::{compute_sha1_bytes, compute_sha512_bytes, download_verified_file_with_hashes};
use crate::core::java::infer_required_java_major;
use crate::core::modpacks::{
    install_curseforge_zip_bytes, install_mrpack_bytes, is_allowed_mrpack_url,
    ExportInstanceZipResult, ModpackImportResult,
};
use crate::core::modrinth::lookup_modrinth_by_sha1;
use crate::core::validate_instance_folder;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufWriter, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const MAX_IMPORT_FILES: usize = 5_000;
const MAX_IMPORT_TOTAL_BYTES: u64 = 1024 * 1024 * 1024; // 1 GB

const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

const KNOWN_CLIENT_ONLY_MOD_HINTS: &[&str] = &[
    "sodium",
    "iris",
    "oculus",
    "rubidium",
    "embeddium",
    "entityculling",
    "continuity",
    "indium",
    "lambdynamiclights",
    "modmenu",
    "replaymod",
    "dynamicfps",
    "immediatelyfast",
    "xaerominimap",
    "xaero_minimap",
    "essential",
    "blur",
    "appleskin",
    "zoomify",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptions {
    pub format: String, // "mrpack" | "curseforge" | "prism" | "gdlpack" | "server" | "backup" | "world" | "modlist"
    #[serde(default)]
    pub output_path: Option<String>,
    #[serde(default)]
    pub include_mods: bool,
    #[serde(default)]
    pub include_config: bool,
    #[serde(default)]
    pub include_defaultconfigs: bool,
    #[serde(default)]
    pub include_kubejs: bool,
    #[serde(default)]
    pub include_scripts: bool,
    #[serde(default)]
    pub include_datapacks: bool,
    #[serde(default)]
    pub include_resourcepacks: bool,
    #[serde(default)]
    pub include_shaderpacks: bool,
    #[serde(default)]
    pub include_options: bool,
    #[serde(default)]
    pub include_servers: bool,
    #[serde(default)]
    pub include_saves: bool,
    #[serde(default)]
    pub include_screenshots: bool,
    #[serde(default)]
    pub include_logs: bool,
    #[serde(default)]
    pub include_unresolved_in_overrides: bool,
    #[serde(default)]
    pub server_output_as_folder: bool,
    #[serde(default)]
    pub world_name: Option<String>,
    #[serde(default)]
    pub modlist_format: Option<String>, // "html" | "md" | "csv" | "json" | "txt"
    #[serde(default)]
    pub game_running: bool,
    #[serde(default)]
    pub confirmed_running_saves: bool,
    #[serde(default)]
    pub exclude_client_mod_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSuiteResult {
    pub format: String,
    pub output_path: String,
    pub entries_count: usize,
    pub size_bytes: u64,
    pub skipped_client_mods: Vec<String>,
    pub ambiguous_mods: Vec<String>,
    pub unresolved_mods: Vec<String>,
    pub warnings: Vec<String>,
    pub curseforge_notice: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModExportInfo {
    pub filename: String,
    pub name: String,
    pub version: String,
    pub loader: String,
    pub source: String,
    pub url: String,
    pub sha1: String,
    pub sha512: String,
    pub side: String, // "both" | "client" | "unknown"
}

pub fn to_zip_slash_path(raw: &str) -> String {
    raw.replace('\\', "/")
        .split('/')
        .filter(|s| !s.is_empty() && *s != ".")
        .collect::<Vec<_>>()
        .join("/")
}

pub fn unix_perms_for_path(zip_path: &str) -> u32 {
    if zip_path.to_ascii_lowercase().ends_with(".sh") {
        0o755
    } else {
        0o644
    }
}

pub fn normalize_line_endings(path: &str, bytes: &[u8]) -> Vec<u8> {
    let low = path.to_ascii_lowercase();
    let is_lf = low.ends_with(".sh")
        || low.ends_with(".json")
        || low.ends_with(".toml")
        || low.ends_with(".cfg");
    let is_crlf = low.ends_with(".bat");
    if !is_lf && !is_crlf {
        return bytes.to_vec();
    }
    let Ok(text) = std::str::from_utf8(bytes) else {
        return bytes.to_vec();
    };
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    if is_crlf {
        normalized.replace('\n', "\r\n").into_bytes()
    } else {
        normalized.into_bytes()
    }
}

pub fn sanitize_windows_filename(name: &str) -> String {
    let mut out: String = name
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    out = out.trim().trim_end_matches(['.', ' ']).to_string();
    if out.is_empty() {
        return "export".to_string();
    }
    let stem = out.split('.').next().unwrap_or(&out).to_ascii_uppercase();
    if WINDOWS_RESERVED_NAMES.iter().any(|r| *r == stem) {
        out = format!("_{out}");
    }
    out
}

pub fn detect_case_collisions(paths: &[String]) -> Vec<(String, String)> {
    let mut seen: HashMap<String, String> = HashMap::new();
    let mut collisions = Vec::new();
    for p in paths {
        let norm = to_zip_slash_path(p);
        let key = norm.to_ascii_lowercase();
        if let Some(prev) = seen.get(&key) {
            if prev != &norm {
                collisions.push((prev.clone(), norm));
            }
        } else {
            seen.insert(key, norm);
        }
    }
    collisions
}

pub fn is_mandatory_excluded(rel_path: &str, include_logs: bool) -> bool {
    let norm = to_zip_slash_path(rel_path).to_ascii_lowercase();
    if norm.is_empty() {
        return true;
    }
    let segments: Vec<&str> = norm.split('/').collect();
    let first = segments[0];
    if matches!(
        first,
        "accounts.json"
            | "launcher_accounts.json"
            | "vault"
            | "sessions"
            | "cookies"
            | ".nebula-client"
            | ".nebula-pending-mods.json"
            | ".quarantine"
            | ".update-backup"
            | "cache"
            | "webcache"
            | "webcache2"
    ) {
        return true;
    }
    if segments.iter().any(|s| {
        matches!(*s, "vault" | "sessions" | "cookies" | "accounts.json" | "launcher_accounts.json")
            || s.contains("apikey")
            || s.contains("id_rsa")
            || s.ends_with(".key")
    }) {
        return true;
    }
    if !include_logs {
        if matches!(first, "logs" | "crash-reports")
            || norm.ends_with(".log")
            || norm.ends_with(".log.gz")
            || norm.ends_with(".tmp")
            || norm.ends_with(".part")
        {
            return true;
        }
    }
    false
}

pub fn strip_personal_abs_paths(text: &str) -> String {
    text.lines()
        .filter(|line| {
            let low = line.to_ascii_lowercase();
            !(low.starts_with("javapath=")
                || low.contains(":\\users\\")
                || low.contains("/home/")
                || low.contains("/users/"))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn stream_bytes_to_zip(
    zip: &mut ZipWriter<BufWriter<File>>,
    zip_path: &str,
    data: &[u8],
) -> Result<(), String> {
    let norm = to_zip_slash_path(zip_path);
    if norm.is_empty() || norm.contains("..") {
        return Err(format!("Ruta inválida en ZIP de salida: '{zip_path}'"));
    }
    let processed = normalize_line_endings(&norm, data);
    let opts = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .system(zip::System::Unix)
        .unix_permissions(unix_perms_for_path(&norm));
    zip.start_file(&norm, opts)
        .map_err(|e| format!("Error iniciando entrada ZIP '{norm}': {e}"))?;
    zip.write_all(&processed)
        .map_err(|e| format!("Error escribiendo entrada ZIP '{norm}': {e}"))?;
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerPackPreview {
    pub included: Vec<String>,
    pub client_only: Vec<String>,
    pub ambiguous: Vec<String>,
}

pub fn preview_server_pack_mods(mc_dir: &Path, instance_folder: &str) -> Result<ServerPackPreview, String> {
    let safe = validate_instance_folder(instance_folder)?;
    let mods_dir = mc_dir.join("instances").join(&safe).join("mods");
    let mut included = Vec::new();
    let mut client_only = Vec::new();
    let mut ambiguous = Vec::new();
    if mods_dir.is_dir() {
        if let Ok(rd) = fs::read_dir(&mods_dir) {
            for entry in rd.flatten() {
                let p = entry.path();
                if !p.is_file() || p.is_symlink() {
                    continue;
                }
                let fname = entry.file_name().to_string_lossy().to_string();
                if !fname.ends_with(".jar") {
                    continue;
                }
                match classify_mod_side(&fname, &p).as_str() {
                    "client" => client_only.push(fname),
                    "both" => included.push(fname),
                    _ => ambiguous.push(fname),
                }
            }
        }
    }
    included.sort();
    client_only.sort();
    ambiguous.sort();
    Ok(ServerPackPreview {
        included,
        client_only,
        ambiguous,
    })
}

fn is_log_entry_path(zip_path: &str) -> bool {
    let low = to_zip_slash_path(zip_path).to_ascii_lowercase();
    low.starts_with("logs/")
        || low.starts_with("crash-reports/")
        || low.contains("/logs/")
        || low.contains("/crash-reports/")
        || low.ends_with(".log")
}

fn stream_file_to_zip(
    zip: &mut ZipWriter<BufWriter<File>>,
    zip_path: &str,
    file_path: &Path,
) -> Result<(), String> {
    let norm = to_zip_slash_path(zip_path);
    if norm.is_empty() || norm.contains("..") {
        return Err(format!("Ruta inválida en ZIP de salida: '{zip_path}'"));
    }
    let low = norm.to_ascii_lowercase();
    if is_log_entry_path(&norm) && (low.ends_with(".log") || low.ends_with(".txt")) {
        if let Ok(bytes) = fs::read(file_path) {
            let text = String::from_utf8_lossy(&bytes);
            let sanitized = crate::core::diagnostics::sanitize_diagnostics_text(&text);
            return stream_bytes_to_zip(zip, &norm, sanitized.as_bytes());
        }
    }
    if low.ends_with(".sh")
        || low.ends_with(".bat")
        || low.ends_with(".json")
        || low.ends_with(".toml")
        || low.ends_with(".cfg")
    {
        if let Ok(bytes) = fs::read(file_path) {
            return stream_bytes_to_zip(zip, &norm, &bytes);
        }
    }
    let opts = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .system(zip::System::Unix)
        .unix_permissions(unix_perms_for_path(&norm));
    zip.start_file(&norm, opts)
        .map_err(|e| format!("Error iniciando '{norm}': {e}"))?;
    let mut f = File::open(file_path)
        .map_err(|e| format!("Error abriendo {}: {e}", file_path.display()))?;
    std::io::copy(&mut f, zip)
        .map_err(|e| format!("Error transmitiendo '{norm}': {e}"))?;
    Ok(())
}

fn collect_safe_files(
    inst_canon: &Path,
    src_dir: &Path,
    rel_prefix: &str,
    zip_prefix: &str,
    include_logs: bool,
    out: &mut Vec<(String, PathBuf)>,
    warnings: &mut Vec<String>,
) {
    let Ok(rd) = fs::read_dir(src_dir) else {
        return;
    };
    for entry in rd.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let rel = if rel_prefix.is_empty() {
            name.clone()
        } else {
            format!("{rel_prefix}/{name}")
        };
        if is_mandatory_excluded(&rel, include_logs) {
            continue;
        }
        let path = entry.path();
        let meta = match fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        let actual = if meta.file_type().is_symlink() {
            match fs::canonicalize(&path) {
                Ok(c) if c.starts_with(inst_canon) => c,
                _ => {
                    warnings.push(format!("Enlace simbólico omitido por seguridad: {rel}"));
                    continue;
                }
            }
        } else {
            path
        };
        let zip_rel = if zip_prefix.is_empty() {
            to_zip_slash_path(&rel)
        } else {
            to_zip_slash_path(&format!("{zip_prefix}/{rel}"))
        };
        if actual.is_dir() {
            collect_safe_files(
                inst_canon,
                &actual,
                &rel,
                zip_prefix,
                include_logs,
                out,
                warnings,
            );
        } else if actual.is_file() {
            out.push((zip_rel, actual));
        }
    }
}

pub fn classify_mod_side(filename: &str, jar_path: &Path) -> String {
    if let Ok(file) = File::open(jar_path) {
        if let Ok(mut zip) = ZipArchive::new(file) {
            if let Ok(entry) = zip.by_name("fabric.mod.json") {
                let mut raw = String::new();
                if entry.take(128 * 1024).read_to_string(&mut raw).is_ok() {
                    if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                        if let Some(env) = val.get("environment").and_then(|v| v.as_str()) {
                            return match env.to_ascii_lowercase().as_str() {
                                "client" => "client".to_string(),
                                "*" | "both" => "both".to_string(),
                                "server" => "both".to_string(),
                                _ => "unknown".to_string(),
                            };
                        }
                    }
                }
            }
        }
    }
    let low = filename.to_ascii_lowercase();
    if KNOWN_CLIENT_ONLY_MOD_HINTS.iter().any(|h| low.contains(h)) {
        return "client".to_string();
    }
    "unknown".to_string()
}

fn inspect_jar_name_version(jar_path: &Path, fallback_name: &str) -> (String, String) {
    if let Ok(file) = File::open(jar_path) {
        if let Ok(mut zip) = ZipArchive::new(file) {
            for meta_name in ["fabric.mod.json", "quilt.mod.json"] {
                if let Ok(entry) = zip.by_name(meta_name) {
                    let mut raw = String::new();
                    if entry.take(128 * 1024).read_to_string(&mut raw).is_ok() {
                        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                            let d = v.get("quilt_loader").unwrap_or(&v);
                            let name = d
                                .get("name")
                                .or_else(|| d.get("metadata").and_then(|m| m.get("name")))
                                .and_then(|x| x.as_str())
                                .unwrap_or(fallback_name)
                                .to_string();
                            let ver = d
                                .get("version")
                                .and_then(|x| x.as_str())
                                .unwrap_or("—")
                                .to_string();
                            return (name, ver);
                        }
                    }
                }
            }
        }
    }
    (fallback_name.replace(".jar", ""), "—".to_string())
}

pub fn render_mod_list(mods: &[ModExportInfo], format: &str) -> (String, &'static str) {
    match format.trim().to_ascii_lowercase().as_str() {
        "md" | "markdown" => {
            let mut out = String::from("| Nombre | Versión | Loader | Origen | Enlace |\n|---|---|---|---|---|\n");
            for m in mods {
                out.push_str(&format!(
                    "| {} | {} | {} | {} | {} |\n",
                    m.name.replace('|', "\\|"),
                    m.version,
                    m.loader,
                    m.source,
                    if m.url.is_empty() { "—" } else { &m.url }
                ));
            }
            (out, "md")
        }
        "csv" => {
            let mut out = String::from("name,version,loader,source,url,filename\n");
            for m in mods {
                out.push_str(&format!(
                    "\"{}\",\"{}\",\"{}\",\"{}\",\"{}\",\"{}\"\n",
                    m.name.replace('"', "\"\""),
                    m.version.replace('"', "\"\""),
                    m.loader,
                    m.source,
                    m.url,
                    m.filename.replace('"', "\"\"")
                ));
            }
            (out, "csv")
        }
        "json" => (serde_json::to_string_pretty(mods).unwrap_or_else(|_| "[]".into()), "json"),
        "txt" => {
            let mut out = String::new();
            for m in mods {
                out.push_str(&format!(
                    "{} ({}) [{} · {}] {}\n",
                    m.name,
                    m.version,
                    m.loader,
                    m.source,
                    if m.url.is_empty() { "" } else { &m.url }
                ));
            }
            (out, "txt")
        }
        _ => {
            let mut rows = String::new();
            for m in mods {
                let esc = |s: &str| {
                    s.replace('&', "&amp;")
                        .replace('<', "&lt;")
                        .replace('>', "&gt;")
                        .replace('"', "&quot;")
                };
                let link = if m.url.starts_with("https://") {
                    format!("<a href=\"{}\">Ver</a>", esc(&m.url))
                } else {
                    "—".into()
                };
                rows.push_str(&format!(
                    "<tr><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td></tr>\n",
                    esc(&m.name),
                    esc(&m.version),
                    esc(&m.loader),
                    esc(&m.source),
                    link
                ));
            }
            (
                format!(
                    "<!doctype html><html lang=\"es\"><head><meta charset=\"utf-8\"><title>Lista de mods</title></head><body><h1>Lista de mods</h1><table><thead><tr><th>Nombre</th><th>Versión</th><th>Loader</th><th>Origen</th><th>Enlace</th></tr></thead><tbody>{rows}</tbody></table></body></html>"
                ),
                "html",
            )
        }
    }
}

pub fn build_server_start_scripts(java_major: u32) -> (String, String, String) {
    let sh = "#!/usr/bin/env sh\nset -e\njava -Xms2G -Xmx4G -jar server.jar nogui\n".to_string();
    let bat = "@echo off\r\njava -Xms2G -Xmx4G -jar server.jar nogui\r\npause\r\n".to_string();
    let readme = format!(
        "Servidor exportado desde Nebula Launcher\n\
         Java recomendado: Java {java_major}\n\
         Linux/macOS: chmod +x start.sh && ./start.sh\n\
         Windows: ejecuta start.bat\n\
         Acepta el EULA de Minecraft en eula.txt antes del primer arranque.\n"
    );
    (sh, bat, readme)
}

fn build_prism_files(
    name: &str,
    mc_version: &str,
    loader: &str,
    loader_version: &str,
) -> (String, String) {
    let mut comps = vec![serde_json::json!({
        "cachedName": "Minecraft",
        "uid": "net.minecraft",
        "version": mc_version
    })];
    match loader {
        "fabric" if !loader_version.is_empty() => comps.push(serde_json::json!({
            "cachedName": "Fabric Loader",
            "uid": "net.fabricmc.fabric-loader",
            "version": loader_version
        })),
        "quilt" if !loader_version.is_empty() => comps.push(serde_json::json!({
            "cachedName": "Quilt Loader",
            "uid": "org.quiltmc.quilt-loader",
            "version": loader_version
        })),
        "neoforge" if !loader_version.is_empty() => comps.push(serde_json::json!({
            "cachedName": "NeoForge",
            "uid": "net.neoforged",
            "version": loader_version
        })),
        "forge" if !loader_version.is_empty() => comps.push(serde_json::json!({
            "cachedName": "Forge",
            "uid": "net.minecraftforge",
            "version": loader_version
        })),
        _ => {}
    }
    let mmc_pack = serde_json::json!({
        "formatVersion": 1,
        "components": comps,
    });
    let cfg = strip_personal_abs_paths(&format!(
        "InstanceType=OneSix\nname={name}\nOverrideMemory=false\n"
    ));
    (
        cfg,
        serde_json::to_string_pretty(&mmc_pack).unwrap_or_else(|_| "{}".into()),
    )
}

fn default_export_path(mc_dir: &Path, safe_name: &str, ext: &str) -> PathBuf {
    let dir = mc_dir.join(".nebula-launcher").join("exports");
    let _ = fs::create_dir_all(&dir);
    dir.join(format!("{}.{}", sanitize_windows_filename(safe_name), ext))
}

fn resolve_out_path(mc_dir: &Path, custom: Option<&str>, safe_name: &str, ext: &str) -> PathBuf {
    if let Some(raw) = custom.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(raw);
        if let Some(parent) = p.parent() {
            let _ = fs::create_dir_all(parent);
        }
        p
    } else {
        default_export_path(mc_dir, safe_name, ext)
    }
}

pub async fn export_universal(
    mc_dir: &Path,
    instance_folder: &str,
    opts: &ExportOptions,
) -> Result<ExportSuiteResult, String> {
    let safe = validate_instance_folder(instance_folder)?;
    let inst_dir = mc_dir.join("instances").join(&safe);
    if !inst_dir.is_dir() {
        return Err(format!("La instancia '{safe}' no existe."));
    }
    let inst_canon = fs::canonicalize(&inst_dir).map_err(|e| e.to_string())?;
    let meta_raw = fs::read_to_string(inst_dir.join("instance.json")).unwrap_or_default();
    let meta: serde_json::Value = serde_json::from_str(&meta_raw).unwrap_or_default();
    let pack_name = meta.get("name").and_then(|v| v.as_str()).unwrap_or(&safe).to_string();
    let mc_version = meta.get("mcVersion").and_then(|v| v.as_str()).unwrap_or("1.21.1").to_string();
    let loader = meta.get("loader").and_then(|v| v.as_str()).unwrap_or("vanilla").to_lowercase();
    let loader_version = meta.get("loaderVersion").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let java_major = infer_required_java_major(Some(mc_dir), &mc_version);

    let mut warnings = Vec::new();
    let mut skipped_client_mods = Vec::new();
    let mut ambiguous_mods = Vec::new();
    let mut unresolved_mods = Vec::new();
    let mut curseforge_notice = None;

    if opts.include_saves && opts.game_running && !opts.confirmed_running_saves {
        return Err("La instancia está en ejecución. Ciérrala o confirma antes de exportar mundos (saves/).".to_string());
    }

    // Escanear mods locales (solo metadatos + hashes; sin mantener todos los JAR en memoria)
    let mods_dir = inst_dir.join("mods");
    let mut local_mods: Vec<(ModExportInfo, PathBuf)> = Vec::new();
    if mods_dir.is_dir() {
        let mut raw_list = Vec::new();
        if let Ok(rd) = fs::read_dir(&mods_dir) {
            for entry in rd.flatten() {
                let p = entry.path();
                if !p.is_file() || p.is_symlink() {
                    continue;
                }
                let fname = entry.file_name().to_string_lossy().to_string();
                if !fname.ends_with(".jar") {
                    continue;
                }
                if let Ok(bytes) = fs::read(&p) {
                    let sha1 = compute_sha1_bytes(&bytes);
                    let sha512 = compute_sha512_bytes(&bytes);
                    let (mname, mver) = inspect_jar_name_version(&p, &fname);
                    let side = classify_mod_side(&fname, &p);
                    raw_list.push((fname, mname, mver, sha1, sha512, side, p));
                }
            }
        }
        let sha1s: Vec<String> = raw_list.iter().map(|x| x.3.clone()).collect();
        let modrinth_hits = if matches!(opts.format.as_str(), "mrpack" | "gdlpack" | "modlist") {
            lookup_modrinth_by_sha1(&sha1s).await.unwrap_or_default()
        } else {
            HashMap::new()
        };
        for (fname, mname, mver, sha1, sha512, side, path) in raw_list {
            let (source, url) = if let Some(hit) = modrinth_hits.get(&sha1) {
                ("Modrinth".to_string(), hit.url.clone())
            } else {
                ("Local".to_string(), String::new())
            };
            local_mods.push((
                ModExportInfo {
                    filename: fname,
                    name: mname,
                    version: mver,
                    loader: loader.clone(),
                    source,
                    url,
                    sha1,
                    sha512,
                    side,
                },
                path,
            ));
        }
    }

    // Formato h: Lista de mods
    if opts.format == "modlist" {
        let list_fmt = opts.modlist_format.as_deref().unwrap_or("md");
        let infos: Vec<ModExportInfo> = local_mods.into_iter().map(|(m, _)| m).collect();
        let (body, ext) = render_mod_list(&infos, list_fmt);
        let out_path = resolve_out_path(
            mc_dir,
            opts.output_path.as_deref(),
            &format!("{safe}-mods"),
            ext,
        );
        fs::write(&out_path, body.as_bytes()).map_err(|e| e.to_string())?;
        return Ok(ExportSuiteResult {
            format: "modlist".into(),
            output_path: out_path.to_string_lossy().replace('\\', "/"),
            entries_count: infos.len(),
            size_bytes: body.len() as u64,
            skipped_client_mods,
            ambiguous_mods,
            unresolved_mods,
            warnings,
            curseforge_notice,
        });
    }

    // Formato g: Mundo individual
    if opts.format == "world" {
        let world_raw = opts
            .world_name
            .as_deref()
            .ok_or_else(|| "Elige un mundo para exportar.".to_string())?;
        let safe_world = validate_instance_folder(world_raw)?;
        let world_dir = inst_dir.join("saves").join(&safe_world);
        if !world_dir.is_dir() {
            return Err("El mundo seleccionado no existe.".to_string());
        }
        let out_path = resolve_out_path(
            mc_dir,
            opts.output_path.as_deref(),
            &safe_world,
            "zip",
        );
        let mut files = Vec::new();
        collect_safe_files(&inst_canon, &world_dir, "", &safe_world, false, &mut files, &mut warnings);
        let zip_paths: Vec<String> = files.iter().map(|(p, _)| p.clone()).collect();
        for (a, b) in detect_case_collisions(&zip_paths) {
            warnings.push(format!("Colisión de mayúsculas/minúsculas: {a} ↔ {b}"));
        }
        let f = File::create(&out_path).map_err(|e| e.to_string())?;
        let mut zip = ZipWriter::new(BufWriter::new(f));
        for (zp, fp) in &files {
            stream_file_to_zip(&mut zip, zp, fp)?;
        }
        let w = zip.finish().map_err(|e| e.to_string())?;
        drop(w);
        let sz = fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);
        return Ok(ExportSuiteResult {
            format: "world".into(),
            output_path: out_path.to_string_lossy().replace('\\', "/"),
            entries_count: files.len(),
            size_bytes: sz,
            skipped_client_mods,
            ambiguous_mods,
            unresolved_mods,
            warnings,
            curseforge_notice,
        });
    }

    // Recopilar carpetas seleccionadas según el formato
    let mut selected_files: Vec<(String, PathBuf)> = Vec::new();
    let is_server = opts.format == "server";
    let push_dir = |subdir: &str, prefix: &str, out: &mut Vec<(String, PathBuf)>, w: &mut Vec<String>| {
        let p = inst_dir.join(subdir);
        if p.is_dir() {
            collect_safe_files(
                &inst_canon,
                &p,
                subdir,
                prefix,
                opts.include_logs,
                out,
                w,
            );
        }
    };
    let push_file = |fname: &str, prefix: &str, out: &mut Vec<(String, PathBuf)>| {
        let p = inst_dir.join(fname);
        if p.is_file() && !is_mandatory_excluded(fname, opts.include_logs) {
            let zp = if prefix.is_empty() {
                fname.to_string()
            } else {
                format!("{prefix}/{fname}")
            };
            out.push((to_zip_slash_path(&zp), p));
        }
    };

    let content_prefix = match opts.format.as_str() {
        "mrpack" | "curseforge" | "gdlpack" => "overrides",
        "prism" => ".minecraft",
        _ => "",
    };

    if opts.include_config {
        push_dir("config", content_prefix, &mut selected_files, &mut warnings);
    }
    if opts.include_defaultconfigs {
        push_dir("defaultconfigs", content_prefix, &mut selected_files, &mut warnings);
    }
    if opts.include_kubejs {
        push_dir("kubejs", content_prefix, &mut selected_files, &mut warnings);
    }
    if opts.include_scripts {
        push_dir("scripts", content_prefix, &mut selected_files, &mut warnings);
    }
    if opts.include_datapacks {
        push_dir("datapacks", content_prefix, &mut selected_files, &mut warnings);
    }
    if !is_server && opts.include_resourcepacks {
        push_dir("resourcepacks", content_prefix, &mut selected_files, &mut warnings);
    }
    if !is_server && opts.include_shaderpacks {
        push_dir("shaderpacks", content_prefix, &mut selected_files, &mut warnings);
    }
    if !is_server && opts.include_options {
        push_file("options.txt", content_prefix, &mut selected_files);
    }
    if !is_server && opts.include_servers {
        push_file("servers.dat", content_prefix, &mut selected_files);
    }
    if opts.include_saves && !matches!(opts.format.as_str(), "mrpack" | "curseforge" | "gdlpack") {
        push_dir("saves", content_prefix, &mut selected_files, &mut warnings);
    }
    if opts.include_logs {
        push_dir("logs", content_prefix, &mut selected_files, &mut warnings);
        push_dir("crash-reports", content_prefix, &mut selected_files, &mut warnings);
    }
    if !is_server && opts.include_screenshots && opts.format == "backup" {
        push_dir("screenshots", content_prefix, &mut selected_files, &mut warnings);
    }

    // Formato e: Server Pack como carpeta
    if is_server && opts.server_output_as_folder {
        let out_dir = resolve_out_path(
            mc_dir,
            opts.output_path.as_deref(),
            &format!("{safe}-server"),
            "dir",
        );
        fs::create_dir_all(out_dir.join("mods")).map_err(|e| e.to_string())?;
        let mut count = 0usize;
        for (m, path) in &local_mods {
            if m.side == "client" || opts.exclude_client_mod_files.contains(&m.filename) {
                skipped_client_mods.push(m.filename.clone());
                continue;
            }
            if m.side == "unknown" {
                ambiguous_mods.push(m.filename.clone());
            }
            fs::copy(path, out_dir.join("mods").join(&m.filename)).map_err(|e| e.to_string())?;
            count += 1;
        }
        for (zp, fp) in &selected_files {
            let dest = out_dir.join(zp);
            if let Some(par) = dest.parent() {
                let _ = fs::create_dir_all(par);
            }
            let _ = fs::copy(fp, dest);
            count += 1;
        }
        let (sh, bat, readme) = build_server_start_scripts(java_major);
        fs::write(out_dir.join("start.sh"), normalize_line_endings("start.sh", sh.as_bytes())).map_err(|e| e.to_string())?;
        fs::write(out_dir.join("start.bat"), normalize_line_endings("start.bat", bat.as_bytes())).map_err(|e| e.to_string())?;
        fs::write(out_dir.join("LEEME_SERVIDOR.txt"), readme.as_bytes()).map_err(|e| e.to_string())?;
        count += 3;
        return Ok(ExportSuiteResult {
            format: "server".into(),
            output_path: out_dir.to_string_lossy().replace('\\', "/"),
            entries_count: count,
            size_bytes: 0,
            skipped_client_mods,
            ambiguous_mods,
            unresolved_mods,
            warnings,
            curseforge_notice,
        });
    }

    let ext = match opts.format.as_str() {
        "mrpack" => "mrpack",
        "gdlpack" => "gdlpack",
        _ => "zip",
    };
    let out_path = resolve_out_path(
        mc_dir,
        opts.output_path.as_deref(),
        &format!("{safe}-{}", opts.format),
        ext,
    );
    let f = File::create(&out_path).map_err(|e| e.to_string())?;
    let mut zip = ZipWriter::new(BufWriter::new(f));
    let mut entries_count = 0usize;
    let mut all_zip_paths: Vec<String> = Vec::new();

    match opts.format.as_str() {
        "mrpack" => {
            let mut files_json = Vec::new();
            for (m, p) in &local_mods {
                if !opts.include_mods {
                    continue;
                }
                if m.source == "Modrinth" && is_allowed_mrpack_url(&m.url) {
                    let fsz = fs::metadata(p).map(|x| x.len()).unwrap_or(0);
                    let server_env = if m.side == "client" { "unsupported" } else { "optional" };
                    files_json.push(serde_json::json!({
                        "path": format!("mods/{}", m.filename),
                        "hashes": { "sha1": m.sha1, "sha512": m.sha512 },
                        "env": { "client": "required", "server": server_env },
                        "downloads": [m.url],
                        "fileSize": fsz
                    }));
                } else {
                    unresolved_mods.push(m.filename.clone());
                    if opts.include_unresolved_in_overrides {
                        let zp = format!("overrides/mods/{}", m.filename);
                        stream_file_to_zip(&mut zip, &zp, p)?;
                        all_zip_paths.push(zp);
                        entries_count += 1;
                    }
                }
            }
            let mut deps = serde_json::Map::new();
            deps.insert("minecraft".into(), serde_json::Value::String(mc_version.clone()));
            if !loader_version.is_empty() {
                let key = match loader.as_str() {
                    "fabric" => "fabric-loader",
                    "quilt" => "quilt-loader",
                    "neoforge" => "neoforge",
                    "forge" => "forge",
                    _ => "",
                };
                if !key.is_empty() {
                    deps.insert(key.into(), serde_json::Value::String(loader_version.clone()));
                }
            }
            let idx = serde_json::json!({
                "formatVersion": 1,
                "game": "minecraft",
                "versionId": "1.0.0",
                "name": pack_name,
                "summary": "Exportado desde Nebula Launcher",
                "files": files_json,
                "dependencies": deps,
            });
            stream_bytes_to_zip(
                &mut zip,
                "modrinth.index.json",
                serde_json::to_string_pretty(&idx).unwrap_or_default().as_bytes(),
            )?;
            entries_count += 1;
        }
        "curseforge" => {
            let cf_configured = std::env::var("NEBULA_CURSEFORGE_PROXY_URL")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .is_some();
            if !cf_configured {
                curseforge_notice = Some(
                    "CurseForge no está conectado en esta instalación: no se inventaron IDs de proyecto/archivo. Usa .mrpack, Prism o Respaldo portable si quieres distribución completa.".to_string()
                );
            }
            let mut mod_loaders = Vec::new();
            if loader != "vanilla" && !loader_version.is_empty() {
                mod_loaders.push(serde_json::json!({
                    "id": format!("{loader}-{loader_version}"),
                    "primary": true
                }));
            }
            let manifest = serde_json::json!({
                "minecraft": { "version": mc_version, "modLoaders": mod_loaders },
                "manifestType": "minecraftModpack",
                "manifestVersion": 1,
                "name": pack_name,
                "version": "1.0.0",
                "author": "Nebula Launcher",
                "files": [],
                "overrides": "overrides"
            });
            stream_bytes_to_zip(
                &mut zip,
                "manifest.json",
                serde_json::to_string_pretty(&manifest).unwrap_or_default().as_bytes(),
            )?;
            entries_count += 1;
            if opts.include_mods && opts.include_unresolved_in_overrides {
                let mut credits = String::from("Créditos de mods incluidos localmente (verifica sus licencias antes de redistribuir):\n\n");
                for (m, p) in &local_mods {
                    let zp = format!("overrides/mods/{}", m.filename);
                    stream_file_to_zip(&mut zip, &zp, p)?;
                    all_zip_paths.push(zp);
                    entries_count += 1;
                    credits.push_str(&format!("- {} ({}) — {}\n", m.name, m.version, m.filename));
                }
                stream_bytes_to_zip(&mut zip, "CREDITOS_MODS.txt", credits.as_bytes())?;
                entries_count += 1;
            }
        }
        "prism" => {
            let (cfg, mmc) = build_prism_files(&pack_name, &mc_version, &loader, &loader_version);
            stream_bytes_to_zip(&mut zip, "instance.cfg", cfg.as_bytes())?;
            stream_bytes_to_zip(&mut zip, "mmc-pack.json", mmc.as_bytes())?;
            entries_count += 2;
            if opts.include_mods {
                for (m, p) in &local_mods {
                    let zp = format!(".minecraft/mods/{}", m.filename);
                    stream_file_to_zip(&mut zip, &zp, p)?;
                    all_zip_paths.push(zp);
                    entries_count += 1;
                }
            }
        }
        "gdlpack" => {
            let mut entries_json = Vec::new();
            for (m, p) in &local_mods {
                if !opts.include_mods {
                    continue;
                }
                if m.source == "Modrinth" && is_allowed_mrpack_url(&m.url) {
                    entries_json.push(serde_json::json!({
                        "path": format!("mods/{}", m.filename),
                        "hashes": { "sha1": m.sha1, "sha512": m.sha512 },
                        "downloadUrl": m.url,
                    }));
                } else {
                    unresolved_mods.push(m.filename.clone());
                    if opts.include_unresolved_in_overrides {
                        let zp = format!("overrides/mods/{}", m.filename);
                        stream_file_to_zip(&mut zip, &zp, p)?;
                        all_zip_paths.push(zp);
                        entries_count += 1;
                    }
                }
            }
            let created_at = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let gdl = serde_json::json!({
                "formatVersion": 1,
                "name": pack_name,
                "createdAt": created_at,
                "dependencies": {
                    "minecraft": mc_version,
                    "loader": loader,
                    "loaderVersion": loader_version,
                },
                "entries": entries_json,
                "overrides": "overrides",
            });
            stream_bytes_to_zip(
                &mut zip,
                "gdlpack.json",
                serde_json::to_string_pretty(&gdl).unwrap_or_default().as_bytes(),
            )?;
            entries_count += 1;
            let icon = inst_dir.join("icon.png");
            if icon.is_file() {
                stream_file_to_zip(&mut zip, ".gdl/icon.png", &icon)?;
                entries_count += 1;
            }
        }
        "server" => {
            for (m, p) in &local_mods {
                if m.side == "client" || opts.exclude_client_mod_files.contains(&m.filename) {
                    skipped_client_mods.push(m.filename.clone());
                    continue;
                }
                if m.side == "unknown" {
                    ambiguous_mods.push(m.filename.clone());
                }
                let zp = format!("mods/{}", m.filename);
                stream_file_to_zip(&mut zip, &zp, p)?;
                all_zip_paths.push(zp);
                entries_count += 1;
            }
            let (sh, bat, readme) = build_server_start_scripts(java_major);
            stream_bytes_to_zip(&mut zip, "start.sh", sh.as_bytes())?;
            stream_bytes_to_zip(&mut zip, "start.bat", bat.as_bytes())?;
            stream_bytes_to_zip(&mut zip, "LEEME_SERVIDOR.txt", readme.as_bytes())?;
            entries_count += 3;
        }
        _ => {
            // backup portable completo
            let clean_meta = serde_json::json!({
                "name": pack_name,
                "mcVersion": mc_version,
                "loader": loader,
                "loaderVersion": loader_version,
            });
            stream_bytes_to_zip(
                &mut zip,
                "instance.json",
                serde_json::to_string_pretty(&clean_meta).unwrap_or_default().as_bytes(),
            )?;
            stream_bytes_to_zip(
                &mut zip,
                "AVISO_USO_PERSONAL.txt",
                "Respaldo portable para uso personal. Respeta las licencias de los mods y packs antes de compartirlo públicamente.\n".as_bytes(),
            )?;
            entries_count += 2;
            if opts.include_mods {
                for (m, p) in &local_mods {
                    let zp = format!("mods/{}", m.filename);
                    stream_file_to_zip(&mut zip, &zp, p)?;
                    all_zip_paths.push(zp);
                    entries_count += 1;
                }
            }
        }
    }

    for (zp, fp) in &selected_files {
        stream_file_to_zip(&mut zip, zp, fp)?;
        all_zip_paths.push(zp.clone());
        entries_count += 1;
    }

    for (a, b) in detect_case_collisions(&all_zip_paths) {
        warnings.push(format!("Colisión de mayúsculas/minúsculas: {a} ↔ {b}"));
    }

    let _ = zip.finish().map_err(|e| e.to_string())?;
    let size_bytes = fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);

    Ok(ExportSuiteResult {
        format: opts.format.clone(),
        output_path: out_path.to_string_lossy().replace('\\', "/"),
        entries_count,
        size_bytes,
        skipped_client_mods,
        ambiguous_mods,
        unresolved_mods,
        warnings,
        curseforge_notice,
    })
}

fn safe_extract_zip_entry_path(raw: &str) -> Result<PathBuf, String> {
    let norm = raw.replace('\\', "/");
    if norm.starts_with('/') || norm.contains('\0') {
        return Err(format!("Ruta peligrosa en archivo importado: '{raw}'"));
    }
    let p = Path::new(&norm);
    let mut clean = PathBuf::new();
    for comp in p.components() {
        match comp {
            Component::Normal(s) => clean.push(s),
            Component::CurDir => {}
            _ => return Err(format!("Zip-slip detectado en '{raw}'")),
        }
    }
    if clean.as_os_str().is_empty() {
        return Err("Entrada vacía en archivo importado.".to_string());
    }
    Ok(clean)
}

pub async fn import_universal_pack_bytes(
    mc_dir: &Path,
    bytes: &[u8],
    custom_name: Option<&str>,
) -> Result<ModpackImportResult, String> {
    let cursor = std::io::Cursor::new(bytes);
    let mut archive = ZipArchive::new(cursor).map_err(|_| "El archivo no es un paquete ZIP válido.".to_string())?;
    if archive.len() > MAX_IMPORT_FILES {
        return Err("El paquete excede el límite máximo de archivos permitidos.".to_string());
    }

    let mut has_mrpack = false;
    let mut has_cf = false;
    let mut has_prism = false;
    let mut has_gdl = false;
    let mut has_backup = false;
    let mut total_uncompressed = 0u64;

    for i in 0..archive.len() {
        let f = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = f.name().map(|s| s.into_owned()).map_err(|e| e.to_string())?;
        if !name.ends_with('/') {
            let _ = safe_extract_zip_entry_path(&name)?;
        }
        total_uncompressed = total_uncompressed.saturating_add(f.size());
        if total_uncompressed > MAX_IMPORT_TOTAL_BYTES {
            return Err("El tamaño descomprimido supera el límite permitido (1 GB).".to_string());
        }
        match name.as_str() {
            "modrinth.index.json" => has_mrpack = true,
            "manifest.json" => has_cf = true,
            "mmc-pack.json" | "instance.cfg" => has_prism = true,
            "gdlpack.json" => has_gdl = true,
            "instance.json" => has_backup = true,
            _ => {}
        }
    }

    if has_mrpack {
        return install_mrpack_bytes(mc_dir, bytes, custom_name, None, None).await;
    }
    if has_cf {
        return install_curseforge_zip_bytes(mc_dir, bytes, custom_name).await;
    }

    // Prism / MultiMC, GDLauncher .gdlpack, o respaldo portable
    let mut archive = ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let mut name = custom_name.unwrap_or("Instancia importada").to_string();
    let mut mc_version = "1.21.1".to_string();
    let mut loader = "vanilla".to_string();
    let mut loader_version = String::new();
    let mut warnings = Vec::new();
    let mut downloaded_mods = 0usize;
    let mut extracted_overrides = 0usize;
    let format = if has_prism {
        "prism"
    } else if has_gdl {
        "gdlpack"
    } else if has_backup {
        "backup"
    } else {
        return Err("Formato no reconocido. Admite .mrpack, CurseForge, Prism/MultiMC, .gdlpack y respaldo portable.".to_string());
    };

    if has_prism {
        if let Ok(mut f) = archive.by_name("mmc-pack.json") {
            let mut s = String::new();
            let _ = f.read_to_string(&mut s);
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&s) {
                if let Some(arr) = v.get("components").and_then(|c| c.as_array()) {
                    for c in arr {
                        let uid = c.get("uid").and_then(|x| x.as_str()).unwrap_or("");
                        let ver = c.get("version").and_then(|x| x.as_str()).unwrap_or("");
                        match uid {
                            "net.minecraft" => mc_version = ver.to_string(),
                            "net.fabricmc.fabric-loader" => { loader = "fabric".into(); loader_version = ver.into(); }
                            "org.quiltmc.quilt-loader" => { loader = "quilt".into(); loader_version = ver.into(); }
                            "net.neoforged" => { loader = "neoforge".into(); loader_version = ver.into(); }
                            "net.minecraftforge" => { loader = "forge".into(); loader_version = ver.into(); }
                            _ => {}
                        }
                    }
                }
            }
        }
    } else if has_gdl {
        if let Ok(mut f) = archive.by_name("gdlpack.json") {
            let mut s = String::new();
            let _ = f.read_to_string(&mut s);
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&s) {
                if let Some(n) = v.get("name").and_then(|x| x.as_str()) { name = n.to_string(); }
                if let Some(d) = v.get("dependencies") {
                    if let Some(m) = d.get("minecraft").and_then(|x| x.as_str()) { mc_version = m.into(); }
                    if let Some(l) = d.get("loader").and_then(|x| x.as_str()) { loader = l.into(); }
                    if let Some(lv) = d.get("loaderVersion").and_then(|x| x.as_str()) { loader_version = lv.into(); }
                }
            }
        }
    } else if has_backup {
        if let Ok(mut f) = archive.by_name("instance.json") {
            let mut s = String::new();
            let _ = f.read_to_string(&mut s);
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&s) {
                if let Some(n) = v.get("name").and_then(|x| x.as_str()) { name = n.into(); }
                if let Some(m) = v.get("mcVersion").and_then(|x| x.as_str()) { mc_version = m.into(); }
                if let Some(l) = v.get("loader").and_then(|x| x.as_str()) { loader = l.into(); }
                if let Some(lv) = v.get("loaderVersion").and_then(|x| x.as_str()) { loader_version = lv.into(); }
            }
        }
    }

    let safe_folder = crate::core::importer::sanitize_import_folder_name(&name)?;
    let inst_dir = mc_dir.join("instances").join(&safe_folder);
    fs::create_dir_all(inst_dir.join("mods")).map_err(|e| e.to_string())?;

    let mut gdl_downloads: Vec<(PathBuf, String, Option<String>, Option<String>)> = Vec::new();
    if has_gdl {
        if let Ok(mut f) = archive.by_name("gdlpack.json") {
            let mut s = String::new();
            let _ = f.read_to_string(&mut s);
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&s) {
                if let Some(entries) = v.get("entries").and_then(|e| e.as_array()) {
                    for e in entries {
                        let Some(rel) = e.get("path").and_then(|x| x.as_str()) else { continue };
                        let Some(url) = e.get("downloadUrl").and_then(|x| x.as_str()) else { continue };
                        if !is_allowed_mrpack_url(url) {
                            warnings.push(format!("URL externa omitida en .gdlpack: {rel}"));
                            continue;
                        }
                        if let Ok(clean) = safe_extract_zip_entry_path(rel) {
                            let sha1 = e.pointer("/hashes/sha1").and_then(|x| x.as_str()).map(str::to_string);
                            let sha512 = e.pointer("/hashes/sha512").and_then(|x| x.as_str()).map(str::to_string);
                            gdl_downloads.push((inst_dir.join(clean), url.to_string(), sha1, sha512));
                        }
                    }
                }
            }
        }
    }

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let raw_name = entry.name().map(|s| s.into_owned()).map_err(|e| e.to_string())?;
        if raw_name.ends_with('/') {
            continue;
        }
        let sub = if has_prism {
            raw_name.strip_prefix(".minecraft/").or_else(|| raw_name.strip_prefix("minecraft/"))
        } else if has_gdl {
            raw_name.strip_prefix("overrides/")
        } else {
            Some(raw_name.as_str())
        };
        let Some(sub_rel) = sub else { continue };
        if is_mandatory_excluded(sub_rel, false) {
            continue;
        }
        let clean = safe_extract_zip_entry_path(sub_rel)?;
        let dest = inst_dir.join(clean);
        if let Some(parent) = dest.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let mut out_file = File::create(&dest).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut out_file).map_err(|e| e.to_string())?;
        extracted_overrides += 1;
    }

    if !gdl_downloads.is_empty() {
        let client = crate::core::http::build_http_client()?;
        for (dest, url, sha1, sha512) in gdl_downloads {
            match download_verified_file_with_hashes(
                &client,
                &url,
                &dest,
                sha1.as_deref(),
                sha512.as_deref(),
                None,
            )
            .await
            {
                Ok(_) => downloaded_mods += 1,
                Err(err) => warnings.push(err),
            }
        }
    }

    let inst_meta = serde_json::json!({
        "name": safe_folder,
        "folderName": safe_folder,
        "mcVersion": mc_version,
        "loader": loader,
        "loaderVersion": loader_version,
        "source": format,
        "totalPlaytimeMinutes": 0
    });
    fs::write(
        inst_dir.join("instance.json"),
        serde_json::to_string_pretty(&inst_meta).unwrap_or_default(),
    )
    .map_err(|e| e.to_string())?;

    Ok(ModpackImportResult {
        format: format.to_string(),
        instance_folder: safe_folder.clone(),
        name: safe_folder,
        mc_version,
        loader,
        loader_version,
        downloaded_mods,
        extracted_overrides,
        pending_proxy_cf_files: 0,
        warnings,
    })
}

pub fn _unused_zip_type_anchor(_: ExportInstanceZipResult) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn portability_helpers_enforce_slashes_perms_endings_and_windows_names() {
        assert_eq!(to_zip_slash_path(r"overrides\mods\sodium.jar"), "overrides/mods/sodium.jar");
        assert_eq!(unix_perms_for_path("start.sh"), 0o755);
        assert_eq!(unix_perms_for_path("mods/sodium.jar"), 0o644);
        assert_eq!(normalize_line_endings("start.sh", b"a\r\nb\r\n"), b"a\nb\n");
        assert_eq!(normalize_line_endings("start.bat", b"a\nb\n"), b"a\r\nb\r\n");
        assert_eq!(sanitize_windows_filename("CON.txt"), "_CON.txt");
        assert_eq!(sanitize_windows_filename("bad:name?.zip "), "bad_name_.zip");

        let cols = detect_case_collisions(&["mods/Foo.jar".into(), "mods/foo.jar".into()]);
        assert_eq!(cols.len(), 1);
    }

    #[test]
    fn mandatory_exclusions_and_personal_path_stripping() {
        assert!(is_mandatory_excluded("accounts.json", true));
        assert!(is_mandatory_excluded("vault/ms.bin", true));
        assert!(is_mandatory_excluded("sessions/abc.json", true));
        assert!(is_mandatory_excluded("logs/latest.log", false));
        assert!(is_mandatory_excluded("crash-reports/c1.txt", false));
        assert!(!is_mandatory_excluded("config/sodium.json", false));
        let cleaned = strip_personal_abs_paths("name=Pack\nJavaPath=C:\\Users\\alice\\java.exe\nOverrideMemory=false\n");
        assert!(!cleaned.contains("alice"));
        assert!(cleaned.contains("name=Pack"));
    }

    #[test]
    fn export_formats_generate_valid_packages_and_filter_client_mods() {
        let tmp = tempfile::tempdir().unwrap();
        let inst = tmp.path().join("instances/TestPack");
        fs::create_dir_all(inst.join("mods")).unwrap();
        fs::create_dir_all(inst.join("config")).unwrap();
        fs::create_dir_all(inst.join("saves/World1")).unwrap();
        fs::write(inst.join("instance.json"), r#"{"name":"TestPack","mcVersion":"1.21.4","loader":"fabric","loaderVersion":"0.16.10"}"#).unwrap();
        fs::write(inst.join("config/test.toml"), "enabled = true\r\n").unwrap();
        fs::write(inst.join("saves/World1/level.dat"), b"leveldata").unwrap();
        fs::write(inst.join("accounts.json"), b"{\"secret\":true}").unwrap();
        fs::write(inst.join("mods/sodium-client.jar"), b"dummy").unwrap();
        fs::write(inst.join("mods/corelib.jar"), b"dummy").unwrap();

        let rt = tokio::runtime::Runtime::new().unwrap();

        // CurseForge honest export (no fake IDs!)
        let cf_res = rt.block_on(export_universal(tmp.path(), "TestPack", &ExportOptions {
            format: "curseforge".into(),
            output_path: None,
            include_mods: true,
            include_config: true,
            include_defaultconfigs: false,
            include_kubejs: false,
            include_scripts: false,
            include_datapacks: false,
            include_resourcepacks: false,
            include_shaderpacks: false,
            include_options: false,
            include_servers: false,
            include_saves: false,
            include_screenshots: false,
            include_logs: false,
            include_unresolved_in_overrides: true,
            server_output_as_folder: false,
            world_name: None,
            modlist_format: None,
            game_running: false,
            confirmed_running_saves: false,
            exclude_client_mod_files: vec![],
        })).unwrap();
        assert!(cf_res.curseforge_notice.is_some());
        let mut z = ZipArchive::new(File::open(&cf_res.output_path).unwrap()).unwrap();
        assert!(z.by_name("manifest.json").is_ok());
        assert!(z.by_name("CREDITOS_MODS.txt").is_ok());
        assert!(z.by_name("overrides/accounts.json").is_err());

        // Server Pack skips sodium-client.jar & sets 0o755 on start.sh
        let srv_res = rt.block_on(export_universal(tmp.path(), "TestPack", &ExportOptions {
            format: "server".into(),
            output_path: None,
            include_mods: true,
            include_config: true,
            include_defaultconfigs: false,
            include_kubejs: false,
            include_scripts: false,
            include_datapacks: false,
            include_resourcepacks: true,
            include_shaderpacks: true,
            include_options: true,
            include_servers: false,
            include_saves: false,
            include_screenshots: false,
            include_logs: false,
            include_unresolved_in_overrides: false,
            server_output_as_folder: false,
            world_name: None,
            modlist_format: None,
            game_running: false,
            confirmed_running_saves: false,
            exclude_client_mod_files: vec![],
        })).unwrap();
        assert!(srv_res.skipped_client_mods.contains(&"sodium-client.jar".to_string()));
        let mut sz = ZipArchive::new(File::open(&srv_res.output_path).unwrap()).unwrap();
        assert!(sz.by_name("mods/sodium-client.jar").is_err());
        assert!(sz.by_name("mods/corelib.jar").is_ok());
        assert!(sz.by_name("options.txt").is_err());
        assert_eq!(sz.by_name("start.sh").unwrap().unix_mode().unwrap_or(0) & 0o777, 0o755);
        let mut bat_raw = Vec::new();
        sz.by_name("start.bat").unwrap().read_to_end(&mut bat_raw).unwrap();
        assert!(String::from_utf8_lossy(&bat_raw).contains("\r\n"));

        // Prism export + reverse import
        let prism_res = rt.block_on(export_universal(tmp.path(), "TestPack", &ExportOptions {
            format: "prism".into(),
            output_path: None,
            include_mods: true,
            include_config: true,
            include_defaultconfigs: false,
            include_kubejs: false,
            include_scripts: false,
            include_datapacks: false,
            include_resourcepacks: false,
            include_shaderpacks: false,
            include_options: false,
            include_servers: false,
            include_saves: false,
            include_screenshots: false,
            include_logs: false,
            include_unresolved_in_overrides: false,
            server_output_as_folder: false,
            world_name: None,
            modlist_format: None,
            game_running: false,
            confirmed_running_saves: false,
            exclude_client_mod_files: vec![],
        })).unwrap();
        let p_bytes = fs::read(&prism_res.output_path).unwrap();
        let reimp = rt.block_on(import_universal_pack_bytes(tmp.path(), &p_bytes, Some("RePrism"))).unwrap();
        assert_eq!(reimp.format, "prism");
        assert_eq!(reimp.loader, "fabric");

        // Modlist all 5 formats
        let info = vec![ModExportInfo {
            filename: "a.jar".into(), name: "A".into(), version: "1.0".into(), loader: "fabric".into(),
            source: "Modrinth".into(), url: "https://modrinth.com/mod/a".into(),
            sha1: "0".repeat(40), sha512: "0".repeat(128), side: "both".into(),
        }];
        for fmt in ["html", "md", "csv", "json", "txt"] {
            let (body, ext) = render_mod_list(&info, fmt);
            assert!(!body.is_empty() && !ext.is_empty());
        }

        // World export
        let w_res = rt.block_on(export_universal(tmp.path(), "TestPack", &ExportOptions {
            format: "world".into(),
            output_path: None,
            include_mods: false, include_config: false, include_defaultconfigs: false, include_kubejs: false,
            include_scripts: false, include_datapacks: false, include_resourcepacks: false, include_shaderpacks: false,
            include_options: false, include_servers: false, include_saves: true, include_screenshots: false,
            include_logs: false, include_unresolved_in_overrides: false, server_output_as_folder: false,
            world_name: Some("World1".into()), modlist_format: None, game_running: false,
            confirmed_running_saves: false, exclude_client_mod_files: vec![],
        })).unwrap();
        assert!(Path::new(&w_res.output_path).is_file());

        // Zip-slip rejection
        assert!(safe_extract_zip_entry_path("../evil.txt").is_err());
        assert!(safe_extract_zip_entry_path("/etc/passwd").is_err());

        // Server Pack preview separates client-only and ambiguous mods
        let preview = preview_server_pack_mods(tmp.path(), "TestPack").unwrap();
        assert_eq!(preview.client_only, vec!["sodium-client.jar"]);
        assert_eq!(preview.ambiguous, vec!["corelib.jar"]);

        // Export with include_logs sanitizes personal email/token/user path
        fs::create_dir_all(inst.join("logs")).unwrap();
        fs::write(
            inst.join("logs/latest.log"),
            "user=alice@example.com token=Bearer secret123456789 path=C:\\Users\\alice\\mc\n",
        )
        .unwrap();
        let bkp_res = rt
            .block_on(export_universal(
                tmp.path(),
                "TestPack",
                &ExportOptions {
                    format: "backup".into(),
                    output_path: None,
                    include_mods: false,
                    include_config: false,
                    include_defaultconfigs: false,
                    include_kubejs: false,
                    include_scripts: false,
                    include_datapacks: false,
                    include_resourcepacks: false,
                    include_shaderpacks: false,
                    include_options: false,
                    include_servers: false,
                    include_saves: false,
                    include_screenshots: false,
                    include_logs: true,
                    include_unresolved_in_overrides: false,
                    server_output_as_folder: false,
                    world_name: None,
                    modlist_format: None,
                    game_running: false,
                    confirmed_running_saves: false,
                    exclude_client_mod_files: vec![],
                },
            ))
            .unwrap();
        let mut bz = ZipArchive::new(File::open(&bkp_res.output_path).unwrap()).unwrap();
        let mut log_out = String::new();
        bz.by_name("logs/latest.log").unwrap().read_to_string(&mut log_out).unwrap();
        assert!(!log_out.contains("alice@example.com"));
        assert!(!log_out.contains("secret123456789"));
        assert!(!log_out.contains("\\alice\\"));
    }
}
