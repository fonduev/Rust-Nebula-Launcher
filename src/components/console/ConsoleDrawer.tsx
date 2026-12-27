import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowDownToLine, Search, Square, Terminal, Trash2, X } from "lucide-react";
import type { CrashReport, GameLogEvent, GameStateEvent, LaunchProgressEvent } from "../../lib/tauri";

interface ConsoleDrawerProps {
  open: boolean;
  onClose: () => void;
  logs: GameLogEvent[];
  onClearLogs: () => void;
  gameState: GameStateEvent | null;
  progress: LaunchProgressEvent | null;
  crashReport?: CrashReport | null;
  onDismissCrash?: () => void;
  onStopGame: () => void;
  onCancelDownload?: () => void;
  isStopping: boolean;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface ParsedConsoleLine {
  key: string;
  stream: string;
  level: string | null;
  text: string;
}

function formatLog4jTime(tsRaw: string | null): string {
  if (!tsRaw) return "";
  const ms = Number(tsRaw);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function parseLog4jEvents(logs: GameLogEvent[], showRawXml: boolean): ParsedConsoleLine[] {
  if (showRawXml) {
    return logs.map((entry, idx) => ({
      key: `${entry.timestampMs}-${idx}`,
      stream: entry.stream,
      level: null,
      text: entry.line,
    }));
  }

  const out: ParsedConsoleLine[] = [];
  let inEvent = false;
  let eventHeader = "";
  let eventStream = "stdout";
  let eventTs = 0;
  let messageBuf = "";

  const flushEvent = (idx: number) => {
    const logger = eventHeader.match(/logger="([^"]*)"/)?.[1] ?? "";
    const level = eventHeader.match(/level="([^"]*)"/)?.[1] ?? "INFO";
    const thread = eventHeader.match(/thread="([^"]*)"/)?.[1] ?? "main";
    const ts = formatLog4jTime(eventHeader.match(/timestamp="([^"]*)"/)?.[1] ?? null);
    const cleaned = messageBuf
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/<\/?log4j:Message>/g, "")
      .replace(/<\/log4j:Event>/g, "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .trim();
    if (cleaned) {
      const shortLogger = logger.includes(".") ? logger.split(".").pop() : logger;
      const prefix = `${ts ? `[${ts}] ` : ""}[${thread}/${level}]${shortLogger ? ` (${shortLogger})` : ""}`;
      out.push({
        key: `${eventTs}-xml-${idx}`,
        stream: level === "ERROR" || level === "FATAL" ? "stderr" : eventStream,
        level,
        text: `${prefix} ${cleaned}`,
      });
    }
    inEvent = false;
    eventHeader = "";
    messageBuf = "";
  };

  logs.forEach((entry, idx) => {
    const trimmed = entry.line.trim();
    if (trimmed.includes("<log4j:Event")) {
      inEvent = true;
      eventHeader = trimmed;
      eventStream = entry.stream;
      eventTs = entry.timestampMs;
      messageBuf = trimmed.includes("<log4j:Message>") ? trimmed.slice(trimmed.indexOf("<log4j:Message>")) : "";
      if (trimmed.includes("</log4j:Event>")) {
        flushEvent(idx);
      }
      return;
    }

    if (inEvent) {
      if (trimmed.includes("</log4j:Event>")) {
        flushEvent(idx);
      } else {
        messageBuf += (messageBuf ? "\n" : "") + entry.line;
      }
      return;
    }

    if (trimmed.startsWith("<log4j:") || trimmed.startsWith("</log4j:")) {
      return;
    }

    out.push({
      key: `${entry.timestampMs}-${idx}`,
      stream: entry.stream,
      level: null,
      text: entry.line,
    });
  });

  return out;
}

export const ConsoleDrawer: React.FC<ConsoleDrawerProps> = ({
  open,
  onClose,
  logs,
  onClearLogs,
  gameState,
  progress,
  crashReport = null,
  onDismissCrash,
  onStopGame,
  onCancelDownload,
  isStopping,
}) => {
  const [filterText, setFilterText] = useState("");
  const [streamFilter, setStreamFilter] = useState<"all" | "stdout" | "stderr" | "system">("all");
  const [autoScroll, setAutoScroll] = useState(true);
  const [showRawXml, setShowRawXml] = useState(false);
  const [showCrashDetails, setShowCrashDetails] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setShowCrashDetails(false);
  }, [crashReport?.runId]);

  const parsedLogs = useMemo(() => parseLog4jEvents(logs, showRawXml), [logs, showRawXml]);

  const filteredLogs = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return parsedLogs.filter((item) => {
      if (streamFilter !== "all" && item.stream !== streamFilter) return false;
      if (q && !item.text.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [parsedLogs, filterText, streamFilter]);

  useEffect(() => {
    if (!open || !autoScroll) return;
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [filteredLogs.length, open, autoScroll]);

  if (!open) return null;

  const isRunning = gameState?.status === "running";
  const isPreparing = gameState?.status === "preparing";

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="galaxy-glass-strong flex h-[80vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl shadow-[0_24px_80px_rgba(0,0,0,0.72)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-400/35 bg-violet-500/20">
              <Terminal className="h-4 w-4 text-violet-200" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-white">Consola en Vivo · Minecraft</h2>
                {gameState && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      isRunning
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                        : isPreparing
                          ? "bg-sky-500/20 text-sky-300 border border-sky-400/30"
                          : gameState.status === "error"
                            ? "bg-rose-500/20 text-rose-200 border border-rose-400/30"
                            : "bg-white/10 text-slate-300 border border-white/15"
                    }`}
                  >
                    {gameState.status}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400">
                {gameState?.message || "Esperando lanzamiento de Minecraft en el sandbox"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isRunning && (
              <button
                type="button"
                onClick={onStopGame}
                disabled={isStopping}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-rose-600/90 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-60"
              >
                <Square className="h-3.5 w-3.5 fill-white" />
                <span>{isStopping ? "Deteniendo..." : "Detener juego"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar consola"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Banner de diagnóstico de crash (solo sugerencia, sin arreglos automáticos) */}
        {crashReport && (
          <div className="border-b border-rose-400/35 bg-rose-950/45 px-5 py-3 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-rose-100">Crash detectado</span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        crashReport.category === "openGlGpu"
                          ? "border-amber-400/40 bg-amber-500/20 text-amber-200"
                          : crashReport.category === "ram"
                            ? "border-sky-400/40 bg-sky-500/20 text-sky-200"
                            : crashReport.category === "modConflict"
                              ? "border-fuchsia-400/40 bg-fuchsia-500/20 text-fuchsia-200"
                              : "border-white/20 bg-white/10 text-slate-200"
                      }`}
                    >
                      {crashReport.categoryLabel}
                    </span>
                    {crashReport.exitCode != null && (
                      <span className="font-mono text-[10px] text-rose-200/80">
                        exit {crashReport.exitCode}
                      </span>
                    )}
                  </div>
                  <p className="text-rose-50">{crashReport.summary}</p>
                  <p className="text-[11px] text-rose-100/80">
                    <strong>Sugerencia:</strong> {crashReport.suggestion}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowCrashDetails((v) => !v)}
                  className="cursor-pointer rounded-lg border border-rose-300/35 bg-rose-500/20 px-3 py-1.5 text-[11px] font-semibold text-rose-100 transition hover:bg-rose-500/30"
                >
                  {showCrashDetails ? "Ocultar detalles" : "Ver detalles"}
                </button>
                {onDismissCrash && (
                  <button
                    type="button"
                    onClick={onDismissCrash}
                    aria-label="Cerrar diagnóstico"
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {showCrashDetails && (
              <div className="mt-3 space-y-2 rounded-xl border border-white/10 bg-black/50 p-3">
                {crashReport.hsErrPath && (
                  <div className="font-mono text-[10px] text-amber-200">
                    Archivo hs_err: {crashReport.hsErrPath}
                  </div>
                )}
                {crashReport.duplicateMods.length > 0 && (
                  <div className="text-[11px] text-fuchsia-200">
                    <strong>Duplicados en mods/:</strong>{" "}
                    {crashReport.duplicateMods
                      .map((d) => `${d.modKey} (${d.files.join(", ")})`)
                      .join(" · ")}
                  </div>
                )}
                <pre className="galaxy-scrollbar max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-[10.5px] leading-relaxed text-rose-100/90 select-text">
                  {crashReport.logExcerpt || "Sin fragmento adicional de log."}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Barra de progreso de descarga y verificación SHA-1 */}
        {progress && progress.stage !== "ready" && (
          <div className="border-b border-white/10 bg-violet-950/25 px-5 py-3">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-violet-200">{progress.message}</span>
              <div className="flex shrink-0 items-center gap-2">
                <span className="font-mono text-[11px] text-slate-300">
                  {progress.completed}/{progress.total}
                  {progress.totalBytes > 0
                    ? ` · ${formatBytes(progress.bytesDownloaded)} / ${formatBytes(progress.totalBytes)}`
                    : ""}
                  {" · "}
                  {Math.round(progress.percent)}%
                </span>
                {onCancelDownload && gameState?.status === "preparing" && (
                  <button
                    type="button"
                    onClick={onCancelDownload}
                    className="cursor-pointer rounded-md border border-rose-400/40 bg-rose-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/35"
                  >
                    Cancelar descarga
                  </button>
                )}
              </div>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet-500 via-fuchsia-500 to-sky-400 transition-all duration-200"
                style={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }}
              />
            </div>
          </div>
        )}

        {/* Controles y filtros */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-black/25 px-5 py-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            {(["all", "stdout", "stderr", "system"] as const).map((stream) => (
              <button
                key={stream}
                type="button"
                onClick={() => setStreamFilter(stream)}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  streamFilter === stream
                    ? "bg-violet-500/30 text-white border border-violet-400/40"
                    : "text-slate-400 hover:bg-white/10 hover:text-slate-200 border border-transparent"
                }`}
              >
                {stream === "all" ? `Todos (${logs.length})` : stream}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filtrar logs..."
                className="w-48 rounded-lg border border-white/10 bg-black/35 py-1 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-violet-400/50 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowRawXml((v) => !v)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] transition ${
                showRawXml
                  ? "border-amber-400/40 bg-amber-500/15 text-amber-200"
                  : "border-white/10 bg-white/5 text-slate-400"
              }`}
            >
              XML crudo
            </button>

            <button
              type="button"
              onClick={() => setAutoScroll((v) => !v)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] transition ${
                autoScroll
                  ? "border-sky-400/40 bg-sky-500/15 text-sky-200"
                  : "border-white/10 bg-white/5 text-slate-400"
              }`}
            >
              <ArrowDownToLine className="h-3 w-3" />
              Auto-scroll
            </button>

            <button
              type="button"
              onClick={onClearLogs}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              <Trash2 className="h-3 w-3" />
              Limpiar
            </button>
          </div>
        </div>

        {/* Salida de consola */}
        <div
          ref={scrollRef}
          className="galaxy-scrollbar flex-1 overflow-y-auto bg-[#04050e]/85 p-4 font-mono text-[11.5px] leading-relaxed select-text"
        >
          {filteredLogs.length === 0 ? (
            <div className="flex h-full items-center justify-center text-slate-500">
              No hay líneas registradas todavía. Lanza Minecraft Vanilla para ver stdout/stderr en tiempo real.
            </div>
          ) : (
            filteredLogs.map((entry) => {
              const colorClass =
                entry.stream === "stderr"
                  ? "text-rose-300"
                  : entry.stream === "system"
                    ? "text-violet-300"
                    : entry.level === "WARN"
                      ? "text-amber-200"
                      : "text-slate-200";
              return (
                <div key={entry.key} className="flex gap-2 py-0.5">
                  <span className="shrink-0 text-[10px] uppercase text-slate-500">
                    [{entry.stream}]
                  </span>
                  <span className={`break-all whitespace-pre-wrap ${colorClass}`}>
                    {entry.text}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
