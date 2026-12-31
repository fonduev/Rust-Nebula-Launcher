import React, { useEffect, useState } from "react";
import { Check, Copy, Pencil, Play, RefreshCw, Server } from "lucide-react";
import { appT } from "../../i18n/app";
import { pingServerSlp, type ServerPingResult } from "../../lib/tauri";

const CACHE_TTL_MS = 60_000;
const pingCache = new Map<string, { at: number; res: ServerPingResult }>();

interface FeaturedServerCardProps {
  address: string;
  language?: string;
  canJoin: boolean;
  onSaveAddress: (next: string) => Promise<void> | void;
  onJoinServer: (address: string) => void;
}

export const FeaturedServerCard: React.FC<FeaturedServerCardProps> = ({
  address,
  language = "es",
  canJoin,
  onSaveAddress,
  onJoinServer,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(address);
  const [ping, setPing] = useState<ServerPingResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const runPing = async (target: string, force = false) => {
    const clean = target.trim();
    if (!clean) {
      setPing(null);
      return;
    }
    const cached = pingCache.get(clean);
    if (!force && cached && Date.now() - cached.at < CACHE_TTL_MS) {
      setPing(cached.res);
      return;
    }
    setLoading(true);
    try {
      const res = await pingServerSlp(clean);
      pingCache.set(clean, { at: Date.now(), res });
      setPing(res);
    } catch {
      setPing(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setDraft(address);
    void runPing(address);
  }, [address]);

  const handleCopy = () => {
    if (!address.trim()) return;
    void navigator.clipboard.writeText(address.trim()).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = draft.trim();
    setEditing(false);
    await onSaveAddress(next);
  };

  return (
    <div className="rounded-[10px] border border-[#1F1F23] bg-[#111113]/92 p-3 text-xs backdrop-blur-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Server className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
          <span className="truncate text-[11px] font-medium text-[#FAFAFA]">
            {appT(language, "server.featured")}
          </span>
          {address.trim() && (
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                ping?.online ? "bg-[#FAFAFA]" : "bg-[#71717A]"
              }`}
              title={ping?.online ? "Online" : appT(language, "server.offline")}
            />
          )}
        </div>
        <div className="flex items-center gap-1">
          {address.trim() && (
            <button
              type="button"
              onClick={() => void runPing(address, true)}
              disabled={loading}
              aria-label="Refrescar"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setDraft(address);
              setEditing((v) => !v);
            }}
            aria-label={appT(language, "server.configure")}
            title={appT(language, "server.configure")}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <Pencil className="h-3 w-3" />
          </button>
        </div>
      </div>

      {editing ? (
        <form onSubmit={(e) => void handleSave(e)} className="mt-2 flex gap-1.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="host:25565"
            className="min-w-0 flex-1 rounded-[6px] border border-[#27272A] bg-[#18181B] px-2 py-1 text-[11px] text-[#FAFAFA]"
          />
          <button type="submit" className="obs-btn-primary cursor-pointer px-2.5 py-1 text-[11px] font-semibold">
            {appT(language, "common.save")}
          </button>
        </form>
      ) : !address.trim() ? (
        <p className="mt-1.5 text-[11px] text-[#71717A]">
          {appT(language, "server.configure")}
        </p>
      ) : (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate font-mono text-[11px] text-[#FAFAFA]">{address}</div>
            <div className="tabular-nums text-[10px] text-[#71717A]">
              {loading
                ? "..."
                : ping?.online
                  ? `${ping.playersOnline ?? 0}/${ping.playersMax ?? 0}${ping.latencyMs != null ? ` · ${ping.latencyMs} ms` : ""}`
                  : appT(language, "server.offline")}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1 px-2 py-1 text-[10.5px]"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {appT(language, "server.copyIp")}
            </button>
            <button
              type="button"
              disabled={!canJoin}
              onClick={() => onJoinServer(address)}
              className="obs-btn-primary inline-flex cursor-pointer items-center gap-1 px-2.5 py-1 text-[10.5px] font-semibold disabled:opacity-45"
            >
              <Play className="h-3 w-3 fill-current" />
              {appT(language, "server.join")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
