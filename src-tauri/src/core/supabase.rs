use crate::core::auth::{build_accounts_snapshot, AccountsSnapshot};
use crate::core::http::build_http_client;
use crate::core::launcher::compute_offline_uuid;
use crate::core::skins::validate_skin_png_bytes;
use crate::core::vault::{
    write_session, read_session, SESSION_EXT, load_accounts_store,
    save_accounts_store, SavedAccountType, StoredAccountMeta,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const SUPABASE_URL: &str = "https://ibhwxysnepzfyuotsoxg.supabase.co";
pub const SUPABASE_PUBLISHABLE_KEY: &str = "sb_publishable_-VvOOoL0Jj_NSQpVqI-Odw_-an0JgoU";
pub const NEBULA_SKINS_BUCKET: &str = "nebula-skins";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NebulaSessionSecret {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at_epoch_ms: u64,
    pub user_id: String,
    pub email: String,
}

fn default_skin_model() -> String {
    "classic".to_string()
}

pub fn normalize_skin_model(model: &str) -> String {
    if model.trim().eq_ignore_ascii_case("slim") {
        "slim".to_string()
    } else {
        "classic".to_string()
    }
}

fn skin_models_cache_path(data_dir: &Path) -> PathBuf {
    data_dir.join("nebula-skin-models.json")
}

pub fn save_nebula_skin_model(data_dir: &Path, account_id: &str, model: &str) -> Result<(), String> {
    fs::create_dir_all(data_dir)
        .map_err(|e| format!("No se pudo crear directorio para cache skin_model: {e}"))?;
    let path = skin_models_cache_path(data_dir);
    let mut map: HashMap<String, String> = fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    map.insert(account_id.to_string(), normalize_skin_model(model));
    let json = serde_json::to_string_pretty(&map)
        .map_err(|e| format!("Error serializando nebula-skin-models.json: {e}"))?;
    fs::write(&path, json)
        .map_err(|e| format!("Error guardando nebula-skin-models.json: {e}"))
}

pub fn load_nebula_skin_model(data_dir: &Path, account_id: &str) -> String {
    let path = skin_models_cache_path(data_dir);
    fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str::<HashMap<String, String>>(&s).ok())
        .and_then(|m| m.get(account_id).cloned())
        .map(|m| normalize_skin_model(&m))
        .unwrap_or_else(default_skin_model)
}

fn is_missing_optional_profile_col_error(status: reqwest::StatusCode, body: &str) -> bool {
    status == reqwest::StatusCode::BAD_REQUEST
        && (body.contains("skin_model") || body.contains("linked_mc_"))
        && (body.contains("42703") || body.contains("PGRST204") || body.contains("does not exist"))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct NebulaProfileRow {
    #[serde(default)]
    pub id: Option<String>,
    pub user_id: String,
    pub username: String,
    pub offline_uuid: String,
    #[serde(default)]
    pub active_skin_url: Option<String>,
    #[serde(default = "default_skin_model")]
    pub skin_model: String,
    #[serde(default)]
    pub linked_mc_uuid: Option<String>,
    #[serde(default)]
    pub linked_mc_username: Option<String>,
    #[serde(default)]
    pub linked_mc_verified: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MicrosoftLinkResult {
    pub account: StoredAccountMeta,
    pub cloud_synced: bool,
    pub notice: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NebulaFrontendSession {
    pub supabase_url: String,
    pub publishable_key: String,
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at_epoch_ms: u64,
    pub user_id: String,
    pub username: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NebulaAuthResponse {
    pub needs_email_confirmation: bool,
    pub message: String,
    pub account: Option<StoredAccountMeta>,
    pub snapshot: AccountsSnapshot,
}

#[derive(Debug, Deserialize)]
struct SupabaseAuthUser {
    id: String,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    user_metadata: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
struct SupabaseAuthSession {
    access_token: String,
    refresh_token: String,
    #[serde(default)]
    expires_in: u64,
    user: SupabaseAuthUser,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Valida que la URL base sea HTTPS y la API key sea estrictamente publishable (`sb_publishable_*`).
/// Rechaza llaves secret/service_role o JWTs privilegiados.
pub fn validate_publishable_key(key: &str) -> Result<String, String> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return Err("La API key de Supabase está vacía.".to_string());
    }
    if trimmed.starts_with("sb_secret_") || trimmed.starts_with("eyJ") {
        return Err(
            "Key de Supabase rechazada: solo se permite la publishable key (sb_publishable_*), nunca secret/service_role."
                .to_string(),
        );
    }
    if !trimmed.starts_with("sb_publishable_") || trimmed.len() < 24 {
        return Err(
            "Key de Supabase inválida: debe empezar con 'sb_publishable_'.".to_string(),
        );
    }
    Ok(trimmed.to_string())
}

pub fn validate_supabase_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim().trim_end_matches('/');
    if !trimmed.starts_with("https://") {
        return Err("La URL de Supabase debe usar https://.".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn format_uuid_with_dashes(raw: &str) -> String {
    let hex: String = raw.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    if hex.len() != 32 {
        return raw.trim().to_string();
    }
    let low = hex.to_ascii_lowercase();
    format!(
        "{}-{}-{}-{}-{}",
        &low[0..8],
        &low[8..12],
        &low[12..16],
        &low[16..20],
        &low[20..32]
    )
}

pub fn compute_stable_offline_uuid_dashed(username: &str) -> String {
    format_uuid_with_dashes(&compute_offline_uuid(username))
}

fn validate_email(email: &str) -> Result<String, String> {
    let trimmed = email.trim().to_lowercase();
    if trimmed.len() < 5 || !trimmed.contains('@') || !trimmed.contains('.') {
        return Err("Introduce un correo electrónico válido.".to_string());
    }
    Ok(trimmed)
}

fn validate_nebula_username(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.len() < 3 || trimmed.len() > 16 {
        return Err("El username de Nebula Account debe tener entre 3 y 16 caracteres.".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err(
            "El username solo puede contener letras ASCII, números y guión bajo (_).".to_string(),
        );
    }
    Ok(trimmed.to_string())
}

fn nebula_vault_filename(user_id: &str) -> Result<String, String> {
    let clean: String = user_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if clean.is_empty() {
        return Err("ID de usuario Nebula inválido para la sesión.".to_string());
    }
    Ok(format!("nebula-{clean}{SESSION_EXT}"))
}

pub fn save_nebula_secret(
    data_dir: &Path,
    user_id: &str,
    secret: &NebulaSessionSecret,
) -> Result<String, String> {
    let file_name = nebula_vault_filename(user_id)?;
    let bytes = serde_json::to_vec(secret).map_err(|e| e.to_string())?;
    write_session(data_dir, &file_name, bytes)?;
    Ok(file_name)
}

pub fn load_nebula_secret(
    data_dir: &Path,
    vault_file: &str,
) -> Result<NebulaSessionSecret, String> {
    let plain = read_session(data_dir, vault_file)?;
    serde_json::from_slice(&plain).map_err(|_| "Sesión no válida. Vuelve a iniciar sesión.".into())
}

fn account_id_for_user(user_id: &str) -> String {
    format!("nebula-{user_id}")
}

fn save_nebula_account_meta(
    data_dir: &Path,
    profile: &NebulaProfileRow,
    vault_file: &str,
) -> Result<StoredAccountMeta, String> {
    let mut store = load_accounts_store(data_dir);
    let id = account_id_for_user(&profile.user_id);
    let prev = store.accounts.iter().find(|a| a.id == id).cloned();
    let (linked_mc_uuid, linked_mc_username, linked_mc_verified) = if profile.linked_mc_verified
        || profile.linked_mc_uuid.is_some()
    {
        (
            profile.linked_mc_uuid.clone(),
            profile.linked_mc_username.clone(),
            profile.linked_mc_verified,
        )
    } else if let Some(p) = prev {
        (p.linked_mc_uuid, p.linked_mc_username, p.linked_mc_verified)
    } else {
        (None, None, false)
    };
    store.accounts.retain(|a| a.id != id);
    let meta = StoredAccountMeta {
        id: id.clone(),
        username: profile.username.clone(),
        uuid: profile.offline_uuid.clone(),
        account_type: SavedAccountType::Nebula,
        owns_minecraft: false,
        needs_reauth: false,
        skin_url: profile.active_skin_url.clone(),
        vault_file: Some(vault_file.to_string()),
        linked_mc_uuid,
        linked_mc_username,
        linked_mc_verified,
        updated_at_epoch_ms: now_ms(),
    };
    store.accounts.push(meta.clone());
    store.active_account_id = Some(id);
    store.last_session_mode = Some(crate::core::vault::LastSessionMode::Nebula);
    save_accounts_store(data_dir, &store)?;
    Ok(meta)
}

fn parse_supabase_error(status: reqwest::StatusCode, body: &str) -> String {
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(body) {
        if let Some(msg) = val
            .get("msg")
            .or_else(|| val.get("message"))
            .or_else(|| val.get("error_description"))
            .or_else(|| val.get("error"))
            .and_then(|v| v.as_str())
        {
            return format!("Supabase (HTTP {status}): {msg}");
        }
    }
    format!("Supabase respondió HTTP {status}: {body}")
}

pub fn public_skin_url(base_url: &str, user_id: &str) -> String {
    format!(
        "{}/storage/v1/object/public/{NEBULA_SKINS_BUCKET}/{user_id}/skin.png",
        base_url.trim_end_matches('/')
    )
}

pub async fn ensure_nebula_profile_with_config(
    base_url: &str,
    publishable_key: &str,
    access_token: &str,
    user_id: &str,
    preferred_username: &str,
) -> Result<NebulaProfileRow, String> {
    let base = validate_supabase_url(base_url)?;
    let key = validate_publishable_key(publishable_key)?;
    let client = build_http_client()?;

    // 1. Intentar leer fila existente por user_id (incluyendo skin_model y campos linked_mc_* si existen).
    let get_url_full = format!(
        "{base}/rest/v1/nebula_profiles?user_id=eq.{user_id}&select=id,user_id,username,offline_uuid,active_skin_url,skin_model,linked_mc_uuid,linked_mc_username,linked_mc_verified"
    );
    let get_resp = client
        .get(&get_url_full)
        .header("apikey", &key)
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| format!("Error leyendo nebula_profiles: {e}"))?;
    let mut get_status = get_resp.status();
    let mut get_body = get_resp.text().await.unwrap_or_default();
    if is_missing_optional_profile_col_error(get_status, &get_body) {
        let fallback_with_model = format!(
            "{base}/rest/v1/nebula_profiles?user_id=eq.{user_id}&select=id,user_id,username,offline_uuid,active_skin_url,skin_model"
        );
        let fb_resp = client
            .get(&fallback_with_model)
            .header("apikey", &key)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Error leyendo nebula_profiles: {e}"))?;
        get_status = fb_resp.status();
        get_body = fb_resp.text().await.unwrap_or_default();
        if is_missing_optional_profile_col_error(get_status, &get_body) {
            let fallback_legacy = format!(
                "{base}/rest/v1/nebula_profiles?user_id=eq.{user_id}&select=id,user_id,username,offline_uuid,active_skin_url"
            );
            let fb2_resp = client
                .get(&fallback_legacy)
                .header("apikey", &key)
                .bearer_auth(access_token)
                .send()
                .await
                .map_err(|e| format!("Error leyendo nebula_profiles: {e}"))?;
            get_status = fb2_resp.status();
            get_body = fb2_resp.text().await.unwrap_or_default();
        }
    }
    if !get_status.is_success() {
        return Err(parse_supabase_error(get_status, &get_body));
    }

    let rows: Vec<NebulaProfileRow> = serde_json::from_str(&get_body)
        .map_err(|e| format!("JSON inválido en nebula_profiles: {e}"))?;
    if let Some(mut existing) = rows.into_iter().next() {
        if !existing.offline_uuid.trim().is_empty() {
            existing.skin_model = normalize_skin_model(&existing.skin_model);
            return Ok(existing);
        }
    }

    // 2. Crear perfil por única vez con offline_uuid determinista y persistente.
    let clean_name = validate_nebula_username(preferred_username)
        .unwrap_or_else(|_| "NebulaUser".to_string());
    let stable_uuid = compute_stable_offline_uuid_dashed(&clean_name);
    let payload_with_model = json!({
        "id": user_id,
        "user_id": user_id,
        "username": clean_name,
        "offline_uuid": stable_uuid,
        "active_skin_url": serde_json::Value::Null,
        "skin_model": "classic",
    });

    let post_resp = client
        .post(format!("{base}/rest/v1/nebula_profiles"))
        .header("apikey", &key)
        .bearer_auth(access_token)
        .header("Content-Type", "application/json")
        .header("Prefer", "return=representation")
        .json(&payload_with_model)
        .send()
        .await
        .map_err(|e| format!("Error creando perfil en nebula_profiles: {e}"))?;
    let mut post_status = post_resp.status();
    let mut post_body = post_resp.text().await.unwrap_or_default();
    if is_missing_optional_profile_col_error(post_status, &post_body) {
        let payload_legacy = json!({
            "id": user_id,
            "user_id": user_id,
            "username": clean_name,
            "offline_uuid": stable_uuid,
            "active_skin_url": serde_json::Value::Null,
        });
        let fb_resp = client
            .post(format!("{base}/rest/v1/nebula_profiles"))
            .header("apikey", &key)
            .bearer_auth(access_token)
            .header("Content-Type", "application/json")
            .header("Prefer", "return=representation")
            .json(&payload_legacy)
            .send()
            .await
            .map_err(|e| format!("Error creando perfil en nebula_profiles: {e}"))?;
        post_status = fb_resp.status();
        post_body = fb_resp.text().await.unwrap_or_default();
    }
    if !post_status.is_success() {
        return Err(parse_supabase_error(post_status, &post_body));
    }
    let created: Vec<NebulaProfileRow> = serde_json::from_str(&post_body)
        .map_err(|e| format!("Respuesta inválida al crear perfil: {e}"))?;
    created
        .into_iter()
        .next()
        .map(|mut row| {
            row.skin_model = normalize_skin_model(&row.skin_model);
            row
        })
        .ok_or_else(|| "Supabase no devolvió la fila creada en nebula_profiles.".to_string())
}

pub async fn signup_nebula_account_with_config(
    base_url: &str,
    publishable_key: &str,
    data_dir: &Path,
    email: &str,
    password: &str,
    username: &str,
) -> Result<NebulaAuthResponse, String> {
    let base = validate_supabase_url(base_url)?;
    let key = validate_publishable_key(publishable_key)?;
    let clean_email = validate_email(email)?;
    let clean_username = validate_nebula_username(username)?;
    if password.len() < 6 {
        return Err("La contraseña debe tener al menos 6 caracteres.".to_string());
    }

    let client = build_http_client()?;
    let resp = client
        .post(format!("{base}/auth/v1/signup"))
        .header("apikey", &key)
        .header("Content-Type", "application/json")
        .json(&json!({
            "email": clean_email,
            "password": password,
            "data": { "username": clean_username }
        }))
        .send()
        .await
        .map_err(|e| format!("Error registrando Nebula Account: {e}"))?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(parse_supabase_error(status, &body));
    }

    // Si Supabase tiene mailer_autoconfirm=false, devuelve user sin access_token.
    let val: serde_json::Value = serde_json::from_str(&body)
        .map_err(|e| format!("Respuesta inválida de Supabase signup: {e}"))?;
    if val.get("access_token").and_then(|v| v.as_str()).is_none() {
        return Ok(NebulaAuthResponse {
            needs_email_confirmation: true,
            message: format!(
                "Cuenta registrada para {clean_email}. Revisa tu correo para confirmarla y luego inicia sesión."
            ),
            account: None,
            snapshot: build_accounts_snapshot(data_dir),
        });
    }

    let session: SupabaseAuthSession = serde_json::from_value(val)
        .map_err(|e| format!("Sesión de registro inválida: {e}"))?;
    finish_nebula_session(&base, &key, data_dir, session, Some(&clean_username)).await
}

pub async fn login_nebula_account_with_config(
    base_url: &str,
    publishable_key: &str,
    data_dir: &Path,
    email: &str,
    password: &str,
) -> Result<NebulaAuthResponse, String> {
    let base = validate_supabase_url(base_url)?;
    let key = validate_publishable_key(publishable_key)?;
    let clean_email = validate_email(email)?;
    if password.is_empty() {
        return Err("Introduce tu contraseña.".to_string());
    }

    let client = build_http_client()?;
    let resp = client
        .post(format!("{base}/auth/v1/token?grant_type=password"))
        .header("apikey", &key)
        .header("Content-Type", "application/json")
        .json(&json!({
            "email": clean_email,
            "password": password,
        }))
        .send()
        .await
        .map_err(|e| format!("Error iniciando sesión en Nebula Account: {e}"))?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(parse_supabase_error(status, &body));
    }
    let session: SupabaseAuthSession = serde_json::from_str(&body)
        .map_err(|e| format!("Respuesta de login Supabase inválida: {e}"))?;
    finish_nebula_session(&base, &key, data_dir, session, None).await
}

async fn finish_nebula_session(
    base_url: &str,
    publishable_key: &str,
    data_dir: &Path,
    session: SupabaseAuthSession,
    username_override: Option<&str>,
) -> Result<NebulaAuthResponse, String> {
    let derived_name = username_override
        .map(|s| s.to_string())
        .or_else(|| {
            session
                .user
                .user_metadata
                .as_ref()
                .and_then(|m| m.get("username"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
        })
        .or_else(|| {
            session
                .user
                .email
                .as_deref()
                .and_then(|e| e.split('@').next())
                .map(|s| {
                    let clean: String = s
                        .chars()
                        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
                        .take(16)
                        .collect();
                    if clean.len() >= 3 { clean } else { "NebulaUser".to_string() }
                })
        })
        .unwrap_or_else(|| "NebulaUser".to_string());

    let profile = ensure_nebula_profile_with_config(
        base_url,
        publishable_key,
        &session.access_token,
        &session.user.id,
        &derived_name,
    )
    .await?;
    let _ = save_nebula_skin_model(data_dir, &account_id_for_user(&profile.user_id), &profile.skin_model);

    let secret = NebulaSessionSecret {
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_at_epoch_ms: now_ms().saturating_add(session.expires_in.max(60) * 1000),
        user_id: session.user.id,
        email: session.user.email.unwrap_or_default(),
    };
    let vault_file = save_nebula_secret(data_dir, &secret.user_id, &secret)?;
    let meta = save_nebula_account_meta(data_dir, &profile, &vault_file)?;
    Ok(NebulaAuthResponse {
        needs_email_confirmation: false,
        message: format!("Sesión Nebula iniciada como {}.", meta.username),
        account: Some(meta),
        snapshot: build_accounts_snapshot(data_dir),
    })
}

#[derive(Debug, Clone)]
pub struct NebulaRefreshError {
    pub permanent: bool,
    pub message: String,
}

pub async fn refresh_nebula_session_classified(
    base_url: &str,
    publishable_key: &str,
    data_dir: &Path,
    account_id: &str,
) -> Result<(NebulaSessionSecret, StoredAccountMeta), NebulaRefreshError> {
    let base = validate_supabase_url(base_url).map_err(|message| NebulaRefreshError {
        permanent: false,
        message,
    })?;
    let key = validate_publishable_key(publishable_key).map_err(|message| NebulaRefreshError {
        permanent: false,
        message,
    })?;
    let store = load_accounts_store(data_dir);
    let meta = store
        .accounts
        .into_iter()
        .find(|a| a.id == account_id && a.account_type == SavedAccountType::Nebula)
        .ok_or_else(|| NebulaRefreshError {
            permanent: true,
            message: "No se encontró la cuenta Nebula seleccionada.".to_string(),
        })?;
    let vault_file = meta
        .vault_file
        .clone()
        .ok_or_else(|| NebulaRefreshError {
            permanent: true,
            message: "La cuenta Nebula no tiene sesión guardada.".to_string(),
        })?;
    let secret = load_nebula_secret(data_dir, &vault_file).map_err(|message| {
        let missing = message.contains("Vuelve a iniciar sesión")
            || message.contains("Sesión no válida")
            || message.contains("descifrar");
        NebulaRefreshError {
            permanent: missing,
            message,
        }
    })?;

    // Si aún le quedan > 60 s de vida, reutilizar access_token cifrado
    if secret.expires_at_epoch_ms > now_ms().saturating_add(60_000) {
        return Ok((secret, meta));
    }

    let client = build_http_client().map_err(|message| NebulaRefreshError {
        permanent: false,
        message,
    })?;
    let resp = client
        .post(format!("{base}/auth/v1/token?grant_type=refresh_token"))
        .header("apikey", &key)
        .header("Content-Type", "application/json")
        .json(&json!({ "refresh_token": secret.refresh_token }))
        .send()
        .await
        .map_err(|_| NebulaRefreshError {
            permanent: false,
            message: "No se pudo conectar con Nebula para renovar tu sesión.".to_string(),
        })?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(NebulaRefreshError {
            permanent: crate::core::vault::is_permanent_auth_http_error(status, &body),
            message: parse_supabase_error(status, &body),
        });
    }
    let refreshed: SupabaseAuthSession =
        serde_json::from_str(&body).map_err(|_| NebulaRefreshError {
            permanent: false,
            message: "Respuesta temporalmente inválida al renovar sesión Nebula.".to_string(),
        })?;
    let new_secret = NebulaSessionSecret {
        access_token: refreshed.access_token,
        refresh_token: refreshed.refresh_token,
        expires_at_epoch_ms: now_ms().saturating_add(refreshed.expires_in.max(60) * 1000),
        user_id: refreshed.user.id,
        email: refreshed.user.email.unwrap_or(secret.email),
    };
    save_nebula_secret(data_dir, &new_secret.user_id, &new_secret).map_err(|message| {
        NebulaRefreshError {
            permanent: false,
            message,
        }
    })?;
    Ok((new_secret, meta))
}

pub async fn refresh_nebula_session_if_needed(
    base_url: &str,
    publishable_key: &str,
    data_dir: &Path,
    account_id: &str,
) -> Result<(NebulaSessionSecret, StoredAccountMeta), String> {
    refresh_nebula_session_classified(base_url, publishable_key, data_dir, account_id)
        .await
        .map_err(|e| e.message)
}

pub async fn restore_nebula_session_default(
    data_dir: &Path,
    account_id: &str,
) -> Result<StoredAccountMeta, NebulaRefreshError> {
    let (_, meta) =
        refresh_nebula_session_classified(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, data_dir, account_id)
            .await?;
    Ok(meta)
}

pub async fn upload_nebula_skin_with_config(
    base_url: &str,
    publishable_key: &str,
    data_dir: &Path,
    account_id: &str,
    png_bytes: &[u8],
    skin_model: &str,
) -> Result<StoredAccountMeta, String> {
    let base = validate_supabase_url(base_url)?;
    let key = validate_publishable_key(publishable_key)?;
    validate_skin_png_bytes(png_bytes)?;
    let normalized_model = normalize_skin_model(skin_model);

    let (secret, mut meta) =
        refresh_nebula_session_if_needed(&base, &key, data_dir, account_id).await?;
    let upload_url = format!(
        "{base}/storage/v1/object/{NEBULA_SKINS_BUCKET}/{}/skin.png",
        secret.user_id
    );

    let client = build_http_client()?;
    let up_resp = client
        .post(&upload_url)
        .header("apikey", &key)
        .bearer_auth(&secret.access_token)
        .header("Content-Type", "image/png")
        .header("x-upsert", "true")
        .body(png_bytes.to_vec())
        .send()
        .await
        .map_err(|e| format!("Error subiendo skin a Supabase Storage: {e}"))?;
    let up_status = up_resp.status();
    let up_body = up_resp.text().await.unwrap_or_default();
    if !up_status.is_success() {
        return Err(parse_supabase_error(up_status, &up_body));
    }

    let skin_url = public_skin_url(&base, &secret.user_id);
    let patch_url = format!("{base}/rest/v1/nebula_profiles?user_id=eq.{}", secret.user_id);
    let patch_resp = client
        .patch(&patch_url)
        .header("apikey", &key)
        .bearer_auth(&secret.access_token)
        .header("Content-Type", "application/json")
        .header("Prefer", "return=representation")
        .json(&json!({ "active_skin_url": skin_url, "skin_model": normalized_model }))
        .send()
        .await
        .map_err(|e| format!("Error actualizando active_skin_url: {e}"))?;
    let mut patch_status = patch_resp.status();
    let mut patch_body = patch_resp.text().await.unwrap_or_default();
    if is_missing_optional_profile_col_error(patch_status, &patch_body) {
        let fb_resp = client
            .patch(&patch_url)
            .header("apikey", &key)
            .bearer_auth(&secret.access_token)
            .header("Content-Type", "application/json")
            .header("Prefer", "return=representation")
            .json(&json!({ "active_skin_url": skin_url }))
            .send()
            .await
            .map_err(|e| format!("Error actualizando active_skin_url: {e}"))?;
        patch_status = fb_resp.status();
        patch_body = fb_resp.text().await.unwrap_or_default();
    }
    if !patch_status.is_success() {
        return Err(parse_supabase_error(patch_status, &patch_body));
    }

    save_nebula_skin_model(data_dir, &meta.id, &normalized_model)?;
    meta.skin_url = Some(skin_url);
    meta.updated_at_epoch_ms = now_ms();
    let mut store = load_accounts_store(data_dir);
    store.accounts.retain(|a| a.id != meta.id);
    store.accounts.push(meta.clone());
    save_accounts_store(data_dir, &store)?;
    Ok(meta)
}

pub fn build_microsoft_link_supabase_payload(
    mc_uuid: &str,
    mc_username: &str,
    verified: bool,
) -> Result<serde_json::Value, String> {
    if verified {
        let clean_uuid = format_uuid_with_dashes(mc_uuid);
        let clean_name = mc_username.trim();
        if clean_uuid.trim().is_empty() || clean_name.is_empty() {
            return Err("Faltan UUID o nombre de Minecraft para vincular.".to_string());
        }
        Ok(json!({
            "linked_mc_uuid": clean_uuid,
            "linked_mc_username": clean_name,
            "linked_mc_verified": true,
        }))
    } else {
        Ok(json!({
            "linked_mc_uuid": serde_json::Value::Null,
            "linked_mc_username": serde_json::Value::Null,
            "linked_mc_verified": false,
        }))
    }
}

async fn patch_microsoft_link_metadata(
    base_url: &str,
    publishable_key: &str,
    data_dir: &Path,
    nebula_account_id: &str,
    payload: &serde_json::Value,
) -> (bool, Option<String>) {
    let base = match validate_supabase_url(base_url) {
        Ok(v) => v,
        Err(e) => return (false, Some(e)),
    };
    let key = match validate_publishable_key(publishable_key) {
        Ok(v) => v,
        Err(e) => return (false, Some(e)),
    };
    let (secret, _) = match refresh_nebula_session_if_needed(&base, &key, data_dir, nebula_account_id).await {
        Ok(pair) => pair,
        Err(_) => {
            return (
                false,
                Some("Vinculación guardada localmente; inicia sesión con red para sincronizarla con la nube.".to_string()),
            )
        }
    };
    let client = match build_http_client() {
        Ok(c) => c,
        Err(_) => return (false, Some("Vinculación guardada localmente.".to_string())),
    };
    let url = format!("{base}/rest/v1/nebula_profiles?user_id=eq.{}", secret.user_id);
    let resp = match client
        .patch(&url)
        .header("apikey", &key)
        .bearer_auth(&secret.access_token)
        .header("Content-Type", "application/json")
        .header("Prefer", "return=minimal")
        .json(payload)
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => {
            return (
                false,
                Some("Vinculación guardada localmente; sin conexión para sincronizar ahora.".to_string()),
            )
        }
    };
    let status = resp.status();
    if status.is_success() {
        return (true, None);
    }
    let body = resp.text().await.unwrap_or_default();
    if is_missing_optional_profile_col_error(status, &body) {
        return (
            false,
            Some("Vinculación guardada en este equipo. Las columnas de nube aún no están migradas.".to_string()),
        );
    }
    (
        false,
        Some("Vinculación guardada localmente; no se pudo sincronizar con Supabase ahora.".to_string()),
    )
}

pub async fn link_microsoft_to_nebula_account_with_config(
    base_url: &str,
    publishable_key: &str,
    data_dir: &Path,
    nebula_account_id: &str,
    ms_account_id: &str,
) -> Result<MicrosoftLinkResult, String> {
    let mut store = load_accounts_store(data_dir);
    let nebula_idx = store
        .accounts
        .iter()
        .position(|a| a.id == nebula_account_id && a.account_type == SavedAccountType::Nebula)
        .ok_or_else(|| "La cuenta Nebula seleccionada no existe.".to_string())?;
    let ms_meta = store
        .accounts
        .iter()
        .find(|a| a.id == ms_account_id && a.account_type == SavedAccountType::Microsoft)
        .cloned()
        .ok_or_else(|| "La cuenta Microsoft seleccionada no existe en este equipo.".to_string())?;

    if !ms_meta.owns_minecraft || ms_meta.needs_reauth {
        return Err(
            "La cuenta Microsoft debe tener una licencia verificada de Minecraft en este equipo."
                .to_string(),
        );
    }
    let vault_file = ms_meta.vault_file.as_deref().ok_or_else(|| {
        "La cuenta Microsoft no tiene sesión verificada en la bóveda local.".to_string()
    })?;
    let ms_secret = crate::core::vault::load_account_secret(data_dir, vault_file).map_err(|_| {
        "No se pudo comprobar la sesión local de Microsoft en la bóveda segura.".to_string()
    })?;
    if ms_secret.ms_refresh_token.trim().is_empty() {
        return Err(
            "La cuenta Microsoft requiere iniciar sesión una vez en este equipo para vincularla."
                .to_string(),
        );
    }
    drop(ms_secret);

    let clean_uuid = format_uuid_with_dashes(&ms_meta.uuid);
    let clean_username = ms_meta.username.trim().to_string();
    let payload = build_microsoft_link_supabase_payload(&clean_uuid, &clean_username, true)?;

    store.accounts[nebula_idx].linked_mc_uuid = Some(clean_uuid);
    store.accounts[nebula_idx].linked_mc_username = Some(clean_username);
    store.accounts[nebula_idx].linked_mc_verified = true;
    store.accounts[nebula_idx].updated_at_epoch_ms = now_ms();
    let updated_account = store.accounts[nebula_idx].clone();
    save_accounts_store(data_dir, &store)?;

    let (cloud_synced, notice) = patch_microsoft_link_metadata(
        base_url,
        publishable_key,
        data_dir,
        nebula_account_id,
        &payload,
    )
    .await;

    Ok(MicrosoftLinkResult {
        account: updated_account,
        cloud_synced,
        notice,
    })
}

pub async fn unlink_microsoft_from_nebula_account_with_config(
    base_url: &str,
    publishable_key: &str,
    data_dir: &Path,
    nebula_account_id: &str,
) -> Result<MicrosoftLinkResult, String> {
    let mut store = load_accounts_store(data_dir);
    let nebula_idx = store
        .accounts
        .iter()
        .position(|a| a.id == nebula_account_id && a.account_type == SavedAccountType::Nebula)
        .ok_or_else(|| "La cuenta Nebula seleccionada no existe.".to_string())?;

    let payload = build_microsoft_link_supabase_payload("", "", false)?;
    store.accounts[nebula_idx].linked_mc_uuid = None;
    store.accounts[nebula_idx].linked_mc_username = None;
    store.accounts[nebula_idx].linked_mc_verified = false;
    store.accounts[nebula_idx].updated_at_epoch_ms = now_ms();
    let updated_account = store.accounts[nebula_idx].clone();
    save_accounts_store(data_dir, &store)?;

    let (cloud_synced, notice) = patch_microsoft_link_metadata(
        base_url,
        publishable_key,
        data_dir,
        nebula_account_id,
        &payload,
    )
    .await;

    Ok(MicrosoftLinkResult {
        account: updated_account,
        cloud_synced,
        notice,
    })
}

pub async fn link_microsoft_to_nebula_account(
    data_dir: &Path,
    nebula_account_id: &str,
    ms_account_id: &str,
) -> Result<MicrosoftLinkResult, String> {
    link_microsoft_to_nebula_account_with_config(
        SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY,
        data_dir,
        nebula_account_id,
        ms_account_id,
    )
    .await
}

pub async fn unlink_microsoft_from_nebula_account(
    data_dir: &Path,
    nebula_account_id: &str,
) -> Result<MicrosoftLinkResult, String> {
    unlink_microsoft_from_nebula_account_with_config(
        SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY,
        data_dir,
        nebula_account_id,
    )
    .await
}

pub async fn resolve_nebula_launch_profile_with_offline(
    data_dir: &Path,
    account_id: &str,
    force_offline: bool,
) -> Result<NebulaProfileRow, String> {
    let store = load_accounts_store(data_dir);
    let cached = store
        .accounts
        .iter()
        .find(|a| a.id == account_id && a.account_type == SavedAccountType::Nebula)
        .cloned()
        .ok_or_else(|| "La cuenta Nebula seleccionada ya no existe.".to_string())?;
    let cached_model = load_nebula_skin_model(data_dir, account_id);

    if !force_offline {
        if let Ok((secret, _)) =
            refresh_nebula_session_if_needed(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, data_dir, account_id)
                .await
        {
            if let Ok(mut profile) = ensure_nebula_profile_with_config(
                SUPABASE_URL,
                SUPABASE_PUBLISHABLE_KEY,
                &secret.access_token,
                &secret.user_id,
                &cached.username,
            )
            .await
            {
                if profile.skin_model == "classic" && cached_model == "slim" {
                    profile.skin_model = cached_model;
                } else {
                    let _ = save_nebula_skin_model(data_dir, account_id, &profile.skin_model);
                }
                if !profile.linked_mc_verified && profile.linked_mc_uuid.is_none() {
                    profile.linked_mc_uuid = cached.linked_mc_uuid.clone();
                    profile.linked_mc_username = cached.linked_mc_username.clone();
                    profile.linked_mc_verified = cached.linked_mc_verified;
                }
                if let Some(vf) = cached.vault_file.as_deref() {
                    let _ = save_nebula_account_meta(data_dir, &profile, vf);
                }
                return Ok(profile);
            }
        }
    }

    Ok(NebulaProfileRow {
        id: None,
        user_id: cached
            .id
            .strip_prefix("nebula-")
            .unwrap_or(&cached.id)
            .to_string(),
        username: cached.username,
        offline_uuid: cached.uuid,
        active_skin_url: cached.skin_url,
        skin_model: cached_model,
        linked_mc_uuid: cached.linked_mc_uuid,
        linked_mc_username: cached.linked_mc_username,
        linked_mc_verified: cached.linked_mc_verified,
    })
}

pub async fn resolve_nebula_launch_profile(
    data_dir: &Path,
    account_id: &str,
) -> Result<NebulaProfileRow, String> {
    resolve_nebula_launch_profile_with_offline(data_dir, account_id, false).await
}

/// Public wrappers usando las constantes de proyecto (solo publishable key).
pub async fn signup_nebula_account(
    data_dir: &Path,
    email: &str,
    password: &str,
    username: &str,
) -> Result<NebulaAuthResponse, String> {
    signup_nebula_account_with_config(
        SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY,
        data_dir,
        email,
        password,
        username,
    )
    .await
}

pub async fn login_nebula_account(
    data_dir: &Path,
    email: &str,
    password: &str,
) -> Result<NebulaAuthResponse, String> {
    login_nebula_account_with_config(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, data_dir, email, password)
        .await
}

pub async fn upload_nebula_skin(
    data_dir: &Path,
    account_id: &str,
    png_bytes: &[u8],
    skin_model: &str,
) -> Result<StoredAccountMeta, String> {
    upload_nebula_skin_with_config(
        SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY,
        data_dir,
        account_id,
        png_bytes,
        skin_model,
    )
    .await
}

pub const PASSWORD_RESET_REDIRECT_URL: &str = "https://nebuladevstudios.com/reset-password.html";

pub async fn request_nebula_password_reset_with_config(
    base_url: &str,
    publishable_key: &str,
    email: &str,
) -> Result<String, String> {
    let base = validate_supabase_url(base_url)?;
    let key = validate_publishable_key(publishable_key)?;
    let clean_email = validate_email(email)?;
    let client = build_http_client()?;
    let mut recover_url = url::Url::parse(&format!("{base}/auth/v1/recover"))
        .map_err(|e| format!("URL de recuperación inválida: {e}"))?;
    recover_url
        .query_pairs_mut()
        .append_pair("redirect_to", PASSWORD_RESET_REDIRECT_URL);
    let resp = client
        .post(recover_url)
        .header("apikey", &key)
        .header("Content-Type", "application/json")
        .json(&json!({ "email": clean_email }))
        .send()
        .await
        .map_err(|e| format!("Error solicitando restablecimiento de contraseña: {e}"))?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(parse_supabase_error(status, &body));
    }
    Ok(format!(
        "Si {clean_email} está registrado, enviamos un enlace para restablecer la contraseña."
    ))
}

pub async fn resend_nebula_verification_with_config(
    base_url: &str,
    publishable_key: &str,
    email: &str,
) -> Result<String, String> {
    let base = validate_supabase_url(base_url)?;
    let key = validate_publishable_key(publishable_key)?;
    let clean_email = validate_email(email)?;
    let client = build_http_client()?;
    let resp = client
        .post(format!("{base}/auth/v1/resend"))
        .header("apikey", &key)
        .header("Content-Type", "application/json")
        .json(&json!({ "type": "signup", "email": clean_email }))
        .send()
        .await
        .map_err(|e| format!("Error reenviando email de verificación: {e}"))?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(parse_supabase_error(status, &body));
    }
    Ok(format!(
        "Correo de verificación reenviado a {clean_email} (si la cuenta existe y sigue pendiente)."
    ))
}

pub async fn request_nebula_password_reset(email: &str) -> Result<String, String> {
    request_nebula_password_reset_with_config(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, email).await
}

pub fn validate_otp_code(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.len() != 6 || !trimmed.chars().all(|c| c.is_ascii_digit()) {
        return Err("Escribe un código numérico de 6 dígitos.".to_string());
    }
    Ok(trimmed.to_string())
}

pub async fn verify_nebula_email_otp_with_config(
    base_url: &str,
    publishable_key: &str,
    email: &str,
    otp_code: &str,
) -> Result<String, String> {
    let base = validate_supabase_url(base_url)?;
    let key = validate_publishable_key(publishable_key)?;
    let clean_email = validate_email(email)?;
    let token = validate_otp_code(otp_code)?;
    let client = build_http_client()?;

    // Nunca imprimimos ni registramos el token OTP.
    for verify_type in ["signup", "email"] {
        let resp = client
            .post(format!("{base}/auth/v1/verify"))
            .header("apikey", &key)
            .header("Content-Type", "application/json")
            .json(&json!({
                "email": clean_email,
                "token": token,
                "type": verify_type,
            }))
            .send()
            .await
            .map_err(|_| "No se pudo conectar para verificar el código.".to_string())?;
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        if status.is_success() {
            return Ok("Correo verificado. Ya puedes iniciar sesión con tu cuenta Nebula.".to_string());
        }
        if verify_type == "email" {
            return Err(parse_supabase_error(status, &body));
        }
    }
    Err("No se pudo verificar el código.".to_string())
}

pub async fn verify_nebula_email_otp(email: &str, otp_code: &str) -> Result<String, String> {
    verify_nebula_email_otp_with_config(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, email, otp_code).await
}

pub async fn resend_nebula_verification(email: &str) -> Result<String, String> {
    resend_nebula_verification_with_config(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, email).await
}

pub async fn update_nebula_username_with_config(
    base_url: &str,
    publishable_key: &str,
    data_dir: &Path,
    account_id: &str,
    new_username: &str,
) -> Result<StoredAccountMeta, String> {
    let base = validate_supabase_url(base_url)?;
    let key = validate_publishable_key(publishable_key)?;
    let clean_name = validate_nebula_username(new_username)?;
    let (secret, mut meta) =
        refresh_nebula_session_if_needed(&base, &key, data_dir, account_id).await?;

    let client = build_http_client()?;
    let patch_url = format!("{base}/rest/v1/nebula_profiles?user_id=eq.{}", secret.user_id);
    let resp = client
        .patch(&patch_url)
        .header("apikey", &key)
        .bearer_auth(&secret.access_token)
        .header("Content-Type", "application/json")
        .header("Prefer", "return=representation")
        .json(&json!({ "username": clean_name }))
        .send()
        .await
        .map_err(|e| format!("Error actualizando username en nebula_profiles: {e}"))?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(parse_supabase_error(status, &body));
    }

    // Mantiene intacto el offline_uuid existente en nebula_profiles y accounts.json.
    meta.username = clean_name;
    meta.updated_at_epoch_ms = now_ms();
    let mut store = load_accounts_store(data_dir);
    store.accounts.retain(|a| a.id != meta.id);
    store.accounts.push(meta.clone());
    save_accounts_store(data_dir, &store)?;
    Ok(meta)
}

pub async fn update_nebula_username(
    data_dir: &Path,
    account_id: &str,
    new_username: &str,
) -> Result<StoredAccountMeta, String> {
    update_nebula_username_with_config(
        SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY,
        data_dir,
        account_id,
        new_username,
    )
    .await
}

/// Obtiene la sesión Nebula vigente desde el vault DPAPI (renovando si falta < 60 s)
/// para inicializar @supabase/supabase-js en memoria (solo para Social en tiempo real).
pub async fn get_nebula_frontend_session(
    data_dir: &Path,
    account_id: &str,
) -> Result<NebulaFrontendSession, String> {
    let (secret, meta) =
        refresh_nebula_session_if_needed(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, data_dir, account_id)
            .await?;
    Ok(NebulaFrontendSession {
        supabase_url: SUPABASE_URL.to_string(),
        publishable_key: SUPABASE_PUBLISHABLE_KEY.to_string(),
        access_token: secret.access_token,
        refresh_token: secret.refresh_token,
        expires_at_epoch_ms: secret.expires_at_epoch_ms,
        user_id: secret.user_id,
        username: meta.username,
    })
}

/// Localiza `nebula-skin-agent.jar` (bundled en resources) y lo copia a `<data_dir>/nebula-skin-agent.jar`.
pub fn ensure_skin_agent_jar(data_dir: &Path, resource_dir: Option<&Path>) -> Result<PathBuf, String> {
    let dest = data_dir.join("nebula-skin-agent.jar");
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(rd) = resource_dir {
        candidates.push(rd.join("resources").join("nebula-skin-agent.jar"));
        candidates.push(rd.join("nebula-skin-agent.jar"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            candidates.push(parent.join("resources").join("nebula-skin-agent.jar"));
            candidates.push(parent.join("nebula-skin-agent.jar"));
        }
    }
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("nebula-skin-agent.jar"));

    if let Some(src) = candidates.into_iter().find(|p| p.is_file()) {
        fs::create_dir_all(data_dir)
            .map_err(|e| format!("Error creando directorio para skin agent: {e}"))?;
        let need_copy = match (fs::metadata(&src), fs::metadata(&dest)) {
            (Ok(sm), Ok(dm)) => sm.len() != dm.len(),
            (Ok(_), Err(_)) => true,
            _ => false,
        };
        if need_copy {
            fs::copy(&src, &dest)
                .map_err(|e| format!("Error copiando nebula-skin-agent.jar: {e}"))?;
        }
        return Ok(dest);
    }

    if dest.is_file() {
        return Ok(dest);
    }

    Err("No se encontró nebula-skin-agent.jar en los recursos del launcher.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::vault::delete_account_secret;
    #[cfg(windows)]
    use crate::core::vault::vault_dir_path;
    use crate::core::zip_extract::crc32_ieee;
    use flate2::write::ZlibEncoder;
    use flate2::Compression;
    use std::io::Write;

    fn unique_tmp(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("nebula_sb_{name}_{nanos}"))
    }

    fn make_64x64_png() -> Vec<u8> {
        let mut png = Vec::from(b"\x89PNG\r\n\x1a\n".as_slice());
        let chunk = |ctype: &[u8; 4], data: &[u8], out: &mut Vec<u8>| {
            out.extend_from_slice(&(data.len() as u32).to_be_bytes());
            out.extend_from_slice(ctype);
            out.extend_from_slice(data);
            let mut crc_buf = Vec::with_capacity(4 + data.len());
            crc_buf.extend_from_slice(ctype);
            crc_buf.extend_from_slice(data);
            out.extend_from_slice(&crc32_ieee(&crc_buf).to_be_bytes());
        };
        let mut ihdr = Vec::with_capacity(13);
        ihdr.extend_from_slice(&64u32.to_be_bytes());
        ihdr.extend_from_slice(&64u32.to_be_bytes());
        ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
        chunk(b"IHDR", &ihdr, &mut png);

        let mut scan = Vec::with_capacity((64 * 4 + 1) * 64);
        for _ in 0..64 {
            scan.push(0);
            scan.extend_from_slice(&[120, 80, 240, 255].repeat(64));
        }
        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&scan).unwrap();
        chunk(b"IDAT", &enc.finish().unwrap(), &mut png);
        chunk(b"IEND", &[], &mut png);
        png
    }

    #[test]
    fn rejects_non_publishable_supabase_keys() {
        assert!(validate_publishable_key(SUPABASE_PUBLISHABLE_KEY).is_ok());
        assert!(validate_publishable_key("").is_err());
        assert!(validate_publishable_key("sb_secret_1234567890abcdef1234567890").is_err());
        assert!(validate_publishable_key("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.service_role").is_err());
        assert!(validate_publishable_key("random_key_value_123456789").is_err());
        assert!(validate_supabase_url("http://insecure.supabase.co").is_err());
        assert!(validate_supabase_url(SUPABASE_URL).is_ok());
        assert_eq!(
            PASSWORD_RESET_REDIRECT_URL,
            "https://nebuladevstudios.com/reset-password.html"
        );
    }

    #[test]
    #[cfg_attr(target_os = "linux", ignore = "Requires an isolated desktop keyring")]
    fn nebula_session_never_writes_plaintext_tokens() {
        let dir = unique_tmp("dpapi");
        let secret = NebulaSessionSecret {
            access_token: "NEBULA_ACCESS_TOKEN_SECRET_XYZ".to_string(),
            refresh_token: "NEBULA_REFRESH_TOKEN_SECRET_XYZ".to_string(),
            expires_at_epoch_ms: now_ms() + 3_600_000,
            user_id: "user-1234".to_string(),
            email: "test@example.com".to_string(),
        };
        let vf = save_nebula_secret(&dir, "user-1234", &secret).unwrap();
        #[cfg(windows)]
        {
            let raw = fs::read(vault_dir_path(&dir).join(&vf)).unwrap();
            assert!(!String::from_utf8_lossy(&raw).contains("NEBULA_ACCESS_TOKEN_SECRET_XYZ"));
            assert!(!String::from_utf8_lossy(&raw).contains("NEBULA_REFRESH_TOKEN_SECRET_XYZ"));
        }
        #[cfg(target_os = "linux")]
        assert!(!dir.join("vault").exists());

        let loaded = load_nebula_secret(&dir, &vf).unwrap();
        assert_eq!(loaded.access_token, secret.access_token);
        assert_eq!(loaded.refresh_token, secret.refresh_token);
        delete_account_secret(&dir, &vf).unwrap();

        let uuid1 = compute_stable_offline_uuid_dashed("NebulaHero");
        let uuid2 = compute_stable_offline_uuid_dashed("NebulaHero");
        assert_eq!(uuid1, uuid2);
        assert_eq!(uuid1.len(), 36);

        save_nebula_skin_model(&dir, "nebula-user-1234", "slim").unwrap();
        assert_eq!(load_nebula_skin_model(&dir, "nebula-user-1234"), "slim");
        save_nebula_skin_model(&dir, "nebula-user-1234", "invalid").unwrap();
        assert_eq!(load_nebula_skin_model(&dir, "nebula-user-1234"), "classic");

        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    #[cfg_attr(target_os = "linux", ignore = "Requires an isolated desktop keyring")]
    async fn frontend_session_bridge_reads_unexpired_secret() {
        let dir = unique_tmp("fe_session");
        let secret = NebulaSessionSecret {
            access_token: "ACCESS_OK_123".to_string(),
            refresh_token: "REFRESH_OK_456".to_string(),
            expires_at_epoch_ms: now_ms() + 3_600_000,
            user_id: "uid-fe-1".to_string(),
            email: "fe@example.com".to_string(),
        };
        let vf = save_nebula_secret(&dir, "uid-fe-1", &secret).unwrap();
        let profile = NebulaProfileRow {
            id: Some("uid-fe-1".to_string()),
            user_id: "uid-fe-1".to_string(),
            username: "FeTester".to_string(),
            offline_uuid: compute_stable_offline_uuid_dashed("FeTester"),
            active_skin_url: None,
            skin_model: "classic".to_string(),
            linked_mc_uuid: None,
            linked_mc_username: None,
            linked_mc_verified: false,
        };
        let meta = save_nebula_account_meta(&dir, &profile, &vf).unwrap();
        let fe = get_nebula_frontend_session(&dir, &meta.id).await.unwrap();
        assert_eq!(fe.supabase_url, SUPABASE_URL);
        assert_eq!(fe.publishable_key, SUPABASE_PUBLISHABLE_KEY);
        assert_eq!(fe.access_token, "ACCESS_OK_123");
        assert_eq!(fe.refresh_token, "REFRESH_OK_456");
        assert_eq!(fe.user_id, "uid-fe-1");
        assert_eq!(fe.username, "FeTester");
        delete_account_secret(&dir, &vf).unwrap();
        assert!(get_nebula_frontend_session(&dir, "nebula-missing").await.is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    #[ignore = "Prueba real de red contra Supabase Auth, nebula_profiles y Storage"]
    async fn live_supabase_signup_login_uuid_persistence_and_skin_upload() {
        let dir = unique_tmp("live");
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let email = format!("nebula.test.{ts}@gmail.com");
        let pass = "NebulaTest!2026";
        let username = format!("NebTest{}", ts % 10000);

        let signup = signup_nebula_account(&dir, &email, pass, &username).await;
        println!("SUPABASE_SIGNUP={signup:?}");
        let signup_res = signup.expect("signup failed");

        if signup_res.needs_email_confirmation {
            println!("SUPABASE_NOTE=mailer_autoconfirm está desactivado en el proyecto; login/upload en vivo requieren confirmar email.");
            let _ = fs::remove_dir_all(&dir);
            return;
        }

        let acc1 = signup_res.account.expect("missing account after signup");
        let login_res = login_nebula_account(&dir, &email, pass)
            .await
            .expect("login failed");
        let acc2 = login_res.account.expect("missing account after login");
        assert_eq!(acc1.uuid, acc2.uuid, "offline_uuid must stay identical across logins!");

        let png = make_64x64_png();
        let uploaded = upload_nebula_skin(&dir, &acc2.id, &png, "slim")
            .await
            .expect("skin upload failed");
        println!("SUPABASE_SKIN_URL={:?}", uploaded.skin_url);
        assert!(uploaded
            .skin_url
            .as_deref()
            .unwrap_or("")
            .contains(&format!("/{NEBULA_SKINS_BUCKET}/")));
        assert_eq!(load_nebula_skin_model(&dir, &acc2.id), "slim");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn otp_validator_accepts_only_six_digits() {
        assert_eq!(validate_otp_code(" 123456 ").unwrap(), "123456");
        assert!(validate_otp_code("12345").is_err());
        assert!(validate_otp_code("1234567").is_err());
        assert!(validate_otp_code("12ab56").is_err());
        assert!(validate_otp_code("").is_err());
    }

    #[test]
    fn supabase_microsoft_link_payload_never_contains_tokens() {
        let payload = build_microsoft_link_supabase_payload(
            "0123456789abcdef0123456789abcdef",
            "FondueMC",
            true,
        )
        .unwrap();
        let serialized = payload.to_string();
        assert_eq!(
            payload.get("linked_mc_uuid").and_then(|v| v.as_str()),
            Some("01234567-89ab-cdef-0123-456789abcdef")
        );
        assert_eq!(
            payload.get("linked_mc_username").and_then(|v| v.as_str()),
            Some("FondueMC")
        );
        assert_eq!(
            payload.get("linked_mc_verified").and_then(|v| v.as_bool()),
            Some(true)
        );
        for forbidden in [
            "access_token",
            "refresh_token",
            "ms_refresh_token",
            "mc_access_token",
            "xuid",
            "secret",
        ] {
            assert!(
                !serialized.contains(forbidden),
                "Supabase payload must never include secret key: {forbidden}"
            );
        }
    }

    #[tokio::test]
    #[cfg_attr(target_os = "linux", ignore = "Requires an isolated desktop keyring")]
    async fn microsoft_link_requires_local_vault_ownership_and_persists_safely() {
        let dir = unique_tmp("ms_link");
        let neb_secret = NebulaSessionSecret {
            access_token: "NEB_TOK".to_string(),
            refresh_token: "NEB_REF".to_string(),
            expires_at_epoch_ms: 1,
            user_id: "uid-link-1".to_string(),
            email: "link@example.com".to_string(),
        };
        let neb_vf = save_nebula_secret(&dir, "uid-link-1", &neb_secret).unwrap();
        let neb_profile = NebulaProfileRow {
            id: Some("uid-link-1".to_string()),
            user_id: "uid-link-1".to_string(),
            username: "NebulaUser".to_string(),
            offline_uuid: compute_stable_offline_uuid_dashed("NebulaUser"),
            active_skin_url: None,
            skin_model: "classic".to_string(),
            linked_mc_uuid: None,
            linked_mc_username: None,
            linked_mc_verified: false,
        };
        let neb_meta = save_nebula_account_meta(&dir, &neb_profile, &neb_vf).unwrap();

        // Caso 1: cuenta Microsoft marcada con owns_minecraft=true en JSON pero SIN bóveda local real -> rechaza
        let mut store = load_accounts_store(&dir);
        store.accounts.push(StoredAccountMeta {
            id: "ms:fake".to_string(),
            username: "FakeMS".to_string(),
            uuid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".to_string(),
            account_type: SavedAccountType::Microsoft,
            owns_minecraft: true,
            needs_reauth: false,
            skin_url: None,
            vault_file: Some("missing.vault".to_string()),
            linked_mc_uuid: None,
            linked_mc_username: None,
            linked_mc_verified: false,
            updated_at_epoch_ms: 10,
        });
        save_accounts_store(&dir, &store).unwrap();
        assert!(
            link_microsoft_to_nebula_account_with_config(
                "https://127.0.0.1:1",
                SUPABASE_PUBLISHABLE_KEY,
                &dir,
                &neb_meta.id,
                "ms:fake",
            )
            .await
            .is_err()
        );

        // Caso 2: cuenta Microsoft real con secreto válido en bóveda local -> vincula localmente sin tokens
        let ms_vf = crate::core::vault::save_account_secret(
            &dir,
            "ms:real",
            &crate::core::vault::AccountSecretPayload {
                ms_refresh_token: "SECRET_MS_REFRESH_TOKEN".to_string(),
                mc_access_token: "SECRET_MC_ACCESS_TOKEN".to_string(),
                mc_expires_at_epoch_ms: now_ms() + 60_000,
                xuid: "SECRET_XUID".to_string(),
            },
        )
        .unwrap();
        store.accounts.push(StoredAccountMeta {
            id: "ms:real".to_string(),
            username: "RealOwner".to_string(),
            uuid: "0123456789abcdef0123456789abcdef".to_string(),
            account_type: SavedAccountType::Microsoft,
            owns_minecraft: true,
            needs_reauth: false,
            skin_url: None,
            vault_file: Some(ms_vf.clone()),
            linked_mc_uuid: None,
            linked_mc_username: None,
            linked_mc_verified: false,
            updated_at_epoch_ms: 20,
        });
        save_accounts_store(&dir, &store).unwrap();

        let linked = link_microsoft_to_nebula_account_with_config(
            "https://127.0.0.1:1",
            SUPABASE_PUBLISHABLE_KEY,
            &dir,
            &neb_meta.id,
            "ms:real",
        )
        .await
        .expect("verified vault MS account should link");
        assert_eq!(linked.account.linked_mc_username.as_deref(), Some("RealOwner"));
        assert_eq!(
            linked.account.linked_mc_uuid.as_deref(),
            Some("01234567-89ab-cdef-0123-456789abcdef")
        );
        assert!(linked.account.linked_mc_verified);

        let raw_accounts = fs::read_to_string(dir.join("accounts.json")).unwrap();
        assert!(!raw_accounts.contains("SECRET_MS_REFRESH_TOKEN"));
        assert!(!raw_accounts.contains("SECRET_MC_ACCESS_TOKEN"));
        assert!(!raw_accounts.contains("SECRET_XUID"));

        // Desvincular limpia metadatos sin tocar la cuenta MS ni su bóveda
        let unlinked = unlink_microsoft_from_nebula_account_with_config(
            "https://127.0.0.1:1",
            SUPABASE_PUBLISHABLE_KEY,
            &dir,
            &neb_meta.id,
        )
        .await
        .unwrap();
        assert!(!unlinked.account.linked_mc_verified);
        assert!(unlinked.account.linked_mc_uuid.is_none());
        assert!(unlinked.account.linked_mc_username.is_none());

        let _ = delete_account_secret(&dir, &ms_vf);
        let _ = delete_account_secret(&dir, &neb_vf);
        let _ = fs::remove_dir_all(&dir);
    }
}
