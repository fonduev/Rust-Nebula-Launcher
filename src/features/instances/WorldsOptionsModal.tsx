import React, { useEffect, useState } from "react";
import { Archive, Download, Globe, Save, SlidersHorizontal, X, Zap } from "lucide-react";
import {
  applyFpsPreset,
  backupWorld,
  exportWorld,
  getGameOptions,
  listInstanceWorlds,
  saveGameOptions,
  type GameOptions,
  type SandboxInstance,
  type SavedWorldSummary,
} from "../../lib/tauri";

interface WorldsOptionsModalProps {
  instance: SandboxInstance;
  onClose: () => void;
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
  onClose,
}) => {
  const [tab, setTab] = useState<"worlds" | "options">("worlds");
  const [worlds, setWorlds] = useState<SavedWorldSummary[]>([]);
  const [loadingWorlds, setLoadingWorlds] = useState(false);
  const [options, setOptions] = useState<GameOptions | null>(null);
  const [exportDest, setExportDest] = useState("");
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
  }, [instance.folderName]);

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
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="galaxy-glass-strong flex max-h-[84vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-white">
              Mundos y Opciones · {instance.name}
            </h2>
            <p className="font-mono text-[11px] text-slate-400">
              instances/{instance.folderName}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-white/10 bg-black/30 p-0.5 text-xs">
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
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/15"
            >
              <X className="h-4 w-4" />
            </button>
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
                  <div className="flex shrink-0 items-center gap-1.5">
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
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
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
        )}
      </div>
    </div>
  );
};
