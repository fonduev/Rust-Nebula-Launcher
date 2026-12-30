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
  Blocks,
  Play,
  Plus,
  RefreshCw,
  Search,
  Share2,
  ShieldAlert,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { FloatingMenu } from "../../components/ui/FloatingMenu";
import { ClientPanel } from "./ClientPanel";
import { ImportInstanceModal } from "./ImportInstanceModal";
import { ModWorkshop } from "./ModWorkshop";
import { WorldsOptionsModal } from "./WorldsOptionsModal";
import {
  checkVersionJava,
  createVanillaInstance,
  deleteInstance,
  detectJavas,
  exportInstanceMrpack,
  exportInstanceZip,
  fetchLoaderVersions,
  fetchVanillaVersions,
  generateShareCode,
  importLocalModpackBase64,
  installLoaderInstance,
  openInstanceFolder,
  updateInstanceAppearance,
  type AppBootstrap,
  type JavaCompatibilityReport,
  type JavaRuntime,
  type LoaderVersionOption,
  type RemoteVersionSummary,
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
  const [manageTab, setManageTab] = useState<"mods" | "client" | "appearance">("mods");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [worldsInstance, setWorldsInstance] = useState<SandboxInstance | null>(null);
  const [editDescDraft, setEditDescDraft] = useState("");
  const [editBannerDraft, setEditBannerDraft] = useState("");
  const [editIconDraft, setEditIconDraft] = useState("");
  const [shareResult, setShareResult] = useState<ShareCodeResult | null>(null);
  const [busyManage, setBusyManage] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [mrpackModalOpen, setMrpackModalOpen] = useState(false);
  const [mrpackIncludeOverrides, setMrpackIncludeOverrides] = useState(true);
  const [mrpackBusy, setMrpackBusy] = useState(false);
  const [mrpackStatus, setMrpackStatus] = useState<{ ok: boolean; text: string } | null>(null);
  useEscape(!!deleteTarget || !!managedInstance || importModalOpen || mrpackModalOpen, () => {
    if (busyManage || mrpackBusy) return;
    if (mrpackModalOpen) setMrpackModalOpen(false);
    else if (importModalOpen) setImportModalOpen(false);
    else if (deleteTarget) setDeleteTarget(null);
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

  const openManageModal = (inst: SandboxInstance) => {
    setManagedInstance(inst);
    setCatalogQuery("");
    setManageTab("mods");
    setShareResult(null);
    setEditDescDraft(inst.description ?? "");
    setEditBannerDraft("");
    setEditIconDraft("");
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

  const handleExportMrpack = async () => {
    if (!managedInstance) return;
    setMrpackBusy(true);
    setMrpackStatus(null);
    try {
      const res = await exportInstanceMrpack(managedInstance.folderName, mrpackIncludeOverrides);
      setMrpackStatus({
        ok: true,
        text: `.mrpack guardado en ${res.outputPath} (${res.entriesCount} arch., ${(res.sizeBytes / 1024).toFixed(1)} KB).`,
      });
    } catch (err) {
      setMrpackStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setMrpackBusy(false);
    }
  };

  const handleImportMrpackFile = async (file: File | undefined) => {
    if (!file) return;
    setMrpackBusy(true);
    setMrpackStatus(null);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const res = await importLocalModpackBase64(btoa(binary), null);
      await onRefreshBootstrap();
      onSelectInstance(res.instanceFolder);
      setMrpackStatus({
        ok: true,
        text: `Modpack "${res.name}" (${res.loader} ${res.mcVersion}) importado con ${res.downloadedMods} archivos.`,
      });
    } catch (err) {
      setMrpackStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setMrpackBusy(false);
    }
  };
  const handleGenerateShare = async (target = managedInstance) => {
    if (!target || busyManage) return;
    setBusyManage(true);
    try {
      const res = await generateShareCode(target.folderName);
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
            onClick={() => setImportModalOpen(true)}
            className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Importar</span>
          </button>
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
                        {inst.playtimeMinutes >= 60 ? Math.floor(inst.playtimeMinutes / 60) + " h " : ""}{inst.playtimeMinutes % 60} min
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
                          className="inline-flex h-7 items-center gap-1 rounded-[7px] px-2 text-[11px] font-medium text-[#FAFAFA] hover:bg-[#27272A]"
                          aria-label={`Abrir taller de ${inst.name}`}
                          onClick={e => {e.stopPropagation(); openManageModal(inst);}}>
                          <Blocks size={13} />Taller
                        </button>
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
                        label: "Taller de modpacks",
                        icon: <Blocks className="h-3.5 w-3.5" />,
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
                          openManageModal(target);
                          void handleGenerateShare(target);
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
                        disabled: isGameRunning || isPreparing,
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
        <div role="dialog" aria-modal="true" aria-labelledby="workshop-title" className="fixed inset-0 z-40 flex items-center justify-center bg-[#09090B]/85 px-5 pb-5 pt-10">
          <div className="workshop-window">
            <header className="flex min-w-0 items-center gap-3 border-b border-[#27272A] px-5 py-4">
              {managedInstance.customIconUrl
                ? <img className="workshop-icon" src={managedInstance.customIconUrl} alt="" onError={event => { event.currentTarget.hidden = true; }} />
                : <div className="workshop-icon"><Blocks size={19} /></div>}
              <div className="min-w-0 flex-1">
                <h2 id="workshop-title" className="font-display text-[17px] font-semibold leading-5">Taller de modpacks</h2>
                <p className="mt-1 truncate text-[11px] text-[#A1A1AA]">{managedInstance.name} · {managedInstance.loader} · {managedInstance.mcVersion}</p>
              </div>
              <div className="flex gap-1 rounded-[9px] border border-[#27272A] bg-[#09090B] p-0.5">
                {(["mods", "client", "appearance"] as const).map(id =>
                  <button key={id} disabled={busyManage} aria-pressed={id === manageTab} onClick={() => {setCatalogQuery(""); setManageTab(id);}}
                    className="rounded-md px-3 py-1.5 font-medium text-[#A1A1AA] hover:text-[#FAFAFA] aria-pressed:bg-[#27272A] aria-pressed:text-[#FAFAFA]">
                    {id === "mods" ? "Mods" : id === "client" ? "Nebula Client" : "Apariencia"}
                  </button>)}
              </div>
              <div className="mx-1 h-5 w-px bg-[#27272A]" />
              <button aria-label="Compartir código" title="Compartir código" className="workshop-small"
                disabled={busyManage} onClick={() => void handleGenerateShare()}><Share2 size={15} /></button>
              <button aria-label="Importar o exportar .mrpack" title="Importar / exportar .mrpack" className="workshop-small"
                disabled={busyManage} onClick={() => { setMrpackStatus(null); setMrpackModalOpen(true); }}><Download size={15} /></button>
              <button aria-label="Exportar ZIP" title="Exportar ZIP" className="workshop-small"
                disabled={busyManage} onClick={() => void handleExportZip()}><FileArchive size={16} /></button>
              <button type="button" aria-label="Cerrar taller" title="Cerrar taller (Esc)" disabled={busyManage}
                onClick={() => setManagedInstance(null)} className="workshop-small"><X size={17} /></button>
            </header>

            {shareResult && (
              <div className="mx-5 mt-2 flex items-center gap-2 rounded-[8px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA]">
                <code className="min-w-0 flex-1 truncate font-mono text-[11px]">{shareResult.code}</code>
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
                <button aria-label="Ocultar código" onClick={() => setShareResult(null)}><X size={13} /></button>
              </div>
            )}
            {manageTab === "client" ?
              <ClientPanel key={managedInstance.folderName} folder={managedInstance.folderName}
                busy={busyManage} setBusy={setBusyManage} preparing={isPreparing}
                findApi={() => { setCatalogQuery("Fabric API"); setManageTab("mods"); }} />
              : manageTab === "mods" ?
              <ModWorkshop initialQuery={catalogQuery} key={managedInstance.folderName} instance={managedInstance}
                busy={busyManage} setBusy={setBusyManage} running={isGameRunning} preparing={isPreparing}
                onCreate={() => { if (!busyManage) { setManagedInstance(null); setSubTab("versions"); } }} />
              : <div className="galaxy-scrollbar min-h-0 flex-1 overflow-y-auto p-5">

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
                <div className="mt-6 flex justify-between border-t border-[#27272A] pt-4">
                  <button className="obs-btn-secondary workshop-action" onClick={() => void openInstanceFolder(managedInstance.folderName, "instance").catch(err => notify({ok:false, text: String(err)}))}><FolderOpen size={14} />Abrir carpeta de instancia</button>
                  <button className="workshop-action text-[#A1A1AA] hover:text-[#FAFAFA]" disabled={busyManage || isGameRunning || isPreparing} onClick={() => setDeleteTarget(managedInstance)}>
                    <Trash2 size={14} />Eliminar instancia
                  </button>
                </div>
              </div>}
          </div>
        </div>
      )}
      {worldsInstance && (
        <WorldsOptionsModal
          instance={worldsInstance}
          instances={bootstrap.instances}
          localVersions={bootstrap.localVersions}
          onClose={() => setWorldsInstance(null)}
          onConnectServer={(serverIp, target) => {
            const fallback = worldsInstance;
            setWorldsInstance(null);
            if (target) {
              void onLaunchGame(target.versionId, target.instanceFolder, serverIp);
            } else {
              void onLaunchGame(fallback.mcVersion, fallback.folderName, serverIp);
            }
          }}
        />
      )}
      <ImportInstanceModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImported={async (res) => {
          await onRefreshBootstrap();
          onSelectInstance(res.instanceFolder);
        }}
      />

      {mrpackModalOpen && managedInstance && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Importar y exportar .mrpack"
          className="fixed inset-0 z-[195] flex items-center justify-center bg-[#09090B]/88 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-[12px] border border-[#27272A] bg-[#111113] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-2 border-b border-[#1F1F23] pb-3">
              <div>
                <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                  Modpack .mrpack
                </h3>
                <p className="text-[11px] text-[#71717A]">{managedInstance.name}</p>
              </div>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setMrpackModalOpen(false)}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2.5 rounded-[9px] border border-[#1F1F23] bg-[#09090B] p-3.5 text-xs">
              <div className="font-medium text-[#FAFAFA]">Exportar esta instancia</div>
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#A1A1AA]">
                <input
                  type="checkbox"
                  checked={mrpackIncludeOverrides}
                  onChange={(e) => setMrpackIncludeOverrides(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#FAFAFA]"
                />
                <span>Incluir configuraciones y packs locales (overrides)</span>
              </label>
              <p className="text-[10.5px] text-[#71717A]">
                Excluye logs, crash-reports, capturas, cachés y sesiones automáticamente.
              </p>
              <button
                type="button"
                disabled={mrpackBusy}
                onClick={() => void handleExportMrpack()}
                className="obs-btn-primary cursor-pointer px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
              >
                {mrpackBusy ? "Exportando..." : "Exportar .mrpack"}
              </button>
            </div>

            <div className="space-y-2 rounded-[9px] border border-[#1F1F23] bg-[#09090B] p-3.5 text-xs">
              <div className="font-medium text-[#FAFAFA]">Importar un archivo .mrpack</div>
              <p className="text-[11px] text-[#71717A]">
                Valida dominios permitidos de Modrinth, hashes de integridad y rutas seguras antes de instalar.
              </p>
              <label className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-medium">
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Elegir .mrpack</span>
                <input
                  type="file"
                  accept=".mrpack,.zip"
                  hidden
                  disabled={mrpackBusy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    void handleImportMrpackFile(f);
                  }}
                />
              </label>
            </div>

            {mrpackStatus && (
              <div
                className={`rounded-[8px] border px-3 py-2 text-[11px] ${
                  mrpackStatus.ok
                    ? "border-[#27272A] bg-[#18181B] text-[#FAFAFA]"
                    : "border-[#FAFAFA]/40 bg-[#18181B] text-[#FAFAFA]"
                }`}
              >
                {mrpackStatus.text}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
