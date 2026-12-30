//! Contrato desacoplado de proveedor CurseForge vía proxy propio.
//!
//! REGLA DE SEGURIDAD:
//! - Nunca se incluye ninguna API key de CurseForge en el binario, variables de entorno ni Settings.
//! - Este módulo expone únicamente la interfaz preparada para conectarse a un proxy externo futuro
//!   (`proxy_base_url`) cuando esté disponible. Mientras tanto, la importación de archivos `.zip`
//!   locales funciona de forma directa sin API key.

use crate::core::http::build_http_client;
use serde::{Deserialize, Serialize};
use std::future::Future;
use std::pin::Pin;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CurseForgeProxyStatus {
    pub configured: bool,
    pub proxy_base_url: Option<String>,
    pub embedded_api_key_present: bool, // Siempre false por arquitectura
    pub status_message: String,
    pub contract_endpoints: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurseForgeProjectSummary {
    pub project_id: u64,
    pub slug: String,
    pub name: String,
    pub summary: String,
    pub download_count: u64,
    pub logo_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurseForgeFileSummary {
    pub file_id: u64,
    pub display_name: String,
    pub file_name: String,
    pub game_versions: Vec<String>,
    pub download_url: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct CurseForgeProxyConfig {
    /// URL base de un proxy propio futuro (p. ej. `https://cf-proxy.example.com`).
    /// No contiene ni acepta API keys en el cliente.
    pub proxy_base_url: Option<String>,
}

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

pub trait CurseForgeProvider: Send + Sync {
    fn status(&self) -> CurseForgeProxyStatus;

    fn search_modpacks<'a>(
        &'a self,
        query: &'a str,
        limit: u32,
    ) -> BoxFuture<'a, Result<Vec<CurseForgeProjectSummary>, String>>;

    fn list_project_files<'a>(
        &'a self,
        project_id: u64,
    ) -> BoxFuture<'a, Result<Vec<CurseForgeFileSummary>, String>>;

    fn resolve_shared_profile_url<'a>(
        &'a self,
        share_code: &'a str,
    ) -> BoxFuture<'a, Result<String, String>>;
}

pub fn default_contract_endpoints() -> Vec<String> {
    vec![
        "GET {proxy}/v1/mods/search?gameId=432&classId=4471&searchFilter={q}&pageSize={n}"
            .to_string(),
        "GET {proxy}/v1/mods/{projectId}/files".to_string(),
        "GET {proxy}/v1/mods/{projectId}/files/{fileId}".to_string(),
        "GET {proxy}/v1/shared-profile/{code}".to_string(),
    ]
}

/// Implementación por defecto en Fase 2: sin proxy configurado y sin API key.
pub struct UnconfiguredCurseForgeProxy;

impl CurseForgeProvider for UnconfiguredCurseForgeProxy {
    fn status(&self) -> CurseForgeProxyStatus {
        CurseForgeProxyStatus {
            configured: false,
            proxy_base_url: None,
            embedded_api_key_present: false,
            status_message:
                "CurseForge API remota deshabilitada hasta conectar un proxy propio (sin API key en binario ni Ajustes). Puedes importar modpacks CurseForge .zip locales."
                    .to_string(),
            contract_endpoints: default_contract_endpoints(),
        }
    }

    fn search_modpacks<'a>(
        &'a self,
        _query: &'a str,
        _limit: u32,
    ) -> BoxFuture<'a, Result<Vec<CurseForgeProjectSummary>, String>> {
        Box::pin(async {
            Err("Proxy de CurseForge no configurado. Ninguna API key está embebida en Nebula Launcher; usa Modrinth o importa un .zip local.".to_string())
        })
    }

    fn list_project_files<'a>(
        &'a self,
        _project_id: u64,
    ) -> BoxFuture<'a, Result<Vec<CurseForgeFileSummary>, String>> {
        Box::pin(async {
            Err("Proxy de CurseForge no configurado para listar archivos remotos.".to_string())
        })
    }

    fn resolve_shared_profile_url<'a>(
        &'a self,
        share_code: &'a str,
    ) -> BoxFuture<'a, Result<String, String>> {
        let code = share_code.to_string();
        Box::pin(async move {
            Err(format!(
                "El código compartido de CurseForge '{code}' requiere el proxy propio futuro (sin API key en cliente)."
            ))
        })
    }
}

/// Cliente preparado para consumir un proxy propio futuro (sin enviar x-api-key desde el cliente).
pub struct HttpCurseForgeProxyProvider {
    base_url: String,
}

impl HttpCurseForgeProxyProvider {
    pub fn new(base_url: impl Into<String>) -> Result<Self, String> {
        let cleaned = base_url.into().trim().trim_end_matches('/').to_string();
        if cleaned.is_empty() || (!cleaned.starts_with("https://") && !cleaned.starts_with("http://localhost")) {
            return Err(
                "La URL del proxy de CurseForge debe usar HTTPS (o http://localhost en pruebas)."
                    .to_string(),
            );
        }
        Ok(Self { base_url: cleaned })
    }
}

impl CurseForgeProvider for HttpCurseForgeProxyProvider {
    fn status(&self) -> CurseForgeProxyStatus {
        CurseForgeProxyStatus {
            configured: true,
            proxy_base_url: Some(self.base_url.clone()),
            embedded_api_key_present: false,
            status_message: format!("Proxy de CurseForge configurado en {}", self.base_url),
            contract_endpoints: default_contract_endpoints(),
        }
    }

    fn search_modpacks<'a>(
        &'a self,
        query: &'a str,
        limit: u32,
    ) -> BoxFuture<'a, Result<Vec<CurseForgeProjectSummary>, String>> {
        let url = format!(
            "{}/v1/mods/search?gameId=432&classId=4471&searchFilter={}&pageSize={}",
            self.base_url,
            url::form_urlencoded::byte_serialize(query.as_bytes()).collect::<String>(),
            limit.clamp(1, 40)
        );
        Box::pin(async move {
            let client = build_http_client()?;
            let resp = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("Error consultando proxy CurseForge: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Proxy CurseForge respondió HTTP {}", resp.status()));
            }
            #[derive(Deserialize)]
            struct Wrap {
                data: Vec<RawCfProject>,
            }
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct RawCfLogo {
                thumbnail_url: Option<String>,
            }
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct RawCfProject {
                id: u64,
                slug: String,
                name: String,
                summary: String,
                download_count: u64,
                logo: Option<RawCfLogo>,
            }
            let parsed: Wrap = resp
                .json()
                .await
                .map_err(|e| format!("Respuesta JSON inválida del proxy CurseForge: {e}"))?;
            Ok(parsed
                .data
                .into_iter()
                .map(|p| CurseForgeProjectSummary {
                    project_id: p.id,
                    slug: p.slug,
                    name: p.name,
                    summary: p.summary,
                    download_count: p.download_count,
                    logo_url: p.logo.and_then(|l| l.thumbnail_url),
                })
                .collect())
        })
    }

    fn list_project_files<'a>(
        &'a self,
        project_id: u64,
    ) -> BoxFuture<'a, Result<Vec<CurseForgeFileSummary>, String>> {
        let url = format!("{}/v1/mods/{project_id}/files", self.base_url);
        Box::pin(async move {
            let client = build_http_client()?;
            let resp = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("Error listando archivos CurseForge vía proxy: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Proxy CurseForge respondió HTTP {}", resp.status()));
            }
            #[derive(Deserialize)]
            struct Wrap {
                data: Vec<RawCfFile>,
            }
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct RawCfFile {
                id: u64,
                display_name: String,
                file_name: String,
                game_versions: Vec<String>,
                download_url: Option<String>,
            }
            let parsed: Wrap = resp
                .json()
                .await
                .map_err(|e| format!("JSON inválido de archivos proxy CurseForge: {e}"))?;
            Ok(parsed
                .data
                .into_iter()
                .map(|f| CurseForgeFileSummary {
                    file_id: f.id,
                    display_name: f.display_name,
                    file_name: f.file_name,
                    game_versions: f.game_versions,
                    download_url: f.download_url,
                })
                .collect())
        })
    }

    fn resolve_shared_profile_url<'a>(
        &'a self,
        share_code: &'a str,
    ) -> BoxFuture<'a, Result<String, String>> {
        let url = format!(
            "{}/v1/shared-profile/{}",
            self.base_url,
            url::form_urlencoded::byte_serialize(share_code.as_bytes()).collect::<String>()
        );
        Box::pin(async move {
            let client = build_http_client()?;
            let resp = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("Error consultando shared-profile vía proxy: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Proxy CurseForge respondió HTTP {}", resp.status()));
            }
            let body: serde_json::Value = resp
                .json()
                .await
                .map_err(|e| format!("Respuesta inválida de shared-profile: {e}"))?;
            body.pointer("/data/downloadUrl")
                .or_else(|| body.get("downloadUrl"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .ok_or_else(|| "El proxy no devolvió downloadUrl para el código compartido.".to_string())
        })
    }
}

pub fn build_curseforge_provider(config: &CurseForgeProxyConfig) -> Box<dyn CurseForgeProvider> {
    if let Some(url) = config.proxy_base_url.as_deref().filter(|s| !s.trim().is_empty()) {
        if let Ok(client) = HttpCurseForgeProxyProvider::new(url) {
            return Box::new(client);
        }
    }
    Box::new(UnconfiguredCurseForgeProxy)
}

pub fn get_default_curseforge_status() -> CurseForgeProxyStatus {
    let proxy_base_url = std::env::var("NEBULA_CURSEFORGE_PROXY_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    build_curseforge_provider(&CurseForgeProxyConfig { proxy_base_url }).status()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unconfigured_proxy_never_contains_api_key_and_rejects_remote_search() {
        let provider = UnconfiguredCurseForgeProxy;
        let st = provider.status();
        assert!(!st.configured);
        assert!(!st.embedded_api_key_present);
        assert_eq!(st.contract_endpoints.len(), 4);

        let rt = tokio::runtime::Runtime::new().unwrap();
        assert!(rt.block_on(provider.search_modpacks("create", 5)).is_err());
    }

    #[test]
    fn proxy_url_validation_enforces_https_or_localhost() {
        assert!(HttpCurseForgeProxyProvider::new("http://evil.example.com").is_err());
        assert!(HttpCurseForgeProxyProvider::new("https://proxy.nebula.local").is_ok());
        assert!(HttpCurseForgeProxyProvider::new("http://localhost:8080").is_ok());
    }
}
