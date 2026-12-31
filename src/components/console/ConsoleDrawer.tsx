import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowDownToLine, Search, Square, Terminal, Trash2, X } from "lucide-react";
import { appT } from "../../i18n/app";
import type { CrashReport, GameLogEvent, GameStateEvent, LaunchProgressEvent } from "../../lib/tauri";

interface ConsoleDrawerProps {
  open: boolean;
  onClose: () => void;
  language?: string;
  logs: GameLogEvent[];
  onClearLogs: () => void;
  gameState: GameStateEvent | null;
  progress: LaunchProgressEvent | null;
  crashReport?: CrashReport | null;
  onDismissCrash?: () => void;
  onCrashAction?: (action: string, report: CrashReport) => void;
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
  language = "es",
  logs,
  onClearLogs,
  gameState,
  progress,
  crashReport = null,
  onDismissCrash,
  onCrashAction,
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

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#09090B]/84 p-4">
      <div className="flex h-[80vh] w-full max-w-5xl flex-col overflow-hidden rounded-[10px] border border-[#27272A] bg-[#111113] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1F1F23] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-[7px] border border-[#27272A] bg-[#18181B]">
              <Terminal className="h-4 w-4 text-[#A1A1AA]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#FAFAFA]">Consola</h2>
                {gameState && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        isRunning
                          ? "bg-[#FAFAFA]"
                          : gameState.status === "error"
                            ? "bg-[#27272A]"
                            : "bg-[#71717A]"
                      }`}
                    />
                    {gameState.status}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#71717A]">
                {gameState?.message || "Esperando lanzamiento"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isRunning && (
              <button
                type="button"
                onClick={onStopGame}
                disabled={isStopping}
                className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-medium hover:border-[#FAFAFA] hover:bg-[#27272A] hover:text-[#FAFAFA] disabled:opacity-60"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>{isStopping ? "Deteniendo..." : "Detener"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar consola"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[#71717A] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Banner de diagnóstico de crash */}
        {crashReport && (
          <div className="border-b border-[#FAFAFA]/35 bg-[#18181B] px-5 py-3 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FAFAFA]" />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#FAFAFA]">{appT(language, "console.crashTitle")}</span>
                    <span className="rounded-[5px] border border-[#27272A] bg-[#111113] px-2 py-0.5 text-[10px] font-medium text-[#A1A1AA]">
                      {crashReport.categoryLabel}
                    </span>
                    {crashReport.exitCode != null && (
                      <span className="tabular-nums font-mono text-[10px] text-[#71717A]">
                        exit {crashReport.exitCode}
                      </span>
                    )}
                  </div>
                  <p className="text-[#FAFAFA]">{crashReport.summary}</p>
                  <p className="text-[11px] text-[#A1A1AA]">
                    {crashReport.suggestion}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {crashReport.recommendedAction && onCrashAction && (
                  <button
                    type="button"
                    onClick={() => onCrashAction(crashReport.recommendedAction!, crashReport)}
                    className="obs-btn-primary cursor-pointer px-3 py-1.5 text-[11px] font-semibold"
                  >
                    {crashReport.recommendedAction === "download-java"
                      ? "Descargar Java compatible"
                      : crashReport.recommendedAction === "open-mods"
                        ? "Abrir carpeta de mods"
                        : crashReport.recommendedAction === "adjust-ram"
                          ? "Ajustar RAM"
                          : "Exportar diagnóstico"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowCrashDetails((v) => !v)}
                  className="obs-btn-secondary cursor-pointer px-3 py-1.5 text-[11px] font-medium"
                >
                  {showCrashDetails ? appT(language, "console.hideLog") : appT(language, "console.showLog")}
                </button>
                {onDismissCrash && (
                  <button
                    type="button"
                    onClick={onDismissCrash}
                    aria-label="Cerrar diagnóstico"
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] hover:bg-[#27272A] hover:text-[#FAFAFA]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {showCrashDetails && (
              <div className="mt-3 space-y-2 rounded-[8px] border border-[#27272A] bg-[#09090B] p-3">
                {crashReport.hsErrPath && (
                  <div className="font-mono text-[10px] text-[#A1A1AA]">
                    {crashReport.hsErrPath}
                  </div>
                )}
                {crashReport.duplicateMods.length > 0 && (
                  <div className="text-[11px] text-[#FAFAFA]">
                    <strong>Duplicados:</strong>{" "}
                    {crashReport.duplicateMods
                      .map((d) => `${d.modKey} (${d.files.join(", ")})`)
                      .join(" · ")}
                  </div>
                )}
                <pre className="galaxy-scrollbar max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-[10.5px] leading-relaxed text-[#FAFAFA] select-text">
                  {crashReport.logExcerpt || "Sin fragmento adicional de log."}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Barra de progreso */}
        {progress && progress.stage !== "ready" && (
          <div className="border-b border-[#1F1F23] bg-[#09090B] px-5 py-3">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-[#FAFAFA]">{progress.message}</span>
              <div className="flex shrink-0 items-center gap-2">
                <span className="tabular-nums font-mono text-[11px] text-[#A1A1AA]">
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
                    className="obs-btn-secondary cursor-pointer px-2.5 py-0.5 text-[11px] hover:border-[#FAFAFA]/60 hover:text-[#FAFAFA]"
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-[#27272A]">
              <div
                className="h-full rounded-full bg-[#FAFAFA] transition-all duration-200"
                style={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }}
              />
            </div>
          </div>
        )}

        {/* Controles y filtros */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F1F23] bg-[#09090B] px-5 py-2.5 text-xs">
          <div className="flex items-center gap-1">
            {(["all", "stdout", "stderr", "system"] as const).map((stream) => (
              <button
                key={stream}
                type="button"
                onClick={() => setStreamFilter(stream)}
                className={`cursor-pointer rounded-[6px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  streamFilter === stream
                    ? "bg-[#27272A] text-[#FAFAFA]"
                    : "text-[#71717A] hover:text-[#FAFAFA]"
                }`}
              >
                {stream === "all" ? `Todos (${logs.length})` : stream}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filtrar..."
                className="w-44 rounded-[7px] border border-[#27272A] bg-[#18181B] py-1 pl-8 pr-2.5 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowRawXml((v) => !v)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-[7px] border px-2.5 py-1 text-[11px] transition-colors ${
                showRawXml
                  ? "border-[#FAFAFA]/40 bg-[#27272A] text-[#FAFAFA]"
                  : "border-[#27272A] bg-[#18181B] text-[#71717A]"
              }`}
            >
              Raw
            </button>

            <button
              type="button"
              onClick={() => setAutoScroll((v) => !v)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-[7px] border px-2.5 py-1 text-[11px] transition-colors ${
                autoScroll
                  ? "border-[#FAFAFA]/40 bg-[#27272A] text-[#FAFAFA]"
                  : "border-[#27272A] bg-[#18181B] text-[#71717A]"
              }`}
            >
              <ArrowDownToLine className="h-3 w-3" />
              Seguir
            </button>

            <button
              type="button"
              onClick={onClearLogs}
              className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1 px-2.5 py-1 text-[11px]"
            >
              <Trash2 className="h-3 w-3" />
              Limpiar
            </button>
          </div>
        </div>

        {/* Salida de consola */}
        <div
          ref={scrollRef}
          className="galaxy-scrollbar flex-1 overflow-y-auto bg-[#09090B] p-4 font-mono text-[11.5px] leading-relaxed select-text"
        >
          {filteredLogs.length === 0 ? (
            <div className="flex h-full items-center justify-center text-[#71717A]">
              No hay líneas registradas todavía.
            </div>
          ) : (
            filteredLogs.map((entry) => {
              const colorClass =
                entry.stream === "stderr"
                  ? "text-[#FAFAFA]"
                  : entry.stream === "system"
                    ? "text-[#A1A1AA]"
                    : entry.level === "WARN"
                      ? "text-[#FAFAFA]"
                      : "text-[#FAFAFA]";
              return (
                <div key={entry.key} className="flex gap-2 py-0.5">
                  <span className="shrink-0 text-[10px] uppercase text-[#27272A]">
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
