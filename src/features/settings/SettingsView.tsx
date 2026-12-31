import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Bug,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  FolderCheck,
  FolderOpen,
  Gamepad2,
  History,
  KeyRound,
  Link2,
  MessageSquare,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlink,
  WifiOff,
  XCircle,
} from "lucide-react";
import { appT } from "../../i18n/app";
import { LegalModal, type LegalTab } from "../../components/legal/LegalModal";
import {
  isLaunchIntroEnabled,
  setLaunchIntroEnabled,
} from "../../components/layout/SplashIntro";
import {
  CHANGELOG_RELEASES,
  DISCORD_INVITE_URL,
  GITHUB_ISSUES_URL,
  MINECRAFT_OFFICIAL_URL,
} from "../../data/changelog";
import {
  cancelMicrosoftLogin,
  cleanUnusedVersions,
  disableMesa3dCompat,
  downloadMesa3dCompat,
  executeCleanup,
  exportDiagnosticsZip,
  exportProfileJson,
  getGpuDiagnostics,
  linkMicrosoftToNebula,
  openDirectory,
  openExternalUrl,
  pickDirectory,
  previewCleanup,
  removeSavedAccount,
  runElectronMigration,
  scanUnusedVersions,
  selectActiveAccount,
  setDiscordRpcEnabled,
  setInstanceJavaPath,
  setLauncherHighPerfGpu,
  startMicrosoftLogin,
  unlinkMicrosoftFromNebula,
  updateLauncherConfig,
  updateNebulaUsername,
  type AppBootstrap,
  type AuthProgressEvent,
  type CleanerPreview,
  type GpuDiagnosticsSnapshot,
  type JavaDownloadProgressEvent,
  type JavaRuntime,
  type LauncherConfig,
  type StoredAccountMeta,
  type UnusedVersionEntry,
} from "../../lib/tauri";
import { formatMb, type UpdaterSnapshot } from "../../lib/updater";

interface SettingsViewProps {
  bootstrap: AppBootstrap;
  authProgress: AuthProgressEvent | null;
  onRefreshBootstrap: () => Promise<void>;
  onActiveAccountRemoved?: () => void;
  onSignOut?: () => void;
  onOpenOnboarding?: () => void;
  onOpenWalkthrough?: () => void;
  onActiveAccountSelected?: (id: string | null, selected?: StoredAccountMeta | null) => void;
  updaterState?: UpdaterSnapshot;
  onCheckUpdates?: () => void;
  onDownloadUpdate?: () => void;
  onApplyUpdate?: () => void;
  selectedInstanceFolder?: string | null;
  onDownloadJava?: (majorVersion: number) => Promise<void>;
  javaDownloadingMajor?: number | null;
  javaDownloadProgress?: JavaDownloadProgressEvent | null;
  javaDownloadError?: string | null;
  showWallpaper?: boolean;
  activeWallpaper?: string;
  onChangeAppearance?: (showWallpaper: boolean, wallpaperIndex?: number) => void;
}

function isJavaCompatibleForMajor(requiredMajor: number, javas: JavaRuntime[]): boolean {
  if (javas.some((j) => j.majorVersion === requiredMajor)) return true;
  if (requiredMajor >= 17 && requiredMajor <= 21) {
    return javas.some((j) => j.majorVersion >= requiredMajor && j.majorVersion <= 21);
  }
  return false;
}

function formatJavaSourceLabel(source: string): string {
  switch (source) {
    case "managed-adoptium":
      return "Nebula";
    case "registry":
      return "Registro";
    case "env":
      return "Entorno";
    case "sandbox-runtime":
      return "Local";
    case "standard-dir":
      return "Sistema";
    case "path":
      return "PATH";
    default:
      return source;
  }
}

const ObsSwitch: React.FC<{
  checked: boolean;
  disabled?: boolean;
  onClick: () => void;
  label?: React.ReactNode;
  className?: string;
}> = ({ checked, disabled, onClick, label, className = "" }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={onClick}
    className={`flex cursor-pointer items-center justify-between gap-3 disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
  >
    {label}
    <span
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
        checked ? "border-[#FAFAFA] bg-[#FAFAFA]" : "border-[#27272A] bg-[#18181B]"
      }`}
    >
      <span
        className={`h-3.5 w-3.5 rounded-full transition-transform ${
          checked ? "translate-x-4 bg-[#09090B]" : "translate-x-0.5 bg-[#71717A]"
        }`}
      />
    </span>
  </button>
);

type SettingsTabId = "account" | "appearance" | "performance" | "support";

const SETTINGS_TABS: { id: SettingsTabId; label: string; labelEn: string }[] = [
  { id: "account", label: "Cuenta", labelEn: "Account" },
  { id: "appearance", label: "Apariencia y Juego", labelEn: "Appearance & Game" },
  { id: "performance", label: "Rendimiento y Java", labelEn: "Performance & Java" },
  { id: "support", label: "Limpieza y Soporte", labelEn: "Cleanup & Support" },
];

function readInitialSettingsTab(): SettingsTabId {
  try {
    const raw = sessionStorage.getItem("nebula:settingsTab");
    if (raw === "account" || raw === "appearance" || raw === "performance" || raw === "support") {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return "account";
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  bootstrap,
  authProgress,
  onRefreshBootstrap,
  onActiveAccountRemoved,
  onSignOut,
  onOpenOnboarding,
  onOpenWalkthrough,
  onActiveAccountSelected,
  updaterState,
  onCheckUpdates,
  onDownloadUpdate,
  onApplyUpdate,
  selectedInstanceFolder = null,
  onDownloadJava,
  javaDownloadingMajor = null,
  javaDownloadProgress = null,
  javaDownloadError = null,
  showWallpaper = false,
  activeWallpaper = "nebula.jpg",
  onChangeAppearance,
}) => {
  const [loggingIn, setLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [migrationBanner, setMigrationBanner] = useState<string | null>(null);
  const [configDraft, setConfigDraft] = useState<LauncherConfig>(bootstrap.config);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configFeedback, setConfigFeedback] = useState<string | null>(null);
  const [legalModal, setLegalModal] = useState<{ open: boolean; tab: LegalTab }>({
    open: false,
    tab: "terms",
  });
  const [avatarFailed, setAvatarFailed] = useState<Record<string, boolean>>({});
  const [javaInstanceFolder, setJavaInstanceFolder] = useState<string>(
    selectedInstanceFolder || bootstrap.instances[0]?.folderName || ""
  );
  const [savingJava, setSavingJava] = useState(false);
  const [javaFeedback, setJavaFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [launchIntroOn, setLaunchIntroOn] = useState<boolean>(() => isLaunchIntroEnabled());

  const nebulaAccount =
    bootstrap.accounts.accounts.find(
      (a) => a.id === bootstrap.accounts.activeAccountId && a.accountType === "nebula"
    ) ?? null;
  const [nebulaUsernameDraft, setNebulaUsernameDraft] = useState(nebulaAccount?.username ?? "");
  const [savingNebulaProfile, setSavingNebulaProfile] = useState(false);
  const [nebulaProfileMsg, setNebulaProfileMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const verifiedMsAccounts = bootstrap.accounts.accounts.filter(
    (a) => a.accountType === "microsoft" && a.ownsMinecraft && !a.needsReauth
  );
  const [selectedLinkMsId, setSelectedLinkMsId] = useState<string>(
    verifiedMsAccounts[0]?.id ?? ""
  );
  const [linkingMsBusy, setLinkingMsBusy] = useState(false);
  const [linkMsMsg, setLinkMsMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [offlineModeBusy, setOfflineModeBusy] = useState(false);
  const [offlineModeMsg, setOfflineModeMsg] = useState<string | null>(null);
  const [gpuDiag, setGpuDiag] = useState<GpuDiagnosticsSnapshot | null>(null);
  const [gpuBusy, setGpuBusy] = useState(false);
  const [gpuMsg, setGpuMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagMsg, setDiagMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [profileExportMsg, setProfileExportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [forgetConfirmId, setForgetConfirmId] = useState<string | null>(null);
  const [deleteNebulaOpen, setDeleteNebulaOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [cachePreview, setCachePreview] = useState<CleanerPreview | null>(null);
  const [unusedVersions, setUnusedVersions] = useState<UnusedVersionEntry[]>([]);
  const [cleanerBusy, setCleanerBusy] = useState(false);
  const [cleanerMsg, setCleanerMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmCleanCache, setConfirmCleanCache] = useState(false);
  const [confirmCleanVersions, setConfirmCleanVersions] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>(() => readInitialSettingsTab());
  const [pickingDataDir, setPickingDataDir] = useState(false);
  const [dataDirFeedback, setDataDirFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const selectSettingsTab = (tab: SettingsTabId) => {
    setSettingsTab(tab);
    try {
      sessionStorage.setItem("nebula:settingsTab", tab);
    } catch {
      // ignore storage errors
    }
  };

  const handlePickDataDir = async () => {
    setPickingDataDir(true);
    setDataDirFeedback(null);
    const current = (configDraft.customDataDir || "").trim() || bootstrap.sandboxMcDir;
    try {
      const picked = await pickDirectory(current);
      if (picked) {
        const nextVal = picked === bootstrap.sandboxMcDir ? "" : picked;
        const nextCfg = { ...configDraft, customDataDir: nextVal };
        setConfigDraft(nextCfg);
        await updateLauncherConfig(nextCfg);
        await onRefreshBootstrap();
        setDataDirFeedback({ ok: true, text: "Carpeta actualizada y guardada." });
      }
    } catch (err) {
      setDataDirFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "No se pudo abrir el selector.",
      });
    } finally {
      setPickingDataDir(false);
    }
  };

  const handleOpenDataDir = async () => {
    setDataDirFeedback(null);
    const current = (configDraft.customDataDir || "").trim() || bootstrap.sandboxMcDir;
    try {
      await openDirectory(current);
    } catch (err) {
      setDataDirFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "No se pudo abrir la carpeta.",
      });
    }
  };

  const refreshCleanerState = async () => {
    try {
      const [prev, unused] = await Promise.all([previewCleanup(), scanUnusedVersions()]);
      setCachePreview(prev);
      setUnusedVersions(unused);
    } catch {
      // Silencioso en preview web
    }
  };

  useEffect(() => {
    void refreshCleanerState();
  }, [bootstrap.instances.length]);

  const handleExportDiagnostics = async () => {
    setDiagBusy(true);
    setDiagMsg(null);
    try {
      const res = await exportDiagnosticsZip(null);
      setDiagMsg({
        ok: true,
        text: `Diagnóstico guardado en ${res.zipPath} (${(res.sizeBytes / 1024).toFixed(1)} KB). Sin contraseñas ni tokens.`,
      });
    } catch (err) {
      setDiagMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setDiagBusy(false);
    }
  };

  const handleExportProfile = async () => {
    setProfileExportMsg(null);
    try {
      const path = await exportProfileJson(bootstrap.accounts.activeAccountId ?? null, null);
      setProfileExportMsg({
        ok: true,
        text: `Perfil exportado en ${path} (sin tokens ni correo).`,
      });
    } catch (err) {
      setProfileExportMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleCleanCaches = async () => {
    setCleanerBusy(true);
    setCleanerMsg(null);
    try {
      const res = await executeCleanup(cachePreview?.items.map((i) => i.relPath) ?? []);
      setConfirmCleanCache(false);
      setCleanerMsg({
        ok: true,
        text: `Cachés limpiadas: ${res.deletedFiles} archivos (${(res.freedBytes / (1024 * 1024)).toFixed(1)} MB liberados). Mundos y cuentas intactos.`,
      });
      await refreshCleanerState();
    } catch (err) {
      setCleanerMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setCleanerBusy(false);
    }
  };

  const handleCleanUnusedVersions = async () => {
    setCleanerBusy(true);
    setCleanerMsg(null);
    try {
      const res = await cleanUnusedVersions(unusedVersions.map((v) => v.id));
      setConfirmCleanVersions(false);
      setCleanerMsg({
        ok: true,
        text: `Versiones sin usar eliminadas: ${res.deletedFiles} (${(res.freedBytes / (1024 * 1024)).toFixed(1)} MB liberados).`,
      });
      await refreshCleanerState();
      await onRefreshBootstrap();
    } catch (err) {
      setCleanerMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setCleanerBusy(false);
    }
  };

  useEffect(() => {
    if (bootstrap.platform === "windows") void getGpuDiagnostics().then(setGpuDiag).catch(() => {});
  }, [bootstrap.platform]);

  const handleToggleHighPerfGpu = async () => {
    const next = !Boolean(configDraft.gpuHighPerf);
    setGpuBusy(true);
    setGpuMsg(null);
    try {
      await setLauncherHighPerfGpu(next);
      setConfigDraft((p) => ({ ...p, gpuHighPerf: next }));
      setGpuDiag(await getGpuDiagnostics());
      setGpuMsg({
        ok: true,
        text: next
          ? "Preferencia de GPU dedicada activada en el Registro de Windows."
          : "Preferencia eliminada del Registro de Windows.",
      });
      void onRefreshBootstrap();
    } catch (err) {
      setGpuMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setGpuBusy(false);
    }
  };

  const handleDownloadMesa3d = async () => {
    setGpuBusy(true);
    setGpuMsg(null);
    try {
      const driver = configDraft.mesaDriver === "llvmpipe" ? "llvmpipe" : "d3d12";
      await downloadMesa3dCompat(driver);
      setConfigDraft((p) => ({ ...p, gpuCompatMode: true, mesaDriver: driver }));
      setGpuDiag(await getGpuDiagnostics());
      await onRefreshBootstrap();
      setGpuMsg({
        ok: true,
        text: `Compatibilidad Mesa3D instalada (${driver}).`,
      });
    } catch (err) {
      setGpuMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setGpuBusy(false);
    }
  };

  const handleDisableMesa3d = async (uninstall: boolean) => {
    setGpuBusy(true);
    setGpuMsg(null);
    try {
      await disableMesa3dCompat(uninstall);
      setConfigDraft((p) => ({ ...p, gpuCompatMode: false }));
      setGpuDiag(await getGpuDiagnostics());
      await onRefreshBootstrap();
      setGpuMsg({
        ok: true,
        text: uninstall
          ? "Mesa3D desinstalado y desactivado."
          : "Compatibilidad Mesa3D desactivada.",
      });
    } catch (err) {
      setGpuMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setGpuBusy(false);
    }
  };

  useEffect(() => {
    setNebulaUsernameDraft(nebulaAccount?.username ?? "");
    setNebulaProfileMsg(null);
    setLinkMsMsg(null);
  }, [nebulaAccount?.id, nebulaAccount?.username]);

  useEffect(() => {
    if (
      verifiedMsAccounts.length > 0 &&
      !verifiedMsAccounts.some((a) => a.id === selectedLinkMsId)
    ) {
      setSelectedLinkMsId(verifiedMsAccounts[0].id);
    }
  }, [verifiedMsAccounts, selectedLinkMsId]);

  const handleToggleOfflineSetting = async (enabled: boolean) => {
    if (!bootstrap.accounts.offlineUnlocked) return;
    setOfflineModeBusy(true);
    setOfflineModeMsg(null);
    try {
      const nextCfg: LauncherConfig = { ...configDraft, offlineMode: enabled };
      const saved = await updateLauncherConfig(nextCfg);
      setConfigDraft(saved);
      await onRefreshBootstrap();
    } catch (err) {
      setOfflineModeMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setOfflineModeBusy(false);
    }
  };

  const handleLinkMicrosoft = async () => {
    if (!nebulaAccount || !selectedLinkMsId) return;
    setLinkingMsBusy(true);
    setLinkMsMsg(null);
    try {
      const res = await linkMicrosoftToNebula(nebulaAccount.id, selectedLinkMsId);
      await onRefreshBootstrap();
      setLinkMsMsg({
        ok: true,
        text:
          res.notice ||
          (isEn
            ? `Linked with ${res.account.linkedMcUsername ?? "Microsoft"}.`
            : `Vinculada con ${res.account.linkedMcUsername ?? "Microsoft"}.`),
      });
    } catch (err) {
      setLinkMsMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setLinkingMsBusy(false);
    }
  };

  const handleUnlinkMicrosoft = async () => {
    if (!nebulaAccount) return;
    setLinkingMsBusy(true);
    setLinkMsMsg(null);
    try {
      const res = await unlinkMicrosoftFromNebula(nebulaAccount.id);
      await onRefreshBootstrap();
      setLinkMsMsg({
        ok: true,
        text:
          res.notice ||
          (isEn ? "Microsoft link removed." : "Vinculación con Microsoft eliminada."),
      });
    } catch (err) {
      setLinkMsMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setLinkingMsBusy(false);
    }
  };

  const handleSaveNebulaUsername = async () => {
    if (!nebulaAccount) return;
    setSavingNebulaProfile(true);
    setNebulaProfileMsg(null);
    try {
      const updated = await updateNebulaUsername(nebulaAccount.id, nebulaUsernameDraft);
      await onRefreshBootstrap();
      setNebulaProfileMsg({
        ok: true,
        text: `Nombre actualizado a "${updated.username}".`,
      });
    } catch (err) {
      setNebulaProfileMsg({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingNebulaProfile(false);
    }
  };

  useEffect(() => {
    if (!javaInstanceFolder && bootstrap.instances.length > 0) {
      setJavaInstanceFolder(selectedInstanceFolder || bootstrap.instances[0].folderName);
    }
  }, [bootstrap.instances, javaInstanceFolder, selectedInstanceFolder]);

  const activeJavaInstance =
    bootstrap.instances.find((i) => i.folderName === javaInstanceFolder) ?? bootstrap.instances[0];
  const reqMajor = activeJavaInstance?.requiredJavaMajor ?? 21;
  const reqMajorSatisfied = isJavaCompatibleForMajor(reqMajor, bootstrap.detectedJavas);
  const recommendedRamMb = bootstrap.recommendedRamMb || 4096;

  const handleSaveInstanceJava = async (value: string) => {
    if (!activeJavaInstance) return;
    setSavingJava(true);
    setJavaFeedback(null);
    try {
      const next = value.trim() === "" ? null : value.trim();
      await setInstanceJavaPath(activeJavaInstance.folderName, next);
      await onRefreshBootstrap();
      setJavaFeedback({
        ok: true,
        text: next
          ? `Java manual guardado para ${activeJavaInstance.name}.`
          : `Selección automática restaurada para ${activeJavaInstance.name}.`,
      });
    } catch (err) {
      setJavaFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSavingJava(false);
    }
  };

  useEffect(() => {
    setConfigDraft(bootstrap.config);
  }, [bootstrap.config]);

  const handleMicrosoftLogin = async () => {
    setLoggingIn(true);
    setAuthError(null);
    try {
      await startMicrosoftLogin();
      await onRefreshBootstrap();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoggingIn(false);
    }
  };

  const handleCancelLogin = async () => {
    await cancelMicrosoftLogin();
    setLoggingIn(false);
  };

  const handleSelectAccount = async (id: string | null) => {
    const selected = id ? bootstrap.accounts.accounts.find((a) => a.id === id) ?? null : null;
    await selectActiveAccount(id);
    await onRefreshBootstrap();
    onActiveAccountSelected?.(id, selected);
  };

  const handleRemoveAccount = async (id: string) => {
    const wasActive = bootstrap.accounts.activeAccountId === id;
    await removeSavedAccount(id);
    await onRefreshBootstrap();
    if (wasActive) {
      onActiveAccountRemoved?.();
    }
  };

  const handleRunMigration = async () => {
    setMigrating(true);
    setMigrationBanner(null);
    try {
      const res = await runElectronMigration();
      await onRefreshBootstrap();
      setMigrationBanner(
        `Migración completada: preferencias=${res.migratedSettings ? "sí" : "no"}, estadísticas=${res.migratedStats ? "sí" : "no"}.`
      );
    } catch (err) {
      setMigrationBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setMigrating(false);
    }
  };

  const handleToggleDiscord = async (enabled: boolean) => {
    setConfigDraft((prev) => ({ ...prev, discordRpc: enabled }));
    await setDiscordRpcEnabled(enabled);
    await onRefreshBootstrap();
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    setConfigFeedback(null);
    try {
      await updateLauncherConfig(configDraft);
      await onRefreshBootstrap();
      setConfigFeedback("Preferencias guardadas.");
    } catch (err) {
      setConfigFeedback(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const mig = bootstrap.electronMigration;
  const primaryJava = bootstrap.detectedJavas[0];
  const isEn = configDraft.language === "en";
  const effectiveDataDir = (configDraft.customDataDir || "").trim() || bootstrap.sandboxMcDir;

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden px-6 pb-6 pt-4">
      {/* Navegación por pestañas compacta */}
      <div
        role="tablist"
        aria-label={isEn ? "Settings sections" : "Secciones de ajustes"}
        className="mb-4 flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[#1F1F23] pb-3"
      >
        {SETTINGS_TABS.map((tab) => {
          const active = settingsTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectSettingsTab(tab.id)}
              className={`cursor-pointer rounded-[7px] border px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? "border-[#FAFAFA] bg-[#27272A] text-[#FAFAFA]"
                  : "border-[#1F1F23] bg-[#111113] text-[#A1A1AA] hover:border-[#27272A] hover:text-[#FAFAFA]"
              }`}
            >
              {isEn ? tab.labelEn : tab.label}
            </button>
          );
        })}
      </div>

      <div className="galaxy-scrollbar grid min-h-0 flex-1 grid-cols-1 items-start gap-4 overflow-y-auto overscroll-contain pr-1 lg:grid-cols-12">
        {/* Cuentas */}
        {settingsTab === "account" && (
        <section className="flex flex-col gap-4 rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 lg:col-span-12">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F1F23] pb-3.5">
            <div className="flex items-center gap-2.5">
              <KeyRound className="h-4 w-4 text-[#A1A1AA]" />
              <div>
                <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                {isEn ? "Accounts" : "Cuentas"}
              </h2>
                <p className="text-[11px] text-[#71717A]">
                  {bootstrap.platform === "linux"
                    ? bootstrap.sessionStorageFallback
                      ? "Secret Service no disponible: las sesiones se guardan en ~/.config/nebula-launcher/ con permisos privados (0600)."
                      : "Usa Secret Service del sistema (o guardado local privado 0600 si no está disponible)."
                    : "Las sesiones se cifran en este equipo."}
                </p>
              </div>
            </div>

            {loggingIn ? (
              <button
                type="button"
                onClick={() => void handleCancelLogin()}
                className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-medium hover:border-[#FAFAFA]/60 hover:text-[#FAFAFA]"
              >
                <XCircle className="h-3.5 w-3.5" />
                Cancelar
              </button>
            ) : (
              <div className="flex items-center gap-2">
                {onSignOut && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-medium"
                  >
                    Cerrar sesión
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleMicrosoftLogin()}
                  className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-semibold"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Iniciar sesión con Microsoft
                </button>
              </div>
            )}
          </div>

          {authProgress && loggingIn && (
            <div className="rounded-[8px] border border-[#27272A] bg-[#18181B] px-3.5 py-2 text-xs text-[#A1A1AA]">
              {authProgress.message}
            </div>
          )}

          {authError && (
            <div className="rounded-[8px] border border-[#FAFAFA]/40 bg-[#18181B] px-3.5 py-2 text-xs text-[#FAFAFA]">
              {authError}
            </div>
          )}

          {/* Lista de cuentas */}
          <div className="space-y-2">
            <div className="text-[11px] font-medium text-[#71717A]">
              Guardadas ({bootstrap.accounts.accounts.length})
            </div>

            {bootstrap.accounts.accounts.length === 0 ? (
              <div className="rounded-[8px] border border-dashed border-[#27272A] bg-[#09090B] p-4 text-xs text-[#71717A]">
                Aún no hay cuentas guardadas.
              </div>
            ) : (
              bootstrap.accounts.accounts.map((acc) => {
                const isActive = bootstrap.accounts.activeAccountId === acc.id;
                return (
                  <div
                    key={acc.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-[8px] border p-3 text-xs ${
                      isActive
                        ? "border-[#FAFAFA]/40 bg-[#18181B]"
                        : "border-[#1F1F23] bg-[#09090B]"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {avatarFailed[acc.id] ? (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[7px] border border-[#27272A] bg-[#18181B] text-xs font-semibold uppercase text-[#FAFAFA]">
                          {(acc.username || "NE").slice(0, 2)}
                        </div>
                      ) : (
                        <img
                          src={`https://mc-heads.net/avatar/${acc.uuid || acc.username}/40`}
                          alt={acc.username}
                          className="h-9 w-9 shrink-0 rounded-[7px] border border-[#27272A] bg-[#18181B]"
                          onError={() =>
                            setAvatarFailed((prev) => ({ ...prev, [acc.id]: true }))
                          }
                        />
                      )}
                      <div title={acc.uuid ? `ID: ${acc.uuid}` : undefined}>
                        <div className="flex items-center gap-2 font-medium text-[#FAFAFA]">
                          <span>{acc.username}</span>
                          <span className="inline-flex items-center gap-1 rounded-[5px] border border-[#27272A] bg-[#18181B] px-1.5 py-0.5 text-[10px] font-normal text-[#A1A1AA]">
                            {acc.accountType === "nebula"
                              ? "Nebula"
                              : acc.ownsMinecraft
                                ? "Microsoft"
                                : "Sin licencia"}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#71717A]">
                          {acc.accountType === "nebula"
                            ? "Perfil complementario"
                            : acc.ownsMinecraft
                              ? "Licencia verificada"
                              : "Solo lectura"}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {acc.needsReauth ? (
                        <button
                          type="button"
                          onClick={() => void handleMicrosoftLogin()}
                          className="obs-btn-secondary cursor-pointer px-3 py-1.5 text-[11px] font-medium"
                        >
                          Re-autenticar
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            void handleSelectAccount(isActive ? null : acc.id)
                          }
                          className={`cursor-pointer rounded-[7px] px-3 py-1.5 text-[11px] font-medium transition-colors ${
                            isActive
                              ? "border border-[#27272A] bg-[#27272A] text-[#FAFAFA]"
                              : "obs-btn-secondary"
                          }`}
                        >
                          {isActive
                            ? acc.accountType === "nebula"
                              ? `Activa · ${acc.username}`
                              : "Activa"
                            : acc.accountType === "nebula"
                              ? "Usar Nebula Account"
                              : "Usar"}
                        </button>
                      )}
                      {forgetConfirmId === acc.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setForgetConfirmId(null);
                              void handleRemoveAccount(acc.id);
                            }}
                            className="obs-btn-primary cursor-pointer px-2.5 py-1 text-[10px] font-semibold"
                          >
                            Olvidar
                          </button>
                          <button
                            type="button"
                            onClick={() => setForgetConfirmId(null)}
                            className="obs-btn-secondary cursor-pointer px-2 py-1 text-[10px]"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setForgetConfirmId(acc.id)}
                          aria-label={isEn ? "Forget account" : "Olvidar cuenta"}
                          title={isEn ? "Forget account" : "Olvidar cuenta"}
                          className="obs-btn-secondary cursor-pointer p-1.5 hover:border-[#FAFAFA]/60 hover:text-[#FAFAFA]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Modo sin conexión legítimo (requiere licencia verificada en bóveda local) */}
          <div className="mt-1 space-y-2.5 rounded-[10px] border border-[#1F1F23] bg-[#09090B] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-medium text-[#FAFAFA]">
                  <WifiOff className="h-4 w-4 text-[#A1A1AA]" />
                  <span>{appT(isEn ? "en" : "es", "offline.modeLabel")}</span>
                  <span className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#27272A] bg-[#18181B] px-1.5 py-0.5 text-[10px] font-medium text-[#A1A1AA]">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        bootstrap.accounts.offlineUnlocked ? "bg-[#22C55E]" : "bg-[#71717A]"
                      }`}
                    />
                    <span>
                      {bootstrap.accounts.offlineUnlocked
                        ? appT(isEn ? "en" : "es", "offline.gateUnlocked")
                        : appT(isEn ? "en" : "es", "offline.gateLocked")}
                    </span>
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-[#71717A]">
                  {appT(isEn ? "en" : "es", "offline.modeDesc")}
                </p>
              </div>
              {bootstrap.accounts.offlineUnlocked ? (
                <label className="flex cursor-pointer items-center gap-2 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-[11px] font-medium text-[#FAFAFA]">
                  <input
                    type="checkbox"
                    checked={Boolean(configDraft.offlineMode)}
                    disabled={offlineModeBusy}
                    onChange={(e) => void handleToggleOfflineSetting(e.target.checked)}
                    className="h-3.5 w-3.5 cursor-pointer accent-[#FAFAFA]"
                  />
                  <span>{Boolean(configDraft.offlineMode) ? (isEn ? "Enabled" : "Activo") : (isEn ? "Disabled" : "Inactivo")}</span>
                </label>
              ) : (
                <button
                  type="button"
                  disabled={loggingIn}
                  onClick={() => void handleMicrosoftLogin()}
                  className="obs-btn-primary cursor-pointer px-3.5 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                >
                  {appT(isEn ? "en" : "es", "offline.connectMs")}
                </button>
              )}
            </div>
            <p className="text-[11px] text-[#71717A]">
              {bootstrap.accounts.offlineUnlocked
                ? appT(isEn ? "en" : "es", "offline.unlockedNote")
                : appT(isEn ? "en" : "es", "offline.lockedNote")}
            </p>
            {offlineModeMsg && (
              <div className="rounded-[7px] border border-[#FAFAFA]/40 bg-[#18181B] px-3 py-1.5 text-[11px] text-[#FAFAFA]">
                {offlineModeMsg}
              </div>
            )}
          </div>

          {/* Perfil Nebula activo */}
          <div className="mt-1 space-y-2.5 rounded-[10px] border border-[#1F1F23] bg-[#09090B] p-4 text-xs">
            <div className="text-sm font-medium text-[#FAFAFA]">
              {isEn ? "Nebula Profile" : "Perfil Nebula"}
            </div>
            {nebulaAccount ? (
              <div className="space-y-2">
                <div className="text-[11px] text-[#71717A]">
                  Cuenta activa: <span className="text-[#FAFAFA]">{nebulaAccount.username}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    minLength={3}
                    maxLength={16}
                    value={nebulaUsernameDraft}
                    onChange={(e) => setNebulaUsernameDraft(e.target.value)}
                    placeholder="Nuevo nombre (3–16 caracteres)"
                    className="min-w-[180px] flex-1 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingNebulaProfile || !nebulaUsernameDraft.trim()}
                    onClick={() => void handleSaveNebulaUsername()}
                    className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-medium disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingNebulaProfile ? "Guardando..." : "Guardar"}
                  </button>
                </div>
                {nebulaProfileMsg && (
                  <div
                    className={`rounded-[7px] border px-3 py-1.5 text-[11px] ${
                      nebulaProfileMsg.ok
                        ? "border-[#27272A] bg-[#18181B] text-[#FAFAFA]"
                        : "border-[#FAFAFA]/40 bg-[#18181B] text-[#FAFAFA]"
                    }`}
                  >
                    {nebulaProfileMsg.text}
                  </div>
                )}

                {/* Vinculación con Microsoft (solo UUID/nombre, jamás tokens MS) */}
                <div className="space-y-2 rounded-[8px] border border-[#1F1F23] bg-[#111113] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#FAFAFA]">
                      <Link2 className="h-3.5 w-3.5 text-[#A1A1AA]" />
                      <span>{appT(isEn ? "en" : "es", "msLink.title")}</span>
                    </div>
                    {nebulaAccount.linkedMcVerified && (
                      <span className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#27272A] bg-[#18181B] px-2 py-0.5 text-[10px] font-medium text-[#FAFAFA]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                        <span>{appT(isEn ? "en" : "es", "msLink.linkedBadge")}</span>
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#71717A]">
                    {appT(isEn ? "en" : "es", "msLink.desc")}
                  </p>
                  {nebulaAccount.linkedMcVerified && nebulaAccount.linkedMcUsername ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[7px] border border-[#27272A] bg-[#09090B] px-3 py-2">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#FAFAFA]">
                          {nebulaAccount.linkedMcUsername}
                        </div>
                        {nebulaAccount.linkedMcUuid && (
                          <div className="tabular-nums truncate font-mono text-[10px] text-[#71717A]">
                            {nebulaAccount.linkedMcUuid}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={linkingMsBusy}
                        onClick={() => void handleUnlinkMicrosoft()}
                        className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium disabled:opacity-50"
                      >
                        <Unlink className="h-3 w-3" />
                        <span>{appT(isEn ? "en" : "es", "msLink.unlinkBtn")}</span>
                      </button>
                    </div>
                  ) : verifiedMsAccounts.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {verifiedMsAccounts.length > 1 && (
                        <select
                          value={selectedLinkMsId}
                          onChange={(e) => setSelectedLinkMsId(e.target.value)}
                          aria-label={appT(isEn ? "en" : "es", "msLink.selectMs")}
                          className="rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-1.5 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                        >
                          {verifiedMsAccounts.map((ms) => (
                            <option key={ms.id} value={ms.id} className="bg-[#111113] text-[#FAFAFA]">
                              {ms.username}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        disabled={linkingMsBusy || !selectedLinkMsId}
                        onClick={() => void handleLinkMicrosoft()}
                        className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium disabled:opacity-50"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        <span>
                          {appT(isEn ? "en" : "es", "msLink.linkBtn", {
                            name:
                              verifiedMsAccounts.find((m) => m.id === selectedLinkMsId)
                                ?.username ?? "Microsoft",
                          })}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <div className="text-[11px] text-[#71717A]">
                      {appT(isEn ? "en" : "es", "msLink.needMs")}
                    </div>
                  )}
                  <p className="text-[10px] text-[#71717A]">
                    {appT(isEn ? "en" : "es", "msLink.localOnlyNote")}
                  </p>
                  {linkMsMsg && (
                    <div
                      className={`rounded-[7px] border px-2.5 py-1.5 text-[11px] ${
                        linkMsMsg.ok
                          ? "border-[#27272A] bg-[#18181B] text-[#FAFAFA]"
                          : "border-[#FAFAFA]/40 bg-[#18181B] text-[#FAFAFA]"
                      }`}
                    >
                      {linkMsMsg.text}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-[#71717A]">
                Activa una Nebula Account para cambiar tu nombre de usuario.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-[#1F1F23] pt-2.5">
              <button
                type="button"
                onClick={() => void handleExportProfile()}
                className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium"
              >
                <Download className="h-3.5 w-3.5" />
                {isEn ? "Export profile" : "Exportar perfil"}
              </button>
              {nebulaAccount && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteConfirmText("");
                    setDeleteNebulaOpen(true);
                  }}
                  className="obs-btn-secondary cursor-pointer px-3 py-1.5 text-[11px] font-medium hover:border-[#FAFAFA]/60"
                >
                  {isEn ? "Delete Nebula account" : "Eliminar cuenta Nebula"}
                </button>
              )}
            </div>
            {profileExportMsg && (
              <div
                className={`rounded-[7px] border px-3 py-1.5 text-[11px] ${
                  profileExportMsg.ok
                    ? "border-[#27272A] bg-[#18181B] text-[#FAFAFA]"
                    : "border-[#FAFAFA]/40 bg-[#18181B] text-[#FAFAFA]"
                }`}
              >
                {profileExportMsg.text}
              </div>
            )}
          </div>
        </section>
        )}

        {/* Apariencia, carpeta y preferencias de juego */}
        {settingsTab === "appearance" && (
        <div className="grid grid-cols-1 items-start gap-4 lg:col-span-12 lg:grid-cols-12">
          <div className="flex flex-col gap-4 lg:col-span-5">
          {/* Apariencia (selector de tema/wallpaper movido desde TopNav) */}
          <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5">
            <div className="border-b border-[#1F1F23] pb-3">
              <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                {isEn ? "Appearance" : "Apariencia"}
              </h2>
              <p className="text-[11px] text-[#71717A]">
                Obsidiana es el tema mate predeterminado.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => onChangeAppearance?.(false)}
                className={`cursor-pointer rounded-[7px] border px-3 py-2 font-medium transition-colors ${
                  !showWallpaper
                    ? "border-[#FAFAFA] bg-[#27272A] text-[#FAFAFA]"
                    : "border-[#1F1F23] bg-[#09090B] text-[#A1A1AA] hover:border-[#27272A]"
                }`}
              >
                Obsidiana
              </button>
              <button
                type="button"
                onClick={() => onChangeAppearance?.(true)}
                className={`cursor-pointer rounded-[7px] border px-3 py-2 font-medium transition-colors ${
                  showWallpaper
                    ? "border-[#FAFAFA] bg-[#27272A] text-[#FAFAFA]"
                    : "border-[#1F1F23] bg-[#09090B] text-[#A1A1AA] hover:border-[#27272A]"
                }`}
              >
                Fondo con imagen
              </button>
            </div>
            {showWallpaper && bootstrap.galaxyWallpapers.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                {bootstrap.galaxyWallpapers.map((wp, idx) => (
                  <button
                    key={wp}
                    type="button"
                    onClick={() => onChangeAppearance?.(true, idx)}
                    className={`cursor-pointer truncate rounded-[6px] border px-2.5 py-1.5 capitalize transition-colors ${
                      activeWallpaper === wp
                        ? "border-[#FAFAFA] bg-[#18181B] text-[#FAFAFA]"
                        : "border-[#1F1F23] bg-[#09090B] text-[#71717A] hover:text-[#FAFAFA]"
                    }`}
                  >
                    {wp.replace(/\.[^.]+$/, "").replace(/_/g, " ")}
                  </button>
                ))}
              </div>
            )}
            <ObsSwitch
              checked={launchIntroOn}
              onClick={() => {
                const next = !launchIntroOn;
                setLaunchIntroOn(next);
                setLaunchIntroEnabled(next);
              }}
              label={
                <span className="text-left text-[#FAFAFA]">
                  {isEn ? "Startup animation" : "Animación de inicio"}
                </span>
              }
              className="w-full rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3 py-2.5 text-xs"
            />
          </section>

          {/* Carpeta de datos e instancias */}
          <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5">
            <div className="border-b border-[#1F1F23] pb-3">
              <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                {isEn ? "Data & instances folder" : "Carpeta de datos e instancias"}
              </h2>
              <p className="text-[11px] text-[#71717A]">
                {isEn
                  ? "Isolated from your default .minecraft folder."
                  : "Aislada de tu carpeta .minecraft original."}
              </p>
            </div>
            <input
              type="text"
              value={effectiveDataDir}
              onChange={(e) => {
                const v = e.target.value;
                setConfigDraft((p) => ({
                  ...p,
                  customDataDir: v.trim() === bootstrap.sandboxMcDir ? "" : v,
                }));
                setDataDirFeedback(null);
              }}
              placeholder={bootstrap.sandboxMcDir}
              className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pickingDataDir}
                onClick={() => void handlePickDataDir()}
                className="obs-btn-secondary cursor-pointer px-3 py-1.5 text-[11px] font-medium disabled:opacity-50"
              >
                {pickingDataDir
                  ? isEn
                    ? "Opening..."
                    : "Abriendo..."
                  : isEn
                    ? "Change"
                    : "Cambiar"}
              </button>
              <button
                type="button"
                onClick={() => void handleOpenDataDir()}
                className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                {isEn ? "Open" : "Abrir"}
              </button>
            </div>
            {dataDirFeedback && (
              <div
                className={`rounded-[7px] border px-3 py-1.5 text-[11px] ${
                  dataDirFeedback.ok
                    ? "border-[#27272A] bg-[#18181B] text-[#A1A1AA]"
                    : "border-[#FAFAFA]/40 bg-[#18181B] text-[#FAFAFA]"
                }`}
              >
                {dataDirFeedback.text}
              </div>
            )}
          </section>

          {!bootstrap.nativeUpdates ? (
            <section className="rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 space-y-2">
              <h2 className="font-display text-base font-semibold text-[#FAFAFA]">Actualizaciones</h2>
              <p className="text-xs text-[#A1A1AA]">Versión {bootstrap.appVersion}. Para actualizar, instala el nuevo paquete de Nebula desde la página de descargas.</p>
            </section>
          ) : (
          <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5">
            <div className="flex items-center justify-between gap-2 border-b border-[#1F1F23] pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#FAFAFA]">Actualizaciones</h2>
                <p className="tabular-nums text-[11px] text-[#71717A]">
                  Versión actual v{bootstrap.appVersion}
                </p>
              </div>
              <button
                type="button"
                disabled={updaterState?.stage === "checking" || updaterState?.stage === "downloading"}
                onClick={() => onCheckUpdates?.()}
                className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-[11px] font-medium disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${updaterState?.stage === "checking" ? "animate-spin" : ""}`} />
                Buscar
              </button>
            </div>

            {updaterState?.stage === "error" && updaterState.message && (
              <div className="rounded-[7px] border border-[#FAFAFA]/40 bg-[#18181B] px-3 py-2 text-[11px] text-[#FAFAFA]">
                {updaterState.message}
              </div>
            )}

            {updaterState?.stage === "available" && updaterState.latestVersion ? (
              <div className="space-y-2.5 rounded-[8px] border border-[#27272A] bg-[#09090B] p-3 text-[11px]">
                <div className="font-medium text-[#FAFAFA]">
                  Disponible: v{updaterState.latestVersion}
                </div>
                {updaterState.notes && <p className="text-[#A1A1AA]">{updaterState.notes}</p>}
                <button
                  type="button"
                  onClick={() => onDownloadUpdate?.()}
                  className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-[11px] font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  Descargar v{updaterState.latestVersion}
                </button>
              </div>
            ) : updaterState?.stage === "downloading" ? (
              <div className="space-y-2 rounded-[8px] border border-[#27272A] bg-[#09090B] p-3 text-[11px]">
                <div className="flex items-center justify-between gap-2 text-[#FAFAFA]">
                  <span>Descargando v{updaterState.latestVersion}...</span>
                  <span className="tabular-nums text-[#A1A1AA]">
                    {formatMb(updaterState.downloadedBytes)}
                    {updaterState.contentLength > 0 ? ` / ${formatMb(updaterState.contentLength)}` : ""}
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-[#27272A]">
                  <div
                    className="h-full rounded-full bg-[#FAFAFA] transition-all duration-150"
                    style={{ width: `${updaterState.percent ?? 15}%` }}
                  />
                </div>
              </div>
            ) : updaterState?.stage === "ready" ? (
              <div className="space-y-2.5 rounded-[8px] border border-[#27272A] bg-[#09090B] p-3 text-[11px]">
                <p className="font-medium text-[#FAFAFA]">
                  Actualización v{updaterState.latestVersion} lista.
                </p>
                <button
                  type="button"
                  onClick={() => onApplyUpdate?.()}
                  className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-[11px] font-semibold"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Reiniciar y aplicar
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-[#71717A]">
                {updaterState?.message || "Comprueba si hay una versión nueva disponible."}
              </p>
            )}
          </section>
          )}
          </div>

          <div className="flex flex-col gap-4 lg:col-span-7">
          {/* Preferencias + Discord */}
          <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F1F23] pb-3">
              <div className="flex items-center gap-2.5">
                <Gamepad2 className="h-4 w-4 text-[#A1A1AA]" />
                <div>
                  <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                    {isEn ? "Preferences" : "Preferencias"}
                  </h2>
                  <p className="text-[11px] text-[#71717A]">
                    Ajustes generales del juego y la ventana.
                  </p>
                </div>
              </div>
              <ObsSwitch
                checked={configDraft.discordRpc}
                onClick={() => void handleToggleDiscord(!configDraft.discordRpc)}
                label={
                  <span className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        bootstrap.discordRpc.connected ? "bg-[#FAFAFA]" : "bg-[#71717A]"
                      }`}
                    />
                    Discord Rich Presence
                  </span>
                }
                className="rounded-[7px] border border-[#1F1F23] bg-[#09090B] px-2.5 py-1.5"
              />
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] text-[#A1A1AA]">RAM (MB)</span>
                    <button
                      type="button"
                      onClick={() => setConfigDraft((p) => ({ ...p, ramMb: recommendedRamMb }))}
                      className="tabular-nums cursor-pointer text-[10px] text-[#71717A] underline hover:text-[#FAFAFA]"
                    >
                      Sugerir {Math.round(recommendedRamMb / 1024)} GB
                    </button>
                  </div>
                  <input
                    type="number"
                    min={512}
                    max={32768}
                    step={256}
                    value={configDraft.ramMb}
                    onWheel={(e) => e.currentTarget.blur()}
                    onChange={(e) =>
                      setConfigDraft((p) => ({ ...p, ramMb: Number(e.target.value) || 4096 }))
                    }
                    className="tabular-nums w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-[#A1A1AA]">Idioma</span>
                  <select
                    value={configDraft.language}
                    onWheel={(e) => {
                      if (document.activeElement === e.currentTarget) e.currentTarget.blur();
                    }}
                    onChange={(e) => setConfigDraft((p) => ({ ...p, language: e.target.value }))}
                    className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                  >
                    <option value="es" className="bg-[#111113]">Español</option>
                    <option value="en" className="bg-[#111113]">English</option>
                    <option value="pt" className="bg-[#111113]">Português</option>
                  </select>
                </label>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#A1A1AA]">Flags de Java</span>
                  <div className="flex gap-1 text-[10px]">
                    <button
                      type="button"
                      onClick={() =>
                        setConfigDraft((p) => ({
                          ...p,
                          jvmArgsRaw:
                            "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5 -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:G1MixedGCLiveThresholdPercent=90 -XX:G1RSetUpdatingPauseTimePercent=5 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1",
                        }))
                      }
                      className="obs-btn-secondary cursor-pointer px-2 py-0.5"
                    >
                      Aikar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfigDraft((p) => ({
                          ...p,
                          jvmArgsRaw:
                            "-XX:+UseZGC -XX:+ZGenerational -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch",
                        }))
                      }
                      className="obs-btn-secondary cursor-pointer px-2 py-0.5"
                    >
                      ZGC
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfigDraft((p) => ({ ...p, jvmArgsRaw: "" }))}
                      className="obs-btn-secondary cursor-pointer px-2 py-0.5"
                    >
                      Limpiar
                    </button>
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={configDraft.jvmArgsRaw}
                  onChange={(e) => setConfigDraft((p) => ({ ...p, jvmArgsRaw: e.target.value }))}
                  placeholder="-XX:+UseG1GC"
                  className="galaxy-scrollbar w-full resize-y break-all rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 font-mono text-[11px] leading-relaxed text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                />
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-[#A1A1AA]">Comando previo opcional</span>
                <input
                  type="text"
                  value={configDraft.prependCommand ?? ""}
                  onChange={(e) =>
                    setConfigDraft((p) => ({ ...p, prependCommand: e.target.value }))
                  }
                  placeholder="Comando opcional"
                  className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 font-mono text-[11px] text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                />
              </label>

              <div className="space-y-1.5 rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3 py-2.5 text-xs">
                <div className="font-medium text-[#FAFAFA]">Al cerrar la ventana</div>
                <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                  {(
                    [
                      { id: "ask", label: "Preguntar" },
                      { id: "tray", label: "Bandeja" },
                      { id: "exit", label: "Salir" },
                    ] as const
                  ).map((opt) => {
                    const current =
                      configDraft.closeAction === "tray" || configDraft.closeAction === "exit"
                        ? configDraft.closeAction
                        : configDraft.closeToTray
                          ? "tray"
                          : "ask";
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setConfigDraft((p) => ({
                            ...p,
                            closeAction: opt.id,
                            closeToTray: opt.id === "tray",
                          }))
                        }
                        className={`cursor-pointer rounded-[6px] border px-2 py-1.5 font-medium transition-colors ${
                          current === opt.id
                            ? "border-[#FAFAFA] bg-[#27272A] text-[#FAFAFA]"
                            : "border-[#1F1F23] bg-[#111113] text-[#71717A] hover:text-[#FAFAFA]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {bootstrap.nativeUpdates && <ObsSwitch
                checked={configDraft.autoUpdate}
                onClick={() => setConfigDraft((p) => ({ ...p, autoUpdate: !p.autoUpdate }))}
                label={<span className="text-left text-[#FAFAFA]">Buscar actualizaciones al iniciar</span>}
                className="w-full rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3 py-2.5 text-xs"
              />}

              <ObsSwitch
                checked={Boolean(configDraft.performanceMode)}
                onClick={() => {
                  const nextCfg = {
                    ...configDraft,
                    performanceMode: !configDraft.performanceMode,
                  };
                  setConfigDraft(nextCfg);
                  void updateLauncherConfig(nextCfg)
                    .then(() => onRefreshBootstrap())
                    .catch(() => {});
                }}
                label={<span className="text-left text-[#FAFAFA]">Modo rendimiento</span>}
                className="w-full rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3 py-2.5 text-xs"
              />

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => void handleSaveConfig()}
                  className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-medium disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingConfig ? "Guardando..." : "Guardar preferencias"}
                </button>
              </div>

              {configFeedback && (
                <div className="rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-[11px] text-[#FAFAFA]">
                  {configFeedback}
                </div>
              )}
            </div>
          </section>

          {/* Migración Electron (solo si se detecta) */}
          {mig.electronDetected && (
            <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5">
              <div className="flex items-center justify-between gap-2 border-b border-[#1F1F23] pb-3">
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="h-4 w-4 text-[#A1A1AA]" />
                  <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                    Importar versión anterior
                  </h2>
                </div>
                {mig.alreadyMigratedAt && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#A1A1AA]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#FAFAFA]" />
                    Migrado
                  </span>
                )}
              </div>

              {mig.hasPlaintextAuthTokens && (
                <div className="flex items-start gap-2 rounded-[7px] border border-[#27272A] bg-[#09090B] p-2.5 text-[11px] text-[#A1A1AA]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>Por seguridad, las sesiones antiguas no se importan; inicia sesión de nuevo.</span>
                </div>
              )}

              <button
                type="button"
                disabled={migrating}
                onClick={() => void handleRunMigration()}
                className="obs-btn-secondary flex w-full cursor-pointer items-center justify-center gap-2 px-4 py-2 text-xs font-medium disabled:opacity-60"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                {migrating ? "Migrando..." : "Migrar preferencias y estadísticas"}
              </button>

              {migrationBanner && (
                <div className="rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-[11px] text-[#FAFAFA]">
                  {migrationBanner}
                </div>
              )}
            </section>
          )}
          </div>
        </div>
        )}

        {settingsTab === "performance" && bootstrap.platform === "windows" && (
        <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 lg:col-span-12">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F1F23] pb-3">
            <div className="flex items-center gap-2.5">
              <Cpu className="h-4 w-4 text-[#A1A1AA]" />
              <h2 className="font-display text-base font-semibold text-[#FAFAFA]">Rendimiento y GPU</h2>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  gpuDiag?.vulkan.supported ? "bg-[#FAFAFA]" : "bg-[#71717A]"
                }`}
              />
              {gpuDiag?.vulkan.supported ? "Vulkan disponible" : "Vulkan no detectado"}
            </span>
          </div>

          {gpuMsg && (
            <div
              className={`rounded-[7px] border px-3 py-2 text-xs ${
                gpuMsg.ok
                  ? "border-[#27272A] bg-[#18181B] text-[#FAFAFA]"
                  : "border-[#FAFAFA]/40 bg-[#18181B] text-[#FAFAFA]"
              }`}
            >
              {gpuMsg.text}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 text-xs lg:grid-cols-3">
            <div className="flex flex-col justify-between gap-3 rounded-[8px] border border-[#1F1F23] bg-[#09090B] p-3.5">
              <div>
                <div className="font-medium text-[#FAFAFA]">GPU de alto rendimiento</div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#71717A]">
                  Desactivado por defecto. Al activarlo, escribe esa preferencia en el Registro de Windows; se elimina al apagarlo.
                </p>
              </div>
              <ObsSwitch
                checked={Boolean(configDraft.gpuHighPerf)}
                disabled={gpuBusy}
                onClick={() => void handleToggleHighPerfGpu()}
                label={
                  <span className="text-[11px] text-[#A1A1AA]">
                    {configDraft.gpuHighPerf ? "Activada" : "Desactivada"}
                  </span>
                }
                className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2"
              />
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-[8px] border border-[#1F1F23] bg-[#09090B] p-3.5">
              <div>
                <div className="font-medium text-[#FAFAFA]">Prioridad alta del juego</div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#71717A]">
                  Da más prioridad de CPU a Minecraft en Windows para reducir tirones.
                </p>
              </div>
              <ObsSwitch
                checked={Boolean(configDraft.highProcessPriority)}
                onClick={() => {
                  const nextCfg = {
                    ...configDraft,
                    highProcessPriority: !configDraft.highProcessPriority,
                  };
                  setConfigDraft(nextCfg);
                  void updateLauncherConfig(nextCfg)
                    .then(() => onRefreshBootstrap())
                    .catch(() => {});
                }}
                label={
                  <span className="text-[11px] text-[#A1A1AA]">
                    {configDraft.highProcessPriority ? "Alta" : "Normal"}
                  </span>
                }
                className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2"
              />
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-[8px] border border-[#1F1F23] bg-[#09090B] p-3.5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[#FAFAFA]">Compatibilidad Mesa3D</span>
                  <span className="text-[10px] text-[#71717A]">
                    {configDraft.gpuCompatMode
                      ? "Activo"
                      : gpuDiag?.mesa3d.installed
                        ? "Instalado"
                        : "Opcional"}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#71717A]">
                  Solo si tu GPU tiene fallos de OpenGL. Se descarga únicamente si lo pides.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={configDraft.mesaDriver === "llvmpipe" ? "llvmpipe" : "d3d12"}
                  onWheel={(e) => {
                    if (document.activeElement === e.currentTarget) e.currentTarget.blur();
                  }}
                  onChange={(e) => {
                    const nextCfg = { ...configDraft, mesaDriver: e.target.value };
                    setConfigDraft(nextCfg);
                    void updateLauncherConfig(nextCfg)
                      .then(() => onRefreshBootstrap())
                      .catch(() => {});
                  }}
                  className="rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-1.5 text-[11px] text-[#FAFAFA]"
                >
                  <option value="d3d12" className="bg-[#111113]">DirectX 12</option>
                  <option value="llvmpipe" className="bg-[#111113]">CPU</option>
                </select>
                <button
                  type="button"
                  disabled={gpuBusy}
                  onClick={() => void handleDownloadMesa3d()}
                  className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {gpuDiag?.mesa3d.installed ? "Actualizar" : "Descargar"}
                </button>
                {configDraft.gpuCompatMode && (
                  <button
                    type="button"
                    disabled={gpuBusy}
                    onClick={() => void handleDisableMesa3d(false)}
                    className="obs-btn-secondary cursor-pointer px-2.5 py-1.5 text-[11px] disabled:opacity-50"
                  >
                    Desactivar
                  </button>
                )}
                {gpuDiag?.mesa3d.installed && (
                  <button
                    type="button"
                    disabled={gpuBusy}
                    onClick={() => void handleDisableMesa3d(true)}
                    className="obs-btn-secondary cursor-pointer px-2.5 py-1.5 text-[11px] hover:border-[#FAFAFA]/60 hover:text-[#FAFAFA] disabled:opacity-50"
                  >
                    Desinstalar
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
        )}

        {/* Diagnóstico y Java */}
        {settingsTab === "performance" && (
        <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 lg:col-span-12">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F1F23] pb-3">
            <div className="flex items-center gap-2.5">
              <FolderCheck className="h-4 w-4 text-[#A1A1AA]" />
              <h2 className="font-display text-base font-semibold text-[#FAFAFA]">Sistema y Java</h2>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  primaryJava ? "bg-[#FAFAFA]" : "bg-[#27272A]"
                }`}
              />
              {primaryJava ? `Java ${primaryJava.majorVersion}` : "Sin Java"}
            </span>
          </div>

          <div className="space-y-3 rounded-[8px] border border-[#1F1F23] bg-[#09090B] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#FAFAFA]">Java por instancia</span>
              <div className="flex flex-wrap gap-1.5">
                {[8, 17, 21, 25].map((maj) => {
                  const installed = bootstrap.detectedJavas.some((j) => j.majorVersion === maj);
                  const isBusy = javaDownloadingMajor === maj;
                  return (
                    <button
                      key={maj}
                      type="button"
                      disabled={installed || !onDownloadJava || javaDownloadingMajor !== null}
                      onClick={() => onDownloadJava && void onDownloadJava(maj)}
                      className={`inline-flex items-center gap-1 rounded-[6px] border px-2.5 py-1 text-[10px] font-medium transition-colors ${
                        installed
                          ? "cursor-default border-[#1F1F23] bg-[#111113] text-[#71717A]"
                          : "obs-btn-secondary cursor-pointer disabled:opacity-50"
                      }`}
                    >
                      {isBusy ? (
                        <RefreshCw className="h-3 w-3 animate-spin" />
                      ) : installed ? (
                        <CheckCircle2 className="h-3 w-3 text-[#FAFAFA]" />
                      ) : (
                        <Download className="h-3 w-3" />
                      )}
                      {installed ? `Java ${maj}` : `Instalar Java ${maj}`}
                    </button>
                  );
                })}
              </div>
            </div>

            {javaDownloadingMajor !== null && javaDownloadProgress && (
              <div className="space-y-1 rounded-[7px] border border-[#27272A] bg-[#18181B] p-2.5">
                <div className="flex items-center justify-between text-[11px] text-[#FAFAFA]">
                  <span>{javaDownloadProgress.message}</span>
                  <span className="tabular-nums text-[#A1A1AA]">{Math.round(javaDownloadProgress.percent)}%</span>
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
              <div className="rounded-[7px] border border-[#FAFAFA]/40 bg-[#18181B] px-3 py-2 text-[11px] text-[#FAFAFA]">
                {javaDownloadError}
              </div>
            )}

            {activeJavaInstance ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-[#A1A1AA]">Instancia</span>
                  <select
                    value={activeJavaInstance.folderName}
                    onWheel={(e) => {
                      if (document.activeElement === e.currentTarget) e.currentTarget.blur();
                    }}
                    onChange={(e) => {
                      setJavaInstanceFolder(e.target.value);
                      setJavaFeedback(null);
                    }}
                    className="w-full cursor-pointer rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA]"
                  >
                    {bootstrap.instances.map((inst) => (
                      <option key={inst.folderName} value={inst.folderName} className="bg-[#111113]">
                        {inst.name} ({inst.mcVersion})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-[#A1A1AA]">Versión de Java</span>
                  <select
                    disabled={savingJava}
                    value={activeJavaInstance.javaPath ?? ""}
                    onWheel={(e) => {
                      if (document.activeElement === e.currentTarget) e.currentTarget.blur();
                    }}
                    onChange={(e) => void handleSaveInstanceJava(e.target.value)}
                    className="w-full cursor-pointer rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] disabled:opacity-60"
                  >
                    <option value="" className="bg-[#111113]">
                      Automático (Java {reqMajor})
                    </option>
                    {bootstrap.detectedJavas.map((rt) => (
                      <option key={rt.consolePath} value={rt.consolePath} className="bg-[#111113]">
                        Java {rt.majorVersion} · {rt.vendor} ({formatJavaSourceLabel(rt.source)})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : (
              <p className="text-[11px] text-[#71717A]">Sin instancias todavía.</p>
            )}

            {activeJavaInstance && !reqMajorSatisfied && !activeJavaInstance.javaPath && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-[11px] text-[#FAFAFA]">
                <span>Falta Java {reqMajor} para {activeJavaInstance.name}.</span>
                {onDownloadJava && [8, 17, 21, 25].includes(reqMajor) && (
                  <button
                    type="button"
                    disabled={javaDownloadingMajor !== null}
                    onClick={() => void onDownloadJava(reqMajor)}
                    className="obs-btn-primary inline-flex cursor-pointer items-center gap-1 px-3 py-1 text-[11px] font-semibold disabled:opacity-60"
                  >
                    <Download className="h-3 w-3" />
                    Instalar Java {reqMajor}
                  </button>
                )}
              </div>
            )}

            {javaFeedback && (
              <div
                className={`rounded-[7px] border px-3 py-2 text-[11px] ${
                  javaFeedback.ok
                    ? "border-[#27272A] bg-[#18181B] text-[#FAFAFA]"
                    : "border-[#FAFAFA]/40 bg-[#18181B] text-[#FAFAFA]"
                }`}
              >
                {javaFeedback.text}
              </div>
            )}
          </div>
        </section>
        )}

        {/* Diagnóstico y guías */}
        {settingsTab === "support" && (
        <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 lg:col-span-12">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F1F23] pb-3">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-4 w-4 text-[#A1A1AA]" />
              <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                {isEn ? "Diagnostics & guides" : "Diagnóstico y guías"}
              </h2>
            </div>
            <span className="text-[11px] text-[#71717A]">
              {isEn
                ? "Sanitized report without passwords or tokens."
                : "Informe sanitizado sin contraseñas ni tokens."}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              disabled={diagBusy}
              onClick={() => void handleExportDiagnostics()}
              className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-medium disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {diagBusy
                ? isEn
                  ? "Exporting..."
                  : "Exportando..."
                : isEn
                  ? "Export diagnostics"
                  : "Exportar diagnóstico"}
            </button>
            {onOpenOnboarding && (
              <button
                type="button"
                onClick={onOpenOnboarding}
                className="obs-btn-secondary cursor-pointer px-3.5 py-2 text-xs font-medium"
              >
                {isEn ? "Reopen setup wizard" : "Reabrir asistente inicial"}
              </button>
            )}
            {onOpenWalkthrough && (
              <button
                type="button"
                onClick={onOpenWalkthrough}
                className="obs-btn-secondary cursor-pointer px-3.5 py-2 text-xs font-medium"
              >
                {isEn ? "View quick guide" : "Ver guía rápida"}
              </button>
            )}
          </div>

          {diagMsg && (
            <div
              className={`rounded-[7px] border px-3 py-2 text-[11px] ${
                diagMsg.ok
                  ? "border-[#27272A] bg-[#18181B] text-[#FAFAFA]"
                  : "border-[#FAFAFA]/40 bg-[#18181B] text-[#FAFAFA]"
              }`}
            >
              {diagMsg.text}
            </div>
          )}
        </section>
        )}

        {/* Limpieza y cachés */}
        {settingsTab === "support" && (
        <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 lg:col-span-12">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F1F23] pb-3">
            <div className="flex items-center gap-2.5">
              <Trash2 className="h-4 w-4 text-[#A1A1AA]" />
              <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                {isEn ? "Cleanup & caches" : "Limpieza y cachés"}
              </h2>
            </div>
            <span className="text-[11px] text-[#71717A]">
              Nunca toca mundos, opciones ni sesiones guardadas.
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="flex flex-col justify-between gap-3 rounded-[8px] border border-[#1F1F23] bg-[#09090B] p-4 text-xs">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#FAFAFA]">Cachés y temporales</span>
                  <span className="tabular-nums text-[11px] text-[#A1A1AA]">
                    {((cachePreview?.totalBytes ?? 0) / (1024 * 1024)).toFixed(1)} MB · {cachePreview?.totalFiles ?? 0} arch.
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#71717A]">
                  Solo archivos en cache/ y temporales (.tmp, .temp, .part).
                </p>
              </div>
              {confirmCleanCache ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={cleanerBusy}
                    onClick={() => void handleCleanCaches()}
                    className="obs-btn-primary cursor-pointer px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                  >
                    Confirmar limpieza
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCleanCache(false)}
                    className="obs-btn-secondary cursor-pointer px-3 py-1.5 text-[11px]"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={cleanerBusy || (cachePreview?.totalFiles ?? 0) === 0}
                  onClick={() => setConfirmCleanCache(true)}
                  className="obs-btn-secondary w-fit cursor-pointer px-3.5 py-1.5 text-[11px] font-medium disabled:opacity-50"
                >
                  Limpiar cachés
                </button>
              )}
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-[8px] border border-[#1F1F23] bg-[#09090B] p-4 text-xs">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#FAFAFA]">Versiones sin usar</span>
                  <span className="tabular-nums text-[11px] text-[#A1A1AA]">
                    {(
                      unusedVersions.reduce((acc, v) => acc + v.sizeBytes, 0) /
                      (1024 * 1024)
                    ).toFixed(1)}{" "}
                    MB · {unusedVersions.length} ver.
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#71717A]">
                  Versiones que ninguna de tus instancias actuales utiliza.
                </p>
              </div>
              {confirmCleanVersions ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={cleanerBusy}
                    onClick={() => void handleCleanUnusedVersions()}
                    className="obs-btn-primary cursor-pointer px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                  >
                    Confirmar borrado
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCleanVersions(false)}
                    className="obs-btn-secondary cursor-pointer px-3 py-1.5 text-[11px]"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={cleanerBusy || unusedVersions.length === 0}
                  onClick={() => setConfirmCleanVersions(true)}
                  className="obs-btn-secondary w-fit cursor-pointer px-3.5 py-1.5 text-[11px] font-medium disabled:opacity-50"
                >
                  Limpiar versiones
                </button>
              )}
            </div>
          </div>

          {cleanerMsg && (
            <div className="rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-[11px] text-[#FAFAFA]">
              {cleanerMsg.text}
            </div>
          )}
        </section>
        )}

        {/* Soporte y Legal */}
        {settingsTab === "support" && (
        <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 lg:col-span-6">
          <div className="flex items-center gap-2.5 border-b border-[#1F1F23] pb-3">
            <MessageSquare className="h-4 w-4 text-[#A1A1AA]" />
            <h2 className="font-display text-base font-semibold text-[#FAFAFA]">Soporte</h2>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => void openExternalUrl(GITHUB_ISSUES_URL)}
              className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 font-medium"
            >
              <Bug className="h-3.5 w-3.5" />
              <span>Reportar problema</span>
              <ExternalLink className="h-3 w-3 text-[#71717A]" />
            </button>

            {DISCORD_INVITE_URL && (
              <button
                type="button"
                onClick={() => void openExternalUrl(DISCORD_INVITE_URL!)}
                className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 font-medium"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Discord</span>
                <ExternalLink className="h-3 w-3 text-[#71717A]" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setLegalModal({ open: true, tab: "terms" })}
              className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 font-medium"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Términos</span>
            </button>

            <button
              type="button"
              onClick={() => setLegalModal({ open: true, tab: "privacy" })}
              className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 font-medium"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Privacidad</span>
            </button>
          </div>
        </section>
        )}

        {/* Novedades */}
        {settingsTab === "support" && (
        <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 lg:col-span-6">
          <div className="flex items-center gap-2.5 border-b border-[#1F1F23] pb-3">
            <History className="h-4 w-4 text-[#A1A1AA]" />
            <h2 className="font-display text-base font-semibold text-[#FAFAFA]">Novedades</h2>
          </div>

          <div className="space-y-2.5 text-xs">
            {CHANGELOG_RELEASES.map((rel) => (
              <div key={rel.heading} className="rounded-[8px] border border-[#1F1F23] bg-[#09090B] p-3">
                <div className="mb-1.5 font-medium text-[#FAFAFA]">{rel.heading}</div>
                <ul className="list-disc space-y-1 pl-4 text-[11px] text-[#A1A1AA]">
                  {rel.items.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
        )}

        {/* Pie legal */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1F1F23] px-1 pt-3 text-[11px] text-[#71717A] lg:col-span-12">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="tabular-nums font-medium text-[#A1A1AA]">
              Nebula Launcher v{bootstrap.appVersion}
            </span>
            <span>·</span>
            <span>No es un producto oficial de Minecraft. No está aprobado ni asociado con Mojang ni Microsoft.</span>
            <button
              type="button"
              onClick={() => void openExternalUrl(MINECRAFT_OFFICIAL_URL)}
              className="inline-flex cursor-pointer items-center gap-0.5 text-[#A1A1AA] underline decoration-[#27272A] hover:text-[#FAFAFA]"
            >
              minecraft.net
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setLegalModal({ open: true, tab: "terms" })}
              className="cursor-pointer text-[#A1A1AA] underline decoration-[#27272A] hover:text-[#FAFAFA]"
            >
              Términos
            </button>
            <button
              type="button"
              onClick={() => setLegalModal({ open: true, tab: "privacy" })}
              className="cursor-pointer text-[#A1A1AA] underline decoration-[#27272A] hover:text-[#FAFAFA]"
            >
              Privacidad
            </button>
          </div>
        </footer>
      </div>

      <LegalModal
        open={legalModal.open}
        tab={legalModal.tab}
        onChangeTab={(tab) => setLegalModal((prev) => ({ ...prev, tab }))}
        onClose={() => setLegalModal((prev) => ({ ...prev, open: false }))}
      />

      {deleteNebulaOpen && nebulaAccount && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isEn ? "Delete Nebula account" : "Eliminar cuenta Nebula"}
          className="fixed inset-0 z-[190] flex items-center justify-center bg-[#09090B]/88 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-[12px] border border-[#27272A] bg-[#111113] p-5 shadow-2xl">
            <div className="space-y-1.5">
              <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                {isEn
                  ? `Delete Nebula account (${nebulaAccount.username})`
                  : `Eliminar cuenta Nebula (${nebulaAccount.username})`}
              </h3>
              <p className="text-xs leading-relaxed text-[#A1A1AA]">
                {isEn
                  ? "Automatic direct deletion is not enabled yet in this version. If you want to permanently remove your Nebula account and associated data, confirm below to open a deletion request."
                  : "El borrado automático directo aún no está activado en esta versión. Si quieres eliminar de forma definitiva tu cuenta Nebula y tus datos asociados, confirma abajo para abrir una solicitud de eliminación."}
              </p>
            </div>
            <label className="block space-y-1 text-[11px] text-[#A1A1AA]">
              <span>
                {isEn ? (
                  <>
                    Type <strong className="text-[#FAFAFA]">DELETE</strong> to confirm your request:
                  </>
                ) : (
                  <>
                    Escribe <strong className="text-[#FAFAFA]">ELIMINAR</strong> para confirmar tu solicitud:
                  </>
                )}
              </span>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder={isEn ? "DELETE" : "ELIMINAR"}
                className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
              />
            </label>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteNebulaOpen(false)}
                className="obs-btn-secondary cursor-pointer px-3.5 py-2 text-xs"
              >
                {isEn ? "Cancel" : "Cancelar"}
              </button>
              <button
                type="button"
                disabled={
                  deleteConfirmText.trim().toUpperCase() !== "ELIMINAR" &&
                  deleteConfirmText.trim().toUpperCase() !== "DELETE"
                }
                onClick={() => {
                  void openExternalUrl(GITHUB_ISSUES_URL);
                  setDeleteNebulaOpen(false);
                }}
                className="obs-btn-primary cursor-pointer px-3.5 py-2 text-xs font-semibold disabled:opacity-40"
              >
                {isEn ? "Open deletion request" : "Abrir solicitud de eliminación"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
