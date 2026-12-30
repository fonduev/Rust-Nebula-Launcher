//! Linux session storage: Secret Service (`keyring`) first, with automatic
//! restricted-permission local file fallback (`0700` dir / `0600` file) when
//! no daemon, default collection, or unlocked keyring is available.
use super::vault::fallback::{
    has_any_fallback_session, mark_fallback_used, read_fallback_file, remove_fallback_file,
    write_fallback_file,
};
use keyring::{Entry, Error};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

fn scope_key(data: &Path, name: &str) -> String {
    // Independent data folders must not share a credential or expose the local path.
    let scope = hex::encode(Sha256::digest(data.as_os_str().as_encoded_bytes()));
    format!("{scope}:{name}")
}

fn entry(data: &Path, name: &str) -> Result<Entry, Error> {
    Entry::new("com.nebula.launcher", &scope_key(data, name))
}

fn resolve_fallback_dir() -> Result<PathBuf, String> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(dirs::config_dir)
        .ok_or_else(|| "No se pudo determinar el directorio de configuración local.".to_string())?;
    Ok(base.join("nebula-launcher").join("sessions"))
}

pub(super) fn fallback_active() -> bool {
    super::vault::fallback::is_fallback_used()
        || resolve_fallback_dir()
            .map(|dir| has_any_fallback_session(&dir))
            .unwrap_or(false)
}

pub(super) fn save(data: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    let key = scope_key(data, name);
    match entry(data, name).and_then(|e| e.set_secret(bytes)) {
        Ok(()) => {
            if let Ok(dir) = resolve_fallback_dir() {
                remove_fallback_file(&dir, &key);
            }
            Ok(())
        }
        Err(_) => {
            let dir = resolve_fallback_dir()?;
            write_fallback_file(&dir, &key, bytes)?;
            mark_fallback_used();
            Ok(())
        }
    }
}

pub(super) fn load(data: &Path, name: &str) -> Result<Vec<u8>, String> {
    let key = scope_key(data, name);
    if let Ok(e) = entry(data, name) {
        if let Ok(secret) = e.get_secret() {
            return Ok(secret);
        }
    }
    if let Ok(dir) = resolve_fallback_dir() {
        if let Some(bytes) = read_fallback_file(&dir, &key)? {
            mark_fallback_used();
            return Ok(bytes);
        }
    }
    Err("Vuelve a iniciar sesión para continuar.".into())
}

pub(super) fn remove(data: &Path, name: &str) -> Result<(), String> {
    let key = scope_key(data, name);
    if let Ok(e) = entry(data, name) {
        let _ = e.delete_credential();
    }
    if let Ok(dir) = resolve_fallback_dir() {
        remove_fallback_file(&dir, &key);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn linux_fallback_uses_0700_dir_and_0600_file_without_secret_service() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("nebula-launcher").join("sessions");
        let key = scope_key(tmp.path(), "test.keyring");
        write_fallback_file(&dir, &key, b"session-bytes").unwrap();
        let dir_mode = std::fs::metadata(&dir).unwrap().permissions().mode() & 0o777;
        assert_eq!(dir_mode, 0o700);
        let file_path = super::super::vault::fallback::fallback_file_path(&dir, &key).unwrap();
        let file_mode = std::fs::metadata(&file_path).unwrap().permissions().mode() & 0o777;
        assert_eq!(file_mode, 0o600);
        assert_eq!(read_fallback_file(&dir, &key).unwrap(), Some(b"session-bytes".to_vec()));
        remove_fallback_file(&dir, &key);
        assert_eq!(read_fallback_file(&dir, &key).unwrap(), None);
    }
}
