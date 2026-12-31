use crate::core::auth::MICROSOFT_CLIENT_ID;
use crate::core::java::detect_installed_javas_with_data_dir;
use crate::core::migration::load_launcher_config;
use crate::core::stats::read_total_ram_mb;
use crate::core::vault::{is_session_storage_fallback_active, load_accounts_store};
use crate::core::scan_sandbox_instances;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

const MAX_LOG_EMBED_BYTES: usize = 128 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsExportResult {
    pub zip_path: String,
    pub size_bytes: u64,
    pub included_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalLaunchersStatus {
    pub minecraft_detected: bool,
    pub modrinth_detected: bool,
    pub prism_detected: bool,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn is_hex_str(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_hexdigit())
}

fn redact_home_paths(input: &str) -> String {
    let mut out = input.to_string();
    for marker in ["C:\\Users\\", "c:\\Users\\", "C:/Users/", "c:/Users/", "/home/", "/Users/"] {
        let mut rebuilt = String::with_capacity(out.len());
        let mut cursor = 0;
        while let Some(rel) = out[cursor..].find(marker) {
            let start = cursor + rel;
            let prefix_end = start + marker.len();
            rebuilt.push_str(&out[cursor..prefix_end]);
            let rest = &out[prefix_end..];
            let sep_idx = rest
                .find(['\\', '/', '"', '\'', ' ', '\n', '\r', '\t', ')', ']', ';', ','])
                .unwrap_or(rest.len());
            if sep_idx > 0 {
                let name = &rest[..sep_idx];
                if !name.eq_ignore_ascii_case("Public") && !name.eq_ignore_ascii_case("Default") {
                    rebuilt.push_str("<USER>");
                } else {
                    rebuilt.push_str(name);
                }
                cursor = prefix_end + sep_idx;
            } else {
                cursor = prefix_end;
            }
        }
        rebuilt.push_str(&out[cursor..]);
        out = rebuilt;
    }
    out
}

fn redact_emails_and_tokens(input: &str) -> String {
    let mut prev_bearer = false;
    let mut prev_xbl = false;
    input
        .split(' ')
        .map(|tok| {
            let low = tok.to_ascii_lowercase();
            if prev_bearer {
                prev_bearer = false;
                return "[REDACTED]".to_string();
            }
            if prev_xbl {
                prev_xbl = false;
                return "[REDACTED]".to_string();
            }
            if low == "bearer" || low.ends_with("=bearer") || low.ends_with(":bearer") {
                prev_bearer = true;
                return tok.to_string();
            }
            if low == "xbl3.0" {
                prev_xbl = true;
                return tok.to_string();
            }
            if low.contains("sb_secret_") || low.contains("sb_publishable_") {
                return "[REDACTED_KEY]".to_string();
            }
            if tok.contains("eyJ") && tok.contains('.') && tok.len() >= 18 {
                return "[REDACTED_JWT]".to_string();
            }
            if low.starts_with("d=") && tok.len() >= 14 {
                return "d=[REDACTED]".to_string();
            }
            for param in ["access_token=", "refresh_token=", "id_token=", "apikey=", "api_key=", "code="] {
                if let Some(pos) = low.find(param) {
                    return format!("{}[REDACTED]", &tok[..pos + param.len()]);
                }
            }
            // Emails: simple strict check user@domain.tld
            let clean = tok.trim_matches(|c: char| matches!(c, '"' | '\'' | ',' | ';' | '(' | ')' | '<' | '>' | '[' | ']'));
            if let Some(at) = clean.find('@') {
                let (local, dom_part) = (&clean[..at], &clean[at + 1..]);
                if !local.is_empty() && dom_part.contains('.') && !dom_part.starts_with('.') && !dom_part.ends_with('.') && !clean.contains('/') {
                    return tok.replace(clean, "[REDACTED_EMAIL]");
                }
            }
            // Sensitive UUIDs (except public Microsoft Client ID)
            if clean.len() == 36
                && !clean.eq_ignore_ascii_case(MICROSOFT_CLIENT_ID)
                && clean.chars().enumerate().all(|(i, c)| {
                    if matches!(i, 8 | 13 | 18 | 23) {
                        c == '-'
                    } else {
                        c.is_ascii_hexdigit()
                    }
                })
            {
                return tok.replace(clean, "[REDACTED_UUID]");
            }
            if clean.len() == 32 && is_hex_str(clean) {
                return tok.replace(clean, "[REDACTED_UUID]");
            }
            tok.to_string()
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn redact_json_fields(input: &str) -> String {
    let mut s = input.to_string();
    for key in [
        "access_token",
        "refresh_token",
        "id_token",
        "identitytoken",
        "rpsticket",
        "apikey",
        "api_key",
        "password",
        "client_secret",
        "authorization",
        "signature",
        "token",
        "email",
        "code",
        "uhs",
        "xid",
        "xuid",
    ] {
        let lower = s.to_ascii_lowercase();
        let needle = format!("\"{key}\"");
        let mut out = String::with_capacity(s.len());
        let mut cursor = 0;
        while let Some(rel) = lower[cursor..].find(&needle) {
            let key_start = cursor + rel;
            let after_key = key_start + needle.len();
            out.push_str(&s[cursor..after_key]);
            let rest = &s[after_key..];
            let trimmed = rest.trim_start();
            let ws_len = rest.len() - trimmed.len();
            if let Some(after_colon) = trimmed.strip_prefix(':') {
                let val_trim = after_colon.trim_start();
                let colon_ws = after_colon.len() - val_trim.len();
                if let Some(val_rest) = val_trim.strip_prefix('"') {
                    let mut escaped = false;
                    let mut end_idx = val_rest.len();
                    for (i, ch) in val_rest.char_indices() {
                        if escaped {
                            escaped = false;
                        } else if ch == '\\' {
                            escaped = true;
                        } else if ch == '"' {
                            end_idx = i;
                            break;
                        }
                    }
                    out.push_str(&rest[..ws_len]);
                    out.push(':');
                    out.push_str(&after_colon[..colon_ws]);
                    out.push_str("\"[REDACTED]\"");
                    cursor = after_key + ws_len + 1 + colon_ws + 1 + end_idx + usize::from(end_idx < val_rest.len());
                    continue;
                }
            }
            cursor = after_key;
        }
        out.push_str(&s[cursor..]);
        s = out;
    }
    s
}

/// Sanitiza texto para exportación de diagnóstico: redacta correos, tokens JWT/Bearer,
/// API keys, UUIDs sensibles y nombres de usuario en rutas absolutas.
pub fn sanitize_diagnostics_text(raw: &str) -> String {
    let mut lines = Vec::new();
    for line in raw.lines() {
        let step1 = redact_json_fields(line);
        let step2 = redact_home_paths(&step1);
        let step3 = redact_emails_and_tokens(&step2);
        lines.push(step3);
    }
    lines.join("\n")
}

fn find_latest_instance_log(mc_dir: &Path) -> Option<(String, String)> {
    let instances_dir = mc_dir.join("instances");
    let entries = fs::read_dir(&instances_dir).ok()?;
    let mut best: Option<(SystemTime, String, PathBuf)> = None;
    for entry in entries.flatten() {
        let inst = entry.path();
        if !inst.is_dir() {
            continue;
        }
        let mut candidates = vec![inst.join("logs").join("latest.log")];
        if let Ok(files) = fs::read_dir(&inst) {
            for f in files.flatten() {
                let p = f.path();
                if let Some(n) = p.file_name().and_then(|s| s.to_str()) {
                    if n.to_ascii_lowercase().starts_with("hs_err_pid") && p.is_file() {
                        candidates.push(p);
                    }
                }
            }
        }
        for c in candidates {
            if !c.is_file() {
                continue;
            }
            let Ok(meta) = fs::metadata(&c) else { continue };
            let mtime = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            if best.as_ref().map(|(b, _, _)| mtime > *b).unwrap_or(true) {
                let label = format!(
                    "{}/{}",
                    entry.file_name().to_string_lossy(),
                    c.file_name().and_then(|s| s.to_str()).unwrap_or("latest.log")
                );
                best = Some((mtime, label, c));
            }
        }
    }
    let (_, label, path) = best?;
    let bytes = fs::read(&path).ok()?;
    let slice = if bytes.len() > MAX_LOG_EMBED_BYTES {
        &bytes[bytes.len() - MAX_LOG_EMBED_BYTES..]
    } else {
        &bytes[..]
    };
    Some((label, String::from_utf8_lossy(slice).into_owned()))
}

pub fn resolve_default_downloads_dir(fallback_dir: &Path) -> PathBuf {
    #[cfg(windows)]
    if let Ok(up) = std::env::var("USERPROFILE") {
        let dl = PathBuf::from(up).join("Downloads");
        if dl.is_dir() {
            return dl;
        }
    }
    #[cfg(target_os = "linux")]
    if let Some(dl) = dirs::download_dir() {
        if dl.is_dir() {
            return dl;
        }
    }
    fallback_dir.join("diagnostics")
}

pub fn export_diagnostics_zip(
    mc_dir: &Path,
    data_dir: &Path,
    custom_dest_dir: Option<&Path>,
) -> Result<DiagnosticsExportResult, String> {
    let dest_dir = match custom_dest_dir {
        Some(p) => p.to_path_buf(),
        None => resolve_default_downloads_dir(data_dir),
    };
    fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("No se pudo preparar la carpeta de destino: {e}"))?;

    let zip_name = format!("nebula-diagnostics-{}.zip", now_ms());
    let zip_path = dest_dir.join(zip_name);

    let cfg = load_launcher_config(data_dir);
    let store = load_accounts_store(data_dir);
    let javas = detect_installed_javas_with_data_dir(Some(mc_dir), Some(data_dir));
    let instances = scan_sandbox_instances(mc_dir);
    let session_storage = if cfg!(windows) {
        "dpapi"
    } else if is_session_storage_fallback_active() {
        "local-file-0600"
    } else {
        "secret-service"
    };

    let summary = serde_json::json!({
        "appVersion": env!("CARGO_PKG_VERSION"),
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "ramTotalMb": read_total_ram_mb(),
        "configuredRamMb": cfg.ram_mb,
        "language": cfg.language,
        "sessionStorage": session_storage,
        "lastSessionMode": store.last_session_mode,
        "instancesCount": instances.len(),
        "detectedJavaMajors": javas.iter().map(|j| j.major_version).collect::<Vec<_>>(),
        "exportedAtEpochMs": now_ms(),
        "privacyNote": "Sin contraseñas, tokens ni correos."
    });

    let file = File::create(&zip_path)
        .map_err(|e| format!("No se pudo crear el archivo de diagnóstico: {e}"))?;
    let mut zip = ZipWriter::new(file);
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut included = Vec::new();

    let summary_text = serde_json::to_string_pretty(&summary).unwrap_or_else(|_| "{}".to_string());
    zip.start_file("summary.json", opts)
        .map_err(|e| format!("Error escribiendo summary.json: {e}"))?;
    zip.write_all(summary_text.as_bytes())
        .map_err(|e| format!("Error escribiendo summary.json: {e}"))?;
    included.push("summary.json".to_string());

    let auth_log = data_dir.join("logs").join("auth-diagnostics.log");
    if auth_log.is_file() {
        if let Ok(raw) = fs::read_to_string(&auth_log) {
            let clean = sanitize_diagnostics_text(&raw);
            zip.start_file("auth-diagnostics.log", opts)
                .map_err(|e| format!("Error escribiendo auth-diagnostics.log: {e}"))?;
            zip.write_all(clean.as_bytes())
                .map_err(|e| format!("Error escribiendo auth-diagnostics.log: {e}"))?;
            included.push("auth-diagnostics.log".to_string());
        }
    }

    if let Some((label, raw_log)) = find_latest_instance_log(mc_dir) {
        let header = format!("# source: {}\n", sanitize_diagnostics_text(&label));
        let clean = format!("{header}{}", sanitize_diagnostics_text(&raw_log));
        zip.start_file("latest-instance.log", opts)
            .map_err(|e| format!("Error escribiendo latest-instance.log: {e}"))?;
        zip.write_all(clean.as_bytes())
            .map_err(|e| format!("Error escribiendo latest-instance.log: {e}"))?;
        included.push("latest-instance.log".to_string());
    }

    zip.finish()
        .map_err(|e| format!("Error cerrando archivo ZIP de diagnóstico: {e}"))?;

    let size_bytes = fs::metadata(&zip_path).map(|m| m.len()).unwrap_or(0);
    Ok(DiagnosticsExportResult {
        zip_path: zip_path.to_string_lossy().to_string(),
        size_bytes,
        included_files: included,
    })
}

pub fn export_profile_json(
    data_dir: &Path,
    account_id: Option<&str>,
    custom_dest_dir: Option<&Path>,
) -> Result<String, String> {
    let dest_dir = match custom_dest_dir {
        Some(p) => p.to_path_buf(),
        None => resolve_default_downloads_dir(data_dir),
    };
    fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("No se pudo preparar la carpeta de destino: {e}"))?;

    let store = load_accounts_store(data_dir);
    let cfg = load_launcher_config(data_dir);
    let selected = account_id
        .and_then(|id| store.accounts.iter().find(|a| a.id == id))
        .or_else(|| {
            store
                .active_account_id
                .as_deref()
                .and_then(|id| store.accounts.iter().find(|a| a.id == id))
        });

    let profile = serde_json::json!({
        "schemaVersion": 1,
        "exportedAtEpochMs": now_ms(),
        "mode": store.last_session_mode,
        "username": selected.map(|a| a.username.as_str()).or(store.last_local_username.as_deref()).unwrap_or("NebulaPlayer"),
        "preferences": {
            "language": cfg.language,
            "ramMb": cfg.ram_mb,
            "performanceMode": cfg.performance_mode,
            "discordRpc": cfg.discord_rpc
        },
        "note": "Exportación local sin tokens, contraseñas ni correo electrónico."
    });

    let out_path = dest_dir.join(format!("nebula-profile-{}.json", now_ms()));
    fs::write(
        &out_path,
        serde_json::to_string_pretty(&profile).unwrap_or_else(|_| "{}".to_string()),
    )
    .map_err(|e| format!("No se pudo guardar el perfil exportado: {e}"))?;

    Ok(out_path.to_string_lossy().to_string())
}

pub fn detect_external_launchers() -> ExternalLaunchersStatus {
    #[cfg(windows)]
    {
        let appdata = std::env::var_os("APPDATA").map(PathBuf::from);
        let minecraft_detected = appdata
            .as_ref()
            .map(|p| p.join(".minecraft").is_dir())
            .unwrap_or(false);
        let modrinth_detected = appdata
            .as_ref()
            .map(|p| p.join("ModrinthApp").is_dir() || p.join("com.modrinth.theseus").is_dir())
            .unwrap_or(false);
        let prism_detected = appdata
            .as_ref()
            .map(|p| p.join("PrismLauncher").is_dir())
            .unwrap_or(false);
        ExternalLaunchersStatus {
            minecraft_detected,
            modrinth_detected,
            prism_detected,
        }
    }
    #[cfg(target_os = "linux")]
    {
        let home = dirs::home_dir();
        let data = dirs::data_local_dir();
        let minecraft_detected = home
            .as_ref()
            .map(|h| h.join(".minecraft").is_dir())
            .unwrap_or(false);
        let modrinth_detected = data
            .as_ref()
            .map(|d| d.join("ModrinthApp").is_dir() || d.join("com.modrinth.theseus").is_dir())
            .unwrap_or(false);
        let prism_detected = data
            .as_ref()
            .map(|d| d.join("PrismLauncher").is_dir())
            .unwrap_or(false);
        ExternalLaunchersStatus {
            minecraft_detected,
            modrinth_detected,
            prism_detected,
        }
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        ExternalLaunchersStatus {
            minecraft_detected: false,
            modrinth_detected: false,
            prism_detected: false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizer_redacts_emails_tokens_keys_uuids_and_usernames() {
        let raw = r#"
User: alice@example.com
PathWin: C:\Users\AliceDev\AppData\Roaming\.minecraft\logs\latest.log
PathLin: /home/alicedev/.local/share/nebula-launcher/x
Auth: Bearer SECRET_BEARER_123
Jwt: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sigval
Keys: sb_secret_abcd1234 sb_publishable_xyz9876
Json: {"access_token":"TOK_A","refresh_token":"TOK_R","email":"bob@test.org"}
PrivUuid: 12345678-1234-1234-1234-123456789abc
PublicClient: d8340ae5-ec14-4827-a0dd-7cff7a3f8090
"#;
        let out = sanitize_diagnostics_text(raw);
        for leaked in [
            "alice@example.com",
            "bob@test.org",
            "AliceDev",
            "alicedev",
            "SECRET_BEARER_123",
            "eyJhbGciOiJIUzI1NiJ9",
            "sb_secret_abcd1234",
            "sb_publishable_xyz9876",
            "TOK_A",
            "TOK_R",
            "12345678-1234-1234-1234-123456789abc",
        ] {
            assert!(!out.contains(leaked), "leaked secret '{leaked}' in:\n{out}");
        }
        assert!(out.contains("<USER>"));
        assert!(out.contains("[REDACTED_EMAIL]"));
        assert!(out.contains(MICROSOFT_CLIENT_ID));
    }

    #[test]
    fn export_diagnostics_zip_creates_sanitized_archive() {
        let tmp = std::env::temp_dir().join(format!("nebula_diag_zip_{}", uuid::Uuid::new_v4()));
        let mc = tmp.join("mc");
        let data = tmp.join("data");
        let out = tmp.join("out");
        fs::create_dir_all(data.join("logs")).unwrap();
        fs::create_dir_all(mc.join("instances/V1/logs")).unwrap();
        fs::write(
            data.join("logs/auth-diagnostics.log"),
            "email=secret@mail.com C:\\Users\\ReneeTest\\x access_token=MYTOK",
        )
        .unwrap();
        fs::write(
            mc.join("instances/V1/logs/latest.log"),
            "[INFO] Started /home/reneetest/game",
        )
        .unwrap();

        let res = export_diagnostics_zip(&mc, &data, Some(&out)).unwrap();
        assert!(Path::new(&res.zip_path).is_file());
        assert!(res.included_files.contains(&"summary.json".to_string()));
        assert!(res.included_files.contains(&"auth-diagnostics.log".to_string()));
        assert!(res.included_files.contains(&"latest-instance.log".to_string()));

        let f = File::open(&res.zip_path).unwrap();
        let mut archive = zip::ZipArchive::new(f).unwrap();
        let mut auth_entry = archive.by_name("auth-diagnostics.log").unwrap();
        let mut buf = String::new();
        std::io::Read::read_to_string(&mut auth_entry, &mut buf).unwrap();
        assert!(!buf.contains("secret@mail.com"));
        assert!(!buf.contains("ReneeTest"));
        assert!(!buf.contains("MYTOK"));
        let _ = fs::remove_dir_all(&tmp);
    }
}
