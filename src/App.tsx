import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cancelDownload,
  consumePendingAutoLaunch,
  downloadAdoptiumJava,
  getAppBootstrap,
  getVersionPanoramas,
  launchGame,
  loadLocalSkin,
  listenAuthProgress,
  listenAutoLaunchInstance,
  listenCloseRequestedAsk,
  listenGameCrash,
  listenGameLog,
  listenGameState,
  listenJavaDownloadProgress,
  listenLaunchProgress,
  performCloseAction,
  stopGame,
  type AppBootstrap,
  type AuthProgressEvent,
  type CrashReport,
  type GameLogEvent,
  type GameStateEvent,
  type JavaDownloadProgressEvent,
  type LaunchProgressEvent,
  type SandboxInstance,
} from "./lib/tauri";
import {
  checkNativeUpdate,
  createInitialUpdaterSnapshot,
  downloadNativeUpdate,
  installAndRelaunchUpdate,
  type UpdaterSnapshot,
} from "./lib/updater";
import type { Update } from "@tauri-apps/plugin-updater";
import { BackgroundStage } from "./components/layout/BackgroundStage";
import { TopNav, type NavTab } from "./components/layout/TopNav";
import { ConsoleDrawer } from "./components/console/ConsoleDrawer";
import { HomeView } from "./features/home/HomeView";
import { AccountGateView } from "./features/accounts/AccountGateView";
import { InstancesView } from "./features/instances/InstancesView";
import {
  WorldsOptionsModal,
  type InstanceModalTab,
} from "./features/instances/WorldsOptionsModal";
import { DiscoverView } from "./features/discover/DiscoverView";
import { WardrobeView } from "./features/wardrobe/WardrobeView";
import { SocialView } from "./features/social/SocialView";
import { StatsView } from "./features/stats/StatsView";
import { SettingsView } from "./features/settings/SettingsView";

const INITIAL_BOOTSTRAP: AppBootstrap = {
  appVersion: "0.1.0",
  buildMode: "development",
  activeTheme: "galaxy",
  offlineDevUnlocked: true,
  sandboxMcDir: "C:/Users/renee/Documents/Web/Nebula-Minecraft-Sandbox",
  launcherDataDir: "C:/Users/renee/Documents/Web/Nebula-Minecraft-Sandbox/.nebula-launcher",
  sandboxExists: false,
  galaxyWallpapers: ["nebula.jpg", "galaxy.jpg", "cosmos.jpg", "starry_night.jpg"],
  instances: [],
  localVersions: [],
  detectedJavas: [],
  systemRamTotalMb: 0,
  recommendedRamMb: 4096,
  accounts: {
    activeAccountId: null,
    offlineUnlocked: true,
    hasVerifiedMicrosoftOwnership: false,
    accounts: [],
  },
  config: {
    ramMb: 4096,
    ramMinMb: 512,
    javaPath: "",
    jvmFlags: [],
    jvmArgsRaw: "",
    language: "es",
    multiInstance: true,
    gpuCompatMode: false,
    discordRpc: true,
    closeAction: "ask",
    closeToTray: false,
    autoCloseLauncher: false,
    autoUpdate: true,
    performanceMode: false,
    migratedFromElectronAt: null,
    omittedPlaintextSecretsCount: 0,
  },
  electronMigration: {
    electronDir: "",
    electronDetected: false,
    hasSettings: false,
    hasStats: false,
    hasPlaintextAuthTokens: false,
    alreadyMigratedAt: null,
  },
  discordRpc: {
    enabled: true,
    connected: false,
    clientId: "1492726711752851466",
    currentDetails: "En el menú principal",
  },
};

const MAX_LOG_LINES = 1500;

export function App() {
  const [bootstrap, setBootstrap] = useState<AppBootstrap>(INITIAL_BOOTSTRAP);
  const [activeTab, setActiveTab] = useState<NavTab>("home");
  const [wallpaperIndex, setWallpaperIndex] = useState<number>(0);
  const [selectedInstanceFolder, setSelectedInstanceFolder] = useState<string | null>(null);
  const [selectedVanillaVersion, setSelectedVanillaVersion] = useState<string>("1.21.1");
  const [offlineUsername, setOfflineUsername] = useState<string>("NebulaPlayer");
  const [ramMb, setRamMb] = useState<number>(4096);

  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [crashReport, setCrashReport] = useState<CrashReport | null>(null);
  const [consoleOpen, setConsoleOpen] = useState<boolean>(false);
  const [logs, setLogs] = useState<GameLogEvent[]>([]);
  const [progress, setProgress] = useState<LaunchProgressEvent | null>(null);
  const [gameState, setGameState] = useState<GameStateEvent | null>(null);
  const [authProgress, setAuthProgress] = useState<AuthProgressEvent | null>(null);
  const [isStopping, setIsStopping] = useState<boolean>(false);
  const [homeModalState, setHomeModalState] = useState<{
    instance: SandboxInstance;
    tab: InstanceModalTab;
  } | null>(null);
  const [customSkinUrl, setCustomSkinUrl] = useState<string | null>(null);
  const [accountGateMode, setAccountGateMode] = useState<"gate" | "nebula" | "offline" | "microsoft">("gate");
  const [activeNebulaOverride, setActiveNebulaOverride] = useState<AppBootstrap["accounts"]["accounts"][number] | null>(null);
  const [updaterState, setUpdaterState] = useState<UpdaterSnapshot>(
    () => createInitialUpdaterSnapshot(INITIAL_BOOTSTRAP.appVersion)
  );
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const pendingUpdateRef = useRef<Update | null>(null);
  const [closePromptOpen, setClosePromptOpen] = useState(false);
  const [closePromptRemember, setClosePromptRemember] = useState(false);
  const [javaDownloadProgress, setJavaDownloadProgress] = useState<JavaDownloadProgressEvent | null>(null);
  const [javaDownloadingMajor, setJavaDownloadingMajor] = useState<number | null>(null);
  const [javaDownloadError, setJavaDownloadError] = useState<string | null>(null);
  const [versionPanoramas, setVersionPanoramas] = useState<Record<string, string>>({});
  const pendingAutoLaunchRef = useRef<string | null>(null);
  const ramInitializedRef = useRef<boolean>(false);

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await getAppBootstrap();
      setBootstrap(data);
      if (!ramInitializedRef.current) {
        ramInitializedRef.current = true;
        setRamMb(data.recommendedRamMb || data.config?.ramMb || 4096);
      }
      if (data.instances.length > 0) {
        setSelectedInstanceFolder((prev) => prev ?? data.instances[0].folderName);
      }
      if (!data.localVersions.some((v) => v.id === selectedVanillaVersion && v.isVanilla)) {
        const firstVanilla = data.localVersions.find((v) => v.isVanilla);
        if (firstVanilla) {
          setSelectedVanillaVersion(firstVanilla.id);
        }
      }
      setBootstrapError(null);
    } catch (err) {
      setBootstrapError(
        err instanceof Error ? err.message : "No se pudo leer el estado inicial desde Rust."
      );
    }
  }, [selectedVanillaVersion]);

  useEffect(() => {
    void refreshBootstrap();
  }, [refreshBootstrap]);

  const versionsKey = useMemo(() => {
    const uniq = Array.from(new Set(bootstrap.instances.map((i) => i.mcVersion))).sort();
    return uniq.join("|");
  }, [bootstrap.instances]);

  useEffect(() => {
    if (!versionsKey) return;
    let cancelled = false;
    const versions = versionsKey.split("|").filter(Boolean);
    void getVersionPanoramas(versions)
      .then((map) => {
        if (!cancelled) setVersionPanoramas(map);
      })
      .catch(() => {
        // Fallback silencioso a wallpaper galaxia genérico
      });
    return () => {
      cancelled = true;
    };
  }, [versionsKey]);

  useEffect(() => {
    let cancelled = false;
    void loadLocalSkin()
      .then((dataUrl) => {
        if (!cancelled && dataUrl) {
          setCustomSkinUrl(dataUrl);
        }
      })
      .catch(() => {
        // Mantiene la skin por defecto si aún no existe active_skin.png
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const replacePendingUpdate = useCallback((next: Update | null) => {
    const prev = pendingUpdateRef.current;
    if (prev && prev !== next) {
      void prev.close().catch(() => {});
    }
    pendingUpdateRef.current = next;
  }, []);

  const handleCheckUpdates = useCallback(
    async (silent = false) => {
      if (!silent) {
        setUpdaterState((prev) => ({
          ...prev,
          stage: "checking",
          currentVersion: bootstrap.appVersion,
          message: null,
        }));
      }
      const res = await checkNativeUpdate();
      if (res.status === "available") {
        replacePendingUpdate(res.update);
        setUpdateDismissed(false);
        setUpdaterState({
          stage: "available",
          currentVersion: res.update.currentVersion || bootstrap.appVersion,
          latestVersion: res.update.version,
          notes: res.update.body ?? null,
          publishedAt: res.update.date ?? null,
          downloadedBytes: 0,
          contentLength: 0,
          percent: null,
          message: null,
        });
      } else if (res.status === "up-to-date") {
        replacePendingUpdate(null);
        if (!silent) {
          setUpdaterState({
            ...createInitialUpdaterSnapshot(bootstrap.appVersion),
            stage: "up-to-date",
            message: `Al día (v${bootstrap.appVersion}).`,
          });
        }
      } else if (res.status === "unavailable") {
        if (!silent) {
          setUpdaterState({
            ...createInitialUpdaterSnapshot(bootstrap.appVersion),
            stage: "unavailable",
            message: res.reason,
          });
        }
      } else if (!silent) {
        setUpdaterState({
          ...createInitialUpdaterSnapshot(bootstrap.appVersion),
          stage: "error",
          message: res.reason,
        });
      }
    },
    [bootstrap.appVersion, replacePendingUpdate]
  );

  const handleDownloadUpdate = useCallback(async () => {
    const update = pendingUpdateRef.current;
    if (!update) return;
    setUpdateDismissed(false);
    setUpdaterState((prev) => ({
      ...prev,
      stage: "downloading",
      downloadedBytes: 0,
      contentLength: 0,
      percent: 0,
      message: "Descargando actualización y verificando firma Ed25519...",
    }));
    try {
      await downloadNativeUpdate(update, (downloadedBytes, contentLength, percent) => {
        setUpdaterState((prev) => ({
          ...prev,
          stage: "downloading",
          downloadedBytes,
          contentLength,
          percent,
        }));
      });
      setUpdaterState((prev) => ({
        ...prev,
        stage: "ready",
        percent: 100,
        message: "Firma Ed25519 verificada. Listo para reiniciar y aplicar.",
      }));
    } catch (err) {
      setUpdaterState((prev) => ({
        ...prev,
        stage: "error",
        message: err instanceof Error ? err.message : String(err),
      }));
    }
  }, []);

  const handleApplyAndRelaunch = useCallback(async () => {
    const update = pendingUpdateRef.current;
    if (!update) return;
    try {
      await installAndRelaunchUpdate(update);
    } catch (err) {
      setUpdaterState((prev) => ({
        ...prev,
        stage: "error",
        message: err instanceof Error ? err.message : String(err),
      }));
    }
  }, []);

  useEffect(() => {
    if (!bootstrap.config.autoUpdate) return;
    void handleCheckUpdates(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootstrap.config.autoUpdate]);

  useEffect(() => {
    return () => {
      if (pendingUpdateRef.current) {
        void pendingUpdateRef.current.close().catch(() => {});
        pendingUpdateRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    const unlisteners: (() => void)[] = [];

    const bind = async () => {
      const u1 = await listenLaunchProgress((payload) => {
        if (disposed) return;
        setProgress(payload);
      });
      const u2 = await listenGameLog((payload) => {
        if (disposed) return;
        setLogs((prev) => {
          const next = [...prev, payload];
          return next.length > MAX_LOG_LINES ? next.slice(next.length - MAX_LOG_LINES) : next;
        });
      });
      const u3 = await listenGameState((payload) => {
        if (disposed) return;
        setGameState(payload);
        if (payload.status !== "preparing") {
          setIsStopping(false);
        }
        if (payload.status === "stopped" || payload.status === "exited") {
          setProgress(null);
        }
        if (payload.status === "error") {
          setLaunchError(payload.message);
          setProgress(null);
        }
      });
      const u4 = await listenAuthProgress((payload) => {
        if (disposed) return;
        setAuthProgress(payload);
      });
      const u5 = await listenAutoLaunchInstance((payload) => {
        if (disposed) return;
        pendingAutoLaunchRef.current = payload.folderName;
        setActiveTab("home");
        setSelectedInstanceFolder(payload.folderName);
        void triggerAutoLaunchRef.current(payload.folderName);
      });
      const u6 = await listenGameCrash((payload) => {
        if (disposed) return;
        setCrashReport(payload);
        setConsoleOpen(true);
      });
      const u7 = await listenJavaDownloadProgress((payload) => {
        if (disposed) return;
        setJavaDownloadProgress(payload);
        if (payload.stage === "done") {
          setJavaDownloadingMajor(null);
        }
      });
      const u8 = await listenCloseRequestedAsk(() => {
        if (disposed) return;
        setClosePromptRemember(false);
        setClosePromptOpen(true);
      });

      if (disposed) {
        u1();
        u2();
        u3();
        u4();
        u5();
        u6();
        u7();
        u8();
      } else {
        unlisteners.push(u1, u2, u3, u4, u5, u6, u7, u8);
      }
    };

    void bind();

    return () => {
      disposed = true;
      for (const fn of unlisteners) fn();
    };
  }, []);

  const activeMicrosoftAccount = useMemo(() => {
    const activeId = bootstrap.accounts.activeAccountId;
    if (!activeId) return null;
    const found = bootstrap.accounts.accounts.find((a) => a.id === activeId);
    if (!found || found.accountType !== "microsoft" || !found.ownsMinecraft || found.needsReauth) {
      return null;
    }
    return found;
  }, [bootstrap.accounts]);

  const savedNebulaAccount = useMemo(() => {
    return (
      bootstrap.accounts.accounts.find(
        (a) => a.accountType === "nebula" && a.id === bootstrap.accounts.activeAccountId
      ) ??
      bootstrap.accounts.accounts.find((a) => a.accountType === "nebula") ??
      null
    );
  }, [bootstrap.accounts]);

  const activeNebulaAccount = useMemo(() => {
    if (accountGateMode !== "nebula") return null;
    if (activeNebulaOverride) {
      const fresh = bootstrap.accounts.accounts.find(
        (a) => a.accountType === "nebula" && a.id === activeNebulaOverride.id
      );
      return fresh ?? activeNebulaOverride;
    }
    return savedNebulaAccount;
  }, [accountGateMode, activeNebulaOverride, bootstrap.accounts.accounts, savedNebulaAccount]);

  const handleDownloadJava = useCallback(
    async (majorVersion: number) => {
      setJavaDownloadError(null);
      setJavaDownloadingMajor(majorVersion);
      setJavaDownloadProgress({
        majorVersion,
        stage: "metadata",
        message: `Preparando descarga de Adoptium Temurin ${majorVersion}...`,
        bytesDownloaded: 0,
        totalBytes: 0,
        percent: 2,
      });
      try {
        await downloadAdoptiumJava(majorVersion);
        await refreshBootstrap();
        setLaunchError(null);
      } catch (err) {
        setJavaDownloadError(err instanceof Error ? err.message : String(err));
      } finally {
        setJavaDownloadingMajor(null);
      }
    },
    [refreshBootstrap]
  );

  const canLaunchNow = true;

  const handleLaunchGame = useCallback(
    async (
      versionId: string,
      instanceFolder: string | null,
      connectServer?: string | null
    ) => {
      setLaunchError(null);
    setCrashReport(null);
    setProgress({
      runId: "pending",
      versionId,
      stage: "manifest",
      message: `Iniciando verificación SHA-1 de ${instanceFolder || versionId}...`,
      completed: 0,
      total: 1,
      bytesDownloaded: 0,
      totalBytes: 0,
      percent: 2,
    });
    setGameState({
      runId: "pending",
      versionId,
      status: "preparing",
      message: `Preparando ${instanceFolder || versionId}...`,
    });
    setConsoleOpen(true);

    try {
      const account = activeMicrosoftAccount
        ? { mode: "microsoft" as const, accountId: activeMicrosoftAccount.id }
        : activeNebulaAccount
          ? { mode: "nebula" as const, accountId: activeNebulaAccount.id }
          : { mode: "offline" as const, username: offlineUsername };

      const res = await launchGame({
        versionId,
        instanceFolder,
        account,
        ramMb,
        tzOffsetMinutes: new Date().getTimezoneOffset(),
        connectServer: connectServer ?? null,
      });
      setSelectedInstanceFolder(res.instanceFolder);
      await refreshBootstrap();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLaunchError(msg);
      setProgress(null);
      setGameState((prev) =>
        prev?.status === "preparing"
          ? { runId: prev.runId, versionId, status: "error", message: msg }
          : prev
      );
    }
  }, [activeMicrosoftAccount, activeNebulaAccount, offlineUsername, ramMb, refreshBootstrap]);

  const triggerAutoLaunchRef = useRef<(folderName: string) => Promise<void>>(async () => {});
  triggerAutoLaunchRef.current = async (folderName: string) => {
    const inst = bootstrap.instances.find(
      (i) => i.folderName.toLowerCase() === folderName.toLowerCase() || i.name.toLowerCase() === folderName.toLowerCase()
    );
    if (!inst) {
      setLaunchError(`Instancia '${folderName}' solicitada por --launch-instance / bandeja no existe en el sandbox.`);
      return;
    }
    if (!canLaunchNow) {
      setLaunchError(`Para lanzar '${inst.name}' en build release inicia sesión con Microsoft PKCE.`);
      return;
    }
    pendingAutoLaunchRef.current = null;
    setSelectedInstanceFolder(inst.folderName);
    await handleLaunchGame(inst.mcVersion, inst.folderName);
  };

  useEffect(() => {
    if (bootstrap.instances.length === 0) return;
    if (pendingAutoLaunchRef.current) {
      void triggerAutoLaunchRef.current(pendingAutoLaunchRef.current);
      return;
    }
    void consumePendingAutoLaunch().then((folder) => {
      if (folder) {
        setActiveTab("home");
        void triggerAutoLaunchRef.current(folder);
      }
    });
  }, [bootstrap.instances]);

  const handleStopGame = async () => {
    setIsStopping(true);
    try {
      await stopGame(gameState?.runId ?? null);
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : String(err));
      setIsStopping(false);
    }
  };

  const handleCancelDownload = async () => {
    try {
      await cancelDownload();
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : String(err));
    }
  };

  const wallpapers =
    bootstrap.galaxyWallpapers.length > 0
      ? bootstrap.galaxyWallpapers
      : INITIAL_BOOTSTRAP.galaxyWallpapers;

  const activeWallpaper = wallpapers[wallpaperIndex % wallpapers.length];
  const isGameRunning = gameState?.status === "running";
  const isPreparing = gameState?.status === "preparing";

  const activeInstanceForServers =
    bootstrap.instances.find((i) => i.folderName === selectedInstanceFolder) ??
    bootstrap.instances[0] ??
    null;

  const activeHomeBackgroundUrl = useMemo(() => {
    if (activeTab !== "home" || !activeInstanceForServers) return null;
    if (activeInstanceForServers.customBannerUrl) {
      return activeInstanceForServers.customBannerUrl;
    }
    return versionPanoramas[activeInstanceForServers.mcVersion] ?? null;
  }, [activeTab, activeInstanceForServers, versionPanoramas]);

  const returnToAccountGate = useCallback(() => {
    setActiveNebulaOverride(null);
    setConsoleOpen(false);
    setHomeModalState(null);
    setAccountGateMode("gate");
  }, []);

  const handleActiveAccountSelected = useCallback(
    (id: string | null, selected?: AppBootstrap["accounts"]["accounts"][number] | null) => {
      if (id === null) {
        setActiveNebulaOverride(null);
        setAccountGateMode((prev) => (prev === "nebula" ? "offline" : prev));
        return;
      }
      if (selected?.accountType === "nebula") {
        setActiveNebulaOverride(selected);
        setAccountGateMode("nebula");
      } else if (selected?.accountType === "microsoft") {
        setActiveNebulaOverride(null);
        setAccountGateMode("microsoft");
      }
    },
    []
  );

  const closePromptModal = closePromptOpen ? (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#04050d]/84 p-4">
      <div className="galaxy-glass-strong w-full max-w-md space-y-4 rounded-3xl border border-violet-400/35 p-5 shadow-2xl">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-white">¿Minimizar a la bandeja o salir?</h2>
          <p className="text-xs leading-relaxed text-slate-300">
            Puedes dejar Nebula Launcher en la bandeja del sistema para relanzar rápido o cerrarlo por completo.
          </p>
        </div>

        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-xs text-slate-200">
          <input
            type="checkbox"
            checked={closePromptRemember}
            onChange={(e) => setClosePromptRemember(e.target.checked)}
            className="galaxy-checkbox"
          />
          <span>No volver a preguntar (puedes cambiarlo luego en Ajustes)</span>
        </label>

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() => setClosePromptOpen(false)}
            className="cursor-pointer rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-xs text-slate-200 hover:bg-white/15"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              const rem = closePromptRemember;
              setClosePromptOpen(false);
              void performCloseAction("tray", rem).then(() => {
                if (rem) void refreshBootstrap();
              });
            }}
            className="cursor-pointer rounded-xl border border-violet-400/40 bg-violet-600/85 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-500"
          >
            Minimizar a la bandeja
          </button>
          <button
            type="button"
            onClick={() => {
              const rem = closePromptRemember;
              setClosePromptOpen(false);
              void performCloseAction("exit", rem);
            }}
            className="cursor-pointer rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
          >
            Salir
          </button>
        </div>
      </div>
    </div>
  ) : null;

  if (accountGateMode === "gate") {
    return (
      <>
      <AccountGateView
        offlineUsername={offlineUsername}
        onChangeOfflineUsername={setOfflineUsername}
        savedNebulaAccount={savedNebulaAccount}
        performanceMode={bootstrap.config.performanceMode}
        onEnterOffline={(name) => {
          setOfflineUsername(name);
          setAccountGateMode("offline");
          setActiveTab("home");
        }}
        onEnterNebula={(acc) => {
          setActiveNebulaOverride(acc);
          setAccountGateMode("nebula");
          setActiveTab("home");
          void refreshBootstrap();
        }}
      />
      {closePromptModal}
      </>
    );
  }

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#050611] text-slate-100">
      <BackgroundStage
        wallpaper={activeWallpaper}
        backgroundUrl={activeHomeBackgroundUrl}
        performanceMode={bootstrap.config.performanceMode}
      />

      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        activeWallpaper={activeWallpaper}
        onCycleWallpaper={() => setWallpaperIndex((prev) => (prev + 1) % wallpapers.length)}
        buildMode={bootstrap.buildMode}
        activeMicrosoftAccount={activeMicrosoftAccount}
        activeNebulaAccount={activeNebulaAccount}
        offlineUsername={offlineUsername}
        onSwitchAccount={returnToAccountGate}
        isGameRunning={isGameRunning}
        onOpenConsole={() => setConsoleOpen(true)}
        logCount={logs.length}
      />

      {bootstrapError && (
        <div className="relative z-20 mx-6 mt-2 rounded-xl border border-amber-400/40 bg-[#1b1407]/92 px-4 py-2 text-xs text-amber-100">
          Aviso al conectar con Rust IPC: {bootstrapError}
        </div>
      )}

      {(updaterState.stage === "available" ||
        updaterState.stage === "downloading" ||
        updaterState.stage === "ready") &&
        !updateDismissed && (
          <div className="relative z-20 mx-6 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-400/40 bg-[#081a24]/92 px-4 py-2 text-xs text-cyan-100">
            <span>
              {updaterState.stage === "ready" ? (
                <>
                  Actualización <strong>v{updaterState.latestVersion}</strong> lista para instalar (firma Ed25519 verificada).
                </>
              ) : updaterState.stage === "downloading" ? (
                <>
                  Descargando <strong>v{updaterState.latestVersion}</strong>
                  {updaterState.percent !== null ? ` (${updaterState.percent}%)` : "..."}
                </>
              ) : (
                <>
                  Actualización disponible: <strong>v{updaterState.currentVersion}</strong> →{" "}
                  <strong>v{updaterState.latestVersion}</strong>{" "}
                  <span className="opacity-80">(GitHub Releases · firma Ed25519)</span>
                </>
              )}
            </span>
            <div className="flex items-center gap-2">
              {updaterState.stage === "ready" ? (
                <button
                  type="button"
                  onClick={() => void handleApplyAndRelaunch()}
                  className="cursor-pointer rounded-lg bg-emerald-600/85 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                >
                  Reiniciar para aplicar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab("settings")}
                  className="cursor-pointer rounded-lg bg-sky-600/80 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-500"
                >
                  {updaterState.stage === "downloading" ? "Ver progreso" : "Ver / Instalar"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setUpdateDismissed(true)}
                className="cursor-pointer rounded-lg border border-white/15 bg-white/8 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/15"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}

      <div
        key={activeTab}
        className="nebula-view-enter relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden"
      >
      {activeTab === "home" ? (
        <HomeView
          bootstrap={bootstrap}
          activeMicrosoftAccount={activeMicrosoftAccount}
          activeNebulaAccount={activeNebulaAccount}
          customSkinUrl={customSkinUrl}
          selectedInstanceFolder={selectedInstanceFolder}
          onSelectInstance={setSelectedInstanceFolder}
          selectedVanillaVersion={selectedVanillaVersion}
          onSelectVanillaVersion={setSelectedVanillaVersion}
          offlineUsername={offlineUsername}
          onChangeOfflineUsername={setOfflineUsername}
          ramMb={ramMb}
          onChangeRamMb={setRamMb}
          onLaunchGame={handleLaunchGame}
          onStopGame={handleStopGame}
          onCancelDownload={handleCancelDownload}
          onOpenConsole={() => setConsoleOpen(true)}
          onOpenInstanceUtility={(inst, tab) => setHomeModalState({ instance: inst, tab })}
          onNavigate={setActiveTab}
          gameState={gameState}
          progress={progress}
          launchError={launchError}
          isStopping={isStopping}
          onDownloadJava={handleDownloadJava}
          javaDownloadingMajor={javaDownloadingMajor}
          javaDownloadProgress={javaDownloadProgress}
          javaDownloadError={javaDownloadError}
          versionPanoramas={versionPanoramas}
        />
      ) : activeTab === "instances" ? (
        <InstancesView
          bootstrap={bootstrap}
          selectedInstanceFolder={selectedInstanceFolder}
          onSelectInstance={setSelectedInstanceFolder}
          onRefreshBootstrap={refreshBootstrap}
          onLaunchGame={handleLaunchGame}
          onStopGame={handleStopGame}
          isGameRunning={isGameRunning}
          isPreparing={isPreparing}
          canLaunchNow={canLaunchNow}
          versionPanoramas={versionPanoramas}
        />
      ) : activeTab === "discover" ? (
        <DiscoverView
          bootstrap={bootstrap}
          selectedInstanceFolder={selectedInstanceFolder}
          onSelectInstance={setSelectedInstanceFolder}
          onRefreshBootstrap={refreshBootstrap}
          onNavigateInstances={() => setActiveTab("instances")}
        />
      ) : activeTab === "wardrobe" ? (
        <WardrobeView
          activeMicrosoftAccount={activeMicrosoftAccount}
          activeNebulaAccount={activeNebulaAccount}
          offlineUsername={activeNebulaAccount?.username || offlineUsername}
          currentSkinUrl={
            customSkinUrl ||
            activeNebulaAccount?.skinUrl ||
            activeMicrosoftAccount?.skinUrl ||
            "/textures/default_skin.png"
          }
          onApplySkinUrl={(url) => setCustomSkinUrl(url)}
          onNebulaSkinSaved={async (updated) => {
            setActiveNebulaOverride(updated);
            await refreshBootstrap();
          }}
        />
      ) : activeTab === "social" ? (
        <SocialView
          activeNebulaAccount={activeNebulaAccount}
          isGameRunning={isGameRunning}
          onSwitchAccount={returnToAccountGate}
        />
      ) : activeTab === "servers" ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="galaxy-glass hud-edge-teal relative z-10 mx-6 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-lg font-bold text-white">Servidores por instancia</h1>
                <span className="rounded border border-teal-400/35 bg-teal-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-teal-200">
                  servers.dat
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Cada instancia mantiene su propia lista en{" "}
                <code className="text-slate-300">
                  instances/{activeInstanceForServers?.folderName ?? "<instancia>"}/servers.dat
                </code>
                .
              </p>
            </div>

            {bootstrap.instances.length > 0 && activeInstanceForServers && (
              <label className="flex items-center gap-2 text-xs">
                <span className="text-slate-300">Instancia activa:</span>
                <select
                  value={activeInstanceForServers.folderName}
                  onChange={(e) => setSelectedInstanceFolder(e.target.value)}
                  className="cursor-pointer rounded-xl border border-violet-400/35 bg-black/55 px-3 py-1.5 text-xs font-medium text-white focus:border-violet-400 focus:outline-none"
                >
                  {bootstrap.instances.map((inst) => (
                    <option key={inst.folderName} value={inst.folderName} className="bg-[#0b0d1d]">
                      {inst.name} ({inst.mcVersion} · {inst.loader})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {activeInstanceForServers ? (
            <WorldsOptionsModal
              instance={activeInstanceForServers}
              initialTab="servers"
              embedded
              onConnectServer={(serverIp) => {
                setSelectedInstanceFolder(activeInstanceForServers.folderName);
                void handleLaunchGame(
                  activeInstanceForServers.mcVersion,
                  activeInstanceForServers.folderName,
                  serverIp
                );
              }}
            />
          ) : (
            <div className="relative z-10 flex flex-1 items-center justify-center p-6">
              <div className="galaxy-glass rounded-3xl px-8 py-6 text-center text-xs text-slate-300">
                Crea o importa una instancia en el sandbox para consultar su <code>servers.dat</code>.
              </div>
            </div>
          )}
        </div>
      ) : activeTab === "stats" ? (
        <StatsView />
      ) : (
        <SettingsView
          bootstrap={bootstrap}
          authProgress={authProgress}
          onRefreshBootstrap={refreshBootstrap}
          onActiveAccountRemoved={returnToAccountGate}
          onActiveAccountSelected={handleActiveAccountSelected}
          updaterState={updaterState}
          onCheckUpdates={() => void handleCheckUpdates(false)}
          onDownloadUpdate={() => void handleDownloadUpdate()}
          onApplyUpdate={() => void handleApplyAndRelaunch()}
          selectedInstanceFolder={selectedInstanceFolder}
          onDownloadJava={handleDownloadJava}
          javaDownloadingMajor={javaDownloadingMajor}
          javaDownloadProgress={javaDownloadProgress}
          javaDownloadError={javaDownloadError}
        />
      )}
      </div>

      <ConsoleDrawer
        open={consoleOpen}
        onClose={() => setConsoleOpen(false)}
        logs={logs}
        onClearLogs={() => setLogs([])}
        gameState={gameState}
        progress={progress}
        crashReport={crashReport}
        onDismissCrash={() => setCrashReport(null)}
        onStopGame={() => void handleStopGame()}
        onCancelDownload={() => void handleCancelDownload()}
        isStopping={isStopping}
      />

      {homeModalState && (
        <WorldsOptionsModal
          instance={homeModalState.instance}
          initialTab={homeModalState.tab}
          onClose={() => setHomeModalState(null)}
          onConnectServer={(serverIp) => {
            const target = homeModalState.instance;
            setHomeModalState(null);
            setSelectedInstanceFolder(target.folderName);
            void handleLaunchGame(target.mcVersion, target.folderName, serverIp);
          }}
        />
      )}
      {closePromptModal}
    </div>
  );
}

export default App;
