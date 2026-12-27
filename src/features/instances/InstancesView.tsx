import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileArchive,
  FolderOpen,
  FolderPlus,
  Globe,
  Layers,
  Package,
  Play,
  RefreshCw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { WorldsOptionsModal } from "./WorldsOptionsModal";
import {
  checkVersionJava,
  createVanillaInstance,
  deleteInstance,
  deleteInstanceMod,
  deleteQuarantinedMod,
  detectJavas,
  detectRenderModConflicts,
  exportInstanceZip,
  fetchLoaderVersions,
  fetchVanillaVersions,
  generateShareCode,
  installFabricFpsBoost,
  installLoaderInstance,
  listInstanceMods,
  listQuarantinedMods,
  openInstanceFolder,
  quarantineInstanceMod,
  restoreQuarantinedMod,
  toggleInstanceMod,
  updateInstanceAppearance,
  type AppBootstrap,
  type InstalledModEntry,
  type JavaCompatibilityReport,
  type JavaRuntime,
  type LoaderVersionOption,
  type RemoteVersionSummary,
  type RenderModConflict,
  type SandboxInstance,
  type ShareCodeResult,
  type SupportedLoader,
  type VersionManifestOverview,
} from "../../lib/tauri";

interface InstancesViewProps {
  bootstrap: AppBootstrap;
  selectedInstanceFolder: string | null;
  onSelectInstance: (folderName: string) => void;
  onRefreshBootstrap: () => Promise<void>;
  onLaunchGame: (
    versionId: string,
    instanceFolder: string | null,
    connectServer?: string | null
  ) => Promise<void>;
  onStopGame: () => Promise<void>;
  isGameRunning: boolean;
  isPreparing: boolean;
  canLaunchNow: boolean;
  versionPanoramas?: Record<string, string>;
}

export const InstancesView: React.FC<InstancesViewProps> = ({
  bootstrap,
  selectedInstanceFolder,
  onSelectInstance,
  onRefreshBootstrap,
  onLaunchGame,
  onStopGame,
  isGameRunning,
  isPreparing,
  canLaunchNow,
  versionPanoramas = {},
}) => {
  const [subTab, setSubTab] = useState<"instances" | "versions" | "java">("instances");
  const [manifest, setManifest] = useState<VersionManifestOverview | null>(null);
  const [loadingManifest, setLoadingManifest] = useState(false);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [searchVersion, setSearchVersion] = useState("");
  const [selectedVersionId, setSelectedVersionId] = useState<string>("1.21.1");
  const [selectedLoader, setSelectedLoader] = useState<SupportedLoader>("vanilla");
  const [loaderOptions, setLoaderOptions] = useState<LoaderVersionOption[]>([]);
  const [selectedLoaderVer, setSelectedLoaderVer] = useState<string>("");
  const [includeFabricOptPack, setIncludeFabricOptPack] = useState<boolean>(true);
  const [loadingLoaders, setLoadingLoaders] = useState(false);
  const [loaderError, setLoaderError] = useState<string | null>(null);
  const [instanceNameDraft, setInstanceNameDraft] = useState<string>("");
  const [instanceDescDraft, setInstanceDescDraft] = useState<string>("");
  const [instanceBannerDraft, setInstanceBannerDraft] = useState<string>("");
  const [instanceIconDraft, setInstanceIconDraft] = useState<string>("");
  const [javaReport, setJavaReport] = useState<JavaCompatibilityReport | null>(null);
  const [javas, setJavas] = useState<JavaRuntime[]>(bootstrap.detectedJavas);
  const [creatingInstance, setCreatingInstance] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [managedInstance, setManagedInstance] = useState<SandboxInstance | null>(null);
  const [manageTab, setManageTab] = useState<"mods" | "quarantine" | "appearance">("mods");
  const [worldsInstance, setWorldsInstance] = useState<SandboxInstance | null>(null);
  const [modsList, setModsList] = useState<InstalledModEntry[]>([]);
  const [quarantinedList, setQuarantinedList] = useState<InstalledModEntry[]>([]);
  const [renderConflicts, setRenderConflicts] = useState<RenderModConflict[]>([]);
  const [confirmDeleteQuarantined, setConfirmDeleteQuarantined] = useState<string | null>(null);
  const [editDescDraft, setEditDescDraft] = useState("");
  const [editBannerDraft, setEditBannerDraft] = useState("");
  const [editIconDraft, setEditIconDraft] = useState("");
  const [loadingMods, setLoadingMods] = useState(false);
  const [shareResult, setShareResult] = useState<ShareCodeResult | null>(null);
  const [busyManage, setBusyManage] = useState(false);
  const [manageMsg, setManageMsg] = useState<string | null>(null);

  const readImageFileAsDataUrl = (file: File | undefined, cb: (dataUrl: string) => void) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") cb(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const refreshManagedMods = async (folderName: string) => {
    const [active, q, conflicts] = await Promise.all([
      listInstanceMods(folderName),
      listQuarantinedMods(folderName),
      detectRenderModConflicts(folderName).catch(() => []),
    ]);
    setModsList(active);
    setQuarantinedList(q);
    setRenderConflicts(conflicts);
  };

  const openManageModal = async (inst: SandboxInstance) => {
    setManagedInstance(inst);
    setManageTab("mods");
    setShareResult(null);
    setManageMsg(null);
    setConfirmDeleteQuarantined(null);
    setEditDescDraft(inst.description ?? "");
    setEditBannerDraft("");
    setEditIconDraft("");
    setLoadingMods(true);
    try {
      await refreshManagedMods(inst.folderName);
    } catch (err) {
      setManageMsg(err instanceof Error ? err.message : String(err));
      setModsList([]);
      setQuarantinedList([]);
    } finally {
      setLoadingMods(false);
    }
  };

  const handleToggleMod = async (mod: InstalledModEntry) => {
    if (!managedInstance) return;
    try {
      await toggleInstanceMod(managedInstance.folderName, mod.filename);
      await refreshManagedMods(managedInstance.folderName);
    } catch (err) {
      setManageMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleQuarantineMod = async (mod: InstalledModEntry) => {
    if (!managedInstance) return;
    try {
      await quarantineInstanceMod(managedInstance.folderName, mod.filename);
      await refreshManagedMods(managedInstance.folderName);
      setManageMsg(`"${mod.filename}" movido a mods/.quarantine/.`);
    } catch (err) {
      setManageMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRestoreQuarantined = async (mod: InstalledModEntry) => {
    if (!managedInstance) return;
    try {
      await restoreQuarantinedMod(managedInstance.folderName, mod.filename);
      await refreshManagedMods(managedInstance.folderName);
      setManageMsg(`"${mod.filename}" restaurado a mods/.`);
    } catch (err) {
      setManageMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteQuarantinedPermanent = async (mod: InstalledModEntry) => {
    if (!managedInstance) return;
    try {
      await deleteQuarantinedMod(managedInstance.folderName, mod.filename);
      setConfirmDeleteQuarantined(null);
      await refreshManagedMods(managedInstance.folderName);
      setManageMsg(`"${mod.filename}" eliminado definitivamente de cuarentena.`);
    } catch (err) {
      setManageMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteMod = async (mod: InstalledModEntry) => {
    if (!managedInstance) return;
    try {
      await deleteInstanceMod(managedInstance.folderName, mod.filename);
      await refreshManagedMods(managedInstance.folderName);
      setManageMsg(`"${mod.filename}" eliminado.`);
    } catch (err) {
      setManageMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleInstallFpsBoost = async () => {
    if (!managedInstance) return;
    setBusyManage(true);
    setManageMsg(null);
    try {
      const report = await installFabricFpsBoost(managedInstance.folderName);
      await refreshManagedMods(managedInstance.folderName);
      const parts = [
        `Instalados: ${report.installed.length}`,
        report.skipped.length > 0 ? `ya estaban: ${report.skipped.length}` : null,
        report.warnings.length > 0 ? `avisos: ${report.warnings.join(" | ")}` : null,
      ].filter(Boolean);
      setManageMsg(`Pack FPS Boost aplicado (${parts.join(" · ")}).`);
    } catch (err) {
      setManageMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyManage(false);
    }
  };

  const handleSaveAppearance = async (overrideBanner?: string, overrideIcon?: string) => {
    if (!managedInstance) return;
    setBusyManage(true);
    setManageMsg(null);
    try {
      const updated = await updateInstanceAppearance({
        instanceFolder: managedInstance.folderName,
        description: editDescDraft,
        bannerInput: overrideBanner ?? (editBannerDraft.trim() || null),
        iconInput: overrideIcon ?? (editIconDraft.trim() || null),
      });
      setManagedInstance(updated);
      setEditBannerDraft("");
      setEditIconDraft("");
      await onRefreshBootstrap();
      setManageMsg("Apariencia actualizada en instance.json.");
    } catch (err) {
      setManageMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyManage(false);
    }
  };

  const handleExportZip = async () => {
    if (!managedInstance) return;
    setBusyManage(true);
    setManageMsg(null);
    try {
      const res = await exportInstanceZip(managedInstance.folderName);
      setManageMsg(
        `ZIP portable exportado (${res.entriesCount} archivos, ${(res.sizeBytes / 1024).toFixed(1)} KB): ${res.outputPath}`
      );
    } catch (err) {
      setManageMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyManage(false);
    }
  };

  const handleGenerateShare = async () => {
    if (!managedInstance) return;
    setBusyManage(true);
    setManageMsg(null);
    try {
      const res = await generateShareCode(managedInstance.folderName);
      setShareResult(res);
      setManageMsg(
        `Share Code generado (${res.source}): ${res.onlineMods} mods online, ${res.embeddedMods} incrustados, ${res.configFiles} configs.`
      );
    } catch (err) {
      setManageMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyManage(false);
    }
  };

  const handleDeleteManagedInstance = async () => {
    if (!managedInstance) return;
    setBusyManage(true);
    try {
      await deleteInstance(managedInstance.folderName);
      setManagedInstance(null);
      await onRefreshBootstrap();
      setFeedback(`Instancia "${managedInstance.name}" eliminada del sandbox.`);
    } catch (err) {
      setManageMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyManage(false);
    }
  };

  useEffect(() => {
    setJavas(bootstrap.detectedJavas);
  }, [bootstrap.detectedJavas]);

  const loadManifest = async (forceRefresh = false) => {
    setLoadingManifest(true);
    setManifestError(null);
    try {
      const data = await fetchVanillaVersions(forceRefresh);
      setManifest(data);
    } catch (err) {
      setManifestError(
        err instanceof Error ? err.message : "No se pudo consultar version_manifest_v2."
      );
    } finally {
      setLoadingManifest(false);
    }
  };

  useEffect(() => {
    if (subTab === "versions" && !manifest) {
      void loadManifest(false);
    }
  }, [subTab, manifest]);

  useEffect(() => {
    if (subTab !== "versions" || selectedLoader === "vanilla") {
      setLoaderOptions([]);
      setSelectedLoaderVer("");
      setLoaderError(null);
      return;
    }

    let cancelled = false;
    setLoadingLoaders(true);
    setLoaderError(null);
    void fetchLoaderVersions(selectedLoader, selectedVersionId)
      .then((opts) => {
        if (cancelled) return;
        setLoaderOptions(opts);
        const preferred = opts.find((o) => o.stable) ?? opts[0];
        setSelectedLoaderVer(preferred?.version ?? "");
      })
      .catch((err) => {
        if (cancelled) return;
        setLoaderOptions([]);
        setSelectedLoaderVer("");
        setLoaderError(
          err instanceof Error ? err.message : `Error cargando versiones de ${selectedLoader}.`
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingLoaders(false);
      });

    return () => {
      cancelled = true;
    };
  }, [subTab, selectedLoader, selectedVersionId]);

  const selectedLocalMeta = useMemo(
    () => bootstrap.localVersions.find((v) => v.id === selectedVersionId),
    [bootstrap.localVersions, selectedVersionId]
  );

  useEffect(() => {
    const reqMajor = selectedLocalMeta?.javaMajorVersion ?? 21;
    void checkVersionJava(reqMajor)
      .then(setJavaReport)
      .catch(() => setJavaReport(null));
  }, [selectedVersionId, selectedLocalMeta, javas.length]);

  const filteredRemoteVersions = useMemo<RemoteVersionSummary[]>(() => {
    const list = manifest?.versions ?? [];
    const q = searchVersion.trim().toLowerCase();
    return list
      .filter((v) => {
        if (!showSnapshots && v.versionType !== "release") return false;
        if (q && !v.id.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(0, 80);
  }, [manifest, showSnapshots, searchVersion]);

  const handleCreateInstance = async () => {
    setCreatingInstance(true);
    setFeedback(null);
    try {
      let created: SandboxInstance;
      const customName = instanceNameDraft.trim() || null;
      if (selectedLoader === "vanilla") {
        created = await createVanillaInstance(selectedVersionId, customName);
      } else {
        created = await installLoaderInstance({
          loader: selectedLoader,
          mcVersion: selectedVersionId,
          loaderVersion: selectedLoaderVer || null,
          instanceName: customName,
          includeFabricOptimizationPack: selectedLoader === "fabric" ? includeFabricOptPack : false,
        });
      }
      if (instanceDescDraft.trim() || instanceBannerDraft.trim() || instanceIconDraft.trim()) {
        created = await updateInstanceAppearance({
          instanceFolder: created.folderName,
          description: instanceDescDraft.trim() || null,
          bannerInput: instanceBannerDraft.trim() || null,
          iconInput: instanceIconDraft.trim() || null,
        });
      }
      await onRefreshBootstrap();
      onSelectInstance(created.folderName);
      setInstanceNameDraft("");
      setInstanceDescDraft("");
      setInstanceBannerDraft("");
      setInstanceIconDraft("");
      setFeedback(
        `Instancia "${created.name}" (${created.loader} ${created.mcVersion}) lista en ${bootstrap.sandboxMcDir}/instances/${created.folderName}`
      );
      setSubTab("instances");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "No se pudo crear la instancia.");
    } finally {
      setCreatingInstance(false);
    }
  };

  const handleRescanJavas = async () => {
    const detected = await detectJavas();
    setJavas(detected);
    await onRefreshBootstrap();
  };

  const loaderBadgeClass = (inst: SandboxInstance) => {
    if (inst.isVanilla) {
      return "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30";
    }
    if (inst.loader.toLowerCase() === "fabric") {
      return "bg-sky-500/20 text-sky-200 border border-sky-400/30";
    }
    if (inst.loader.toLowerCase() === "quilt") {
      return "bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-400/30";
    }
    return "bg-amber-500/15 text-amber-200 border border-amber-400/25";
  };

  return (
    <div className="relative z-10 flex flex-1 flex-col overflow-hidden px-6 pb-6 pt-3">
      <div className="galaxy-glass flex flex-1 flex-col overflow-hidden rounded-3xl p-5 shadow-2xl">
        {/* Cabecera */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <div>
            <h1 className="text-lg font-bold text-white">
              Instancias, Loaders (Vanilla / Fabric / Quilt / Forge / NeoForge / OptiFine) y Java
            </h1>
            <p className="font-mono text-[11px] text-slate-400">
              {bootstrap.sandboxMcDir} · {bootstrap.instances.length} instancias ·{" "}
              {bootstrap.localVersions.length} perfiles en disco
            </p>
          </div>

          <div className="flex items-center gap-1.5 rounded-2xl border border-white/10 bg-black/30 p-1 text-xs">
            <button
              type="button"
              onClick={() => setSubTab("instances")}
              className={`cursor-pointer rounded-xl px-3 py-1.5 font-medium transition ${
                subTab === "instances"
                  ? "bg-violet-500/35 text-white"
                  : "text-slate-300/80 hover:text-white"
              }`}
            >
              Instancias ({bootstrap.instances.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("versions")}
              className={`cursor-pointer rounded-xl px-3 py-1.5 font-medium transition ${
                subTab === "versions"
                  ? "bg-violet-500/35 text-white"
                  : "text-slate-300/80 hover:text-white"
              }`}
            >
              Crear / Versiones
            </button>
            <button
              type="button"
              onClick={() => setSubTab("java")}
              className={`cursor-pointer rounded-xl px-3 py-1.5 font-medium transition ${
                subTab === "java"
                  ? "bg-violet-500/35 text-white"
                  : "text-slate-300/80 hover:text-white"
              }`}
            >
              Java ({javas.length})
            </button>
          </div>
        </div>

        {feedback && (
          <div className="mb-3 rounded-xl border border-violet-400/30 bg-violet-500/15 px-3.5 py-2 text-xs text-violet-100">
            {feedback}
          </div>
        )}

        {/* TAB 1: INSTANCIAS EN SANDBOX */}
        {subTab === "instances" && (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-300/85">
                Loaders <strong>Vanilla, Fabric, Quilt, Forge, NeoForge y OptiFine</strong> (aislados en sandbox), gestión de mods, exportación <code>.zip</code> y Share Codes.
              </p>
              <button
                type="button"
                onClick={() => setSubTab("versions")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-violet-600/85 px-3.5 py-2 text-xs font-semibold text-white transition-all duration-200 ease-out hover:scale-[1.02] hover:bg-violet-500 hover:shadow-[0_0_22px_rgba(139,92,246,0.45)] active:scale-[0.98]"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Nueva instancia / Loader</span>
              </button>
            </div>

            <div className="galaxy-scrollbar grid flex-1 auto-rows-min grid-cols-1 gap-3 overflow-y-auto pr-1 pt-1 md:grid-cols-2 lg:grid-cols-3">
              {bootstrap.instances.map((inst, idx) => {
                const selected = inst.folderName === selectedInstanceFolder;
                const fallbackBg = `/wallpapers/${inst.bannerWallpaper}`;
                const cardBg =
                  inst.customBannerUrl ||
                  versionPanoramas[inst.mcVersion] ||
                  fallbackBg;
                return (
                  <div
                    key={inst.folderName}
                    onClick={() => onSelectInstance(inst.folderName)}
                    style={{ animationDelay: `${Math.min(idx, 10) * 35}ms` }}
                    className={`nebula-card-enter group relative flex min-h-[154px] cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border p-4 transition-all duration-200 ease-out hover:-translate-y-1 hover:shadow-[0_12px_30px_rgba(139,92,246,0.28)] ${
                      selected
                        ? "border-violet-400 shadow-[0_0_24px_rgba(139,92,246,0.34)] hover:shadow-[0_12px_32px_rgba(139,92,246,0.48)]"
                        : "border-white/15 hover:border-violet-300/45"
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
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          "linear-gradient(180deg, rgba(6,8,20,0.34) 0%, rgba(6,8,20,0.74) 55%, rgba(5,6,17,0.95) 100%)",
                      }}
                    />

                    <div className="relative">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase backdrop-blur-sm ${loaderBadgeClass(inst)}`}
                        >
                          {inst.isSupportedPhase1
                            ? inst.loaderVersion
                              ? `${inst.loader} ${inst.loaderVersion}`
                              : inst.loader
                            : inst.loader}
                        </span>
                        <span className="font-mono text-xs text-slate-200 drop-shadow">
                          {inst.mcVersion}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {inst.customIconUrl && (
                          <img
                            src={inst.customIconUrl}
                            alt=""
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                            className="h-7 w-7 shrink-0 rounded-lg border border-white/20 object-cover"
                          />
                        )}
                        <h3 className="truncate text-base font-bold text-white drop-shadow">
                          {inst.name}
                        </h3>
                      </div>
                      <p className="truncate font-mono text-[11px] text-slate-300/85">
                        instances/{inst.folderName}
                      </p>
                      {inst.description && (
                        <p className="mt-0.5 truncate text-[10px] text-slate-300/80">
                          {inst.description}
                        </p>
                      )}
                    </div>

                    <div className="relative mt-4 flex items-center justify-between gap-2 border-t border-white/15 pt-3">
                      <span className="shrink-0 whitespace-nowrap text-[11px] text-slate-300">
                        {inst.playtimeMinutes} min jugados
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          title="Abrir carpeta de la instancia"
                          aria-label={`Abrir carpeta de ${inst.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void openInstanceFolder(inst.folderName, "instance").catch((err) =>
                              setFeedback(err instanceof Error ? err.message : String(err))
                            );
                          }}
                          className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/8 p-1.5 text-slate-200 transition-all duration-200 ease-out hover:scale-[1.03] hover:border-violet-400/45 hover:bg-white/15 active:scale-[0.97]"
                        >
                          <FolderOpen className="h-3.5 w-3.5 text-amber-200" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setWorldsInstance(inst);
                          }}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/8 px-2.5 py-1.5 text-[11px] font-medium text-slate-100 transition-all duration-200 ease-out hover:scale-[1.03] hover:border-sky-400/45 hover:bg-white/15 active:scale-[0.97]"
                        >
                          <Globe className="h-3 w-3 text-sky-300" />
                          Mundos
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void openManageModal(inst);
                          }}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/8 px-2.5 py-1.5 text-[11px] font-medium text-slate-100 transition-all duration-200 ease-out hover:scale-[1.03] hover:border-violet-400/45 hover:bg-white/15 active:scale-[0.97]"
                        >
                          <Package className="h-3 w-3 text-violet-300" />
                          Mods
                        </button>
                        {inst.isSupportedPhase1 ? (
                          isGameRunning ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onStopGame();
                              }}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-rose-600/85 px-3 py-1.5 text-xs font-semibold text-white transition-all duration-200 ease-out hover:scale-[1.03] hover:bg-rose-500 hover:shadow-[0_0_16px_rgba(225,29,72,0.5)] active:scale-[0.97]"
                            >
                              <Square className="h-3 w-3 fill-white" />
                              Detener
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={!canLaunchNow || isPreparing}
                              onClick={(e) => {
                                e.stopPropagation();
                                void onLaunchGame(inst.mcVersion, inst.folderName);
                              }}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white transition-all duration-200 ease-out hover:scale-[1.03] hover:bg-violet-500 hover:shadow-[0_0_16px_rgba(139,92,246,0.5)] active:scale-[0.97] disabled:opacity-50 disabled:hover:scale-100"
                            >
                              <Play className="h-3 w-3 fill-white" />
                              Jugar
                            </button>
                          )
                        ) : (
                          <span className="text-[11px] text-amber-200/80">
                            No soportado
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: VERSIONES + INSTALADOR FABRIC / QUILT */}
        {subTab === "versions" && (
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Izquierda: Locales + Remotas */}
            <div className="flex min-h-0 flex-col lg:col-span-8">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchVersion}
                    onChange={(e) => setSearchVersion(e.target.value)}
                    placeholder="Buscar versión (ej. 1.21.1, 1.21.11, 1.20.1)..."
                    className="w-full rounded-xl border border-white/10 bg-black/35 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-400/50 focus:outline-none"
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={showSnapshots}
                    onChange={(e) => setShowSnapshots(e.target.checked)}
                    className="galaxy-checkbox"
                  />
                  Snapshots
                </label>
                <button
                  type="button"
                  onClick={() => void loadManifest(true)}
                  disabled={loadingManifest}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-200 transition hover:bg-white/10"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingManifest ? "animate-spin" : ""}`} />
                  {manifest?.source === "remote" ? "Manifest OK" : "Actualizar v2"}
                </button>
              </div>

              {manifestError && (
                <div className="mb-2 rounded-xl border border-amber-400/30 bg-amber-500/15 px-3 py-2 text-xs text-amber-100">
                  {manifestError} (mostrando versiones detectadas localmente en sandbox)
                </div>
              )}

              <div className="galaxy-scrollbar flex-1 space-y-2 overflow-y-auto pr-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-violet-300">
                  Detectadas en sandbox/versions
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {bootstrap.localVersions
                    .filter((v) => v.isVanilla)
                    .map((v) => {
                      const active = selectedVersionId === v.id;
                      return (
                        <button
                          key={`local-${v.id}`}
                          type="button"
                          onClick={() => setSelectedVersionId(v.id)}
                          className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                            active
                              ? "border-violet-400 bg-violet-500/20 text-white"
                              : "border-white/10 bg-black/30 text-slate-200 hover:border-white/25"
                          }`}
                        >
                          <div>
                            <div className="font-bold">Minecraft {v.id}</div>
                            <div className="text-[10px] text-slate-400">
                              Java {v.javaMajorVersion} ·{" "}
                              {v.clientJarExists ? "client.jar listo" : "Solo JSON"}
                            </div>
                          </div>
                          <Layers className="h-4 w-4 text-violet-300" />
                        </button>
                      );
                    })}
                </div>

                <div className="pt-2 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                  Catálogo Mojang version_manifest_v2{" "}
                  {manifest ? `(Última release: ${manifest.latestRelease})` : ""}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {filteredRemoteVersions.map((v) => {
                    const active = selectedVersionId === v.id;
                    return (
                      <button
                        key={`remote-${v.id}`}
                        type="button"
                        onClick={() => setSelectedVersionId(v.id)}
                        className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                          active
                            ? "border-sky-400 bg-sky-500/20 text-white"
                            : "border-white/10 bg-black/25 text-slate-200 hover:border-white/25"
                        }`}
                      >
                        <div>
                          <div className="font-semibold">{v.id}</div>
                          <div className="text-[10px] text-slate-400">
                            {v.versionType} · {v.releaseTime.slice(0, 10)}
                          </div>
                        </div>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] ${
                            v.installedLocally
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-white/10 text-slate-300"
                          }`}
                        >
                          {v.installedLocally ? "JSON local" : "Remota"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Derecha: Panel de creación con Vanilla / Fabric / Quilt */}
            <div className="galaxy-scrollbar flex min-h-0 flex-col justify-between overflow-y-auto rounded-2xl border border-white/10 bg-black/35 p-4 lg:col-span-4">
              <div className="space-y-3">
                <div>
                  <span className="rounded-md bg-violet-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-violet-200">
                    Versión base seleccionada
                  </span>
                  <h2 className="mt-1.5 text-2xl font-bold text-white">
                    Minecraft {selectedVersionId}
                  </h2>
                  <p className="text-xs text-slate-400">
                    Requisito Java:{" "}
                    <strong className="text-slate-200">
                      Java {selectedLocalMeta?.javaMajorVersion ?? 21}
                    </strong>
                  </p>
                </div>

                {/* Selector de Loader */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-slate-300">Loader</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["vanilla", "fabric", "quilt", "forge", "neoforge", "optifine"] as const).map((ldr) => (
                      <button
                        key={ldr}
                        type="button"
                        onClick={() => setSelectedLoader(ldr)}
                        className={`cursor-pointer rounded-xl border px-2 py-2 text-xs font-semibold capitalize transition ${
                          selectedLoader === ldr
                            ? "border-violet-400 bg-violet-500/30 text-white"
                            : "border-white/10 bg-black/30 text-slate-300 hover:border-white/25"
                        }`}
                      >
                        {ldr === "neoforge" ? "NeoForge" : ldr === "optifine" ? "OptiFine" : ldr}
                      </button>
                    ))}
                  </div>
                </div>

                {selectedLoader !== "vanilla" && (
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-slate-300">
                      Versión de {selectedLoader}
                    </span>
                    {loadingLoaders ? (
                      <div className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-[11px] text-slate-400">
                        Consultando meta API de {selectedLoader}...
                      </div>
                    ) : loaderError ? (
                      <div className="rounded-xl border border-rose-400/30 bg-rose-500/15 px-3 py-2 text-[11px] text-rose-100">
                        {loaderError}
                      </div>
                    ) : (
                      <select
                        value={selectedLoaderVer}
                        onChange={(e) => setSelectedLoaderVer(e.target.value)}
                        className="w-full rounded-xl border border-white/10 bg-black/45 px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none"
                      >
                        {loaderOptions.slice(0, 40).map((opt) => (
                          <option key={opt.version} value={opt.version} className="bg-[#0b0d1d]">
                            {opt.version} {opt.stable ? "(estable)" : "(beta)"}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-300">Nombre de instancia (opcional)</span>
                  <input
                    type="text"
                    value={instanceNameDraft}
                    onChange={(e) => setInstanceNameDraft(e.target.value)}
                    placeholder={`${selectedLoader.charAt(0).toUpperCase() + selectedLoader.slice(1)} ${selectedVersionId}`}
                    className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
                  />
                </label>

                {selectedLoader === "fabric" && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-100">
                    <input
                      type="checkbox"
                      checked={includeFabricOptPack}
                      onChange={(e) => setIncludeFabricOptPack(e.target.checked)}
                      className="galaxy-checkbox mt-0.5"
                    />
                    <span>
                      Incluir pack de optimización (<strong>Sodium + Lithium + FerriteCore + EntityCulling</strong>)
                    </span>
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-300">Descripción (opcional)</span>
                  <input
                    type="text"
                    maxLength={200}
                    value={instanceDescDraft}
                    onChange={(e) => setInstanceDescDraft(e.target.value)}
                    placeholder="Ej. Mi survival con shaders"
                    className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <label className="flex cursor-pointer items-center justify-center rounded-xl border border-dashed border-white/20 bg-white/5 px-2 py-1.5 text-center text-slate-200 hover:border-violet-400/50 hover:bg-white/10">
                    <span>{instanceIconDraft ? "Ícono listo ✓" : "Subir ícono"}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        readImageFileAsDataUrl(e.target.files?.[0], setInstanceIconDraft);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-center rounded-xl border border-dashed border-white/20 bg-white/5 px-2 py-1.5 text-center text-slate-200 hover:border-violet-400/50 hover:bg-white/10">
                    <span>{instanceBannerDraft ? "Banner listo ✓" : "Subir banner"}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        readImageFileAsDataUrl(e.target.files?.[0], setInstanceBannerDraft);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>

                {javaReport && (
                  <div
                    className={`rounded-xl border p-3 text-xs ${
                      javaReport.compatible
                        ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-100"
                        : "border-amber-400/35 bg-amber-500/15 text-amber-100"
                    }`}
                  >
                    <div className="mb-1 flex items-center gap-1.5 font-semibold">
                      {javaReport.compatible ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                      ) : (
                        <ShieldAlert className="h-4 w-4 text-amber-300" />
                      )}
                      <span>
                        {javaReport.compatible ? "Java compatible detectado" : "Java requerido faltante"}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed opacity-90">{javaReport.message}</p>
                  </div>
                )}
              </div>

              <div className="mt-4 space-y-2 border-t border-white/10 pt-3">
                <button
                  type="button"
                  disabled={
                    creatingInstance ||
                    (selectedLoader !== "vanilla" && (!selectedLoaderVer || !!loaderError))
                  }
                  onClick={() => void handleCreateInstance()}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/8 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/15 disabled:opacity-50"
                >
                  <FolderPlus className="h-4 w-4 text-violet-300" />
                  {creatingInstance
                    ? "Instalando perfil..."
                    : `Crear instancia ${selectedLoader} ${selectedVersionId}`}
                </button>

                {selectedLoader === "vanilla" && (
                  <button
                    type="button"
                    disabled={
                      !canLaunchNow ||
                      isPreparing ||
                      isGameRunning ||
                      (javaReport ? !javaReport.compatible : false)
                    }
                    onClick={() => void onLaunchGame(selectedVersionId, null)}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-3 text-xs font-bold text-white shadow-[0_6px_24px_rgba(124,58,237,0.4)] transition-all duration-200 ease-out hover:scale-[1.015] hover:brightness-110 hover:shadow-[0_8px_28px_rgba(139,92,246,0.5)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:scale-100"
                  >
                    <Download className="h-4 w-4" />
                    Descargar SHA-1 y Lanzar Vanilla {selectedVersionId}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: JAVA DETECTADO */}
        {subTab === "java" && (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs text-slate-300">
                Detección automática en Registro de Windows, <code className="text-violet-300">JAVA_HOME</code>, directorios estándar y PATH.
              </p>
              <button
                type="button"
                onClick={() => void handleRescanJavas()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Re-escanear Java
              </button>
            </div>

            <div className="galaxy-scrollbar flex-1 space-y-2.5 overflow-y-auto pr-1">
              {javas.length === 0 ? (
                <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs text-amber-100">
                  No se detectó ninguna instalación de Java en el equipo.
                </div>
              ) : (
                javas.map((rt) => (
                  <div
                    key={rt.consolePath}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/30 p-4 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15">
                        <Cpu className="h-5 w-5 text-sky-300" />
                      </div>
                      <div>
                        <div className="font-bold text-white">
                          Java {rt.majorVersion} · {rt.vendor}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">{rt.consolePath}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="rounded-md bg-white/10 px-2 py-0.5 text-slate-200">
                        v{rt.versionString}
                      </span>
                      <span className="rounded-md bg-violet-500/20 px-2 py-0.5 text-violet-200">
                        {rt.arch}
                      </span>
                      <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                        {rt.source}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modal de gestión de Mods / Share Code / Exportar ZIP */}
      {managedInstance && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="galaxy-glass-strong flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-bold text-white">
                  Gestionar: {managedInstance.name}
                </h2>
                <p className="text-[11px] text-slate-400">
                  {managedInstance.loader} {managedInstance.loaderVersion} · MC{" "}
                  {managedInstance.mcVersion} · {modsList.length} mods
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar gestión"
                onClick={() => setManagedInstance(null)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col gap-2.5 border-b border-white/10 bg-black/25 px-5 py-2.5">
              <div className="inline-flex w-fit rounded-xl border border-white/10 bg-black/35 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setManageTab("mods")}
                  className={`cursor-pointer rounded-lg px-3 py-1 font-medium transition ${
                    manageTab === "mods" ? "bg-violet-500/35 text-white" : "text-slate-300 hover:text-white"
                  }`}
                >
                  Mods ({modsList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setManageTab("quarantine")}
                  className={`cursor-pointer rounded-lg px-3 py-1 font-medium transition ${
                    manageTab === "quarantine" ? "bg-amber-500/30 text-amber-100" : "text-slate-300 hover:text-white"
                  }`}
                >
                  Cuarentena ({quarantinedList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setManageTab("appearance")}
                  className={`cursor-pointer rounded-lg px-3 py-1 font-medium transition ${
                    manageTab === "appearance" ? "bg-sky-500/30 text-sky-100" : "text-slate-300 hover:text-white"
                  }`}
                >
                  Apariencia
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {managedInstance.loader.toLowerCase() === "fabric" && (
                  <button
                    type="button"
                    disabled={busyManage}
                    onClick={() => void handleInstallFpsBoost()}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    FPS Boost (1 clic)
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyManage}
                  onClick={() => void handleGenerateShare()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  Share Code
                </button>
                <button
                  type="button"
                  disabled={busyManage}
                  onClick={() => void handleExportZip()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/30 disabled:opacity-50"
                >
                  <FileArchive className="h-3.5 w-3.5" />
                  Exportar ZIP
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void openInstanceFolder(managedInstance.folderName, "mods").catch((err) =>
                      setManageMsg(err instanceof Error ? err.message : String(err))
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/15"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-amber-200" />
                  Mods
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void openInstanceFolder(managedInstance.folderName, "instance").catch((err) =>
                      setManageMsg(err instanceof Error ? err.message : String(err))
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/15"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-sky-200" />
                  Instancia
                </button>
                <button
                  type="button"
                  disabled={busyManage}
                  onClick={() => void handleDeleteManagedInstance()}
                  className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Eliminar instancia
                </button>
              </div>
            </div>

            {manageMsg && (
              <div className="mx-5 mt-3 rounded-xl border border-violet-400/30 bg-violet-500/15 px-3 py-2 text-xs text-violet-100">
                {manageMsg}
              </div>
            )}

            {renderConflicts.length > 0 && manageTab === "mods" && (
              <div className="mx-5 mt-3 space-y-2 rounded-xl border border-amber-400/40 bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-100">
                <div className="flex items-center gap-1.5 font-bold text-amber-200">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>
                    Aviso: {renderConflicts.length} conflicto(s) de render detectado(s) (no se desactivan automáticamente)
                  </span>
                </div>
                {renderConflicts.map((c) => (
                  <div
                    key={c.ruleId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/20 bg-black/30 px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="min-w-0 flex-1">
                      <strong>{c.modALabel}</strong> ↔ <strong>{c.modBLabel}</strong>: {c.reason}
                    </span>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void toggleInstanceMod(managedInstance.folderName, c.modAFile).then(() =>
                            refreshManagedMods(managedInstance.folderName)
                          )
                        }
                        className="cursor-pointer rounded-md border border-amber-300/35 bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-100 hover:bg-amber-500/35"
                      >
                        Desactivar {c.modALabel}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void toggleInstanceMod(managedInstance.folderName, c.modBFile).then(() =>
                            refreshManagedMods(managedInstance.folderName)
                          )
                        }
                        className="cursor-pointer rounded-md border border-amber-300/35 bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-100 hover:bg-amber-500/35"
                      >
                        Desactivar {c.modBLabel}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {shareResult && (
              <div className="mx-5 mt-2 flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-100">
                <code className="flex-1 truncate font-mono text-[11px]">{shareResult.code}</code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(shareResult.code);
                    setManageMsg("Share Code copiado al portapapeles.");
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                >
                  <Copy className="h-3 w-3" />
                  Copiar
                </button>
              </div>
            )}

            <div className="galaxy-scrollbar flex-1 space-y-1.5 overflow-y-auto p-5">
              {manageTab === "appearance" ? (
                <div className="space-y-4 text-xs">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-200">Descripción</span>
                    <input
                      type="text"
                      maxLength={400}
                      value={editDescDraft}
                      onChange={(e) => setEditDescDraft(e.target.value)}
                      placeholder="Descripción corta de esta instancia"
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none"
                    />
                  </label>

                  <div className="space-y-1.5">
                    <span className="text-[11px] font-semibold text-slate-200">Banner</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editBannerDraft.startsWith("data:") ? "(Imagen local cargada)" : editBannerDraft}
                        onChange={(e) => setEditBannerDraft(e.target.value)}
                        placeholder="https://... o sube PNG/JPG/WebP"
                        className="min-w-[200px] flex-1 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none"
                      />
                      <label className="cursor-pointer rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-[11px] font-medium text-white hover:bg-white/15">
                        Subir PNG/JPG
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            readImageFileAsDataUrl(e.target.files?.[0], setEditBannerDraft);
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busyManage}
                        onClick={() => void handleSaveAppearance("__clear__", undefined)}
                        className="cursor-pointer rounded-xl border border-amber-400/30 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                      >
                        Restaurar
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[11px] font-semibold text-slate-200">Ícono</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editIconDraft.startsWith("data:") ? "(Imagen local cargada)" : editIconDraft}
                        onChange={(e) => setEditIconDraft(e.target.value)}
                        placeholder="https://... o sube PNG/JPG/WebP"
                        className="min-w-[200px] flex-1 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none"
                      />
                      <label className="cursor-pointer rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-[11px] font-medium text-white hover:bg-white/15">
                        Subir ícono
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            readImageFileAsDataUrl(e.target.files?.[0], setEditIconDraft);
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busyManage}
                        onClick={() => void handleSaveAppearance(undefined, "__clear__")}
                        className="cursor-pointer rounded-xl border border-amber-400/30 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                      >
                        Quitar
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyManage}
                    onClick={() => void handleSaveAppearance()}
                    className="cursor-pointer rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                  >
                    Guardar apariencia
                  </button>
                </div>
              ) : manageTab === "quarantine" ? (
                loadingMods ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    Escaneando mods/.quarantine/...
                  </div>
                ) : quarantinedList.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/12 bg-black/20 px-6 py-10 text-center">
                    <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-400/30 bg-emerald-500/10">
                      <ShieldCheck className="h-5 w-5 text-emerald-300" />
                    </div>
                    <p className="text-sm font-semibold text-white">Sin mods en cuarentena</p>
                    <p className="mt-1 max-w-sm text-xs text-slate-300/80">
                      Los mods que pongas en cuarentena se guardarán en <code>mods/.quarantine/</code> para restaurarlos o borrarlos cuando quieras.
                    </p>
                  </div>
                ) : (
                  quarantinedList.map((mod) => (
                    <div
                      key={mod.filename}
                      className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-mono text-[11px]">{mod.filename}</div>
                        <div className="text-[10px] text-amber-200/75">
                          {(mod.sizeBytes / 1024).toFixed(1)} KB · En cuarentena
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {confirmDeleteQuarantined === mod.filename ? (
                          <>
                            <span className="text-[10px] text-rose-200">¿Borrar?</span>
                            <button
                              type="button"
                              onClick={() => void handleDeleteQuarantinedPermanent(mod)}
                              className="cursor-pointer rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-500"
                            >
                              Sí, borrar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteQuarantined(null)}
                              className="cursor-pointer rounded-lg border border-white/15 bg-white/8 px-2 py-1 text-[10px] text-slate-200"
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleRestoreQuarantined(mod)}
                              className="cursor-pointer rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-emerald-500"
                            >
                              Restaurar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteQuarantined(mod.filename)}
                              className="cursor-pointer rounded-lg border border-rose-400/35 bg-rose-500/20 px-2.5 py-1 text-[10px] font-semibold text-rose-100 hover:bg-rose-500/30"
                            >
                              Eliminar definitivo
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))
                )
              ) : loadingMods ? (
                <div className="py-8 text-center text-xs text-slate-400">Escaneando mods/...</div>
              ) : modsList.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  Esta instancia aún no tiene archivos .jar en <code>mods/</code>.
                </div>
              ) : (
                modsList.map((mod) => (
                  <div
                    key={mod.filename}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                      mod.enabled
                        ? "border-white/10 bg-black/30 text-slate-100"
                        : "border-white/5 bg-black/20 text-slate-400 line-through"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[11px]">{mod.filename}</div>
                      <div className="text-[10px] text-slate-500">
                        {(mod.sizeBytes / 1024).toFixed(1)} KB · SHA-1 {mod.sha1.slice(0, 10)}…
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleMod(mod)}
                        className="cursor-pointer rounded-lg border border-white/15 bg-white/8 px-2 py-1 text-[10px] font-semibold text-white hover:bg-white/15"
                      >
                        {mod.enabled ? "Desactivar" : "Activar"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleQuarantineMod(mod)}
                        className="cursor-pointer rounded-lg border border-amber-400/30 bg-amber-500/15 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
                      >
                        Cuarentena
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMod(mod)}
                        className="cursor-pointer rounded-lg border border-rose-400/30 bg-rose-500/15 p-1 text-rose-200 hover:bg-rose-500/25"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      {worldsInstance && (
        <WorldsOptionsModal
          instance={worldsInstance}
          onClose={() => setWorldsInstance(null)}
          onConnectServer={(serverIp) => {
            const target = worldsInstance;
            setWorldsInstance(null);
            void onLaunchGame(target.mcVersion, target.folderName, serverIp);
          }}
        />
      )}
    </div>
  );
};
