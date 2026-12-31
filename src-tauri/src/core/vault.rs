use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SavedAccountType {
    Microsoft,
    MigratedMicrosoftReauth,
    Nebula,
    Offline,
}

/// Metadatos NO sensibles guardados en `accounts.json`.
/// NUNCA contiene `refresh_token`, `access_token` ni secretos de sesión.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StoredAccountMeta {
    pub id: String,
    pub username: String,
    pub uuid: String,
    pub account_type: SavedAccountType,
    pub owns_minecraft: bool,
    pub needs_reauth: bool,
    pub skin_url: Option<String>,
    pub vault_file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linked_mc_uuid: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linked_mc_username: Option<String>,
    #[serde(default)]
    pub linked_mc_verified: bool,
    pub updated_at_epoch_ms: u64,
}

/// Secreto de sesión cifrado con Windows DPAPI (`vault/<id>.dpapi`),
/// completamente separado de cualquier archivo `.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountSecretPayload {
    pub ms_refresh_token: String,
    pub mc_access_token: String,
    pub mc_expires_at_epoch_ms: u64,
    pub xuid: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum LastSessionMode {
    Microsoft,
    Nebula,
    Local,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountsStore {
    pub active_account_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_session_mode: Option<LastSessionMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_local_username: Option<String>,
    pub accounts: Vec<StoredAccountMeta>,
}

#[cfg(windows)]
const DPAPI_ENTROPY: &[u8] = b"NebulaLauncherRust.TokenVault.v1";

#[cfg(windows)]
pub fn dpapi_protect(plain: &[u8]) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    if plain.is_empty() {
        return Err("No se puede cifrar payload vacío con DPAPI.".to_string());
    }

    let in_blob = CRYPT_INTEGER_BLOB {
        cbData: plain.len() as u32,
        pbData: plain.as_ptr() as *mut u8,
    };
    let entropy_blob = CRYPT_INTEGER_BLOB {
        cbData: DPAPI_ENTROPY.len() as u32,
        pbData: DPAPI_ENTROPY.as_ptr() as *mut u8,
    };
    let mut out_blob = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };

    let ok = unsafe {
        CryptProtectData(
            &in_blob,
            std::ptr::null(),
            &entropy_blob,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        )
    };

    if ok == 0 || out_blob.pbData.is_null() {
        return Err("CryptProtectData (DPAPI) falló al cifrar el token.".to_string());
    }

    let encrypted = unsafe {
        let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
        let vec = slice.to_vec();
        LocalFree(out_blob.pbData as _);
        vec
    };

    Ok(encrypted)
}

#[cfg(windows)]
pub fn dpapi_unprotect(cipher: &[u8]) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    if cipher.is_empty() {
        return Err("Blob DPAPI vacío o corrupto.".to_string());
    }

    let in_blob = CRYPT_INTEGER_BLOB {
        cbData: cipher.len() as u32,
        pbData: cipher.as_ptr() as *mut u8,
    };
    let entropy_blob = CRYPT_INTEGER_BLOB {
        cbData: DPAPI_ENTROPY.len() as u32,
        pbData: DPAPI_ENTROPY.as_ptr() as *mut u8,
    };
    let mut out_blob = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };

    let ok = unsafe {
        CryptUnprotectData(
            &in_blob,
            std::ptr::null_mut(),
            &entropy_blob,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        )
    };

    if ok == 0 || out_blob.pbData.is_null() {
        return Err(
            "CryptUnprotectData (DPAPI) no pudo descifrar el token guardado; vuelve a iniciar sesión."
                .to_string(),
        );
    }

    let decrypted = unsafe {
        let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
        let vec = slice.to_vec();
        LocalFree(out_blob.pbData as _);
        vec
    };

    Ok(decrypted)
}

pub(super) const SESSION_EXT: &str = if cfg!(windows) { ".dpapi" } else { ".keyring" };

pub(super) fn write_session(data: &Path, name: &str, plain: Vec<u8>) -> Result<(), String> {
    validate_vault_file_name(name)?;
    #[cfg(windows)]
    {
        let dir = vault_dir_path(data);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        fs::write(dir.join(name), dpapi_protect(&plain)?).map_err(|e| e.to_string())
    }
    #[cfg(target_os = "linux")]
    super::linux_vault::save(data, name, &plain)
}

pub(super) fn read_session(data: &Path, name: &str) -> Result<Vec<u8>, String> {
    validate_vault_file_name(name)?;
    #[cfg(windows)]
    {
        let cipher = fs::read(vault_dir_path(data).join(name)).map_err(|e| e.to_string())?;
        dpapi_unprotect(&cipher)
    }
    #[cfg(target_os = "linux")]
    super::linux_vault::load(data, name)
}

pub fn accounts_json_path(data_dir: &Path) -> PathBuf {
    data_dir.join("accounts.json")
}

#[cfg(windows)]
pub fn vault_dir_path(data_dir: &Path) -> PathBuf {
    data_dir.join("vault")
}

fn validate_vault_file_name(name: &str) -> Result<(), String> {
    if name.is_empty()
        || name.contains("..")
        || name.contains('/')
        || name.contains('\\')
        || !name.ends_with(SESSION_EXT)
    {
        return Err("Identificador de sesión inválido.".to_string());
    }
    Ok(())
}

pub fn load_accounts_store(data_dir: &Path) -> AccountsStore {
    let path = accounts_json_path(data_dir);
    let Ok(raw) = fs::read_to_string(path) else {
        return AccountsStore::default();
    };
    serde_json::from_str::<AccountsStore>(&raw).unwrap_or_default()
}

pub fn save_accounts_store(data_dir: &Path, store: &AccountsStore) -> Result<(), String> {
    fs::create_dir_all(data_dir)
        .map_err(|e| format!("No se pudo crear carpeta de cuentas {}: {e}", data_dir.display()))?;
    let json = serde_json::to_string_pretty(store)
        .map_err(|e| format!("Error serializando accounts.json: {e}"))?;
    fs::write(accounts_json_path(data_dir), json)
        .map_err(|e| format!("Error guardando accounts.json: {e}"))
}

fn account_vault_name(account_id: &str) -> Result<String, String> {
    let clean_id: String = account_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if clean_id.is_empty() {
        return Err("ID de cuenta inválido para la sesión.".to_string());
    }
    Ok(format!("{clean_id}{SESSION_EXT}"))
}

pub fn save_account_secret(
    data_dir: &Path,
    account_id: &str,
    payload: &AccountSecretPayload,
) -> Result<String, String> {
    let file_name = account_vault_name(account_id)?;
    let bytes = serde_json::to_vec(payload).map_err(|e| e.to_string())?;
    write_session(data_dir, &file_name, bytes)?;
    Ok(file_name)
}

pub fn load_account_secret(
    data_dir: &Path,
    vault_file: &str,
) -> Result<AccountSecretPayload, String> {
    let plain = read_session(data_dir, vault_file)?;
    serde_json::from_slice(&plain).map_err(|_| "Sesión no válida. Vuelve a iniciar sesión.".into())
}

pub fn delete_account_secret(data_dir: &Path, vault_file: &str) -> Result<(), String> {
    validate_vault_file_name(vault_file)?;
    #[cfg(windows)]
    {
        let _ = fs::remove_file(vault_dir_path(data_dir).join(vault_file));
        Ok(())
    }
    #[cfg(target_os = "linux")]
    super::linux_vault::remove(data_dir, vault_file)
}

pub fn has_verified_minecraft_account(store: &AccountsStore) -> bool {
    store
        .accounts
        .iter()
        .any(|acc| acc.account_type == SavedAccountType::Microsoft && acc.owns_minecraft)
}

/// Checks BOTH `accounts.json` metadata (`owns_minecraft: true`) AND that an actual
/// readable Microsoft secret payload exists in this machine's local vault
/// (Windows DPAPI or Linux Secret Service).
pub fn has_verified_vault_minecraft_account(data_dir: &Path, store: &AccountsStore) -> bool {
    store.accounts.iter().any(|acc| {
        if acc.account_type != SavedAccountType::Microsoft || !acc.owns_minecraft || acc.needs_reauth {
            return false;
        }
        let Some(vf) = acc.vault_file.as_deref() else {
            return false;
        };
        if account_vault_name(&acc.id).ok().as_deref() != Some(vf) {
            return false;
        }
        match load_account_secret(data_dir, vf) {
            Ok(secret) => {
                !secret.ms_refresh_token.trim().is_empty()
                    && !secret.mc_access_token.trim().is_empty()
            }
            Err(_) => false,
        }
    })
}

pub fn set_last_local_session(data_dir: &Path, username: &str) -> Result<AccountsStore, String> {
    let trimmed = username.trim();
    if trimmed.is_empty()
        || trimmed.len() > 16
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err("Usa de 1 a 16 letras, números o guión bajo (_).".to_string());
    }
    let mut store = load_accounts_store(data_dir);
    store.active_account_id = None;
    store.last_session_mode = Some(LastSessionMode::Local);
    store.last_local_username = Some(trimmed.to_string());
    save_accounts_store(data_dir, &store)?;
    Ok(store)
}

pub fn clear_active_session_state(data_dir: &Path) -> Result<AccountsStore, String> {
    let mut store = load_accounts_store(data_dir);
    store.active_account_id = None;
    store.last_session_mode = None;
    save_accounts_store(data_dir, &store)?;
    Ok(store)
}

pub fn is_permanent_auth_http_error(status: reqwest::StatusCode, body: &str) -> bool {
    let code = status.as_u16();
    if code == 408 || code == 429 || status.is_server_error() {
        return false;
    }
    if code != 400 && code != 401 {
        return false;
    }
    let lower = body.to_ascii_lowercase();
    [
        "invalid_grant",
        "invalid_token",
        "refresh_token_not_found",
        "refresh_token_already_used",
        "invalid refresh token",
        "session_not_found",
        "revoked",
        "token_expired",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_tmp(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("nebula_vault_{name}_{nanos}"))
    }

    #[test]
    #[cfg_attr(target_os = "linux", ignore = "Requires an isolated desktop keyring")]
    fn vault_round_trips_secret_and_never_writes_plaintext_json() {
        let dir = unique_tmp("roundtrip");
        let secret = AccountSecretPayload {
            ms_refresh_token: "M.R3_BAY.super_secret_refresh_token_12345".into(),
            mc_access_token: "eyJhbGciOiJIUzI1NiJ9.mc_access".into(),
            mc_expires_at_epoch_ms: 1999999999000,
            xuid: "2535412345678900".into(),
        };

        let vault_name = save_account_secret(&dir, "msa-abc123", &secret).unwrap();
        assert_eq!(vault_name, format!("msa-abc123{SESSION_EXT}"));

        #[cfg(windows)]
        {
            let raw_cipher = fs::read(vault_dir_path(&dir).join(&vault_name)).unwrap();
            assert!(!String::from_utf8_lossy(&raw_cipher).contains("super_secret_refresh_token"));
        }
        #[cfg(target_os = "linux")]
        assert!(!dir.join("vault").exists());

        let loaded = load_account_secret(&dir, &vault_name).unwrap();
        assert_eq!(loaded.ms_refresh_token, secret.ms_refresh_token);
        assert_eq!(loaded.mc_access_token, secret.mc_access_token);
        assert_eq!(loaded.xuid, secret.xuid);
        delete_account_secret(&dir, &vault_name).unwrap();
        assert!(load_account_secret(&dir, &vault_name).is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn verified_minecraft_ownership_checks_account_store() {
        let mut store = AccountsStore::default();
        assert!(!has_verified_minecraft_account(&store));

        store.accounts.push(StoredAccountMeta {
            id: "mig-1".into(),
            username: "OldUser".into(),
            uuid: "00112233".into(),
            account_type: SavedAccountType::MigratedMicrosoftReauth,
            owns_minecraft: false,
            needs_reauth: true,
            skin_url: None,
            vault_file: None,
            linked_mc_uuid: None,
            linked_mc_username: None,
            linked_mc_verified: false,
            updated_at_epoch_ms: 1,
        });
        assert!(!has_verified_minecraft_account(&store));

        store.accounts.push(StoredAccountMeta {
            id: "msa-1".into(),
            username: "FondueETC".into(),
            uuid: "aabbccdd".into(),
            account_type: SavedAccountType::Microsoft,
            owns_minecraft: true,
            needs_reauth: false,
            skin_url: None,
            vault_file: Some("msa-1.dpapi".into()),
            linked_mc_uuid: None,
            linked_mc_username: None,
            linked_mc_verified: false,
            updated_at_epoch_ms: 2,
        });
        assert!(has_verified_minecraft_account(&store));
    }

    #[test]
    fn verified_vault_ownership_requires_real_local_vault_secret() {
        let dir = unique_tmp("vault_verified");
        let mut store = AccountsStore::default();
        // Forged metadata pointing to nonexistent vault file must NOT unlock offline mode
        store.accounts.push(StoredAccountMeta {
            id: "msa-fake".into(),
            username: "Spoof".into(),
            uuid: "00001111222233334444555566667777".into(),
            account_type: SavedAccountType::Microsoft,
            owns_minecraft: true,
            needs_reauth: false,
            skin_url: None,
            vault_file: Some(format!("msa-fake{SESSION_EXT}")),
            linked_mc_uuid: None,
            linked_mc_username: None,
            linked_mc_verified: false,
            updated_at_epoch_ms: 1,
        });
        // Even a Nebula account claiming linked_mc_verified=true without local MS vault must stay blocked
        store.accounts.push(StoredAccountMeta {
            id: "neb-spoof".into(),
            username: "NebUser".into(),
            uuid: "aaaabbbbccccdddd".into(),
            account_type: SavedAccountType::Nebula,
            owns_minecraft: false,
            needs_reauth: false,
            skin_url: None,
            vault_file: None,
            linked_mc_uuid: Some("00001111-2222-3333-4444-555566667777".into()),
            linked_mc_username: Some("Spoof".into()),
            linked_mc_verified: true,
            updated_at_epoch_ms: 2,
        });
        assert!(!has_verified_vault_minecraft_account(&dir, &store));

        // Saving a real secret into local vault unlocks verified offline eligibility
        #[cfg(windows)]
        {
            let vf = save_account_secret(
                &dir,
                "msa-real",
                &AccountSecretPayload {
                    ms_refresh_token: "ms-ref-token".into(),
                    mc_access_token: "mc-acc-token".into(),
                    mc_expires_at_epoch_ms: 999_999,
                    xuid: "123".into(),
                },
            )
            .unwrap();
            store.accounts.push(StoredAccountMeta {
                id: "msa-real".into(),
                username: "RealPlayer".into(),
                uuid: "11112222333344445555666677778888".into(),
                account_type: SavedAccountType::Microsoft,
                owns_minecraft: true,
                needs_reauth: false,
                skin_url: None,
                vault_file: Some(vf),
                linked_mc_uuid: None,
                linked_mc_username: None,
                linked_mc_verified: false,
                updated_at_epoch_ms: 3,
            });
            assert!(has_verified_vault_minecraft_account(&dir, &store));
            store.accounts.last_mut().unwrap().needs_reauth = true;
            assert!(!has_verified_vault_minecraft_account(&dir, &store));
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn last_session_persists_local_and_clears_on_logout() {
        let dir = unique_tmp("last_session");
        let saved = set_last_local_session(&dir, "NebulaTester").unwrap();
        assert_eq!(saved.last_session_mode, Some(LastSessionMode::Local));
        assert_eq!(saved.last_local_username.as_deref(), Some("NebulaTester"));
        assert!(saved.active_account_id.is_none());
        assert!(set_last_local_session(&dir, "bad name!").is_err());

        let reloaded = load_accounts_store(&dir);
        assert_eq!(reloaded.last_session_mode, Some(LastSessionMode::Local));
        assert_eq!(reloaded.last_local_username.as_deref(), Some("NebulaTester"));

        let cleared = clear_active_session_state(&dir).unwrap();
        assert_eq!(cleared.last_session_mode, None);
        assert!(cleared.active_account_id.is_none());
        assert_eq!(cleared.last_local_username.as_deref(), Some("NebulaTester"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn permanent_vs_temporary_auth_error_classification() {
        assert!(!is_permanent_auth_http_error(
            reqwest::StatusCode::SERVICE_UNAVAILABLE,
            "invalid_grant"
        ));
        assert!(!is_permanent_auth_http_error(
            reqwest::StatusCode::TOO_MANY_REQUESTS,
            "rate limited"
        ));
        assert!(!is_permanent_auth_http_error(
            reqwest::StatusCode::FORBIDDEN,
            "Invalid app registration"
        ));
        assert!(is_permanent_auth_http_error(
            reqwest::StatusCode::BAD_REQUEST,
            r#"{"error":"invalid_grant"}"#
        ));
        assert!(is_permanent_auth_http_error(
            reqwest::StatusCode::UNAUTHORIZED,
            r#"{"error":"refresh_token_not_found"}"#
        ));
    }
}
