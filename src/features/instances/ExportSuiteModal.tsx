import React, { useEffect, useState } from "react";
import { Download, FolderPlus, LoaderCircle, X } from "lucide-react";
import { appT } from "../../i18n/app";
import {
  exportUniversal,
  getCurseForgeProxyStatus,
  importUniversalPackBase64,
  listInstanceWorlds,
  pickDirectory,
  pickSaveFile,
  previewServerPackMods,
  type ExportFormatId,
  type ExportSuiteResult,
  type SandboxInstance,
  type SavedWorldSummary,
  type ServerPackPreview,
} from "../../lib/tauri";

interface ExportSuiteModalProps {
  open: boolean;
  instance: SandboxInstance;
  gameRunning: boolean;
  language?: string;
  onClose: () => void;
  onImported: (folderName: string) => Promise<void> | void;
}

const FORMATS: {
  id: ExportFormatId;
  label?: string;
  labelKey?: "export.fmt.backup" | "export.fmt.world" | "export.fmt.modlist";
  ext: string;
  noteKey:
    | "export.note.mrpack"
    | "export.note.curseforge"
    | "export.note.prism"
    | "export.note.gdlpack"
    | "export.note.server"
    | "export.note.backup"
    | "export.note.world"
    | "export.note.modlist";
}[] = [
  { id: "mrpack", label: "Modrinth (.mrpack)", ext: "mrpack", noteKey: "export.note.mrpack" },
  { id: "curseforge", label: "CurseForge (.zip)", ext: "zip", noteKey: "export.note.curseforge" },
  { id: "prism", label: "Prism / MultiMC", ext: "zip", noteKey: "export.note.prism" },
  { id: "gdlpack", label: "GDLauncher (.gdlpack)", ext: "gdlpack", noteKey: "export.note.gdlpack" },
  { id: "server", label: "Server Pack", ext: "zip", noteKey: "export.note.server" },
  { id: "backup", labelKey: "export.fmt.backup", ext: "zip", noteKey: "export.note.backup" },
  { id: "world", labelKey: "export.fmt.world", ext: "zip", noteKey: "export.note.world" },
  { id: "modlist", labelKey: "export.fmt.modlist", ext: "md", noteKey: "export.note.modlist" },
];

export const ExportSuiteModal: React.FC<ExportSuiteModalProps> = ({
  open,
  instance,
  gameRunning,
  language = "es",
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
  const [serverPreview, setServerPreview] = useState<ServerPackPreview | null>(null);
  const [showServerPreview, setShowServerPreview] = useState(false);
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
    void previewServerPackMods(instance.folderName)
      .then(setServerPreview)
      .catch(() => setServerPreview(null));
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
        outputPath: appT(language, "export.importedAs", { name: res.name, loader: res.loader, mc: res.mcVersion }),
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
      aria-label={appT(language, "export.title")}
      className="fixed inset-0 z-[195] flex items-center justify-center bg-[#09090B]/88 p-4"
    >
      <div className="galaxy-scrollbar max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[12px] border border-[#27272A] bg-[#111113] p-5 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-[#1F1F23] pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
              {appT(language, "export.title")}
            </h2>
            <p className="text-[11px] text-[#71717A]">
              {instance.name} · {instance.loader} {instance.mcVersion} · {appT(language, "export.crossPlatform")}
            </p>
          </div>
          <button
            type="button"
            aria-label={appT(language, "common.close")}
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
                  <div className="truncate font-medium">{f.labelKey ? appT(language, f.labelKey) : f.label}</div>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-[#A1A1AA]">{appT(language, currentMeta.noteKey)}</p>

          {/* Aviso honesto de CurseForge */}
          {format === "curseforge" && !cfConfigured && (
            <div className="rounded-[8px] border border-[#27272A] bg-[#18181B] px-3.5 py-2.5 text-[11px] text-[#A1A1AA]">
              {appT(language, "export.curseforgeHonest")} {appT(language, "export.curseforgeHint")}
            </div>
          )}

          {/* Opciones específicas */}
          {format === "world" && (
            <div className="space-y-1">
              <span className="text-[11px] text-[#A1A1AA]">{appT(language, "export.worldLabel")}</span>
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
                <p className="text-[11px] text-[#71717A]">{appT(language, "export.noWorlds")}</p>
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
              <div className="text-[11px] font-medium text-[#A1A1AA]">{appT(language, "export.contentTitle")}</div>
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
                      ? ([["saves", appT(language, "export.savesLabel")]] as const)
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
                  <span>{appT(language, "export.includeUnresolved")}</span>
                </label>
              )}

              {format === "server" && (
                <div className="space-y-2 border-t border-[#1F1F23] pt-2">
                  <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#A1A1AA]">
                    <input
                      type="checkbox"
                      checked={serverAsFolder}
                      onChange={(e) => setServerAsFolder(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#FAFAFA]"
                    />
                    <span>{language === "en" ? "Export as folder (instead of .zip)" : "Exportar como carpeta (en vez de .zip)"}</span>
                  </label>
                  {serverPreview && (
                    <div className="rounded-[6px] border border-[#27272A] bg-[#111113] p-2.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setShowServerPreview((v) => !v)}
                        className="flex w-full cursor-pointer items-center justify-between text-left text-[#FAFAFA]"
                      >
                        <span>{appT(language, "export.serverPreview")}</span>
                        <span className="tabular-nums text-[10px] text-[#A1A1AA]">
                          {serverPreview.clientOnly.length} {language === "en" ? "client-only" : "solo-cliente"} · {serverPreview.ambiguous.length} {language === "en" ? "review" : "dudosos"}
                        </span>
                      </button>
                      {showServerPreview && (
                        <div className="mt-2 space-y-1 border-t border-[#1F1F23] pt-2 text-[10.5px] text-[#A1A1AA]">
                          {serverPreview.clientOnly.length > 0 && (
                            <div>
                              <strong className="text-[#FAFAFA]">{language === "en" ? "Filtered out:" : "Filtrados:"}</strong>{" "}
                              {serverPreview.clientOnly.join(", ")}
                            </div>
                          )}
                          {serverPreview.ambiguous.length > 0 && (
                            <div>
                              <strong className="text-[#FAFAFA]">{language === "en" ? "Check manually:" : "Revisar:"}</strong>{" "}
                              {serverPreview.ambiguous.join(", ")}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#71717A]">
                <input
                  type="checkbox"
                  checked={includeLogs}
                  onChange={(e) => setIncludeLogs(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#FAFAFA]"
                />
                <span>{appT(language, "export.includeLogs")}</span>
              </label>

              {checks.saves && gameRunning && (
                <label className="flex cursor-pointer items-center gap-2 rounded-[6px] border border-[#FAFAFA]/40 bg-[#18181B] px-2.5 py-2 text-[11px] text-[#FAFAFA]">
                  <input
                    type="checkbox"
                    checked={confirmedRunningSaves}
                    onChange={(e) => setConfirmedRunningSaves(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#FAFAFA]"
                  />
                  <span>{appT(language, "export.runningRisk")}</span>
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
              placeholder={appT(language, "export.defaultDest")}
              className="min-w-0 flex-1 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleChooseDest()}
              className="obs-btn-secondary shrink-0 cursor-pointer px-3 py-2 text-xs font-medium"
            >
              {appT(language, "export.chooseDest")}
            </button>
          </div>

          {error && (
            <div className="rounded-[8px] border border-[#FAFAFA]/40 bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA]">
              {error}
            </div>
          )}

          {result && (
            <div className="space-y-1 rounded-[8px] border border-[#27272A] bg-[#18181B] px-3.5 py-2.5 text-xs text-[#FAFAFA]">
              <div className="font-medium">{appT(language, "export.doneCount", { count: result.entriesCount })}</div>
              <div className="break-all text-[11px] text-[#A1A1AA]">{result.outputPath}</div>
              {result.curseforgeNotice && (
                <div className="text-[11px] text-[#A1A1AA]">{result.curseforgeNotice}</div>
              )}
              {result.skippedClientMods.length > 0 && (
                <div className="text-[11px] text-[#A1A1AA]">
                  {appT(language, "export.skippedClient")} {result.skippedClientMods.join(", ")}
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
              <span>{appT(language, "export.importPack")}</span>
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
                {appT(language, "common.close")}
              </button>
              <button
                type="button"
                disabled={busy || (format === "world" && !worldName)}
                onClick={() => void handleExport()}
                className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                {busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                {busy ? "..." : appT(language, "common.export")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
