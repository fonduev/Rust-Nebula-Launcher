use crate::core::http::{build_http_client, download_verified_file};
use crate::core::java::{check_java_compatibility, detect_installed_javas};
use crate::core::manifest::{validate_version_id, VersionMetadata};
use crate::core::{scan_sandbox_instances, validate_instance_folder, SandboxInstance};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;
use std::process::Stdio;
use tokio::fs;
use tokio::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoaderVersionOption {
    pub version: String,
    pub stable: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mirror_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallLoaderRequest {
    pub loader: String, // "fabric" | "quilt" | "forge" | "neoforge" | "optifine"
    pub mc_version: String,
    pub loader_version: Option<String>,
    pub instance_name: Option<String>,
    #[serde(default)]
    pub include_fabric_optimization_pack: bool,
}

pub const FABRIC_OPTIMIZATION_SLUGS: &[&str] = &[
    "sodium",
    "lithium",
    "ferrite-core",
    "entityculling",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FabricPackInstallReport {
    pub installed: Vec<String>,
    pub skipped: Vec<String>,
    pub warnings: Vec<String>,
}

pub async fn install_fabric_optimization_pack(
    mc_dir: &Path,
    instance_folder: &str,
    mc_version: &str,
) -> Result<FabricPackInstallReport, String> {
    let mut installed = Vec::new();
    let mut skipped = Vec::new();
    let mut warnings = Vec::new();

    for slug in FABRIC_OPTIMIZATION_SLUGS {
        match crate::core::modrinth::install_modrinth_project_to_instance(
            mc_dir,
            instance_folder,
            slug,
            "mod",
            None,
            Some(mc_version),
            Some("fabric"),
        )
        .await
        {
            Ok(res) => {
                if res.downloaded {
                    installed.push(res.file_name);
                } else {
                    skipped.push(res.file_name);
                }
            }
            Err(err) => warnings.push(format!("{slug}: {err}")),
        }
    }

    Ok(FabricPackInstallReport {
        installed,
        skipped,
        warnings,
    })
}

#[derive(Debug, Deserialize)]
struct RawFabricLoaderEntry {
    loader: RawLoaderInner,
}

#[derive(Debug, Deserialize)]
struct RawLoaderInner {
    version: String,
    #[serde(default)]
    stable: bool,
}

#[derive(Debug, Deserialize)]
struct RawForgePromos {
    promos: std::collections::HashMap<String, String>,
}

#[derive(Debug, Deserialize)]
struct RawBmclForgeEntry {
    version: String,
}

#[derive(Debug, Deserialize)]
struct RawBmclOptiFineEntry {
    #[serde(rename = "type")]
    edition: String,
    patch: String,
    #[serde(default)]
    filename: String,
}

/// Extrae valores `<version>...</version>` de un `maven-metadata.xml` sin dependencias XML extra.
pub fn parse_maven_metadata_versions(xml: &str) -> Vec<String> {
    let mut versions = Vec::new();
    let mut rest = xml;
    while let Some(start) = rest.find("<version>") {
        let after_start = &rest[start + "<version>".len()..];
        let Some(end) = after_start.find("</version>") else {
            break;
        };
        let val = after_start[..end].trim();
        if !val.is_empty() {
            versions.push(val.to_string());
        }
        rest = &after_start[end + "</version>".len()..];
    }
    versions
}

pub fn filter_forge_versions_for_mc(all_versions: &[String], mc_version: &str) -> Vec<String> {
    let prefix = format!("{mc_version}-");
    let mut matches: Vec<String> = all_versions
        .iter()
        .filter_map(|v| v.strip_prefix(&prefix).map(|s| s.to_string()))
        .collect();
    matches.reverse();
    matches
}

pub fn filter_neoforge_versions_for_mc(all_versions: &[String], mc_version: &str) -> Vec<String> {
    let mut matches: Vec<String> = if mc_version == "1.20.1" {
        let prefix = "1.20.1-";
        all_versions
            .iter()
            .filter_map(|v| {
                if v.starts_with(prefix) {
                    Some(v.to_string())
                } else {
                    None
                }
            })
            .collect()
    } else {
        // NeoForge usa formato <minor>.<patch>.<build> (ej. 1.21.1 -> 21.1.x, 1.21 -> 21.0.x)
        let parts: Vec<&str> = mc_version.split('.').collect();
        let neo_prefix = if parts.len() == 2 {
            format!("{}.0.", parts[1])
        } else if parts.len() >= 3 {
            format!("{}.{}.", parts[1], parts[2])
        } else {
            return Vec::new();
        };
        all_versions
            .iter()
            .filter(|v| v.starts_with(&neo_prefix))
            .cloned()
            .collect()
    };
    matches.reverse();
    matches
}

pub async fn fetch_loader_versions(
    loader: &str,
    mc_version: &str,
) -> Result<Vec<LoaderVersionOption>, String> {
    validate_version_id(mc_version)?;
    let loader_lower = loader.trim().to_lowercase();
    let client = build_http_client()?;

    match loader_lower.as_str() {
        "fabric" | "quilt" => {
            let url = if loader_lower == "fabric" {
                format!("https://meta.fabricmc.net/v2/versions/loader/{mc_version}")
            } else {
                format!("https://meta.quiltmc.org/v3/versions/loader/{mc_version}")
            };
            let resp = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("No se pudo consultar {loader_lower} ({mc_version}): {e}"))?;
            if !resp.status().is_success() {
                return Err(format!(
                    "API {loader_lower} respondió HTTP {} para Minecraft {mc_version}",
                    resp.status()
                ));
            }
            let parsed: Vec<RawFabricLoaderEntry> = resp
                .json()
                .await
                .map_err(|e| format!("JSON inválido de {loader_lower} meta: {e}"))?;
            Ok(parsed
                .into_iter()
                .map(|entry| LoaderVersionOption {
                    version: entry.loader.version,
                    stable: entry.loader.stable,
                    download_url: None,
                    mirror_url: None,
                })
                .collect())
        }
        "forge" => {
            let mut recommended: Option<String> = None;
            if let Ok(resp) = client
                .get("https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json")
                .send()
                .await
            {
                if resp.status().is_success() {
                    if let Ok(promos) = resp.json::<RawForgePromos>().await {
                        recommended = promos
                            .promos
                            .get(&format!("{mc_version}-recommended"))
                            .cloned()
                            .or_else(|| promos.promos.get(&format!("{mc_version}-latest")).cloned());
                    }
                }
            }

            let mut versions_list = Vec::new();
            for xml_url in [
                "https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml",
                "https://files.minecraftforge.net/maven/net/minecraftforge/forge/maven-metadata.xml",
            ] {
                if let Ok(resp) = client.get(xml_url).send().await {
                    if resp.status().is_success() {
                        if let Ok(xml) = resp.text().await {
                            let all = parse_maven_metadata_versions(&xml);
                            let filtered = filter_forge_versions_for_mc(&all, mc_version);
                            if !filtered.is_empty() {
                                versions_list = filtered;
                                break;
                            }
                        }
                    }
                }
            }

            if versions_list.is_empty() {
                if let Ok(resp) = client
                    .get(format!(
                        "https://bmclapi2.bangbang93.com/forge/minecraft/{mc_version}"
                    ))
                    .send()
                    .await
                {
                    if resp.status().is_success() {
                        if let Ok(bmcl) = resp.json::<Vec<RawBmclForgeEntry>>().await {
                            versions_list = bmcl.into_iter().map(|e| e.version).collect();
                            versions_list.reverse();
                        }
                    }
                }
            }

            if versions_list.is_empty() {
                if let Some(rec) = &recommended {
                    versions_list.push(rec.clone());
                } else {
                    return Err(format!(
                        "No se encontraron versiones de Forge para Minecraft {mc_version}."
                    ));
                }
            }

            let mut seen = HashSet::new();
            let mut out = Vec::new();
            if let Some(rec) = recommended {
                if seen.insert(rec.clone()) {
                    out.push(LoaderVersionOption {
                        download_url: Some(format!(
                            "https://maven.minecraftforge.net/net/minecraftforge/forge/{mc_version}-{rec}/forge-{mc_version}-{rec}-installer.jar"
                        )),
                        mirror_url: Some(format!(
                            "https://bmclapi2.bangbang93.com/forge/download?mcversion={mc_version}&version={rec}&category=installer&format=jar"
                        )),
                        version: rec,
                        stable: true,
                    });
                }
            }
            for ver in versions_list.into_iter().take(60) {
                if !seen.insert(ver.clone()) {
                    continue;
                }
                out.push(LoaderVersionOption {
                    download_url: Some(format!(
                        "https://maven.minecraftforge.net/net/minecraftforge/forge/{mc_version}-{ver}/forge-{mc_version}-{ver}-installer.jar"
                    )),
                    mirror_url: Some(format!(
                        "https://bmclapi2.bangbang93.com/forge/download?mcversion={mc_version}&version={ver}&category=installer&format=jar"
                    )),
                    version: ver,
                    stable: false,
                });
            }
            Ok(out)
        }
        "neoforge" => {
            let xml_url = if mc_version == "1.20.1" {
                "https://maven.neoforged.net/releases/net/neoforged/forge/maven-metadata.xml"
            } else {
                "https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml"
            };
            let resp = client
                .get(xml_url)
                .send()
                .await
                .map_err(|e| format!("No se pudo consultar NeoForge ({mc_version}): {e}"))?;
            if !resp.status().is_success() {
                return Err(format!(
                    "NeoForge Maven respondió HTTP {} para Minecraft {mc_version}",
                    resp.status()
                ));
            }
            let xml = resp
                .text()
                .await
                .map_err(|e| format!("Error leyendo maven-metadata.xml de NeoForge: {e}"))?;
            let all = parse_maven_metadata_versions(&xml);
            let filtered = filter_neoforge_versions_for_mc(&all, mc_version);
            if filtered.is_empty() {
                return Err(format!(
                    "No hay versiones de NeoForge para Minecraft {mc_version}."
                ));
            }
            Ok(filtered
                .into_iter()
                .take(60)
                .map(|v| {
                    let stable = !v.to_lowercase().contains("beta") && !v.to_lowercase().contains("alpha");
                    let url = if mc_version == "1.20.1" {
                        format!(
                            "https://maven.neoforged.net/releases/net/neoforged/forge/{v}/forge-{v}-installer.jar"
                        )
                    } else {
                        format!(
                            "https://maven.neoforged.net/releases/net/neoforged/neoforge/{v}/neoforge-{v}-installer.jar"
                        )
                    };
                    LoaderVersionOption {
                        version: v,
                        stable,
                        download_url: Some(url),
                        mirror_url: None,
                    }
                })
                .collect())
        }
        "optifine" => {
            let url = format!("https://bmclapi2.bangbang93.com/optifine/{mc_version}");
            let resp = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("No se pudo consultar OptiFine ({mc_version}): {e}"))?;
            if !resp.status().is_success() {
                return Err(format!(
                    "BMCLAPI OptiFine respondió HTTP {} para Minecraft {mc_version}",
                    resp.status()
                ));
            }
            let entries: Vec<RawBmclOptiFineEntry> = resp
                .json()
                .await
                .map_err(|e| format!("JSON inválido de OptiFine: {e}"))?;
            if entries.is_empty() {
                return Err(format!(
                    "OptiFine no está disponible para Minecraft {mc_version}."
                ));
            }
            let mut out: Vec<LoaderVersionOption> = entries
                .into_iter()
                .map(|e| {
                    let id = format!("{}_{}", e.edition, e.patch);
                    let dl = format!(
                        "https://bmclapi2.bangbang93.com/optifine/{mc_version}/{}/{}",
                        e.edition, e.patch
                    );
                    let stable = e.edition == "HD_U" && !e.patch.to_lowercase().contains("pre");
                    let _ = e.filename;
                    LoaderVersionOption {
                        version: id,
                        stable,
                        download_url: Some(dl),
                        mirror_url: None,
                    }
                })
                .collect();
            out.sort_by(|a, b| b.stable.cmp(&a.stable).then_with(|| b.version.cmp(&a.version)));
            Ok(out)
        }
        other => Err(format!("Loader '{other}' no reconocido.")),
    }
}

pub async fn find_installed_loader_profile(
    mc_dir: &Path,
    loader: &str,
    mc_version: &str,
    loader_version: &str,
) -> Option<String> {
    let versions_dir = mc_dir.join("versions");
    let mut entries = fs::read_dir(&versions_dir).await.ok()?;
    let ldr_low = loader.to_lowercase();
    let mc_low = mc_version.to_lowercase();
    let ver_low = loader_version.to_lowercase();

    while let Ok(Some(entry)) = entries.next_entry().await {
        let name = entry.file_name().to_string_lossy().to_string();
        let name_low = name.to_lowercase();
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let matches_name = match ldr_low.as_str() {
            "fabric" => name_low == format!("fabric-loader-{ver_low}-{mc_low}"),
            "quilt" => name_low == format!("quilt-loader-{ver_low}-{mc_low}"),
            "forge" => name_low.contains("forge") && !name_low.contains("neoforge") && name_low.contains(&ver_low) && name_low.contains(&mc_low),
            "neoforge" => name_low.contains("neoforge") && name_low.contains(&ver_low),
            "optifine" => name_low.contains("optifine") && name_low.contains(&mc_low) && name_low.contains(&ver_low),
            _ => false,
        };
        if !matches_name {
            continue;
        }
        let expected_json = dir.join(format!("{name}.json"));
        if expected_json.is_file() {
            if let Ok(raw) = fs::read_to_string(&expected_json).await {
                if serde_json::from_str::<VersionMetadata>(&raw).is_ok() {
                    return Some(name);
                }
            }
        }
        // NeoForge installer a veces crea <mc_version>.json dentro de la carpeta neoforge-<ver>
        let fallback_json = dir.join(format!("{mc_version}.json"));
        if ldr_low == "neoforge" && fallback_json.is_file() {
            if fs::rename(&fallback_json, &expected_json).await.is_ok() {
                return Some(name);
            }
        }
    }
    None
}

async fn ensure_sandbox_launcher_profiles(mc_dir: &Path) -> Result<(), String> {
    let profiles_path = mc_dir.join("launcher_profiles.json");
    if !profiles_path.is_file() {
        let minimal = r#"{"profiles":{},"selectedProfile":"","clientToken":"00000000-0000-0000-0000-000000000000"}"#;
        fs::write(&profiles_path, minimal)
            .await
            .map_err(|e| format!("Error creando launcher_profiles.json en sandbox: {e}"))?;
    }
    Ok(())
}

async fn resolve_java_for_installer(mc_dir: &Path, mc_version: &str) -> Result<String, String> {
    let required = if mc_version.starts_with("1.21") || mc_version.starts_with("1.20.5") || mc_version.starts_with("1.20.6") {
        21
    } else if mc_version.starts_with("1.18") || mc_version.starts_with("1.19") || mc_version.starts_with("1.20") {
        17
    } else if mc_version.starts_with("26.") {
        25
    } else {
        8
    };
    let sandbox = mc_dir.to_path_buf();
    let runtimes = tokio::task::spawn_blocking(move || detect_installed_javas(Some(&sandbox)))
        .await
        .map_err(|e| format!("Error escaneando Java: {e}"))?;
    let report = check_java_compatibility(required, &runtimes);
    if !report.compatible {
        return Err(report.message);
    }
    report
        .selected
        .map(|r| r.console_path)
        .ok_or_else(|| "No se encontró Java compatible para ejecutar el instalador.".to_string())
}

async fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst)
        .await
        .map_err(|e| format!("Error creando carpeta {}: {e}", dst.display()))?;
    let mut rd = fs::read_dir(src)
        .await
        .map_err(|e| format!("Error leyendo carpeta {}: {e}", src.display()))?;
    while let Ok(Some(entry)) = rd.next_entry().await {
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if from.is_dir() {
            Box::pin(copy_dir_recursive(&from, &to)).await?;
        } else {
            fs::copy(&from, &to)
                .await
                .map_err(|e| format!("Error copiando {} -> {}: {e}", from.display(), to.display()))?;
        }
    }
    Ok(())
}

async fn run_java_process(
    java_exe: &str,
    args: &[String],
    work_dir: &Path,
    fake_appdata: Option<&Path>,
) -> Result<(), String> {
    let mut cmd = Command::new(java_exe);
    cmd.args(args)
        .current_dir(work_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());
    if let Some(appdata) = fake_appdata {
        cmd.env("APPDATA", appdata);
    }
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = tokio::time::timeout(
        std::time::Duration::from_secs(300),
        cmd.output(),
    )
    .await
    .map_err(|_| "El instalador excedió el tiempo límite (300s).".to_string())?
    .map_err(|e| format!("No se pudo lanzar el instalador Java: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let combined = format!("{stdout}\n{stderr}");
    if output.status.success() || combined.to_lowercase().contains("success") {
        Ok(())
    } else {
        let tail: String = combined.lines().rev().take(6).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" | ");
        Err(format!(
            "El instalador terminó con código {:?}: {}",
            output.status.code(),
            tail
        ))
    }
}

async fn run_java_installer(
    java_exe: &str,
    installer_jar: &Path,
    extra_args: &[&str],
    work_dir: &Path,
    fake_appdata: Option<&Path>,
) -> Result<(), String> {
    let mut args = vec![
        "-jar".to_string(),
        installer_jar.to_string_lossy().to_string(),
    ];
    for a in extra_args {
        args.push((*a).to_string());
    }
    run_java_process(java_exe, &args, work_dir, fake_appdata).await
}

async fn fetch_optional_sha1_sidecar(client: &reqwest::Client, url: &str) -> Option<String> {
    let sha_url = format!("{url}.sha1");
    let resp = client.get(&sha_url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let text = resp.text().await.ok()?;
    let token = text.split_whitespace().next()?.trim().to_lowercase();
    if token.len() == 40 && token.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(token)
    } else {
        None
    }
}

async fn ensure_forge_or_neoforge_profile(
    mc_dir: &Path,
    loader: &str,
    mc_version: &str,
    loader_version: &str,
) -> Result<String, String> {
    if let Some(existing) = find_installed_loader_profile(mc_dir, loader, mc_version, loader_version).await {
        return Ok(existing);
    }

    ensure_sandbox_launcher_profiles(mc_dir).await?;
    let client = build_http_client()?;
    let temp_dir = mc_dir.join(".nebula-launcher").join("temp");
    fs::create_dir_all(&temp_dir)
        .await
        .map_err(|e| format!("Error creando temp: {e}"))?;

    let (installer_path, candidates) = if loader == "forge" {
        let full = if loader_version.starts_with(&format!("{mc_version}-")) {
            loader_version.to_string()
        } else {
            format!("{mc_version}-{loader_version}")
        };
        let short = loader_version
            .strip_prefix(&format!("{mc_version}-"))
            .unwrap_or(loader_version);
        (
            temp_dir.join(format!("forge-{full}-installer.jar")),
            vec![
                (
                    format!("https://maven.minecraftforge.net/net/minecraftforge/forge/{full}/forge-{full}-installer.jar"),
                    true,
                ),
                (
                    format!("https://files.minecraftforge.net/maven/net/minecraftforge/forge/{full}/forge-{full}-installer.jar"),
                    true,
                ),
                (
                    format!("https://bmclapi2.bangbang93.com/forge/download?mcversion={mc_version}&version={short}&category=installer&format=jar"),
                    false,
                ),
            ],
        )
    } else {
        let full = if mc_version == "1.20.1" && !loader_version.starts_with("1.20.1-") {
            format!("1.20.1-{loader_version}")
        } else {
            loader_version.to_string()
        };
        let url = if mc_version == "1.20.1" {
            format!("https://maven.neoforged.net/releases/net/neoforged/forge/{full}/forge-{full}-installer.jar")
        } else {
            format!("https://maven.neoforged.net/releases/net/neoforged/neoforge/{full}/neoforge-{full}-installer.jar")
        };
        (
            temp_dir.join(format!("neoforge-{full}-installer.jar")),
            vec![(url, true)],
        )
    };

    let mut downloaded = false;
    let mut last_err = String::new();
    for (url, requires_sha1) in &candidates {
        let expected_sha1 = if *requires_sha1 {
            fetch_optional_sha1_sidecar(&client, url).await
        } else {
            None
        };
        if *requires_sha1 && expected_sha1.is_none() {
            last_err = format!("No se pudo obtener sidecar .sha1 oficial para {url}");
            continue;
        }
        match download_verified_file(
            &client,
            url,
            &installer_path,
            expected_sha1.as_deref(),
            None,
        )
        .await
        {
            Ok((sz, _)) if sz >= 150_000 => {
                downloaded = true;
                break;
            }
            Ok((sz, _)) => {
                last_err = format!("Archivo descargado demasiado pequeño ({sz} bytes) desde {url}");
                let _ = fs::remove_file(&installer_path).await;
            }
            Err(e) => {
                last_err = e;
            }
        }
    }
    if !downloaded {
        return Err(format!(
            "No se pudo descargar/verificar el instalador de {loader} ({mc_version}/{loader_version}): {last_err}"
        ));
    }

    let java_exe = resolve_java_for_installer(mc_dir, mc_version).await?;
    let mc_dir_str = mc_dir.to_string_lossy().to_string();
    let res = run_java_installer(
        &java_exe,
        &installer_path,
        &["--installClient", &mc_dir_str],
        &temp_dir,
        None,
    )
    .await;
    let _ = fs::remove_file(&installer_path).await;
    res?;

    find_installed_loader_profile(mc_dir, loader, mc_version, loader_version)
        .await
        .ok_or_else(|| {
            format!(
                "El instalador de {loader} finalizó pero no se encontró el perfil JSON en {}/versions.",
                mc_dir.display()
            )
        })
}

async fn ensure_optifine_profile(
    mc_dir: &Path,
    mc_version: &str,
    edition_patch: &str,
) -> Result<String, String> {
    if let Some(existing) = find_installed_loader_profile(mc_dir, "optifine", mc_version, edition_patch).await {
        return Ok(existing);
    }

    // `edition_patch` tiene forma `HD_U_J1` o `HD_U_I9_pre1`
    let (edition, patch) = if let Some(rest) = edition_patch.strip_prefix("HD_U_") {
        ("HD_U", rest)
    } else if let Some(pos) = edition_patch.find('_') {
        (&edition_patch[..pos], &edition_patch[pos + 1..])
    } else {
        return Err(format!("Formato de versión OptiFine inválido: '{edition_patch}'"));
    };

    let temp_dir = mc_dir.join(".nebula-launcher").join("temp");
    let fake_appdata = temp_dir.join(format!("optifine-sandbox-{mc_version}"));
    let fake_mc = fake_appdata.join(".minecraft");
    let fake_ver_dir = fake_mc.join("versions").join(mc_version);
    fs::create_dir_all(&fake_ver_dir)
        .await
        .map_err(|e| format!("Error creando sandbox temporal OptiFine: {e}"))?;

    // Garantizar JSON + JAR base en el fake APPDATA sin tocar jamás %APPDATA%\.minecraft real
    let base_ver_dir = mc_dir.join("versions").join(mc_version);
    let base_json = base_ver_dir.join(format!("{mc_version}.json"));
    let base_jar = base_ver_dir.join(format!("{mc_version}.jar"));
    if !base_json.is_file() || !base_jar.is_file() {
        return Err(format!(
            "OptiFine requiere haber descargado antes Minecraft Vanilla {mc_version} (JSON y client.jar) en el sandbox."
        ));
    }
    fs::copy(&base_json, fake_ver_dir.join(format!("{mc_version}.json")))
        .await
        .map_err(|e| format!("Error copiando JSON base a sandbox OptiFine: {e}"))?;
    fs::copy(&base_jar, fake_ver_dir.join(format!("{mc_version}.jar")))
        .await
        .map_err(|e| format!("Error copiando JAR base a sandbox OptiFine: {e}"))?;
    ensure_sandbox_launcher_profiles(&fake_mc).await?;

    let client = build_http_client()?;
    let dl_url = format!("https://bmclapi2.bangbang93.com/optifine/{mc_version}/{edition}/{patch}");
    let installer_path = temp_dir.join(format!("OptiFine_{mc_version}_{edition}_{patch}.jar"));
    let (sz, _) = download_verified_file(&client, &dl_url, &installer_path, None, None).await?;
    if sz < 100_000 {
        let _ = fs::remove_file(&installer_path).await;
        return Err("El archivo de OptiFine descargado está incompleto.".to_string());
    }

    let java_exe = resolve_java_for_installer(mc_dir, mc_version).await?;
    // Ejecutamos optifine.Installer en modo headless apuntando APPDATA y user.home al sandbox aislado
    let optifine_args = vec![
        "-Djava.awt.headless=true".to_string(),
        format!("-Duser.home={}", fake_appdata.display()),
        "-cp".to_string(),
        installer_path.to_string_lossy().to_string(),
        "optifine.Installer".to_string(),
        "install".to_string(),
    ];
    let _ = run_java_process(
        &java_exe,
        &optifine_args,
        &temp_dir,
        Some(&fake_appdata),
    )
    .await;

    // Copiar resultado generado (si el instalador dejó archivos en fake_mc) hacia sandbox real
    let fake_versions = fake_mc.join("versions");
    let mut copied_profile: Option<String> = None;
    if let Ok(mut rd) = fs::read_dir(&fake_versions).await {
        while let Ok(Some(entry)) = rd.next_entry().await {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.to_lowercase().contains("optifine") {
                let dst = mc_dir.join("versions").join(&name);
                copy_dir_recursive(&entry.path(), &dst).await?;
                copied_profile = Some(name);
            }
        }
    }
    let fake_optifine_lib = fake_mc.join("libraries").join("optifine");
    if fake_optifine_lib.is_dir() {
        copy_dir_recursive(&fake_optifine_lib, &mc_dir.join("libraries").join("optifine")).await?;
    }

    let _ = fs::remove_file(&installer_path).await;
    let _ = fs::remove_dir_all(&fake_appdata).await;

    copied_profile.ok_or_else(|| {
        "El instalador gráfico de OptiFine no generó perfil automático en el sandbox aislado. Puedes usar Fabric + Sodium/Iris o instalar OptiFine manualmente en sandbox."
            .to_string()
    })
}

pub async fn ensure_loader_profile_json(
    mc_dir: &Path,
    loader: &str,
    mc_version: &str,
    loader_version: &str,
) -> Result<String, String> {
    ensure_loader_profile_json_with_mode(mc_dir, loader, mc_version, loader_version, false).await
}

pub async fn ensure_loader_profile_json_with_mode(
    mc_dir: &Path,
    loader: &str,
    mc_version: &str,
    loader_version: &str,
    offline_mode: bool,
) -> Result<String, String> {
    validate_version_id(mc_version)?;
    validate_version_id(loader_version)?;

    let loader_lower = loader.trim().to_lowercase();
    match loader_lower.as_str() {
        "fabric" | "quilt" => {
            let (profile_id, url) = if loader_lower == "fabric" {
                (
                    format!("fabric-loader-{loader_version}-{mc_version}"),
                    format!(
                        "https://meta.fabricmc.net/v2/versions/loader/{mc_version}/{loader_version}/profile/json"
                    ),
                )
            } else {
                (
                    format!("quilt-loader-{loader_version}-{mc_version}"),
                    format!(
                        "https://meta.quiltmc.org/v3/versions/loader/{mc_version}/{loader_version}/profile/json"
                    ),
                )
            };

            let json_path = mc_dir
                .join("versions")
                .join(&profile_id)
                .join(format!("{profile_id}.json"));

            if json_path.is_file() {
                if let Ok(raw) = fs::read_to_string(&json_path).await {
                    if serde_json::from_str::<VersionMetadata>(&raw).is_ok() {
                        return Ok(profile_id);
                    }
                }
            }

            if offline_mode {
                return Err(format!(
                    "Modo sin conexión activo: falta el perfil local de {loader_lower} {mc_version} ({loader_version}). Conéctate una vez para prepararlo."
                ));
            }

            let client = build_http_client()?;
            let resp = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("Error descargando perfil {profile_id}: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!(
                    "No se pudo obtener el perfil JSON de {loader_lower} ({mc_version}/{loader_version}): HTTP {}",
                    resp.status()
                ));
            }
            let raw_profile = resp
                .text()
                .await
                .map_err(|e| format!("Error leyendo perfil {profile_id}: {e}"))?;
            let parsed: VersionMetadata = serde_json::from_str(&raw_profile)
                .map_err(|e| format!("Perfil JSON de {profile_id} inválido: {e}"))?;
            if parsed.inherits_from.is_none() {
                return Err(format!("Perfil {profile_id} no declara inheritsFrom."));
            }
            if let Some(parent) = json_path.parent() {
                fs::create_dir_all(parent)
                    .await
                    .map_err(|e| format!("Error creando carpeta {}: {e}", parent.display()))?;
            }
            fs::write(&json_path, raw_profile)
                .await
                .map_err(|e| format!("Error guardando {}: {e}", json_path.display()))?;
            Ok(profile_id)
        }
        "forge" | "neoforge" => {
            if offline_mode {
                if let Some(existing) =
                    find_installed_loader_profile(mc_dir, &loader_lower, mc_version, loader_version)
                        .await
                {
                    return Ok(existing);
                }
                return Err(format!(
                    "Modo sin conexión activo: falta el perfil local de {loader_lower} {mc_version} ({loader_version}). Conéctate una vez para prepararlo."
                ));
            }
            ensure_forge_or_neoforge_profile(mc_dir, &loader_lower, mc_version, loader_version).await
        }
        "optifine" => {
            if offline_mode {
                if let Some(existing) =
                    find_installed_loader_profile(mc_dir, "optifine", mc_version, loader_version)
                        .await
                {
                    return Ok(existing);
                }
                return Err(format!(
                    "Modo sin conexión activo: falta el perfil local de optifine {mc_version} ({loader_version}). Conéctate una vez para prepararlo."
                ));
            }
            ensure_optifine_profile(mc_dir, mc_version, loader_version).await
        }
        other => Err(format!("Loader '{other}' no soportado.")),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoaderInstanceFile {
    name: String,
    folder_name: String,
    mc_version: String,
    loader: String,
    loader_version: String,
    description: String,
    source: String,
    total_playtime_minutes: u64,
}

pub async fn install_loader_instance(
    mc_dir: &Path,
    req: InstallLoaderRequest,
) -> Result<SandboxInstance, String> {
    let loader_lower = req.loader.trim().to_lowercase();
    if !matches!(
        loader_lower.as_str(),
        "fabric" | "quilt" | "forge" | "neoforge" | "optifine"
    ) {
        return Err(format!("Loader '{}' no soportado.", req.loader));
    }

    let selected_loader_ver = match req.loader_version.filter(|s| !s.trim().is_empty()) {
        Some(v) => v,
        None => {
            let options = fetch_loader_versions(&loader_lower, &req.mc_version).await?;
            options
                .iter()
                .find(|o| o.stable)
                .or_else(|| options.first())
                .map(|o| o.version.clone())
                .ok_or_else(|| {
                    format!(
                        "No hay versiones de {loader_lower} disponibles para Minecraft {}.",
                        req.mc_version
                    )
                })?
        }
    };

    let _profile_id =
        ensure_loader_profile_json(mc_dir, &loader_lower, &req.mc_version, &selected_loader_ver)
            .await?;

    let display_loader = match loader_lower.as_str() {
        "fabric" => "Fabric",
        "quilt" => "Quilt",
        "forge" => "Forge",
        "neoforge" => "NeoForge",
        "optifine" => "OptiFine",
        _ => "Custom",
    };
    let default_name = format!("{display_loader} {}", req.mc_version);
    let description = format!("Instancia {display_loader} instalada con Nebula Launcher Rust.");
    let raw_folder = req
        .instance_name
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or(&default_name);
    let folder = validate_instance_folder(raw_folder)?;

    let inst_dir = mc_dir.join("instances").join(&folder);
    fs::create_dir_all(inst_dir.join("mods"))
        .await
        .map_err(|e| format!("Error creando carpeta mods en {}: {e}", inst_dir.display()))?;

    let meta_file = LoaderInstanceFile {
        name: folder.clone(),
        folder_name: folder.clone(),
        mc_version: req.mc_version.clone(),
        loader: loader_lower.clone(),
        loader_version: selected_loader_ver,
        description,
        source: "nebula-meta".to_string(),
        total_playtime_minutes: 0,
    };

    let json = serde_json::to_string_pretty(&meta_file)
        .map_err(|e| format!("Error serializando instance.json: {e}"))?;
    fs::write(inst_dir.join("instance.json"), json)
        .await
        .map_err(|e| format!("Error guardando instance.json: {e}"))?;

    if loader_lower == "fabric" && req.include_fabric_optimization_pack {
        let _ = install_fabric_optimization_pack(mc_dir, &folder, &req.mc_version).await;
    }

    let all = scan_sandbox_instances(mc_dir);
    all.into_iter()
        .find(|i| i.folder_name == folder)
        .ok_or_else(|| "Instancia instalada pero no detectada al re-escanear.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_maven_metadata_and_filters_forge_and_neoforge() {
        let xml = r#"
        <metadata>
          <versioning>
            <versions>
              <version>1.20.1-47.2.0</version>
              <version>1.20.1-47.3.0</version>
              <version>1.21.1-52.0.16</version>
              <version>21.1.40</version>
              <version>21.1.72</version>
              <version>21.4.12-beta</version>
            </versions>
          </versioning>
        </metadata>"#;
        let all = parse_maven_metadata_versions(xml);
        assert_eq!(all.len(), 6);
        assert_eq!(
            filter_forge_versions_for_mc(&all, "1.20.1"),
            vec!["47.3.0", "47.2.0"]
        );
        assert_eq!(
            filter_neoforge_versions_for_mc(&all, "1.21.1"),
            vec!["21.1.72", "21.1.40"]
        );
    }
}
