use crate::core::http::build_http_client;
use crate::core::vault::{
    clear_active_session_state, delete_account_secret, has_verified_minecraft_account,
    has_verified_vault_minecraft_account, is_permanent_auth_http_error, load_account_secret,
    load_accounts_store, save_account_secret, save_accounts_store, AccountSecretPayload,
    AccountsStore, LastSessionMode, SavedAccountType, StoredAccountMeta,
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
    #[serde(default)]
    pub last_session_mode: Option<LastSessionMode>,
    #[serde(default)]
    pub last_local_username: Option<String>,
    pub offline_unlocked: bool,
    pub has_verified_microsoft_ownership: bool,
    pub accounts: Vec<StoredAccountMeta>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionRestoreResult {
    pub mode: String,
    pub account: Option<StoredAccountMeta>,
    pub local_username: Option<String>,
    pub warning: Option<String>,
    pub session_invalidated: bool,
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
    pub is_offline_session: bool,
}

#[derive(Debug, Deserialize)]
struct MsTokenResponse {
    access_token: String,
    refresh_token: Option<String>,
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

#[cfg(target_os = "linux")]
fn open_in_system_browser(url: &str) -> Result<(), String> {
    std::process::Command::new("xdg-open")
        .arg(url)
        .spawn()
        .map_err(|e| format!("No se pudo abrir el navegador: {e}"))?;
    Ok(())
}

pub fn build_accounts_snapshot(data_dir: &Path) -> AccountsSnapshot {
    let store = load_accounts_store(data_dir);
    let verified = has_verified_minecraft_account(&store)
        && has_verified_vault_minecraft_account(data_dir, &store);
    AccountsSnapshot {
        active_account_id: store.active_account_id.clone(),
        last_session_mode: store.last_session_mode.clone(),
        last_local_username: store.last_local_username.clone(),
        offline_unlocked: verified,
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

    let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
    {
        let mut guard = flow_state.cancel_tx.lock().await;
        *guard = Some(cancel_tx);
    }

    emit_auth_progress(
        app,
        "browser",
        "Continúa en tu navegador para iniciar sesión.",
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
        res = wait_for_loopback_code(&v4_listener, v6_listener.as_ref(), &expected_state, Some(app)) => {
            res?
        }
    };

    eprintln!("[auth] Callback OAuth capturado en puerto {port} (code recibido, length={}).", code.len());
    emit_auth_progress(app, "token", "Verificando tu cuenta de Microsoft…");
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

fn render_oauth_callback_html(success: bool, cancelled: bool) -> String {
    let (title, body_msg, status_icon) = if success {
        (
            "Autenticaci&oacute;n completada",
            "Ya puedes cerrar esta pesta&ntilde;a y volver a Nebula Launcher.",
            "<svg viewBox='0 0 24 24' width='22' height='22' fill='none' stroke='#FAFAFA' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M20 6 9 17l-5-5'/></svg>",
        )
    } else if cancelled {
        (
            "Inicio de sesi&oacute;n cancelado",
            "No se complet&oacute; el acceso con Microsoft. Puedes volver a intentarlo desde Nebula Launcher.",
            "<svg viewBox='0 0 24 24' width='22' height='22' fill='none' stroke='#A1A1AA' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M18 6 6 18M6 6l12 12'/></svg>",
        )
    } else {
        (
            "No se pudo iniciar sesi&oacute;n",
            "Hubo un problema al validar el acceso. Cierra esta pesta&ntilde;a e int&eacute;ntalo de nuevo en Nebula Launcher.",
            "<svg viewBox='0 0 24 24' width='22' height='22' fill='none' stroke='#A1A1AA' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M18 6 6 18M6 6l12 12'/></svg>",
        )
    };

    // Logo oficial de Nebula (geometría isométrica monocroma, sin recursos externos)
    let nebula_logo_svg = "<svg viewBox='16 14 96 100' width='40' height='40' fill='#FAFAFA' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'>\
        <path fill-rule='evenodd' d='M64 19L104 42L104 86L64 109L24 86L24 42Z\
        M40 32L53 24.5L91 46.5L91 79.5L80 73L80 54.5L40 32Z\
        M88 96L75 103.5L37 81.5L37 48.5L48 55L48 73.5L88 96Z\
        M64 52Q66 62 76 64Q66 66 64 76Q62 66 52 64Q62 62 64 52Z'/></svg>";

    let auto_close_script = if success {
        "<script>setTimeout(function(){try{window.close();}catch(_){}},900);</script>"
    } else {
        ""
    };

    format!(
        "<!doctype html><html lang='es'><head><meta charset='utf-8'>\
        <meta name='viewport' content='width=device-width,initial-scale=1'>\
        <meta name='robots' content='noindex,nofollow'>\
        <meta name='color-scheme' content='dark'>\
        <title>Nebula Launcher</title>\
        <script>if(window.history&&window.history.replaceState){{window.history.replaceState(null,'',window.location.pathname||'/');}}</script>\
        {auto_close_script}\
        <style>\
        *{{box-sizing:border-box}}\
        html,body{{margin:0;padding:0;min-height:100vh;background:#09090B;color:#FAFAFA;font-family:Inter,'Segoe UI',system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}}\
        body{{display:flex;align-items:center;justify-content:center;padding:24px}}\
        .card{{width:100%;max-width:420px;background:#111113;border:1px solid #1F1F23;border-radius:12px;padding:36px 28px 28px;text-align:center}}\
        .brand{{display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:28px}}\
        .brand-name{{font-size:15px;font-weight:600;letter-spacing:-0.01em;color:#FAFAFA}}\
        .icon{{width:48px;height:48px;margin:0 auto 20px;border-radius:999px;background:#18181B;border:1px solid #27272A;display:flex;align-items:center;justify-content:center}}\
        h1{{margin:0 0 8px;font-size:20px;font-weight:600;letter-spacing:-0.02em;line-height:1.25;color:#FAFAFA}}\
        p{{margin:0;font-size:13px;line-height:1.6;color:#A1A1AA}}\
        .foot{{margin-top:28px;padding-top:16px;border-top:1px solid #1F1F23;font-size:11px;line-height:1.5;color:#71717A}}\
        </style></head>\
        <body><main class='card'>\
        <div class='brand'>{nebula_logo_svg}<span class='brand-name'>Nebula Launcher</span></div>\
        <div class='icon'>{status_icon}</div>\
        <h1>{title}</h1>\
        <p>{body_msg}</p>\
        <div class='foot'>No es un producto oficial de Minecraft. No est&aacute; aprobado ni asociado con Mojang ni Microsoft.</div>\
        </main></body></html>"
    )
}

async fn wait_for_loopback_code(
    v4_listener: &TcpListener,
    v6_listener: Option<&TcpListener>,
    expected_state: &str,
    focus_app: Option<&AppHandle>,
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
            let _ = socket
                .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                .await;
            let _ = socket.shutdown().await;
            continue;
        }

        let parse_res = parse_oauth_callback_request(&raw_req, expected_state);
        if parse_res.is_ok() {
            if let Some(app) = focus_app {
                crate::focus_main_window(app);
            }
        }
        let (status_line, html) = match &parse_res {
            Ok(_) => ("HTTP/1.1 200 OK", render_oauth_callback_html(true, false)),
            Err(err) => {
                let lower = err.to_ascii_lowercase();
                let cancelled = lower.contains("access_denied") || lower.contains("cancel");
                (
                    "HTTP/1.1 400 Bad Request",
                    render_oauth_callback_html(false, cancelled),
                )
            }
        };
        let resp = format!(
            "{status_line}\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{html}",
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
        return Err(format!("Microsoft no pudo iniciar la sesión ({status}). Vuelve a intentarlo."));
    }

    resp.json::<MsTokenResponse>()
        .await
        .map_err(|e| format!("JSON inválido de Microsoft /token: {e}"))
}

struct MsRefreshError {
    permanent: bool,
    message: String,
}

async fn refresh_ms_tokens_classified(
    client: &reqwest::Client,
    refresh_token: &str,
) -> Result<MsTokenResponse, MsRefreshError> {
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
        .map_err(|_| MsRefreshError {
            permanent: false,
            message: "Sin conexión para renovar la sesión de Microsoft.".to_string(),
        })?;

    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(MsRefreshError {
            permanent: is_permanent_auth_http_error(status, &body),
            message: format!("No se pudo renovar la sesión de Microsoft ({status})."),
        });
    }

    resp.json::<MsTokenResponse>()
        .await
        .map_err(|_| MsRefreshError {
            permanent: false,
            message: "Respuesta temporalmente inválida de Microsoft.".to_string(),
        })
}

fn build_offline_ms_session(meta: &StoredAccountMeta) -> ValidatedSession {
    ValidatedSession {
        account_id: meta.id.clone(),
        username: meta.username.clone(),
        uuid: meta.uuid.clone(),
        mc_access_token: "0".to_string(),
        xuid: "0".to_string(),
        is_offline_session: true,
    }
}

fn try_ms_refresh_offline_fallback(
    meta: &StoredAccountMeta,
    secret: &AccountSecretPayload,
    err: MsRefreshError,
    allow_offline_fallback: bool,
) -> Result<ValidatedSession, String> {
    if !allow_offline_fallback || err.permanent {
        return Err(err.message);
    }
    if meta.account_type != SavedAccountType::Microsoft
        || meta.needs_reauth
        || !meta.owns_minecraft
        || secret.ms_refresh_token.trim().is_empty()
    {
        return Err(err.message);
    }
    Ok(build_offline_ms_session(meta))
}

/// Obtiene un token válido de Minecraft para lanzar con cuenta Microsoft,
/// renovando con el `refresh_token` protegido por DPAPI/llavero si ya expiró.
/// En modo sin conexión (o fallback ante error transitorio si existe licencia
/// verificada en la bóveda local), conserva usuario/UUID en caché sin revocar tokens.
pub async fn resolve_microsoft_launch_session_with_offline(
    app: &AppHandle,
    data_dir: &Path,
    account_id: &str,
    allow_offline_fallback: bool,
    force_offline: bool,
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

    if !meta.owns_minecraft {
        return Err(format!(
            "La cuenta '{}' no tiene una licencia verificada de Minecraft Java Edition.",
            meta.username
        ));
    }

    let vault_file = meta
        .vault_file
        .as_deref()
        .ok_or_else(|| "Vuelve a iniciar sesión para continuar.".to_string())?;
    let secret = load_account_secret(data_dir, vault_file)?;
    if secret.ms_refresh_token.trim().is_empty() {
        return Err("La sesión local de Microsoft está incompleta. Vuelve a iniciar sesión.".to_string());
    }

    if force_offline {
        return Ok(build_offline_ms_session(&meta));
    }

    // Si el access_token de Minecraft sigue vigente (> 60s de margen), reutilizarlo
    if secret.mc_expires_at_epoch_ms > now_ms() + 60_000 && !secret.mc_access_token.is_empty() {
        return Ok(ValidatedSession {
            account_id: meta.id,
            username: meta.username,
            uuid: meta.uuid,
            mc_access_token: secret.mc_access_token,
            xuid: secret.xuid,
            is_offline_session: false,
        });
    }

    emit_auth_progress(
        app,
        "refresh",
        format!("Renovando sesión Microsoft de {}...", meta.username),
    );
    let client = build_http_client()?;
    let renewed = match refresh_ms_tokens_classified(&client, &secret.ms_refresh_token).await {
        Ok(tok) => tok,
        Err(err) => {
            return try_ms_refresh_offline_fallback(&meta, &secret, err, allow_offline_fallback);
        }
    };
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
            .ok_or_else(|| "No se pudo renovar la sesión.".to_string())?,
    )?;

    Ok(ValidatedSession {
        account_id: updated_meta.id.clone(),
        username: updated_meta.username.clone(),
        uuid: updated_meta.uuid.clone(),
        mc_access_token: updated_secret.mc_access_token,
        xuid: updated_secret.xuid,
        is_offline_session: false,
    })
}

pub async fn resolve_microsoft_launch_session(
    app: &AppHandle,
    data_dir: &Path,
    account_id: &str,
) -> Result<ValidatedSession, String> {
    resolve_microsoft_launch_session_with_offline(app, data_dir, account_id, false, false).await
}

fn sanitize_auth_error_body(raw: &str) -> String {
    let mut s = raw
        .replace(['\r', '\n', '\t'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    // Redact sensitive JSON string fields (case-insensitive key match)
    let sensitive_keys = [
        "access_token",
        "refresh_token",
        "id_token",
        "identitytoken",
        "rpsticket",
        "code_verifier",
        "client_secret",
        "authorization",
        "signature",
        "token",
        "code",
        "uhs",
        "xid",
        "xuid",
    ];
    for key in sensitive_keys {
        let lower = s.to_ascii_lowercase();
        let needle = format!("\"{key}\"");
        let mut out = String::with_capacity(s.len());
        let mut cursor = 0;
        while let Some(rel) = lower[cursor..].find(&needle) {
            let key_start = cursor + rel;
            let after_key = key_start + needle.len();
            // Copy up through `"key"`
            out.push_str(&s[cursor..after_key]);
            let rest = &s[after_key..];
            let trimmed_ws = rest.trim_start();
            let ws_len = rest.len() - trimmed_ws.len();
            if let Some(after_colon) = trimmed_ws.strip_prefix(':') {
                let after_colon_trim = after_colon.trim_start();
                let colon_ws_len = after_colon.len() - after_colon_trim.len();
                if let Some(val_rest) = after_colon_trim.strip_prefix('"') {
                    // Find closing unescaped quote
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
                    out.push_str(&after_colon[..colon_ws_len]);
                    out.push_str("\"[REDACTED]\"");
                    cursor = after_key + ws_len + 1 + colon_ws_len + 1 + end_idx + usize::from(end_idx < val_rest.len());
                    continue;
                }
            }
            cursor = after_key;
        }
        out.push_str(&s[cursor..]);
        s = out;
    }

    // Redact Bearer / XBL3.0 / d= / JWT-like sequences in whitespace-delimited tokens
    let mut prev_bearer = false;
    let mut prev_xbl = false;
    let cleaned_words: Vec<String> = s
        .split(' ')
        .map(|w| {
            let lower = w.to_ascii_lowercase();
            if prev_bearer {
                prev_bearer = false;
                return "[REDACTED]".to_string();
            }
            if prev_xbl {
                prev_xbl = false;
                return "[REDACTED]".to_string();
            }
            if lower == "bearer" {
                prev_bearer = true;
                return w.to_string();
            }
            if lower == "xbl3.0" {
                prev_xbl = true;
                return w.to_string();
            }
            if w.starts_with("eyJ") && w.len() >= 16 && w.contains('.') {
                return "[REDACTED_JWT]".to_string();
            }
            if lower.starts_with("d=") && w.len() >= 14 {
                return "d=[REDACTED]".to_string();
            }
            for param in ["access_token=", "refresh_token=", "id_token=", "code=", "uhs="] {
                if let Some(idx) = lower.find(param) {
                    let prefix = &w[..idx + param.len()];
                    return format!("{prefix}[REDACTED]");
                }
            }
            w.to_string()
        })
        .collect();

    let joined = cleaned_words.join(" ");
    let mut chars = joined.chars();
    let snippet: String = chars.by_ref().take(300).collect();
    if chars.next().is_some() {
        format!("{snippet}...")
    } else {
        snippet
    }
}

fn record_auth_http_error(
    data_dir: &Path,
    stage: &str,
    status: reqwest::StatusCode,
    content_type: &str,
    raw_body: &str,
) -> String {
    let ct = if content_type.trim().is_empty() {
        "(sin content-type)"
    } else {
        content_type.trim()
    };
    let snippet = sanitize_auth_error_body(raw_body);
    let summary = format!(
        "{stage} | HTTP {status} | content-type: {ct} | body: {}",
        if snippet.is_empty() { "(vacío)" } else { &snippet }
    );
    eprintln!("[auth] {summary}");

    let log_dir = data_dir.join("logs");
    if std::fs::create_dir_all(&log_dir).is_ok() {
        let log_path = log_dir.join("auth-diagnostics.log");
        let append = std::fs::metadata(&log_path)
            .map(|m| m.len() < 64 * 1024)
            .unwrap_or(true);
        let mut opts = std::fs::OpenOptions::new();
        opts.create(true).write(true);
        if append {
            opts.append(true);
        } else {
            opts.truncate(true);
        }
        if let Ok(mut file) = opts.open(&log_path) {
            use std::io::Write;
            let _ = writeln!(file, "[{}] {summary}", now_ms());
        }
    }

    summary
}

fn build_xbl_rps_ticket(ms_access_token: &str) -> String {
    format!("d={ms_access_token}")
}

fn user_friendly_auth_error(stage: &str, status: reqwest::StatusCode, raw_body: &str, is_en: bool) -> String {
    let lower = raw_body.to_ascii_lowercase();
    match (stage, is_en) {
        ("xbox_user_authenticate", true) => {
            "Could not sign in with Xbox Live. Please try again in a few minutes.".to_string()
        }
        ("xbox_user_authenticate", false) => {
            "No se pudo conectar con Xbox Live. Intenta de nuevo en unos minutos.".to_string()
        }
        ("xsts_authorize", true) => {
            "Could not verify your Xbox account. Please try again in a few minutes.".to_string()
        }
        ("xsts_authorize", false) => {
            "No se pudo verificar tu cuenta de Xbox. Intenta de nuevo en unos minutos.".to_string()
        }
        ("minecraft_login_with_xbox", true)
            if lower.contains("invalid app registration") || status == reqwest::StatusCode::FORBIDDEN =>
        {
            "Minecraft Services temporarily rejected sign-in. Your account is fine; please try again later.".to_string()
        }
        ("minecraft_login_with_xbox", false)
            if lower.contains("invalid app registration") || status == reqwest::StatusCode::FORBIDDEN =>
        {
            "Minecraft Services rechazó el acceso temporalmente. Tu cuenta está bien; inténtalo más tarde.".to_string()
        }
        ("minecraft_login_with_xbox", true) => {
            "Could not complete sign-in with Minecraft Services. Please try again.".to_string()
        }
        ("minecraft_login_with_xbox", false) => {
            "No se pudo completar el inicio de sesión en Minecraft Services. Intenta de nuevo.".to_string()
        }
        ("minecraft_entitlements_mcstore", true) => {
            "Could not verify your Minecraft license. Please try again in a few minutes.".to_string()
        }
        ("minecraft_entitlements_mcstore", false) => {
            "No se pudo comprobar tu licencia de Minecraft. Intenta de nuevo en unos minutos.".to_string()
        }
        ("minecraft_profile", true) => {
            "Could not load your Minecraft profile. Please try again in a few minutes.".to_string()
        }
        ("minecraft_profile", false) => {
            "No se pudo cargar tu perfil de Minecraft. Intenta de nuevo en unos minutos.".to_string()
        }
        (_, true) => "Could not complete Microsoft sign-in. Please try again.".to_string(),
        (_, false) => "No se pudo completar el inicio de sesión con Microsoft. Intenta de nuevo.".to_string(),
    }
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
    let is_en = crate::core::migration::load_launcher_config(data_dir)
        .language
        .trim()
        .to_ascii_lowercase()
        .starts_with("en");
    emit_auth_progress(app, "xbox", "Autenticando con Xbox Live...");
    let xbl_body = serde_json::json!({
        "Properties": {
            "AuthMethod": "RPS",
            "SiteName": "user.auth.xboxlive.com",
            "RpsTicket": build_xbl_rps_ticket(ms_access_token)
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
    let xbl_ct = xbl_resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let xbl_text = xbl_resp.text().await.unwrap_or_default();
    eprintln!("[auth] Xbox Live HTTP {xbl_status}");
    if !xbl_status.is_success() {
        record_auth_http_error(
            data_dir,
            "xbox_user_authenticate",
            xbl_status,
            &xbl_ct,
            &xbl_text,
        );
        return Err(user_friendly_auth_error(
            "xbox_user_authenticate",
            xbl_status,
            &xbl_text,
            is_en,
        ));
    }
    let xbl: XboxAuthResponse = serde_json::from_str(&xbl_text)
        .map_err(|e| format!("Respuesta Xbox Live inválida: {e}"))?;
    let uhs = xbl
        .display_claims
        .xui
        .first()
        .map(|x| x.uhs.clone())
        .ok_or_else(|| "Xbox Live no devolvió user hash (uhs).".to_string())?;

    emit_auth_progress(app, "xsts", "Verificando el acceso a Minecraft…");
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
    let xsts_ct = xsts_resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let xsts_text = xsts_resp.text().await.unwrap_or_default();
    eprintln!("[auth] XSTS HTTP {xsts_status}");
    if !xsts_status.is_success() {
        record_auth_http_error(
            data_dir,
            "xsts_authorize",
            xsts_status,
            &xsts_ct,
            &xsts_text,
        );
        if let Ok(err_val) = serde_json::from_str::<serde_json::Value>(&xsts_text) {
            if let Some(code) = err_val.get("XErr").and_then(|v| v.as_u64()) {
                return Err(describe_xbox_xerr(code));
            }
        }
        return Err(user_friendly_auth_error(
            "xsts_authorize",
            xsts_status,
            &xsts_text,
            is_en,
        ));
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
    let mc_login_ct = mc_login_resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let mc_login_text = mc_login_resp.text().await.unwrap_or_default();
    eprintln!("[auth] Minecraft login_with_xbox HTTP {mc_login_status}");
    if !mc_login_status.is_success() {
        record_auth_http_error(
            data_dir,
            "minecraft_login_with_xbox",
            mc_login_status,
            &mc_login_ct,
            &mc_login_text,
        );
        return Err(user_friendly_auth_error(
            "minecraft_login_with_xbox",
            mc_login_status,
            &mc_login_text,
            is_en,
        ));
    }
    let mc_login: MinecraftLoginResponse = serde_json::from_str(&mc_login_text)
        .map_err(|e| format!("Respuesta login_with_xbox inválida: {e}"))?;

    emit_auth_progress(app, "profile", "Verificando licencia y perfil de Minecraft...");
    let ent_resp = client
        .get("https://api.minecraftservices.com/entitlements/mcstore")
        .bearer_auth(&mc_login.access_token)
        .send()
        .await
        .map_err(|e| format!("Error verificando entitlements/mcstore: {e}"))?;
    let ent_status = ent_resp.status();
    let ent_ct = ent_resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let ent_text = ent_resp.text().await.unwrap_or_default();
    if !ent_status.is_success() {
        record_auth_http_error(
            data_dir,
            "minecraft_entitlements_mcstore",
            ent_status,
            &ent_ct,
            &ent_text,
        );
        return Err(user_friendly_auth_error(
            "minecraft_entitlements_mcstore",
            ent_status,
            &ent_text,
            is_en,
        ));
    }
    let entitlements: McEntitlementsResponse = serde_json::from_str(&ent_text)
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
    let prof_status = prof_resp.status();
    let prof_ct = prof_resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let prof_text = prof_resp.text().await.unwrap_or_default();

    if !prof_status.is_success() {
        record_auth_http_error(
            data_dir,
            "minecraft_profile",
            prof_status,
            &prof_ct,
            &prof_text,
        );
        if prof_status == reqwest::StatusCode::NOT_FOUND && !has_entitlement {
            return Err(if is_en {
                "This Microsoft account does not own Minecraft Java Edition.".to_string()
            } else {
                "Esta cuenta Microsoft no posee Minecraft Java Edition. No se habilitará acceso ni modo offline.".to_string()
            });
        }
        return Err(user_friendly_auth_error(
            "minecraft_profile",
            prof_status,
            &prof_text,
            is_en,
        ));
    }

    if !has_entitlement {
        return Err(
            "Esta cuenta Microsoft no posee Minecraft Java Edition. No se habilitará acceso ni modo offline."
                .to_string(),
        );
    }

    let profile: McProfileResponse = serde_json::from_str(&prof_text)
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
        linked_mc_uuid: None,
        linked_mc_username: None,
        linked_mc_verified: false,
        updated_at_epoch_ms: now_ms(),
    });
    store.active_account_id = Some(account_id);
    store.last_session_mode = Some(LastSessionMode::Microsoft);
    save_accounts_store(data_dir, &store)?;

    emit_auth_progress(
        app,
        "done",
        format!("Sesión verificada para {}.", profile.name),
    );
    Ok(build_accounts_snapshot(data_dir))
}


pub fn set_active_account(data_dir: &Path, account_id: Option<String>) -> Result<AccountsSnapshot, String> {
    let mut store = load_accounts_store(data_dir);
    let next_mode = if let Some(id) = &account_id {
        let found = store
            .accounts
            .iter()
            .find(|a| &a.id == id)
            .ok_or_else(|| format!("No existe la cuenta '{id}'."))?;
        match found.account_type {
            SavedAccountType::Microsoft => Some(LastSessionMode::Microsoft),
            SavedAccountType::Nebula => Some(LastSessionMode::Nebula),
            SavedAccountType::Offline => Some(LastSessionMode::Local),
            SavedAccountType::MigratedMicrosoftReauth => None,
        }
    } else {
        None
    };
    store.active_account_id = account_id;
    store.last_session_mode = next_mode;
    save_accounts_store(data_dir, &store)?;
    Ok(build_accounts_snapshot(data_dir))
}

pub fn remove_account(data_dir: &Path, account_id: &str) -> Result<AccountsSnapshot, String> {
    let mut store = load_accounts_store(data_dir);
    if let Some(idx) = store.accounts.iter().position(|a| a.id == account_id) {
        let removed = store.accounts.remove(idx);
        if let Some(vf) = removed.vault_file {
            delete_account_secret(data_dir, &vf)?;
        }
    }
    if store.active_account_id.as_deref() == Some(account_id) {
        store.active_account_id = None;
        store.last_session_mode = None;
    }
    save_accounts_store(data_dir, &store)?;
    Ok(build_accounts_snapshot(data_dir))
}

fn effective_last_session_mode(store: &AccountsStore) -> Option<LastSessionMode> {
    if let Some(mode) = &store.last_session_mode {
        return Some(mode.clone());
    }
    // Upgrade transparente para accounts.json creados antes de v0.1.5
    let active_id = store.active_account_id.as_deref()?;
    let active = store.accounts.iter().find(|a| a.id == active_id)?;
    match active.account_type {
        SavedAccountType::Microsoft if !active.needs_reauth => Some(LastSessionMode::Microsoft),
        SavedAccountType::Nebula => Some(LastSessionMode::Nebula),
        _ => None,
    }
}

fn mark_microsoft_needs_reauth_and_clear(data_dir: &Path, account_id: &str) {
    let mut store = load_accounts_store(data_dir);
    if let Some(acc) = store.accounts.iter_mut().find(|a| a.id == account_id) {
        acc.needs_reauth = true;
    }
    if store.active_account_id.as_deref() == Some(account_id) {
        store.active_account_id = None;
        store.last_session_mode = None;
    }
    let _ = save_accounts_store(data_dir, &store);
}

pub async fn restore_active_session(
    app: &AppHandle,
    data_dir: &Path,
) -> Result<SessionRestoreResult, String> {
    let store = load_accounts_store(data_dir);
    let Some(mode) = effective_last_session_mode(&store) else {
        return Ok(SessionRestoreResult {
            mode: "none".to_string(),
            account: None,
            local_username: store.last_local_username,
            warning: None,
            session_invalidated: false,
        });
    };

    match mode {
        LastSessionMode::Local => {
            let username = store
                .last_local_username
                .filter(|u| !u.trim().is_empty())
                .unwrap_or_else(|| "NebulaPlayer".to_string());
            Ok(SessionRestoreResult {
                mode: "local".to_string(),
                account: None,
                local_username: Some(username),
                warning: None,
                session_invalidated: false,
            })
        }
        LastSessionMode::Nebula => {
            let Some(active_id) = store.active_account_id.clone() else {
                let _ = clear_active_session_state(data_dir);
                return Ok(SessionRestoreResult {
                    mode: "none".to_string(),
                    account: None,
                    local_username: store.last_local_username,
                    warning: None,
                    session_invalidated: false,
                });
            };
            let Some(cached_meta) = store
                .accounts
                .iter()
                .find(|a| a.id == active_id && a.account_type == SavedAccountType::Nebula)
                .cloned()
            else {
                let _ = clear_active_session_state(data_dir);
                return Ok(SessionRestoreResult {
                    mode: "none".to_string(),
                    account: None,
                    local_username: store.last_local_username,
                    warning: None,
                    session_invalidated: true,
                });
            };

            match crate::core::supabase::restore_nebula_session_default(data_dir, &active_id).await {
                Ok(fresh_meta) => Ok(SessionRestoreResult {
                    mode: "nebula".to_string(),
                    account: Some(fresh_meta),
                    local_username: None,
                    warning: None,
                    session_invalidated: false,
                }),
                Err(err) if err.permanent => {
                    let _ = clear_active_session_state(data_dir);
                    Ok(SessionRestoreResult {
                        mode: "none".to_string(),
                        account: None,
                        local_username: store.last_local_username,
                        warning: Some("Tu sesión de Nebula expiró. Vuelve a iniciar sesión.".to_string()),
                        session_invalidated: true,
                    })
                }
                Err(_) => Ok(SessionRestoreResult {
                    mode: "nebula".to_string(),
                    account: Some(cached_meta),
                    local_username: None,
                    warning: Some("No se pudo sincronizar tu cuenta Nebula ahora. Se mantiene tu sesión guardada.".to_string()),
                    session_invalidated: false,
                }),
            }
        }
        LastSessionMode::Microsoft => {
            let Some(active_id) = store.active_account_id.clone() else {
                let _ = clear_active_session_state(data_dir);
                return Ok(SessionRestoreResult {
                    mode: "none".to_string(),
                    account: None,
                    local_username: store.last_local_username,
                    warning: None,
                    session_invalidated: false,
                });
            };
            let Some(cached_meta) = store
                .accounts
                .iter()
                .find(|a| a.id == active_id && a.account_type == SavedAccountType::Microsoft)
                .cloned()
            else {
                let _ = clear_active_session_state(data_dir);
                return Ok(SessionRestoreResult {
                    mode: "none".to_string(),
                    account: None,
                    local_username: store.last_local_username,
                    warning: None,
                    session_invalidated: true,
                });
            };
            if cached_meta.needs_reauth {
                let _ = clear_active_session_state(data_dir);
                return Ok(SessionRestoreResult {
                    mode: "none".to_string(),
                    account: None,
                    local_username: store.last_local_username,
                    warning: Some("Tu sesión de Microsoft requiere volver a iniciar sesión.".to_string()),
                    session_invalidated: true,
                });
            }
            let Some(vault_file) = cached_meta.vault_file.as_deref() else {
                mark_microsoft_needs_reauth_and_clear(data_dir, &active_id);
                return Ok(SessionRestoreResult {
                    mode: "none".to_string(),
                    account: None,
                    local_username: store.last_local_username,
                    warning: Some("Tu sesión de Microsoft requiere volver a iniciar sesión.".to_string()),
                    session_invalidated: true,
                });
            };
            let secret = match load_account_secret(data_dir, vault_file) {
                Ok(s) => s,
                Err(_) => {
                    mark_microsoft_needs_reauth_and_clear(data_dir, &active_id);
                    return Ok(SessionRestoreResult {
                        mode: "none".to_string(),
                        account: None,
                        local_username: store.last_local_username,
                        warning: Some("Tu sesión de Microsoft requiere volver a iniciar sesión.".to_string()),
                        session_invalidated: true,
                    });
                }
            };

            let offline = crate::core::migration::load_launcher_config(data_dir).offline_mode;
            if (offline || secret.mc_expires_at_epoch_ms > now_ms().saturating_add(60_000))
                && !secret.mc_access_token.is_empty()
            {
                return Ok(SessionRestoreResult {
                    mode: "microsoft".to_string(),
                    account: Some(cached_meta),
                    local_username: None,
                    warning: None,
                    session_invalidated: false,
                });
            }

            let Ok(client) = build_http_client() else {
                return Ok(SessionRestoreResult {
                    mode: "microsoft".to_string(),
                    account: Some(cached_meta),
                    local_username: None,
                    warning: Some("Sin conexión para renovar tu sesión. Se mantiene tu perfil guardado.".to_string()),
                    session_invalidated: false,
                });
            };

            match refresh_ms_tokens_classified(&client, &secret.ms_refresh_token).await {
                Ok(renewed) => {
                    let new_refresh = renewed.refresh_token.unwrap_or(secret.ms_refresh_token);
                    match complete_minecraft_chain_and_save(
                        app,
                        &client,
                        data_dir,
                        &renewed.access_token,
                        &new_refresh,
                    )
                    .await
                    {
                        Ok(snap) => {
                            let fresh = snap.accounts.into_iter().find(|a| a.id == active_id);
                            Ok(SessionRestoreResult {
                                mode: "microsoft".to_string(),
                                account: fresh.or(Some(cached_meta)),
                                local_username: None,
                                warning: None,
                                session_invalidated: false,
                            })
                        }
                        Err(_) => {
                            // Keep cached tokens & session on temporary Minecraft Services / Xbox errors
                            Ok(SessionRestoreResult {
                                mode: "microsoft".to_string(),
                                account: Some(cached_meta),
                                local_username: None,
                                warning: Some("No se pudo sincronizar con Minecraft Services ahora. Se mantiene tu sesión guardada.".to_string()),
                                session_invalidated: false,
                            })
                        }
                    }
                }
                Err(err) if err.permanent => {
                    mark_microsoft_needs_reauth_and_clear(data_dir, &active_id);
                    Ok(SessionRestoreResult {
                        mode: "none".to_string(),
                        account: None,
                        local_username: store.last_local_username,
                        warning: Some("Tu sesión de Microsoft expiró. Vuelve a iniciar sesión.".to_string()),
                        session_invalidated: true,
                    })
                }
                Err(_) => Ok(SessionRestoreResult {
                    mode: "microsoft".to_string(),
                    account: Some(cached_meta),
                    local_username: None,
                    warning: Some("Sin conexión para renovar tu sesión de Microsoft. Se mantiene tu perfil guardado.".to_string()),
                    session_invalidated: false,
                }),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_is_url_safe_sha256_and_never_uses_forbidden_client_id() {
        assert_eq!(MICROSOFT_CLIENT_ID, "d8340ae5-ec14-4827-a0dd-7cff7a3f8090");
        assert_ne!(MICROSOFT_CLIENT_ID, "00000000402b5328");
        assert!(MICROSOFT_AUTHORIZE_ENDPOINT.contains("/consumers/"));
        assert!(MICROSOFT_TOKEN_ENDPOINT.contains("/consumers/"));
        assert_eq!(build_xbl_rps_ticket("sample_tok"), "d=sample_tok");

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

    #[test]
    fn sanitize_auth_error_body_redacts_secrets_and_preserves_diagnostics() {
        let json_body = r#"{"error":"Invalid app registration","errorMessage":"Not allowed","access_token":"SECRET_ACC","refresh_token":"SECRET_REF","uhs":"1234567890","identityToken":"XBL3.0 x=abc;xyz"}"#;
        let out_json = sanitize_auth_error_body(json_body);
        assert!(out_json.contains("Invalid app registration"));
        assert!(!out_json.contains("SECRET_ACC"));
        assert!(!out_json.contains("SECRET_REF"));
        assert!(!out_json.contains("1234567890"));
        assert!(!out_json.contains("x=abc;xyz"));
        assert!(out_json.contains("[REDACTED]"));

        let html_body = "<!DOCTYPE html><html><head><title>The request is blocked.</title></head><body>Ref: abc Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig</body></html>";
        let out_html = sanitize_auth_error_body(html_body);
        assert!(out_html.contains("The request is blocked."));
        assert!(!out_html.contains("eyJhbGciOiJIUzI1NiJ9"));

        let long_body = "A".repeat(450);
        let out_long = sanitize_auth_error_body(&long_body);
        assert!(out_long.chars().count() <= 303);

        let tmp = std::env::temp_dir().join(format!("nebula-auth-diag-{}", uuid::Uuid::new_v4()));
        let msg = record_auth_http_error(
            &tmp,
            "minecraft_login_with_xbox",
            reqwest::StatusCode::FORBIDDEN,
            "application/json",
            json_body,
        );
        assert!(msg.contains("minecraft_login_with_xbox"));
        assert!(msg.contains("403"));
        assert!(msg.contains("application/json"));
        let log_content = std::fs::read_to_string(tmp.join("logs/auth-diagnostics.log")).unwrap();
        assert!(log_content.contains("Invalid app registration"));
        assert!(!log_content.contains("SECRET_ACC"));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn oauth_callback_html_uses_obsidiana_palette_and_strips_query_without_reflecting_secrets() {
        let ok_html = render_oauth_callback_html(true, false);
        for expected in ["#09090B", "#111113", "#1F1F23", "#FAFAFA", "#A1A1AA", "history.replaceState", "window.close()", "<svg", "Autenticaci&oacute;n completada"] {
            assert!(ok_html.contains(expected), "missing {expected} in success HTML");
        }
        for forbidden in ["gradient", "c4b5fd", "a78bfa", "050611", "http://", "https://", "code=", "state=", "token"] {
            if forbidden == "http://" {
                assert!(!ok_html.replace("http://www.w3.org/2000/svg", "").contains(forbidden));
            } else {
                assert!(!ok_html.to_ascii_lowercase().contains(forbidden), "unexpected {forbidden} in success HTML");
            }
        }

        let err_html = render_oauth_callback_html(false, false);
        assert!(err_html.contains("No se pudo iniciar sesi&oacute;n"));
        assert!(err_html.contains("history.replaceState"));

        let cancel_html = render_oauth_callback_html(false, true);
        assert!(cancel_html.contains("Inicio de sesi&oacute;n cancelado"));

        let es_err = user_friendly_auth_error(
            "minecraft_login_with_xbox",
            reqwest::StatusCode::FORBIDDEN,
            r#"{"errorMessage":"Invalid app registration"}"#,
            false,
        );
        assert!(!es_err.contains('{') && !es_err.to_ascii_lowercase().contains("content-type"));
        let en_err = user_friendly_auth_error(
            "minecraft_login_with_xbox",
            reqwest::StatusCode::FORBIDDEN,
            r#"{"errorMessage":"Invalid app registration"}"#,
            true,
        );
        assert!(!en_err.contains('{') && en_err.contains("temporarily"));
    }

    #[test]
    fn effective_last_session_mode_upgrades_legacy_store_and_respects_logout() {
        let mut store = AccountsStore::default();
        assert_eq!(effective_last_session_mode(&store), None);

        store.accounts.push(StoredAccountMeta {
            id: "nebula-u1".into(),
            username: "Fondue".into(),
            uuid: "0000".into(),
            account_type: SavedAccountType::Nebula,
            owns_minecraft: false,
            needs_reauth: false,
            skin_url: None,
            vault_file: Some("nebula-u1.dpapi".into()),
            linked_mc_uuid: None,
            linked_mc_username: None,
            linked_mc_verified: false,
            updated_at_epoch_ms: 1,
        });
        store.active_account_id = Some("nebula-u1".into());
        // Legacy store without last_session_mode still restores Nebula
        assert_eq!(effective_last_session_mode(&store), Some(LastSessionMode::Nebula));

        // After explicit logout both active_account_id and last_session_mode are None
        store.active_account_id = None;
        store.last_session_mode = None;
        assert_eq!(effective_last_session_mode(&store), None);

        // Local mode restores even with no active account ID
        store.last_session_mode = Some(LastSessionMode::Local);
        store.last_local_username = Some("LocalHero".into());
        assert_eq!(effective_last_session_mode(&store), Some(LastSessionMode::Local));
    }

    #[test]
    fn set_active_account_and_remove_account_keep_session_mode_consistent() {
        let dir = std::env::temp_dir().join(format!("nebula-mode-test-{}", uuid::Uuid::new_v4()));
        let mut store = AccountsStore::default();
        store.accounts.push(StoredAccountMeta {
            id: "nebula-a1".into(),
            username: "UserA".into(),
            uuid: "1111".into(),
            account_type: SavedAccountType::Nebula,
            owns_minecraft: false,
            needs_reauth: false,
            skin_url: None,
            vault_file: None,
            linked_mc_uuid: None,
            linked_mc_username: None,
            linked_mc_verified: false,
            updated_at_epoch_ms: 1,
        });
        save_accounts_store(&dir, &store).unwrap();

        let snap = set_active_account(&dir, Some("nebula-a1".into())).unwrap();
        assert_eq!(snap.last_session_mode, Some(LastSessionMode::Nebula));

        let snap_cleared = set_active_account(&dir, None).unwrap();
        assert_eq!(snap_cleared.last_session_mode, None);

        let _ = set_active_account(&dir, Some("nebula-a1".into())).unwrap();
        let snap_removed = remove_account(&dir, "nebula-a1").unwrap();
        assert_eq!(snap_removed.active_account_id, None);
        assert_eq!(snap_removed.last_session_mode, None);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn loopback_ignores_empty_and_stray_requests_then_accepts_ipv4_and_ipv6() {
        let (v4, v6, port) = bind_loopback_listeners().await.unwrap();
        let server_v4 = tokio::spawn(async move {
            wait_for_loopback_code(&v4, v6.as_ref(), "st_v4", None).await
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
                wait_for_loopback_code(&v4_b, v6_b.as_ref(), "st_v6", None).await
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

    #[test]
    fn ms_offline_fallback_keeps_cached_identity_on_transient_error_and_fails_closed_on_permanent() {
        let secret = AccountSecretPayload {
            ms_refresh_token: "ms-ref-keep".into(),
            mc_access_token: "expired-mc".into(),
            mc_expires_at_epoch_ms: 1,
            xuid: "25354".into(),
        };

        let mut meta = StoredAccountMeta {
            id: "ms:u1".into(),
            username: "VerifiedPlayer".into(),
            uuid: "0123456789abcdef0123456789abcdef".into(),
            account_type: SavedAccountType::Microsoft,
            owns_minecraft: true,
            needs_reauth: false,
            skin_url: None,
            vault_file: Some("ms_u1.dpapi".into()),
            linked_mc_uuid: None,
            linked_mc_username: None,
            linked_mc_verified: false,
            updated_at_epoch_ms: 10,
        };

        // 1. Error transitorio con licencia verificada -> conserva usuario/UUID, token "0"
        let offline_session = try_ms_refresh_offline_fallback(
            &meta,
            &secret,
            MsRefreshError {
                permanent: false,
                message: "Sin conexión".into(),
            },
            true,
        )
        .expect("transient error should fall back cleanly in offline mode");
        assert_eq!(offline_session.username, "VerifiedPlayer");
        assert_eq!(offline_session.uuid, "0123456789abcdef0123456789abcdef");
        assert_eq!(offline_session.mc_access_token, "0");
        assert_eq!(offline_session.xuid, "0");
        assert!(offline_session.is_offline_session);

        // 2. Error permanente (token revocado) -> falla cerrado incluso con fallback habilitado
        let perm_err = try_ms_refresh_offline_fallback(
            &meta,
            &secret,
            MsRefreshError {
                permanent: true,
                message: "Tu sesión caducó".into(),
            },
            true,
        )
        .expect_err("permanent auth error must fail closed");
        assert!(perm_err.contains("caducó"));

        // 3. Sin posesión verificada -> falla cerrado
        meta.owns_minecraft = false;
        assert!(try_ms_refresh_offline_fallback(
            &meta,
            &secret,
            MsRefreshError {
                permanent: false,
                message: "Sin conexión".into(),
            },
            true,
        )
        .is_err());

        // 4. Bóveda local real: tokens no se revocan al usar fallback
        #[cfg(windows)]
        {
            let dir = std::env::temp_dir().join(format!("nebula-ms-off-{}", uuid::Uuid::new_v4()));
            let vf = save_account_secret(&dir, "ms:u1", &secret).unwrap();
            meta.owns_minecraft = true;
            meta.vault_file = Some(vf.clone());
            let mut store = AccountsStore::default();
            store.accounts.push(meta.clone());
            save_accounts_store(&dir, &store).unwrap();
            assert!(has_verified_vault_minecraft_account(&dir, &store));
            assert_eq!(
                load_account_secret(&dir, &vf).unwrap().ms_refresh_token,
                "ms-ref-keep"
            );
            let _ = delete_account_secret(&dir, &vf);
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
