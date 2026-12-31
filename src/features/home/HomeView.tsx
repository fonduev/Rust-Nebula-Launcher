import { useEscape } from "../../components/ui/Feedback";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  ChevronDown,
  Download,
  Globe,
  LayoutGrid,
  Play,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Square,
  Terminal,
  User,
  WifiOff,
} from "lucide-react";
import { appT } from "../../i18n/app";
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
  onToggleOfflineMode?: (enabled: boolean) => Promise<void>;
  lastLaunchOffline?: boolean;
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

function formatGb(mb: number): string {
  const gb = mb / 1024;
  return Number.isInteger(gb) ? `${gb} GB` : `${gb.toFixed(1)} GB`;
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
  onToggleOfflineMode,
  lastLaunchOffline = false,
}) => {
  const [pose, setPose] = useState<SkinPose>("idle");
  const [quickOpen, setQuickOpen] = useState(false);
  useEscape(quickOpen, () => setQuickOpen(false));
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!quickOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setQuickOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [quickOpen]);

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
  const canLaunchNow = bootstrap.accounts.offlineUnlocked;
  const lang = bootstrap.config.language;
  const offlineModeActive = Boolean(bootstrap.config.offlineMode && canLaunchNow);
  const showOfflineBadge =
    offlineModeActive || (canLaunchNow && !activeMicrosoftAccount) || lastLaunchOffline;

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

  const playButtonLabel = isPreparing
    ? "Preparando..."
    : activeInstance && activeInstance.isSupportedPhase1
      ? `Jugar ${activeInstance.name}`
      : `Jugar ${targetVersion}`;

  return (
    <div className="relative z-10 flex flex-1 flex-col justify-between overflow-hidden px-6 pb-5 pt-4">
      {/* Zona Hero central: col-span-5 instancia | col-span-4 skin | col-span-3 accesos */}
      <div className="grid min-h-0 flex-1 grid-cols-12 items-center gap-4">
        {/* Columna izquierda: versión, nombre, tiempo jugado y CTA blanco sólido */}
        <div className="col-span-5 flex flex-col justify-center gap-5 pr-3">
          {activeInstance && activeInstance.isSupportedPhase1 ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-[6px] border border-[#27272A] bg-[#18181B]/90 px-2 py-0.5 text-[11px] font-medium text-[#A1A1AA]">
                  {formatLoaderLabel(activeInstance.loader, activeInstance.loaderVersion)}
                </span>
                {showOfflineBadge && (
                  <span className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#27272A] bg-[#18181B]/90 px-2 py-0.5 text-[11px] font-medium text-[#A1A1AA]">
                    <WifiOff className="h-3 w-3 text-[#A1A1AA]" />
                    <span>{appT(lang, "offline.badge")}</span>
                  </span>
                )}
              </div>
              <div className="font-display tabular-nums select-none text-6xl font-bold leading-[0.9] tracking-tight text-[#FAFAFA] xl:text-7xl">
                {activeInstance.mcVersion}
              </div>
              <h1 className="font-display line-clamp-2 text-2xl font-semibold tracking-tight text-[#FAFAFA]/90 xl:text-3xl">
                {activeInstance.name}
              </h1>
              <div className="tabular-nums text-sm text-[#A1A1AA]">
                {formatPlaytime(activeInstance.playtimeMinutes)} jugados
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-[6px] border border-[#27272A] bg-[#18181B]/90 px-2 py-0.5 text-[11px] font-medium text-[#A1A1AA]">
                  Vanilla
                </span>
                <select
                  value={selectedVanillaVersion}
                  onChange={(e) => onSelectVanillaVersion(e.target.value)}
                  className="cursor-pointer rounded-[6px] border border-[#27272A] bg-[#18181B] px-2.5 py-0.5 text-[11px] font-medium text-[#FAFAFA] focus:border-[#FAFAFA]/50 focus:outline-none"
                >
                  {vanillaVersions.map((ver) => (
                    <option key={ver} value={ver} className="bg-[#111113] text-[#FAFAFA]">
                      {ver}
                    </option>
                  ))}
                </select>
                {showOfflineBadge && (
                  <span className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#27272A] bg-[#18181B]/90 px-2 py-0.5 text-[11px] font-medium text-[#A1A1AA]">
                    <WifiOff className="h-3 w-3 text-[#A1A1AA]" />
                    <span>{appT(lang, "offline.badge")}</span>
                  </span>
                )}
              </div>
              <div className="font-display tabular-nums select-none text-6xl font-bold leading-[0.9] tracking-tight text-[#FAFAFA] xl:text-7xl">
                {selectedVanillaVersion}
              </div>
              <h1 className="font-display text-2xl font-semibold tracking-tight text-[#FAFAFA]/90 xl:text-3xl">
                Minecraft Vanilla
              </h1>
            </div>
          )}

          {/* Split-button único: Jugar <instancia> | chevron de opciones rápidas (RAM, consola, ajustes) */}
          <div className="space-y-2.5">
            <div ref={popoverRef} className="relative inline-flex max-w-full">
              {isRunning ? (
                <div className="inline-flex h-11 overflow-hidden rounded-[8px] border border-[#27272A] bg-[#27272A]">
                  <button
                    type="button"
                    onClick={() => void onStopGame()}
                    disabled={isStopping}
                    className="inline-flex cursor-pointer items-center gap-2 px-6 text-sm font-semibold text-[#FAFAFA] transition-colors hover:bg-[#27272A] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>{isStopping ? "Deteniendo..." : "Detener"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickOpen((v) => !v)}
                    title="Opciones rápidas"
                    aria-label="Opciones rápidas"
                    aria-expanded={quickOpen}
                    className="flex w-10 cursor-pointer items-center justify-center border-l border-[#27272A] text-[#FAFAFA] transition-colors hover:bg-[#27272A]"
                  >
                    <ChevronDown className={`h-4 w-4 transition-transform duration-150 ${quickOpen ? "rotate-180" : ""}`} />
                  </button>
                </div>
              ) : (
                <div className="inline-flex h-11 max-w-[340px] overflow-hidden rounded-[8px] bg-[#FAFAFA] text-[#09090B]">
                  <button
                    type="button"
                    disabled={isPreparing}
                    onClick={() => canLaunchNow ? void onLaunchGame(targetVersion, targetFolder) : onNavigate("settings")}
                    className="inline-flex min-w-0 cursor-pointer items-center gap-2.5 px-5 text-sm font-semibold transition-colors hover:bg-[#FAFAFA] disabled:cursor-not-allowed disabled:bg-[#18181B] disabled:text-[#71717A]"
                  >
                    <Play className="h-4 w-4 shrink-0 fill-current" />
                    <span className="truncate">
                      {canLaunchNow ? playButtonLabel : appT(lang, "offline.connectMs")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickOpen((v) => !v)}
                    title="Opciones rápidas"
                    aria-label="Opciones rápidas"
                    aria-expanded={quickOpen}
                    className="flex w-10 shrink-0 cursor-pointer items-center justify-center border-l border-[#09090B]/12 transition-colors hover:bg-[#FAFAFA]"
                  >
                    <ChevronDown className={`h-4 w-4 transition-transform duration-150 ${quickOpen ? "rotate-180" : ""}`} />
                  </button>
                </div>
              )}

              {quickOpen && (
                <div data-popover className="nebula-pop absolute left-0 top-13 z-30 w-64 space-y-3 rounded-[10px] border border-[#27272A] bg-[#111113] p-3.5 text-xs shadow-[0_18px_40px_rgba(0,0,0,0.72)]">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-[#A1A1AA]">
                      <span>Memoria RAM</span>
                      <span className="tabular-nums text-[#71717A]">
                        Sugerida: {formatGb(recommendedRamMb)}
                      </span>
                    </div>
                    <select
                      value={ramMb}
                      disabled={isPreparing || isRunning}
                      onChange={(e) => onChangeRamMb(Number(e.target.value))}
                      className="w-full cursor-pointer rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/50 focus:outline-none disabled:opacity-50"
                    >
                      {ramOptions.map((mb) => {
                        const isRec = mb === recommendedRamMb;
                        return (
                          <option key={mb} value={mb} className="bg-[#111113] text-[#FAFAFA]">
                            {formatGb(mb)}{isRec ? " (Recomendada)" : ""}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {canLaunchNow && onToggleOfflineMode && (
                    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-[7px] border border-[#1F1F23] bg-[#09090B] px-2.5 py-2">
                      <span className="flex items-center gap-2 text-[11px] text-[#FAFAFA]">
                        <WifiOff className="h-3.5 w-3.5 text-[#A1A1AA]" />
                        <span>{appT(lang, "offline.modeLabel")}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={offlineModeActive}
                        disabled={isPreparing || isRunning}
                        onChange={(e) => void onToggleOfflineMode(e.target.checked)}
                        className="h-3.5 w-3.5 cursor-pointer accent-[#FAFAFA]"
                      />
                    </label>
                  )}

                  {!activeMicrosoftAccount && !activeNebulaAccount && (
                    <div className="space-y-1.5">
                      <span className="text-[11px] text-[#A1A1AA]">Usuario local</span>
                      <div className="flex items-center gap-2 rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-1.5">
                        <User className="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                        <input
                          type="text"
                          maxLength={16}
                          value={offlineUsername}
                          disabled={isPreparing || isRunning}
                          onChange={(e) => onChangeOfflineUsername(e.target.value)}
                          placeholder="Jugador"
                          className="w-full bg-transparent text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:outline-none disabled:opacity-50"
                        />
                      </div>
                    </div>
                  )}

                  <div className="h-px bg-[#1F1F23]" />

                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setQuickOpen(false);
                        onOpenConsole();
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-xs font-medium text-[#FAFAFA] transition-colors hover:bg-[#1F1F23] hover:text-[#FAFAFA]"
                    >
                      <Terminal className="h-3.5 w-3.5 text-[#A1A1AA]" />
                      <span>Abrir consola</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickOpen(false);
                        onNavigate("settings");
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-xs font-medium text-[#FAFAFA] transition-colors hover:bg-[#1F1F23] hover:text-[#FAFAFA]"
                    >
                      <Settings className="h-3.5 w-3.5 text-[#A1A1AA]" />
                      <span>Ajustes de instancia</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {!canLaunchNow && (
              <p className="max-w-sm text-[11px] leading-relaxed text-[#71717A]">
                {appT(lang, "offline.lockedNote")}
              </p>
            )}

            <div className="tabular-nums flex items-center gap-2 pl-0.5 text-xs text-[#71717A]">
              <span>{formatGb(ramMb)} RAM</span>
              {activeInstance?.requiredJavaMajor && (
                <>
                  <span>·</span>
                  <span>Java {activeInstance.requiredJavaMajor}</span>
                </>
              )}
            </div>
          </div>

          {missingRequiredJava && onDownloadJava && canDownloadMissingJava && (
            <div className="max-w-md space-y-2 rounded-[10px] border border-[#27272A] bg-[#111113] px-3.5 py-2.5 text-xs text-[#FAFAFA]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#A1A1AA]">
                  Requiere <strong className="text-[#FAFAFA]">Java {activeRequiredJava}</strong>.
                </span>
                <button
                  type="button"
                  disabled={javaDownloadingMajor !== null}
                  onClick={() => void onDownloadJava(activeRequiredJava)}
                  className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium disabled:opacity-50"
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
                  <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                    <span className="truncate">{javaDownloadProgress.message}</span>
                    <span className="tabular-nums shrink-0">{Math.round(javaDownloadProgress.percent)}%</span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-[#27272A]">
                    <div
                      className="h-full rounded-full bg-[#FAFAFA] transition-all"
                      style={{ width: `${Math.max(3, Math.min(100, javaDownloadProgress.percent))}%` }}
                    />
                  </div>
                </div>
              )}
              {javaDownloadError && (
                <div className="text-[11px] text-[#FAFAFA]">{javaDownloadError}</div>
              )}
            </div>
          )}

          {launchError && (
            <div className="max-w-md rounded-[8px] border border-[#FAFAFA]/40 bg-[#111113] px-3.5 py-2 text-xs text-[#FAFAFA]">
              {launchError}
            </div>
          )}

          {progress && (
            <div className="max-w-md rounded-[10px] border border-[#1F1F23] bg-[#111113] px-3.5 py-2.5 text-xs">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="truncate font-medium text-[#FAFAFA]">{progress.message}</span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="tabular-nums text-[11px] text-[#A1A1AA]">
                    {Math.round(progress.percent)}%
                    {progress.totalBytes > 0 ? ` · ${formatBytesShort(progress.bytesDownloaded)}` : ""}
                  </span>
                  {isPreparing && onCancelDownload && (
                    <button
                      type="button"
                      onClick={() => void onCancelDownload()}
                      className="cursor-pointer rounded-[6px] border border-[#27272A] bg-[#18181B] px-2 py-0.5 text-[10px] font-medium text-[#FAFAFA] transition-colors hover:border-[#FAFAFA] hover:bg-[#27272A]"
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

        {/* Columna derecha: Accesos rápidos ultra discretos sin cajas pesadas */}
        <div className="col-span-3 flex flex-col items-end justify-center pr-1">
          <div className="space-y-1 text-right">
            <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.08em] text-[#71717A]">
              Accesos rápidos
            </div>

            <button
              type="button"
              disabled={!activeInstance}
              onClick={() => activeInstance && onOpenInstanceUtility(activeInstance, "worlds")}
              className="group flex w-full cursor-pointer items-center justify-end gap-2 rounded-[6px] px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.04] hover:text-[#FAFAFA] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>Mundos</span>
              <Globe className="h-3.5 w-3.5 shrink-0 text-[#71717A] transition-colors group-hover:text-[#FAFAFA]" />
            </button>

            <button
              type="button"
              disabled={!activeInstance}
              onClick={() => activeInstance && onOpenInstanceUtility(activeInstance, "screenshots")}
              className="group flex w-full cursor-pointer items-center justify-end gap-2 rounded-[6px] px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.04] hover:text-[#FAFAFA] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>Capturas</span>
              <Camera className="h-3.5 w-3.5 shrink-0 text-[#71717A] transition-colors group-hover:text-[#FAFAFA]" />
            </button>

            <button
              type="button"
              disabled={!activeInstance}
              onClick={() => activeInstance && onOpenInstanceUtility(activeInstance, "options")}
              className="group flex w-full cursor-pointer items-center justify-end gap-2 rounded-[6px] px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.04] hover:text-[#FAFAFA] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>Opciones</span>
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#71717A] transition-colors group-hover:text-[#FAFAFA]" />
            </button>
          </div>
        </div>
      </div>

      {/* Carrusel inferior de instancias + botón Todas */}
      <div className="mt-3 flex items-stretch gap-2.5">
        <div className="galaxy-scrollbar flex flex-1 items-center gap-2.5 overflow-x-auto pb-1 pt-1">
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
                style={{ animationDelay: `${Math.min(idx, 8) * 35}ms` }}
                className={`nebula-card-enter group relative h-[108px] w-[220px] shrink-0 cursor-pointer overflow-hidden rounded-[10px] border text-left transition-colors ${
                  isSelected
                    ? "border-[#FAFAFA]"
                    : "border-[#1F1F23] opacity-85 hover:border-[#27272A] hover:opacity-100"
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
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      "linear-gradient(180deg, rgba(9,9,11,0.22) 0%, rgba(9,9,11,0.68) 58%, rgba(9,9,11,0.95) 100%)",
                  }}
                />

                <div className="relative flex h-full flex-col justify-between p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-[5px] border border-white/10 bg-[#09090B]/75 px-1.5 py-0.5 text-[10px] font-medium text-[#FAFAFA]">
                      {formatLoaderLabel(instance.loader, "")}
                    </span>
                    <span className="tabular-nums text-[10px] font-medium text-[#A1A1AA]">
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
                          className="h-4.5 w-4.5 shrink-0 rounded-[4px] border border-white/15 object-cover"
                        />
                      )}
                      <div className="truncate text-sm font-semibold text-[#FAFAFA]">
                        {instance.name}
                      </div>
                    </div>
                    <div className="tabular-nums text-[11px] text-[#A1A1AA]">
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
          title="Ver todas las instancias"
          style={{ animationDelay: `${Math.min(instances.length, 8) * 35}ms` }}
          className="nebula-card-enter mt-1 flex h-[108px] w-[72px] shrink-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[10px] border border-[#1F1F23] bg-[#111113]/92 text-[#A1A1AA] transition-colors hover:border-[#27272A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
        >
          <LayoutGrid className="h-5 w-5" />
          <span className="text-[11px] font-medium">Todas</span>
        </button>
      </div>
    </div>
  );
};
