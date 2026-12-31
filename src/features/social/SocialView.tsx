import { EmptyState, notify, Skeletons } from "../../components/ui/Feedback";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import {
  Check,
  Flag,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldBan,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { appT } from "../../i18n/app";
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
  language?: string;
  showActivity?: boolean;
  onToggleShowActivity?: (next: boolean) => void;
  onSwitchAccount?: () => void;
}

const STATUS_META: Record<SocialPresenceStatus, { label: string; dot: string }> = {
  playing: { label: "Jugando", dot: "bg-[#FAFAFA]" },
  online: { label: "En línea", dot: "bg-[#FAFAFA]" },
  away: { label: "Ausente", dot: "bg-[#A1A1AA]" },
  offline: { label: "Desconectado", dot: "bg-[#71717A]" },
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
  language = "es",
  showActivity = true,
  onToggleShowActivity,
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
  const [blockedIds, setBlockedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("nebula:socialBlockedIds");
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  });
  const [reportNotice, setReportNotice] = useState<string | null>(null);

  const toggleBlockPeer = (uid: string, name: string) => {
    setBlockedIds((prev) => {
      const isBlocked = prev.includes(uid);
      const next = isBlocked ? prev.filter((id) => id !== uid) : [...prev, uid];
      try {
        localStorage.setItem("nebula:socialBlockedIds", JSON.stringify(next));
      } catch {}
      notify({
        ok: true,
        text: isBlocked ? `${name} desbloqueado.` : `${name} bloqueado localmente.`,
      });
      return next;
    });
  };

  useEffect(() => {
    selectedPeerRef.current = selectedPeerId;
  }, [selectedPeerId]);

  useEffect(() => {
    if (isGameRunning) {
      setSelfStatus("playing");
    }
  }, [isGameRunning]);

  useEffect(() => {
    const ch = presenceChannelRef.current;
    if (!ch || !myUserId) return;
    void ch.track({
      userId: myUserId,
      username: myUsername || activeNebulaAccount?.username || "",
      status: !showActivity ? "away" : selfStatus,
      activity: !showActivity
        ? appT(language, "social.hiddenActivity")
        : STATUS_META[selfStatus].label,
    } satisfies PresencePayload);
  }, [showActivity, selfStatus, myUserId, myUsername, activeNebulaAccount?.username, language]);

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
                status: !showActivity ? "away" : isGameRunning ? "playing" : "online",
                activity: !showActivity
                  ? appT(language, "social.hiddenActivity")
                  : isGameRunning
                    ? "Jugando"
                    : "En línea",
              } satisfies PresencePayload);
            }
          });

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

  useEffect(() => {
    const ch = presenceChannelRef.current;
    if (!ch || !myUserId || !myUsername) return;
    void ch.track({
      userId: myUserId,
      username: myUsername,
      status: selfStatus,
      activity:
        selfStatus === "playing"
          ? "Jugando"
          : selfStatus === "away"
            ? "Ausente"
            : "En línea",
    } satisfies PresencePayload);
  }, [selfStatus, myUserId, myUsername]);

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
          notify({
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
    try {
      await refreshRelations(client, myUserId);
      if (selectedPeerId) {
        setMessages(await loadConversationMessages(client, myUserId, selectedPeerId));
      }
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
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
    try {
      const sent = await sendDirectMessage(client, myUserId, selectedPeerId, text);
      setMessages((prev) => mergeUniqueMessages(prev, [sent]));
      setDraftMsg("");
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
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
    try {
      await sendFriendRequestByUsername(client, myUserId, target);
      setNewFriendName("");
      await refreshRelations(client, myUserId);
      notify({ ok: true, text: `Solicitud enviada a ${target}.` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSendingReq(false);
    }
  };

  const handleAcceptRequest = async (req: RealSocialRequest) => {
    const client = clientRef.current;
    if (!client || !myUserId) return;
    try {
      await acceptFriendRequest(client, req.friendshipId);
      await refreshRelations(client, myUserId);
      setSelectedPeerId(req.peerUserId);
      notify({ ok: true, text: `${req.username} ahora está en tu lista.` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteFriendship = async (friendshipId: string, label: string) => {
    const client = clientRef.current;
    if (!client || !myUserId) return;
    try {
      await deleteFriendship(client, friendshipId);
      await refreshRelations(client, myUserId);
      notify({ ok: true, text: `Solicitud con ${label} eliminada.` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  if (!activeNebulaAccount) {
    return (
      <div className="relative z-10 flex flex-1 items-center justify-center p-6">
        <div className="flex max-w-sm flex-col items-center rounded-[10px] border border-[#1F1F23] bg-[#111113] px-8 py-8 text-center">
          <Users className="mb-3 h-7 w-7 text-[#71717A]" />
          <h1 className="font-display text-lg font-semibold text-[#FAFAFA]">Social</h1>
          <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
            Inicia sesión con tu cuenta Nebula para agregar amigos y chatear.
          </p>
          {onSwitchAccount && (
            <button
              type="button"
              onClick={onSwitchAccount}
              className="obs-btn-primary mt-5 cursor-pointer px-4 py-2 text-xs font-semibold"
            >
              Cambiar cuenta
            </button>
          )}
        </div>
      </div>
    );
  }

  const selfMeta = STATUS_META[selfStatus];

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-6 pb-6 pt-4">
      {/* Cabecera minimalista */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] px-5 py-3">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-lg font-semibold text-[#FAFAFA]">Social</h1>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#71717A]">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                realtimeState === "live"
                  ? "bg-[#FAFAFA]"
                  : realtimeState === "error"
                    ? "bg-[#27272A]"
                    : "bg-[#71717A]"
              }`}
            />
            {realtimeState === "live"
              ? "Conectado"
              : realtimeState === "error"
                ? "Sin conexión"
                : "Conectando..."}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {onToggleShowActivity && (
            <button
              type="button"
              role="switch"
              aria-checked={showActivity}
              onClick={() => onToggleShowActivity(!showActivity)}
              className="obs-btn-secondary inline-flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-[11px]"
            >
              <span>{showActivity ? appT(language, "social.showActivity") : appT(language, "social.hiddenActivity")}</span>
              <span className={`h-2 w-2 rounded-full ${showActivity ? "bg-[#FAFAFA]" : "bg-[#71717A]"}`} />
            </button>
          )}
          <div className="flex items-center gap-1.5 rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-1.5 text-[11px]">
            <span className={`h-1.5 w-1.5 rounded-full ${selfMeta.dot}`} />
            <span className="text-[#A1A1AA]">{myUsername || activeNebulaAccount.username}</span>
            <select
              value={selfStatus}
              onChange={(e) =>
                setSelfStatus(e.target.value as Exclude<SocialPresenceStatus, "offline">)
              }
              className="cursor-pointer bg-transparent font-medium text-[#FAFAFA] focus:outline-none"
            >
              <option value="online" className="bg-[#111113]">En línea</option>
              <option value="playing" className="bg-[#111113]">Jugando</option>
              <option value="away" className="bg-[#111113]">Ausente</option>
            </select>
          </div>

          <button
            type="button"
            disabled={refreshing || loading}
            title="Actualizar"
            aria-label="Actualizar"
            onClick={() => void handleManualRefresh()}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-[8px] border border-[#FAFAFA]/40 bg-[#111113] px-4 py-2 text-xs text-[#FAFAFA]">
          {error}
        </div>
      )}

      {/* Contenido principal */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Lista de amigos */}
        <section className="flex min-h-0 flex-col rounded-[10px] border border-[#1F1F23] bg-[#111113] p-4 lg:col-span-4">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar amigos..."
              className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] py-2 pl-8 pr-3 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
            />
          </div>

          <div className="galaxy-scrollbar flex-1 space-y-1.5 overflow-y-auto pr-1">
            {loading ? (
              <Skeletons count={3} />
            ) : filteredFriends.length === 0 ? (
              <EmptyState icon={Users} text={friends.length ? "No encontramos a nadie con ese nombre." : "Agrega a alguien para empezar a conversar."}
                action={friends.length ? "Limpiar búsqueda" : "Agregar amigo"}
                onClick={() => friends.length ? setSearch("") : document.getElementById("friend-request")?.focus()} />
            ) : (
              filteredFriends.map((f) => {
                const meta = STATUS_META[f.status];
                const active = selectedPeerId === f.userId;
                return (
                  <button
                    key={f.friendshipId}
                    type="button"
                    onClick={() => setSelectedPeerId(f.userId)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] border p-2.5 text-left transition-colors ${
                      active
                        ? "border-[#27272A] bg-[#27272A]"
                        : "border-[#1F1F23] bg-[#09090B] hover:border-[#27272A] hover:bg-[#18181B]"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] border border-[#27272A] bg-[#18181B] text-[11px] font-semibold text-[#FAFAFA]">
                        {f.username.slice(0, 2).toUpperCase()}
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border-2 border-[#111113] ${meta.dot}`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[#FAFAFA]">
                          {f.username}
                        </div>
                        <div className="truncate text-[10px] text-[#71717A]">
                          {f.activity}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] text-[#71717A]">{meta.label}</span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Chat */}
        <section className="flex min-h-0 flex-col rounded-[10px] border border-[#1F1F23] bg-[#111113] p-4 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-[#1F1F23] pb-2.5">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-[#71717A]" />
              <div>
                <div className="text-sm font-medium text-[#FAFAFA]">
                  {activeFriend ? activeFriend.username : "Chat"}
                </div>
                <div className="text-[10px] text-[#71717A]">
                  {activeFriend
                    ? `${STATUS_META[activeFriend.status].label}`
                    : "Selecciona un amigo"}
                </div>
              </div>
            </div>
            {activeFriend && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleBlockPeer(activeFriend.userId, activeFriend.username)}
                  title={blockedIds.includes(activeFriend.userId) ? appT(language, "social.unblock") : appT(language, "social.block")}
                  className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1 px-2 py-1 text-[10px]"
                >
                  <ShieldBan className="h-3 w-3" />
                  {blockedIds.includes(activeFriend.userId) ? appT(language, "social.unblock") : appT(language, "social.block")}
                </button>
                <button
                  type="button"
                  onClick={() => setReportNotice(appT(language, "social.reportHonest"))}
                  title={appT(language, "social.report")}
                  className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1 px-2 py-1 text-[10px]"
                >
                  <Flag className="h-3 w-3" />
                  {appT(language, "social.report")}
                </button>
              </div>
            )}
          </div>
          {reportNotice && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-1.5 text-[10.5px] text-[#A1A1AA]">
              <span>{reportNotice}</span>
              <button type="button" onClick={() => setReportNotice(null)} className="cursor-pointer text-[#FAFAFA]">
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          <div className="galaxy-scrollbar my-3 flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
            {loadingMessages ? (
              <div className="py-10 text-center text-[#71717A]">Cargando mensajes...</div>
            ) : !activeFriend ? (
              <div className="py-10 text-center text-[#71717A]">
                Aún no tienes una conversación abierta.
              </div>
            ) : messages.length === 0 ? (
              <div className="py-10 text-center text-[#71717A]">
                Aún no hay mensajes con {activeFriend.username}.
              </div>
            ) : blockedIds.includes(activeFriend.userId) ? (
              <div className="py-10 text-center text-[#71717A]">
                {activeFriend.username} está bloqueado localmente.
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
                      className={`max-w-[82%] break-words rounded-[8px] px-3 py-2 ${
                        isSelf
                          ? "bg-[#27272A] text-[#FAFAFA]"
                          : "border border-[#1F1F23] bg-[#09090B] text-[#FAFAFA]"
                      }`}
                    >
                      <p>{msg.content}</p>
                    </div>
                    <span className="tabular-nums mt-0.5 px-1 text-[9px] text-[#71717A]">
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
              className="min-w-0 flex-1 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!activeFriend || !draftMsg.trim() || sendingMsg}
              className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed"
            >
              <Send className="h-3.5 w-3.5" />
              Enviar
            </button>
          </form>
        </section>

        {/* Solicitudes */}
        <section className="flex min-h-0 flex-col rounded-[10px] border border-[#1F1F23] bg-[#111113] p-4 lg:col-span-3">
          <div className="mb-3 flex items-center gap-2 border-b border-[#1F1F23] pb-2.5">
            <UserPlus className="h-4 w-4 text-[#71717A]" />
            <h2 className="tabular-nums text-sm font-medium text-[#FAFAFA]">
              Solicitudes ({requests.length})
            </h2>
          </div>

          <form onSubmit={(e) => void handleSendFriendRequest(e)} className="mb-3 flex gap-1.5">
            <input
              type="text"
              value={newFriendName}
              onChange={(e) => setNewFriendName(e.target.value)}
              disabled={sendingReq || loading}
              id="friend-request" placeholder="Nombre de usuario"
              className="min-w-0 flex-1 rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-1.5 text-[11px] text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!newFriendName.trim() || sendingReq || loading}
              className="cursor-pointer rounded-[7px] px-2.5 py-1.5 text-[11px] font-medium text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA] disabled:opacity-40"
            >
              Agregar
            </button>
          </form>

          <div className="galaxy-scrollbar flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
            {requests.length === 0 ? (
              <div className="rounded-[8px] border border-dashed border-[#27272A] bg-[#09090B] p-4 text-center text-[11px] text-[#71717A]">
                Sin solicitudes pendientes.
              </div>
            ) : (
              requests.map((req) => (
                <div
                  key={req.friendshipId}
                  className="rounded-[8px] border border-[#27272A] bg-[#09090B] p-3"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-medium text-[#FAFAFA]">
                      {req.username}
                    </span>
                    <span className="text-[9px] font-medium uppercase text-[#71717A]">
                      {req.direction === "incoming" ? "Recibida" : "Enviada"}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-[#71717A]">
                    {formatRelativeTime(req.createdAt)}
                  </div>
                  <div className="mt-2 flex gap-1.5">
                    {req.direction === "incoming" && (
                      <button
                        type="button"
                        onClick={() => void handleAcceptRequest(req)}
                        className="obs-btn-grid inline-flex flex-1 cursor-pointer items-center justify-center gap-1 py-1 text-[10px] font-medium"
                      >
                        <Check className="h-3 w-3" />
                        Aceptar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteFriendship(req.friendshipId, req.username)}
                      className="obs-btn-secondary inline-flex flex-1 cursor-pointer items-center justify-center gap-1 py-1 text-[10px] font-medium hover:border-[#FAFAFA]/60 hover:text-[#FAFAFA]"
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
