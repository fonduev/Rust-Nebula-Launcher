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
#[derive(Debug, Clone, Serialize, Deserialize)]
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

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountsStore {
    pub active_account_id: Option<String>,
    pub accounts: Vec<StoredAccountMeta>,
}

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

#[cfg(not(windows))]
pub fn dpapi_protect(_plain: &[u8]) -> Result<Vec<u8>, String> {
    Err("DPAPI solo está disponible en Windows.".to_string())
}

#[cfg(not(windows))]
pub fn dpapi_unprotect(_cipher: &[u8]) -> Result<Vec<u8>, String> {
    Err("DPAPI solo está disponible en Windows.".to_string())
}

pub fn accounts_json_path(data_dir: &Path) -> PathBuf {
    data_dir.join("accounts.json")
}

pub fn vault_dir_path(data_dir: &Path) -> PathBuf {
    data_dir.join("vault")
}

fn validate_vault_file_name(name: &str) -> Result<(), String> {
    if name.is_empty()
        || name.contains("..")
        || name.contains('/')
        || name.contains('\\')
        || !name.ends_with(".dpapi")
    {
        return Err("Nombre de archivo vault DPAPI inválido.".to_string());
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

pub fn save_account_secret(
    data_dir: &Path,
    account_id: &str,
    payload: &AccountSecretPayload,
) -> Result<String, String> {
    let clean_id: String = account_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if clean_id.is_empty() {
        return Err("ID de cuenta inválido para vault DPAPI.".to_string());
    }
    let file_name = format!("{clean_id}.dpapi");
    validate_vault_file_name(&file_name)?;

    let vdir = vault_dir_path(data_dir);
    fs::create_dir_all(&vdir)
        .map_err(|e| format!("No se pudo crear vault {}: {e}", vdir.display()))?;

    let plain = serde_json::to_vec(payload)
        .map_err(|e| format!("Error serializando secreto para DPAPI: {e}"))?;
    let cipher = dpapi_protect(&plain)?;
    fs::write(vdir.join(&file_name), cipher)
        .map_err(|e| format!("Error escribiendo vault DPAPI: {e}"))?;
    Ok(file_name)
}

pub fn load_account_secret(
    data_dir: &Path,
    vault_file: &str,
) -> Result<AccountSecretPayload, String> {
    validate_vault_file_name(vault_file)?;
    let path = vault_dir_path(data_dir).join(vault_file);
    let cipher = fs::read(&path)
        .map_err(|e| format!("No se encontró secreto DPAPI {}: {e}", path.display()))?;
    let plain = dpapi_unprotect(&cipher)?;
    serde_json::from_slice::<AccountSecretPayload>(&plain)
        .map_err(|e| format!("Payload DPAPI corrupto: {e}"))
}

pub fn delete_account_secret(data_dir: &Path, vault_file: &str) {
    if validate_vault_file_name(vault_file).is_ok() {
        let _ = fs::remove_file(vault_dir_path(data_dir).join(vault_file));
    }
}

pub fn has_verified_minecraft_account(store: &AccountsStore) -> bool {
    store
        .accounts
        .iter()
        .any(|acc| acc.account_type == SavedAccountType::Microsoft && acc.owns_minecraft)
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
    fn dpapi_round_trips_secret_and_never_writes_plaintext_json() {
        let dir = unique_tmp("roundtrip");
        let secret = AccountSecretPayload {
            ms_refresh_token: "M.R3_BAY.super_secret_refresh_token_12345".into(),
            mc_access_token: "eyJhbGciOiJIUzI1NiJ9.mc_access".into(),
            mc_expires_at_epoch_ms: 1999999999000,
            xuid: "2535412345678900".into(),
        };

        let vault_name = save_account_secret(&dir, "msa-abc123", &secret).unwrap();
        assert_eq!(vault_name, "msa-abc123.dpapi");

        // El archivo en disco es binario DPAPI y NO contiene el refresh_token en texto claro
        let raw_cipher = fs::read(vault_dir_path(&dir).join(&vault_name)).unwrap();
        assert!(!String::from_utf8_lossy(&raw_cipher).contains("super_secret_refresh_token"));

        let loaded = load_account_secret(&dir, &vault_name).unwrap();
        assert_eq!(loaded.ms_refresh_token, secret.ms_refresh_token);
        assert_eq!(loaded.mc_access_token, secret.mc_access_token);
        assert_eq!(loaded.xuid, secret.xuid);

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
            updated_at_epoch_ms: 2,
        });
        assert!(has_verified_minecraft_account(&store));
    }
}
