import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Download,
  FileArchive,
  Package,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import {
  getCurseForgeProxyStatus,
  getModrinthVersions,
  importLocalModpackBase64,
  importLocalModpackPath,
  installModrinthModpack,
  installModrinthProject,
  redeemShareCode,
  searchModrinth,
  type AppBootstrap,
  type CurseForgeProxyStatus,
  type ModpackImportResult,
  type ModrinthProjectSummary,
  type ModrinthVersionEntry,
} from "../../lib/tauri";

interface DiscoverViewProps {
  bootstrap: AppBootstrap;
  selectedInstanceFolder: string | null;
  onSelectInstance: (folderName: string) => void;
  onRefreshBootstrap: () => Promise<void>;
  onNavigateInstances: () => void;
}

type DiscoverSubTab = "modpack" | "mod" | "resourcepack" | "shader" | "curseforge" | "import";

function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  bootstrap,
  selectedInstanceFolder,
  onSelectInstance,
  onRefreshBootstrap,
  onNavigateInstances,
}) => {
  const [subTab, setSubTab] = useState<DiscoverSubTab>("modpack");
  const [query, setQuery] = useState("");
  const [mcFilter, setMcFilter] = useState("");
  const [loaderFilter, setLoaderFilter] = useState("all");
  const [results, setResults] = useState<ModrinthProjectSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [cfStatus, setCfStatus] = useState<CurseForgeProxyStatus | null>(null);
  const [shareCode, setShareCode] = useState("");
  const [localPath, setLocalPath] = useState("");
  const [customImportName, setCustomImportName] = useState("");
  const [importing, setImporting] = useState(false);
  const [lastImport, setLastImport] = useState<ModpackImportResult | null>(null);

  const [versionModalItem, setVersionModalItem] = useState<ModrinthProjectSummary | null>(null);
  const [versionModalType, setVersionModalType] = useState<"modpack" | "mod" | "resourcepack" | "shader">("modpack");
  const [versionList, setVersionList] = useState<ModrinthVersionEntry[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [versionError, setVersionError] = useState<string | null>(null);
  const [showAllVersions, setShowAllVersions] = useState(false);
  const [packNameDraft, setPackNameDraft] = useState("");

  const activeInstance =
    bootstrap.instances.find((i) => i.folderName === selectedInstanceFolder) ??
    bootstrap.instances[0];

  const isModrinthTab =
    subTab === "modpack" || subTab === "mod" || subTab === "resourcepack" || subTab === "shader";

  const runSearch = async (tab: DiscoverSubTab = subTab) => {
    if (tab !== "modpack" && tab !== "mod" && tab !== "resourcepack" && tab !== "shader") {
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const data = await searchModrinth({
        query: query.trim(),
        projectType: tab,
        mcVersion: mcFilter.trim() || null,
        loader: tab === "mod" || tab === "modpack" ? loaderFilter : null,
        index: "downloads",
        limit: 24,
      });
      setResults(data);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : String(err));
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (isModrinthTab) {
      void runSearch(subTab);
    }
    if (subTab === "curseforge" && !cfStatus) {
      void getCurseForgeProxyStatus()
        .then(setCfStatus)
        .catch(() => setCfStatus(null));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab]);

  const loadProjectVersions = async (
    item: ModrinthProjectSummary,
    type: "modpack" | "mod" | "resourcepack" | "shader",
    unfiltered: boolean
  ) => {
    setLoadingVersions(true);
    setVersionError(null);
    try {
      const mcArg = unfiltered
        ? null
        : mcFilter.trim() || (type !== "modpack" ? activeInstance?.mcVersion ?? null : null);
      const ldrArg = unfiltered
        ? null
        : type === "mod"
          ? activeInstance?.loader && activeInstance.loader !== "vanilla"
            ? activeInstance.loader
            : loaderFilter !== "all"
              ? loaderFilter
              : null
          : type === "modpack" && loaderFilter !== "all"
            ? loaderFilter
            : null;
      const list = await getModrinthVersions(item.projectId, mcArg, ldrArg);
      setVersionList(list);
    } catch (err) {
      setVersionError(err instanceof Error ? err.message : String(err));
      setVersionList([]);
    } finally {
      setLoadingVersions(false);
    }
  };

  const openVersionModal = (
    item: ModrinthProjectSummary,
    type: "modpack" | "mod" | "resourcepack" | "shader"
  ) => {
    setVersionModalItem(item);
    setVersionModalType(type);
    setPackNameDraft(item.title);
    setShowAllVersions(false);
    void loadProjectVersions(item, type, false);
  };

  const handleInstallItem = async (
    item: ModrinthProjectSummary,
    explicitVersionId?: string | null,
    customPackName?: string | null
  ) => {
    setBusyId(item.projectId);
    setFeedback(null);
    try {
      if (versionModalItem?.projectId === item.projectId && versionModalType === "modpack" || subTab === "modpack") {
        const res = await installModrinthModpack({
          projectId: item.projectId,
          versionId: explicitVersionId ?? null,
          customName: customPackName?.trim() || item.title,
          mcVersion: mcFilter.trim() || null,
          loader: loaderFilter !== "all" ? loaderFilter : null,
        });
        setLastImport(res);
        setVersionModalItem(null);
        await onRefreshBootstrap();
        onSelectInstance(res.instanceFolder);
        setFeedback({
          ok: true,
          text: `Modpack "${res.name}" (${res.loader} ${res.mcVersion}) instalado con ${res.downloadedMods} archivos verificados.`,
        });
      } else if (subTab === "mod" || subTab === "resourcepack" || subTab === "shader") {
        if (!activeInstance) {
          throw new Error("Selecciona o crea primero una instancia en Instancias.");
        }
        const res = await installModrinthProject({
          instanceFolder: activeInstance.folderName,
          projectId: item.projectId,
          projectType: subTab,
          versionId: explicitVersionId ?? null,
          mcVersion: mcFilter.trim() || activeInstance.mcVersion,
          loader: subTab === "mod" ? activeInstance.loader : null,
        });
        setVersionModalItem(null);
        setFeedback({
          ok: true,
          text: `"${res.fileName}" instalado en ${activeInstance.folderName} (${(res.bytes / 1024).toFixed(1)} KB).`,
        });
      }
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleRedeemCode = async () => {
    if (!shareCode.trim()) return;
    setImporting(true);
    setFeedback(null);
    try {
      const res = await redeemShareCode(shareCode.trim());
      setLastImport(res);
      await onRefreshBootstrap();
      onSelectInstance(res.instanceFolder);
      setShareCode("");
      setFeedback({
        ok: true,
        text: `Share Code canjeado: "${res.name}" (${res.downloadedMods} mods, ${res.extractedOverrides} configs).`,
      });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setImporting(false);
    }
  };

  const handleImportByPath = async () => {
    if (!localPath.trim()) return;
    setImporting(true);
    setFeedback(null);
    try {
      const res = await importLocalModpackPath(
        localPath.trim(),
        customImportName.trim() || null
      );
      setLastImport(res);
      await onRefreshBootstrap();
      onSelectInstance(res.instanceFolder);
      setLocalPath("");
      setCustomImportName("");
      setFeedback({
        ok: true,
        text: `Importado (${res.format}): "${res.name}" (${res.mcVersion} ${res.loader}).${res.pendingProxyCfFiles > 0 ? ` ${res.pendingProxyCfFiles} archivo(s) CurseForge pendientes del proxy futuro.` : ""}`,
      });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setImporting(false);
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setImporting(true);
    setFeedback(null);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const b64 = btoa(binary);
      const res = await importLocalModpackBase64(b64, customImportName.trim() || null);
      setLastImport(res);
      await onRefreshBootstrap();
      onSelectInstance(res.instanceFolder);
      setFeedback({
        ok: true,
        text: `Archivo "${file.name}" importado como "${res.name}" (${res.format}).`,
      });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setImporting(false);
    }
  };

  const subTabs: { id: DiscoverSubTab; label: string }[] = [
    { id: "modpack", label: "Modpacks" },
    { id: "mod", label: "Mods" },
    { id: "resourcepack", label: "Texturas" },
    { id: "shader", label: "Shaders" },
    { id: "curseforge", label: "CurseForge (Proxy)" },
    { id: "import", label: "Share Codes / Importar" },
  ];

  return (
    <div className="relative z-10 flex flex-1 flex-col overflow-hidden px-6 pb-6 pt-3">
      <div className="galaxy-glass flex flex-1 flex-col overflow-hidden rounded-3xl p-5 shadow-2xl">
        {/* Cabecera */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <div>
            <h1 className="text-lg font-bold text-white">
              Explorar Modrinth, CurseForge (Contrato Proxy) y Share Codes
            </h1>
            <p className="text-[11px] text-slate-400">
              Instancia destino:{" "}
              <strong className="text-violet-200">
                {activeInstance ? `${activeInstance.name} (${activeInstance.loader} ${activeInstance.mcVersion})` : "Ninguna"}
              </strong>{" "}
              · API Modrinth v2 directa con verificación SHA-1
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-2xl border border-white/10 bg-black/30 p-1 text-xs">
            {subTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`cursor-pointer rounded-xl px-3 py-1.5 font-medium transition ${
                  subTab === t.id
                    ? "bg-violet-500/35 text-white"
                    : "text-slate-300/80 hover:text-white"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {feedback && (
          <div
            className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${
              feedback.ok
                ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-100"
                : "border-rose-400/35 bg-rose-500/15 text-rose-100"
            }`}
          >
            <span>{feedback.text}</span>
            {feedback.ok && lastImport && (
              <button
                type="button"
                onClick={onNavigateInstances}
                className="cursor-pointer rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/25"
              >
                Ver en Instancias
              </button>
            )}
          </div>
        )}

        {/* MODRINTH SEARCH */}
        {isModrinthTab && (
          <div className="flex min-h-0 flex-1 flex-col">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runSearch(subTab);
              }}
              className="mb-3 flex flex-wrap items-center gap-2"
            >
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`Buscar ${subTab} en Modrinth (ej. Sodium, Fabulously Optimized, BSL)...`}
                  className="w-full rounded-xl border border-white/10 bg-black/35 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
                />
              </div>
              <input
                type="text"
                value={mcFilter}
                onChange={(e) => setMcFilter(e.target.value)}
                placeholder="MC (ej. 1.21.1)"
                className="w-28 rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
              />
              {(subTab === "mod" || subTab === "modpack") && (
                <select
                  value={loaderFilter}
                  onChange={(e) => setLoaderFilter(e.target.value)}
                  className="rounded-xl border border-white/10 bg-black/45 px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none"
                >
                  <option value="all">Todos los loaders</option>
                  <option value="fabric">Fabric</option>
                  <option value="quilt">Quilt</option>
                  <option value="forge">Forge</option>
                  <option value="neoforge">NeoForge</option>
                </select>
              )}
              <button
                type="submit"
                disabled={searching}
                className="cursor-pointer rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
              >
                {searching ? "Buscando..." : "Buscar"}
              </button>
            </form>

            {searchError && (
              <div className="mb-3 rounded-xl border border-rose-400/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-100">
                {searchError}
              </div>
            )}

            <div className="galaxy-scrollbar grid flex-1 grid-cols-1 gap-3 overflow-y-auto pr-1 md:grid-cols-2 lg:grid-cols-3">
              {results.map((item) => (
                <div
                  key={item.projectId}
                  className="flex flex-col justify-between rounded-2xl border border-white/10 bg-black/30 p-4 transition hover:border-violet-400/40"
                >
                  <div className="flex gap-3">
                    {item.iconUrl ? (
                      <img
                        src={item.iconUrl}
                        alt={item.title}
                        className="h-12 w-12 shrink-0 rounded-xl border border-white/10 bg-black/40 object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-violet-500/20">
                        <Package className="h-5 w-5 text-violet-200" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-sm font-bold text-white">{item.title}</h3>
                      <p className="text-[11px] text-slate-400">
                        por {item.author || "Modrinth"} · {formatDownloads(item.downloads)} descargas
                      </p>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-300/85">
                        {item.description}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5">
                    <div className="flex flex-wrap gap-1">
                      {item.categories.slice(0, 3).map((cat) => (
                        <span
                          key={cat}
                          className="rounded-md bg-white/8 px-1.5 py-0.5 text-[10px] text-slate-300"
                        >
                          {cat}
                        </span>
                      ))}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {isModrinthTab && subTab !== "modpack" && (
                        <button
                          type="button"
                          onClick={() => openVersionModal(item, subTab)}
                          className="cursor-pointer rounded-lg border border-white/15 bg-white/8 px-2.5 py-1.5 text-[11px] font-medium text-slate-100 transition hover:bg-white/15"
                        >
                          Versiones
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === item.projectId}
                        onClick={() => {
                          if (subTab === "modpack") {
                            openVersionModal(item, "modpack");
                          } else {
                            void handleInstallItem(item);
                          }
                        }}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {busyId === item.projectId
                          ? "Instalando..."
                          : subTab === "modpack"
                            ? "Elegir versión"
                            : "Instalar"}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* CURSEFORGE PROXY CONTRACT */}
        {subTab === "curseforge" && (
          <div className="galaxy-scrollbar flex-1 space-y-4 overflow-y-auto pr-1">
            <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-5 text-xs text-amber-100">
              <div className="mb-2 flex items-center gap-2 text-sm font-bold text-amber-200">
                <ShieldCheck className="h-4 w-4 text-emerald-300" />
                <span>CurseForge · Contrato desacoplado de Proxy (sin API key embebida)</span>
              </div>
              <p className="leading-relaxed opacity-90">
                {cfStatus?.statusMessage ||
                  "La clave API de CurseForge no se guarda en el binario ni en Ajustes. Este cliente está preparado para conectarse a un proxy propio en una fase posterior."}
              </p>
              <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                <span className="rounded-md bg-black/30 px-2.5 py-1">
                  Proxy configurado: <strong>{cfStatus?.configured ? "Sí" : "No"}</strong>
                </span>
                <span className="rounded-md bg-black/30 px-2.5 py-1">
                  API key embebida: <strong>{cfStatus?.embeddedApiKeyPresent ? "Sí" : "No (0 secretos)"}</strong>
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-black/30 p-5 text-xs">
              <h3 className="mb-2 font-bold text-white">Endpoints del contrato de proxy</h3>
              <ul className="space-y-1.5 font-mono text-[11px] text-sky-200">
                {(cfStatus?.contractEndpoints ?? [
                  "GET {proxy}/v1/mods/search?gameId=432&classId=4471&searchFilter={q}&pageSize={n}",
                  "GET {proxy}/v1/mods/{projectId}/files",
                  "GET {proxy}/v1/mods/{projectId}/files/{fileId}",
                  "GET {proxy}/v1/shared-profile/{code}",
                ]).map((ep) => (
                  <li key={ep} className="rounded-lg bg-black/40 px-3 py-1.5">
                    {ep}
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex items-center gap-2 text-[11px] text-slate-300">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
                <span>
                  Mientras no exista un proxy propio, puedes importar archivos CurseForge <code>.zip</code> locales desde la pestaña <strong>Share Codes / Importar</strong>.
                </span>
              </div>
            </div>
          </div>
        )}

        {/* SHARE CODES & IMPORT LOCAL */}
        {subTab === "import" && (
          <div className="galaxy-scrollbar grid flex-1 grid-cols-1 gap-4 overflow-y-auto pr-1 lg:grid-cols-2">
            <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-black/30 p-5">
              <div className="flex items-center gap-2">
                <Share2 className="h-4 w-4 text-violet-300" />
                <h2 className="text-sm font-bold text-white">Canjear Código Nebula</h2>
              </div>
              <p className="text-xs text-slate-400">
                Acepta códigos cortos en la nube (<code className="text-sky-300">NEBULA-XXXXXX</code> vía bytebin) o códigos locales comprimidos (<code className="text-violet-300">NEBULA:...</code>).
              </p>
              <textarea
                rows={4}
                value={shareCode}
                onChange={(e) => setShareCode(e.target.value)}
                placeholder="Pega aquí tu código NEBULA-... o NEBULA:..."
                className="w-full rounded-xl border border-white/10 bg-black/40 p-3 font-mono text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
              />
              <button
                type="button"
                disabled={importing || !shareCode.trim()}
                onClick={() => void handleRedeemCode()}
                className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {importing ? "Canjeando..." : "Canjear Share Code"}
              </button>
            </section>

            <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-black/30 p-5">
              <div className="flex items-center gap-2">
                <FileArchive className="h-4 w-4 text-sky-300" />
                <h2 className="text-sm font-bold text-white">
                  Importar .mrpack o CurseForge .zip local
                </h2>
              </div>
              <p className="text-xs text-slate-400">
                Extrae <code>overrides/</code> y mods con validación Zip-Slip y SHA-1. Para archivos CurseForge ZIP, los IDs remotos quedan anotados pendientes del proxy futuro.
              </p>

              <input
                type="text"
                value={customImportName}
                onChange={(e) => setCustomImportName(e.target.value)}
                placeholder="Nombre personalizado (opcional)"
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
              />

              <div className="flex gap-2">
                <input
                  type="text"
                  value={localPath}
                  onChange={(e) => setLocalPath(e.target.value)}
                  placeholder="Ruta absoluta al .mrpack o .zip"
                  className="flex-1 rounded-xl border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={importing || !localPath.trim()}
                  onClick={() => void handleImportByPath()}
                  className="cursor-pointer rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  Importar
                </button>
              </div>

              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 bg-white/5 px-4 py-3 text-xs font-medium text-slate-200 transition hover:border-violet-400/50 hover:bg-white/10">
                <Upload className="h-4 w-4 text-violet-300" />
                <span>O seleccionar archivo .mrpack / .zip desde tu equipo</span>
                <input
                  type="file"
                  accept=".mrpack,.zip"
                  className="hidden"
                  onChange={(e) => {
                    void handleFileUpload(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>

              {lastImport && lastImport.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-[11px] text-amber-100">
                  <div className="mb-1 font-semibold">Avisos de la última importación:</div>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {lastImport.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Modal selector de versión Modrinth */}
      {versionModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="galaxy-glass-strong flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
              <div className="flex min-w-0 items-center gap-3">
                {versionModalItem.iconUrl && (
                  <img
                    src={versionModalItem.iconUrl}
                    alt={versionModalItem.title}
                    className="h-10 w-10 shrink-0 rounded-xl border border-white/10 object-cover"
                  />
                )}
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold text-white">
                    Elegir versión · {versionModalItem.title}
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    por {versionModalItem.author} · {versionList.length} versión(es) listada(s)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVersionModalItem(null)}
                aria-label="Cerrar selector"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-black/25 px-5 py-2.5 text-xs">
              {versionModalType === "modpack" ? (
                <input
                  type="text"
                  value={packNameDraft}
                  onChange={(e) => setPackNameDraft(e.target.value)}
                  placeholder="Nombre de la nueva instancia"
                  className="min-w-[200px] flex-1 rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
                />
              ) : (
                <span className="text-[11px] text-slate-300">
                  Destino: <strong>{activeInstance?.name ?? "Ninguna instancia"}</strong>
                </span>
              )}
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-200">
                <input
                  type="checkbox"
                  checked={showAllVersions}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setShowAllVersions(next);
                    void loadProjectVersions(versionModalItem, versionModalType, next);
                  }}
                  className="accent-violet-500"
                />
                Mostrar todas las versiones
              </label>
            </div>

            <div className="galaxy-scrollbar flex-1 space-y-2 overflow-y-auto p-5 text-xs">
              {loadingVersions ? (
                <div className="py-10 text-center text-slate-400">
                  Consultando versiones en Modrinth...
                </div>
              ) : versionError ? (
                <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 p-3 text-rose-100">
                  {versionError}
                </div>
              ) : versionList.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-black/25 py-8 text-center text-slate-400">
                  No hay versiones para este filtro. Marca "Mostrar todas las versiones".
                </div>
              ) : (
                versionList.slice(0, 50).map((ver) => {
                  const primary = ver.files.find((f) => f.primary) ?? ver.files[0];
                  return (
                    <div
                      key={ver.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/30 p-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-white">{ver.versionNumber}</span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                              ver.versionType === "release"
                                ? "bg-emerald-500/20 text-emerald-200"
                                : ver.versionType === "beta"
                                  ? "bg-amber-500/20 text-amber-200"
                                  : "bg-rose-500/20 text-rose-200"
                            }`}
                          >
                            {ver.versionType}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {ver.datePublished.slice(0, 10)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-300">
                          <span>MC: {ver.gameVersions.slice(0, 4).join(", ")}</span>
                          {ver.loaders.length > 0 && (
                            <>
                              <span className="text-slate-600">·</span>
                              <span className="text-sky-200">{ver.loaders.join(", ")}</span>
                            </>
                          )}
                          {primary && primary.size > 0 && (
                            <>
                              <span className="text-slate-600">·</span>
                              <span>{(primary.size / 1024).toFixed(0)} KB</span>
                            </>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === versionModalItem.projectId}
                        onClick={() =>
                          void handleInstallItem(versionModalItem, ver.id, packNameDraft)
                        }
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {busyId === versionModalItem.projectId ? "Instalando..." : "Instalar"}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
