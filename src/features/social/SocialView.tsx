import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  Code2,
  MessageSquare,
  Search,
  Send,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  getSocialSnapshot,
  type SocialChatMessage,
  type SocialPresenceStatus,
  type SocialSnapshot,
} from "../../lib/tauri";

interface SocialViewProps {
  profileName: string;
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

export const SocialView: React.FC<SocialViewProps> = ({ profileName }) => {
  const [snapshot, setSnapshot] = useState<SocialSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [draftMsg, setDraftMsg] = useState("");
  const [newFriendName, setNewFriendName] = useState("");
  const [showContract, setShowContract] = useState(false);

  useEffect(() => {
    void getSocialSnapshot(profileName)
      .then((data) => {
        setSnapshot(data);
        setSelectedPeerId((prev) => prev ?? data.friends[0]?.id ?? null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
      });
  }, [profileName]);

  const filteredFriends = useMemo(() => {
    if (!snapshot) return [];
    const q = search.trim().toLowerCase();
    if (!q) return snapshot.friends;
    return snapshot.friends.filter(
      (f) =>
        f.displayName.toLowerCase().includes(q) ||
        f.currentActivity.toLowerCase().includes(q)
    );
  }, [snapshot, search]);

  const activeFriend = useMemo(() => {
    if (!snapshot || !selectedPeerId) return null;
    return snapshot.friends.find((f) => f.id === selectedPeerId) ?? null;
  }, [snapshot, selectedPeerId]);

  const activeMessages = useMemo(() => {
    if (!snapshot || !selectedPeerId) return [];
    return snapshot.messages.filter((m) => m.peerId === selectedPeerId);
  }, [snapshot, selectedPeerId]);

  const handleSetSelfStatus = (status: SocialPresenceStatus) => {
    setSnapshot((prev) => (prev ? { ...prev, selfStatus: status } : prev));
  };

  const handleSendLocalMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const content = draftMsg.trim();
    if (!content || !snapshot || !selectedPeerId) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const msg: SocialChatMessage = {
      id: `local-${Date.now()}`,
      peerId: selectedPeerId,
      sender: snapshot.profileName,
      isSelf: true,
      content,
      timestampLabel: `${hh}:${mm}`,
    };
    setSnapshot((prev) =>
      prev ? { ...prev, messages: [...prev.messages, msg] } : prev
    );
    setDraftMsg("");
  };

  const handleAddDemoRequest = (e: React.FormEvent) => {
    e.preventDefault();
    const username = newFriendName.trim();
    if (!username || !snapshot) return;
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            requests: [
              {
                id: `req-local-${Date.now()}`,
                username,
                direction: "outgoing",
                sentAtLabel: "Ahora (mock)",
                mutualFriends: 0,
              },
              ...prev.requests,
            ],
          }
        : prev
    );
    setNewFriendName("");
  };

  const handleRequestAction = (reqId: string, accept: boolean) => {
    setSnapshot((prev) => {
      if (!prev) return prev;
      const req = prev.requests.find((r) => r.id === reqId);
      const remaining = prev.requests.filter((r) => r.id !== reqId);
      if (accept && req && req.direction === "incoming") {
        return {
          ...prev,
          requests: remaining,
          friends: [
            {
              id: `friend-local-${Date.now()}`,
              username: req.username,
              displayName: req.username,
              status: "online",
              currentActivity: "Añadido localmente (mock)",
              lastSeenLabel: "Ahora",
              serverHint: null,
            },
            ...prev.friends,
          ],
        };
      }
      return { ...prev, requests: remaining };
    });
  };

  if (error) {
    return (
      <div className="relative z-10 flex flex-1 items-center justify-center p-6">
        <div className="rounded-2xl border border-rose-400/35 bg-rose-500/15 px-5 py-3 text-xs text-rose-100">
          Error cargando contrato Social: {error}
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="relative z-10 flex flex-1 items-center justify-center p-6 text-xs text-slate-300">
        Cargando interfaz Social...
      </div>
    );
  }

  const selfMeta = STATUS_META[snapshot.selfStatus];

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-6 pb-6 pt-3">
      {/* Cabecera */}
      <div className="galaxy-glass flex flex-wrap items-center justify-between gap-3 rounded-3xl px-5 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-400/35 bg-violet-500/20">
            <Users className="h-4 w-4 text-violet-200" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-bold text-white">Social y Amigos</h1>
              <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-200">
                Solo UI + Contrato de API (sin backend real)
              </span>
            </div>
            <p className="text-[11px] text-slate-400">{snapshot.contract.note}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${selfMeta.badge}`}>
            <span className={`h-2 w-2 rounded-full ${selfMeta.dot}`} />
            {snapshot.profileName}:
            <select
              value={snapshot.selfStatus}
              onChange={(e) => handleSetSelfStatus(e.target.value as SocialPresenceStatus)}
              className="cursor-pointer bg-transparent font-semibold text-white focus:outline-none"
            >
              <option value="online" className="bg-[#0b0d1d]">En línea</option>
              <option value="playing" className="bg-[#0b0d1d]">Jugando</option>
              <option value="away" className="bg-[#0b0d1d]">Ausente</option>
              <option value="offline" className="bg-[#0b0d1d]">Desconectado</option>
            </select>
          </span>

          <button
            type="button"
            onClick={() => setShowContract((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/25"
          >
            <Code2 className="h-3.5 w-3.5" />
            {showContract ? "Ocultar contrato" : "Ver contrato API"}
          </button>
        </div>
      </div>

      {showContract && (
        <div className="galaxy-glass rounded-2xl border border-sky-400/25 p-4 text-xs">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-sky-200">
              Contrato tipado Rust/TypeScript — <code className="font-mono">{snapshot.contract.baseUrl}</code>
            </span>
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[10px] text-slate-300">
              implemented: {String(snapshot.contract.implemented)}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
            {snapshot.contract.endpoints.map((ep) => (
              <div
                key={`${ep.method}-${ep.path}`}
                className="rounded-xl border border-white/10 bg-black/30 px-3 py-2"
              >
                <div className="font-mono text-[11px] text-violet-200">
                  <strong>{ep.method}</strong> {ep.path}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-400">{ep.summary}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Contenido principal */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Lista de amigos */}
        <section className="galaxy-glass flex min-h-0 flex-col rounded-3xl p-4 lg:col-span-4">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar amigos (ejemplo)..."
              className="w-full rounded-xl border border-white/10 bg-black/35 py-2 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
            />
          </div>

          <div className="galaxy-scrollbar flex-1 space-y-1.5 overflow-y-auto pr-1">
            {filteredFriends.map((f) => {
              const meta = STATUS_META[f.status];
              const active = selectedPeerId === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSelectedPeerId(f.id)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border p-2.5 text-left transition ${
                    active
                      ? "border-violet-400 bg-violet-500/20"
                      : "border-white/8 bg-black/25 hover:border-white/20"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-gradient-to-br from-violet-500/40 to-indigo-600/40 text-xs font-bold text-white">
                      {f.displayName.slice(0, 2).toUpperCase()}
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#0b0d1d] ${meta.dot}`}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-white">
                        {f.displayName}
                      </div>
                      <div className="truncate text-[10px] text-slate-400">
                        {f.currentActivity}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 text-[10px] text-slate-500">
                    {f.lastSeenLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Chat local de ejemplo */}
        <section className="galaxy-glass flex min-h-0 flex-col rounded-3xl p-4 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-violet-300" />
              <div>
                <div className="text-sm font-bold text-white">
                  {activeFriend ? activeFriend.displayName : "Selecciona un amigo"}
                </div>
                <div className="text-[10px] text-slate-400">
                  {activeFriend
                    ? activeFriend.serverHint
                      ? `${STATUS_META[activeFriend.status].label} · ${activeFriend.serverHint}`
                      : STATUS_META[activeFriend.status].label
                    : "Conversación local de ejemplo"}
                </div>
              </div>
            </div>
            <span className="rounded bg-white/8 px-2 py-0.5 text-[10px] text-slate-400">
              Chat demo local
            </span>
          </div>

          <div className="galaxy-scrollbar my-3 flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
            {activeMessages.length === 0 ? (
              <div className="py-10 text-center text-slate-400">
                No hay mensajes de ejemplo con {activeFriend?.displayName ?? "este contacto"}.
              </div>
            ) : (
              activeMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.isSelf ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-3 py-2 ${
                      msg.isSelf
                        ? "bg-violet-600/80 text-white"
                        : "border border-white/10 bg-black/35 text-slate-100"
                    }`}
                  >
                    <p>{msg.content}</p>
                  </div>
                  <span className="mt-0.5 px-1 text-[9px] text-slate-500">
                    {msg.sender} · {msg.timestampLabel}
                  </span>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSendLocalMessage} className="flex gap-2">
            <input
              type="text"
              value={draftMsg}
              onChange={(e) => setDraftMsg(e.target.value)}
              disabled={!activeFriend}
              placeholder="Escribe un mensaje de prueba (solo local)..."
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!activeFriend || !draftMsg.trim()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" />
              Enviar
            </button>
          </form>
        </section>

        {/* Solicitudes */}
        <section className="galaxy-glass flex min-h-0 flex-col rounded-3xl p-4 lg:col-span-3">
          <div className="mb-3 flex items-center gap-2 border-b border-white/10 pb-2.5">
            <UserPlus className="h-4 w-4 text-sky-300" />
            <h2 className="text-base font-bold text-white">
              Solicitudes ({snapshot.requests.length})
            </h2>
          </div>

          <form onSubmit={handleAddDemoRequest} className="mb-3 flex gap-1.5">
            <input
              type="text"
              value={newFriendName}
              onChange={(e) => setNewFriendName(e.target.value)}
              placeholder="Username (mock)"
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/35 px-2.5 py-1.5 text-[11px] text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newFriendName.trim()}
              className="cursor-pointer rounded-xl bg-sky-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-500 disabled:opacity-45"
            >
              Enviar
            </button>
          </form>

          <div className="galaxy-scrollbar flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
            {snapshot.requests.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-black/25 p-3 text-center text-[11px] text-slate-400">
                Sin solicitudes pendientes.
              </div>
            ) : (
              snapshot.requests.map((req) => (
                <div
                  key={req.id}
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
                    {req.sentAtLabel} · {req.mutualFriends} en común
                  </div>
                  <div className="mt-2 flex gap-1.5">
                    {req.direction === "incoming" && (
                      <button
                        type="button"
                        onClick={() => handleRequestAction(req.id, true)}
                        className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg bg-emerald-600/80 py-1 text-[10px] font-semibold text-white hover:bg-emerald-500"
                      >
                        <Check className="h-3 w-3" />
                        Aceptar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRequestAction(req.id, false)}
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
