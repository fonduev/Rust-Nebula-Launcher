import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Clock,
  Cpu,
  HardDrive,
  MemoryStick,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  executeCleanup,
  getInstancesDiskUsage,
  getStatsDashboard,
  getSystemHardware,
  previewCleanup,
  resetStats,
  type CleanerPreview,
  type CleanerResult,
  type InstanceDiskUsage,
  type StatsDashboard,
  type SystemHardwareInfo,
} from "../../lib/tauri";

function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} m`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatUptime(secs: number): string {
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function formatIsoShort(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export const StatsView: React.FC = () => {
  const [hardware, setHardware] = useState<SystemHardwareInfo | null>(null);
  const [stats, setStats] = useState<StatsDashboard | null>(null);
  const [diskUsage, setDiskUsage] = useState<InstanceDiskUsage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  const [cleanerOpen, setCleanerOpen] = useState(false);
  const [cleanerBusy, setCleanerBusy] = useState(false);
  const [cleanerPreview, setCleanerPreview] = useState<CleanerPreview | null>(null);
  const [cleanerResult, setCleanerResult] = useState<CleanerResult | null>(null);
  const [cleanerError, setCleanerError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [hw, dash, disk] = await Promise.all([
        getSystemHardware(),
        getStatsDashboard(new Date().getTimezoneOffset()),
        getInstancesDiskUsage(),
      ]);
      setHardware(hw);
      setStats(dash);
      setDiskUsage(disk);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const handleConfirmResetStats = async () => {
    setResetBusy(true);
    setError(null);
    try {
      await resetStats();
      setConfirmResetOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setResetBusy(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openCleanerPreview = async () => {
    setCleanerOpen(true);
    setCleanerBusy(true);
    setCleanerResult(null);
    setCleanerError(null);
    try {
      const preview = await previewCleanup();
      setCleanerPreview(preview);
    } catch (err) {
      setCleanerError(err instanceof Error ? err.message : String(err));
    } finally {
      setCleanerBusy(false);
    }
  };

  const handleConfirmCleanup = async () => {
    if (!cleanerPreview || cleanerPreview.items.length === 0) return;
    setCleanerBusy(true);
    setCleanerError(null);
    try {
      const relPaths = cleanerPreview.items.map((item) => item.relPath);
      const res = await executeCleanup(relPaths);
      setCleanerResult(res);
      const updatedPreview = await previewCleanup();
      setCleanerPreview(updatedPreview);
    } catch (err) {
      setCleanerError(err instanceof Error ? err.message : String(err));
    } finally {
      setCleanerBusy(false);
    }
  };

  const maxDailyMinutes = useMemo(() => {
    if (!stats) return 1;
    return Math.max(1, ...stats.daily7Days.map((d) => d.minutes));
  }, [stats]);

  const primaryGpu = hardware?.gpus?.[0] ?? null;

  return (
    <div className="galaxy-scrollbar relative z-10 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-6 pt-3">
      {/* Encabezado */}
      <div className="galaxy-glass hud-edge-cyan flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-cyan-400/35 bg-cyan-500/15 shadow-[0_0_20px_rgba(34,211,238,0.18)]">
            <BarChart3 className="h-5 w-5 text-cyan-200" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-white">Estadísticas y Limpiador</h1>
            <p className="text-[11px] text-slate-400">
              Hardware en vivo (<code>sysinfo</code>), registro local en <code>stats.json</code> y limpieza segura de sandbox
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAll()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-xs font-medium text-white transition hover:bg-white/15 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </button>
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/25"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Reiniciar estadísticas
          </button>
          <button
            type="button"
            onClick={() => void openCleanerPreview()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3.5 py-2 text-xs font-semibold text-white shadow-[0_0_16px_rgba(245,158,11,0.3)] transition hover:brightness-110"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Limpiador
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-4 py-2 text-xs text-rose-100">
          {error}
        </div>
      )}

      {/* Hardware del sistema */}
      <section className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className="galaxy-glass hud-edge-cyan rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Cpu className="h-3.5 w-3.5 text-cyan-300" />
              CPU
            </span>
            <span className="font-mono text-cyan-200">
              {hardware ? `${hardware.cpuUsagePercent.toFixed(1)}%` : "—"}
            </span>
          </div>
          <div className="mt-2 truncate text-[15px] font-semibold text-white" title={hardware?.cpuName}>
            {hardware?.cpuName ?? "Sondeando hardware..."}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {hardware
              ? `${hardware.cpuPhysicalCores ?? "?"} núcleos físicos · ${hardware.cpuCores} hilos · ${hardware.cpuFrequencyMhz} MHz`
              : "—"}
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-sky-400 transition-all"
              style={{ width: `${Math.min(100, hardware?.cpuUsagePercent ?? 0)}%` }}
            />
          </div>
        </div>

        <div className="galaxy-glass rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Monitor className="h-3.5 w-3.5 text-sky-300" />
              GPU
            </span>
            <span className="font-mono text-sky-200">
              {primaryGpu?.vramMb ? `${(primaryGpu.vramMb / 1024).toFixed(1)} GB VRAM` : hardware?.gpus.length ? `${hardware.gpus.length} adapt.` : "—"}
            </span>
          </div>
          <div className="mt-2 truncate text-[15px] font-semibold text-white" title={primaryGpu?.name}>
            {primaryGpu?.name ?? (loading ? "Sondeando hardware..." : "No detectada")}
          </div>
          <div className="mt-1 truncate text-[11px] text-slate-400">
            {hardware && hardware.gpus.length > 1
              ? `+ ${hardware.gpus.slice(1).map((g) => g.name).join(", ")}`
              : hardware?.osVersion ?? "Windows"}
          </div>
        </div>

        <div className="galaxy-glass rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <MemoryStick className="h-3.5 w-3.5 text-teal-300" />
              RAM
            </span>
            <span className="font-mono text-teal-200">
              {hardware ? `${hardware.ramUsagePercent.toFixed(1)}%` : "—"}
            </span>
          </div>
          <div className="mt-2 text-[15px] font-semibold text-white">
            {hardware
              ? `${(hardware.ramUsedMb / 1024).toFixed(1)} / ${(hardware.ramTotalMb / 1024).toFixed(1)} GB`
              : "Sondeando hardware..."}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {hardware ? `${hardware.ramUsedMb} MB en uso de ${hardware.ramTotalMb} MB` : "—"}
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-teal-300 transition-all"
              style={{ width: `${Math.min(100, hardware?.ramUsagePercent ?? 0)}%` }}
            />
          </div>
        </div>

        <div className="galaxy-glass rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-amber-300" />
              Uptime del sistema
            </span>
            <span className="font-mono text-amber-200">{hardware?.cpuArch ?? "—"}</span>
          </div>
          <div className="mt-2 text-[15px] font-semibold text-white">
            {hardware ? formatUptime(hardware.uptimeSeconds) : "Sondeando hardware..."}
          </div>
          <div className="mt-1 truncate text-[11px] text-slate-400">
            {hardware?.osVersion ?? "—"}
          </div>
        </div>
      </section>

      {/* KPIs de juego FLOTANTES (sin caja/card alrededor: tipografía display gigante sobre el fondo) */}
      <section className="grid grid-cols-2 gap-6 px-2 py-3 lg:grid-cols-4">
        <div className="border-b border-cyan-400/35 pb-3">
          <div className="font-display text-4xl font-bold leading-none tracking-tight text-white drop-shadow-[0_0_24px_rgba(34,211,238,0.2)] xl:text-5xl">
            {stats ? formatMinutes(stats.totalPlayTimeMinutes) : "—"}
          </div>
          <div className="mt-2 flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-cyan-300">
            <Clock className="h-3 w-3" />
            Tiempo total jugado
          </div>
        </div>

        <div className="border-b border-violet-400/35 pb-3">
          <div className="font-display text-4xl font-bold leading-none tracking-tight text-white xl:text-5xl">
            {stats ? stats.totalSessions : "—"}
          </div>
          <div className="mt-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-violet-300">
            Sesiones totales
          </div>
        </div>

        <div className="border-b border-teal-400/35 pb-3">
          <div className="font-display text-4xl font-bold leading-none tracking-tight text-cyan-300 drop-shadow-[0_0_24px_rgba(34,211,238,0.25)] xl:text-5xl">
            {stats ? formatMinutes(stats.last7DaysMinutes) : "—"}
          </div>
          <div className="mt-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-teal-300">
            Últimos 7 días{stats ? ` · ${stats.last7DaysSessions} ses.` : ""}
          </div>
        </div>

        <div className="border-b border-pink-400/35 pb-3">
          <div className="font-display text-3xl font-bold leading-none tracking-tight text-white xl:text-4xl">
            {stats ? formatIsoShort(stats.lastPlayedDate) : "—"}
          </div>
          <div className="mt-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-pink-300">
            Última partida · desde {stats ? formatIsoShort(stats.firstLaunchDate) : "—"}
          </div>
        </div>
      </section>

      {/* Gráfica 7 días + Top versiones */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="galaxy-glass hud-edge-cyan flex flex-col rounded-2xl p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-white">Actividad de los últimos 7 días</h2>
              <p className="text-[11px] text-slate-400">
                Minutos jugados y número de sesiones registrados al cerrar Minecraft
              </p>
            </div>
            <span className="rounded-md border border-cyan-400/25 bg-cyan-500/10 px-2.5 py-1 text-[10px] text-cyan-100">
              {stats ? `${stats.last7DaysMinutes} min / ${stats.last7DaysSessions} ses.` : "—"}
            </span>
          </div>

          <div className="flex h-52 items-end gap-3 px-1 pb-2 pt-6">
            {(stats?.daily7Days ?? []).map((day) => {
              const pct = day.minutes > 0 ? Math.max(8, (day.minutes / maxDailyMinutes) * 100) : 2;
              return (
                <div
                  key={day.dateKey}
                  className="group flex h-full flex-1 flex-col items-center justify-end gap-1.5"
                  title={`${day.dateKey}: ${day.minutes} min (${day.sessions} sesiones)`}
                >
                  <span className="font-mono text-[10px] text-slate-300">
                    {day.minutes > 0 ? `${day.minutes}m` : ""}
                  </span>
                  <div className="flex w-full flex-1 items-end">
                    <div
                      className={`w-full rounded-t-lg border transition-all ${
                        day.minutes > 0
                          ? "border-cyan-300/40 bg-gradient-to-t from-sky-700/80 via-cyan-500/85 to-teal-300/90 shadow-[0_0_16px_rgba(34,211,238,0.26)]"
                          : "border-white/5 bg-white/8"
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <div className="text-center leading-tight">
                    <div className="font-mono text-[10px] text-slate-200">{day.label}</div>
                    <div className="text-[9px] text-slate-500">{day.sessions} ses.</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="galaxy-glass flex flex-col rounded-3xl p-5 lg:col-span-5">
          <h2 className="text-base font-bold text-white">Instancias más jugadas</h2>
          <p className="mb-3 text-[11px] text-slate-400">
            Acumulado histórico leído de <code>stats.json</code>
          </p>

          <div className="flex flex-1 flex-col gap-2">
            {stats && stats.topVersions.length > 0 ? (
              stats.topVersions.map((ver) => {
                const maxVer = Math.max(1, stats.topVersions[0].playTimeMinutes);
                const wPct = Math.max(4, (ver.playTimeMinutes / maxVer) * 100);
                return (
                  <div key={ver.name} className="rounded-xl border border-white/8 bg-black/25 px-3 py-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-[13px] font-medium text-white">{ver.name}</span>
                      <span className="shrink-0 font-mono text-[11px] text-violet-200">
                        {formatMinutes(ver.playTimeMinutes)} · {ver.sessions} ses.
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-violet-500 to-sky-400"
                        style={{ width: `${wPct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="flex flex-1 items-center justify-center rounded-xl border border-white/10 bg-black/20 p-4 text-xs text-slate-400">
                Aún sin vuelos registrados.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Historial de sesiones (stats.history) + Analizador de espacio en disco */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="galaxy-glass flex flex-col rounded-3xl p-5 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-white">Historial de sesiones</h2>
              <p className="text-[11px] text-slate-400">
                Últimas {stats?.recentSessions.length ?? 0} partidas guardadas en <code>stats.history</code>
              </p>
            </div>
          </div>

          <div className="galaxy-scrollbar max-h-60 flex-1 space-y-1.5 overflow-y-auto pr-1 text-xs">
            {stats && stats.recentSessions.length > 0 ? (
              stats.recentSessions.map((ses, idx) => {
                const durText =
                  ses.durationSeconds != null && ses.durationSeconds < 60
                    ? `${ses.durationSeconds} s`
                    : formatMinutes(ses.durationMinutes);
                return (
                  <div
                    key={`${ses.startTime}-${ses.version}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/25 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white">{ses.version || "Vanilla"}</div>
                      <div className="text-[10px] text-slate-400">{ses.date}</div>
                    </div>
                    <span className="shrink-0 rounded-md bg-violet-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-violet-200">
                      {durText}
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="rounded-lg border border-white/10 bg-black/20 p-4 text-center text-slate-400">
                Sin registros de vuelo recientes.
              </div>
            )}
          </div>
        </div>

        <div className="galaxy-glass flex flex-col rounded-3xl p-5 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-white">Espacio en disco por instancia</h2>
              <p className="text-[11px] text-slate-400">
                Total: {formatBytes(diskUsage.reduce((acc, i) => acc + i.totalBytes, 0))} · Mundos / Mods / Otros
              </p>
            </div>
          </div>

          <div className="galaxy-scrollbar max-h-60 flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
            {diskUsage.length > 0 ? (
              (() => {
                const maxDisk = Math.max(1, diskUsage[0].totalBytes);
                return diskUsage.map((item) => {
                  const pct = Math.max(2, (item.totalBytes / maxDisk) * 100);
                  return (
                    <div key={item.folderName} className="rounded-xl border border-white/8 bg-black/25 px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-white">{item.name}</span>
                        <span className="shrink-0 font-mono text-[11px] text-sky-200">
                          {formatBytes(item.totalBytes)}
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-sky-400 to-violet-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="mt-1 flex flex-wrap gap-3 text-[10px] text-slate-400">
                        <span>Mundos: {formatBytes(item.savesBytes)}</span>
                        <span>Mods: {formatBytes(item.modsBytes)}</span>
                        <span>Otros: {formatBytes(item.otherBytes)}</span>
                      </div>
                    </div>
                  );
                });
              })()
            ) : (
              <div className="rounded-xl border border-white/10 bg-black/20 p-4 text-center text-slate-400">
                No se encontraron instancias para analizar.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Modal de confirmación Reiniciar estadísticas */}
      {confirmResetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04050d]/82 p-4">
          <div className="galaxy-glass-strong w-full max-w-md space-y-4 rounded-3xl border border-rose-400/35 p-5 shadow-2xl">
            <h2 className="text-base font-bold text-white">¿Reiniciar todas las estadísticas?</h2>
            <p className="text-xs leading-relaxed text-slate-300">
              Se pondrán en cero el tiempo total jugado, las sesiones, el historial y los datos por instancia en <code>stats.json</code>. Esta acción no se puede deshacer.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="cursor-pointer rounded-xl border border-white/15 bg-white/8 px-3.5 py-2 text-xs text-slate-200 hover:bg-white/15"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={resetBusy}
                onClick={() => void handleConfirmResetStats()}
                className="cursor-pointer rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {resetBusy ? "Reiniciando..." : "Sí, reiniciar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal del Limpiador */}
      {cleanerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04050d]/82 p-4">
          <div className="galaxy-glass flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/15 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-500/20">
                  <HardDrive className="h-4 w-4 text-amber-200" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">Limpiador seguro del sandbox</h2>
                  <p className="text-[11px] text-slate-400">
                    Vista previa de <code>cache/</code>, <code>.cache/</code> y temporales antes de borrar
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCleanerOpen(false)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="galaxy-scrollbar flex-1 space-y-3 overflow-y-auto p-5 text-xs">
              <div className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/12 px-3 py-2 text-emerald-100">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-300" />
                <span>
                  Protegidos siempre: <code>saves/</code>, <code>mods/</code>, <code>config/</code> (el limpiador nunca toca esas carpetas).
                </span>
              </div>

              {cleanerError && (
                <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-rose-100">
                  {cleanerError}
                </div>
              )}

              {cleanerResult && (
                <div className="rounded-xl border border-sky-400/35 bg-sky-500/15 px-3 py-2 text-sky-100">
                  Limpieza completada: <strong>{cleanerResult.deletedFiles}</strong> archivos borrados (
                  <strong>{formatBytes(cleanerResult.freedBytes)}</strong> liberados).
                  {cleanerResult.rejectedPaths.length > 0 &&
                    ` Rechazados por seguridad: ${cleanerResult.rejectedPaths.length}.`}
                </div>
              )}

              {cleanerBusy && !cleanerPreview ? (
                <div className="py-8 text-center text-slate-400">Escaneando sandbox...</div>
              ) : cleanerPreview && cleanerPreview.totalFiles === 0 ? (
                <div className="rounded-xl border border-white/10 bg-black/25 py-8 text-center text-slate-300">
                  No hay archivos de caché ni temporales para limpiar en el sandbox.
                </div>
              ) : cleanerPreview ? (
                <>
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/30 px-3.5 py-2.5">
                    <span className="text-slate-300">Total a liberar</span>
                    <span className="font-mono text-sm font-bold text-amber-200">
                      {cleanerPreview.totalFiles} archivos · {formatBytes(cleanerPreview.totalBytes)}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {cleanerPreview.byScope.map((g) => (
                      <div
                        key={g.scope}
                        className="flex items-center justify-between rounded-lg border border-white/8 bg-white/5 px-3 py-1.5"
                      >
                        <span className="font-medium text-white">{g.scope}</span>
                        <span className="font-mono text-[11px] text-slate-300">
                          {g.fileCount} arch. · {formatBytes(g.sizeBytes)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1 rounded-xl border border-white/10 bg-black/35 p-2.5 font-mono text-[10px] text-slate-300">
                    {cleanerPreview.items.slice(0, 60).map((item) => (
                      <div key={item.relPath} className="flex items-center justify-between gap-2">
                        <span className="truncate">{item.relPath}</span>
                        <span className="shrink-0 text-slate-400">{formatBytes(item.sizeBytes)}</span>
                      </div>
                    ))}
                    {cleanerPreview.items.length > 60 && (
                      <div className="pt-1 text-slate-500">
                        … y {cleanerPreview.items.length - 60} archivos más.
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-white/10 px-5 py-3">
              <button
                type="button"
                onClick={() => setCleanerOpen(false)}
                className="cursor-pointer rounded-xl border border-white/15 bg-white/8 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/15"
              >
                Cerrar
              </button>
              <button
                type="button"
                disabled={cleanerBusy || !cleanerPreview || cleanerPreview.totalFiles === 0}
                onClick={() => void handleConfirmCleanup()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {cleanerBusy ? "Limpiando..." : "Confirmar limpieza"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
