use crate::core::http::build_http_client;
use crate::core::vault::{
    delete_account_secret, has_verified_minecraft_account, load_account_secret,
    load_accounts_store, save_account_secret, save_accounts_store, AccountSecretPayload,
    AccountsStore, SavedAccountType, StoredAccountMeta,
};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::net::{Ipv4Addr, Ipv6Addr, SocketAddrV4, SocketAddrV6};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::{oneshot, Mutex};
use url::Url;

pub const MICROSOFT_CLIENT_ID: &str = "d8340ae5-ec14-4827-a0dd-7cff7a3f8090";
pub const MICROSOFT_AUTHORIZE_ENDPOINT: &str =
    "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize";
pub const MICROSOFT_TOKEN_ENDPOINT: &str =
    "https://login.microsoftonline.com/consumers/oauth2/v2.0/token";
pub const MICROSOFT_SCOPES: &str = "XboxLive.signin offline_access";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthProgressEvent {
    pub stage: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountsSnapshot {
    pub active_account_id: Option<String>,
    pub offline_unlocked: bool,
    pub has_verified_microsoft_ownership: bool,
    pub accounts: Vec<StoredAccountMeta>,
}

#[derive(Default)]
pub struct AuthFlowState {
    pub cancel_tx: Arc<Mutex<Option<oneshot::Sender<()>>>>,
}

#[derive(Debug, Clone)]
pub struct ValidatedSession {
    pub account_id: String,
    pub username: String,
    pub uuid: String,
    pub mc_access_token: String,
    pub xuid: String,
}

#[derive(Debug, Deserialize)]
struct MsTokenResponse {
    access_token: String,
    refresh_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct MsTokenError {
    error: Option<String>,
    error_description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct XboxAuthResponse {
    #[serde(rename = "Token")]
    token: String,
    #[serde(rename = "DisplayClaims")]
    display_claims: XboxDisplayClaims,
    #[serde(rename = "XErr")]
    x_err: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct XboxDisplayClaims {
    xui: Vec<XboxXuiItem>,
}

#[derive(Debug, Deserialize)]
struct XboxXuiItem {
    uhs: String,
    xid: Option<String>,
}

#[derive(Debug, Deserialize)]
struct MinecraftLoginResponse {
    access_token: String,
    expires_in: u64,
}

#[derive(Debug, Deserialize)]
struct McEntitlementsResponse {
    items: Vec<McEntitlementItem>,
}

#[derive(Debug, Deserialize)]
struct McEntitlementItem {
    name: String,
}

#[derive(Debug, Deserialize)]
struct McProfileResponse {
    id: String,
    name: String,
    #[serde(default)]
    skins: Vec<McProfileSkin>,
}

#[derive(Debug, Deserialize)]
struct McProfileSkin {
    url: String,
    state: Option<String>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn emit_auth_progress(app: &AppHandle, stage: &str, message: impl Into<String>) {
    let _ = app.emit(
        "auth-progress",
        AuthProgressEvent {
            stage: stage.to_string(),
            message: message.into(),
        },
    );
}

/// Genera un par PKCE RFC 7636 (`verifier`, `challenge S256`) y un `state` CSPRNG.
pub fn generate_pkce_pair() -> (String, String, String) {
    let mut entropy = [0u8; 32];
    let u1 = uuid::Uuid::new_v4();
    let u2 = uuid::Uuid::new_v4();
    entropy[..16].copy_from_slice(u1.as_bytes());
    entropy[16..].copy_from_slice(u2.as_bytes());

    let code_verifier = URL_SAFE_NO_PAD.encode(entropy);
    let challenge_hash = Sha256::digest(code_verifier.as_bytes());
    let code_challenge = URL_SAFE_NO_PAD.encode(challenge_hash);
    let state = uuid::Uuid::new_v4().as_simple().to_string();

    (code_verifier, code_challenge, state)
}

pub fn build_authorize_url(redirect_uri: &str, code_challenge: &str, state: &str) -> Result<String, String> {
    let mut url = Url::parse(MICROSOFT_AUTHORIZE_ENDPOINT)
        .map_err(|e| format!("URL de autorización inválida: {e}"))?;
    url.query_pairs_mut()
        .append_pair("client_id", MICROSOFT_CLIENT_ID)
        .append_pair("response_type", "code")
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("scope", MICROSOFT_SCOPES)
        .append_pair("code_challenge", code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", state)
        .append_pair("prompt", "select_account");
    Ok(url.to_string())
}

pub fn parse_oauth_callback_request(
    raw_http_request: &str,
    expected_state: &str,
) -> Result<String, String> {
    let first_line = raw_http_request
        .lines()
        .next()
        .ok_or_else(|| "Respuesta HTTP vacía del callback OAuth.".to_string())?;
    let path_and_query = first_line
        .split_whitespace()
        .nth(1)
        .ok_or_else(|| "Petición HTTP inválida en callback OAuth.".to_string())?;

    let dummy_url = format!("http://localhost{path_and_query}");
    let parsed = Url::parse(&dummy_url)
        .map_err(|e| format!("No se pudo parsear query de retorno OAuth: {e}"))?;

    let params: HashMap<String, String> = parsed.query_pairs().into_owned().collect();

    if let Some(err_code) = params.get("error") {
        let desc = params
            .get("error_description")
            .cloned()
            .unwrap_or_else(|| err_code.clone());
        return Err(format!("Microsoft rechazó el inicio de sesión ({err_code}): {desc}"));
    }

    let returned_state = params
        .get("state")
        .ok_or_else(|| "Callback OAuth sin parámetro `state`.".to_string())?;
    if returned_state != expected_state {
        return Err("El parámetro `state` OAuth no coincide (posible CSRF).".to_string());
    }

    params
        .get("code")
        .cloned()
        .ok_or_else(|| "Callback OAuth recibido sin `code`.".to_string())
}

#[cfg(windows)]
fn open_in_system_browser(url: &str) -> Result<(), String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let op: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
    let target: Vec<u16> = OsStr::new(url).encode_wide().chain(Some(0)).collect();

    let hinst = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            op.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if (hinst as usize) <= 32 {
        return Err(format!(
            "No se pudo abrir el navegador predeterminado (código ShellExecuteW {}).",
            hinst as usize
        ));
    }
    Ok(())
}

#[cfg(not(windows))]
fn open_in_system_browser(_url: &str) -> Result<(), String> {
    Err("Apertura de navegador implementada solo para Windows.".to_string())
}

pub fn build_accounts_snapshot(data_dir: &Path) -> AccountsSnapshot {
    let store = load_accounts_store(data_dir);
    let verified = has_verified_minecraft_account(&store);
    AccountsSnapshot {
        active_account_id: store.active_account_id.clone(),
        offline_unlocked: verified || cfg!(debug_assertions),
        has_verified_microsoft_ownership: verified,
        accounts: store.accounts,
    }
}

pub async fn start_microsoft_pkce_login(
    app: &AppHandle,
    flow_state: &AuthFlowState,
    data_dir: &Path,
) -> Result<AccountsSnapshot, String> {
    // Si había un login previo colgado, cancelarlo antes de abrir otro
    {
        let mut guard = flow_state.cancel_tx.lock().await;
        if let Some(old_tx) = guard.take() {
            let _ = old_tx.send(());
        }
    }

    let (v4_listener, v6_listener, port) = bind_loopback_listeners().await?;
    let redirect_uri = format!("http://localhost:{port}");
    eprintln!(
        "[auth] Loopback OAuth escuchando en 127.0.0.1:{port} (IPv6 ::1:{port} activo: {})",
        v6_listener.is_some()
    );

    let (code_verifier, code_challenge, expected_state) = generate_pkce_pair();
    let auth_url = build_authorize_url(&redirect_uri, &code_challenge, &expected_state)?;
    eprintln!("[auth] Microsoft PKCE authorize URL: {auth_url}");

    let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
    {
        let mut guard = flow_state.cancel_tx.lock().await;
        *guard = Some(cancel_tx);
    }

    emit_auth_progress(
        app,
        "browser",
        format!(
            "Abriendo navegador del sistema (escuchando callback en http://localhost:{port})..."
        ),
    );
    open_in_system_browser(&auth_url)?;

    // Esperar redirección loopback hasta 3 minutos o cancelación
    let code = tokio::select! {
        _ = &mut cancel_rx => {
            eprintln!("[auth] Inicio de sesión Microsoft cancelado.");
            return Err("Inicio de sesión Microsoft cancelado.".to_string());
        }
        _ = tokio::time::sleep(Duration::from_secs(180)) => {
            eprintln!("[auth] Tiempo de espera agotado (180s) esperando callback en puerto {port}.");
            return Err("Tiempo de espera agotado (3 min) esperando respuesta de Microsoft en el navegador.".to_string());
        }
        res = wait_for_loopback_code(&v4_listener, v6_listener.as_ref(), &expected_state) => {
            res?
        }
    };

    eprintln!("[auth] Callback OAuth capturado en puerto {port} (code recibido, length={}).", code.len());
    emit_auth_progress(app, "token", "Intercambiando código PKCE con Microsoft consumers...");
    let client = build_http_client()?;
    let ms_tokens = exchange_code_for_tokens(&client, &code, &redirect_uri, &code_verifier).await?;
    eprintln!("[auth] Microsoft /token OK (refresh_token presente: {}).", ms_tokens.refresh_token.is_some());

    let refresh_token = ms_tokens.refresh_token.ok_or_else(|| {
        "Microsoft no devolvió refresh_token (verifica el scope offline_access).".to_string()
    })?;

    complete_minecraft_chain_and_save(app, &client, data_dir, &ms_tokens.access_token, &refresh_token)
        .await
}

async fn bind_loopback_listeners() -> Result<(TcpListener, Option<TcpListener>, u16), String> {
    let v4 = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0))
        .await
        .map_err(|e| format!("No se pudo abrir servidor loopback IPv4 127.0.0.1 para OAuth: {e}"))?;
    let port = v4
        .local_addr()
        .map_err(|e| format!("No se pudo leer puerto loopback: {e}"))?
        .port();
    // Windows resuelve `localhost` como `::1` primero; bindeamos IPv6 en el mismo puerto
    // en modo best-effort para evitar rechazos o retrasos de fallback.
    let v6 = match TcpListener::bind(SocketAddrV6::new(Ipv6Addr::LOCALHOST, port, 0, 0)).await {
        Ok(l) => Some(l),
        Err(err) => {
            eprintln!("[auth] Aviso: no se pudo bindear loopback IPv6 [::1]:{port}: {err}");
            None
        }
    };
    Ok((v4, v6, port))
}

async fn accept_any_loopback(
    v4: &TcpListener,
    v6: Option<&TcpListener>,
) -> Result<(tokio::net::TcpStream, std::net::SocketAddr), String> {
    if let Some(v6_listener) = v6 {
        tokio::select! {
            res = v4.accept() => res.map_err(|e| format!("Error aceptando callback loopback IPv4: {e}")),
            res = v6_listener.accept() => res.map_err(|e| format!("Error aceptando callback loopback IPv6: {e}")),
        }
    } else {
        v4.accept()
            .await
            .map_err(|e| format!("Error aceptando callback loopback: {e}"))
    }
}

fn is_stray_non_callback_request(raw_req: &str) -> bool {
    let Some(first_line) = raw_req.lines().next() else {
        return true;
    };
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path_and_query = parts.next().unwrap_or("");
    if method != "GET" {
        return true;
    }
    if path_and_query.starts_with("/favicon.ico")
        || path_and_query.starts_with("/robots.txt")
        || path_and_query.starts_with("/apple-touch-icon")
    {
        return true;
    }
    let dummy_url = format!("http://localhost{path_and_query}");
    let Ok(parsed) = Url::parse(&dummy_url) else {
        return false;
    };
    let has_oauth_param = parsed
        .query_pairs()
        .any(|(k, _)| k == "code" || k == "error" || k == "state");
    !has_oauth_param
}

async fn wait_for_loopback_code(
    v4_listener: &TcpListener,
    v6_listener: Option<&TcpListener>,
    expected_state: &str,
) -> Result<String, String> {
    loop {
        let (mut socket, peer) = accept_any_loopback(v4_listener, v6_listener).await?;

        let mut buf = Vec::with_capacity(4096);
        let mut chunk = [0u8; 2048];
        let mut timed_out = false;
        loop {
            match tokio::time::timeout(Duration::from_secs(5), socket.read(&mut chunk)).await {
                Ok(Ok(0)) => break,
                Ok(Ok(n)) => {
                    buf.extend_from_slice(&chunk[..n]);
                    if buf.windows(4).any(|w| w == b"\r\n\r\n")
                        || buf.windows(2).any(|w| w == b"\n\n")
                        || buf.len() >= 16_384
                    {
                        break;
                    }
                }
                Ok(Err(e)) => {
                    eprintln!("[auth] Conexión loopback descartada ({peer}): {e}");
                    buf.clear();
                    break;
                }
                Err(_) => {
                    timed_out = true;
                    break;
                }
            }
        }

        // Conexiones especulativas vacías (preconnect del navegador) o timeouts no deben cerrar el listener.
        if timed_out || buf.is_empty() {
            eprintln!(
                "[auth] Conexión loopback vacía/timeout ignorada ({peer}, bytes={}).",
                buf.len()
            );
            continue;
        }

        let raw_req = String::from_utf8_lossy(&buf);

        // Ignorar favicon.ico, robots.txt, OPTIONS/HEAD o rutas sin parámetros OAuth.
        if is_stray_non_callback_request(&raw_req) {
            let first = raw_req.lines().next().unwrap_or("");
            eprintln!("[auth] Petición no-OAuth ignorada ({peer}): {first}");
            let _ = socket
                .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                .await;
            let _ = socket.shutdown().await;
            continue;
        }

        let parse_res = parse_oauth_callback_request(&raw_req, expected_state);
        let (status_line, title, body_msg) = match &parse_res {
            Ok(_) => (
                "HTTP/1.1 200 OK",
                "Autenticaci&oacute;n completada",
                "Ya puedes cerrar esta pesta&ntilde;a y regresar a Nebula Launcher.",
            ),
            Err(err) => (
                "HTTP/1.1 400 Bad Request",
                "Error de autenticaci&oacute;n",
                err.as_str(),
            ),
        };

        let html = format!(
            "<!doctype html><html lang='es'><meta charset='utf-8'><title>Nebula Launcher</title>\
            <body style='margin:0;min-height:100vh;display:grid;place-items:center;background:#050611;color:#f8fafc;font-family:Segoe UI,sans-serif;'>\
            <div style='max-width:440px;padding:32px;border-radius:20px;background:rgba(16,18,40,.85);border:1px solid rgba(167,139,250,.35);text-align:center;'>\
            <h2 style='margin:0 0 10px;color:#c4b5fd'>{title}</h2><p style='margin:0;font-size:14px;opacity:.9'>{body_msg}</p></div></body></html>"
        );
        let resp = format!(
            "{status_line}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{html}",
            html.len()
        );
        let _ = socket.write_all(resp.as_bytes()).await;
        let _ = socket.flush().await;
        let _ = socket.shutdown().await;

        return parse_res;
    }
}

async fn exchange_code_for_tokens(
    client: &reqwest::Client,
    code: &str,
    redirect_uri: &str,
    code_verifier: &str,
) -> Result<MsTokenResponse, String> {
    let form = [
        ("client_id", MICROSOFT_CLIENT_ID),
        ("scope", MICROSOFT_SCOPES),
        ("code", code),
        ("redirect_uri", redirect_uri),
        ("grant_type", "authorization_code"),
        ("code_verifier", code_verifier),
    ];

    let resp = client
        .post(MICROSOFT_TOKEN_ENDPOINT)
        .form(&form)
        .send()
        .await
        .map_err(|e| format!("Error de red pidiendo token Microsoft: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if let Ok(err_obj) = serde_json::from_str::<MsTokenError>(&text) {
            return Err(format!(
                "Microsoft /token ({status}): {} — {}",
                err_obj.error.unwrap_or_default(),
                err_obj.error_description.unwrap_or(text)
            ));
        }
        return Err(format!("Microsoft /token respondió HTTP {status}: {text}"));
    }

    resp.json::<MsTokenResponse>()
        .await
        .map_err(|e| format!("JSON inválido de Microsoft /token: {e}"))
}

async fn refresh_ms_tokens(
    client: &reqwest::Client,
    refresh_token: &str,
) -> Result<MsTokenResponse, String> {
    let form = [
        ("client_id", MICROSOFT_CLIENT_ID),
        ("scope", MICROSOFT_SCOPES),
        ("refresh_token", refresh_token),
        ("grant_type", "refresh_token"),
    ];

    let resp = client
        .post(MICROSOFT_TOKEN_ENDPOINT)
        .form(&form)
        .send()
        .await
        .map_err(|e| format!("Error de red refrescando sesión Microsoft: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "No se pudo renovar el refresh_token Microsoft (HTTP {status}): {body}"
        ));
    }

    resp.json::<MsTokenResponse>()
        .await
        .map_err(|e| format!("Respuesta de refresh Microsoft inválida: {e}"))
}

fn describe_xbox_xerr(xerr: u64) -> String {
    match xerr {
        2148916233 => "Esta cuenta Microsoft no tiene un perfil de Xbox Live creado. Inicia sesión una vez en xbox.com para crearlo.".to_string(),
        2148916235 => "Xbox Live no está disponible en el país/región de esta cuenta.".to_string(),
        2148916236 | 2148916237 => "La cuenta requiere verificación de adulto en Xbox Live.".to_string(),
        2148916238 => "Es una cuenta infantil y requiere agregarse a una Familia Microsoft.".to_string(),
        other => format!("Error de autenticación Xbox XSTS (XErr {other})."),
    }
}

async fn complete_minecraft_chain_and_save(
    app: &AppHandle,
    client: &reqwest::Client,
    data_dir: &Path,
    ms_access_token: &str,
    ms_refresh_token: &str,
) -> Result<AccountsSnapshot, String> {
    emit_auth_progress(app, "xbox", "Autenticando con Xbox Live...");
    let xbl_body = serde_json::json!({
        "Properties": {
            "AuthMethod": "RPS",
            "SiteName": "user.auth.xboxlive.com",
            "RpsTicket": format!("d={ms_access_token}")
        },
        "RelyingParty": "http://auth.xboxlive.com",
        "TokenType": "JWT"
    });
    let xbl_resp = client
        .post("https://user.auth.xboxlive.com/user/authenticate")
        .json(&xbl_body)
        .send()
        .await
        .map_err(|e| format!("Error conectando con Xbox Live: {e}"))?;
    let xbl_status = xbl_resp.status();
    eprintln!("[auth] Xbox Live HTTP {xbl_status}");
    if !xbl_status.is_success() {
        let body = xbl_resp.text().await.unwrap_or_default();
        let snippet: String = body.chars().take(400).collect();
        return Err(format!("Xbox Live rechazó la autenticación (HTTP {xbl_status}): {snippet}"));
    }
    let xbl: XboxAuthResponse = xbl_resp
        .json()
        .await
        .map_err(|e| format!("Respuesta Xbox Live inválida: {e}"))?;
    let uhs = xbl
        .display_claims
        .xui
        .first()
        .map(|x| x.uhs.clone())
        .ok_or_else(|| "Xbox Live no devolvió user hash (uhs).".to_string())?;

    emit_auth_progress(app, "xsts", "Obteniendo token XSTS para Minecraft Services...");
    let xsts_body = serde_json::json!({
        "Properties": {
            "SandboxId": "RETAIL",
            "UserTokens": [xbl.token]
        },
        "RelyingParty": "rp://api.minecraftservices.com/",
        "TokenType": "JWT"
    });
    let xsts_resp = client
        .post("https://xsts.auth.xboxlive.com/xsts/authorize")
        .json(&xsts_body)
        .send()
        .await
        .map_err(|e| format!("Error conectando con XSTS: {e}"))?;
    let xsts_status = xsts_resp.status();
    let xsts_text = xsts_resp.text().await.unwrap_or_default();
    eprintln!("[auth] XSTS HTTP {xsts_status}");
    if !xsts_status.is_success() {
        if let Ok(err_val) = serde_json::from_str::<serde_json::Value>(&xsts_text) {
            if let Some(code) = err_val.get("XErr").and_then(|v| v.as_u64()) {
                return Err(describe_xbox_xerr(code));
            }
        }
        return Err(format!("XSTS respondió HTTP {xsts_status}: {xsts_text}"));
    }
    let xsts: XboxAuthResponse =
        serde_json::from_str(&xsts_text).map_err(|e| format!("XSTS JSON inválido: {e}"))?;
    if let Some(code) = xsts.x_err {
        return Err(describe_xbox_xerr(code));
    }
    let xuid = xsts
        .display_claims
        .xui
        .first()
        .and_then(|x| x.xid.clone())
        .unwrap_or_else(|| "0".to_string());

    emit_auth_progress(app, "minecraft", "Iniciando sesión en Minecraft Services...");
    let mc_login_resp = client
        .post("https://api.minecraftservices.com/authentication/login_with_xbox")
        .json(&serde_json::json!({
            "identityToken": format!("XBL3.0 x={uhs};{}", xsts.token)
        }))
        .send()
        .await
        .map_err(|e| format!("Error conectando con Minecraft Services: {e}"))?;
    let mc_login_status = mc_login_resp.status();
    eprintln!("[auth] Minecraft login_with_xbox HTTP {mc_login_status}");
    if !mc_login_status.is_success() {
        let body = mc_login_resp.text().await.unwrap_or_default();
        let snippet: String = body.chars().take(400).collect();
        return Err(format!(
            "Minecraft login_with_xbox falló (HTTP {mc_login_status}): {snippet}"
        ));
    }
    let mc_login: MinecraftLoginResponse = mc_login_resp
        .json()
        .await
        .map_err(|e| format!("Respuesta login_with_xbox inválida: {e}"))?;

    emit_auth_progress(app, "profile", "Verificando licencia y perfil de Minecraft...");
    let ent_resp = client
        .get("https://api.minecraftservices.com/entitlements/mcstore")
        .bearer_auth(&mc_login.access_token)
        .send()
        .await
        .map_err(|e| format!("Error verificando entitlements/mcstore: {e}"))?;
    if !ent_resp.status().is_success() {
        return Err(format!(
            "No se pudo verificar propiedad de Minecraft (HTTP {})",
            ent_resp.status()
        ));
    }
    let entitlements: McEntitlementsResponse = ent_resp
        .json()
        .await
        .map_err(|e| format!("Respuesta entitlements inválida: {e}"))?;
    let has_entitlement = entitlements
        .items
        .iter()
        .any(|i| i.name == "product_minecraft" || i.name == "game_minecraft");

    let prof_resp = client
        .get("https://api.minecraftservices.com/minecraft/profile")
        .bearer_auth(&mc_login.access_token)
        .send()
        .await
        .map_err(|e| format!("Error leyendo perfil de Minecraft: {e}"))?;

    if !has_entitlement || !prof_resp.status().is_success() {
        return Err(
            "Esta cuenta Microsoft no posee Minecraft Java Edition. No se habilitará acceso ni modo offline."
                .to_string(),
        );
    }

    let profile: McProfileResponse = prof_resp
        .json()
        .await
        .map_err(|e| format!("Perfil de Minecraft inválido: {e}"))?;
    let skin_url = profile
        .skins
        .iter()
        .find(|s| s.state.as_deref() == Some("ACTIVE"))
        .or_else(|| profile.skins.first())
        .map(|s| s.url.clone());

    let account_id = format!("msa-{}", profile.id);
    let expires_at_ms = now_ms() + mc_login.expires_in.saturating_sub(120) * 1000;

    // Guardar tokens cifrados con Windows DPAPI fuera de accounts.json
    let vault_file = save_account_secret(
        data_dir,
        &account_id,
        &AccountSecretPayload {
            ms_refresh_token: ms_refresh_token.to_string(),
            mc_access_token: mc_login.access_token,
            mc_expires_at_epoch_ms: expires_at_ms,
            xuid,
        },
    )?;

    let mut store: AccountsStore = load_accounts_store(data_dir);
    // Eliminar cuenta duplicada previa o stub migrado con el mismo UUID/username
    store.accounts.retain(|a| {
        a.id != account_id
            && !(a.account_type == SavedAccountType::MigratedMicrosoftReauth
                && (a.uuid.eq_ignore_ascii_case(&profile.id)
                    || a.username.eq_ignore_ascii_case(&profile.name)))
    });
    store.accounts.push(StoredAccountMeta {
        id: account_id.clone(),
        username: profile.name.clone(),
        uuid: profile.id,
        account_type: SavedAccountType::Microsoft,
        owns_minecraft: true,
        needs_reauth: false,
        skin_url,
        vault_file: Some(vault_file),
        updated_at_epoch_ms: now_ms(),
    });
    store.active_account_id = Some(account_id);
    save_accounts_store(data_dir, &store)?;

    emit_auth_progress(
        app,
        "done",
        format!("Sesión verificada para {} (tokens protegidos con DPAPI).", profile.name),
    );
    Ok(build_accounts_snapshot(data_dir))
}

/// Obtiene un token válido de Minecraft para lanzar con cuenta Microsoft,
/// renovando con el `refresh_token` protegido por DPAPI si ya expiró.
pub async fn resolve_microsoft_launch_session(
    app: &AppHandle,
    data_dir: &Path,
    account_id: &str,
) -> Result<ValidatedSession, String> {
    let store = load_accounts_store(data_dir);
    let meta = store
        .accounts
        .iter()
        .find(|a| a.id == account_id)
        .cloned()
        .ok_or_else(|| format!("Cuenta '{account_id}' no encontrada."))?;

    if meta.account_type != SavedAccountType::Microsoft || meta.needs_reauth {
        return Err(format!(
            "La cuenta '{}' requiere iniciar sesión con Microsoft PKCE antes de lanzar.",
            meta.username
        ));
    }

    let vault_file = meta
        .vault_file
        .as_deref()
        .ok_or_else(|| "No hay bóveda DPAPI asociada a esta cuenta.".to_string())?;
    let secret = load_account_secret(data_dir, vault_file)?;

    // Si el access_token de Minecraft sigue vigente (> 60s de margen), reutilizarlo
    if secret.mc_expires_at_epoch_ms > now_ms() + 60_000 && !secret.mc_access_token.is_empty() {
        return Ok(ValidatedSession {
            account_id: meta.id,
            username: meta.username,
            uuid: meta.uuid,
            mc_access_token: secret.mc_access_token,
            xuid: secret.xuid,
        });
    }

    emit_auth_progress(
        app,
        "refresh",
        format!("Renovando sesión Microsoft de {}...", meta.username),
    );
    let client = build_http_client()?;
    let renewed = refresh_ms_tokens(&client, &secret.ms_refresh_token).await?;
    let new_refresh = renewed.refresh_token.unwrap_or(secret.ms_refresh_token);
    complete_minecraft_chain_and_save(app, &client, data_dir, &renewed.access_token, &new_refresh)
        .await?;

    let refreshed_store = load_accounts_store(data_dir);
    let updated_meta = refreshed_store
        .accounts
        .iter()
        .find(|a| a.id == account_id)
        .ok_or_else(|| "No se pudo leer cuenta actualizada tras refresh.".to_string())?;
    let updated_secret = load_account_secret(
        data_dir,
        updated_meta
            .vault_file
            .as_deref()
            .ok_or_else(|| "Sin archivo DPAPI tras refresh.".to_string())?,
    )?;

    Ok(ValidatedSession {
        account_id: updated_meta.id.clone(),
        username: updated_meta.username.clone(),
        uuid: updated_meta.uuid.clone(),
        mc_access_token: updated_secret.mc_access_token,
        xuid: updated_secret.xuid,
    })
}

pub fn set_active_account(data_dir: &Path, account_id: Option<String>) -> Result<AccountsSnapshot, String> {
    let mut store = load_accounts_store(data_dir);
    if let Some(id) = &account_id {
        if !store.accounts.iter().any(|a| &a.id == id) {
            return Err(format!("No existe la cuenta '{id}'."));
        }
    }
    store.active_account_id = account_id;
    save_accounts_store(data_dir, &store)?;
    Ok(build_accounts_snapshot(data_dir))
}

pub fn remove_account(data_dir: &Path, account_id: &str) -> Result<AccountsSnapshot, String> {
    let mut store = load_accounts_store(data_dir);
    if let Some(idx) = store.accounts.iter().position(|a| a.id == account_id) {
        let removed = store.accounts.remove(idx);
        if let Some(vf) = removed.vault_file {
            delete_account_secret(data_dir, &vf);
        }
    }
    if store.active_account_id.as_deref() == Some(account_id) {
        store.active_account_id = store.accounts.first().map(|a| a.id.clone());
    }
    save_accounts_store(data_dir, &store)?;
    Ok(build_accounts_snapshot(data_dir))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_is_url_safe_sha256_and_never_uses_forbidden_client_id() {
        assert_eq!(MICROSOFT_CLIENT_ID, "d8340ae5-ec14-4827-a0dd-7cff7a3f8090");
        assert_ne!(MICROSOFT_CLIENT_ID, "00000000402b5328");

        let (verifier, challenge, state) = generate_pkce_pair();
        assert!(verifier.len() >= 43);
        assert!(!verifier.contains('='));
        assert!(!challenge.contains('='));
        assert_eq!(state.len(), 32);

        let url = build_authorize_url("http://localhost:54321", &challenge, &state).unwrap();
        assert!(url.starts_with("https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?"));
        assert!(!url.contains("/consumers/oauth2.0/"));
        assert!(url.contains("d8340ae5-ec14-4827-a0dd-7cff7a3f8090"));
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains("XboxLive.signin"));
        assert!(url.contains("offline_access"));
        assert!(!url.contains("login.live.com"));
    }

    #[test]
    fn parses_oauth_callback_and_validates_state() {
        let req = "GET /?code=M.C512_BAY.abc123&state=mystate HTTP/1.1\r\nHost: localhost\r\n\r\n";
        let code = parse_oauth_callback_request(req, "mystate").unwrap();
        assert_eq!(code, "M.C512_BAY.abc123");

        let mismatch = parse_oauth_callback_request(req, "other_state");
        assert!(mismatch.is_err());

        let err_req = "GET /?error=access_denied&error_description=User+cancelled&state=mystate HTTP/1.1\r\n";
        assert!(parse_oauth_callback_request(err_req, "mystate").is_err());
    }

    #[tokio::test]
    async fn loopback_ignores_empty_and_stray_requests_then_accepts_ipv4_and_ipv6() {
        let (v4, v6, port) = bind_loopback_listeners().await.unwrap();
        let server_v4 = tokio::spawn(async move {
            wait_for_loopback_code(&v4, v6.as_ref(), "st_v4").await
        });

        // 1. Preconnect vacío (EOF inmediato)
        let preconnect = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .unwrap();
        drop(preconnect);

        // 2. Peticiones no-OAuth (/favicon.ico, /robots.txt, GET / sin params)
        for path in ["/favicon.ico", "/robots.txt", "/"] {
            let mut s = tokio::net::TcpStream::connect(("127.0.0.1", port))
                .await
                .unwrap();
            s.write_all(format!("GET {path} HTTP/1.1\r\nHost: localhost\r\n\r\n").as_bytes())
                .await
                .unwrap();
            let mut resp = vec![0u8; 512];
            let n = s.read(&mut resp).await.unwrap();
            assert!(String::from_utf8_lossy(&resp[..n]).starts_with("HTTP/1.1 404"));
        }

        // 3. Callback OAuth real sobre IPv4
        let mut s = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .unwrap();
        s.write_all(b"GET /?code=CODE_IPV4&state=st_v4 HTTP/1.1\r\nHost: localhost\r\n\r\n")
            .await
            .unwrap();
        let mut resp = vec![0u8; 1024];
        let n = s.read(&mut resp).await.unwrap();
        assert!(String::from_utf8_lossy(&resp[..n]).starts_with("HTTP/1.1 200 OK"));
        assert_eq!(server_v4.await.unwrap().unwrap(), "CODE_IPV4");

        // 4. Callback OAuth real sobre IPv6 (si el sistema soporta ::1)
        let (v4_b, v6_b, port_b) = bind_loopback_listeners().await.unwrap();
        if v6_b.is_some() {
            let server_v6 = tokio::spawn(async move {
                wait_for_loopback_code(&v4_b, v6_b.as_ref(), "st_v6").await
            });
            let mut s6 = tokio::net::TcpStream::connect(("::1", port_b))
                .await
                .unwrap();
            s6.write_all(b"GET /?code=CODE_IPV6&state=st_v6 HTTP/1.1\r\nHost: localhost\r\n\r\n")
                .await
                .unwrap();
            let mut resp6 = vec![0u8; 1024];
            let n6 = s6.read(&mut resp6).await.unwrap();
            assert!(String::from_utf8_lossy(&resp6[..n6]).starts_with("HTTP/1.1 200 OK"));
            assert_eq!(server_v6.await.unwrap().unwrap(), "CODE_IPV6");
        }
    }
}
