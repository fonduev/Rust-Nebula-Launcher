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
  Gamepad2,
  History,
  KeyRound,
  Lock,
  MessageSquare,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { LegalModal, type LegalTab } from "../../components/legal/LegalModal";
import {
  CHANGELOG_RELEASES,
  DISCORD_INVITE_URL,
  GITHUB_ISSUES_URL,
  MINECRAFT_OFFICIAL_URL,
} from "../../data/changelog";
import {
  cancelMicrosoftLogin,
  disableMesa3dCompat,
  downloadMesa3dCompat,
  getGpuDiagnostics,
  openExternalUrl,
  removeSavedAccount,
  runElectronMigration,
  selectActiveAccount,
  setDiscordRpcEnabled,
  setInstanceJavaPath,
  setLauncherHighPerfGpu,
  startMicrosoftLogin,
  updateLauncherConfig,
  updateNebulaUsername,
  type AppBootstrap,
  type AuthProgressEvent,
  type GpuDiagnosticsSnapshot,
  type JavaDownloadProgressEvent,
  type JavaRuntime,
  type LauncherConfig,
  type StoredAccountMeta,
} from "../../lib/tauri";
import { formatMb, type UpdaterSnapshot } from "../../lib/updater";

interface SettingsViewProps {
  bootstrap: AppBootstrap;
  authProgress: AuthProgressEvent | null;
  onRefreshBootstrap: () => Promise<void>;
  onActiveAccountRemoved?: () => void;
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
      return "Nebula / Adoptium";
    case "registry":
      return "Registro";
    case "env":
      return "JAVA_HOME";
    case "sandbox-runtime":
      return "Sandbox";
    case "standard-dir":
      return "Sistema";
    case "path":
      return "PATH";
    default:
      return source;
  }
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  bootstrap,
  authProgress,
  onRefreshBootstrap,
  onActiveAccountRemoved,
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

  const nebulaAccount =
    bootstrap.accounts.accounts.find(
      (a) => a.id === bootstrap.accounts.activeAccountId && a.accountType === "nebula"
    ) ?? null;
  const [nebulaUsernameDraft, setNebulaUsernameDraft] = useState(nebulaAccount?.username ?? "");
  const [savingNebulaProfile, setSavingNebulaProfile] = useState(false);
  const [nebulaProfileMsg, setNebulaProfileMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [gpuDiag, setGpuDiag] = useState<GpuDiagnosticsSnapshot | null>(null);
  const [gpuBusy, setGpuBusy] = useState(false);
  const [gpuMsg, setGpuMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void getGpuDiagnostics().then(setGpuDiag).catch(() => {});
  }, []);

  const handleToggleHighPerfGpu = async () => {
    const next = !Boolean(configDraft.gpuHighPerf);
    setGpuBusy(true);
    setGpuMsg(null);
    try {
      const val = await setLauncherHighPerfGpu(next);
      setConfigDraft((p) => ({ ...p, gpuHighPerf: next }));
      setGpuDiag(await getGpuDiagnostics());
      setGpuMsg({
        ok: true,
        text: next
          ? `Registro actualizado (${val ?? "GpuPreference=2;"}) para nebula-launcher.exe; se aplicará también a java.exe al lanzar.`
          : "Preferencia GPU de alto rendimiento eliminada del Registro para nebula-launcher.exe.",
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
      const status = await downloadMesa3dCompat(driver);
      setConfigDraft((p) => ({ ...p, gpuCompatMode: true, mesaDriver: driver }));
      setGpuDiag(await getGpuDiagnostics());
      await onRefreshBootstrap();
      setGpuMsg({
        ok: true,
        text: `Mesa3D instalado (${status.opengl32Path ?? status.installDir}) y modo compatibilidad activado (${driver}).`,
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
          ? "Mesa3D desinstalado y modo compatibilidad desactivado. El juego usará tu GPU real."
          : "Modo compatibilidad Mesa3D desactivado. El juego volverá a usar tu GPU real (los archivos siguen en disco).",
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
  }, [nebulaAccount?.id, nebulaAccount?.username]);

  const handleSaveNebulaUsername = async () => {
    if (!nebulaAccount) return;
    setSavingNebulaProfile(true);
    setNebulaProfileMsg(null);
    try {
      const updated = await updateNebulaUsername(nebulaAccount.id, nebulaUsernameDraft);
      await onRefreshBootstrap();
      setNebulaProfileMsg({
        ok: true,
        text: `Username actualizado a "${updated.username}" en Supabase (UUID conservado).`,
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
          ? `Java manual guardado en instances/${activeJavaInstance.folderName}/instance.json.`
          : `Selección automática restaurada para ${activeJavaInstance.name}.`,
      });
    } catch (err) {
      setJavaFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSavingJava(false);
    }
  };

  const handleCheckUpdates = () => {
    onCheckUpdates?.();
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
        `Migración completada: preferencias=${res.migratedSettings ? "sí" : "no"}, stats=${res.migratedStats ? "sí" : "no"}, tokens planos descartados por seguridad=${res.omittedPlaintextSecretsCount}${res.migratedReferenceAccount ? ` (referencia: ${res.migratedReferenceAccount} pendiente de PKCE)` : ""}.`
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
      setConfigFeedback("Configuración guardada en el entorno sandbox.");
    } catch (err) {
      setConfigFeedback(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const mig = bootstrap.electronMigration;
  const primaryJava = bootstrap.detectedJavas[0];

  return (
    <div className="relative z-10 flex flex-1 flex-col overflow-hidden px-6 pb-6 pt-3">
      <div className="galaxy-scrollbar grid flex-1 grid-cols-1 gap-4 overflow-y-auto pr-1 lg:grid-cols-12">
        {/* Columna izquierda: Autenticación Microsoft OAuth2 + PKCE y Bóveda DPAPI */}
        <section className="galaxy-glass flex flex-col gap-4 rounded-3xl p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-400/35 bg-violet-500/20">
                <KeyRound className="h-4 w-4 text-violet-200" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Cuentas Microsoft (OAuth 2.0 + PKCE) y DPAPI Vault
                </h2>
                <p className="text-[11px] text-slate-400">
                  Client ID <code className="text-violet-300">d8340ae5-...-7cff7a3f8090</code> · navegador del sistema · endpoint <code className="text-sky-300">consumers</code>
                </p>
              </div>
            </div>

            {loggingIn ? (
              <button
                type="button"
                onClick={() => void handleCancelLogin()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/20 px-3.5 py-2 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
              >
                <XCircle className="h-3.5 w-3.5" />
                Cancelar login
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleMicrosoftLogin()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg transition hover:brightness-110"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Iniciar sesión con Microsoft (PKCE)
              </button>
            )}
          </div>

          {authProgress && loggingIn && (
            <div className="rounded-xl border border-sky-400/30 bg-sky-500/15 px-3.5 py-2.5 text-xs text-sky-100">
              <strong>[{authProgress.stage}]</strong> {authProgress.message}
            </div>
          )}

          {authError && (
            <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-100">
              {authError}
            </div>
          )}

          {/* Estado de los 3 modos de cuenta */}
          <div className="flex items-start gap-2.5 rounded-2xl border border-violet-400/30 bg-violet-500/10 p-3.5 text-xs text-violet-100">
            {bootstrap.accounts.hasVerifiedMicrosoftOwnership ? (
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
            ) : (
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
            )}
            <div className="space-y-0.5">
              <div className="font-semibold">
                {bootstrap.accounts.hasVerifiedMicrosoftOwnership
                  ? "3 modos disponibles · cuenta Microsoft con licencia Minecraft verificada"
                  : "Premium (Microsoft) requerido para jugar · Nebula Account opcional · Modo local solo pruebas"}
              </div>
              <p className="text-[11px] opacity-85">
                Los tokens de Microsoft (<code className="font-mono">refresh_token</code>) y de Nebula Account (<code className="font-mono">access_token</code>/<code className="font-mono">refresh_token</code>) se cifran exclusivamente con Windows DPAPI (<code className="font-mono">CryptProtectData</code>) en{" "}
                <code className="font-mono">vault/*.dpapi</code> y jamás se escriben en JSON plano.
              </p>
            </div>
          </div>

          {/* Lista de cuentas */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Cuentas guardadas ({bootstrap.accounts.accounts.length})
            </div>

            {bootstrap.accounts.accounts.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-black/25 p-4 text-xs text-slate-400">
                Aún no hay cuentas Microsoft vinculadas mediante PKCE.
              </div>
            ) : (
              bootstrap.accounts.accounts.map((acc) => {
                const isActive = bootstrap.accounts.activeAccountId === acc.id;
                return (
                  <div
                    key={acc.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5 text-xs ${
                      isActive
                        ? "border-violet-400 bg-violet-500/15"
                        : "border-white/10 bg-black/30"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {avatarFailed[acc.id] ? (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-violet-400/35 bg-gradient-to-br from-violet-600/45 to-indigo-600/35 text-xs font-bold uppercase text-white">
                          {(acc.username || "NE").slice(0, 2)}
                        </div>
                      ) : (
                        <img
                          src={`https://mc-heads.net/avatar/${acc.uuid || acc.username}/40`}
                          alt={acc.username}
                          className="h-9 w-9 shrink-0 rounded-lg border border-white/15 bg-black/40"
                          onError={() =>
                            setAvatarFailed((prev) => ({ ...prev, [acc.id]: true }))
                          }
                        />
                      )}
                      <div>
                        <div className="flex items-center gap-2 font-bold text-white">
                          <span>{acc.username}</span>
                          {acc.accountType === "nebula" ? (
                            <span className="rounded-md bg-violet-500/25 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                              Nebula Account · DPAPI
                            </span>
                          ) : acc.ownsMinecraft ? (
                            <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              Licencia MC ✓ · DPAPI
                            </span>
                          ) : (
                            <span className="rounded-md bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                              Migrada · Requiere PKCE
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">UUID: {acc.uuid || "—"}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {acc.needsReauth ? (
                        <button
                          type="button"
                          onClick={() => void handleMicrosoftLogin()}
                          className="cursor-pointer rounded-lg bg-violet-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-500"
                        >
                          Re-autenticar PKCE
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            void handleSelectAccount(isActive ? null : acc.id)
                          }
                          title={
                            isActive && acc.accountType === "nebula"
                              ? "Desactivar como cuenta activa predeterminada"
                              : undefined
                          }
                          className={`cursor-pointer rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${
                            isActive
                              ? "border border-white/20 bg-white/10 text-white"
                              : "bg-violet-600 text-white hover:bg-violet-500"
                          }`}
                        >
                          {isActive
                            ? acc.accountType === "nebula"
                              ? `Activa · ${acc.username}`
                              : "Usar Offline"
                            : acc.accountType === "nebula"
                              ? "Usar Nebula Account"
                              : "Seleccionar"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleRemoveAccount(acc.id)}
                        title="Eliminar cuenta y borrar archivo DPAPI"
                        className="cursor-pointer rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-400 hover:border-rose-400/40 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Perfil de Nebula Account (editar username en nebula_profiles) */}
          <div className="mt-2 space-y-2.5 rounded-2xl border border-violet-400/25 bg-violet-950/20 p-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold text-white">Perfil de Nebula Account</div>
              <span className="rounded-md bg-violet-500/20 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                Supabase · nebula_profiles
              </span>
            </div>
            {nebulaAccount ? (
              <div className="space-y-2">
                <div className="text-[11px] text-slate-300">
                  UUID offline persistente (no cambia al renombrar):{" "}
                  <code className="text-violet-200">{nebulaAccount.uuid}</code>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    minLength={3}
                    maxLength={16}
                    value={nebulaUsernameDraft}
                    onChange={(e) => setNebulaUsernameDraft(e.target.value)}
                    placeholder="Nuevo username (3–16 ASCII)"
                    className="min-w-[180px] flex-1 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingNebulaProfile || !nebulaUsernameDraft.trim()}
                    onClick={() => void handleSaveNebulaUsername()}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingNebulaProfile ? "Guardando..." : "Guardar username"}
                  </button>
                </div>
                {nebulaProfileMsg && (
                  <div
                    className={`rounded-xl border px-3 py-1.5 text-[11px] ${
                      nebulaProfileMsg.ok
                        ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-100"
                        : "border-rose-400/30 bg-rose-500/15 text-rose-100"
                    }`}
                  >
                    {nebulaProfileMsg.text}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">
                Selecciona o inicia sesión con una Nebula Account activa para editar su username y sincronizar su skin.
              </p>
            )}
          </div>
        </section>

        {/* Columna derecha: Migración segura desde Electron + Discord RPC + Preferencias */}
        <div className="flex flex-col gap-4 lg:col-span-5">
          {/* Migración Electron */}
          <section className="galaxy-glass hud-edge-cyan flex flex-col gap-3 rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/35 bg-sky-500/15">
                  <ArrowRightLeft className="h-4 w-4 text-sky-300" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-white">Migración desde Electron</h2>
                  <p className="truncate font-mono text-[10px] text-slate-400">
                    {mig.electronDir || "AppData/Roaming/astral-nebula-launcher"}
                  </p>
                </div>
              </div>
              {mig.alreadyMigratedAt && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  Migrado
                </span>
              )}
            </div>

            {mig.electronDetected ? (
              <div className="space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-black/30 p-3 text-[11px]">
                  <div>
                    <span className="text-slate-400">RAM detectada:</span>{" "}
                    <strong className="text-white">{mig.detectedRamMb ?? "—"} MB</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Tiempo jugado:</span>{" "}
                    <strong className="text-white">{mig.detectedPlaytimeMinutes ?? 0} min</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Sesiones:</span>{" "}
                    <strong className="text-white">{mig.detectedSessions ?? 0}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Cuenta previa:</span>{" "}
                    <strong className="text-white">{mig.lastAuthUsername || "Ninguna"}</strong>
                  </div>
                </div>

                {mig.hasPlaintextAuthTokens && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-100">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                    <span>
                      Electron guarda <code>refreshToken</code> en JSON plano. Al migrar, ese secreto se <strong>omite</strong> y se solicita re-login seguro por PKCE.
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={migrating}
                  onClick={() => void handleRunMigration()}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/20 px-4 py-2.5 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/30 disabled:opacity-60"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  {migrating ? "Migrando..." : mig.alreadyMigratedAt ? "Volver a migrar (sin tokens)" : "Migrar datos desde Electron"}
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                No se detectaron archivos previos en astral-nebula-launcher.
              </p>
            )}

            {migrationBanner && (
              <div className="rounded-xl border border-violet-400/30 bg-violet-500/15 px-3 py-2 text-[11px] text-violet-100">
                {migrationBanner}
              </div>
            )}
          </section>

          {/* Discord RPC + Preferencias base */}
          <section className="galaxy-glass hud-edge-cyan flex flex-col gap-3 rounded-2xl p-5">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-indigo-400/35 bg-indigo-500/20">
                  <Gamepad2 className="h-4 w-4 text-indigo-200" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-white">Discord Rich Presence</h2>
                  <p className="text-[11px] text-slate-400">
                    ID {bootstrap.discordRpc.clientId} ·{" "}
                    {bootstrap.discordRpc.connected ? "Conectado a Discord IPC" : "Esperando Discord"}
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={configDraft.discordRpc}
                onClick={() => void handleToggleDiscord(!configDraft.discordRpc)}
                className="flex cursor-pointer items-center gap-2 text-xs font-medium text-white"
              >
                <span>Activo</span>
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-all ${
                    configDraft.discordRpc
                      ? "border-violet-300/50 bg-gradient-to-r from-violet-600 to-indigo-500 shadow-[0_0_12px_rgba(139,92,246,0.45)]"
                      : "border-white/15 bg-white/10"
                  }`}
                >
                  <span
                    className={`h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                      configDraft.discordRpc ? "translate-x-4" : "translate-x-0.5"
                    }`}
                  />
                </span>
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] text-slate-300">RAM predeterminada (MB)</span>
                    <button
                      type="button"
                      onClick={() =>
                        setConfigDraft((p) => ({ ...p, ramMb: recommendedRamMb }))
                      }
                      className="cursor-pointer text-[10px] font-medium text-violet-300 underline decoration-violet-400/40 hover:text-violet-200"
                    >
                      Usar {Math.round(recommendedRamMb / 1024)} GB
                    </button>
                  </div>
                  <input
                    type="number"
                    min={512}
                    max={32768}
                    step={256}
                    value={configDraft.ramMb}
                    onChange={(e) =>
                      setConfigDraft((p) => ({ ...p, ramMb: Number(e.target.value) || 4096 }))
                    }
                    className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-300">Idioma</span>
                  <select
                    value={configDraft.language}
                    onChange={(e) =>
                      setConfigDraft((p) => ({ ...p, language: e.target.value }))
                    }
                    className="w-full rounded-xl border border-white/10 bg-black/45 px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none"
                  >
                    <option value="es">Español</option>
                    <option value="en">English</option>
                    <option value="pt">Português</option>
                  </select>
                </label>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-300">
                    Flags JVM adicionales (migrados o personalizados)
                  </span>
                  <div className="flex flex-wrap gap-1 text-[10px]">
                    <button
                      type="button"
                      onClick={() =>
                        setConfigDraft((p) => ({
                          ...p,
                          jvmArgsRaw:
                            "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5 -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:G1MixedGCLiveThresholdPercent=90 -XX:G1RSetUpdatingPauseTimePercent=5 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1",
                        }))
                      }
                      className="cursor-pointer rounded-md border border-violet-400/35 bg-violet-500/15 px-2 py-0.5 font-semibold text-violet-100 hover:bg-violet-500/25"
                    >
                      Aikar's Flags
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
                      className="cursor-pointer rounded-md border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-100 hover:bg-sky-500/25"
                    >
                      ZGC
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfigDraft((p) => ({ ...p, jvmArgsRaw: "" }))}
                      className="cursor-pointer rounded-md border border-white/15 bg-white/8 px-2 py-0.5 font-medium text-slate-200 hover:bg-white/15"
                    >
                      Reset
                    </button>
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={configDraft.jvmArgsRaw}
                  onChange={(e) =>
                    setConfigDraft((p) => ({ ...p, jvmArgsRaw: e.target.value }))
                  }
                  placeholder="-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions"
                  className="galaxy-scrollbar w-full resize-y break-all rounded-xl border border-white/10 bg-black/35 px-3 py-2 font-mono text-[11px] leading-relaxed text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
                />
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-300">
                  Comando wrapper previo al lanzamiento (prependCommand)
                </span>
                <input
                  type="text"
                  value={configDraft.prependCommand ?? ""}
                  onChange={(e) =>
                    setConfigDraft((p) => ({ ...p, prependCommand: e.target.value }))
                  }
                  placeholder='Opcional (ej. "C:\Tools\wrapper.exe" --flag)'
                  className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 font-mono text-[11px] text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
                />
              </label>

              <div className="space-y-1.5 rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-xs text-slate-200">
                <div className="font-medium text-slate-100">Acción al cerrar la ventana</div>
                <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                  {(
                    [
                      { id: "ask", label: "Preguntar siempre" },
                      { id: "tray", label: "Minimizar a bandeja" },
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
                        className={`cursor-pointer rounded-lg border px-2 py-1.5 font-medium transition ${
                          current === opt.id
                            ? "border-violet-400/60 bg-gradient-to-r from-violet-600/80 to-indigo-500/80 text-white"
                            : "border-white/10 bg-black/30 text-slate-300 hover:border-white/25"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={configDraft.autoUpdate}
                onClick={() =>
                  setConfigDraft((p) => ({ ...p, autoUpdate: !p.autoUpdate }))
                }
                className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-left text-xs text-slate-200 transition hover:border-white/20"
              >
                <span>Comprobar actualizaciones automáticamente al iniciar (GitHub Releases)</span>
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-all ${
                    configDraft.autoUpdate
                      ? "border-violet-300/50 bg-gradient-to-r from-violet-600 to-indigo-500 shadow-[0_0_12px_rgba(139,92,246,0.45)]"
                      : "border-white/15 bg-white/10"
                  }`}
                >
                  <span
                    className={`h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                      configDraft.autoUpdate ? "translate-x-4" : "translate-x-0.5"
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={Boolean(configDraft.performanceMode)}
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
                className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-left text-xs text-slate-200 transition hover:border-white/20"
              >
                <span>Modo rendimiento (wallpaper estático de galaxia en vez del Canvas animado)</span>
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-all ${
                    configDraft.performanceMode
                      ? "border-violet-300/50 bg-gradient-to-r from-violet-600 to-indigo-500 shadow-[0_0_12px_rgba(139,92,246,0.45)]"
                      : "border-white/15 bg-white/10"
                  }`}
                >
                  <span
                    className={`h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                      configDraft.performanceMode ? "translate-x-4" : "translate-x-0.5"
                    }`}
                  />
                </span>
              </button>

              <div className="flex items-center justify-end pt-1">
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => void handleSaveConfig()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-500 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingConfig ? "Guardando..." : "Guardar preferencias"}
                </button>
              </div>

              {configFeedback && (
                <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-[11px] text-emerald-100">
                  {configFeedback}
                </div>
              )}
            </div>
          </section>

          {/* Auto-Updater nativo Tauri 2 (Ed25519 + latest.json) */}
          <section className="galaxy-glass hud-edge-cyan flex flex-col gap-3 rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/35 bg-sky-500/15">
                  <Download className="h-4 w-4 text-sky-300" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-white">Actualizaciones</h2>
                  <p className="text-[11px] text-slate-400">
                    Versión actual <strong>v{bootstrap.appVersion}</strong> · GitHub Releases (<code>latest.json</code> · firma Ed25519)
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={updaterState?.stage === "checking" || updaterState?.stage === "downloading"}
                onClick={() => handleCheckUpdates()}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/25 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${updaterState?.stage === "checking" ? "animate-spin" : ""}`} />
                Buscar actualizaciones
              </button>
            </div>

            {updaterState?.stage === "error" && updaterState.message && (
              <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-[11px] text-rose-100">
                {updaterState.message}
              </div>
            )}

            {updaterState?.stage === "available" && updaterState.latestVersion ? (
              <div className="space-y-2.5 rounded-xl border border-sky-400/30 bg-black/30 p-3 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sky-200">
                    Actualización disponible: v{updaterState.latestVersion}
                  </span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    Ed25519
                  </span>
                </div>
                {updaterState.notes && <p className="text-slate-300">{updaterState.notes}</p>}
                <button
                  type="button"
                  onClick={() => onDownloadUpdate?.()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-[11px] font-semibold text-white hover:bg-sky-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  Descargar e instalar v{updaterState.latestVersion}
                </button>
              </div>
            ) : updaterState?.stage === "downloading" ? (
              <div className="space-y-2 rounded-xl border border-sky-400/30 bg-black/30 p-3 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sky-200">
                    Descargando v{updaterState.latestVersion}...
                  </span>
                  <span className="font-mono text-[10px] text-slate-300">
                    {formatMb(updaterState.downloadedBytes)}
                    {updaterState.contentLength > 0 ? ` / ${formatMb(updaterState.contentLength)}` : ""}
                    {updaterState.percent !== null ? ` (${updaterState.percent}%)` : ""}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-sky-400 transition-all duration-150"
                    style={{ width: `${updaterState.percent ?? 15}%` }}
                  />
                </div>
              </div>
            ) : updaterState?.stage === "ready" ? (
              <div className="space-y-2.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-3 text-[11px]">
                <p className="font-semibold text-emerald-200">
                  {updaterState.message || `v${updaterState.latestVersion} descargada y verificada.`}
                </p>
                <button
                  type="button"
                  onClick={() => onApplyUpdate?.()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-[11px] font-semibold text-white hover:bg-emerald-500"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Reiniciar para aplicar
                </button>
              </div>
            ) : updaterState?.stage === "up-to-date" ? (
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
                {updaterState.message || `Al día (v${bootstrap.appVersion}).`}
              </div>
            ) : updaterState?.stage === "unavailable" ? (
              <div className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-[11px] text-slate-300">
                {updaterState.message}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">
                Pulsa &ldquo;Buscar actualizaciones&rdquo; para comprobar si hay una nueva release firmada en GitHub.
              </p>
            )}
          </section>
        </div>

        {/* Rendimiento y GPU (Fase 9) */}
        <section className="galaxy-glass flex flex-col gap-3 rounded-3xl p-5 lg:col-span-12">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-fuchsia-400/35 bg-fuchsia-500/15">
                <Cpu className="h-4 w-4 text-fuchsia-200" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-white">Rendimiento y GPU</h2>
                <p className="text-[11px] text-slate-400">
                  Preferencia DirectX GPU dedicada, prioridad alta de proceso Java, Vulkan y compatibilidad Mesa3D opcional
                </p>
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                gpuDiag?.vulkan.supported
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-amber-500/20 text-amber-200"
              }`}
            >
              {gpuDiag?.vulkan.supported ? "Vulkan detectado (vulkan-1.dll)" : "Sin Vulkan DLL"}
            </span>
          </div>

          {gpuMsg && (
            <div
              className={`rounded-xl border px-3 py-2 text-xs ${
                gpuMsg.ok
                  ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-100"
                  : "border-rose-400/35 bg-rose-500/15 text-rose-100"
              }`}
            >
              {gpuMsg.text}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 text-xs lg:grid-cols-3">
            <div className="flex flex-col justify-between gap-2 rounded-2xl border border-white/10 bg-black/30 p-3.5">
              <div>
                <div className="font-semibold text-white">GPU de alto rendimiento</div>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Desactivada por defecto: solo si activas este ajuste, escribe <code>GpuPreference=2;</code> en <code>HKCU\Software\Microsoft\DirectX\UserGpuPreferences</code> para el launcher y Java. Al apagarlo, se elimina la preferencia del launcher del Registro.
                </p>
                <div className="mt-1.5 font-mono text-[10px] text-sky-200">
                  Estado actual: {gpuDiag?.launcherGpuPref ?? "Por defecto de Windows"}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(configDraft.gpuHighPerf)}
                disabled={gpuBusy}
                onClick={() => void handleToggleHighPerfGpu()}
                className="flex cursor-pointer items-center justify-between rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-left text-[11px] text-slate-100 hover:border-violet-400/40 disabled:opacity-50"
              >
                <span>{configDraft.gpuHighPerf ? "Activada (GPU dedicada)" : "Desactivada"}</span>
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-all ${
                    configDraft.gpuHighPerf
                      ? "border-violet-300/50 bg-gradient-to-r from-violet-600 to-indigo-500"
                      : "border-white/15 bg-white/10"
                  }`}
                >
                  <span
                    className={`h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                      configDraft.gpuHighPerf ? "translate-x-4" : "translate-x-0.5"
                    }`}
                  />
                </span>
              </button>
            </div>

            <div className="flex flex-col justify-between gap-2 rounded-2xl border border-white/10 bg-black/30 p-3.5">
              <div>
                <div className="font-semibold text-white">Prioridad alta de proceso Java</div>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Inicia Minecraft con <code>HIGH_PRIORITY_CLASS</code> (<code>0x80</code>) en Windows para reducir micro-tirones con apps en segundo plano.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(configDraft.highProcessPriority)}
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
                className="flex cursor-pointer items-center justify-between rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-left text-[11px] text-slate-100 hover:border-violet-400/40"
              >
                <span>{configDraft.highProcessPriority ? "Prioridad Alta (High)" : "Prioridad Normal"}</span>
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-all ${
                    configDraft.highProcessPriority
                      ? "border-violet-300/50 bg-gradient-to-r from-violet-600 to-indigo-500"
                      : "border-white/15 bg-white/10"
                  }`}
                >
                  <span
                    className={`h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                      configDraft.highProcessPriority ? "translate-x-4" : "translate-x-0.5"
                    }`}
                  />
                </span>
              </button>
            </div>

            <div className="flex flex-col justify-between gap-2 rounded-2xl border border-white/10 bg-black/30 p-3.5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white">Compatibilidad Mesa3D</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      configDraft.gpuCompatMode
                        ? "border border-amber-400/35 bg-amber-500/20 text-amber-200"
                        : "bg-white/10 text-slate-300"
                    }`}
                  >
                    {configDraft.gpuCompatMode
                      ? `Activo · ${gpuDiag?.mesa3d.installed ? "Instalado" : "Sin DLL"}`
                      : gpuDiag?.mesa3d.installed
                        ? "Desactivado · Instalado"
                        : "No descargado"}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Avanzado: solo para GPUs con errores OpenGL. Descarga <code>pal1000/mesa-dist-win</code> (~56 MB) únicamente al pulsar el botón.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={configDraft.mesaDriver === "llvmpipe" ? "llvmpipe" : "d3d12"}
                  onChange={(e) => {
                    const nextCfg = { ...configDraft, mesaDriver: e.target.value };
                    setConfigDraft(nextCfg);
                    void updateLauncherConfig(nextCfg)
                      .then(() => onRefreshBootstrap())
                      .catch(() => {});
                  }}
                  className="rounded-lg border border-white/10 bg-black/45 px-2.5 py-1.5 text-[11px] text-white"
                >
                  <option value="d3d12" className="bg-[#0b0d1d]">d3d12 (DirectX 12)</option>
                  <option value="llvmpipe" className="bg-[#0b0d1d]">llvmpipe (CPU)</option>
                </select>
                <button
                  type="button"
                  disabled={gpuBusy}
                  onClick={() => void handleDownloadMesa3d()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/30 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {gpuDiag?.mesa3d.installed ? "Actualizar Mesa3D" : "Descargar Mesa3D"}
                </button>
                {configDraft.gpuCompatMode && (
                  <button
                    type="button"
                    disabled={gpuBusy}
                    onClick={() => void handleDisableMesa3d(false)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-slate-100 hover:bg-white/15 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Desactivar
                  </button>
                )}
                {gpuDiag?.mesa3d.installed && (
                  <button
                    type="button"
                    disabled={gpuBusy}
                    onClick={() => void handleDisableMesa3d(true)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-400/35 bg-rose-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/30 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Desinstalar
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Diagnóstico del sistema (movido desde Inicio) */}
        <section className="galaxy-glass flex flex-col gap-3 rounded-3xl p-5 lg:col-span-12">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/15">
                <FolderCheck className="h-4 w-4 text-emerald-300" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-white">Diagnóstico del sistema</h2>
                <p className="text-[11px] text-slate-400">
                  Estado del entorno sandbox, runtime Java, Discord RPC y compilación
                </p>
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                bootstrap.sandboxExists
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-amber-500/20 text-amber-200"
              }`}
            >
              {bootstrap.sandboxExists ? "Sandbox conectado" : "Sin carpeta sandbox"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-black/30 p-3.5">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                <FolderCheck className="h-3.5 w-3.5 text-emerald-300" />
                <span>Entorno Sandbox</span>
              </div>
              <p className="truncate font-mono text-[11px] text-white" title={bootstrap.sandboxMcDir}>
                {bootstrap.sandboxMcDir}
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-black/30 p-3.5">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                <Cpu className="h-3.5 w-3.5 text-sky-300" />
                <span>Java detectado</span>
              </div>
              <p className="font-semibold text-white">
                {primaryJava
                  ? `Java ${primaryJava.majorVersion} (${primaryJava.versionString})`
                  : "No detectado"}
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-black/30 p-3.5">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                <Gamepad2 className="h-3.5 w-3.5 text-indigo-300" />
                <span>Discord RPC</span>
              </div>
              <p className={bootstrap.discordRpc.connected ? "font-semibold text-emerald-300" : "font-semibold text-slate-300"}>
                {bootstrap.discordRpc.enabled
                  ? bootstrap.discordRpc.connected
                    ? "Conectado"
                    : "En espera"
                  : "Desactivado"}
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-black/30 p-3.5">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                <Shield className="h-3.5 w-3.5 text-violet-300" />
                <span>Build {bootstrap.buildMode === "development" ? "Dev" : "Release"}</span>
              </div>
              <p
                className={
                  bootstrap.accounts.hasVerifiedMicrosoftOwnership
                    ? "font-semibold text-emerald-300"
                    : "font-semibold text-violet-200"
                }
              >
                {bootstrap.accounts.hasVerifiedMicrosoftOwnership
                  ? "MC Verificado"
                  : "Selector 3 modos activo"}
              </p>
            </div>
          </div>

          {/* Gestión de Java por instancia + Descarga Adoptium Temurin */}
          <div className="mt-1 space-y-3 rounded-2xl border border-white/10 bg-black/25 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">Gestión de Java por instancia</h3>
                <p className="text-[11px] text-slate-400">
                  Elige manualmente qué instalación usar en <code>instance.json</code> o descarga Adoptium Temurin (SHA-256 verificado) en una carpeta propia del launcher.
                </p>
              </div>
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
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-semibold transition ${
                        installed
                          ? "cursor-default border-emerald-400/30 bg-emerald-500/15 text-emerald-200"
                          : "cursor-pointer border-amber-400/40 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25 disabled:opacity-50"
                      }`}
                    >
                      {isBusy ? (
                        <RefreshCw className="h-3 w-3 animate-spin" />
                      ) : installed ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <Download className="h-3 w-3" />
                      )}
                      {installed ? `Java ${maj} ✓` : `Descargar Java ${maj}`}
                    </button>
                  );
                })}
              </div>
            </div>

            {javaDownloadingMajor !== null && javaDownloadProgress && (
              <div className="space-y-1 rounded-xl border border-sky-400/30 bg-sky-500/10 p-2.5">
                <div className="flex items-center justify-between text-[11px] text-sky-100">
                  <span>{javaDownloadProgress.message}</span>
                  <span className="font-mono">{Math.round(javaDownloadProgress.percent)}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 transition-all"
                    style={{ width: `${Math.max(3, Math.min(100, javaDownloadProgress.percent))}%` }}
                  />
                </div>
              </div>
            )}

            {javaDownloadError && (
              <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-[11px] text-rose-100">
                {javaDownloadError}
              </div>
            )}

            {activeJavaInstance ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-300">
                    Instancia (requiere <strong>Java {reqMajor}</strong>)
                  </span>
                  <select
                    value={activeJavaInstance.folderName}
                    onChange={(e) => {
                      setJavaInstanceFolder(e.target.value);
                      setJavaFeedback(null);
                    }}
                    className="w-full cursor-pointer rounded-xl border border-white/10 bg-black/45 px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none"
                  >
                    {bootstrap.instances.map((inst) => (
                      <option key={inst.folderName} value={inst.folderName} className="bg-[#0b0d1d]">
                        {inst.name} ({inst.mcVersion} · Java {inst.requiredJavaMajor})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-300">Runtime Java para esta instancia</span>
                  <select
                    disabled={savingJava}
                    value={activeJavaInstance.javaPath ?? ""}
                    onChange={(e) => void handleSaveInstanceJava(e.target.value)}
                    className="w-full cursor-pointer rounded-xl border border-white/10 bg-black/45 px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none disabled:opacity-60"
                  >
                    <option value="" className="bg-[#0b0d1d]">
                      Automático (recomendado: Java {reqMajor})
                    </option>
                    {bootstrap.detectedJavas.map((rt) => (
                      <option key={rt.consolePath} value={rt.consolePath} className="bg-[#0b0d1d]">
                        Java {rt.majorVersion} · {rt.vendor} {rt.versionString} ({rt.arch} · {formatJavaSourceLabel(rt.source)})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">
                No hay instancias en el sandbox todavía.
              </p>
            )}

            {activeJavaInstance && !reqMajorSatisfied && !activeJavaInstance.javaPath && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-100">
                <span>
                  No se detectó Java compatible para <strong>{activeJavaInstance.name}</strong> (requiere Java {reqMajor}).
                </span>
                {onDownloadJava && [8, 17, 21, 25].includes(reqMajor) && (
                  <button
                    type="button"
                    disabled={javaDownloadingMajor !== null}
                    onClick={() => void onDownloadJava(reqMajor)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-amber-500 px-3 py-1 font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
                  >
                    <Download className="h-3 w-3" />
                    Descargar Java {reqMajor}
                  </button>
                )}
              </div>
            )}

            {javaFeedback && (
              <div
                className={`rounded-xl border px-3 py-2 text-[11px] ${
                  javaFeedback.ok
                    ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-100"
                    : "border-rose-400/35 bg-rose-500/15 text-rose-100"
                }`}
              >
                {javaFeedback.text}
              </div>
            )}

            <div className="space-y-1.5 border-t border-white/10 pt-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Instalaciones detectadas ({bootstrap.detectedJavas.length})
              </div>
              {bootstrap.detectedJavas.length === 0 ? (
                <p className="text-[11px] text-slate-400">Ningún Java detectado.</p>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
                  {bootstrap.detectedJavas.map((rt) => (
                    <div
                      key={rt.consolePath}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-[11px]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-white">
                          Java {rt.majorVersion}{" "}
                          <span className="font-normal text-slate-300">
                            · {rt.vendor} ({rt.versionString})
                          </span>
                        </div>
                        <div className="truncate font-mono text-[10px] text-slate-400" title={rt.consolePath}>
                          {rt.consolePath}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                          rt.source === "managed-adoptium"
                            ? "bg-violet-500/25 text-violet-200"
                            : "bg-white/10 text-slate-300"
                        }`}
                      >
                        {formatJavaSourceLabel(rt.source)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Comunidad y soporte */}
        <section className="galaxy-glass flex flex-col gap-3 rounded-3xl p-5 lg:col-span-6">
          <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-400/35 bg-violet-500/15">
              <MessageSquare className="h-4 w-4 text-violet-200" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">Comunidad y soporte</h2>
              <p className="text-[11px] text-slate-400">
                Reporta fallos, consulta el aviso legal o revisa cómo tratamos tus datos
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => void openExternalUrl(GITHUB_ISSUES_URL)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 py-2 font-semibold text-rose-100 transition hover:bg-rose-500/25"
            >
              <Bug className="h-3.5 w-3.5" />
              <span>Reportar un problema</span>
              <ExternalLink className="h-3 w-3 opacity-80" />
            </button>

            {DISCORD_INVITE_URL && (
              <button
                type="button"
                onClick={() => void openExternalUrl(DISCORD_INVITE_URL!)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-400/35 bg-indigo-500/20 px-3.5 py-2 font-semibold text-indigo-100 transition hover:bg-indigo-500/30"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Discord</span>
                <ExternalLink className="h-3 w-3 opacity-80" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setLegalModal({ open: true, tab: "terms" })}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3.5 py-2 font-semibold text-slate-100 transition hover:border-violet-400/40 hover:bg-white/12"
            >
              <FileText className="h-3.5 w-3.5 text-violet-300" />
              <span>Términos de Servicio</span>
            </button>

            <button
              type="button"
              onClick={() => setLegalModal({ open: true, tab: "privacy" })}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3.5 py-2 font-semibold text-slate-100 transition hover:border-emerald-400/40 hover:bg-white/12"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
              <span>Política de Privacidad</span>
            </button>
          </div>

          {!DISCORD_INVITE_URL && (
            <p className="text-[11px] text-slate-400">
              Servidor oficial de Discord próximamente (botón oculto hasta configurar una invitación válida).
            </p>
          )}
        </section>

        {/* Registro de cambios (Changelog) */}
        <section className="galaxy-glass flex flex-col gap-3 rounded-3xl p-5 lg:col-span-6">
          <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/35 bg-sky-500/15">
              <History className="h-4 w-4 text-sky-300" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">Registro de cambios</h2>
              <p className="text-[11px] text-slate-400">
                Leído directamente desde <code>CHANGELOG.md</code>
              </p>
            </div>
          </div>

          <div className="galaxy-scrollbar max-h-[210px] space-y-3 overflow-y-auto pr-1 text-xs">
            {CHANGELOG_RELEASES.map((rel) => (
              <div key={rel.heading} className="rounded-2xl border border-white/10 bg-black/25 p-3">
                <div className="mb-1.5 font-bold text-white">{rel.heading}</div>
                <ul className="list-disc space-y-1 pl-4 text-[11px] text-slate-300">
                  {rel.items.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* Pie de Ajustes con versión real y aviso legal */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-1 pt-3 text-[11px] text-slate-400/90 lg:col-span-12">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-slate-300">Nebula Launcher v{bootstrap.appVersion}</span>
            <span className="text-slate-600">·</span>
            <span>No es un producto oficial de Minecraft. No está aprobado ni asociado con Mojang ni Microsoft.</span>
            <button
              type="button"
              onClick={() => void openExternalUrl(MINECRAFT_OFFICIAL_URL)}
              className="inline-flex cursor-pointer items-center gap-0.5 text-slate-300 underline decoration-white/30 hover:text-white"
            >
              minecraft.net
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setLegalModal({ open: true, tab: "terms" })}
              className="cursor-pointer text-slate-300 underline decoration-white/25 hover:text-white"
            >
              Términos
            </button>
            <button
              type="button"
              onClick={() => setLegalModal({ open: true, tab: "privacy" })}
              className="cursor-pointer text-slate-300 underline decoration-white/25 hover:text-white"
            >
              Privacidad
            </button>
            <span className="font-mono text-[10px] text-slate-500">
              {bootstrap.buildMode}
            </span>
          </div>
        </footer>
      </div>

      <LegalModal
        open={legalModal.open}
        tab={legalModal.tab}
        onChangeTab={(tab) => setLegalModal((prev) => ({ ...prev, tab }))}
        onClose={() => setLegalModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
};
