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
  onConnectServer?: (serverIp: string) => void;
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
  onConnectServer,
}) => {
  const [tab, setTab] = useState<InstanceModalTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [worlds, setWorlds] = useState<SavedWorldSummary[]>([]);
  const [loadingWorlds, setLoadingWorlds] = useState(false);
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
  const [exportDest, setExportDest] = useState("");
  const [confirmDeleteWorld, setConfirmDeleteWorld] = useState<string | null>(null);
  const [confirmDeleteShot, setConfirmDeleteShot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setLoadingWorlds(true);
    setMsg(null);
    void listInstanceWorlds(instance.folderName)
      .then(setWorlds)
      .catch((err) => setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) }))
      .finally(() => setLoadingWorlds(false));

    void getGameOptions(instance.folderName)
      .then(setOptions)
      .catch((err) => setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) }));

    void listScreenshots(instance.folderName)
      .then(setScreenshots)
      .catch(() => setScreenshots([]));

    void listAllScreenshots()
      .then(setAllScreenshots)
      .catch(() => setAllScreenshots([]));

    void listInstanceServers(instance.folderName)
      .then(setServers)
      .catch(() => setServers([]));
  }, [instance.folderName]);

  const handleCopyShot = async (filename: string, targetFolder = instance.folderName) => {
    setBusy(true);
    setMsg(null);
    try {
      await copyScreenshot(targetFolder, filename);
      setMsg({ ok: true, text: `Captura "${filename}" copiada al portapapeles de Windows.` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleUploadShot = async (filename: string, targetFolder = instance.folderName) => {
    setBusy(true);
    setMsg(null);
    try {
      const url = await uploadScreenshotCatbox(targetFolder, filename);
      setMsg({ ok: true, text: `Subida a catbox.moe: ${url}` });
      void navigator.clipboard.writeText(url).catch(() => {});
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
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
    setMsg(null);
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
      setMsg({
        ok: true,
        text:
          editingServerIdx !== null
            ? "Servidor actualizado en servers.dat (backup .bak creado)."
            : "Servidor añadido a servers.dat (backup .bak creado si ya existía).",
      });
      resetServerForm();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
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
    setMsg(null);
    try {
      const updated = await addInstanceServer(instance.folderName, defaultName, cleanIp, null);
      setServers(updated);
      setMsg({ ok: true, text: `Guardado "${defaultName}" (${cleanIp}) en servers.dat.` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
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
  };

  const handleDeleteServer = async (idx: number, srv: SavedServerEntry) => {
    setBusy(true);
    setMsg(null);
    try {
      const updated = await deleteInstanceServer(instance.folderName, idx);
      setServers(updated);
      if (editingServerIdx === idx) resetServerForm();
      setMsg({ ok: true, text: `Eliminado "${srv.name}" de servers.dat.` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleMoveServer = async (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= servers.length) return;
    setBusy(true);
    setMsg(null);
    try {
      const updated = await reorderInstanceServers(instance.folderName, fromIdx, toIdx);
      setServers(updated);
      if (editingServerIdx === fromIdx) setEditingServerIdx(toIdx);
      else if (editingServerIdx === toIdx) setEditingServerIdx(fromIdx);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleBackup = async (worldFolder: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await backupWorld(instance.folderName, worldFolder);
      setMsg({
        ok: true,
        text: `Backup creado (${res.entriesCount} archivos, ${(res.sizeBytes / 1024).toFixed(1)} KB): ${res.outputPath}`,
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleBackupAllWorlds = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await backupAllWorlds(instance.folderName);
      setMsg({
        ok: true,
        text: `Backup global creado (${res.worldFolder}, ${res.entriesCount} archivos, ${(res.sizeBytes / 1024).toFixed(1)} KB): ${res.outputPath}`,
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteWorld = async (worldFolder: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await deleteWorld(instance.folderName, worldFolder);
      setConfirmDeleteWorld(null);
      setWorlds(await listInstanceWorlds(instance.folderName));
      setMsg({ ok: true, text: `Mundo "${worldFolder}" eliminado.` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteShot = async (
    filename: string,
    targetFolder = instance.folderName
  ) => {
    setBusy(true);
    setMsg(null);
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
      setMsg({ ok: true, text: `Captura "${filename}" eliminada.` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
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
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleExport = async (worldFolder: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await exportWorld(
        instance.folderName,
        worldFolder,
        exportDest.trim() || null
      );
      setMsg({
        ok: true,
        text: `Mundo exportado (${res.entriesCount} archivos): ${res.outputPath}`,
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOptions = async () => {
    if (!options) return;
    setBusy(true);
    setMsg(null);
    try {
      const saved = await saveGameOptions(instance.folderName, options);
      setOptions(saved);
      setMsg({
        ok: true,
        text: `options.txt guardado conservando las líneas desconocidas (${saved.totalLines} líneas).`,
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleFpsPreset = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const saved = await applyFpsPreset(instance.folderName);
      setOptions(saved);
      setMsg({
        ok: true,
        text: `Preset FPS aplicado (Render=4, Mipmaps=0, AO=off, VSync=off, ${saved.totalLines} líneas conservadas).`,
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={
        embedded
          ? "relative z-10 flex flex-1 flex-col overflow-hidden px-6 pb-6 pt-3"
          : "fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      }
    >
      <div
        className={
          embedded
            ? "galaxy-glass flex flex-1 flex-col overflow-hidden rounded-3xl shadow-2xl"
            : "galaxy-glass-strong flex max-h-[84vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl shadow-2xl"
        }
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-white">
              {embedded && tab === "servers"
                ? `Servidores · ${instance.name}`
                : `Utilidades · ${instance.name}`}
            </h2>
            <p className="font-mono text-[11px] text-slate-400">
              instances/{instance.folderName}
              {embedded && tab === "servers" ? "/servers.dat" : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap rounded-xl border border-white/10 bg-black/30 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTab("worlds")}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 font-medium ${
                  tab === "worlds" ? "bg-violet-500/35 text-white" : "text-slate-300"
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                Mundos ({worlds.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("options")}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 font-medium ${
                  tab === "options" ? "bg-violet-500/35 text-white" : "text-slate-300"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                options.txt
              </button>
              <button
                type="button"
                onClick={() => setTab("screenshots")}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 font-medium ${
                  tab === "screenshots" ? "bg-violet-500/35 text-white" : "text-slate-300"
                }`}
              >
                <Camera className="h-3.5 w-3.5" />
                Capturas ({screenshots.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("servers")}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 font-medium ${
                  tab === "servers" ? "bg-violet-500/35 text-white" : "text-slate-300"
                }`}
              >
                <Server className="h-3.5 w-3.5" />
                Servidores ({servers.length})
              </button>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {msg && (
          <div
            className={`mx-5 mt-3 rounded-xl border px-3 py-2 text-xs ${
              msg.ok
                ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-100"
                : "border-rose-400/35 bg-rose-500/15 text-rose-100"
            }`}
          >
            {msg.text}
          </div>
        )}

        {tab === "worlds" ? (
          <div className="galaxy-scrollbar flex-1 space-y-3 overflow-y-auto p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={busy || worlds.length === 0}
                onClick={() => void handleBackupAllWorlds()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Archive className="h-3.5 w-3.5" />
                Backup todos los mundos ({worlds.length})
              </button>
              <button
                type="button"
                onClick={() => void handleOpenFolder("saves")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-white/15"
              >
                <FolderOpen className="h-3.5 w-3.5 text-amber-200" />
                Abrir carpeta saves
              </button>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-[11px] text-slate-400">
                Ruta destino opcional para exportar (.zip) — si queda vacía usa <code>.nebula-launcher/exports/</code>
              </span>
              <input
                type="text"
                value={exportDest}
                onChange={(e) => setExportDest(e.target.value)}
                placeholder="C:/ruta/mi_mundo.zip (opcional)"
                className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 font-mono text-[11px] text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
              />
            </label>

            {loadingWorlds ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Leyendo saves/*/level.dat...
              </div>
            ) : worlds.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-black/25 py-8 text-center text-xs text-slate-400">
                No hay mundos guardados todavía en <code>saves/</code>.
              </div>
            ) : (
              worlds.map((w) => (
                <div
                  key={w.folderName}
                  className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-black/30 p-3.5 text-xs"
                >
                  {w.iconDataUrl ? (
                    <img
                      src={w.iconDataUrl}
                      alt={w.name}
                      className="h-14 w-14 shrink-0 rounded-xl border border-white/10 object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-violet-500/15">
                      <Globe className="h-6 w-6 text-violet-300" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-bold text-white">{w.name}</span>
                      <span className="rounded-md bg-violet-500/20 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                        {w.gameModeLabel}
                      </span>
                      <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] text-slate-300">
                        {w.versionName}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      Carpeta: <code>{w.folderName}</code> · {w.sizeMb.toFixed(2)} MB · Última partida:{" "}
                      {formatLastPlayed(w.lastPlayedMs)}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {confirmDeleteWorld === w.folderName ? (
                      <>
                        <span className="text-[10px] font-semibold text-rose-200">
                          ¿Eliminar?
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConfirmDeleteWorld(w.folderName)}
                          className="cursor-pointer rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                        >
                          Sí, eliminar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteWorld(null)}
                          className="cursor-pointer rounded-lg border border-white/15 bg-white/8 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/15"
                        >
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          title="Abrir carpeta del mundo"
                          onClick={() => void handleOpenFolder("world", w.folderName)}
                          className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/8 p-1.5 text-slate-200 hover:bg-white/15"
                        >
                          <FolderOpen className="h-3.5 w-3.5 text-amber-200" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleBackup(w.folderName)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          Backup ZIP
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleExport(w.folderName)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/20 px-3 py-1.5 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/30 disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Exportar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          title={`Eliminar mundo ${w.name}`}
                          aria-label={`Eliminar mundo ${w.name}`}
                          onClick={() => setConfirmDeleteWorld(w.folderName)}
                          className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-rose-400/30 bg-rose-500/15 p-1.5 text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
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
              <div className="py-8 text-center text-slate-400">Leyendo options.txt...</div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-300">Render Distance</span>
                    <input
                      type="number"
                      min={2}
                      max={32}
                      value={options.renderDistance}
                      onChange={(e) =>
                        setOptions({ ...options, renderDistance: Number(e.target.value) || 2 })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-300">Simulation Distance</span>
                    <input
                      type="number"
                      min={2}
                      max={32}
                      value={options.simulationDistance}
                      onChange={(e) =>
                        setOptions({ ...options, simulationDistance: Number(e.target.value) || 2 })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-300">Max FPS</span>
                    <input
                      type="number"
                      min={10}
                      max={260}
                      value={options.maxFps}
                      onChange={(e) =>
                        setOptions({ ...options, maxFps: Number(e.target.value) || 60 })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-300">Gamma (brillo)</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={5}
                      value={options.gamma}
                      onChange={(e) =>
                        setOptions({ ...options, gamma: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-300">FOV (escala MC)</span>
                    <input
                      type="number"
                      step={0.05}
                      value={options.fov}
                      onChange={(e) =>
                        setOptions({ ...options, fov: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-300">GUI Scale (0=Auto)</span>
                    <input
                      type="number"
                      min={0}
                      max={8}
                      value={options.guiScale}
                      onChange={(e) =>
                        setOptions({ ...options, guiScale: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-300">Sensibilidad</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0}
                      max={1}
                      value={options.mouseSensitivity}
                      onChange={(e) =>
                        setOptions({ ...options, mouseSensitivity: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-300">Volumen principal</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0}
                      max={1}
                      value={options.soundCategoryMaster}
                      onChange={(e) =>
                        setOptions({
                          ...options,
                          soundCategoryMaster: Number(e.target.value) || 0,
                        })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-300">Mipmaps (0–4)</span>
                    <input
                      type="number"
                      min={0}
                      max={4}
                      value={options.mipmapLevels}
                      onChange={(e) =>
                        setOptions({ ...options, mipmapLevels: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-white"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                    <input
                      type="checkbox"
                      checked={options.autoJump}
                      onChange={(e) => setOptions({ ...options, autoJump: e.target.checked })}
                      className="accent-violet-500"
                    />
                    Auto-Jump
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                    <input
                      type="checkbox"
                      checked={options.enableVsync}
                      onChange={(e) => setOptions({ ...options, enableVsync: e.target.checked })}
                      className="accent-violet-500"
                    />
                    VSync
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                    <input
                      type="checkbox"
                      checked={options.ao}
                      onChange={(e) => setOptions({ ...options, ao: e.target.checked })}
                      className="accent-violet-500"
                    />
                    Ambient Occlusion
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                    <input
                      type="checkbox"
                      checked={options.entityShadows}
                      onChange={(e) => setOptions({ ...options, entityShadows: e.target.checked })}
                      className="accent-violet-500"
                    />
                    Sombras de entidades
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
                  <span className="text-[11px] text-slate-400">
                    Líneas totales en options.txt: {options.totalLines} (claves no reconocidas se preservan).
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleFpsPreset()}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/25 disabled:opacity-50"
                    >
                      <Zap className="h-3.5 w-3.5 text-amber-300" />
                      Preset FPS
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveOptions()}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      Guardar options.txt
                    </button>
                  </div>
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
                <div className="flex rounded-xl border border-white/10 bg-black/35 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setShotScope("instance");
                      setLightboxIndex(null);
                    }}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 font-medium ${
                      shotScope === "instance" ? "bg-violet-500/35 text-white" : "text-slate-300"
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
                    className={`cursor-pointer rounded-lg px-2.5 py-1 font-medium ${
                      shotScope === "all" ? "bg-violet-500/35 text-white" : "text-slate-300"
                    }`}
                  >
                    Todas ({allScreenshots.length})
                  </button>
                </div>

                {shotScope === "all" && uniqueInstances.length > 0 && (
                  <select
                    value={shotInstanceFilter}
                    onChange={(e) => setShotInstanceFilter(e.target.value)}
                    className="rounded-xl border border-white/10 bg-black/45 px-2.5 py-1.5 text-[11px] text-white focus:border-violet-400 focus:outline-none"
                  >
                    <option value="all" className="bg-[#0b0d1d]">Todas las instancias</option>
                    {uniqueInstances.map(([folder, label]) => (
                      <option key={folder} value={folder} className="bg-[#0b0d1d]">
                        {label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleOpenFolder("screenshots")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 py-1.5 text-[11px] font-medium text-slate-100 hover:bg-white/15"
              >
                <FolderOpen className="h-3.5 w-3.5 text-amber-200" />
                Abrir carpeta capturas
              </button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={shotQuery}
                onChange={(e) => setShotQuery(e.target.value)}
                placeholder="Buscar captura por nombre o instancia..."
                className="w-full rounded-xl border border-white/10 bg-black/35 py-1.5 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
              />
            </div>

            {filteredShots.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-black/25 py-8 text-center text-slate-400">
                No se encontraron capturas <code>.png</code> para este filtro.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {filteredShots.map((shot, idx) => {
                  const rowKey = `${shot.instanceFolder}::${shot.filename}`;
                  return (
                  <div
                    key={rowKey}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-black/30"
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxIndex(idx)}
                      aria-label={`Ampliar ${shot.filename}`}
                      className="relative h-40 w-full cursor-zoom-in overflow-hidden bg-black/50 text-left"
                    >
                      {shot.previewDataUrl ? (
                        <img
                          src={shot.previewDataUrl}
                          alt={shot.filename}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center bg-black/40 text-slate-500">
                          Sin vista previa
                        </div>
                      )}
                      <span className="absolute right-2 top-2 rounded-lg bg-black/65 p-1.5 text-white opacity-0 transition group-hover:opacity-100">
                        <Maximize2 className="h-3.5 w-3.5" />
                      </span>
                      {shotScope === "all" && (
                        <span className="absolute bottom-2 left-2 rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-violet-200 backdrop-blur-sm">
                          {shot.instanceName}
                        </span>
                      )}
                    </button>
                    <div className="space-y-2 p-3">
                      <div className="truncate font-mono text-[11px] text-white">
                        {shot.filename}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {shot.width && shot.height ? `${shot.width}×${shot.height} · ` : ""}
                        {(shot.sizeBytes / 1024).toFixed(1)} KB · {formatLastPlayed(shot.createdMs)}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {confirmDeleteShot === rowKey ? (
                          <>
                            <span className="self-center text-[10px] font-semibold text-rose-200">
                              ¿Eliminar?
                            </span>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleConfirmDeleteShot(shot.filename, shot.instanceFolder)
                              }
                              className="cursor-pointer rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                            >
                              Sí, eliminar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteShot(null)}
                              className="cursor-pointer rounded-lg border border-white/15 bg-white/8 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/15"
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
                              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/8 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/15 disabled:opacity-50"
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
                              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                            >
                              <Upload className="h-3 w-3" />
                              catbox.moe
                            </button>
                            <button
                              type="button"
                              title="Revelar en el Explorador"
                              onClick={() =>
                                void revealScreenshot(shot.instanceFolder, shot.filename).catch(
                                  (err) =>
                                    setMsg({
                                      ok: false,
                                      text: err instanceof Error ? err.message : String(err),
                                    })
                                )
                              }
                              className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/8 p-1.5 text-slate-200 hover:bg-white/15"
                            >
                              <FolderOpen className="h-3.5 w-3.5 text-amber-200" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              title={`Eliminar ${shot.filename}`}
                              aria-label={`Eliminar ${shot.filename}`}
                              onClick={() => setConfirmDeleteShot(rowKey)}
                              className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-rose-400/30 bg-rose-500/15 p-1.5 text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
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
                    setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) })
                  )
                }
                onDelete={(item) => void handleConfirmDeleteShot(item.filename, item.instanceFolder)}
              />
            )}
          </div>
          );
        })() : (
          <div className="galaxy-scrollbar flex flex-1 flex-col gap-3 overflow-y-auto p-5 text-xs">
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
                placeholder="Ping SLP manual (ej. mc.hypixel.net:25565)"
                className="flex-1 rounded-xl border border-white/10 bg-black/35 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !customPingAddr.trim()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Ping
              </button>
            </form>

            {pings[customPingAddr.trim()] && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/30 bg-sky-500/10 p-3 text-xs">
                <span className="min-w-0 flex-1">
                  {(() => {
                    const p = pings[customPingAddr.trim()];
                    return p.online
                      ? `ONLINE · ${p.host}:${p.port} · ${p.latencyMs} ms · ${p.playersOnline ?? 0}/${p.playersMax ?? 0} · ${p.versionName ?? "?"} ${p.motd ? `— ${p.motd}` : ""}`
                      : `OFFLINE · ${p.error ?? "Sin respuesta"}`;
                  })()}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleQuickSaveFromPing(
                      customPingAddr.trim(),
                      pings[customPingAddr.trim()]
                    )
                  }
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <Plus className="h-3 w-3" />
                  Guardar en lista
                </button>
              </div>
            )}

            {/* Formulario Añadir / Editar servidor en servers.dat */}
            <form
              onSubmit={(e) => void handleSaveServerForm(e)}
              className="grid grid-cols-1 gap-2 rounded-2xl border border-white/10 bg-black/25 p-3 md:grid-cols-12"
            >
              <input
                type="text"
                required
                value={serverNameDraft}
                onChange={(e) => setServerNameDraft(e.target.value)}
                placeholder="Nombre (ej. Hypixel)"
                aria-label="Nombre del servidor"
                className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none md:col-span-3"
              />
              <input
                type="text"
                required
                value={serverIpDraft}
                onChange={(e) => setServerIpDraft(e.target.value)}
                placeholder="IP o dominio (ej. mc.hypixel.net)"
                aria-label="Dirección IP del servidor"
                className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none md:col-span-4"
              />
              <select
                value={serverTexturesDraft}
                onChange={(e) =>
                  setServerTexturesDraft(e.target.value as "prompt" | "yes" | "no")
                }
                aria-label="Paquetes de recursos del servidor"
                className="cursor-pointer rounded-xl border border-white/10 bg-black/45 px-2.5 py-2 text-xs text-white focus:border-violet-400 focus:outline-none md:col-span-2"
              >
                <option value="prompt" className="bg-[#0b0d1d]">Texturas: Preguntar</option>
                <option value="yes" className="bg-[#0b0d1d]">Texturas: Aceptar</option>
                <option value="no" className="bg-[#0b0d1d]">Texturas: Rechazar</option>
              </select>
              <div className="flex gap-1.5 md:col-span-3">
                <button
                  type="submit"
                  disabled={busy || !serverNameDraft.trim() || !serverIpDraft.trim()}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  {editingServerIdx !== null ? (
                    <>
                      <Save className="h-3.5 w-3.5" />
                      Guardar
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      Añadir
                    </>
                  )}
                </button>
                {editingServerIdx !== null && (
                  <button
                    type="button"
                    onClick={resetServerForm}
                    className="cursor-pointer rounded-xl border border-white/15 bg-white/8 px-2.5 py-2 text-xs text-slate-200 hover:bg-white/15"
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </form>

            {servers.length === 0 ? (
              <div className="flex min-h-[240px] flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/15 bg-black/20 px-6 py-10 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-violet-400/30 bg-violet-500/15 shadow-[0_0_28px_rgba(139,92,246,0.22)]">
                  <Server className="h-8 w-8 text-violet-300" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-white">Sin servidores guardados</h3>
                  <p className="max-w-sm text-xs text-slate-400">
                    Añade servidores desde el formulario de arriba o guárdalos rápido desde el ping SLP manual en <code>servers.dat</code>.
                  </p>
                </div>
              </div>
            ) : (
              servers.map((srv, idx) => {
                const p = pings[srv.ip];
                return (
                  <div
                    key={`${idx}-${srv.name}-${srv.ip}`}
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-black/30 p-3.5"
                  >
                    {(p?.favicon || srv.iconDataUrl) ? (
                      <img
                        src={p?.favicon || srv.iconDataUrl || ""}
                        alt={srv.name}
                        className="h-11 w-11 shrink-0 rounded-lg border border-white/10 bg-black/40"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-sky-500/15">
                        <Server className="h-5 w-5 text-sky-300" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-bold text-white">{srv.name}</span>
                        <code className="text-[10px] text-slate-400">{srv.ip}</code>
                        {srv.acceptTextures !== null && srv.acceptTextures !== undefined && (
                          <span className="rounded bg-white/8 px-1.5 py-0.5 text-[9px] text-slate-300">
                            {srv.acceptTextures ? "Texturas ✓" : "Texturas ✕"}
                          </span>
                        )}
                        {p && (
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                              p.online
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-rose-500/20 text-rose-200"
                            }`}
                          >
                            {p.online ? `${p.latencyMs} ms · ${p.playersOnline ?? 0}/${p.playersMax ?? 0}` : "Offline"}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-400">
                        {p?.online
                          ? `${p.versionName ?? "?"}${p.motd ? ` — ${p.motd}` : ""}`
                          : p?.error || "Pulsa Ping para consultar estado SLP."}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onConnectServer && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onConnectServer(srv.ip)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:brightness-110 disabled:opacity-50"
                        >
                          <Play className="h-3 w-3 fill-white" />
                          Entrar ahora
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handlePing(srv.ip)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Ping
                      </button>
                      <button
                        type="button"
                        disabled={busy || idx === 0}
                        title="Subir"
                        aria-label={`Subir ${srv.name}`}
                        onClick={() => void handleMoveServer(idx, idx - 1)}
                        className="cursor-pointer rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={busy || idx === servers.length - 1}
                        title="Bajar"
                        aria-label={`Bajar ${srv.name}`}
                        onClick={() => void handleMoveServer(idx, idx + 1)}
                        className="cursor-pointer rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        title="Editar"
                        aria-label={`Editar ${srv.name}`}
                        onClick={() => handleStartEditServer(idx, srv)}
                        className="cursor-pointer rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:border-sky-400/40 hover:text-sky-200 disabled:opacity-50"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        title="Eliminar"
                        aria-label={`Eliminar ${srv.name}`}
                        onClick={() => void handleDeleteServer(idx, srv)}
                        className="cursor-pointer rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-400 hover:border-rose-400/40 hover:text-rose-300 disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};
