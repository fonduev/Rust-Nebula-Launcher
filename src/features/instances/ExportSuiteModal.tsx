import React, { useEffect, useState } from "react";
import { Download, FolderPlus, LoaderCircle, X } from "lucide-react";
import {
  exportUniversal,
  getCurseForgeProxyStatus,
  importUniversalPackBase64,
  listInstanceWorlds,
  pickDirectory,
  pickSaveFile,
  type ExportFormatId,
  type ExportSuiteResult,
  type SandboxInstance,
  type SavedWorldSummary,
} from "../../lib/tauri";

interface ExportSuiteModalProps {
  open: boolean;
  instance: SandboxInstance;
  gameRunning: boolean;
  onClose: () => void;
  onImported: (folderName: string) => Promise<void> | void;
}

const FORMATS: { id: ExportFormatId; label: string; ext: string; note: string }[] = [
  { id: "mrpack", label: "Modrinth (.mrpack)", ext: "mrpack", note: "Estándar ligero con hashes SHA-1/SHA-512." },
  { id: "curseforge", label: "CurseForge (.zip)", ext: "zip", note: "manifest.json + overrides (sin IDs inventados)." },
  { id: "prism", label: "Prism / MultiMC", ext: "zip", note: "Sin rutas absolutas de Java ni cuentas." },
  { id: "gdlpack", label: "GDLauncher (.gdlpack)", ext: "gdlpack", note: "gdlpack.json con hashes y overrides." },
  { id: "server", label: "Server Pack", ext: "zip", note: "Filtra mods solo-cliente e incluye start.sh/bat." },
  { id: "backup", label: "Respaldo portable", ext: "zip", note: "Copia offline completa para uso personal." },
  { id: "world", label: "Mundo individual", ext: "zip", note: "Exporta un mundo de saves/ por separado." },
  { id: "modlist", label: "Lista de mods", ext: "md", note: "HTML, Markdown, CSV, JSON o TXT." },
];

export const ExportSuiteModal: React.FC<ExportSuiteModalProps> = ({
  open,
  instance,
  gameRunning,
  onClose,
  onImported,
}) => {
  const [format, setFormat] = useState<ExportFormatId>("mrpack");
  const [outputPath, setOutputPath] = useState("");
  const [cfConfigured, setCfConfigured] = useState(false);
  const [worlds, setWorlds] = useState<SavedWorldSummary[]>([]);
  const [worldName, setWorldName] = useState("");
  const [modlistFormat, setModlistFormat] = useState<"html" | "md" | "csv" | "json" | "txt">("md");
  const [serverAsFolder, setServerAsFolder] = useState(false);
  const [includeUnresolved, setIncludeUnresolved] = useState(true);
  const [confirmedRunningSaves, setConfirmedRunningSaves] = useState(false);
  const [includeLogs, setIncludeLogs] = useState(false);
  const [checks, setChecks] = useState({
    mods: true,
    config: true,
    defaultconfigs: true,
    kubejs: false,
    scripts: false,
    datapacks: false,
    resourcepacks: true,
    shaderpacks: true,
    options: true,
    servers: false,
    saves: false,
    screenshots: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExportSuiteResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setResult(null);
    setOutputPath("");
    setConfirmedRunningSaves(false);
    void getCurseForgeProxyStatus()
      .then((s) => setCfConfigured(Boolean(s.configured)))
      .catch(() => setCfConfigured(false));
    void listInstanceWorlds(instance.folderName)
      .then((list) => {
        setWorlds(list);
        if (list.length > 0) setWorldName(list[0].folderName);
      })
      .catch(() => setWorlds([]));
  }, [open, instance.folderName]);

  if (!open) return null;

  const currentMeta = FORMATS.find((f) => f.id === format) ?? FORMATS[0];

  const handleChooseDest = async () => {
    setError(null);
    try {
      if (format === "server" && serverAsFolder) {
        const dir = await pickDirectory(null);
        if (dir) setOutputPath(dir);
      } else {
        const ext = format === "modlist" ? modlistFormat : currentMeta.ext;
        const picked = await pickSaveFile(`${instance.name}-${format}.${ext}`, ext);
        if (picked) setOutputPath(picked);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExport = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await exportUniversal(instance.folderName, {
        format,
        outputPath: outputPath.trim() || null,
        includeMods: checks.mods,
        includeConfig: checks.config,
        includeDefaultconfigs: checks.defaultconfigs,
        includeKubejs: checks.kubejs,
        includeScripts: checks.scripts,
        includeDatapacks: checks.datapacks,
        includeResourcepacks: checks.resourcepacks,
        includeShaderpacks: checks.shaderpacks,
        includeOptions: checks.options,
        includeServers: checks.servers,
        includeSaves: checks.saves,
        includeScreenshots: checks.screenshots,
        includeLogs,
        includeUnresolvedInOverrides: includeUnresolved,
        serverOutputAsFolder: serverAsFolder,
        worldName: format === "world" ? worldName : null,
        modlistFormat,
        gameRunning,
        confirmedRunningSaves,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportPack = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const res = await importUniversalPackBase64(btoa(binary), null);
      await onImported(res.instanceFolder);
      setResult({
        format: res.format,
        outputPath: `Importado como "${res.name}" (${res.loader} ${res.mcVersion})`,
        entriesCount: res.downloadedMods + res.extractedOverrides,
        sizeBytes: 0,
        skippedClientMods: [],
        ambiguousMods: [],
        unresolvedMods: [],
        warnings: res.warnings,
      });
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
      aria-label="Exportar instancia"
      className="fixed inset-0 z-[195] flex items-center justify-center bg-[#09090B]/88 p-4"
    >
      <div className="galaxy-scrollbar max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[12px] border border-[#27272A] bg-[#111113] p-5 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-[#1F1F23] pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
              Exportar e importar paquetes
            </h2>
            <p className="text-[11px] text-[#71717A]">
              {instance.name} · {instance.loader} {instance.mcVersion} · Compatible Windows ↔ Linux
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          {/* Selector de formatos */}
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {FORMATS.map((f) => {
              const active = f.id === format;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setFormat(f.id);
                    setResult(null);
                    setError(null);
                    setOutputPath("");
                  }}
                  className={`cursor-pointer rounded-[8px] border px-2.5 py-2 text-left text-xs transition-colors ${
                    active
                      ? "border-[#FAFAFA] bg-[#27272A] text-[#FAFAFA]"
                      : "border-[#1F1F23] bg-[#09090B] text-[#A1A1AA] hover:border-[#27272A] hover:text-[#FAFAFA]"
                  }`}
                >
                  <div className="truncate font-medium">{f.label}</div>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-[#A1A1AA]">{currentMeta.note}</p>

          {/* Aviso honesto de CurseForge */}
          {format === "curseforge" && !cfConfigured && (
            <div className="rounded-[8px] border border-[#27272A] bg-[#18181B] px-3.5 py-2.5 text-[11px] text-[#A1A1AA]">
              CurseForge no está conectado en esta instalación: Nebula nunca inventa IDs de proyecto ni de archivo. Puedes incluir los mods permitidos en <strong className="text-[#FAFAFA]">overrides/mods/</strong> (se añade <strong className="text-[#FAFAFA]">CREDITOS_MODS.txt</strong>) o usar <strong className="text-[#FAFAFA]">.mrpack</strong>, <strong className="text-[#FAFAFA]">Prism</strong> o <strong className="text-[#FAFAFA]">Respaldo portable</strong>.
            </div>
          )}

          {/* Opciones específicas */}
          {format === "world" && (
            <div className="space-y-1">
              <span className="text-[11px] text-[#A1A1AA]">Mundo en saves/</span>
              {worlds.length > 0 ? (
                <select
                  value={worldName}
                  onChange={(e) => setWorldName(e.target.value)}
                  className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA]"
                >
                  {worlds.map((w) => (
                    <option key={w.folderName} value={w.folderName} className="bg-[#111113]">
                      {w.name || w.folderName} ({w.folderName})
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-[11px] text-[#71717A]">Esta instancia no tiene mundos todavía.</p>
              )}
            </div>
          )}

          {format === "modlist" && (
            <div className="flex flex-wrap gap-1.5">
              {(["html", "md", "csv", "json", "txt"] as const).map((mf) => (
                <button
                  key={mf}
                  type="button"
                  onClick={() => setModlistFormat(mf)}
                  className={`cursor-pointer rounded-[6px] border px-3 py-1 text-[11px] font-medium uppercase ${
                    modlistFormat === mf
                      ? "border-[#FAFAFA] bg-[#27272A] text-[#FAFAFA]"
                      : "border-[#1F1F23] bg-[#09090B] text-[#A1A1AA]"
                  }`}
                >
                  {mf}
                </button>
              ))}
            </div>
          )}

          {format !== "world" && format !== "modlist" && (
            <div className="space-y-2.5 rounded-[9px] border border-[#1F1F23] bg-[#09090B] p-3.5">
              <div className="text-[11px] font-medium text-[#A1A1AA]">Contenido a incluir</div>
              <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-3">
                {(
                  [
                    ["mods", "mods/"],
                    ["config", "config/"],
                    ["defaultconfigs", "defaultconfigs/"],
                    ["kubejs", "kubejs/"],
                    ["scripts", "scripts/"],
                    ["datapacks", "datapacks/"],
                    ...(format !== "server"
                      ? ([
                          ["resourcepacks", "resourcepacks/"],
                          ["shaderpacks", "shaderpacks/"],
                          ["options", "options.txt"],
                          ["servers", "servers.dat"],
                        ] as const)
                      : []),
                    ...(format === "backup" || format === "server" || format === "prism"
                      ? ([["saves", "saves/ (mundos)"]] as const)
                      : []),
                    ...(format === "backup"
                      ? ([["screenshots", "screenshots/"]] as const)
                      : []),
                  ] as [keyof typeof checks, string][]
                ).map(([k, label]) => (
                  <label key={k} className="flex cursor-pointer items-center gap-2 text-[#FAFAFA]">
                    <input
                      type="checkbox"
                      checked={checks[k]}
                      onChange={(e) => setChecks((p) => ({ ...p, [k]: e.target.checked }))}
                      className="h-3.5 w-3.5 accent-[#FAFAFA]"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              {(format === "mrpack" || format === "gdlpack" || format === "curseforge") && (
                <label className="flex cursor-pointer items-center gap-2 border-t border-[#1F1F23] pt-2 text-[11px] text-[#A1A1AA]">
                  <input
                    type="checkbox"
                    checked={includeUnresolved}
                    onChange={(e) => setIncludeUnresolved(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#FAFAFA]"
                  />
                  <span>Incluir mods locales/sin enlace en overrides/mods/</span>
                </label>
              )}

              {format === "server" && (
                <label className="flex cursor-pointer items-center gap-2 border-t border-[#1F1F23] pt-2 text-[11px] text-[#A1A1AA]">
                  <input
                    type="checkbox"
                    checked={serverAsFolder}
                    onChange={(e) => setServerAsFolder(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#FAFAFA]"
                  />
                  <span>Exportar como carpeta (en vez de .zip)</span>
                </label>
              )}

              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#71717A]">
                <input
                  type="checkbox"
                  checked={includeLogs}
                  onChange={(e) => setIncludeLogs(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#FAFAFA]"
                />
                <span>Incluir logs (cuentas, sesiones, tokens y cachés nunca se incluyen)</span>
              </label>

              {checks.saves && gameRunning && (
                <label className="flex cursor-pointer items-center gap-2 rounded-[6px] border border-[#FAFAFA]/40 bg-[#18181B] px-2.5 py-2 text-[11px] text-[#FAFAFA]">
                  <input
                    type="checkbox"
                    checked={confirmedRunningSaves}
                    onChange={(e) => setConfirmedRunningSaves(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#FAFAFA]"
                  />
                  <span>El juego está abierto: entiendo el riesgo al copiar mundos activos.</span>
                </label>
              )}
            </div>
          )}

          {/* Destino opcional */}
          <div className="flex gap-2">
            <input
              type="text"
              value={outputPath}
              onChange={(e) => setOutputPath(e.target.value)}
              placeholder="Destino automático (carpeta exports de Nebula)"
              className="min-w-0 flex-1 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleChooseDest()}
              className="obs-btn-secondary shrink-0 cursor-pointer px-3 py-2 text-xs font-medium"
            >
              Elegir destino
            </button>
          </div>

          {error && (
            <div className="rounded-[8px] border border-[#FAFAFA]/40 bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA]">
              {error}
            </div>
          )}

          {result && (
            <div className="space-y-1 rounded-[8px] border border-[#27272A] bg-[#18181B] px-3.5 py-2.5 text-xs text-[#FAFAFA]">
              <div className="font-medium">Listo · {result.entriesCount} elementos</div>
              <div className="break-all text-[11px] text-[#A1A1AA]">{result.outputPath}</div>
              {result.curseforgeNotice && (
                <div className="text-[11px] text-[#A1A1AA]">{result.curseforgeNotice}</div>
              )}
              {result.skippedClientMods.length > 0 && (
                <div className="text-[11px] text-[#A1A1AA]">
                  Solo-cliente omitidos: {result.skippedClientMods.join(", ")}
                </div>
              )}
              {result.warnings.length > 0 && (
                <div className="text-[11px] text-[#A1A1AA]">{result.warnings.join(" · ")}</div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1F1F23] pt-3">
            <label className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-medium">
              <FolderPlus className="h-3.5 w-3.5" />
              <span>Importar paquete</span>
              <input
                type="file"
                accept=".mrpack,.zip,.gdlpack"
                hidden
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  void handleImportPack(f);
                }}
              />
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="obs-btn-secondary cursor-pointer px-4 py-2 text-xs font-medium"
              >
                Cerrar
              </button>
              <button
                type="button"
                disabled={busy || (format === "world" && !worldName)}
                onClick={() => void handleExport()}
                className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                {busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                {busy ? "Procesando..." : "Exportar"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
