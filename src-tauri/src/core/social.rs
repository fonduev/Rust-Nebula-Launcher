use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SocialPresenceStatus {
    Online,
    Playing,
    Away,
    Offline,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SocialFriend {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub status: SocialPresenceStatus,
    pub current_activity: String,
    pub last_seen_label: String,
    pub server_hint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SocialFriendRequest {
    pub id: String,
    pub username: String,
    pub direction: String, // "incoming" | "outgoing"
    pub sent_at_label: String,
    pub mutual_friends: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SocialChatMessage {
    pub id: String,
    pub peer_id: String,
    pub sender: String,
    pub is_self: bool,
    pub content: String,
    pub timestamp_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SocialApiEndpoint {
    pub method: String,
    pub path: String,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SocialApiContract {
    pub base_url: String,
    pub implemented: bool,
    pub note: String,
    pub endpoints: Vec<SocialApiEndpoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SocialSnapshot {
    pub profile_name: String,
    pub self_status: SocialPresenceStatus,
    pub friends: Vec<SocialFriend>,
    pub requests: Vec<SocialFriendRequest>,
    pub messages: Vec<SocialChatMessage>,
    pub contract: SocialApiContract,
}

/// Genera datos de ejemplo estrictamente locales para la UI de Social.
/// No realiza ninguna petición de red ni implementa backend real en la Fase 4B.
pub fn build_mock_social_snapshot(profile_name: &str) -> SocialSnapshot {
    let clean_name = if profile_name.trim().is_empty() {
        "NebulaPlayer"
    } else {
        profile_name.trim()
    };

    SocialSnapshot {
        profile_name: clean_name.to_string(),
        self_status: SocialPresenceStatus::Online,
        friends: vec![
            SocialFriend {
                id: "friend-1".to_string(),
                username: "AstroWolf".to_string(),
                display_name: "AstroWolf".to_string(),
                status: SocialPresenceStatus::Playing,
                current_activity: "Jugando Fabric 1.21.1".to_string(),
                last_seen_label: "Ahora".to_string(),
                server_hint: Some("mc.hypixel.net".to_string()),
            },
            SocialFriend {
                id: "friend-2".to_string(),
                username: "NovaPixel".to_string(),
                display_name: "NovaPixel".to_string(),
                status: SocialPresenceStatus::Online,
                current_activity: "En el menú principal".to_string(),
                last_seen_label: "Ahora".to_string(),
                server_hint: None,
            },
            SocialFriend {
                id: "friend-3".to_string(),
                username: "CometaPvP".to_string(),
                display_name: "CometaPvP".to_string(),
                status: SocialPresenceStatus::Away,
                current_activity: "Ausente hace 14 min".to_string(),
                last_seen_label: "14 min".to_string(),
                server_hint: None,
            },
            SocialFriend {
                id: "friend-4".to_string(),
                username: "OrbitaCraft".to_string(),
                display_name: "OrbitaCraft".to_string(),
                status: SocialPresenceStatus::Offline,
                current_activity: "Última vez ayer".to_string(),
                last_seen_label: "Ayer".to_string(),
                server_hint: None,
            },
        ],
        requests: vec![
            SocialFriendRequest {
                id: "req-1".to_string(),
                username: "StarlightMC".to_string(),
                direction: "incoming".to_string(),
                sent_at_label: "Hace 2 h".to_string(),
                mutual_friends: 3,
            },
            SocialFriendRequest {
                id: "req-2".to_string(),
                username: "OrionBuilder".to_string(),
                direction: "outgoing".to_string(),
                sent_at_label: "Ayer".to_string(),
                mutual_friends: 1,
            },
        ],
        messages: vec![
            SocialChatMessage {
                id: "msg-1".to_string(),
                peer_id: "friend-1".to_string(),
                sender: "AstroWolf".to_string(),
                is_self: false,
                content: "¡Entra a 1.21.1 cuando termines de probar el launcher!".to_string(),
                timestamp_label: "15:40".to_string(),
            },
            SocialChatMessage {
                id: "msg-2".to_string(),
                peer_id: "friend-1".to_string(),
                sender: clean_name.to_string(),
                is_self: true,
                content: "Ya casi, solo reviso la bandeja del sistema.".to_string(),
                timestamp_label: "15:42".to_string(),
            },
            SocialChatMessage {
                id: "msg-3".to_string(),
                peer_id: "friend-2".to_string(),
                sender: "NovaPixel".to_string(),
                is_self: false,
                content: "¿Qué shaders estás usando en Galaxia?".to_string(),
                timestamp_label: "14:15".to_string(),
            },
        ],
        contract: SocialApiContract {
            base_url: "https://api.nebula-launcher.example/v1/social".to_string(),
            implemented: false,
            note: "Contrato de API desacoplado sin backend real en esta fase; todos los datos y acciones son locales de ejemplo.".to_string(),
            endpoints: vec![
                SocialApiEndpoint {
                    method: "GET".to_string(),
                    path: "/friends".to_string(),
                    summary: "Listar amigos y su estado de presencia".to_string(),
                },
                SocialApiEndpoint {
                    method: "POST".to_string(),
                    path: "/requests".to_string(),
                    summary: "Enviar solicitud de amistad por username/UUID".to_string(),
                },
                SocialApiEndpoint {
                    method: "POST".to_string(),
                    path: "/requests/{id}/respond".to_string(),
                    summary: "Aceptar o rechazar una solicitud recibida".to_string(),
                },
                SocialApiEndpoint {
                    method: "PUT".to_string(),
                    path: "/presence".to_string(),
                    summary: "Actualizar estado (online, playing, away, offline)".to_string(),
                },
                SocialApiEndpoint {
                    method: "WS".to_string(),
                    path: "/chat".to_string(),
                    summary: "Canal de mensajería directa en tiempo real".to_string(),
                },
            ],
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn social_contract_compiles_with_mock_data() {
        let snap = build_mock_social_snapshot("FondueETC");
        assert_eq!(snap.profile_name, "FondueETC");
        assert!(!snap.friends.is_empty());
        assert!(!snap.requests.is_empty());
        assert!(!snap.messages.is_empty());
        assert!(!snap.contract.implemented);
        assert!(snap.contract.endpoints.len() >= 4);

        let json = serde_json::to_string(&snap).unwrap();
        let roundtrip: SocialSnapshot = serde_json::from_str(&json).unwrap();
        assert_eq!(roundtrip, snap);
    }
}
