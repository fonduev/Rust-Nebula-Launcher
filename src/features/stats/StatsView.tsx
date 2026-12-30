import { EmptyState, useEscape } from "../../components/ui/Feedback";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Cpu,
  HardDrive,
  MemoryStick,
  Monitor,
  MoreHorizontal,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { FloatingMenu } from "../../components/ui/FloatingMenu";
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
  useEscape(confirmResetOpen, () => setConfirmResetOpen(false));
  useEscape(cleanerOpen, () => setCleanerOpen(false));
  const [cleanerBusy, setCleanerBusy] = useState(false);
  const [cleanerPreview, setCleanerPreview] = useState<CleanerPreview | null>(null);
  const [cleanerResult, setCleanerResult] = useState<CleanerResult | null>(null);
  const [cleanerError, setCleanerError] = useState<string | null>(null);
  const [moreMenuAnchor, setMoreMenuAnchor] = useState<HTMLElement | null>(null);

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
    <div className="galaxy-scrollbar relative z-10 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-6 pt-4">
      {/* Encabezado limpio: ícono Actualizar + menú ⋯ (Limpiador / Reiniciar) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] px-5 py-3">
        <h1 className="font-display text-lg font-semibold text-[#FAFAFA]">Estadísticas</h1>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={loading}
            title="Actualizar"
            aria-label="Actualizar estadísticas"
            onClick={() => void loadAll()}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>

          <button
            type="button"
            aria-label="Más opciones"
            aria-haspopup="menu"
            aria-expanded={Boolean(moreMenuAnchor)}
            onClick={(e) => {
              const el = e.currentTarget;
              setMoreMenuAnchor((prev) => (prev ? null : el));
            }}
            className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA] ${
              moreMenuAnchor ? "bg-[#27272A] text-[#FAFAFA]" : ""
            }`}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          <FloatingMenu
            open={Boolean(moreMenuAnchor)}
            anchorEl={moreMenuAnchor}
            onClose={() => setMoreMenuAnchor(null)}
            align="right"
            width={206}
            items={[
              {
                label: "Limpiador",
                icon: <HardDrive className="h-3.5 w-3.5" />,
                onClick: () => void openCleanerPreview(),
              },
              {
                label: "Reiniciar estadísticas",
                icon: <Trash2 className="h-3.5 w-3.5" />,
                danger: true,
                dividerBefore: true,
                onClick: () => setConfirmResetOpen(true),
              },
            ]}
          />
        </div>
      </div>

      {error && (
        <div className="rounded-[8px] border border-[#FAFAFA]/40 bg-[#111113] px-4 py-2 text-xs text-[#FAFAFA]">
          {error}
        </div>
      )}

      {/* Hardware del sistema */}
      <section className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-[10px] border border-[#1F1F23] bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-[#71717A]">
            <span className="flex items-center gap-1.5">
              <Cpu className="h-3.5 w-3.5" />
              CPU
            </span>
            <span className="tabular-nums text-[#A1A1AA]">
              {hardware ? `${hardware.cpuUsagePercent.toFixed(1)}%` : "—"}
            </span>
          </div>
          <div className="mt-2 truncate text-sm font-medium text-[#FAFAFA]" title={hardware?.cpuName}>
            {hardware?.cpuName ?? "Cargando..."}
          </div>
          <div className="tabular-nums mt-1 text-[11px] text-[#71717A]">
            {hardware
              ? `${hardware.cpuPhysicalCores ?? "?"} núcleos · ${hardware.cpuCores} hilos`
              : "—"}
          </div>
          <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-[#1F1F23]">
            <div
              className="h-full rounded-full bg-[#FAFAFA] transition-all"
              style={{ width: `${Math.min(100, hardware?.cpuUsagePercent ?? 0)}%` }}
            />
          </div>
        </div>

        <div className="rounded-[10px] border border-[#1F1F23] bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-[#71717A]">
            <span className="flex items-center gap-1.5">
              <Monitor className="h-3.5 w-3.5" />
              GPU
            </span>
            <span className="tabular-nums text-[#A1A1AA]">
              {primaryGpu?.vramMb ? `${(primaryGpu.vramMb / 1024).toFixed(1)} GB` : "—"}
            </span>
          </div>
          <div className="mt-2 truncate text-sm font-medium text-[#FAFAFA]" title={primaryGpu?.name}>
            {primaryGpu?.name ?? (loading ? "Cargando..." : "No detectada")}
          </div>
          <div className="mt-1 truncate text-[11px] text-[#71717A]">
            {hardware && hardware.gpus.length > 1
              ? `+ ${hardware.gpus.slice(1).map((g) => g.name).join(", ")}`
              : hardware?.osVersion ?? "—"}
          </div>
        </div>

        <div className="rounded-[10px] border border-[#1F1F23] bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-[#71717A]">
            <span className="flex items-center gap-1.5">
              <MemoryStick className="h-3.5 w-3.5" />
              RAM
            </span>
            <span className="tabular-nums text-[#A1A1AA]">
              {hardware ? `${hardware.ramUsagePercent.toFixed(1)}%` : "—"}
            </span>
          </div>
          <div className="tabular-nums mt-2 text-sm font-medium text-[#FAFAFA]">
            {hardware
              ? `${(hardware.ramUsedMb / 1024).toFixed(1)} / ${(hardware.ramTotalMb / 1024).toFixed(1)} GB`
              : "Cargando..."}
          </div>
          <div className="tabular-nums mt-1 text-[11px] text-[#71717A]">
            {hardware ? `${hardware.ramUsedMb} MB en uso` : "—"}
          </div>
          <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-[#1F1F23]">
            <div
              className="h-full rounded-full bg-[#FAFAFA] transition-all"
              style={{ width: `${Math.min(100, hardware?.ramUsagePercent ?? 0)}%` }}
            />
          </div>
        </div>

        <div className="rounded-[10px] border border-[#1F1F23] bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-[#71717A]">
            <span className="flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5" />
              Encendido
            </span>
            <span className="text-[#A1A1AA]">{hardware?.cpuArch ?? "—"}</span>
          </div>
          <div className="tabular-nums mt-2 text-sm font-medium text-[#FAFAFA]">
            {hardware ? formatUptime(hardware.uptimeSeconds) : "Cargando..."}
          </div>
          <div className="mt-1 truncate text-[11px] text-[#71717A]">
            {hardware?.osVersion ?? "—"}
          </div>
        </div>
      </section>

      {/* KPIs principales */}
      <section className="grid grid-cols-2 gap-4 px-1 py-2 lg:grid-cols-4">
        <div className="border-b border-[#1F1F23] pb-3">
          <div className="font-display tabular-nums text-4xl font-semibold leading-none tracking-tight text-[#FAFAFA] xl:text-5xl">
            {stats ? formatMinutes(stats.totalPlayTimeMinutes) : "—"}
          </div>
          <div className="mt-2 text-xs text-[#71717A]">Tiempo total</div>
        </div>

        <div className="border-b border-[#1F1F23] pb-3">
          <div className="font-display tabular-nums text-4xl font-semibold leading-none tracking-tight text-[#FAFAFA] xl:text-5xl">
            {stats ? stats.totalSessions : "—"}
          </div>
          <div className="mt-2 text-xs text-[#71717A]">Sesiones</div>
        </div>

        <div className="border-b border-[#1F1F23] pb-3">
          <div className="font-display tabular-nums text-4xl font-semibold leading-none tracking-tight text-[#FAFAFA] xl:text-5xl">
            {stats ? formatMinutes(stats.last7DaysMinutes) : "—"}
          </div>
          <div className="tabular-nums mt-2 text-xs text-[#71717A]">
            Últimos 7 días{stats ? ` · ${stats.last7DaysSessions} ses.` : ""}
          </div>
        </div>

        <div className="border-b border-[#1F1F23] pb-3">
          <div className="font-display text-3xl font-semibold leading-none tracking-tight text-[#FAFAFA] xl:text-4xl">
            {stats ? formatIsoShort(stats.lastPlayedDate) : "—"}
          </div>
          <div className="mt-2 text-xs text-[#71717A]">
            Última partida{stats?.firstLaunchDate ? ` · desde ${formatIsoShort(stats.firstLaunchDate)}` : ""}
          </div>
        </div>
      </section>

      {/* Gráfica 7 días + Top instancias */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="flex flex-col rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-medium text-[#FAFAFA]">Últimos 7 días</h2>
            <span className="tabular-nums text-[11px] text-[#71717A]">
              {stats ? `${stats.last7DaysMinutes} min · ${stats.last7DaysSessions} sesiones` : "—"}
            </span>
          </div>

          <div className="flex h-52 items-end gap-3 px-1 pb-2 pt-6">
            {(stats?.daily7Days ?? []).map((day) => {
              const pct = day.minutes > 0 ? Math.max(8, (day.minutes / maxDailyMinutes) * 100) : 2;
              return (
                <div
                  key={day.dateKey}
                  className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
                  title={`${day.dateKey}: ${day.minutes} min (${day.sessions} sesiones)`}
                >
                  <span className="tabular-nums text-[10px] text-[#A1A1AA]">
                    {day.minutes > 0 ? `${day.minutes}m` : ""}
                  </span>
                  <div className="flex w-full flex-1 items-end justify-center">
                    <div
                      className={`w-full max-w-[52px] rounded-t-[5px] transition-all ${
                        day.minutes > 0 ? "bg-[#FAFAFA]" : "bg-[#1F1F23]"
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <div className="text-center leading-tight">
                    <div className="text-[10px] text-[#A1A1AA]">{day.label}</div>
                    <div className="tabular-nums text-[9px] text-[#71717A]">{day.sessions}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 lg:col-span-5">
          <h2 className="mb-3 text-sm font-medium text-[#FAFAFA]">Instancias más jugadas</h2>

          <div className="flex flex-1 flex-col gap-2">
            {stats && stats.topVersions.length > 0 ? (
              stats.topVersions.map((ver) => {
                const maxVer = Math.max(1, stats.topVersions[0].playTimeMinutes);
                const wPct = Math.max(4, (ver.playTimeMinutes / maxVer) * 100);
                return (
                  <div key={ver.name} className="rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-[#FAFAFA]">{ver.name}</span>
                      <span className="tabular-nums shrink-0 text-[11px] text-[#A1A1AA]">
                        {formatMinutes(ver.playTimeMinutes)} · {ver.sessions}
                      </span>
                    </div>
                    <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#1F1F23]">
                      <div
                        className="h-full rounded-full bg-[#FAFAFA]"
                        style={{ width: `${wPct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <EmptyState icon={RefreshCw} text="Aquí verás tus instancias después de jugar." />
            )}
          </div>
        </div>
      </section>

      {/* Historial + Espacio en disco */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="flex flex-col rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-medium text-[#FAFAFA]">Historial reciente</h2>
            <span className="tabular-nums text-[11px] text-[#71717A]">
              {stats?.recentSessions.length ?? 0} partidas
            </span>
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
                    className="flex items-center justify-between gap-2 rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[#FAFAFA]">{ses.version || "Vanilla"}</div>
                      <div className="tabular-nums text-[10px] text-[#71717A]">{ses.date}</div>
                    </div>
                    <span className="tabular-nums shrink-0 rounded-[5px] border border-[#27272A] bg-[#18181B] px-2 py-0.5 text-[11px] font-medium text-[#FAFAFA]">
                      {durText}
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="rounded-[8px] border border-dashed border-[#27272A] bg-[#09090B] p-4 text-center text-[#71717A]">
                Sin partidas recientes.
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-medium text-[#FAFAFA]">Espacio en disco</h2>
            <span className="tabular-nums text-[11px] text-[#71717A]">
              {formatBytes(diskUsage.reduce((acc, i) => acc + i.totalBytes, 0))}
            </span>
          </div>

          <div className="galaxy-scrollbar max-h-60 flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
            {diskUsage.length > 0 ? (
              (() => {
                const maxDisk = Math.max(1, diskUsage[0].totalBytes);
                return diskUsage.map((item) => {
                  const pct = Math.max(2, (item.totalBytes / maxDisk) * 100);
                  return (
                    <div key={item.folderName} className="rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-[#FAFAFA]">{item.name}</span>
                        <span className="tabular-nums shrink-0 text-[11px] text-[#A1A1AA]">
                          {formatBytes(item.totalBytes)}
                        </span>
                      </div>
                      <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#1F1F23]">
                        <div
                          className="h-full rounded-full bg-[#FAFAFA]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="tabular-nums mt-1.5 flex flex-wrap gap-3 text-[10px] text-[#71717A]">
                        <span>Mundos {formatBytes(item.savesBytes)}</span>
                        <span>Mods {formatBytes(item.modsBytes)}</span>
                        <span>Otros {formatBytes(item.otherBytes)}</span>
                      </div>
                    </div>
                  );
                });
              })()
            ) : (
              <div className="rounded-[8px] border border-dashed border-[#27272A] bg-[#09090B] p-4 text-center text-[#71717A]">
                Sin instancias para analizar.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Modal confirmar reinicio */}
      {confirmResetOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090B]/82 p-4">
          <div className="w-full max-w-md space-y-4 rounded-[10px] border border-[#27272A] bg-[#111113] p-5 shadow-2xl">
            <h2 className="text-base font-semibold text-[#FAFAFA]">¿Reiniciar estadísticas?</h2>
            <p className="text-xs leading-relaxed text-[#A1A1AA]">
              Se borrarán el tiempo total jugado, las sesiones y el historial local. Esta acción no se puede deshacer.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="obs-btn-secondary cursor-pointer px-3.5 py-2 text-xs font-medium"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={resetBusy}
                onClick={() => void handleConfirmResetStats()}
                className="cursor-pointer rounded-[8px] bg-[#27272A] px-4 py-2 text-xs font-semibold text-[#FAFAFA] hover:opacity-90 disabled:opacity-50"
              >
                {resetBusy ? "Reiniciando..." : "Reiniciar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Limpiador */}
      {cleanerOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090B]/82 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-[10px] border border-[#27272A] bg-[#111113] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1F1F23] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <HardDrive className="h-4 w-4 text-[#A1A1AA]" />
                <div>
                  <h2 className="text-sm font-semibold text-[#FAFAFA]">Limpiador</h2>
                  <p className="text-[11px] text-[#71717A]">
                    Vista previa de cachés y temporales antes de borrar
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCleanerOpen(false)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="galaxy-scrollbar flex-1 space-y-3 overflow-y-auto p-5 text-xs">
              <div className="flex items-center gap-2 rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3 py-2 text-[#A1A1AA]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#FAFAFA]" />
                <span>Tus mundos, mods y configuraciones están protegidos y nunca se tocan.</span>
              </div>

              {cleanerError && (
                <div className="rounded-[8px] border border-[#FAFAFA]/40 bg-[#18181B] px-3 py-2 text-[#FAFAFA]">
                  {cleanerError}
                </div>
              )}

              {cleanerResult && (
                <div className="rounded-[8px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-[#FAFAFA]">
                  Limpieza completada: <strong className="tabular-nums">{cleanerResult.deletedFiles}</strong> archivos borrados (
                  <strong className="tabular-nums">{formatBytes(cleanerResult.freedBytes)}</strong> liberados).
                </div>
              )}

              {cleanerBusy && !cleanerPreview ? (
                <div className="py-8 text-center text-[#71717A]">Analizando archivos...</div>
              ) : cleanerPreview && cleanerPreview.totalFiles === 0 ? (
                <div className="rounded-[8px] border border-dashed border-[#27272A] bg-[#09090B] py-8 text-center text-[#71717A]">
                  No hay archivos temporales ni caché para limpiar.
                </div>
              ) : cleanerPreview ? (
                <>
                  <div className="flex items-center justify-between rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3.5 py-2.5">
                    <span className="text-[#A1A1AA]">Total a liberar</span>
                    <span className="tabular-nums text-sm font-semibold text-[#FAFAFA]">
                      {cleanerPreview.totalFiles} archivos · {formatBytes(cleanerPreview.totalBytes)}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {cleanerPreview.byScope.map((g) => (
                      <div
                        key={g.scope}
                        className="flex items-center justify-between rounded-[7px] border border-[#1F1F23] bg-[#09090B] px-3 py-1.5"
                      >
                        <span className="font-medium text-[#FAFAFA]">{g.scope}</span>
                        <span className="tabular-nums text-[11px] text-[#A1A1AA]">
                          {g.fileCount} arch. · {formatBytes(g.sizeBytes)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1 rounded-[8px] border border-[#1F1F23] bg-[#09090B] p-2.5 font-mono text-[10px] text-[#A1A1AA]">
                    {cleanerPreview.items.slice(0, 60).map((item) => (
                      <div key={item.relPath} className="flex items-center justify-between gap-2">
                        <span className="truncate">{item.relPath}</span>
                        <span className="tabular-nums shrink-0 text-[#71717A]">{formatBytes(item.sizeBytes)}</span>
                      </div>
                    ))}
                    {cleanerPreview.items.length > 60 && (
                      <div className="pt-1 text-[#71717A]">
                        … y {cleanerPreview.items.length - 60} archivos más.
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#1F1F23] px-5 py-3">
              <button
                type="button"
                onClick={() => setCleanerOpen(false)}
                className="obs-btn-secondary cursor-pointer px-3.5 py-2 text-xs font-medium"
              >
                Cerrar
              </button>
              <button
                type="button"
                disabled={cleanerBusy || !cleanerPreview || cleanerPreview.totalFiles === 0}
                onClick={() => void handleConfirmCleanup()}
                className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {cleanerBusy ? "Limpiando..." : "Limpiar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
