import { EmptyState, notify, Skeletons, useEscape } from "../../components/ui/Feedback";
import React, { useEffect, useState } from "react";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Camera,
  Copy,
  Download,
  FolderOpen,
  Globe,
  Maximize2,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { FloatingMenu } from "../../components/ui/FloatingMenu";
import {
  addInstanceServer,
  applyFpsPreset,
  backupAllWorlds,
  backupWorld,
  copyScreenshot,
  deleteInstanceServer,
  deleteScreenshot,
  deleteWorld,
  exportWorld,
  getGameOptions,
  listAllScreenshots,
  listInstanceServers,
  listInstanceWorlds,
  listScreenshots,
  openInstanceFolder,
  pingServerSlp,
  reorderInstanceServers,
  revealScreenshot,
  saveGameOptions,
  updateInstanceServer,
  uploadScreenshotCatbox,
  type GameOptions,
  type LocalVersionSummary,
  type MultiInstanceScreenshotEntry,
  type SandboxInstance,
  type SavedServerEntry,
  type SavedWorldSummary,
  type ScreenshotEntry,
  type ServerPingResult,
} from "../../lib/tauri";
import {
  ScreenshotsLightbox,
  type LightboxShotItem,
} from "../../components/screenshots/ScreenshotsLightbox";

export type InstanceModalTab = "worlds" | "options" | "screenshots" | "servers";

interface WorldsOptionsModalProps {
  instance: SandboxInstance;
  initialTab?: InstanceModalTab;
  onClose?: () => void;
  embedded?: boolean;
  instances?: SandboxInstance[];
  localVersions?: LocalVersionSummary[];
  onSelectInstance?: (folderName: string) => void;
  onConnectServer?: (
    serverIp: string,
    target?: { versionId: string; instanceFolder: string | null }
  ) => void;
}

function formatLastPlayed(ms: number): string {
  if (!ms || ms <= 0) return "Sin datos";
  return new Date(ms).toLocaleString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const WorldsOptionsModal: React.FC<WorldsOptionsModalProps> = ({
  instance,
  initialTab = "worlds",
  onClose,
  embedded = false,
  instances,
  localVersions,
  onSelectInstance,
  onConnectServer,
}) => {
  const [tab, setTab] = useState<InstanceModalTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [worlds, setWorlds] = useState<SavedWorldSummary[]>([]);
  const [options, setOptions] = useState<GameOptions | null>(null);
  const [screenshots, setScreenshots] = useState<ScreenshotEntry[]>([]);
  const [allScreenshots, setAllScreenshots] = useState<MultiInstanceScreenshotEntry[]>([]);
  const [shotScope, setShotScope] = useState<"instance" | "all">("instance");
  const [shotQuery, setShotQuery] = useState("");
  const [shotInstanceFilter, setShotInstanceFilter] = useState<string>("all");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [servers, setServers] = useState<SavedServerEntry[]>([]);
  const [pings, setPings] = useState<Record<string, ServerPingResult>>({});
  const [customPingAddr, setCustomPingAddr] = useState("");
  const [serverNameDraft, setServerNameDraft] = useState("");
  const [serverIpDraft, setServerIpDraft] = useState("");
  const [serverTexturesDraft, setServerTexturesDraft] = useState<"prompt" | "yes" | "no">("prompt");
  const [editingServerIdx, setEditingServerIdx] = useState<number | null>(null);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [serverMenuState, setServerMenuState] = useState<{
    idx: number;
    srv: SavedServerEntry;
    anchor: HTMLElement;
  } | null>(null);
  const [exportDest, setExportDest] = useState("");
  const [confirmDeleteWorld, setConfirmDeleteWorld] = useState<string | null>(null);
  const [confirmDeleteShot, setConfirmDeleteShot] = useState<string | null>(null);
  const [connectServerTarget, setConnectServerTarget] = useState<SavedServerEntry | null>(null);
  const [selectedLaunchKey, setSelectedLaunchKey] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEscape(lightboxIndex === null && (Boolean(connectServerTarget) || serverModalOpen || !embedded), () => {
    if (connectServerTarget) {
      setConnectServerTarget(null);
    } else if (serverModalOpen) {
      resetServerForm();
      setServerModalOpen(false);
    } else onClose?.();
  });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    const folder = instance.folderName;
    const load = async () => {
      if (tab === "servers") {
        const rows = await listInstanceServers(folder);
        if (active) setServers(rows);
      } else if (tab === "worlds") {
        const rows = await listInstanceWorlds(folder);
        if (active) setWorlds(rows);
      } else if (tab === "options") {
        const data = await getGameOptions(folder);
        if (active) setOptions(data);
      } else if (shotScope === "all") {
        const rows = await listAllScreenshots();
        if (active) setAllScreenshots(rows);
      } else {
        const rows = await listScreenshots(folder);
        if (active) setScreenshots(rows);
      }
    };
    void load().catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [instance.folderName, tab, shotScope, retry]);

  const handleCopyShot = async (filename: string, targetFolder = instance.folderName) => {
    setBusy(true);
    try {
      await copyScreenshot(targetFolder, filename);
      notify({ ok: true, text: `Captura "${filename}" copiada.` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleUploadShot = async (filename: string, targetFolder = instance.folderName) => {
    setBusy(true);
    try {
      const url = await uploadScreenshotCatbox(targetFolder, filename);
      notify({ ok: true, text: `Enlace copiado: ${url}` });
      void navigator.clipboard.writeText(url).catch(() => {});
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handlePing = async (addr: string) => {
    const clean = addr.trim();
    if (!clean) return;
    setBusy(true);
    try {
      const res = await pingServerSlp(clean);
      setPings((prev) => ({ ...prev, [clean]: res }));
    } finally {
      setBusy(false);
    }
  };

  const resetServerForm = () => {
    setServerNameDraft("");
    setServerIpDraft("");
    setServerTexturesDraft("prompt");
    setEditingServerIdx(null);
  };

  const texturesDraftToBool = (mode: "prompt" | "yes" | "no"): boolean | null => {
    if (mode === "yes") return true;
    if (mode === "no") return false;
    return null;
  };

  const handleSaveServerForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const accept = texturesDraftToBool(serverTexturesDraft);
      const updated =
        editingServerIdx !== null
          ? await updateInstanceServer(
              instance.folderName,
              editingServerIdx,
              serverNameDraft,
              serverIpDraft,
              accept
            )
          : await addInstanceServer(instance.folderName, serverNameDraft, serverIpDraft, accept);
      setServers(updated);
      notify({
        ok: true,
        text: editingServerIdx !== null ? "Servidor actualizado." : "Servidor añadido.",
      });
      resetServerForm();
      setServerModalOpen(false);
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const stripMcColorCodes = (raw: string) =>
    raw
      .replace(/§[0-9a-fk-or]/gi, "")
      .replace(/\s+/g, " ")
      .trim();

  const handleQuickSaveFromPing = async (addr: string, ping?: ServerPingResult) => {
    const cleanIp = addr.trim();
    if (!cleanIp) return;
    const rawMotdLine = ping?.motd?.split(/\r?\n/)[0] ?? "";
    const cleanMotd = stripMcColorCodes(rawMotdLine);
    const defaultName = (cleanMotd || ping?.host || cleanIp).slice(0, 48).trim();
    setBusy(true);
    try {
      const updated = await addInstanceServer(instance.folderName, defaultName, cleanIp, null);
      setServers(updated);
      notify({ ok: true, text: `Guardado "${defaultName}".` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleStartEditServer = (idx: number, srv: SavedServerEntry) => {
    setEditingServerIdx(idx);
    setServerNameDraft(srv.name);
    setServerIpDraft(srv.ip);
    setServerTexturesDraft(
      srv.acceptTextures === true ? "yes" : srv.acceptTextures === false ? "no" : "prompt"
    );
    setServerModalOpen(true);
  };

  const handleDeleteServer = async (idx: number, srv: SavedServerEntry) => {
    setBusy(true);
    try {
      const updated = await deleteInstanceServer(instance.folderName, idx);
      setServers(updated);
      if (editingServerIdx === idx) resetServerForm();
      notify({ ok: true, text: `Eliminado "${srv.name}".` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleMoveServer = async (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= servers.length) return;
    setBusy(true);
    try {
      const updated = await reorderInstanceServers(instance.folderName, fromIdx, toIdx);
      setServers(updated);
      if (editingServerIdx === fromIdx) setEditingServerIdx(toIdx);
      else if (editingServerIdx === toIdx) setEditingServerIdx(fromIdx);
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleBackup = async (worldFolder: string) => {
    setBusy(true);
    try {
      const res = await backupWorld(instance.folderName, worldFolder);
      notify({
        ok: true,
        text: `Respaldo creado (${res.entriesCount} archivos, ${(res.sizeBytes / 1024).toFixed(1)} KB).`,
      });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleBackupAllWorlds = async () => {
    setBusy(true);
    try {
      const res = await backupAllWorlds(instance.folderName);
      notify({
        ok: true,
        text: `Respaldo completo creado (${res.entriesCount} archivos, ${(res.sizeBytes / 1024).toFixed(1)} KB).`,
      });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteWorld = async (worldFolder: string) => {
    setBusy(true);
    try {
      await deleteWorld(instance.folderName, worldFolder);
      setConfirmDeleteWorld(null);
      setWorlds(await listInstanceWorlds(instance.folderName));
      notify({ ok: true, text: `Mundo "${worldFolder}" eliminado.` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteShot = async (
    filename: string,
    targetFolder = instance.folderName
  ) => {
    setBusy(true);
    try {
      await deleteScreenshot(targetFolder, filename);
      setConfirmDeleteShot(null);
      setLightboxIndex(null);
      const [instList, allList] = await Promise.all([
        listScreenshots(instance.folderName),
        listAllScreenshots(),
      ]);
      setScreenshots(instList);
      setAllScreenshots(allList);
      notify({ ok: true, text: `Captura "${filename}" eliminada.` });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleOpenFolder = async (
    target: "instance" | "mods" | "screenshots" | "saves" | "world",
    subName?: string
  ) => {
    try {
      await openInstanceFolder(instance.folderName, target, subName);
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleExport = async (worldFolder: string) => {
    setBusy(true);
    try {
      const res = await exportWorld(
        instance.folderName,
        worldFolder,
        exportDest.trim() || null
      );
      notify({
        ok: true,
        text: `Mundo exportado (${res.entriesCount} archivos).`,
      });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOptions = async () => {
    if (!options) return;
    setBusy(true);
    try {
      const saved = await saveGameOptions(instance.folderName, options);
      setOptions(saved);
      notify({ ok: true, text: "Opciones guardadas." });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleFpsPreset = async () => {
    setBusy(true);
    try {
      const saved = await applyFpsPreset(instance.folderName);
      setOptions(saved);
      notify({ ok: true, text: "Ajuste rápido de FPS aplicado." });
    } catch (err) {
      notify({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role={embedded ? undefined : "dialog"}
      aria-modal={embedded ? undefined : true}
      aria-label={instance.name}
      className={
        embedded
          ? "relative z-10 flex flex-1 flex-col overflow-hidden px-6 pb-6 pt-3"
          : "fixed inset-0 z-40 flex items-center justify-center bg-[#09090B]/82 p-4"
      }
    >
      <div
        className={
          embedded
            ? "flex flex-1 flex-col overflow-hidden rounded-[10px] border border-[#1F1F23] bg-[#111113]"
            : "flex max-h-[84vh] w-full max-w-3xl flex-col overflow-hidden rounded-[10px] border border-[#27272A] bg-[#111113] shadow-2xl"
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F1F23] px-5 py-3.5">
          {embedded && tab === "servers" ? (
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-lg font-semibold text-[#FAFAFA]">Servidores</h1>
              {instances && instances.length > 0 && onSelectInstance && (
                <select
                  value={instance.folderName}
                  onChange={(e) => onSelectInstance(e.target.value)}
                  aria-label="Instancia"
                  className="cursor-pointer rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-1 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                >
                  {instances.map((inst) => (
                    <option key={inst.folderName} value={inst.folderName} className="bg-[#111113]">
                      {inst.name} ({inst.mcVersion})
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <div>
              <h2 className="text-sm font-semibold text-[#FAFAFA]">{instance.name}</h2>
              <p className="tabular-nums text-[11px] text-[#71717A]">
                {instance.mcVersion} · {instance.loader}
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {embedded && tab === "servers" ? (
              <button hidden={!servers.length || loading || failed}
                type="button"
                onClick={() => {
                  resetServerForm();
                  setServerModalOpen(true);
                }}
                className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                Añadir servidor
              </button>
            ) : (
              <div className="flex flex-wrap rounded-[8px] border border-[#27272A] bg-[#09090B] p-0.5 text-xs">
                {(
                  [
                    { id: "worlds", label: "Mundos", icon: <Globe className="h-3.5 w-3.5" /> },
                    { id: "options", label: "Opciones", icon: <SlidersHorizontal className="h-3.5 w-3.5" /> },
                    { id: "screenshots", label: "Capturas", icon: <Camera className="h-3.5 w-3.5" /> },
                    { id: "servers", label: "Servidores", icon: <Server className="h-3.5 w-3.5" /> },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2.5 py-1 font-medium transition-colors ${
                      tab === t.id ? "bg-[#27272A] text-[#FAFAFA]" : "text-[#71717A] hover:text-[#FAFAFA]"
                    }`}
                  >
                    {t.icon}
                    <span className="tabular-nums">{t.label}</span>
                  </button>
                ))}
              </div>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {loading ? <div className="overflow-hidden p-5"><Skeletons count={5} /></div> : failed ? (
          <EmptyState icon={FolderOpen} text="No se pudo cargar esta sección." action="Reintentar" onClick={() => setRetry(v => v + 1)} />
        ) : tab === "worlds" ? (
          <div className="galaxy-scrollbar flex-1 space-y-3 overflow-y-auto p-5">
            {worlds.length > 0 && <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleBackupAllWorlds()}
                className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed"
              >
                <Archive className="h-3.5 w-3.5" />
                Respaldar todos ({worlds.length})
              </button>
              <button
                type="button"
                onClick={() => void handleOpenFolder("saves")}
                className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-medium"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Abrir carpeta
              </button>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-[11px] text-[#71717A]">
                Ruta de exportación opcional (.zip)
              </span>
              <input
                type="text"
                value={exportDest}
                onChange={(e) => setExportDest(e.target.value)}
                placeholder="Ruta al archivo .zip"
                className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-1.5 font-mono text-[11px] text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
              />
            </label>

            </>}
            {worlds.length === 0 ? (
              <EmptyState icon={Globe} text="Los mundos que crees en esta instancia aparecerán aquí."
                action="Abrir carpeta" onClick={() => void handleOpenFolder("saves")} />
            ) : (
              worlds.map((w) => (
                <div
                  key={w.folderName}
                  className="flex flex-wrap items-center gap-3 rounded-[10px] border border-[#1F1F23] bg-[#09090B] p-3.5 text-xs"
                >
                  {w.iconDataUrl ? (
                    <img
                      src={w.iconDataUrl}
                      alt={w.name}
                      className="h-12 w-12 shrink-0 rounded-[7px] border border-[#1F1F23] object-cover"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[7px] border border-[#1F1F23] bg-[#18181B]">
                      <Globe className="h-5 w-5 text-[#71717A]" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[#FAFAFA]">{w.name}</span>
                      <span className="rounded-[5px] border border-[#27272A] bg-[#18181B] px-1.5 py-0.5 text-[10px] text-[#A1A1AA]">
                        {w.gameModeLabel}
                      </span>
                      <span className="tabular-nums text-[10px] text-[#71717A]">{w.versionName}</span>
                    </div>
                    <div className="tabular-nums mt-1 text-[11px] text-[#71717A]">
                      {w.sizeMb.toFixed(2)} MB · {formatLastPlayed(w.lastPlayedMs)}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {confirmDeleteWorld === w.folderName ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConfirmDeleteWorld(w.folderName)}
                          className="cursor-pointer rounded-[7px] bg-[#27272A] px-2.5 py-1.5 text-[11px] font-semibold text-[#FAFAFA] disabled:opacity-50"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteWorld(null)}
                          className="obs-btn-secondary cursor-pointer px-2.5 py-1.5 text-[11px]"
                        >
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          title="Abrir carpeta"
                          onClick={() => void handleOpenFolder("world", w.folderName)}
                          className="obs-btn-secondary inline-flex cursor-pointer items-center justify-center p-1.5"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleBackup(w.folderName)}
                          className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-50"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          Respaldo
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleExport(w.folderName)}
                          className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Exportar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          title={`Eliminar ${w.name}`}
                          aria-label={`Eliminar mundo ${w.name}`}
                          onClick={() => setConfirmDeleteWorld(w.folderName)}
                          className="obs-btn-secondary inline-flex cursor-pointer items-center justify-center p-1.5 hover:border-[#FAFAFA]/60 hover:text-[#FAFAFA] disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : tab === "options" ? (
          <div className="galaxy-scrollbar flex-1 space-y-3 overflow-y-auto p-5 text-xs">
            {!options ? (
              <div className="py-8 text-center text-[#71717A]">Cargando opciones...</div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {(
                    [
                      { label: "Distancia de renderizado", key: "renderDistance", min: 2, max: 32, step: 1 },
                      { label: "Distancia de simulación", key: "simulationDistance", min: 2, max: 32, step: 1 },
                      { label: "FPS máximos", key: "maxFps", min: 10, max: 260, step: 1 },
                      { label: "Brillo", key: "gamma", min: 0, max: 5, step: 0.1 },
                      { label: "Campo de visión", key: "fov", min: 0, max: 1, step: 0.05 },
                      { label: "Escala de interfaz", key: "guiScale", min: 0, max: 8, step: 1 },
                      { label: "Sensibilidad", key: "mouseSensitivity", min: 0, max: 1, step: 0.05 },
                      { label: "Volumen principal", key: "soundCategoryMaster", min: 0, max: 1, step: 0.05 },
                      { label: "Mipmaps", key: "mipmapLevels", min: 0, max: 4, step: 1 },
                    ] as const
                  ).map((f) => (
                    <label key={f.key} className="space-y-1">
                      <span className="text-[11px] text-[#A1A1AA]">{f.label}</span>
                      <input
                        type="number"
                        min={f.min}
                        max={f.max}
                        step={f.step}
                        value={options[f.key]}
                        onChange={(e) =>
                          setOptions({ ...options, [f.key]: Number(e.target.value) || 0 })
                        }
                        className="tabular-nums w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                      />
                    </label>
                  ))}
                </div>

                <div className="flex flex-wrap gap-4 pt-2">
                  <label className="flex cursor-pointer items-center gap-2 text-[#FAFAFA]">
                    <input
                      type="checkbox"
                      checked={options.autoJump}
                      onChange={(e) => setOptions({ ...options, autoJump: e.target.checked })}
                      className="galaxy-checkbox"
                    />
                    Salto automático
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-[#FAFAFA]">
                    <input
                      type="checkbox"
                      checked={options.enableVsync}
                      onChange={(e) => setOptions({ ...options, enableVsync: e.target.checked })}
                      className="galaxy-checkbox"
                    />
                    VSync
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-[#FAFAFA]">
                    <input
                      type="checkbox"
                      checked={options.ao}
                      onChange={(e) => setOptions({ ...options, ao: e.target.checked })}
                      className="galaxy-checkbox"
                    />
                    Oclusión ambiental
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-[#FAFAFA]">
                    <input
                      type="checkbox"
                      checked={options.entityShadows}
                      onChange={(e) => setOptions({ ...options, entityShadows: e.target.checked })}
                      className="galaxy-checkbox"
                    />
                    Sombras de entidades
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#1F1F23] pt-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleFpsPreset()}
                    className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-medium disabled:opacity-50"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    Preset FPS
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveOptions()}
                    className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Guardar
                  </button>
                </div>
              </>
            )}
          </div>
        ) : tab === "screenshots" ? (() => {
          const baseItems: LightboxShotItem[] =
            shotScope === "all"
              ? allScreenshots
              : screenshots.map((s) => ({
                  ...s,
                  instanceFolder: instance.folderName,
                  instanceName: instance.name,
                }));
          const uniqueInstances = Array.from(
            new Map(allScreenshots.map((s) => [s.instanceFolder, s.instanceName])).entries()
          );
          const q = shotQuery.trim().toLowerCase();
          const filteredShots = baseItems.filter((s) => {
            if (shotScope === "all" && shotInstanceFilter !== "all" && s.instanceFolder !== shotInstanceFilter) {
              return false;
            }
            if (q && !s.filename.toLowerCase().includes(q) && !s.instanceName.toLowerCase().includes(q)) {
              return false;
            }
            return true;
          });
          return (
          <div className="galaxy-scrollbar flex-1 space-y-3 overflow-y-auto p-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-[8px] border border-[#27272A] bg-[#09090B] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setShotScope("instance");
                      setLightboxIndex(null);
                    }}
                    className={`cursor-pointer rounded-[6px] px-2.5 py-1 font-medium ${
                      shotScope === "instance" ? "bg-[#27272A] text-[#FAFAFA]" : "text-[#71717A]"
                    }`}
                  >
                    Esta instancia ({screenshots.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShotScope("all");
                      setLightboxIndex(null);
                    }}
                    className={`cursor-pointer rounded-[6px] px-2.5 py-1 font-medium ${
                      shotScope === "all" ? "bg-[#27272A] text-[#FAFAFA]" : "text-[#71717A]"
                    }`}
                  >
                    Todas ({allScreenshots.length})
                  </button>
                </div>

                {shotScope === "all" && uniqueInstances.length > 0 && (
                  <select
                    value={shotInstanceFilter}
                    onChange={(e) => setShotInstanceFilter(e.target.value)}
                    className="rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-1.5 text-[11px] text-[#FAFAFA]"
                  >
                    <option value="all" className="bg-[#111113]">Todas</option>
                    {uniqueInstances.map(([folder, label]) => (
                      <option key={folder} value={folder} className="bg-[#111113]">
                        {label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleOpenFolder("screenshots")}
                className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Abrir carpeta
              </button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
              <input
                type="text"
                value={shotQuery}
                onChange={(e) => setShotQuery(e.target.value)}
                placeholder="Buscar capturas..."
                className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] py-1.5 pl-9 pr-3 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
              />
            </div>

            {filteredShots.length === 0 ? (
              <div className="rounded-[10px] border border-dashed border-[#27272A] bg-[#09090B] py-10 text-center text-[#71717A]">
                Aún no hay capturas.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {filteredShots.map((shot, idx) => {
                  const rowKey = `${shot.instanceFolder}::${shot.filename}`;
                  return (
                  <div
                    key={rowKey}
                    className="group flex flex-col overflow-hidden rounded-[10px] border border-[#1F1F23] bg-[#09090B]"
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxIndex(idx)}
                      aria-label={`Ampliar ${shot.filename}`}
                      className="relative h-40 w-full cursor-zoom-in overflow-hidden bg-[#111113] text-left"
                    >
                      {shot.previewDataUrl ? (
                        <img
                          src={shot.previewDataUrl}
                          alt={shot.filename}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-[#71717A]">
                          Sin vista previa
                        </div>
                      )}
                      <span className="absolute right-2 top-2 rounded-[6px] bg-[#09090B]/80 p-1.5 text-[#FAFAFA] opacity-0 transition group-hover:opacity-100">
                        <Maximize2 className="h-3.5 w-3.5" />
                      </span>
                      {shotScope === "all" && (
                        <span className="absolute bottom-2 left-2 rounded-[5px] bg-[#09090B]/85 px-2 py-0.5 text-[10px] font-medium text-[#FAFAFA]">
                          {shot.instanceName}
                        </span>
                      )}
                    </button>
                    <div className="space-y-2 p-3">
                      <div className="truncate font-mono text-[11px] text-[#FAFAFA]">
                        {shot.filename}
                      </div>
                      <div className="tabular-nums text-[10px] text-[#71717A]">
                        {shot.width && shot.height ? `${shot.width}×${shot.height} · ` : ""}
                        {(shot.sizeBytes / 1024).toFixed(1)} KB
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {confirmDeleteShot === rowKey ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleConfirmDeleteShot(shot.filename, shot.instanceFolder)
                              }
                              className="cursor-pointer rounded-[7px] bg-[#27272A] px-2.5 py-1.5 text-[11px] font-semibold text-[#FAFAFA] disabled:opacity-50"
                            >
                              Confirmar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteShot(null)}
                              className="obs-btn-secondary cursor-pointer px-2.5 py-1.5 text-[11px]"
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleCopyShot(shot.filename, shot.instanceFolder)}
                              className="obs-btn-secondary inline-flex flex-1 cursor-pointer items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-50"
                            >
                              <Copy className="h-3 w-3" />
                              Copiar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleUploadShot(shot.filename, shot.instanceFolder)
                              }
                              className="obs-btn-secondary inline-flex flex-1 cursor-pointer items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-50"
                            >
                              <Upload className="h-3 w-3" />
                              Subir
                            </button>
                            <button
                              type="button"
                              title="Mostrar en el Explorador"
                              onClick={() =>
                                void revealScreenshot(shot.instanceFolder, shot.filename).catch(
                                  (err) =>
                                    notify({
                                      ok: false,
                                      text: err instanceof Error ? err.message : String(err),
                                    })
                                )
                              }
                              className="obs-btn-secondary inline-flex cursor-pointer items-center justify-center p-1.5"
                            >
                              <FolderOpen className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              title={`Eliminar ${shot.filename}`}
                              aria-label={`Eliminar ${shot.filename}`}
                              onClick={() => setConfirmDeleteShot(rowKey)}
                              className="obs-btn-secondary inline-flex cursor-pointer items-center justify-center p-1.5 hover:border-[#FAFAFA]/60 hover:text-[#FAFAFA] disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}

            {lightboxIndex !== null && (
              <ScreenshotsLightbox
                items={filteredShots}
                index={lightboxIndex}
                onChangeIndex={setLightboxIndex}
                onClose={() => setLightboxIndex(null)}
                onCopy={(item) => void handleCopyShot(item.filename, item.instanceFolder)}
                onReveal={(item) =>
                  void revealScreenshot(item.instanceFolder, item.filename).catch((err) =>
                    notify({ ok: false, text: err instanceof Error ? err.message : String(err) })
                  )
                }
                onDelete={(item) => void handleConfirmDeleteShot(item.filename, item.instanceFolder)}
              />
            )}
          </div>
          );
        })() : (
          <div className="galaxy-scrollbar flex flex-1 flex-col gap-2.5 overflow-y-auto p-5 text-xs">
            {!embedded && servers.length > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    resetServerForm();
                    setServerModalOpen(true);
                  }}
                  className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Añadir servidor
                </button>
              </div>
            )}

            {servers.length === 0 ? (
              <EmptyState icon={Server} text="Guarda tu primer servidor para conectarte desde aquí."
                action="Añadir servidor" onClick={() => { resetServerForm(); setServerModalOpen(true); }} />
            ) : (
              servers.map((srv, idx) => {
                const p = pings[srv.ip];
                const menuOpenHere = serverMenuState?.idx === idx;
                return (
                  <div
                    key={`${idx}-${srv.name}-${srv.ip}`}
                    className="group flex flex-wrap items-center gap-3 rounded-[10px] border border-[#1F1F23] bg-[#09090B] p-3.5 transition-colors hover:border-[#27272A] hover:bg-[#111113]"
                  >
                    {(p?.favicon || srv.iconDataUrl) ? (
                      <img
                        src={p?.favicon || srv.iconDataUrl || ""}
                        alt={srv.name}
                        className="h-10 w-10 shrink-0 rounded-[7px] border border-[#1F1F23] bg-[#111113]"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[7px] border border-[#1F1F23] bg-[#18181B]">
                        <Server className="h-4 w-4 text-[#71717A]" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-[#FAFAFA]">{srv.name}</span>
                        <span className="font-mono text-[11px] text-[#71717A]">{srv.ip}</span>
                        {p && (
                          <span className="tabular-nums inline-flex items-center gap-1.5 text-[10px] text-[#A1A1AA]">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                p.online ? "bg-[#FAFAFA]" : "bg-[#27272A]"
                              }`}
                            />
                            {p.online ? `${p.latencyMs} ms · ${p.playersOnline ?? 0}/${p.playersMax ?? 0}` : "Offline"}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[#71717A]">
                        {p?.online
                          ? `${p.versionName ?? "?"}${p.motd ? ` — ${stripMcColorCodes(p.motd)}` : ""}`
                          : p?.error || "Listo para conectar"}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {onConnectServer && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            const instList = instances && instances.length > 0 ? instances : [instance];
                            const vanillaList = (localVersions ?? []).filter(
                              (v) => v.isVanilla && v.clientJarExists
                            );
                            if (instList.length <= 1 && vanillaList.length === 0) {
                              onConnectServer(srv.ip, {
                                versionId: instance.mcVersion,
                                instanceFolder: instance.folderName,
                              });
                              return;
                            }
                            const defaultInst =
                              instList.find(
                                (it) => it.folderName === instance.folderName && it.isSupportedPhase1
                              ) ?? instList.find((it) => it.isSupportedPhase1);
                            if (defaultInst) {
                              setSelectedLaunchKey(`inst:${defaultInst.folderName}`);
                            } else if (vanillaList.length > 0) {
                              setSelectedLaunchKey(`vanilla:${vanillaList[0].id}`);
                            } else {
                              setSelectedLaunchKey("");
                            }
                            setConnectServerTarget(srv);
                          }}
                          className={`obs-btn-primary inline-flex h-8 cursor-pointer items-center gap-1.5 px-3 text-[11px] font-semibold transition-opacity duration-150 disabled:opacity-50 ${
                            menuOpenHere
                              ? "opacity-100"
                              : "opacity-0 group-hover:opacity-100 focus:opacity-100"
                          }`}
                        >
                          <Play className="h-3 w-3 fill-current" />
                          Entrar
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        title="Ping"
                        aria-label={`Ping a ${srv.name}`}
                        onClick={() => void handlePing(srv.ip)}
                        className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[#A1A1AA] transition-all hover:bg-[#27272A] hover:text-[#FAFAFA] disabled:opacity-50 ${
                          menuOpenHere
                            ? "opacity-100"
                            : "opacity-0 group-hover:opacity-100 focus:opacity-100"
                        }`}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Más acciones para ${srv.name}`}
                        aria-haspopup="menu"
                        aria-expanded={menuOpenHere}
                        onClick={(e) => {
                          e.stopPropagation();
                          const el = e.currentTarget;
                          setServerMenuState((prev) =>
                            prev?.idx === idx ? null : { idx, srv, anchor: el }
                          );
                        }}
                        className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[#A1A1AA] transition-colors hover:bg-[#27272A] hover:text-[#FAFAFA] ${
                          menuOpenHere ? "bg-[#27272A] text-[#FAFAFA]" : "opacity-70 group-hover:opacity-100"
                        }`}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}

            <FloatingMenu
              open={Boolean(serverMenuState)}
              anchorEl={serverMenuState?.anchor ?? null}
              onClose={() => setServerMenuState(null)}
              items={
                serverMenuState
                  ? [
                      {
                        label: "Subir",
                        icon: <ArrowUp className="h-3.5 w-3.5" />,
                        disabled: busy || serverMenuState.idx === 0,
                        onClick: () =>
                          void handleMoveServer(serverMenuState.idx, serverMenuState.idx - 1),
                      },
                      {
                        label: "Bajar",
                        icon: <ArrowDown className="h-3.5 w-3.5" />,
                        disabled: busy || serverMenuState.idx === servers.length - 1,
                        onClick: () =>
                          void handleMoveServer(serverMenuState.idx, serverMenuState.idx + 1),
                      },
                      {
                        label: "Editar",
                        icon: <Pencil className="h-3.5 w-3.5" />,
                        dividerBefore: true,
                        onClick: () =>
                          handleStartEditServer(serverMenuState.idx, serverMenuState.srv),
                      },
                      {
                        label: "Eliminar",
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        danger: true,
                        onClick: () =>
                          void handleDeleteServer(serverMenuState.idx, serverMenuState.srv),
                      },
                    ]
                  : []
              }
            />

            {/* Modal Añadir / Editar servidor + Ping manual */}
            {serverModalOpen && (
              <div
                role="dialog" aria-label="Servidor" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090B]/84 p-4"
                onClick={() => {
                  resetServerForm();
                  setServerModalOpen(false);
                }}
              >
                <div
                  className="w-full max-w-lg space-y-4 rounded-[10px] border border-[#27272A] bg-[#111113] p-5 shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between border-b border-[#1F1F23] pb-3">
                    <h3 className="text-sm font-semibold text-[#FAFAFA]">
                      {editingServerIdx !== null ? "Editar servidor" : "Añadir servidor"}
                    </h3>
                    <button
                      type="button"
                      aria-label="Cerrar modal"
                      onClick={() => {
                        resetServerForm();
                        setServerModalOpen(false);
                      }}
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <form onSubmit={(e) => void handleSaveServerForm(e)} className="space-y-3">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#A1A1AA]">Nombre</span>
                      <input
                        type="text"
                        required
                        value={serverNameDraft}
                        onChange={(e) => setServerNameDraft(e.target.value)}
                        placeholder="Ej. Hypixel"
                        className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#A1A1AA]">Dirección IP o dominio</span>
                      <input
                        type="text"
                        required
                        value={serverIpDraft}
                        onChange={(e) => setServerIpDraft(e.target.value)}
                        placeholder="mc.hypixel.net"
                        className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 font-mono text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#A1A1AA]">Paquetes de recursos</span>
                      <select
                        value={serverTexturesDraft}
                        onChange={(e) =>
                          setServerTexturesDraft(e.target.value as "prompt" | "yes" | "no")
                        }
                        className="w-full cursor-pointer rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                      >
                        <option value="prompt" className="bg-[#111113]">Preguntar</option>
                        <option value="yes" className="bg-[#111113]">Aceptar</option>
                        <option value="no" className="bg-[#111113]">Rechazar</option>
                      </select>
                    </label>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          resetServerForm();
                          setServerModalOpen(false);
                        }}
                        className="obs-btn-secondary cursor-pointer px-3.5 py-2 text-xs font-medium"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={busy || !serverNameDraft.trim() || !serverIpDraft.trim()}
                        className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50"
                      >
                        <Save className="h-3.5 w-3.5" />
                        {editingServerIdx !== null ? "Guardar cambios" : "Añadir"}
                      </button>
                    </div>
                  </form>

                  {editingServerIdx === null && (
                    <div className="space-y-2 border-t border-[#1F1F23] pt-3">
                      <div className="text-[11px] font-medium text-[#71717A]">
                        Probar servidor (ping manual)
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handlePing(customPingAddr);
                        }}
                        className="flex gap-2"
                      >
                        <input
                          type="text"
                          value={customPingAddr}
                          onChange={(e) => setCustomPingAddr(e.target.value)}
                          placeholder="mc.hypixel.net"
                          className="flex-1 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-1.5 font-mono text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={busy || !customPingAddr.trim()}
                          className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Ping
                        </button>
                      </form>
                      {pings[customPingAddr.trim()] && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[7px] border border-[#27272A] bg-[#09090B] p-2.5 text-[11px]">
                          <span className="flex min-w-0 flex-1 items-center gap-2 text-[#FAFAFA]">
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                pings[customPingAddr.trim()].online ? "bg-[#FAFAFA]" : "bg-[#27272A]"
                              }`}
                            />
                            {(() => {
                              const p = pings[customPingAddr.trim()];
                              return p.online
                                ? `${p.latencyMs} ms · ${p.playersOnline ?? 0}/${p.playersMax ?? 0} · ${p.versionName ?? "?"}`
                                : `Sin respuesta · ${p.error ?? ""}`;
                            })()}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleQuickSaveFromPing(
                                customPingAddr.trim(),
                                pings[customPingAddr.trim()]
                              ).then(() => setServerModalOpen(false))
                            }
                            className="obs-btn-secondary cursor-pointer px-2.5 py-1 text-[11px] font-medium disabled:opacity-50"
                          >
                            Guardar en lista
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Modal selector de instancia o versión MC al entrar a un servidor */}
            {connectServerTarget && onConnectServer && (() => {
              const instList = instances && instances.length > 0 ? instances : [instance];
              const vanillaList = (localVersions ?? []).filter(
                (v) => v.isVanilla && v.clientJarExists
              );
              const cachedPing = pings[connectServerTarget.ip];
              const handleConfirmJoin = () => {
                if (selectedLaunchKey.startsWith("inst:")) {
                  const folder = selectedLaunchKey.slice(5);
                  const chosen = instList.find((it) => it.folderName === folder);
                  if (!chosen || !chosen.isSupportedPhase1) return;
                  const ip = connectServerTarget.ip;
                  setConnectServerTarget(null);
                  onConnectServer(ip, {
                    versionId: chosen.mcVersion,
                    instanceFolder: chosen.folderName,
                  });
                } else if (selectedLaunchKey.startsWith("vanilla:")) {
                  const verId = selectedLaunchKey.slice(8);
                  const chosen = vanillaList.find((v) => v.id === verId);
                  if (!chosen) return;
                  const ip = connectServerTarget.ip;
                  setConnectServerTarget(null);
                  onConnectServer(ip, {
                    versionId: chosen.id,
                    instanceFolder: null,
                  });
                }
              };

              return (
                <div
                  role="dialog"
                  aria-label={`Entrar a ${connectServerTarget.name}`}
                  aria-modal="true"
                  className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090B]/84 p-4"
                  onClick={() => setConnectServerTarget(null)}
                >
                  <div
                    className="flex max-h-[82vh] w-full max-w-md flex-col gap-4 rounded-[10px] border border-[#27272A] bg-[#111113] p-5 shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-start justify-between gap-3 border-b border-[#1F1F23] pb-3">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-[#FAFAFA]">
                          Entrar a {connectServerTarget.name}
                        </h3>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-[#71717A]">
                          {connectServerTarget.ip}
                          {cachedPing?.online && cachedPing.versionName
                            ? ` · ${cachedPing.versionName}`
                            : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="Cerrar selector"
                        onClick={() => setConnectServerTarget(null)}
                        className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="galaxy-scrollbar flex-1 space-y-4 overflow-y-auto pr-1">
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-medium text-[#A1A1AA]">
                          Elige con qué instancia entrar
                        </div>
                        <div className="space-y-1.5">
                          {instList.map((inst) => {
                            const key = `inst:${inst.folderName}`;
                            const selected = selectedLaunchKey === key;
                            return (
                              <button
                                key={key}
                                type="button"
                                disabled={!inst.isSupportedPhase1}
                                onClick={() => setSelectedLaunchKey(key)}
                                className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[8px] border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                                  selected
                                    ? "border-[#FAFAFA] bg-[#18181B]"
                                    : "border-[#1F1F23] bg-[#09090B] hover:border-[#2E2E34] hover:bg-[#18181B]"
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-xs font-medium text-[#FAFAFA]">
                                    {inst.name}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-2 text-[10px] text-[#71717A]">
                                    <span className="capitalize">{inst.loader}</span>
                                    <span className="tabular-nums">{inst.mcVersion}</span>
                                    {!inst.isSupportedPhase1 && <span>· Pendiente</span>}
                                  </div>
                                </div>
                                <span
                                  className={`h-3.5 w-3.5 shrink-0 rounded-full border ${
                                    selected
                                      ? "border-[#FAFAFA] bg-[#FAFAFA] shadow-[inset_0_0_0_3px_#18181B]"
                                      : "border-[#3F3F46]"
                                  }`}
                                />
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {vanillaList.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-medium text-[#A1A1AA]">
                            O con una versión Vanilla instalada
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {vanillaList.map((ver) => {
                              const key = `vanilla:${ver.id}`;
                              const selected = selectedLaunchKey === key;
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  onClick={() => setSelectedLaunchKey(key)}
                                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-[8px] border px-3 py-2 text-left transition-colors ${
                                    selected
                                      ? "border-[#FAFAFA] bg-[#18181B]"
                                      : "border-[#1F1F23] bg-[#09090B] hover:border-[#2E2E34] hover:bg-[#18181B]"
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="tabular-nums truncate text-xs font-medium text-[#FAFAFA]">
                                      {ver.id}
                                    </div>
                                    <div className="text-[10px] text-[#71717A]">Vanilla</div>
                                  </div>
                                  <span
                                    className={`h-3.5 w-3.5 shrink-0 rounded-full border ${
                                      selected
                                        ? "border-[#FAFAFA] bg-[#FAFAFA] shadow-[inset_0_0_0_3px_#18181B]"
                                        : "border-[#3F3F46]"
                                    }`}
                                  />
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 border-t border-[#1F1F23] pt-3">
                      <button
                        type="button"
                        onClick={() => setConnectServerTarget(null)}
                        className="obs-btn-secondary cursor-pointer px-3.5 py-2 text-xs font-medium"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={!selectedLaunchKey}
                        onClick={handleConfirmJoin}
                        className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Entrar
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
};
