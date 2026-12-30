import { EmptyState, notify, Skeletons, useEscape, useSearchShortcut } from "../../components/ui/Feedback";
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
  MoreHorizontal,
  Package,
  Play,
  Plus,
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
import { FloatingMenu } from "../../components/ui/FloatingMenu";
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
  loading: boolean;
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
  loading,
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
  const [filter, setFilter] = useState("");
  const searchRef = useSearchShortcut();
  const visibleInstances = bootstrap.instances.filter(inst =>
    [inst.name, inst.mcVersion, inst.loader].join(" ").toLowerCase().includes(filter.trim().toLowerCase())
  );
  const [deleteTarget, setDeleteTarget] = useState<SandboxInstance | null>(null);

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
  useEscape(!!deleteTarget || !!managedInstance, () => {
    if (deleteTarget) setDeleteTarget(null);
    else setManagedInstance(null);
  });
  const [cardMenuState, setCardMenuState] = useState<{
    inst: SandboxInstance;
    anchor: HTMLElement;
  } | null>(null);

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
    setConfirmDeleteQuarantined(null);
    setEditDescDraft(inst.description ?? "");
    setEditBannerDraft("");
    setEditIconDraft("");
    setLoadingMods(true);
    try {
      await refreshManagedMods(inst.folderName);
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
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
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleQuarantineMod = async (mod: InstalledModEntry) => {
    if (!managedInstance) return;
    try {
      await quarantineInstanceMod(managedInstance.folderName, mod.filename);
      await refreshManagedMods(managedInstance.folderName);
      notify({ ok: true, text: `"${mod.filename}" movido a cuarentena.` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleRestoreQuarantined = async (mod: InstalledModEntry) => {
    if (!managedInstance) return;
    try {
      await restoreQuarantinedMod(managedInstance.folderName, mod.filename);
      await refreshManagedMods(managedInstance.folderName);
      notify({ ok: true, text: `"${mod.filename}" restaurado.` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteQuarantinedPermanent = async (mod: InstalledModEntry) => {
    if (!managedInstance) return;
    try {
      await deleteQuarantinedMod(managedInstance.folderName, mod.filename);
      setConfirmDeleteQuarantined(null);
      await refreshManagedMods(managedInstance.folderName);
      notify({ ok: true, text: `"${mod.filename}" eliminado definitivamente.` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteMod = async (mod: InstalledModEntry) => {
    if (!managedInstance) return;
    try {
      await deleteInstanceMod(managedInstance.folderName, mod.filename);
      await refreshManagedMods(managedInstance.folderName);
      notify({ ok: true, text: `"${mod.filename}" eliminado.` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleInstallFpsBoost = async () => {
    if (!managedInstance) return;
    setBusyManage(true);
    try {
      const report = await installFabricFpsBoost(managedInstance.folderName);
      await refreshManagedMods(managedInstance.folderName);
      const parts = [
        `Instalados: ${report.installed.length}`,
        report.skipped.length > 0 ? `ya estaban: ${report.skipped.length}` : null,
        report.warnings.length > 0 ? `avisos: ${report.warnings.join(" | ")}` : null,
      ].filter(Boolean);
      notify({ ok: true, text: `Optimización aplicada (${parts.join(" · ")}).` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyManage(false);
    }
  };

  const handleSaveAppearance = async (overrideBanner?: string, overrideIcon?: string) => {
    if (!managedInstance) return;
    setBusyManage(true);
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
      notify({ ok: true, text: "Apariencia actualizada." });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyManage(false);
    }
  };

  const handleExportZip = async () => {
    if (!managedInstance) return;
    setBusyManage(true);
    try {
      const res = await exportInstanceZip(managedInstance.folderName);
      notify({ ok: true, text: `Archivo exportado (${res.entriesCount} archivos, ${(res.sizeBytes / 1024).toFixed(1)} KB).` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyManage(false);
    }
  };

  const handleGenerateShare = async () => {
    if (!managedInstance) return;
    setBusyManage(true);
    try {
      const res = await generateShareCode(managedInstance.folderName);
      setShareResult(res);
      notify({ ok: true, text: `Código generado (${res.onlineMods} mods en línea, ${res.configFiles} ajustes).` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyManage(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || busyManage) return;
    setBusyManage(true);
    try {
      await deleteInstance(deleteTarget.folderName);
      setManagedInstance(null);
      setDeleteTarget(null);
      await onRefreshBootstrap();
      notify({ ok: true, text: "Instancia eliminada." });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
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
        err instanceof Error ? err.message : "No se pudieron obtener las versiones."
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
      notify({ ok: true, text: `Instancia "${created.name}" creada.` });
      setSubTab("instances");
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : "No se pudo crear la instancia." });
    } finally {
      setCreatingInstance(false);
    }
  };

  const handleRescanJavas = async () => {
    const detected = await detectJavas();
    setJavas(detected);
    await onRefreshBootstrap();
  };

  return (
    <div className="relative z-10 flex flex-1 flex-col overflow-hidden px-6 pb-6 pt-4">
      <div className="flex flex-1 flex-col overflow-hidden rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5">
        {/* Cabecera limpia: título, pestañas y único CTA blanco */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#1F1F23] pb-3.5">
          <div className="flex items-center gap-4">
            <div className="flex items-baseline gap-2.5">
              <h1 className="font-display text-lg font-semibold text-[#FAFAFA]">Instancias</h1>
              <span className="tabular-nums text-xs text-[#71717A]">
                {bootstrap.instances.length}
              </span>
            </div>

            <div className="flex items-center gap-0.5 rounded-[8px] border border-[#27272A] bg-[#09090B] p-0.5 text-xs">
              {(
                [
                  { id: "instances", label: "Instancias" },
                  { id: "versions", label: "Crear" },
                  { id: "java", label: "Java" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`cursor-pointer rounded-[6px] px-3 py-1 font-medium transition-colors ${
                    subTab === t.id
                      ? "bg-[#27272A] text-[#FAFAFA]"
                      : "text-[#71717A] hover:text-[#FAFAFA]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {subTab === "instances" && (
            <label className="ml-auto flex min-w-0 items-center gap-2 rounded-lg border border-[#27272A] bg-[#09090B] px-2.5 py-2 text-xs text-[#A1A1AA] focus-within:border-[#71717A]">
              <Search size={14} />
              <input ref={searchRef} value={filter} onChange={e => setFilter(e.target.value)} aria-label="Buscar instancias" aria-keyshortcuts="Control+k"
                className="w-32 text-[#FAFAFA] placeholder:text-[#71717A]" placeholder="Buscar instancias" />
              <kbd className="text-[10px]">Ctrl K</kbd>
            </label>
          )}
          <button
            type="button"
            onClick={() => setSubTab("versions")}
            className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Nueva instancia</span>
          </button>
        </div>



        {/* TAB 1: INSTANCIAS — tarjetas limpias clicables con Jugar al hover y menú ⋯ */}
        {subTab === "instances" && (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="galaxy-scrollbar grid flex-1 auto-rows-min grid-cols-1 gap-3 overflow-y-auto pr-1 pt-0.5 md:grid-cols-2 lg:grid-cols-3">
              {loading ? <Skeletons cards count={9} /> : !visibleInstances.length ? (
                <EmptyState icon={Layers} text={filter ? "No encontramos esa instancia." : "Crea tu primera instancia de Minecraft."}
                  action={filter ? "Limpiar búsqueda" : "Crear instancia"} onClick={() => filter ? setFilter("") : setSubTab("versions")} />
              ) : visibleInstances.map((inst, idx) => {
                const selected = inst.folderName === selectedInstanceFolder;
                const menuOpenHere = cardMenuState?.inst.folderName === inst.folderName;
                const fallbackBg = `/wallpapers/${inst.bannerWallpaper}`;
                const cardBg =
                  inst.customBannerUrl ||
                  versionPanoramas[inst.mcVersion] ||
                  fallbackBg;
                return (
                  <div
                    key={inst.folderName}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      onSelectInstance(inst.folderName);
                      void openManageModal(inst);
                    }}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        onSelectInstance(inst.folderName);
                        void openManageModal(inst);
                      }
                    }}
                    style={{ animationDelay: `${Math.min(idx, 5) * 16}ms` }}
                    className={`nebula-card-enter group relative flex min-h-[148px] cursor-pointer flex-col justify-between overflow-hidden rounded-[10px] border p-4 transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#FAFAFA]/50 ${
                      selected
                        ? "border-[#FAFAFA]/75"
                        : "border-[#1F1F23] hover:border-[#27272A]"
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
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          "linear-gradient(180deg, rgba(9,9,11,0.38) 0%, rgba(9,9,11,0.74) 55%, rgba(9,9,11,0.96) 100%)",
                      }}
                    />

                    <div className="relative">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="rounded-[5px] border border-white/10 bg-[#09090B]/75 px-2 py-0.5 text-[10px] font-medium capitalize text-[#FAFAFA]">
                          {inst.loader}
                        </span>
                        <span className="tabular-nums text-xs text-[#A1A1AA]">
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
                            className="h-6 w-6 shrink-0 rounded-[5px] border border-white/15 object-cover"
                          />
                        )}
                        <h3 className="truncate text-base font-semibold text-[#FAFAFA]">
                          {inst.name}
                        </h3>
                      </div>
                      {inst.description && (
                        <p className="mt-0.5 truncate text-[11px] text-[#A1A1AA]">
                          {inst.description}
                        </p>
                      )}
                    </div>

                    <div className="relative mt-4 flex items-center justify-between gap-2 pt-2">
                      <span className="tabular-nums shrink-0 whitespace-nowrap text-[11px] text-[#A1A1AA]">
                        {inst.playtimeMinutes} min jugados
                      </span>
                      <div className="flex items-center gap-1.5">
                        {inst.isSupportedPhase1 ? (
                          isGameRunning ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onStopGame();
                              }}
                              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border border-[#27272A] bg-[#27272A] px-2.5 text-[11px] font-medium text-[#FAFAFA] transition-colors hover:border-[#FAFAFA] hover:bg-[#27272A]"
                            >
                              <Square className="h-3 w-3 fill-current" />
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
                              className={`obs-btn-grid inline-flex h-7 cursor-pointer items-center gap-1 px-2.5 text-[11px] font-medium transition-opacity duration-150 disabled:opacity-40 ${
                                menuOpenHere
                                  ? "opacity-100"
                                  : "opacity-0 group-hover:opacity-100 focus:opacity-100"
                              }`}
                            >
                              <Play className="h-3 w-3 fill-current" />
                              Jugar
                            </button>
                          )
                        ) : (
                          <span className="text-[11px] text-[#71717A]">Pendiente</span>
                        )}

                        <button
                          type="button"
                          aria-label={`Más acciones para ${inst.name}`}
                          aria-haspopup="menu"
                          aria-expanded={menuOpenHere}
                          onClick={(e) => {
                            e.stopPropagation();
                            const el = e.currentTarget;
                            setCardMenuState((prev) =>
                              prev?.inst.folderName === inst.folderName ? null : { inst, anchor: el }
                            );
                          }}
                          className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[#A1A1AA] transition-colors hover:bg-[#27272A] hover:text-[#FAFAFA] ${
                            menuOpenHere ? "bg-[#27272A] text-[#FAFAFA]" : "opacity-75 group-hover:opacity-100"
                          }`}
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <FloatingMenu
              open={Boolean(cardMenuState)}
              anchorEl={cardMenuState?.anchor ?? null}
              onClose={() => setCardMenuState(null)}
              items={
                cardMenuState
                  ? [
                      {
                        label: "Mods y detalles",
                        icon: <Package className="h-3.5 w-3.5" />,
                        onClick: () => void openManageModal(cardMenuState.inst),
                      },
                      {
                        label: "Mundos",
                        icon: <Globe className="h-3.5 w-3.5" />,
                        onClick: () => setWorldsInstance(cardMenuState.inst),
                      },
                      {
                        label: "Abrir carpeta",
                        icon: <FolderOpen className="h-3.5 w-3.5" />,
                        onClick: () =>
                          void openInstanceFolder(cardMenuState.inst.folderName, "instance").catch(
                            (err) => notify({ ok: false, text: err instanceof Error ? err.message : String(err) })
                          ),
                      },
                      {
                        label: "Compartir código",
                        icon: <Share2 className="h-3.5 w-3.5" />,
                        dividerBefore: true,
                        onClick: () => {
                          const target = cardMenuState.inst;
                          void openManageModal(target).then(async () => {
                            try {
                              const res = await generateShareCode(target.folderName);
                              setShareResult(res);
                              notify({ ok: true, text: `Código generado (${res.onlineMods} mods en línea).` });
                            } catch (err) {
                              notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
                            }
                          });
                        },
                      },
                      {
                        label: "Exportar ZIP",
                        icon: <FileArchive className="h-3.5 w-3.5" />,
                        onClick: () => {
                          const target = cardMenuState.inst;
                          void exportInstanceZip(target.folderName)
                            .then((res) =>
                              notify({ ok: true, text: `Exportado "${target.name}" (${res.entriesCount} archivos, ${(res.sizeBytes / 1024).toFixed(1)} KB).` })
                            )
                            .catch((err) =>
                              notify({ ok: false, text: err instanceof Error ? err.message : String(err) })
                            );
                        },
                      },
                      {
                        label: "Eliminar",
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        danger: true,
                        dividerBefore: true,
                        onClick: () => setDeleteTarget(cardMenuState.inst),
                      },
                    ]
                  : []
              }
            />
          </div>
        )}

        {/* TAB 2: CREAR / VERSIONES */}
        {subTab === "versions" && (
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="flex min-h-0 flex-col lg:col-span-8">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
                  <input
                    type="text"
                    ref={searchRef} aria-keyshortcuts="Control+k"
                    value={searchVersion}
                    onChange={(e) => setSearchVersion(e.target.value)}
                    placeholder="Buscar versión (1.21.1, 1.20.1...)"
                    className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] py-2 pl-9 pr-3 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA]">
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
                  className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-medium"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingManifest ? "animate-spin" : ""}`} />
                  Actualizar
                </button>
              </div>

              {manifestError && (
                <div className="mb-2 rounded-[8px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#A1A1AA]">
                  {manifestError}
                </div>
              )}

              <div className="galaxy-scrollbar flex-1 space-y-2.5 overflow-y-auto pr-1">
                <div className="text-[11px] font-medium text-[#71717A]">Instaladas</div>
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
                          className={`flex cursor-pointer items-center justify-between rounded-[8px] border px-3 py-2.5 text-left text-xs transition-colors ${
                            active
                              ? "border-[#FAFAFA] bg-[#18181B] text-[#FAFAFA]"
                              : "border-[#1F1F23] bg-[#09090B] text-[#FAFAFA] hover:border-[#27272A]"
                          }`}
                        >
                          <div>
                            <div className="font-medium">Minecraft {v.id}</div>
                            <div className="tabular-nums text-[10px] text-[#71717A]">
                              Java {v.javaMajorVersion} · {v.clientJarExists ? "Lista" : "Descarga pendiente"}
                            </div>
                          </div>
                          <Layers className="h-4 w-4 text-[#71717A]" />
                        </button>
                      );
                    })}
                </div>

                <div className="pt-2 text-[11px] font-medium text-[#71717A]">
                  Todas las versiones{manifest ? ` · Última ${manifest.latestRelease}` : ""}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {loadingManifest ? <Skeletons count={3} /> : !manifestError && !filteredRemoteVersions.length ?
                    <EmptyState icon={Search} text="No encontramos esa versión." action="Limpiar búsqueda" onClick={() => setSearchVersion("")} />
                    : filteredRemoteVersions.map((v) => {
                    const active = selectedVersionId === v.id;
                    return (
                      <button
                        key={`remote-${v.id}`}
                        type="button"
                        onClick={() => setSelectedVersionId(v.id)}
                        className={`flex cursor-pointer items-center justify-between rounded-[8px] border px-3 py-2 text-left text-xs transition-colors ${
                          active
                            ? "border-[#FAFAFA] bg-[#18181B] text-[#FAFAFA]"
                            : "border-[#1F1F23] bg-[#09090B] text-[#FAFAFA] hover:border-[#27272A]"
                        }`}
                      >
                        <div>
                          <div className="font-medium">{v.id}</div>
                          <div className="tabular-nums text-[10px] text-[#71717A]">
                            {v.versionType} · {v.releaseTime.slice(0, 10)}
                          </div>
                        </div>
                        <span className="text-[10px] text-[#71717A]">
                          {v.installedLocally ? "Local" : "Remota"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Derecha: Configuración de la nueva instancia */}
            <div className="galaxy-scrollbar flex min-h-0 flex-col justify-between overflow-y-auto rounded-[10px] border border-[#1F1F23] bg-[#09090B] p-4 lg:col-span-4">
              <div className="space-y-3">
                <div>
                  <span className="text-[11px] text-[#71717A]">Versión seleccionada</span>
                  <h2 className="font-display tabular-nums mt-0.5 text-2xl font-semibold text-[#FAFAFA]">
                    Minecraft {selectedVersionId}
                  </h2>
                  <p className="text-xs text-[#A1A1AA]">
                    Requiere Java {selectedLocalMeta?.javaMajorVersion ?? 21}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-[#A1A1AA]">Loader</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["vanilla", "fabric", "quilt", "forge", "neoforge", "optifine"] as const).map((ldr) => (
                      <button
                        key={ldr}
                        type="button"
                        onClick={() => setSelectedLoader(ldr)}
                        className={`cursor-pointer rounded-[7px] border px-2 py-2 text-xs font-medium capitalize transition-colors ${
                          selectedLoader === ldr
                            ? "border-[#FAFAFA] bg-[#27272A] text-[#FAFAFA]"
                            : "border-[#1F1F23] bg-[#111113] text-[#A1A1AA] hover:border-[#27272A] hover:text-[#FAFAFA]"
                        }`}
                      >
                        {ldr === "neoforge" ? "NeoForge" : ldr === "optifine" ? "OptiFine" : ldr}
                      </button>
                    ))}
                  </div>
                </div>

                {selectedLoader !== "vanilla" && (
                  <div className="space-y-1">
                    <span className="text-[11px] font-medium text-[#A1A1AA]">
                      Versión de {selectedLoader}
                    </span>
                    {loadingLoaders ? (
                      <div className="rounded-[7px] border border-[#1F1F23] bg-[#111113] px-3 py-2 text-[11px] text-[#71717A]">
                        Cargando versiones...
                      </div>
                    ) : loaderError ? (
                      <div className="rounded-[7px] border border-[#FAFAFA]/40 bg-[#18181B] px-3 py-2 text-[11px] text-[#FAFAFA]">
                        {loaderError}
                      </div>
                    ) : (
                      <select
                        value={selectedLoaderVer}
                        onChange={(e) => setSelectedLoaderVer(e.target.value)}
                        className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                      >
                        {loaderOptions.slice(0, 40).map((opt) => (
                          <option key={opt.version} value={opt.version} className="bg-[#111113]">
                            {opt.version} {opt.stable ? "(estable)" : "(beta)"}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                <label className="block space-y-1">
                  <span className="text-[11px] text-[#A1A1AA]">Nombre (opcional)</span>
                  <input
                    type="text"
                    value={instanceNameDraft}
                    onChange={(e) => setInstanceNameDraft(e.target.value)}
                    placeholder={`${selectedLoader.charAt(0).toUpperCase() + selectedLoader.slice(1)} ${selectedVersionId}`}
                    className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                  />
                </label>

                {selectedLoader === "fabric" && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-[8px] border border-[#1F1F23] bg-[#111113] px-3 py-2 text-[11px] text-[#A1A1AA]">
                    <input
                      type="checkbox"
                      checked={includeFabricOptPack}
                      onChange={(e) => setIncludeFabricOptPack(e.target.checked)}
                      className="galaxy-checkbox mt-0.5"
                    />
                    <span>
                      Incluir optimización (Sodium, Lithium, FerriteCore y EntityCulling)
                    </span>
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-[11px] text-[#A1A1AA]">Descripción (opcional)</span>
                  <input
                    type="text"
                    maxLength={200}
                    value={instanceDescDraft}
                    onChange={(e) => setInstanceDescDraft(e.target.value)}
                    placeholder="Survival con amigos"
                    className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <label className="obs-btn-secondary flex cursor-pointer items-center justify-center px-2 py-1.5 text-center">
                    <span>{instanceIconDraft ? "Ícono listo" : "Subir ícono"}</span>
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
                  <label className="obs-btn-secondary flex cursor-pointer items-center justify-center px-2 py-1.5 text-center">
                    <span>{instanceBannerDraft ? "Banner listo" : "Subir banner"}</span>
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
                  <div className="rounded-[8px] border border-[#1F1F23] bg-[#111113] p-3 text-xs">
                    <div className="mb-1 flex items-center gap-1.5 font-medium text-[#FAFAFA]">
                      {javaReport.compatible ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#FAFAFA]" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5 text-[#FAFAFA]" />
                      )}
                      <span>
                        {javaReport.compatible ? "Java compatible" : "Java faltante"}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[#A1A1AA]">{javaReport.message}</p>
                  </div>
                )}
              </div>

              <div className="mt-4 space-y-2 border-t border-[#1F1F23] pt-3">
                <button
                  type="button"
                  disabled={
                    creatingInstance ||
                    (selectedLoader !== "vanilla" && (!selectedLoaderVer || !!loaderError))
                  }
                  onClick={() => void handleCreateInstance()}
                  className="obs-btn-primary flex w-full cursor-pointer items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed"
                >
                  <FolderPlus className="h-4 w-4" />
                  {creatingInstance ? "Creando..." : `Crear instancia ${selectedVersionId}`}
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
                    className="obs-btn-secondary flex w-full cursor-pointer items-center justify-center gap-2 px-4 py-2 text-xs font-medium disabled:opacity-45"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar y lanzar {selectedVersionId}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: JAVA */}
        {subTab === "java" && (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs text-[#A1A1AA]">
                Instalaciones de Java disponibles en este equipo.
              </p>
              <button
                type="button"
                onClick={() => void handleRescanJavas()}
                className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Volver a buscar
              </button>
            </div>

            <div className="galaxy-scrollbar flex-1 space-y-2 overflow-y-auto pr-1">
              {javas.length === 0 ? (
                <div className="rounded-[8px] border border-dashed border-[#27272A] bg-[#09090B] p-6 text-center text-xs text-[#71717A]">
                  No se detectó ninguna instalación de Java.
                </div>
              ) : (
                javas.map((rt) => (
                  <div
                    key={rt.consolePath}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#1F1F23] bg-[#09090B] p-3.5 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-[7px] border border-[#27272A] bg-[#18181B]">
                        <Cpu className="h-4 w-4 text-[#A1A1AA]" />
                      </div>
                      <div>
                        <div className="font-medium text-[#FAFAFA]">
                          Java {rt.majorVersion} · {rt.vendor}
                        </div>
                        <div className="font-mono text-[11px] text-[#71717A]">{rt.consolePath}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
                      <span className="tabular-nums rounded-[5px] border border-[#27272A] bg-[#18181B] px-2 py-0.5">
                        v{rt.versionString}
                      </span>
                      <span className="rounded-[5px] border border-[#27272A] bg-[#18181B] px-2 py-0.5">
                        {rt.arch}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modal de gestión de Mods / Cuarentena / Apariencia */}
      {deleteTarget && (
        <div role="dialog" aria-modal="true" aria-labelledby="delete-title" className="fixed inset-0 z-[90] flex items-center justify-center bg-[#09090B]/85 p-5">
          <section className="galaxy-glass-strong w-full max-w-sm space-y-4 p-5">
            <h2 id="delete-title" className="font-display break-words text-base font-semibold">¿Eliminar {deleteTarget.name}?</h2>
            <p className="text-sm text-[#A1A1AA]">Se eliminarán también sus mundos, mods y capturas. Esta acción no se puede deshacer.</p>
            <div className="flex justify-end gap-2 text-xs">
              <button autoFocus className="obs-btn-secondary px-3 py-2" disabled={busyManage} onClick={() => setDeleteTarget(null)}>Cancelar</button>
              <button className="obs-btn-primary px-3 py-2" disabled={busyManage} onClick={() => void confirmDelete()}>Eliminar instancia</button>
            </div>
          </section>
        </div>
      )}

      {managedInstance && (
        <div role="dialog" aria-modal="true" aria-label="Gestionar instancia" className="fixed inset-0 z-40 flex items-center justify-center bg-[#09090B]/82 p-4">
          <div className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-[10px] border border-[#27272A] bg-[#111113] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1F1F23] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[#FAFAFA]">{managedInstance.name}</h2>
                <p className="tabular-nums text-[11px] text-[#71717A]">
                  {managedInstance.loader} · {managedInstance.mcVersion} · {modsList.length} mods
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar gestión"
                onClick={() => setManagedInstance(null)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col gap-2.5 border-b border-[#1F1F23] bg-[#09090B] px-5 py-2.5">
              <div className="inline-flex w-fit rounded-[7px] border border-[#27272A] bg-[#111113] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setManageTab("mods")}
                  className={`cursor-pointer rounded-[5px] px-3 py-1 font-medium transition-colors ${
                    manageTab === "mods" ? "bg-[#27272A] text-[#FAFAFA]" : "text-[#71717A] hover:text-[#FAFAFA]"
                  }`}
                >
                  Mods ({modsList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setManageTab("quarantine")}
                  className={`cursor-pointer rounded-[5px] px-3 py-1 font-medium transition-colors ${
                    manageTab === "quarantine" ? "bg-[#27272A] text-[#FAFAFA]" : "text-[#71717A] hover:text-[#FAFAFA]"
                  }`}
                >
                  Cuarentena ({quarantinedList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setManageTab("appearance")}
                  className={`cursor-pointer rounded-[5px] px-3 py-1 font-medium transition-colors ${
                    manageTab === "appearance" ? "bg-[#27272A] text-[#FAFAFA]" : "text-[#71717A] hover:text-[#FAFAFA]"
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
                    className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    Optimizar FPS
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyManage}
                  onClick={() => void handleGenerateShare()}
                  className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  Compartir
                </button>
                <button
                  type="button"
                  disabled={busyManage}
                  onClick={() => void handleExportZip()}
                  className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                >
                  <FileArchive className="h-3.5 w-3.5" />
                  Exportar ZIP
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void openInstanceFolder(managedInstance.folderName, "mods").catch((err) =>
                      notify({ ok: false, text: err instanceof Error ? err.message : String(err) })
                    )
                  }
                  className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Carpeta mods
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void openInstanceFolder(managedInstance.folderName, "instance").catch((err) =>
                      notify({ ok: false, text: err instanceof Error ? err.message : String(err) })
                    )
                  }
                  className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Carpeta
                </button>
                <button
                  type="button"
                  disabled={busyManage}
                  onClick={() => setDeleteTarget(managedInstance)}
                  className="obs-btn-secondary ml-auto inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-medium hover:border-[#FAFAFA]/60 hover:text-[#FAFAFA] disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Eliminar
                </button>
              </div>
            </div>



            {renderConflicts.length > 0 && manageTab === "mods" && (
              <div className="mx-5 mt-3 space-y-2 rounded-[8px] border border-[#FAFAFA]/35 bg-[#18181B] px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-[#FAFAFA]">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-[#FAFAFA]" />
                  <span>{renderConflicts.length} conflicto(s) detectado(s)</span>
                </div>
                {renderConflicts.map((c) => (
                  <div
                    key={c.ruleId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[7px] border border-[#27272A] bg-[#09090B] px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="min-w-0 flex-1 text-[#A1A1AA]">
                      <strong className="text-[#FAFAFA]">{c.modALabel}</strong> ↔{" "}
                      <strong className="text-[#FAFAFA]">{c.modBLabel}</strong>: {c.reason}
                    </span>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void toggleInstanceMod(managedInstance.folderName, c.modAFile).then(() =>
                            refreshManagedMods(managedInstance.folderName)
                          )
                        }
                        className="obs-btn-secondary cursor-pointer px-2 py-0.5 text-[10px]"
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
                        className="obs-btn-secondary cursor-pointer px-2 py-0.5 text-[10px]"
                      >
                        Desactivar {c.modBLabel}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {shareResult && (
              <div className="mx-5 mt-2 flex items-center gap-2 rounded-[8px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA]">
                <code className="flex-1 truncate font-mono text-[11px]">{shareResult.code}</code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(shareResult.code)
                      .then(() => notify({ ok: true, text: "Código copiado." }))
                      .catch(() => notify({ ok: false, text: "No se pudo copiar el código." }));
                  }}
                  className="obs-btn-primary inline-flex cursor-pointer items-center gap-1 px-2.5 py-1 text-[11px] font-semibold"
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
                    <span className="text-[11px] font-medium text-[#A1A1AA]">Descripción</span>
                    <input
                      type="text"
                      maxLength={400}
                      value={editDescDraft}
                      onChange={(e) => setEditDescDraft(e.target.value)}
                      placeholder="Descripción corta"
                      className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                    />
                  </label>

                  <div className="space-y-1.5">
                    <span className="text-[11px] font-medium text-[#A1A1AA]">Banner</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editBannerDraft.startsWith("data:") ? "(Imagen local cargada)" : editBannerDraft}
                        onChange={(e) => setEditBannerDraft(e.target.value)}
                        placeholder="https://... o sube una imagen"
                        className="min-w-[200px] flex-1 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                      />
                      <label className="obs-btn-secondary cursor-pointer px-3 py-2 text-[11px] font-medium">
                        Subir imagen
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
                        className="obs-btn-secondary cursor-pointer px-3 py-2 text-[11px] disabled:opacity-50"
                      >
                        Restaurar
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[11px] font-medium text-[#A1A1AA]">Ícono</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editIconDraft.startsWith("data:") ? "(Imagen local cargada)" : editIconDraft}
                        onChange={(e) => setEditIconDraft(e.target.value)}
                        placeholder="https://... o sube una imagen"
                        className="min-w-[200px] flex-1 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                      />
                      <label className="obs-btn-secondary cursor-pointer px-3 py-2 text-[11px] font-medium">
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
                        className="obs-btn-secondary cursor-pointer px-3 py-2 text-[11px] disabled:opacity-50"
                      >
                        Quitar
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyManage}
                    onClick={() => void handleSaveAppearance()}
                    className="obs-btn-primary cursor-pointer px-4 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    Guardar cambios
                  </button>
                </div>
              ) : manageTab === "quarantine" ? (
                loadingMods ? (
                  <Skeletons />
                ) : quarantinedList.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-[10px] border border-dashed border-[#27272A] bg-[#09090B] px-6 py-10 text-center">
                    <ShieldCheck className="mb-2 h-6 w-6 text-[#71717A]" />
                    <p className="text-sm font-medium text-[#FAFAFA]">Sin mods en cuarentena</p>
                    <p className="mt-1 max-w-sm text-xs text-[#71717A]">
                      Los mods apartados aparecerán aquí para restaurarlos o borrarlos.
                    </p>
                  </div>
                ) : (
                  quarantinedList.map((mod) => (
                    <div
                      key={mod.filename}
                      className="flex items-center justify-between gap-2 rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-mono text-[11px] text-[#FAFAFA]">{mod.filename}</div>
                        <div className="tabular-nums text-[10px] text-[#71717A]">
                          {(mod.sizeBytes / 1024).toFixed(1)} KB
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {confirmDeleteQuarantined === mod.filename ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleDeleteQuarantinedPermanent(mod)}
                              className="cursor-pointer rounded-[6px] bg-[#27272A] px-2 py-1 text-[10px] font-semibold text-[#FAFAFA]"
                            >
                              Confirmar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteQuarantined(null)}
                              className="obs-btn-secondary cursor-pointer px-2 py-1 text-[10px]"
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleRestoreQuarantined(mod)}
                              className="obs-btn-grid cursor-pointer px-2.5 py-1 text-[10px] font-medium"
                            >
                              Restaurar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteQuarantined(mod.filename)}
                              className="obs-btn-secondary cursor-pointer px-2.5 py-1 text-[10px] hover:border-[#FAFAFA]/60 hover:text-[#FAFAFA]"
                            >
                              Eliminar
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))
                )
              ) : loadingMods ? (
                <Skeletons />
              ) : modsList.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#71717A]">
                  Esta instancia aún no tiene mods.
                </div>
              ) : (
                modsList.map((mod) => (
                  <div
                    key={mod.filename}
                    className={`flex items-center justify-between gap-2 rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3 py-2 text-xs ${
                      mod.enabled ? "text-[#FAFAFA]" : "text-[#71717A] line-through"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[11px]">{mod.filename}</div>
                      <div className="tabular-nums text-[10px] text-[#71717A]">
                        {(mod.sizeBytes / 1024).toFixed(1)} KB
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleMod(mod)}
                        className="obs-btn-secondary cursor-pointer px-2 py-1 text-[10px] font-medium"
                      >
                        {mod.enabled ? "Desactivar" : "Activar"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleQuarantineMod(mod)}
                        className="obs-btn-secondary cursor-pointer px-2 py-1 text-[10px] font-medium"
                      >
                        Apartar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMod(mod)}
                        className="obs-btn-secondary cursor-pointer p-1 hover:border-[#FAFAFA]/60 hover:text-[#FAFAFA]"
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
