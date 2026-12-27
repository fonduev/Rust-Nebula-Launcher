import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { NebulaFrontendSession, SocialPresenceStatus } from "./tauri";

export interface NebulaSocialProfile {
  user_id: string;
  username: string;
  active_skin_url: string | null;
}

export interface NebulaFriendshipRow {
  id: string;
  user_a: string;
  user_b: string;
  status: "pending" | "accepted" | string;
  requested_by: string;
  created_at: string;
}

export interface NebulaMessageRow {
  id: string;
  from_user: string;
  to_user: string;
  content: string;
  created_at: string;
}

export interface RealSocialFriend {
  friendshipId: string;
  userId: string;
  username: string;
  activeSkinUrl: string | null;
  createdAt: string;
}

export interface RealSocialRequest {
  friendshipId: string;
  peerUserId: string;
  username: string;
  direction: "incoming" | "outgoing";
  createdAt: string;
}

export interface PresencePayload {
  userId: string;
  username: string;
  status: Exclude<SocialPresenceStatus, "offline">;
  activity: string;
}

export function validateFrontendSupabaseConfig(url: string, key: string): void {
  if (!url.startsWith("https://")) {
    throw new Error("URL de Supabase inválida: debe usar https://.");
  }
  if (key.startsWith("sb_secret_") || key.startsWith("eyJ") || !key.startsWith("sb_publishable_")) {
    throw new Error("Key de Supabase rechazada: solo se permite sb_publishable_*.");
  }
}

export function orderFriendshipPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export function buildConversationFilter(uidA: string, uidB: string): string {
  return `and(from_user.eq.${uidA},to_user.eq.${uidB}),and(from_user.eq.${uidB},to_user.eq.${uidA})`;
}

export function formatClockTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function formatRelativeTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return "Ahora";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `Hace ${diffH} h`;
  const diffD = Math.floor(diffH / 24);
  if (diffD === 1) return "Ayer";
  return `Hace ${diffD} d`;
}

export async function createSocialSupabaseClient(
  session: NebulaFrontendSession
): Promise<SupabaseClient> {
  validateFrontendSupabaseConfig(session.supabaseUrl, session.publishableKey);

  const client = createClient(session.supabaseUrl, session.publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    realtime: {
      params: { eventsPerSecond: 10 },
    },
  });

  const { error } = await client.auth.setSession({
    access_token: session.accessToken,
    refresh_token: session.refreshToken,
  });
  if (error) {
    throw new Error(`No se pudo autenticar el cliente Social en memoria: ${error.message}`);
  }
  client.realtime.setAuth(session.accessToken);
  return client;
}

export async function loadSocialRelations(
  client: SupabaseClient,
  myUserId: string
): Promise<{ friends: RealSocialFriend[]; requests: RealSocialRequest[] }> {
  const { data: rows, error } = await client
    .from("nebula_friendships")
    .select("id,user_a,user_b,status,requested_by,created_at")
    .or(`user_a.eq.${myUserId},user_b.eq.${myUserId}`)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(`Error leyendo nebula_friendships: ${error.message}`);
  }

  const friendships = (rows ?? []) as NebulaFriendshipRow[];
  const peerIds = Array.from(
    new Set(
      friendships.map((f) => (f.user_a === myUserId ? f.user_b : f.user_a)).filter(Boolean)
    )
  );

  const profileMap = new Map<string, NebulaSocialProfile>();
  if (peerIds.length > 0) {
    const { data: profiles, error: pErr } = await client
      .from("nebula_profiles")
      .select("user_id,username,active_skin_url")
      .in("user_id", peerIds);
    if (pErr) {
      throw new Error(`Error leyendo perfiles en nebula_profiles: ${pErr.message}`);
    }
    for (const p of (profiles ?? []) as NebulaSocialProfile[]) {
      profileMap.set(p.user_id, p);
    }
  }

  const friends: RealSocialFriend[] = [];
  const requests: RealSocialRequest[] = [];

  for (const f of friendships) {
    const peerUserId = f.user_a === myUserId ? f.user_b : f.user_a;
    const profile = profileMap.get(peerUserId);
    const username = profile?.username || peerUserId.slice(0, 8);
    if (f.status === "accepted") {
      friends.push({
        friendshipId: f.id,
        userId: peerUserId,
        username,
        activeSkinUrl: profile?.active_skin_url ?? null,
        createdAt: f.created_at,
      });
    } else if (f.status === "pending") {
      requests.push({
        friendshipId: f.id,
        peerUserId,
        username,
        direction: f.requested_by === myUserId ? "outgoing" : "incoming",
        createdAt: f.created_at,
      });
    }
  }

  return { friends, requests };
}

export async function sendFriendRequestByUsername(
  client: SupabaseClient,
  myUserId: string,
  targetUsername: string
): Promise<NebulaFriendshipRow> {
  const clean = targetUsername.trim();
  if (clean.length < 3 || clean.length > 16) {
    throw new Error("Introduce un username válido (entre 3 y 16 caracteres).");
  }

  const { data: matches, error: findErr } = await client
    .from("nebula_profiles")
    .select("user_id,username,active_skin_url")
    .ilike("username", clean)
    .limit(5);

  if (findErr) {
    throw new Error(`Error buscando usuario en nebula_profiles: ${findErr.message}`);
  }

  const target = ((matches ?? []) as NebulaSocialProfile[]).find(
    (p) => p.username.toLowerCase() === clean.toLowerCase()
  );
  if (!target) {
    throw new Error(`No existe ninguna Nebula Account con el username "${clean}".`);
  }
  if (target.user_id === myUserId) {
    throw new Error("No puedes enviarte una solicitud de amistad a ti mismo.");
  }

  const [userA, userB] = orderFriendshipPair(myUserId, target.user_id);
  const { data: existing, error: exErr } = await client
    .from("nebula_friendships")
    .select("id,status")
    .eq("user_a", userA)
    .eq("user_b", userB)
    .limit(1);

  if (exErr) {
    throw new Error(`Error comprobando amistad existente: ${exErr.message}`);
  }
  if (existing && existing.length > 0) {
    const st = (existing[0] as { status: string }).status;
    throw new Error(
      st === "accepted"
        ? `${target.username} ya está en tu lista de amigos.`
        : `Ya existe una solicitud pendiente con ${target.username}.`
    );
  }

  const { data: inserted, error: insErr } = await client
    .from("nebula_friendships")
    .insert({
      user_a: userA,
      user_b: userB,
      status: "pending",
      requested_by: myUserId,
    })
    .select("id,user_a,user_b,status,requested_by,created_at")
    .single();

  if (insErr) {
    throw new Error(`No se pudo enviar la solicitud: ${insErr.message}`);
  }
  return inserted as NebulaFriendshipRow;
}

export async function acceptFriendRequest(
  client: SupabaseClient,
  friendshipId: string
): Promise<void> {
  const { error } = await client
    .from("nebula_friendships")
    .update({ status: "accepted" })
    .eq("id", friendshipId);
  if (error) {
    throw new Error(`No se pudo aceptar la solicitud: ${error.message}`);
  }
}

export async function deleteFriendship(
  client: SupabaseClient,
  friendshipId: string
): Promise<void> {
  const { data, error } = await client
    .from("nebula_friendships")
    .delete()
    .eq("id", friendshipId)
    .select("id");
  if (error) {
    throw new Error(`No se pudo eliminar la solicitud/amistad: ${error.message}`);
  }
  if (!data || data.length === 0) {
    throw new Error(
      "Supabase no borró la fila (verifica que exista una política RLS DELETE en nebula_friendships)."
    );
  }
}

export async function loadConversationMessages(
  client: SupabaseClient,
  myUserId: string,
  peerUserId: string
): Promise<NebulaMessageRow[]> {
  const { data, error } = await client
    .from("nebula_messages")
    .select("id,from_user,to_user,content,created_at")
    .or(buildConversationFilter(myUserId, peerUserId))
    .order("created_at", { ascending: true })
    .limit(200);

  if (error) {
    throw new Error(`Error cargando mensajes: ${error.message}`);
  }
  return (data ?? []) as NebulaMessageRow[];
}

export async function sendDirectMessage(
  client: SupabaseClient,
  myUserId: string,
  peerUserId: string,
  content: string
): Promise<NebulaMessageRow> {
  const trimmed = content.trim();
  if (!trimmed) {
    throw new Error("Escribe un mensaje antes de enviar.");
  }
  const { data, error } = await client
    .from("nebula_messages")
    .insert({
      from_user: myUserId,
      to_user: peerUserId,
      content: trimmed,
    })
    .select("id,from_user,to_user,content,created_at")
    .single();

  if (error) {
    throw new Error(`No se pudo enviar el mensaje: ${error.message}`);
  }
  return data as NebulaMessageRow;
}
