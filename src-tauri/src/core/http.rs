use reqwest::{Certificate, Client};
use sha1::{Digest, Sha1};
use sha2::Sha512;
use std::path::Path;
use std::time::Duration;
use tokio::fs;
use tokio::io::AsyncWriteExt;

/// Construye el cliente HTTP con `rustls` manteniendo verificación TLS estricta.
/// Si existe `SSL_CERT_FILE` o `NODE_EXTRA_CA_CERTS` (p. ej. proxy corporativo/sandbox),
/// agrega esa CA raíz explícitamente sin desactivar validación de certificados.
pub fn build_http_client() -> Result<Client, String> {
    let mut builder = Client::builder()
        .user_agent(concat!("NebulaLauncher/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(45))
        .timeout(Duration::from_secs(300));

    for env_key in ["SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS"] {
        if let Ok(cert_path) = std::env::var(env_key) {
            let trimmed = cert_path.trim();
            if !trimmed.is_empty() {
                if let Ok(pem_bytes) = std::fs::read(trimmed) {
                    if let Ok(certs) = Certificate::from_pem_bundle(&pem_bytes) {
                        for cert in certs {
                            builder = builder.add_root_certificate(cert);
                        }
                    } else if let Ok(cert) = Certificate::from_pem(&pem_bytes) {
                        builder = builder.add_root_certificate(cert);
                    }
                }
            }
        }
    }

    builder
        .build()
        .map_err(|e| format!("No se pudo inicializar el cliente HTTP TLS: {e}"))
}

pub fn compute_sha1_bytes(bytes: &[u8]) -> String {
    let mut hasher = Sha1::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

pub fn compute_sha512_bytes(bytes: &[u8]) -> String {
    let mut hasher = Sha512::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

pub fn compute_sha512_file_sync(path: &Path) -> Result<String, String> {
    use std::io::Read;
    let mut file =
        std::fs::File::open(path).map_err(|e| format!("Error abriendo {}: {e}", path.display()))?;
    let mut hasher = Sha512::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Error leyendo {}: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub fn compute_sha1_file_sync(path: &Path) -> Result<String, String> {
    use std::io::Read;
    let mut file =
        std::fs::File::open(path).map_err(|e| format!("Error abriendo {}: {e}", path.display()))?;
    let mut hasher = Sha1::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Error leyendo {}: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub async fn file_matches_expected(
    path: &Path,
    expected_sha1: Option<&str>,
    expected_size: Option<u64>,
) -> Option<u64> {
    let meta = fs::metadata(path).await.ok()?;
    if !meta.is_file() {
        return None;
    }
    let size = meta.len();
    if let Some(exp_size) = expected_size {
        if size != exp_size {
            return None;
        }
    }
    if let Some(exp_sha1) = expected_sha1 {
        let path_owned = path.to_path_buf();
        let actual = tokio::task::spawn_blocking(move || compute_sha1_file_sync(&path_owned))
            .await
            .ok()?
            .ok()?;
        if !actual.eq_ignore_ascii_case(exp_sha1.trim()) {
            return None;
        }
    }
    Some(size)
}

pub async fn download_verified_file(
    client: &Client,
    url: &str,
    dest: &Path,
    expected_sha1: Option<&str>,
    expected_size: Option<u64>,
) -> Result<(u64, bool), String> {
    download_verified_file_with_hashes(client, url, dest, expected_sha1, None, expected_size).await
}

pub async fn download_verified_file_with_hashes(
    client: &Client,
    url: &str,
    dest: &Path,
    expected_sha1: Option<&str>,
    expected_sha512: Option<&str>,
    expected_size: Option<u64>,
) -> Result<(u64, bool), String> {
    if let Some(existing_size) =
        file_matches_expected_with_hashes(dest, expected_sha1, expected_sha512, expected_size).await
    {
        return Ok((existing_size, false));
    }

    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("No se pudo crear directorio {}: {e}", parent.display()))?;
    }

    let tmp_path = dest.with_extension("part");
    let mut last_err = String::new();

    for attempt in 1..=3 {
        match download_once(
            client,
            url,
            &tmp_path,
            dest,
            expected_sha1,
            expected_sha512,
            expected_size,
        )
        .await
        {
            Ok(bytes) => return Ok((bytes, true)),
            Err(err) => {
                last_err = err;
                let _ = fs::remove_file(&tmp_path).await;
                if attempt < 3 {
                    tokio::time::sleep(Duration::from_millis(350 * attempt as u64)).await;
                }
            }
        }
    }

    Err(format!(
        "Falló descarga tras 3 intentos ({url}): {last_err}"
    ))
}

pub async fn file_matches_expected_with_hashes(
    path: &Path,
    expected_sha1: Option<&str>,
    expected_sha512: Option<&str>,
    expected_size: Option<u64>,
) -> Option<u64> {
    let size = file_matches_expected(path, expected_sha1, expected_size).await?;
    if let Some(exp_sha512) = expected_sha512 {
        let path_owned = path.to_path_buf();
        let actual = tokio::task::spawn_blocking(move || compute_sha512_file_sync(&path_owned))
            .await
            .ok()?
            .ok()?;
        if !actual.eq_ignore_ascii_case(exp_sha512.trim()) {
            return None;
        }
    }
    Some(size)
}

async fn download_once(
    client: &Client,
    url: &str,
    tmp_path: &Path,
    dest: &Path,
    expected_sha1: Option<&str>,
    expected_sha512: Option<&str>,
    expected_size: Option<u64>,
) -> Result<u64, String> {
    use futures_util::StreamExt;

    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Error de red: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status()));
    }

    let mut file = fs::File::create(tmp_path)
        .await
        .map_err(|e| format!("No se pudo crear {}: {e}", tmp_path.display()))?;

    let mut hasher = Sha1::new();
    let mut sha512_hasher = Sha512::new();
    let mut total_written: u64 = 0;
    let mut stream = response.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Error leyendo stream: {e}"))?;
        hasher.update(&chunk);
        sha512_hasher.update(&chunk);
        total_written += chunk.len() as u64;
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Error escribiendo {}: {e}", tmp_path.display()))?;
    }

    file.flush()
        .await
        .map_err(|e| format!("Error haciendo flush de {}: {e}", tmp_path.display()))?;
    drop(file);

    if let Some(exp_size) = expected_size {
        if total_written != exp_size {
            return Err(format!(
                "Tamaño inesperado (esperado {exp_size} B, recibido {total_written} B)"
            ));
        }
    }

    if let Some(exp_sha1) = expected_sha1 {
        let actual_sha1 = hex::encode(hasher.finalize());
        if !actual_sha1.eq_ignore_ascii_case(exp_sha1.trim()) {
            return Err(format!(
                "SHA-1 inválido (esperado {exp_sha1}, obtenido {actual_sha1})"
            ));
        }
    }

    if let Some(exp_sha512) = expected_sha512 {
        let actual_sha512 = hex::encode(sha512_hasher.finalize());
        if !actual_sha512.eq_ignore_ascii_case(exp_sha512.trim()) {
            return Err(format!(
                "SHA-512 inválido (esperado {exp_sha512}, obtenido {actual_sha512})"
            ));
        }
    }

    if dest.exists() {
        let _ = fs::remove_file(dest).await;
    }
    fs::rename(tmp_path, dest)
        .await
        .map_err(|e| format!("No se pudo mover {} a {}: {e}", tmp_path.display(), dest.display()))?;

    Ok(total_written)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compute_sha1_matches_known_digest() {
        assert_eq!(
            compute_sha1_bytes(b"abc"),
            "a9993e364706816aba3e25717850c26c9cd0d89d"
        );
        assert_eq!(
            compute_sha1_bytes(b""),
            "da39a3ee5e6b4b0d3255bfef95601890afd80709"
        );
    }
}
