import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import {
  Check,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import {
  acceptFriendRequest,
  createSocialSupabaseClient,
  deleteFriendship,
  formatClockTime,
  formatRelativeTime,
  loadConversationMessages,
  loadSocialRelations,
  sendDirectMessage,
  sendFriendRequestByUsername,
  type NebulaMessageRow,
  type PresencePayload,
  type RealSocialFriend,
  type RealSocialRequest,
} from "../../lib/supabaseSocial";
import {
  getNebulaRealtimeSession,
  type SocialPresenceStatus,
  type StoredAccountMeta,
} from "../../lib/tauri";

interface SocialViewProps {
  activeNebulaAccount: StoredAccountMeta | null;
  isGameRunning?: boolean;
  onSwitchAccount?: () => void;
}

const STATUS_META: Record<
  SocialPresenceStatus,
  { label: string; dot: string; badge: string }
> = {
  playing: {
    label: "Jugando",
    dot: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]",
    badge: "border-emerald-400/35 bg-emerald-500/15 text-emerald-200",
  },
  online: {
    label: "En línea",
    dot: "bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.65)]",
    badge: "border-sky-400/35 bg-sky-500/15 text-sky-200",
  },
  away: {
    label: "Ausente",
    dot: "bg-amber-400",
    badge: "border-amber-400/35 bg-amber-500/15 text-amber-200",
  },
  offline: {
    label: "Desconectado",
    dot: "bg-slate-500",
    badge: "border-white/15 bg-white/5 text-slate-400",
  },
};

function mergeUniqueMessages(
  prev: NebulaMessageRow[],
  incoming: NebulaMessageRow[]
): NebulaMessageRow[] {
  const map = new Map<string, NebulaMessageRow>();
  for (const m of prev) map.set(m.id, m);
  for (const m of incoming) map.set(m.id, m);
  return Array.from(map.values()).sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
}

export const SocialView: React.FC<SocialViewProps> = ({
  activeNebulaAccount,
  isGameRunning = false,
  onSwitchAccount,
}) => {
  const clientRef = useRef<SupabaseClient | null>(null);
  const presenceChannelRef = useRef<RealtimeChannel | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const selectedPeerRef = useRef<string | null>(null);

  const [myUserId, setMyUserId] = useState<string | null>(null);
  const [myUsername, setMyUsername] = useState<string>("");
  const [selfStatus, setSelfStatus] = useState<Exclude<SocialPresenceStatus, "offline">>(
    isGameRunning ? "playing" : "online"
  );
  const [realtimeState, setRealtimeState] = useState<"connecting" | "live" | "error">(
    "connecting"
  );
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [friends, setFriends] = useState<RealSocialFriend[]>([]);
  const [requests, setRequests] = useState<RealSocialRequest[]>([]);
  const [presenceMap, setPresenceMap] = useState<Record<string, PresencePayload>>({});
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [messages, setMessages] = useState<NebulaMessageRow[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [search, setSearch] = useState("");
  const [draftMsg, setDraftMsg] = useState("");
  const [sendingMsg, setSendingMsg] = useState(false);
  const [newFriendName, setNewFriendName] = useState("");
  const [sendingReq, setSendingReq] = useState(false);

  useEffect(() => {
    selectedPeerRef.current = selectedPeerId;
  }, [selectedPeerId]);

  useEffect(() => {
    if (isGameRunning) {
      setSelfStatus("playing");
    }
  }, [isGameRunning]);

  const refreshRelations = useCallback(
    async (client: SupabaseClient, uid: string) => {
      const data = await loadSocialRelations(client, uid);
      setFriends(data.friends);
      setRequests(data.requests);
      setSelectedPeerId((prev) => {
        if (prev && data.friends.some((f) => f.userId === prev)) return prev;
        return data.friends[0]?.userId ?? null;
      });
    },
    []
  );

  // Inicializar sesión Supabase en memoria desde DPAPI y suscribirse a Realtime + Presence
  useEffect(() => {
    if (!activeNebulaAccount) {
      clientRef.current = null;
      presenceChannelRef.current = null;
      setMyUserId(null);
      setFriends([]);
      setRequests([]);
      setMessages([]);
      setPresenceMap({});
      setError(null);
      return;
    }

    let cancelled = false;
    let activeClient: SupabaseClient | null = null;
    let presenceCh: RealtimeChannel | null = null;
    let msgInCh: RealtimeChannel | null = null;
    let friendshipsCh: RealtimeChannel | null = null;
    let refreshTimer: number | null = null;

    const boot = async () => {
      setLoading(true);
      setError(null);
      setRealtimeState("connecting");
      try {
        const session = await getNebulaRealtimeSession(activeNebulaAccount.id);
        if (cancelled) return;

        const client = await createSocialSupabaseClient(session);
        if (cancelled) return;

        activeClient = client;
        clientRef.current = client;
        setMyUserId(session.userId);
        setMyUsername(session.username);

        await refreshRelations(client, session.userId);
        if (cancelled) return;

        // 1. Presence compartido (quién está conectado ahora mismo en el launcher)
        presenceCh = client.channel("nebula:presence", {
          config: { presence: { key: session.userId } },
        });
        presenceChannelRef.current = presenceCh;

        presenceCh
          .on("presence", { event: "sync" }, () => {
            if (cancelled || !presenceCh) return;
            const rawState = presenceCh.presenceState<PresencePayload>();
            const nextMap: Record<string, PresencePayload> = {};
            for (const [key, entries] of Object.entries(rawState)) {
              const latest = entries?.[entries.length - 1];
              if (latest) {
                nextMap[key] = latest;
              }
            }
            setPresenceMap(nextMap);
          })
          .subscribe(async (status) => {
            if (cancelled || !presenceCh) return;
            if (status === "SUBSCRIBED") {
              await presenceCh.track({
                userId: session.userId,
                username: session.username,
                status: isGameRunning ? "playing" : "online",
                activity: isGameRunning ? "En Minecraft" : "En Nebula Launcher",
              } satisfies PresencePayload);
            }
          });

        // 2. Mensajes entrantes en tiempo real en canal dedicado (un solo binding por tabla/canal,
        //    evita la colisión de filtros múltiples sobre nebula_messages en Supabase Realtime)
        msgInCh = client
          .channel(`nebula:msg-in:${session.userId}`)
          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "nebula_messages",
              filter: `to_user=eq.${session.userId}`,
            },
            (payload) => {
              const row = payload.new as NebulaMessageRow;
              if (!row?.id) return;
              if (row.from_user === selectedPeerRef.current) {
                setMessages((prev) => mergeUniqueMessages(prev, [row]));
              }
            }
          )
          .subscribe((status) => {
            if (cancelled) return;
            if (status === "SUBSCRIBED") {
              setRealtimeState("live");
            } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
              setRealtimeState("error");
            }
          });

        // 3. Cambios de solicitudes/amistades en canal separado
        friendshipsCh = client
          .channel(`nebula:friendships:${session.userId}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "nebula_friendships",
            },
            () => {
              if (!cancelled && activeClient) {
                void refreshRelations(activeClient, session.userId).catch(() => {});
              }
            }
          )
          .subscribe();

        // Renovar token desde DPAPI antes de que expire el JWT en memoria
        const msUntilRefresh = Math.max(
          60_000,
          session.expiresAtEpochMs - Date.now() - 120_000
        );
        refreshTimer = window.setTimeout(() => {
          if (!cancelled) {
            void getNebulaRealtimeSession(activeNebulaAccount.id)
              .then((fresh) => {
                if (cancelled || !activeClient) return;
                void activeClient.auth.setSession({
                  access_token: fresh.accessToken,
                  refresh_token: fresh.refreshToken,
                });
                activeClient.realtime.setAuth(fresh.accessToken);
              })
              .catch(() => {});
          }
        }, Math.min(msUntilRefresh, 45 * 60_000));
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setRealtimeState("error");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void boot();

    return () => {
      cancelled = true;
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      if (activeClient) {
        if (presenceCh) void activeClient.removeChannel(presenceCh);
        if (msgInCh) void activeClient.removeChannel(msgInCh);
        if (friendshipsCh) void activeClient.removeChannel(friendshipsCh);
      }
      clientRef.current = null;
      presenceChannelRef.current = null;
    };
  }, [activeNebulaAccount?.id, refreshRelations]);

  // Actualizar Presence propio cuando cambia el estado
  useEffect(() => {
    const ch = presenceChannelRef.current;
    if (!ch || !myUserId || !myUsername) return;
    void ch.track({
      userId: myUserId,
      username: myUsername,
      status: selfStatus,
      activity:
        selfStatus === "playing"
          ? "En Minecraft"
          : selfStatus === "away"
            ? "Ausente en el launcher"
            : "En Nebula Launcher",
    } satisfies PresencePayload);
  }, [selfStatus, myUserId, myUsername]);

  // Cargar historial de conversación al seleccionar un amigo
  useEffect(() => {
    const client = clientRef.current;
    if (!client || !myUserId || !selectedPeerId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingMessages(true);
    void loadConversationMessages(client, myUserId, selectedPeerId)
      .then((rows) => {
        if (!cancelled) setMessages(rows);
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            ok: false,
            text: err instanceof Error ? err.message : String(err),
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });
    return () => {
      cancelled = true;
    };
  }, [myUserId, selectedPeerId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, selectedPeerId]);

  const enrichedFriends = useMemo(() => {
    return friends.map((f) => {
      const pres = presenceMap[f.userId];
      const status: SocialPresenceStatus = pres ? pres.status : "offline";
      const activity = pres ? pres.activity : "Desconectado";
      return { ...f, status, activity };
    });
  }, [friends, presenceMap]);

  const filteredFriends = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? enrichedFriends.filter(
          (f) =>
            f.username.toLowerCase().includes(q) ||
            f.activity.toLowerCase().includes(q)
        )
      : enrichedFriends;
    // Conectados arriba
    const rank: Record<SocialPresenceStatus, number> = {
      playing: 0,
      online: 1,
      away: 2,
      offline: 3,
    };
    return [...list].sort((a, b) => rank[a.status] - rank[b.status]);
  }, [enrichedFriends, search]);

  const activeFriend = useMemo(
    () => enrichedFriends.find((f) => f.userId === selectedPeerId) ?? null,
    [enrichedFriends, selectedPeerId]
  );

  const handleManualRefresh = async () => {
    const client = clientRef.current;
    if (!client || !myUserId) return;
    setRefreshing(true);
    setFeedback(null);
    try {
      await refreshRelations(client, myUserId);
      if (selectedPeerId) {
        setMessages(await loadConversationMessages(client, myUserId, selectedPeerId));
      }
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setRefreshing(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = clientRef.current;
    const text = draftMsg.trim();
    if (!client || !myUserId || !selectedPeerId || !text) return;
    setSendingMsg(true);
    setFeedback(null);
    try {
      const sent = await sendDirectMessage(client, myUserId, selectedPeerId, text);
      setMessages((prev) => mergeUniqueMessages(prev, [sent]));
      setDraftMsg("");
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSendingMsg(false);
    }
  };

  const handleSendFriendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = clientRef.current;
    const target = newFriendName.trim();
    if (!client || !myUserId || !target) return;
    setSendingReq(true);
    setFeedback(null);
    try {
      await sendFriendRequestByUsername(client, myUserId, target);
      setNewFriendName("");
      await refreshRelations(client, myUserId);
      setFeedback({ ok: true, text: `Solicitud enviada a ${target}.` });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSendingReq(false);
    }
  };

  const handleAcceptRequest = async (req: RealSocialRequest) => {
    const client = clientRef.current;
    if (!client || !myUserId) return;
    setFeedback(null);
    try {
      await acceptFriendRequest(client, req.friendshipId);
      await refreshRelations(client, myUserId);
      setSelectedPeerId(req.peerUserId);
      setFeedback({ ok: true, text: `Ahora ${req.username} está en tu lista de amigos.` });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteFriendship = async (friendshipId: string, label: string) => {
    const client = clientRef.current;
    if (!client || !myUserId) return;
    setFeedback(null);
    try {
      await deleteFriendship(client, friendshipId);
      await refreshRelations(client, myUserId);
      setFeedback({ ok: true, text: `Solicitud con ${label} eliminada.` });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  if (!activeNebulaAccount) {
    return (
      <div className="relative z-10 flex flex-1 items-center justify-center p-6">
        <div className="galaxy-glass flex max-w-md flex-col items-center rounded-3xl px-8 py-8 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-400/35 bg-violet-500/20">
            <Users className="h-6 w-6 text-violet-200" />
          </div>
          <h1 className="font-display text-lg font-bold text-white">Social en tiempo real</h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">
            Inicia sesión con una <strong>Nebula Account</strong> para agregar amigos por username, ver quién está conectado (Presence) y chatear en tiempo real.
          </p>
          {onSwitchAccount && (
            <button
              type="button"
              onClick={onSwitchAccount}
              className="mt-5 cursor-pointer rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-500"
            >
              Cambiar a Nebula Account
            </button>
          )}
        </div>
      </div>
    );
  }

  const selfMeta = STATUS_META[selfStatus];

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-6 pb-6 pt-3">
      {/* Cabecera */}
      <div className="galaxy-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-violet-400/35 bg-violet-500/20">
            <Users className="h-4 w-4 text-violet-200" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-lg font-bold text-white">Social y Amigos</h1>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                  realtimeState === "live"
                    ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                    : realtimeState === "error"
                      ? "border-rose-400/35 bg-rose-500/15 text-rose-200"
                      : "border-sky-400/35 bg-sky-500/15 text-sky-200"
                }`}
              >
                {realtimeState === "live" ? (
                  <Wifi className="h-3 w-3" />
                ) : (
                  <WifiOff className="h-3 w-3" />
                )}
                {realtimeState === "live"
                  ? "Tiempo real activo"
                  : realtimeState === "error"
                    ? "Sin conexión Realtime"
                    : "Conectando..."}
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Supabase Realtime · Amigos, solicitudes, Presence y chat directo (sesión DPAPI)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${selfMeta.badge}`}
          >
            <span className={`h-2 w-2 rounded-full ${selfMeta.dot}`} />
            {myUsername || activeNebulaAccount.username}:
            <select
              value={selfStatus}
              onChange={(e) =>
                setSelfStatus(e.target.value as Exclude<SocialPresenceStatus, "offline">)
              }
              className="cursor-pointer bg-transparent font-semibold text-white focus:outline-none"
            >
              <option value="online" className="bg-[#0b0d1d]">En línea</option>
              <option value="playing" className="bg-[#0b0d1d]">Jugando</option>
              <option value="away" className="bg-[#0b0d1d]">Ausente</option>
            </select>
          </span>

          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void handleManualRefresh()}
            title="Recargar amigos, solicitudes y mensajes"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 py-1.5 text-[11px] font-semibold text-slate-100 hover:bg-white/15 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Actualizar
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-4 py-2 text-xs text-rose-100">
          {error}
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-2 text-xs ${
            feedback.ok
              ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-100"
              : "border-rose-400/35 bg-rose-500/15 text-rose-100"
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={() => setFeedback(null)}
            className="cursor-pointer opacity-75 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Contenido principal */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Lista de amigos */}
        <section className="galaxy-glass flex min-h-0 flex-col rounded-2xl p-4 lg:col-span-4">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar amigos..."
              className="w-full rounded-xl border border-white/10 bg-black/35 py-2 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
            />
          </div>

          <div className="galaxy-scrollbar flex-1 space-y-1.5 overflow-y-auto pr-1">
            {loading ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Conectando con Supabase...
              </div>
            ) : filteredFriends.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/12 bg-black/20 p-6 text-center text-xs text-slate-300/85">
                {friends.length === 0
                  ? "Tu constelación está vacía. Envía una solicitud por username en el panel derecho."
                  : "Sin coincidencias."}
              </div>
            ) : (
              filteredFriends.map((f) => {
                const meta = STATUS_META[f.status];
                const active = selectedPeerId === f.userId;
                return (
                  <button
                    key={f.friendshipId}
                    type="button"
                    onClick={() => setSelectedPeerId(f.userId)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border p-2.5 text-left transition ${
                      active
                        ? "border-violet-400 bg-violet-500/20"
                        : "border-white/8 bg-black/25 hover:border-white/20"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-gradient-to-br from-violet-500/40 to-indigo-600/40 text-xs font-bold text-white">
                        {f.username.slice(0, 2).toUpperCase()}
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#0b0d1d] ${meta.dot}`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-white">
                          {f.username}
                        </div>
                        <div className="truncate text-[10px] text-slate-400">
                          {f.activity}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] text-slate-400">
                      {meta.label}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Chat en tiempo real */}
        <section className="galaxy-glass flex min-h-0 flex-col rounded-2xl p-4 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-violet-300" />
              <div>
                <div className="text-sm font-bold text-white">
                  {activeFriend ? activeFriend.username : "Selecciona un amigo"}
                </div>
                <div className="text-[10px] text-slate-400">
                  {activeFriend
                    ? `${STATUS_META[activeFriend.status].label} · ${activeFriend.activity}`
                    : "Elige un contacto para abrir el chat en vivo"}
                </div>
              </div>
            </div>
            {activeFriend && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                  STATUS_META[activeFriend.status].badge
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${STATUS_META[activeFriend.status].dot}`} />
                {STATUS_META[activeFriend.status].label}
              </span>
            )}
          </div>

          <div className="galaxy-scrollbar my-3 flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
            {loadingMessages ? (
              <div className="py-10 text-center text-slate-400">
                Cargando historial...
              </div>
            ) : !activeFriend ? (
              <div className="py-10 text-center text-slate-400">
                Acepta o selecciona un amigo para comenzar a chatear.
              </div>
            ) : messages.length === 0 ? (
              <div className="py-10 text-center text-slate-400">
                Aún sin señales con {activeFriend.username}. ¡Rompe el hielo!
              </div>
            ) : (
              messages.map((msg) => {
                const isSelf = msg.from_user === myUserId;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isSelf ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[82%] break-words rounded-2xl px-3 py-2 ${
                        isSelf
                          ? "bg-violet-600/85 text-white"
                          : "border border-white/10 bg-black/35 text-slate-100"
                      }`}
                    >
                      <p>{msg.content}</p>
                    </div>
                    <span className="mt-0.5 px-1 text-[9px] text-slate-400">
                      {isSelf ? myUsername || activeNebulaAccount.username : activeFriend.username} ·{" "}
                      {formatClockTime(msg.created_at)}
                    </span>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          <form onSubmit={(e) => void handleSendMessage(e)} className="flex gap-2">
            <input
              type="text"
              value={draftMsg}
              onChange={(e) => setDraftMsg(e.target.value)}
              disabled={!activeFriend || sendingMsg}
              placeholder="Escribe un mensaje..."
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!activeFriend || !draftMsg.trim() || sendingMsg}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" />
              Enviar
            </button>
          </form>
          <p className="mt-1.5 text-[10px] text-slate-400">
            Solo texto en tiempo real · Sin adjuntos ni indicador de escribiendo todavía.
          </p>
        </section>

        {/* Solicitudes */}
        <section className="galaxy-glass hud-edge-cyan flex min-h-0 flex-col rounded-2xl p-4 lg:col-span-3">
          <div className="mb-3 flex items-center gap-2 border-b border-white/10 pb-2.5">
            <UserPlus className="h-4 w-4 text-cyan-300" />
            <h2 className="font-display text-base font-bold text-white">
              Solicitudes ({requests.length})
            </h2>
          </div>

          <form onSubmit={(e) => void handleSendFriendRequest(e)} className="mb-3 flex gap-1.5">
            <input
              type="text"
              value={newFriendName}
              onChange={(e) => setNewFriendName(e.target.value)}
              disabled={sendingReq || loading}
              placeholder="Username Nebula"
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/35 px-2.5 py-1.5 text-[11px] text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!newFriendName.trim() || sendingReq || loading}
              className="cursor-pointer rounded-xl bg-sky-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-500 disabled:opacity-45"
            >
              Enviar
            </button>
          </form>

          <div className="galaxy-scrollbar flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
            {requests.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-black/25 p-3 text-center text-[11px] text-slate-400">
                Sin transmisiones pendientes.
              </div>
            ) : (
              requests.map((req) => (
                <div
                  key={req.friendshipId}
                  className="rounded-xl border border-violet-300/25 bg-[#121633]/85 p-3 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-[13px] font-semibold text-white">
                      {req.username}
                    </span>
                    <span className="rounded border border-white/15 bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-slate-200">
                      {req.direction === "incoming" ? "Recibida" : "Enviada"}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    {formatRelativeTime(req.createdAt)}
                  </div>
                  <div className="mt-2 flex gap-1.5">
                    {req.direction === "incoming" && (
                      <button
                        type="button"
                        onClick={() => void handleAcceptRequest(req)}
                        className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg bg-emerald-600/80 py-1 text-[10px] font-semibold text-white hover:bg-emerald-500"
                      >
                        <Check className="h-3 w-3" />
                        Aceptar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteFriendship(req.friendshipId, req.username)}
                      className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/8 py-1 text-[10px] font-semibold text-slate-200 hover:bg-white/15"
                    >
                      <X className="h-3 w-3" />
                      {req.direction === "incoming" ? "Rechazar" : "Cancelar"}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
