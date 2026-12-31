//! Use only the desktop's Secret Service. No file store or in-process fallback.
use keyring::{Entry, Error};
use sha2::{Digest, Sha256};
use std::path::Path;

fn unavailable(_: Error) -> String {
    "No se pudo acceder al llavero. Activa y desbloquea Secret Service para guardar la sesión."
        .into()
}

fn entry(data: &Path, name: &str) -> Result<Entry, String> {
    // Independent data folders must not share a credential or expose the local path.
    let scope = hex::encode(Sha256::digest(data.as_os_str().as_encoded_bytes()));
    Entry::new("com.nebula.launcher", &format!("{scope}:{name}")).map_err(unavailable)
}

pub(super) fn save(data: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    entry(data, name)?.set_secret(bytes).map_err(unavailable)
}

pub(super) fn load(data: &Path, name: &str) -> Result<Vec<u8>, String> {
    entry(data, name)?
        .get_secret()
        .map_err(|error| match error {
            Error::NoEntry => "Vuelve a iniciar sesión para continuar.".into(),
            other => unavailable(other),
        })
}

pub(super) fn remove(data: &Path, name: &str) -> Result<(), String> {
    match entry(data, name)?.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(err) => Err(unavailable(err)),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "Requires an isolated session without a D-Bus service"]
    fn unavailable_keyring_never_creates_a_file() {
        let dir = tempfile::tempdir().unwrap();
        let result =
            crate::core::vault::write_session(dir.path(), "test.keyring", b"test".to_vec());
        assert!(result.is_err());
        assert!(dir.path().read_dir().unwrap().next().is_none());
    }
}
