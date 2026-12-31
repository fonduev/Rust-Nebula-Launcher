import { ResizeEdges } from "./components/layout/ResizeEdges";
import { EmptyState, notify, useEscape } from "./components/ui/Feedback";
import { Server } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cancelDownload,
  clearActiveSession,
  consumePendingAutoLaunch,
  consumePendingEmailVerified,
  downloadAdoptiumJava,
  exportDiagnosticsZip,
  getAppBootstrap,
  getVersionPanoramas,
  launchGame,
  listenAuthProgress,
  listenAutoLaunchInstance,
  listenCloseRequestedAsk,
  listenEmailVerified,
  listenGameCrash,
  listenGameLog,
  listenGameState,
  listenJavaDownloadProgress,
  listenLaunchProgress,
  loadLocalSkin,
  openInstanceFolder,
  performCloseAction,
  restoreActiveSession,
  selectActiveAccount,
  setLocalSession,
  stopGame,
  updateLauncherConfig,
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
import { Sidebar, type NavTab } from "./components/layout/Sidebar";
import {
  isLaunchIntroEnabled,
  prefersReducedMotion,
  SPLASH_FADE_START_MS,
  SplashIntro,
} from "./components/layout/SplashIntro";
import { TopNav } from "./components/layout/TopNav";
import { ConsoleDrawer } from "./components/console/ConsoleDrawer";
import { OnboardingModal, type OnboardingSaveValues } from "./components/onboarding/OnboardingModal";
import { SidebarWalkthrough } from "./components/onboarding/SidebarWalkthrough";
import { CommandPalette, type PaletteCommand } from "./components/layout/CommandPalette";
import { FeaturedServerCard } from "./components/featured/FeaturedServerCard";
import { ImportInstanceModal } from "./features/instances/ImportInstanceModal";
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
  platform: "",
  nativeUpdates: false,
  sessionStorageFallback: false,
  activeTheme: "galaxy",
  offlineDevUnlocked: true,
  sandboxMcDir: "",
  launcherDataDir: "",
  sandboxExists: false,
  galaxyWallpapers: ["nebula.jpg", "galaxy.jpg", "cosmos.jpg", "starry_night.jpg"],
  instances: [],
  localVersions: [],
  detectedJavas: [],
  systemRamTotalMb: 0,
  recommendedRamMb: 4096,
  accounts: {
    activeAccountId: null,
    offlineUnlocked: false,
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
    offlineMode: false,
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
  const [showWallpaper, setShowWallpaper] = useState<boolean>(false);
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
  const [accountGateMode, setAccountGateMode] = useState<
    "loading" | "gate" | "nebula" | "offline" | "microsoft"
  >("loading");
  const [activeNebulaOverride, setActiveNebulaOverride] = useState<AppBootstrap["accounts"]["accounts"][number] | null>(null);
  const [updaterState, setUpdaterState] = useState<UpdaterSnapshot>(
    () => createInitialUpdaterSnapshot(INITIAL_BOOTSTRAP.appVersion)
  );
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const pendingUpdateRef = useRef<Update | null>(null);
  const [closePromptOpen, setClosePromptOpen] = useState(false);
  const [closePromptRemember, setClosePromptRemember] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
  const [globalImportOpen, setGlobalImportOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const onboardingCheckedRef = useRef(false);
  const [javaDownloadProgress, setJavaDownloadProgress] = useState<JavaDownloadProgressEvent | null>(null);
  const [javaDownloadingMajor, setJavaDownloadingMajor] = useState<number | null>(null);
  const [javaDownloadError, setJavaDownloadError] = useState<string | null>(null);
  const [versionPanoramas, setVersionPanoramas] = useState<Record<string, string>>({});
  const pendingAutoLaunchRef = useRef<string | null>(null);
  const ramInitializedRef = useRef<boolean>(false);
  const restoreAttemptedRef = useRef<boolean>(false);
  const introStartRef = useRef<number>(Date.now());
  const [introReducedMotion] = useState<boolean>(() => prefersReducedMotion());
  const [introActive, setIntroActive] = useState<boolean>(() => isLaunchIntroEnabled());
  const [introLateResolve, setIntroLateResolve] = useState<boolean>(false);
  const handleIntroDone = useCallback(() => {
    setIntroActive(false);
  }, []);

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await getAppBootstrap();
      setBootstrap(data);
      if (!ramInitializedRef.current) {
        ramInitializedRef.current = true;
        setRamMb(data.recommendedRamMb || data.config?.ramMb || 4096);
      }
      setSelectedInstanceFolder(prev => data.instances.some(i => i.folderName === prev)
        ? prev : data.instances[0]?.folderName ?? null);
      setSelectedVanillaVersion(prev => data.localVersions.some(v => v.id === prev && v.isVanilla)
        ? prev : data.localVersions.find(v => v.isVanilla)?.id ?? prev);
      setBootstrapError(null);
    } catch (err) {
      setBootstrapError(
        err instanceof Error ? err.message : "No se pudieron cargar tus datos."
      );
    }
  }, []);

  useEffect(() => {
    if (restoreAttemptedRef.current) return;
    restoreAttemptedRef.current = true;
    let cancelled = false;
    const init = async () => {
      await refreshBootstrap();
      try {
        const res = await restoreActiveSession();
        if (cancelled) return;
        if (Date.now() - introStartRef.current > SPLASH_FADE_START_MS) {
          setIntroLateResolve(true);
        }
        if (res.mode === "microsoft") {
          setActiveNebulaOverride(null);
          setAccountGateMode("microsoft");
        } else if (res.mode === "nebula") {
          setActiveNebulaOverride(res.account ?? null);
          setAccountGateMode("nebula");
        } else if (res.mode === "local") {
          setActiveNebulaOverride(null);
          setOfflineUsername(res.localUsername || "NebulaPlayer");
          setAccountGateMode("offline");
        } else {
          setActiveNebulaOverride(null);
          if (res.localUsername) setOfflineUsername(res.localUsername);
          setAccountGateMode("gate");
        }
        if (res.warning) {
          notify({ ok: !res.sessionInvalidated, text: res.warning });
        }
        await refreshBootstrap();
      } catch {
        if (!cancelled) {
          if (Date.now() - introStartRef.current > SPLASH_FADE_START_MS) {
            setIntroLateResolve(true);
          }
          setAccountGateMode("gate");
        }
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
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
      message: "Descargando y verificando la actualización…",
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
    if (!bootstrap.nativeUpdates || !bootstrap.config.autoUpdate) return;
    void handleCheckUpdates(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootstrap.nativeUpdates, bootstrap.config.autoUpdate]);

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
      const u9 = await listenEmailVerified(() => {
        if (disposed) return;
        notify({ ok: true, text: "Correo verificado. Ya puedes iniciar sesión." });
      });
      void consumePendingEmailVerified().then((pending) => {
        if (!disposed && pending) {
          notify({ ok: true, text: "Correo verificado. Ya puedes iniciar sesión." });
        }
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
        u9();
      } else {
        unlisteners.push(u1, u2, u3, u4, u5, u6, u7, u8, u9);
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

  const savedMicrosoftAccount = useMemo(() => {
    const eligible = (a: AppBootstrap["accounts"]["accounts"][number]) =>
      a.accountType === "microsoft" && a.ownsMinecraft && !a.needsReauth;
    return (
      bootstrap.accounts.accounts.find(
        (a) => eligible(a) && a.id === bootstrap.accounts.activeAccountId
      ) ??
      bootstrap.accounts.accounts.find(eligible) ??
      null
    );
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

  const canLaunchNow = bootstrap !== INITIAL_BOOTSTRAP && bootstrap.accounts.offlineUnlocked;
  const [lastLaunchOffline, setLastLaunchOffline] = useState(false);

  const handleToggleOfflineMode = useCallback(
    async (enabled: boolean) => {
      try {
        const saved = await updateLauncherConfig({ ...bootstrap.config, offlineMode: enabled });
        setBootstrap((prev) => ({ ...prev, config: saved }));
      } catch (err) {
        notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
      }
    },
    [bootstrap.config, notify]
  );

  const handleLaunchGame = useCallback(
    async (
      versionId: string,
      instanceFolder: string | null,
      connectServer?: string | null
    ) => {
    if (!canLaunchNow) {
      notify({
        ok: false,
        text: "Conecta una cuenta Microsoft con licencia de Minecraft en Ajustes para verificar este equipo.",
      });
      return;
    }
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
      setLastLaunchOffline(Boolean(res.isOfflineSession));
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
  }, [activeMicrosoftAccount, activeNebulaAccount, offlineUsername, ramMb, refreshBootstrap, canLaunchNow]);

  const triggerAutoLaunchRef = useRef<(folderName: string) => Promise<void>>(async () => {});
  triggerAutoLaunchRef.current = async (folderName: string) => {
    const inst = bootstrap.instances.find(
      (i) => i.folderName.toLowerCase() === folderName.toLowerCase() || i.name.toLowerCase() === folderName.toLowerCase()
    );
    if (!inst) {
      setLaunchError(`Instancia '${folderName}' no está disponible.`);
      return;
    }
    if (!canLaunchNow) {
      setLaunchError(`Para lanzar '${inst.name}' verifica tu licencia de Minecraft con Microsoft.`);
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

  useEffect(() => {
    if (accountGateMode === "loading" || accountGateMode === "gate") return;
    if (onboardingCheckedRef.current) return;
    if (!bootstrap.sandboxMcDir && bootstrap.platform !== "preview") return;
    onboardingCheckedRef.current = true;
    if (bootstrap.config.onboardingCompleted) return;
    if (bootstrap.instances.length > 0) {
      void updateLauncherConfig({ ...bootstrap.config, onboardingCompleted: true })
        .then(() => refreshBootstrap())
        .catch(() => {});
      return;
    }
    setOnboardingOpen(true);
  }, [accountGateMode, bootstrap, refreshBootstrap]);

  const handleOnboardingSave = useCallback(
    async (vals?: OnboardingSaveValues) => {
      setOnboardingOpen(false);
      const completed = Boolean(vals);
      const nextCfg = {
        ...bootstrap.config,
        onboardingCompleted: true,
        ...(vals
          ? {
              language: vals.language,
              ramMb: vals.ramMb,
              customDataDir: vals.customDataDir,
              performanceMode: vals.performanceMode,
            }
          : {}),
      };
      if (vals?.ramMb) setRamMb(vals.ramMb);
      if (vals) setShowWallpaper(vals.showWallpaper);
      try {
        await updateLauncherConfig(nextCfg);
        await refreshBootstrap();
      } catch {
        // Silencioso en preview
      }
      if (completed && !bootstrap.config.walkthroughCompleted) {
        setWalkthroughOpen(true);
      }
    },
    [bootstrap.config, refreshBootstrap]
  );

  const handleWalkthroughFinish = useCallback(async () => {
    setWalkthroughOpen(false);
    if (bootstrap.config.walkthroughCompleted) return;
    try {
      await updateLauncherConfig({ ...bootstrap.config, walkthroughCompleted: true });
      await refreshBootstrap();
    } catch {
      // Silencioso en preview
    }
  }, [bootstrap.config, refreshBootstrap]);

  const handleDeferImport = useCallback(
    async (vals: OnboardingSaveValues) => {
      setOnboardingOpen(false);
      setRamMb(vals.ramMb);
      setShowWallpaper(vals.showWallpaper);
      const nextCfg = {
        ...bootstrap.config,
        onboardingCompleted: true,
        importDeferred: true,
        importHintPending: true,
        language: vals.language,
        ramMb: vals.ramMb,
        customDataDir: vals.customDataDir,
        performanceMode: vals.performanceMode,
      };
      setBootstrap((prev) => ({ ...prev, config: nextCfg }));
      try {
        await updateLauncherConfig(nextCfg);
        await refreshBootstrap();
      } catch {}
      if (!bootstrap.config.walkthroughCompleted) {
        setWalkthroughOpen(true);
      }
    },
    [bootstrap.config, refreshBootstrap]
  );

  const handleDismissImportHint = useCallback(async () => {
    const nextCfg = { ...bootstrap.config, importHintPending: false };
    setBootstrap((prev) => ({ ...prev, config: nextCfg }));
    try {
      await updateLauncherConfig(nextCfg);
      await refreshBootstrap();
    } catch {}
  }, [bootstrap.config, refreshBootstrap]);

  const handleImportCompleted = useCallback(async () => {
    const nextCfg = {
      ...bootstrap.config,
      importDeferred: false,
      importHintPending: false,
    };
    setBootstrap((prev) => ({ ...prev, config: nextCfg }));
    try {
      await updateLauncherConfig(nextCfg);
      await refreshBootstrap();
    } catch {}
  }, [bootstrap.config, refreshBootstrap]);

  useEffect(() => {
    if (accountGateMode === "loading" || accountGateMode === "gate") return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        const tag = (document.activeElement?.tagName ?? "").toUpperCase();
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if (document.querySelector('[role="dialog"]')) return;
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [accountGateMode]);

  const paletteCommands = useMemo<PaletteCommand[]>(() => {
    const isEn = bootstrap.config.language === "en";
    const views: PaletteCommand[] = [
      { id: "v-home", group: isEn ? "Navigate" : "Ir a", label: isEn ? "Home" : "Inicio", run: () => setActiveTab("home") },
      { id: "v-instances", group: isEn ? "Navigate" : "Ir a", label: isEn ? "Instances" : "Instancias", run: () => setActiveTab("instances") },
      { id: "v-discover", group: isEn ? "Navigate" : "Ir a", label: "Workshop", run: () => setActiveTab("discover") },
      { id: "v-wardrobe", group: isEn ? "Navigate" : "Ir a", label: isEn ? "Wardrobe" : "Armario", run: () => setActiveTab("wardrobe") },
      { id: "v-social", group: isEn ? "Navigate" : "Ir a", label: "Social", run: () => setActiveTab("social") },
      { id: "v-servers", group: isEn ? "Navigate" : "Ir a", label: isEn ? "Servers" : "Servidores", run: () => setActiveTab("servers") },
      { id: "v-stats", group: isEn ? "Navigate" : "Ir a", label: isEn ? "Statistics" : "Estadísticas", run: () => setActiveTab("stats") },
      { id: "v-console", group: isEn ? "Navigate" : "Ir a", label: isEn ? "Console" : "Consola", run: () => setConsoleOpen(true) },
      { id: "v-settings", group: isEn ? "Navigate" : "Ir a", label: isEn ? "Settings" : "Ajustes", run: () => setActiveTab("settings") },
      {
        id: "a-import", group: isEn ? "Actions" : "Acciones", label: isEn ? "Import instance" : "Importar instancia",
        run: () => { setActiveTab("instances"); setGlobalImportOpen(true); },
      },
      {
        id: "a-diag", group: isEn ? "Actions" : "Acciones", label: isEn ? "Export diagnostics" : "Exportar diagnóstico",
        run: () => { void exportDiagnosticsZip(null).then((r) => notify({ ok: true, text: r.zipPath })).catch(() => {}); },
      },
      {
        id: "a-guide", group: isEn ? "Actions" : "Acciones", label: isEn ? "View quick guide" : "Ver guía rápida",
        run: () => setWalkthroughOpen(true),
      },
    ];
    const instCmds: PaletteCommand[] = bootstrap.instances.map((i) => ({
      id: `i-${i.folderName}`,
      group: isEn ? "Instances" : "Instancias",
      label: i.name,
      subtitle: `${i.loader} ${i.mcVersion}`,
      run: () => {
        setSelectedInstanceFolder(i.folderName);
        setActiveTab("home");
      },
    }));
    return [...views, ...instCmds];
  }, [bootstrap.config.language, bootstrap.instances]);

  const handleCrashAction = useCallback(
    (action: string, report: typeof crashReport) => {
      if (!report) return;
      if (action === "open-mods") {
        void openInstanceFolder(report.instanceFolder, "mods").catch(() => {});
      } else if (action === "adjust-ram") {
        setConsoleOpen(false);
        setActiveTab("settings");
      } else if (action === "download-java") {
        setConsoleOpen(false);
        setActiveTab("settings");
      } else if (action === "export-diagnostics") {
        void exportDiagnosticsZip(null)
          .then((res) =>
            notify({
              ok: true,
              text: `Diagnóstico guardado en ${res.zipPath}.`,
            })
          )
          .catch((e) =>
            notify({ ok: false, text: e instanceof Error ? e.message : String(e) })
          );
      }
    },
    []
  );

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
    void clearActiveSession()
      .then(() => refreshBootstrap())
      .catch(() => void refreshBootstrap());
  }, [refreshBootstrap]);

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

  useEscape(closePromptOpen, () => setClosePromptOpen(false), true);
  useEscape(consoleOpen && !closePromptOpen, () => setConsoleOpen(false));

  const closePromptModal = closePromptOpen ? (
    <div data-close-prompt role="dialog" aria-label="Cerrar Nebula" aria-modal="true" className="fixed inset-0 z-[180] flex items-center justify-center bg-[#09090B]/84 p-4">
      <div className="w-full max-w-md space-y-4 rounded-[10px] border border-[#27272A] bg-[#111113] p-5 shadow-2xl">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-[#FAFAFA]">¿Minimizar a la bandeja o salir?</h2>
          <p className="text-xs leading-relaxed text-[#A1A1AA]">
            Puedes dejar Nebula en la bandeja del sistema o cerrarlo por completo.
          </p>
        </div>

        <label className="flex cursor-pointer items-center gap-2 rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA]">
          <input
            type="checkbox"
            checked={closePromptRemember}
            onChange={(e) => setClosePromptRemember(e.target.checked)}
            className="galaxy-checkbox"
          />
          <span>No volver a preguntar</span>
        </label>

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() => setClosePromptOpen(false)}
            className="obs-btn-secondary cursor-pointer px-3 py-2 text-xs font-medium"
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
            className="obs-btn-secondary cursor-pointer px-3.5 py-2 text-xs font-medium"
          >
            Minimizar
          </button>
          <button
            type="button"
            onClick={() => {
              const rem = closePromptRemember;
              setClosePromptOpen(false);
              void performCloseAction("exit", rem);
            }}
            className="cursor-pointer rounded-[8px] bg-[#27272A] px-4 py-2 text-xs font-semibold text-[#FAFAFA] hover:opacity-90"
          >
            Salir
          </button>
        </div>
      </div>
    </div>
  ) : null;

  const applyAppReveal = introActive && !introLateResolve;

  const renderScreen = () => {
    if (accountGateMode === "loading") {
      return (
        <>
          <div
            aria-busy="true"
            aria-label={bootstrap.config.language === "en" ? "Starting Nebula Launcher" : "Iniciando Nebula Launcher"}
            className="flex h-screen w-screen items-center justify-center bg-[#09090B]"
          >
            {!introActive && (
              <img
                src="/logos/nebula-logo.png"
                alt="Nebula Launcher"
                width={96}
                height={96}
                draggable={false}
                className="h-24 w-24 select-none object-contain opacity-80"
              />
            )}
          </div>
          {bootstrap.platform === "linux" && <ResizeEdges />}
          {closePromptModal}
        </>
      );
    }

    if (accountGateMode === "gate") {
      return (
        <>
          <div
            className={`h-screen w-screen bg-[#09090B] ${
              applyAppReveal ? "nebula-app-reveal" : ""
            }`}
          >
            <AccountGateView
              offlineUsername={offlineUsername}
              onChangeOfflineUsername={setOfflineUsername}
              savedMicrosoftAccount={savedMicrosoftAccount}
              savedNebulaAccount={savedNebulaAccount}
              authProgress={authProgress}
              platform={bootstrap.platform}
              sessionStorageFallback={bootstrap.sessionStorageFallback}
              performanceMode={bootstrap.config.performanceMode}
              offlineUnlocked={bootstrap.accounts.offlineUnlocked}
              hasVerifiedMicrosoftOwnership={bootstrap.accounts.hasVerifiedMicrosoftOwnership}
              onEnterMicrosoft={(acc) => {
                setActiveNebulaOverride(null);
                setAccountGateMode("microsoft");
                setActiveTab("home");
                if (acc && bootstrap.accounts.activeAccountId !== acc.id) {
                  void selectActiveAccount(acc.id)
                    .then(() => refreshBootstrap())
                    .catch(() => void refreshBootstrap());
                } else {
                  void refreshBootstrap();
                }
              }}
              onEnterOffline={(name) => {
                setOfflineUsername(name);
                setAccountGateMode("offline");
                setActiveTab("home");
                void setLocalSession(name)
                  .then(() => refreshBootstrap())
                  .catch(() => {});
              }}
              onEnterNebula={(acc) => {
                setActiveNebulaOverride(acc);
                setAccountGateMode("nebula");
                setActiveTab("home");
                void selectActiveAccount(acc.id)
                  .then(() => refreshBootstrap())
                  .catch(() => void refreshBootstrap());
              }}
            />
          </div>
          {bootstrap.platform === "linux" && <ResizeEdges />}
          {closePromptModal}
        </>
      );
    }

    return (
      <div
        className={`relative flex h-screen w-screen overflow-hidden bg-[#09090B] text-[#FAFAFA] ${
          applyAppReveal ? "nebula-app-reveal" : ""
        }`}
      >
      <BackgroundStage
        wallpaper={activeWallpaper}
        backgroundUrl={activeHomeBackgroundUrl}
        performanceMode={bootstrap.config.performanceMode}
        showWallpaper={showWallpaper}
      />

      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        activeMicrosoftAccount={activeMicrosoftAccount}
        activeNebulaAccount={activeNebulaAccount}
        offlineUsername={offlineUsername}
        onSwitchAccount={returnToAccountGate}
        isGameRunning={isGameRunning}
        onOpenConsole={() => setConsoleOpen(true)}
        logCount={logs.length}
      />

      <div className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <TopNav transparent={Boolean(activeHomeBackgroundUrl) && activeTab === "home"} />

      {bootstrapError && (
        <div className="relative z-20 mx-6 mt-1 rounded-[8px] border border-[#FAFAFA]/40 bg-[#111113] px-4 py-2 text-xs text-[#FAFAFA]">
          {bootstrapError}
        </div>
      )}

      {(updaterState.stage === "available" ||
        updaterState.stage === "downloading" ||
        updaterState.stage === "ready") &&
        !updateDismissed && (
          <div className="relative z-20 mx-6 mt-1 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#27272A] bg-[#111113] px-4 py-2 text-xs text-[#FAFAFA]">
            <span>
              {updaterState.stage === "ready" ? (
                <>Actualización <strong>v{updaterState.latestVersion}</strong> lista para aplicar.</>
              ) : updaterState.stage === "downloading" ? (
                <>
                  Descargando <strong>v{updaterState.latestVersion}</strong>
                  {updaterState.percent !== null ? ` (${updaterState.percent}%)` : "..."}
                </>
              ) : (
                <>
                  Nueva versión disponible: <strong>v{updaterState.latestVersion}</strong>
                </>
              )}
            </span>
            <div className="flex items-center gap-2">
              {updaterState.stage === "ready" ? (
                <button
                  type="button"
                  onClick={() => void handleApplyAndRelaunch()}
                  className="obs-btn-primary cursor-pointer px-2.5 py-1 text-[11px] font-semibold"
                >
                  Reiniciar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab("settings")}
                  className="obs-btn-primary cursor-pointer px-2.5 py-1 text-[11px] font-semibold"
                >
                  {updaterState.stage === "downloading" ? "Ver progreso" : "Instalar"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setUpdateDismissed(true)}
                className="obs-btn-secondary cursor-pointer px-2 py-1 text-[11px]"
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
          onToggleOfflineMode={handleToggleOfflineMode}
          lastLaunchOffline={lastLaunchOffline}
        />
      ) : activeTab === "instances" ? (
        <InstancesView
          bootstrap={bootstrap}
          loading={bootstrap === INITIAL_BOOTSTRAP && !bootstrapError}
          selectedInstanceFolder={selectedInstanceFolder}
          onSelectInstance={setSelectedInstanceFolder}
          onRefreshBootstrap={refreshBootstrap}
          onLaunchGame={handleLaunchGame}
          onStopGame={handleStopGame}
          isGameRunning={isGameRunning}
          isPreparing={isPreparing}
          canLaunchNow={canLaunchNow}
          versionPanoramas={versionPanoramas}
          language={bootstrap.config.language}
          importHintPending={Boolean(bootstrap.config.importHintPending)}
          onDismissImportHint={() => void handleDismissImportHint()}
          onImportCompleted={() => void handleImportCompleted()}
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
          language={bootstrap.config.language}
          showActivity={bootstrap.config.socialShowActivity !== false}
          onToggleShowActivity={(next) => {
            const nextCfg = { ...bootstrap.config, socialShowActivity: next };
            setBootstrap((prev) => ({ ...prev, config: nextCfg }));
            void updateLauncherConfig(nextCfg).catch(() => {});
          }}
          onSwitchAccount={returnToAccountGate}
        />
      ) : activeTab === "servers" ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          {activeInstanceForServers ? (
            <WorldsOptionsModal
              instance={activeInstanceForServers}
              key={activeInstanceForServers.folderName}
              initialTab="servers"
              embedded
              instances={bootstrap.instances}
              localVersions={bootstrap.localVersions}
              onSelectInstance={setSelectedInstanceFolder}
              onConnectServer={(serverIp, target) => {
                if (target) {
                  if (target.instanceFolder) {
                    setSelectedInstanceFolder(target.instanceFolder);
                  }
                  void handleLaunchGame(target.versionId, target.instanceFolder, serverIp);
                } else {
                  setSelectedInstanceFolder(activeInstanceForServers.folderName);
                  void handleLaunchGame(
                    activeInstanceForServers.mcVersion,
                    activeInstanceForServers.folderName,
                    serverIp
                  );
                }
              }}
            />
          ) : (
            <div className="relative z-10 flex flex-1 items-center justify-center p-6">
              <EmptyState icon={Server} text="Necesitas una instancia para guardar servidores."
                action="Ver instancias" onClick={() => setActiveTab("instances")} />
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
          onSignOut={returnToAccountGate}
          onOpenOnboarding={() => setOnboardingOpen(true)}
          onOpenWalkthrough={() => setWalkthroughOpen(true)}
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
          showWallpaper={showWallpaper}
          activeWallpaper={activeWallpaper}
          onChangeAppearance={(nextShow, nextIdx) => {
            setShowWallpaper(nextShow);
            if (typeof nextIdx === "number") setWallpaperIndex(nextIdx);
          }}
        />
      )}
      </div>
      </div>

      <ConsoleDrawer
        open={consoleOpen}
        onClose={() => setConsoleOpen(false)}
        language={bootstrap.config.language}
        logs={logs}
        onClearLogs={() => setLogs([])}
        gameState={gameState}
        progress={progress}
        crashReport={crashReport}
        onDismissCrash={() => setCrashReport(null)}
        onCrashAction={handleCrashAction}
        onStopGame={() => void handleStopGame()}
        onCancelDownload={() => void handleCancelDownload()}
        isStopping={isStopping}
      />

      {homeModalState && (
        <WorldsOptionsModal
          instance={homeModalState.instance}
          initialTab={homeModalState.tab}
          instances={bootstrap.instances}
          localVersions={bootstrap.localVersions}
          onClose={() => setHomeModalState(null)}
          onConnectServer={(serverIp, target) => {
            const fallback = homeModalState.instance;
            setHomeModalState(null);
            if (target) {
              if (target.instanceFolder) {
                setSelectedInstanceFolder(target.instanceFolder);
              }
              void handleLaunchGame(target.versionId, target.instanceFolder, serverIp);
            } else {
              setSelectedInstanceFolder(fallback.folderName);
              void handleLaunchGame(fallback.mcVersion, fallback.folderName, serverIp);
            }
          }}
        />
      )}
      {bootstrap.platform === "linux" && <ResizeEdges />}
      {closePromptModal}

      {activeTab === "home" && (
        <div className="pointer-events-auto fixed right-6 top-14 z-20 w-72">
          <FeaturedServerCard
            address={bootstrap.config.featuredServerAddress || ""}
            language={bootstrap.config.language}
            canJoin={Boolean(canLaunchNow && selectedInstanceFolder)}
            onSaveAddress={async (addr) => {
              const nextCfg = { ...bootstrap.config, featuredServerAddress: addr };
              setBootstrap((prev) => ({ ...prev, config: nextCfg }));
              try {
                await updateLauncherConfig(nextCfg);
                await refreshBootstrap();
              } catch {}
            }}
            onJoinServer={(addr) => {
              const inst = bootstrap.instances.find((i) => i.folderName === selectedInstanceFolder);
              if (inst) {
                void handleLaunchGame(inst.mcVersion, inst.folderName, addr);
              }
            }}
          />
        </div>
      )}

      <CommandPalette
        open={paletteOpen}
        language={bootstrap.config.language}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />

      <OnboardingModal
        open={onboardingOpen}
        initialLanguage={bootstrap.config.language}
        initialRamMb={ramMb}
        recommendedRamMb={bootstrap.recommendedRamMb || 4096}
        systemRamTotalMb={bootstrap.systemRamTotalMb || 0}
        currentDataDir={bootstrap.sandboxMcDir}
        customDataDir={bootstrap.config.customDataDir || ""}
        initialPerformanceMode={Boolean(bootstrap.config.performanceMode)}
        initialShowWallpaper={showWallpaper}
        detectedJavas={bootstrap.detectedJavas}
        onDownloadJava={handleDownloadJava}
        javaDownloadingMajor={javaDownloadingMajor}
        javaDownloadProgress={javaDownloadProgress}
        javaDownloadError={javaDownloadError}
        onSkip={() => void handleOnboardingSave()}
        onComplete={(vals) => void handleOnboardingSave(vals)}
        onDeferImport={(vals) => void handleDeferImport(vals)}
        onOpenImporter={() => {
          setWalkthroughOpen(false);
          setActiveTab("instances");
          setGlobalImportOpen(true);
        }}
      />

      <ImportInstanceModal
        open={globalImportOpen}
        language={bootstrap.config.language}
        onClose={() => setGlobalImportOpen(false)}
        onImported={async (res) => {
          await handleImportCompleted();
          await refreshBootstrap();
          setSelectedInstanceFolder(res.instanceFolder);
        }}
      />

      <SidebarWalkthrough
        open={walkthroughOpen}
        language={bootstrap.config.language}
        importDeferred={Boolean(bootstrap.config.importDeferred)}
        hasInstances={bootstrap.instances.length > 0}
        onFinish={() => void handleWalkthroughFinish()}
      />
    </div>
    );
  };

  return (
    <>
      {renderScreen()}
      {introActive && (
        <SplashIntro reducedMotion={introReducedMotion} onDone={handleIntroDone} />
      )}
    </>
  );
}

export default App;
