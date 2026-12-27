import React, { useMemo, useState } from "react";
import {
  ArrowUpRight,
  Camera,
  Clock,
  Download,
  Globe,
  LayoutGrid,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Square,
  Terminal,
  User,
} from "lucide-react";
import type { InstanceModalTab } from "../instances/WorldsOptionsModal";
import type {
  AppBootstrap,
  GameStateEvent,
  JavaDownloadProgressEvent,
  JavaRuntime,
  LaunchProgressEvent,
  SandboxInstance,
  StoredAccountMeta,
} from "../../lib/tauri";
import type { NavTab } from "../../components/layout/TopNav";
import { HeroSkinCanvas, type SkinPose } from "../../components/skin/HeroSkinCanvas";

interface HomeViewProps {
  bootstrap: AppBootstrap;
  activeMicrosoftAccount: StoredAccountMeta | null;
  activeNebulaAccount?: StoredAccountMeta | null;
  customSkinUrl?: string | null;
  selectedInstanceFolder: string | null;
  onSelectInstance: (folderName: string) => void;
  selectedVanillaVersion: string;
  onSelectVanillaVersion: (versionId: string) => void;
  offlineUsername: string;
  onChangeOfflineUsername: (name: string) => void;
  ramMb: number;
  onChangeRamMb: (ram: number) => void;
  onLaunchGame: (versionId: string, instanceFolder: string | null) => Promise<void>;
  onStopGame: () => Promise<void>;
  onCancelDownload?: () => Promise<void>;
  onOpenConsole: () => void;
  onOpenInstanceUtility: (instance: SandboxInstance, tab: InstanceModalTab) => void;
  onNavigate: (tab: NavTab) => void;
  gameState: GameStateEvent | null;
  progress: LaunchProgressEvent | null;
  launchError: string | null;
  isStopping: boolean;
  onDownloadJava?: (majorVersion: number) => Promise<void>;
  javaDownloadingMajor?: number | null;
  javaDownloadProgress?: JavaDownloadProgressEvent | null;
  javaDownloadError?: string | null;
  versionPanoramas?: Record<string, string>;
}

function isJavaCompatibleForMajor(requiredMajor: number, javas: JavaRuntime[]): boolean {
  if (javas.some((j) => j.majorVersion === requiredMajor)) return true;
  if (requiredMajor >= 17 && requiredMajor <= 21) {
    return javas.some((j) => j.majorVersion >= requiredMajor && j.majorVersion <= 21);
  }
  return false;
}

function formatPlaytime(minutes: number): string {
  if (!minutes || minutes <= 0) return "0 min";
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) return `${mins} min`;
  return mins > 0 ? `${hours} h ${mins} m` : `${hours} h`;
}

function formatLoaderLabel(loader: string, loaderVersion: string): string {
  if (!loader || loader.toLowerCase() === "vanilla") return "Vanilla";
  const cleanLoader = loader.charAt(0).toUpperCase() + loader.slice(1);
  return loaderVersion ? `${cleanLoader} ${loaderVersion}` : cleanLoader;
}

function formatBytesShort(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const HomeView: React.FC<HomeViewProps> = ({
  bootstrap,
  activeMicrosoftAccount,
  activeNebulaAccount = null,
  customSkinUrl,
  selectedInstanceFolder,
  onSelectInstance,
  selectedVanillaVersion,
  onSelectVanillaVersion,
  offlineUsername,
  onChangeOfflineUsername,
  ramMb,
  onChangeRamMb,
  onLaunchGame,
  onStopGame,
  onCancelDownload,
  onOpenConsole,
  onOpenInstanceUtility,
  onNavigate,
  gameState,
  progress,
  launchError,
  isStopping,
  onDownloadJava,
  javaDownloadingMajor = null,
  javaDownloadProgress = null,
  javaDownloadError = null,
  versionPanoramas = {},
}) => {
  const [pose, setPose] = useState<SkinPose>("idle");

  const instances = bootstrap.instances;
  const activeInstance: SandboxInstance | undefined =
    instances.find((item) => item.folderName === selectedInstanceFolder) ?? instances[0];

  const isRunning = gameState?.status === "running";
  const isPreparing = gameState?.status === "preparing";

  const recommendedRamMb = bootstrap.recommendedRamMb || 4096;
  const ramOptions = useMemo(() => {
    const set = new Set<number>([2048, 3072, 4096, 5120, 6144, 7168, 8192, 10240, 12288]);
    if (recommendedRamMb > 0) set.add(recommendedRamMb);
    if (ramMb > 0) set.add(ramMb);
    return Array.from(set).sort((a, b) => a - b);
  }, [recommendedRamMb, ramMb]);

  const activeRequiredJava = activeInstance?.requiredJavaMajor ?? 21;
  const hasManualJava = Boolean(activeInstance?.javaPath && activeInstance.javaPath.trim().length > 0);
  const missingRequiredJava =
    Boolean(activeInstance) &&
    !hasManualJava &&
    !isJavaCompatibleForMajor(activeRequiredJava, bootstrap.detectedJavas);
  const canDownloadMissingJava = [8, 17, 21, 25].includes(activeRequiredJava);

  const vanillaVersions = useMemo(() => {
    const local = bootstrap.localVersions.filter((v) => v.isVanilla).map((v) => v.id);
    if (local.length > 0) return local;
    return ["1.21.1", "1.20.1", "1.21.11"];
  }, [bootstrap.localVersions]);

  const effectiveSupported = activeInstance ? activeInstance.isSupportedPhase1 : true;
  const targetVersion =
    effectiveSupported && activeInstance ? activeInstance.mcVersion : selectedVanillaVersion;
  const targetFolder =
    effectiveSupported && activeInstance ? activeInstance.folderName : null;
  const canLaunchNow = true;

  const displayName = activeMicrosoftAccount
    ? activeMicrosoftAccount.username
    : activeNebulaAccount
      ? activeNebulaAccount.username
      : offlineUsername.trim() || "Steve";
  const skinUrl =
    customSkinUrl ||
    activeNebulaAccount?.skinUrl ||
    activeMicrosoftAccount?.skinUrl ||
    "/textures/default_skin.png";

  return (
    <div className="relative z-10 flex flex-1 flex-col justify-between overflow-hidden px-6 pb-5 pt-3">
      {/* Zona Hero central ASIMÉTRICA: col-span-5 hero dominante | col-span-4 skin | col-span-3 accesos */}
      <div className="grid min-h-0 flex-1 grid-cols-12 items-center gap-4">
        {/* Columna izquierda dominante: versión y tiempo jugado como tipografía gráfica gigante */}
        <div className="col-span-5 flex flex-col justify-center gap-4 pr-3">
          {activeInstance && activeInstance.isSupportedPhase1 ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] ${
                    activeInstance.isVanilla
                      ? "border-emerald-400/45 bg-emerald-500/10 text-emerald-200"
                      : activeInstance.loader.toLowerCase() === "fabric"
                        ? "border-cyan-400/45 bg-cyan-500/10 text-cyan-200"
                        : "border-pink-400/45 bg-pink-500/10 text-pink-200"
                  }`}
                >
                  {formatLoaderLabel(activeInstance.loader, activeInstance.loaderVersion)}
                </span>
                <span className="h-px flex-1 max-w-[120px] bg-gradient-to-r from-violet-400/60 to-transparent" />
              </div>
              <div className="font-display select-none text-6xl font-bold leading-[0.88] tracking-tighter text-white/95 drop-shadow-[0_6px_30px_rgba(0,0,0,0.65)] xl:text-7xl">
                {activeInstance.mcVersion}
              </div>
              <h1 className="font-display line-clamp-2 text-2xl font-semibold tracking-tight text-violet-100 drop-shadow-[0_4px_24px_rgba(0,0,0,0.65)] xl:text-3xl">
                {activeInstance.name}
              </h1>
              <div className="flex items-baseline gap-2.5 pt-1">
                <span className="font-display text-3xl font-bold leading-none tracking-tight text-cyan-300 drop-shadow-[0_0_20px_rgba(34,211,238,0.28)] xl:text-4xl">
                  {formatPlaytime(activeInstance.playtimeMinutes)}
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
                  <Clock className="h-3 w-3 text-cyan-300" />
                  en vuelo
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="border border-emerald-400/45 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-200">
                  Vanilla · Sandbox
                </span>
                <select
                  value={selectedVanillaVersion}
                  onChange={(e) => onSelectVanillaVersion(e.target.value)}
                  className="cursor-pointer border border-white/20 bg-[#0b0e20] px-2.5 py-0.5 text-[11px] font-semibold text-white focus:border-violet-400 focus:outline-none"
                >
                  {vanillaVersions.map((ver) => (
                    <option key={ver} value={ver} className="bg-[#0b0d1d] text-white">
                      Vanilla {ver}
                    </option>
                  ))}
                </select>
              </div>
              <div className="font-display select-none text-6xl font-bold leading-[0.88] tracking-tighter text-white/95 drop-shadow-[0_6px_30px_rgba(0,0,0,0.65)] xl:text-7xl">
                {selectedVanillaVersion}
              </div>
              <h1 className="font-display text-2xl font-semibold tracking-tight text-violet-100 xl:text-3xl">
                Minecraft Vanilla
              </h1>
              {activeInstance && !activeInstance.isSupportedPhase1 && (
                <span className="inline-block border border-amber-400/35 bg-amber-500/12 px-2 py-0.5 text-[10px] text-amber-200">
                  {activeInstance.name} ({activeInstance.loader}) pendiente
                </span>
              )}
            </div>
          )}

          {/* Controles rápidos de lanzamiento (HUD plano con esquinas cortadas) */}
          <div className="galaxy-glass flex max-w-md flex-wrap items-center gap-2 rounded-2xl p-2.5 text-xs">
            {!activeMicrosoftAccount && !activeNebulaAccount && (
              <div className="flex min-w-[145px] flex-1 items-center gap-2 rounded-xl border border-white/15 bg-[#070918]/85 px-2.5 py-1.5">
                <User className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                <input
                  type="text"
                  maxLength={16}
                  value={offlineUsername}
                  disabled={isPreparing || isRunning}
                  onChange={(e) => onChangeOfflineUsername(e.target.value)}
                  placeholder="Jugador offline"
                  className="w-full bg-transparent text-xs font-medium text-white placeholder:text-slate-500 focus:outline-none disabled:cursor-not-allowed disabled:text-slate-400"
                />
              </div>
            )}

            <select
              value={ramMb}
              disabled={isPreparing || isRunning}
              onChange={(e) => onChangeRamMb(Number(e.target.value))}
              title={`Memoria máxima JVM (-Xmx). Recomendado según tu sistema (${Math.round(bootstrap.systemRamTotalMb / 1024) || "?"} GB): ${Math.round(recommendedRamMb / 1024)} GB`}
              className={`cursor-pointer border border-white/15 bg-[#070918] px-3 py-1.5 text-xs font-medium text-slate-100 focus:border-violet-400 focus:outline-none disabled:opacity-60 ${
                activeMicrosoftAccount || activeNebulaAccount ? "w-full" : ""
              }`}
            >
              {ramOptions.map((mb) => {
                const gbLabel = Number.isInteger(mb / 1024) ? `${mb / 1024}` : (mb / 1024).toFixed(1);
                const isRec = mb === recommendedRamMb;
                return (
                  <option key={mb} value={mb} className="bg-[#0b0d1d]">
                    {gbLabel} GB RAM{isRec ? " (Recomendado)" : ""}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Botones CTA */}
          <div className="mt-0.5 flex flex-wrap items-center gap-2.5">
            {isRunning ? (
              <button
                type="button"
                onClick={() => void onStopGame()}
                disabled={isStopping}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 px-6 py-3 text-sm font-semibold text-white shadow-[0_8px_28px_rgba(225,29,72,0.45)] transition-all duration-200 ease-out hover:scale-[1.025] hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Square className="h-4 w-4 fill-white" />
                <span>{isStopping ? "Deteniendo..." : "Detener Minecraft"}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!canLaunchNow || isPreparing}
                onClick={() => void onLaunchGame(targetVersion, targetFolder)}
                className={`group inline-flex cursor-pointer items-center gap-2.5 rounded-xl bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 px-7 py-3 text-sm font-semibold text-white shadow-[0_8px_28px_rgba(124,58,237,0.45)] transition-all duration-200 ease-out hover:scale-[1.025] hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100 ${
                  canLaunchNow && !isPreparing ? "nebula-play-pulse" : ""
                }`}
              >
                <Play className="h-4 w-4 fill-white transition-transform duration-200 group-hover:translate-x-0.5" />
                <span>
                  {isPreparing
                    ? "Descargando / Verificando..."
                    : canLaunchNow
                      ? `Jugar ${activeInstance && activeInstance.isSupportedPhase1 ? activeInstance.loader.charAt(0).toUpperCase() + activeInstance.loader.slice(1) : "Vanilla"} ${targetVersion}`
                      : "Offline Bloqueado"}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenConsole}
              title="Abrir consola en vivo"
              className="galaxy-glass flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-slate-200 transition-all duration-200 ease-out hover:scale-[1.05] hover:text-white active:scale-[0.96]"
            >
              <Terminal className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate("settings")}
              title="Cuentas Microsoft PKCE, Migración y Discord RPC"
              className="galaxy-glass flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-slate-200 transition-all duration-200 ease-out hover:scale-[1.05] hover:text-white active:scale-[0.96]"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
          </div>

          {missingRequiredJava && onDownloadJava && canDownloadMissingJava && (
            <div className="galaxy-glass-strong max-w-md space-y-2 rounded-xl border border-amber-400/40 bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Esta instancia requiere <strong>Java {activeRequiredJava}</strong> y no hay uno compatible instalado.
                </span>
                <button
                  type="button"
                  disabled={javaDownloadingMajor !== null}
                  onClick={() => void onDownloadJava(activeRequiredJava)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-60"
                >
                  {javaDownloadingMajor === activeRequiredJava ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Descargar Java {activeRequiredJava}
                </button>
              </div>
              {javaDownloadingMajor === activeRequiredJava && javaDownloadProgress && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] text-amber-200/90">
                    <span className="truncate">{javaDownloadProgress.message}</span>
                    <span className="shrink-0 font-mono">{Math.round(javaDownloadProgress.percent)}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-amber-400 transition-all"
                      style={{ width: `${Math.max(3, Math.min(100, javaDownloadProgress.percent))}%` }}
                    />
                  </div>
                </div>
              )}
              {javaDownloadError && (
                <div className="text-[11px] text-rose-200">{javaDownloadError}</div>
              )}
            </div>
          )}

          {launchError && (
            <div className="galaxy-glass-strong max-w-md rounded-xl border border-rose-400/40 bg-rose-950/40 px-3.5 py-2 text-xs text-rose-100">
              {launchError}
            </div>
          )}

          {progress && (
            <div className="galaxy-glass-strong max-w-md rounded-xl px-3.5 py-2.5 text-xs">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="truncate font-medium text-violet-100">{progress.message}</span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-[10px] text-slate-300">
                    {Math.round(progress.percent)}%
                    {progress.totalBytes > 0 ? ` · ${formatBytesShort(progress.bytesDownloaded)}` : ""}
                  </span>
                  {isPreparing && onCancelDownload && (
                    <button
                      type="button"
                      onClick={() => void onCancelDownload()}
                      className="cursor-pointer rounded-md border border-rose-400/40 bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-100 transition hover:bg-rose-500/35"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 to-sky-400 transition-all duration-200"
                  style={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Columna central: Skin 3D centrada */}
        <div className="col-span-4 flex h-full min-h-0 items-center justify-center">
          <HeroSkinCanvas
            skinUrl={skinUrl}
            playerName={displayName}
            pose={pose}
            onChangePose={setPose}
          />
        </div>

        {/* Columna derecha: Accesos directos de la instancia activa */}
        <div className="col-span-3 flex flex-col items-end justify-center gap-3">
          <div className="w-full max-w-[272px] space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                Accesos rápidos
              </span>
              {activeInstance && (
                <span className="max-w-[140px] truncate text-[10px] text-slate-400/80">
                  {activeInstance.name}
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={!activeInstance}
              onClick={() => activeInstance && onOpenInstanceUtility(activeInstance, "worlds")}
              className="galaxy-glass hud-edge-cyan group flex w-full cursor-pointer items-center gap-3 rounded-xl p-3.5 text-left transition-all duration-200 ease-out hover:-translate-y-0.5 hover:scale-[1.015] active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-cyan-400/35 bg-cyan-500/12">
                <Globe className="h-5 w-5 text-cyan-300" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-bold text-white">Mundos</div>
                <div className="truncate text-[11px] text-slate-300/80">
                  Partidas y respaldos
                </div>
              </div>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-sky-300" />
            </button>

            <button
              type="button"
              disabled={!activeInstance}
              onClick={() => activeInstance && onOpenInstanceUtility(activeInstance, "screenshots")}
              className="galaxy-glass hud-edge-pink group flex w-full cursor-pointer items-center gap-3 rounded-xl p-3.5 text-left transition-all duration-200 ease-out hover:-translate-y-0.5 hover:scale-[1.015] active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-pink-400/35 bg-pink-500/12">
                <Camera className="h-5 w-5 text-pink-300" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-bold text-white">Capturas</div>
                <div className="truncate text-[11px] text-slate-300/80">
                  Momentos y enlaces
                </div>
              </div>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-violet-300" />
            </button>

            <button
              type="button"
              disabled={!activeInstance}
              onClick={() => activeInstance && onOpenInstanceUtility(activeInstance, "options")}
              className="galaxy-glass hud-edge-amber group flex w-full cursor-pointer items-center gap-3 rounded-xl p-3.5 text-left transition-all duration-200 ease-out hover:-translate-y-0.5 hover:scale-[1.015] active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-amber-400/35 bg-amber-500/12">
                <SlidersHorizontal className="h-5 w-5 text-amber-300" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-bold text-white">Opciones</div>
                <div className="truncate text-[11px] text-slate-300/80">
                  options.txt y FPS
                </div>
              </div>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-amber-300" />
            </button>
          </div>
        </div>
      </div>

      {/* Carrusel inferior de instancias + botón Todas */}
      <div className="mt-3 flex items-stretch gap-3">
        <div className="galaxy-scrollbar flex flex-1 items-center gap-3 overflow-x-auto pb-1 pt-1">
          {instances.map((instance, idx) => {
            const isSelected = activeInstance?.folderName === instance.folderName;
            const fallbackBg = `/wallpapers/${instance.bannerWallpaper}`;
            const cardBg =
              instance.customBannerUrl ||
              versionPanoramas[instance.mcVersion] ||
              fallbackBg;
            return (
              <button
                key={instance.folderName}
                type="button"
                onClick={() => onSelectInstance(instance.folderName)}
                style={{ animationDelay: `${Math.min(idx, 8) * 50}ms` }}
                className={`nebula-card-enter group relative h-[112px] w-[224px] shrink-0 cursor-pointer overflow-hidden rounded-2xl text-left transition-all duration-200 ease-out hover:-translate-y-1 active:scale-[0.985] ${
                  isSelected
                    ? "border-2 border-violet-400 shadow-[0_0_24px_rgba(139,92,246,0.42)]"
                    : "border border-white/15 opacity-85 hover:border-violet-300/55 hover:opacity-100"
                }`}
              >
                <img
                  src={cardBg}
                  alt=""
                  aria-hidden="true"
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (!img.src.endsWith(fallbackBg)) {
                      img.src = fallbackBg;
                    }
                  }}
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      "linear-gradient(180deg, rgba(6,8,20,0.18) 0%, rgba(6,8,20,0.62) 55%, rgba(5,6,17,0.94) 100%)",
                  }}
                />

                <div className="relative flex h-full flex-col justify-between p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 font-mono text-[10px] font-medium uppercase ${
                        instance.isVanilla
                          ? "bg-emerald-500/30 text-emerald-200"
                          : instance.loader.toLowerCase() === "fabric"
                            ? "bg-sky-500/30 text-sky-100"
                            : instance.loader.toLowerCase() === "quilt"
                              ? "bg-fuchsia-500/30 text-fuchsia-100"
                              : "bg-black/50 text-amber-200"
                      }`}
                    >
                      {instance.isSupportedPhase1
                        ? formatLoaderLabel(instance.loader, "")
                        : `${formatLoaderLabel(instance.loader, "")} · F2`}
                    </span>
                    <span className="text-[10px] text-slate-300/90">
                      {instance.mcVersion}
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center gap-1.5">
                      {instance.customIconUrl && (
                        <img
                          src={instance.customIconUrl}
                          alt=""
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                          className="h-5 w-5 shrink-0 rounded-md border border-white/20 object-cover"
                        />
                      )}
                      <div className="truncate text-[15px] font-bold text-white drop-shadow">
                        {instance.name}
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-300/80">
                      {formatPlaytime(instance.playtimeMinutes)}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Tile derecho "Todas" */}
        <button
          type="button"
          onClick={() => onNavigate("instances")}
          title="Ver todas las instancias y loaders"
          style={{ animationDelay: `${Math.min(instances.length, 8) * 50}ms` }}
          className="nebula-card-enter galaxy-glass mt-1 flex h-[112px] w-[76px] shrink-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl text-slate-200 transition-all duration-200 ease-out hover:-translate-y-1 hover:border-violet-400/50 hover:bg-white/12 hover:text-white hover:shadow-[0_12px_28px_rgba(139,92,246,0.26)] active:scale-[0.98]"
        >
          <LayoutGrid className="h-6 w-6 text-violet-300" />
          <span className="text-[11px] font-medium">Todas</span>
        </button>
      </div>
    </div>
  );
};
