import React, { useEffect, useState } from "react";
import { Check, FolderOpen, FolderSearch, LoaderCircle, X } from "lucide-react";
import { appT } from "../../i18n/app";
import {
  detectExternalInstances,
  importExternalInstance,
  pickDirectory,
  type DetectedExternalInstance,
  type ImportInstanceResult,
  type ImportSelection,
} from "../../lib/tauri";

interface ImportInstanceModalProps {
  open: boolean;
  language?: string;
  onClose: () => void;
  onImported: (result: ImportInstanceResult) => Promise<void> | void;
}

export const ImportInstanceModal: React.FC<ImportInstanceModalProps> = ({
  open,
  language = "es",
  onClose,
  onImported,
}) => {
  const [detected, setDetected] = useState<DetectedExternalInstance[]>([]);
  const [scanning, setScanning] = useState(false);
  const [sourcePath, setSourcePath] = useState("");
  const [targetName, setTargetName] = useState("");
  const [mcVersion, setMcVersion] = useState("1.21.4");
  const [loader, setLoader] = useState("fabric");
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [selection, setSelection] = useState<ImportSelection>({
    worlds: true,
    mods: true,
    config: true,
    scripts: false,
    resourcepacks: true,
    shaders: true,
    screenshots: false,
    servers: true,
    options: true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportInstanceResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSummary(null);
    setScanning(true);
    void detectExternalInstances()
      .then((list) => {
        setDetected(list);
        if (list.length > 0 && !sourcePath) {
          const first = list[0];
          setSourcePath(first.path);
          setTargetName(first.name.replace(/\.minecraft/gi, "Minecraft"));
          if (first.mcVersion) setMcVersion(first.mcVersion);
        }
      })
      .catch(() => setDetected([]))
      .finally(() => setScanning(false));
  }, [open]);

  if (!open) return null;

  const chooseDetected = (item: DetectedExternalInstance) => {
    setSourcePath(item.path);
    setTargetName(item.name.replace(/\(\.minecraft\)/gi, "").trim() || "Instancia importada");
    if (item.mcVersion) setMcVersion(item.mcVersion);
    if (item.loader) setLoader(item.loader);
    setSelection({
      worlds: item.hasWorlds,
      mods: item.hasMods,
      config: item.hasConfig,
      scripts: item.hasScripts,
      resourcepacks: item.hasResourcepacks,
      shaders: item.hasShaders,
      screenshots: item.hasScreenshots,
      servers: item.hasServers,
      options: item.hasOptions,
    });
    setError(null);
    setSummary(null);
  };

  const handleBrowse = async () => {
    setError(null);
    try {
      const picked = await pickDirectory(sourcePath || null);
      if (picked) {
        setSourcePath(picked);
        const leaf = picked.split(/[\\/]/).filter(Boolean).pop();
        if (leaf && !targetName.trim()) {
          setTargetName(leaf);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRunImport = async () => {
    if (!sourcePath.trim()) {
      setError("Elige un origen detectado o una carpeta manual.");
      return;
    }
    if (!targetName.trim()) {
      setError("Escribe un nombre para la instancia en Nebula.");
      return;
    }
    const anySelected = Object.values(selection).some(Boolean);
    if (!anySelected) {
      setError("Marca al menos una categoría para copiar.");
      return;
    }
    setBusy(true);
    setError(null);
    setSummary(null);
    try {
      const res = await importExternalInstance({
        sourcePath: sourcePath.trim(),
        targetName: targetName.trim(),
        mcVersion: mcVersion.trim() || "1.21.4",
        loader,
        selection,
        overwriteExisting,
      });
      setSummary(res);
      await onImported(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Importar instancia y mundos"
      className="fixed inset-0 z-[190] flex items-center justify-center bg-[#09090B]/88 p-4"
    >
      <div className="w-full max-w-2xl rounded-[12px] border border-[#27272A] bg-[#111113] p-5 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-[#1F1F23] pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
              {appT(language, "importer.title")}
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A]">
              {appT(language, "importer.subtitle")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          {/* Orígenes detectados */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-[#A1A1AA]">
              <span className="inline-flex items-center gap-1.5">
                <FolderSearch className="h-3.5 w-3.5" />
                {appT(language, "importer.detected")}
              </span>
              {scanning && <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[#71717A]" />}
            </div>

            {detected.length > 0 ? (
              <div className="galaxy-scrollbar grid max-h-36 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                {detected.map((item) => {
                  const active = sourcePath === item.path;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => chooseDetected(item)}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-[8px] border px-3 py-2 text-left text-xs transition-colors ${
                        active
                          ? "border-[#FAFAFA]/60 bg-[#18181B]"
                          : "border-[#1F1F23] bg-[#09090B] hover:border-[#27272A]"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#FAFAFA]">{item.name}</div>
                        <div className="truncate text-[10px] text-[#71717A]">
                          {item.sourceLabel}
                          {item.mcVersion ? ` · ${item.mcVersion}` : ""}
                          {item.loader ? ` · ${item.loader}` : ""}
                          {item.ramMb ? ` · ${Math.round(item.ramMb / 1024)} GB` : ""}
                        </div>
                      </div>
                      {active && <Check className="h-3.5 w-3.5 shrink-0 text-[#FAFAFA]" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-[8px] border border-dashed border-[#27272A] bg-[#09090B] px-3 py-2 text-[11px] text-[#71717A]">
                {scanning
                  ? "Buscando launchers instalados..."
                  : "No se detectaron instancias externas. Puedes elegir una carpeta manualmente."}
              </p>
            )}
          </div>

          {/* Carpeta manual y destino */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
            <div className="space-y-1 sm:col-span-12">
              <span className="text-[11px] text-[#A1A1AA]">Carpeta de origen</span>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={sourcePath}
                  onChange={(e) => setSourcePath(e.target.value)}
                  placeholder="Ruta de .minecraft o de la instancia"
                  className="min-w-0 flex-1 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleBrowse()}
                  className="obs-btn-secondary inline-flex shrink-0 cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-medium"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  {appT(language, "importer.chooseFolder")}
                </button>
              </div>
            </div>

            <label className="space-y-1 sm:col-span-6">
              <span className="text-[11px] text-[#A1A1AA]">Nombre en Nebula</span>
              <input
                type="text"
                value={targetName}
                onChange={(e) => setTargetName(e.target.value)}
                placeholder="Mi instancia importada"
                className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
              />
            </label>

            <label className="space-y-1 sm:col-span-3">
              <span className="text-[11px] text-[#A1A1AA]">Versión MC</span>
              <input
                type="text"
                value={mcVersion}
                onChange={(e) => setMcVersion(e.target.value)}
                placeholder="1.21.4"
                className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
              />
            </label>

            <label className="space-y-1 sm:col-span-3">
              <span className="text-[11px] text-[#A1A1AA]">Loader</span>
              <select
                value={loader}
                onChange={(e) => setLoader(e.target.value)}
                className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
              >
                <option value="vanilla" className="bg-[#111113]">Vanilla</option>
                <option value="fabric" className="bg-[#111113]">Fabric</option>
                <option value="neoforge" className="bg-[#111113]">NeoForge</option>
                <option value="forge" className="bg-[#111113]">Forge</option>
                <option value="quilt" className="bg-[#111113]">Quilt</option>
              </select>
            </label>
          </div>

          {/* Casillas */}
          <div className="space-y-2 rounded-[9px] border border-[#1F1F23] bg-[#09090B] p-3.5">
            <div className="text-[11px] font-medium text-[#A1A1AA]">Qué deseas copiar</div>
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
              {(
                [
                  ["worlds", "Mundos (saves/)"],
                  ["mods", "Mods"],
                  ["config", "Config (config/ + defaultconfigs/)"],
                  ["scripts", "Scripts / KubeJS"],
                  ["resourcepacks", "Packs de recursos"],
                  ["shaders", "Shaders"],
                  ["screenshots", "Capturas (screenshots/)"],
                  ["servers", "Servidores (servers.dat)"],
                  ["options", "Opciones (options.txt)"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center gap-2 text-[#FAFAFA]">
                  <input
                    type="checkbox"
                    checked={selection[key]}
                    onChange={(e) =>
                      setSelection((prev) => ({ ...prev, [key]: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 accent-[#FAFAFA]"
                  />
                  <span className="text-[11px]">{label}</span>
                </label>
              ))}
            </div>
            <label className="mt-1 flex cursor-pointer items-center gap-2 border-t border-[#1F1F23] pt-2 text-[11px] text-[#A1A1AA]">
              <input
                type="checkbox"
                checked={overwriteExisting}
                onChange={(e) => setOverwriteExisting(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#FAFAFA]"
              />
              <span>Sobrescribir si ya existe un mundo o archivo con el mismo nombre</span>
            </label>
          </div>

          {error && (
            <div className="rounded-[8px] border border-[#FAFAFA]/40 bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA]">
              {error}
            </div>
          )}

          {summary && (
            <div className="rounded-[8px] border border-[#27272A] bg-[#18181B] px-3.5 py-2.5 text-xs text-[#FAFAFA]">
              <div className="font-medium">
                Importación completada en &ldquo;{summary.instanceName}&rdquo;
              </div>
              <p className="mt-1 text-[11px] text-[#A1A1AA]">
                {summary.worldsCopied} mundos · {summary.modsCopied} mods ·{" "}
                {summary.configCopied} config · {summary.scriptsCopied} scripts ·{" "}
                {summary.resourcepacksCopied} packs · {summary.shadersCopied} shaders ·{" "}
                {summary.screenshotsCopied} capturas
                {summary.serversCopied ? " · servers.dat" : ""}
                {summary.optionsCopied ? " · options.txt" : ""}
                {summary.skippedExisting > 0
                  ? ` · ${summary.skippedExisting} omitidos por ya existir`
                  : ""}
              </p>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-[#1F1F23] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="obs-btn-secondary cursor-pointer px-4 py-2 text-xs font-medium"
            >
              {summary ? appT(language, "common.close") : appT(language, "common.cancel")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunImport()}
              className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              {busy && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
              {busy ? "..." : appT(language, "importer.copyBtn")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
