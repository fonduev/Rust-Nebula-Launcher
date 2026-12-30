import { EmptyState, Skeletons, useEscape, useSearchShortcut } from "../../components/ui/Feedback";
import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Download,
  FileArchive,
  Package,
  Search,
  Share2,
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
  const [failedIcons, setFailedIcons] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [mcFilter, setMcFilter] = useState("");
  const [loaderFilter, setLoaderFilter] = useState("all");
  const [results, setResults] = useState<ModrinthProjectSummary[]>([]);
  const [searching, setSearching] = useState(true);
  const searchRef = useSearchShortcut();
  const searchId = useRef(0);
  const versionsId = useRef(0);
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

  useEscape(!!versionModalItem, () => setVersionModalItem(null));

  const runSearch = async (tab: DiscoverSubTab = subTab, reset = false) => {
    if (tab !== "modpack" && tab !== "mod" && tab !== "resourcepack" && tab !== "shader") {
      return;
    }
    const id = ++searchId.current;
    setSearching(true);
    setSearchError(null);
    try {
      const data = await searchModrinth({
        query: reset ? "" : query.trim(),
        projectType: tab,
        mcVersion: reset ? null : mcFilter.trim() || null,
        loader: reset ? null : tab === "mod" || tab === "modpack" ? loaderFilter : null,
        index: "downloads",
        limit: 24,
      });
      if (id === searchId.current) setResults(data);
    } catch (err) {
      if (id !== searchId.current) return;
      setSearchError(err instanceof Error ? err.message : String(err));
      setResults([]);
    } finally {
      if (id === searchId.current) setSearching(false);
    }
  };

  useEffect(() => {
    void getCurseForgeProxyStatus()
      .then(setCfStatus)
      .catch(() => setCfStatus(null));
  }, []);

  useEffect(() => {
    if (isModrinthTab) {
      void runSearch(subTab);
    }
    return () => { searchId.current++; };
  }, [subTab]);

  const loadProjectVersions = async (
    item: ModrinthProjectSummary,
    type: "modpack" | "mod" | "resourcepack" | "shader",
    unfiltered: boolean
  ) => {
    const id = ++versionsId.current;
    setLoadingVersions(true);
    setVersionList([]);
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
      if (id === versionsId.current) setVersionList(list);
    } catch (err) {
      if (id !== versionsId.current) return;
      setVersionError(err instanceof Error ? err.message : String(err));
      setVersionList([]);
    } finally {
      if (id === versionsId.current) setLoadingVersions(false);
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
      if ((versionModalItem?.projectId === item.projectId && versionModalType === "modpack") || subTab === "modpack") {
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
          text: `"${res.name}" (${res.loader} ${res.mcVersion}) instalado con ${res.downloadedMods} archivos.`,
        });
      } else if (subTab === "mod" || subTab === "resourcepack" || subTab === "shader") {
        if (!activeInstance) {
          throw new Error("Selecciona o crea primero una instancia.");
        }
        const res = await installModrinthProject({
          instanceFolder: activeInstance.folderName,
          projectId: item.projectId,
          projectType: subTab,
          versionId: explicitVersionId ?? null,
          mcVersion: mcFilter.trim() || activeInstance.mcVersion,
          loader: subTab === "mod" ? activeInstance.loader : null,
          installDeps: true,
        });
        setVersionModalItem(null);
        const depsAdded = res.dependenciesInstalled?.length ?? 0;
        const depsSkipped = res.dependenciesSkipped?.length ?? 0;
        const depNote = depsAdded || depsSkipped
          ? ` (+${depsAdded} dep., ${depsSkipped} ya instaladas)`
          : "";
        setFeedback({
          ok: true,
          text: `"${res.fileName}" instalado en ${activeInstance.name}${depNote}.`,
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
        text: `Código importado: "${res.name}" (${res.downloadedMods} mods).`,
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
        text: `Importado "${res.name}" (${res.mcVersion} ${res.loader}).`,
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
        text: `"${file.name}" importado como "${res.name}".`,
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
    ...(cfStatus?.configured ? [{ id: "curseforge" as DiscoverSubTab, label: "CurseForge" }] : []),
    { id: "import", label: "Importar" },
  ];

  return (
    <div className="relative z-10 flex flex-1 flex-col overflow-hidden px-6 pb-6 pt-4">
      <div className="flex flex-1 flex-col overflow-hidden rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5">
        {/* Cabecera limpia */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#1F1F23] pb-3.5">
          <div className="flex items-baseline gap-3">
            <h1 className="font-display text-lg font-semibold text-[#FAFAFA]">Explorar</h1>
            {activeInstance && (
              <span className="text-xs text-[#71717A]">
                Destino: <span className="text-[#A1A1AA]">{activeInstance.name}</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-0.5 rounded-[8px] border border-[#27272A] bg-[#09090B] p-0.5 text-xs">
            {subTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`cursor-pointer rounded-[6px] px-3 py-1.5 font-medium transition-colors ${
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

        {feedback && (
          <div
            className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border px-3.5 py-2 text-xs ${
              feedback.ok
                ? "border-[#27272A] bg-[#18181B] text-[#FAFAFA]"
                : "border-[#FAFAFA]/40 bg-[#18181B] text-[#FAFAFA]"
            }`}
          >
            <span>{feedback.text}</span>
            {feedback.ok && lastImport && (
              <button
                type="button"
                onClick={onNavigateInstances}
                className="obs-btn-secondary cursor-pointer px-2.5 py-1 text-[11px] font-medium"
              >
                Ver en Instancias
              </button>
            )}
          </div>
        )}

        {/* BUSCADOR MODRINTH: una sola franja limpia de búsqueda + filtros + destino + tarjetas clicables */}
        {isModrinthTab && (
          <div className="flex min-h-0 flex-1 flex-col">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runSearch(subTab);
              }}
              className="mb-3.5 flex items-center gap-2"
            >
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
                <input
                  type="text"
                  ref={searchRef} aria-keyshortcuts="Control+k" aria-label="Buscar en Explorar"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar en Modrinth…    Ctrl K"
                  className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] py-2 pl-9 pr-3 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                />
              </div>
              <input
                type="text"
                value={mcFilter}
                onChange={(e) => setMcFilter(e.target.value)}
                placeholder="Versión" aria-label="Versión de Minecraft"
                className="w-24 shrink-0 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
              />
              {(subTab === "mod" || subTab === "modpack") && (
                <select
                  value={loaderFilter}
                  onChange={(e) => setLoaderFilter(e.target.value)}
                  className="w-28 shrink-0 rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                >
                  <option value="all" className="bg-[#111113]">Loader</option>
                  <option value="fabric" className="bg-[#111113]">Fabric</option>
                  <option value="quilt" className="bg-[#111113]">Quilt</option>
                  <option value="forge" className="bg-[#111113]">Forge</option>
                  <option value="neoforge" className="bg-[#111113]">NeoForge</option>
                </select>
              )}
              {bootstrap.instances.length > 0 && subTab !== "modpack" && (
                <select
                  value={activeInstance?.folderName ?? ""}
                  onChange={(e) => onSelectInstance(e.target.value)}
                  aria-label="Instancia destino"
                  className="max-w-[168px] shrink-0 rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-2 text-xs text-[#A1A1AA] focus:border-[#FAFAFA]/40 focus:outline-none"
                >
                  {bootstrap.instances.map((i) => (
                    <option key={i.folderName} value={i.folderName} className="bg-[#111113] text-[#FAFAFA]">
                      {i.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="submit"
                disabled={searching}
                className="obs-btn-primary shrink-0 cursor-pointer px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                Buscar
              </button>
            </form>


            <div className="galaxy-scrollbar grid flex-1 auto-rows-min grid-cols-1 gap-3 overflow-y-auto pr-1 md:grid-cols-2 lg:grid-cols-3">
              {searching ? <Skeletons cards count={9} /> : !results.length ? (
                <EmptyState icon={Search} text={searchError ? "No pudimos consultar Modrinth." : "No encontramos resultados para estos filtros."}
                  action={searchError ? "Reintentar" : "Limpiar filtros"}
                  onClick={() => {
                    if (searchError) return void runSearch();
                    setQuery("");
                    setMcFilter("");
                    setLoaderFilter("all");
                    void runSearch(subTab, true);
                  }} />
              ) : results.map((item) => (
                <button
                  key={item.projectId}
                  type="button"
                  disabled={busyId === item.projectId}
                  onClick={() => openVersionModal(item, subTab)}
                  className="group flex cursor-pointer flex-col justify-between rounded-[10px] border border-[#1F1F23] bg-[#09090B] p-4 text-left transition-colors hover:border-[#27272A] hover:bg-[#111113] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#FAFAFA]/40 disabled:opacity-50"
                >
                  <div className="flex w-full gap-3">
                    {item.iconUrl && !failedIcons.has(item.iconUrl) ? (
                      <img
                        src={item.iconUrl} loading="lazy" decoding="async"
                        onError={() => setFailedIcons(prev => new Set(prev).add(item.iconUrl!))}
                        alt={item.title}
                        className="h-11 w-11 shrink-0 rounded-[8px] border border-[#1F1F23] bg-[#111113] object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] border border-[#1F1F23] bg-[#18181B]">
                        <Package className="h-5 w-5 text-[#71717A]" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-sm font-semibold text-[#FAFAFA]">{item.title}</h3>
                      <p className="tabular-nums text-[11px] text-[#71717A]">
                        {item.author || "Modrinth"} · {formatDownloads(item.downloads)}
                      </p>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[#A1A1AA]">
                        {item.description}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex w-full items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap gap-1">
                      {item.categories.slice(0, 2).map((cat) => (
                        <span
                          key={cat}
                          className="rounded-[5px] border border-[#1F1F23] bg-[#18181B] px-1.5 py-0.5 text-[10px] text-[#71717A]"
                        >
                          {cat}
                        </span>
                      ))}
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#FAFAFA] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
                      {busyId === item.projectId ? "Instalando..." : subTab === "modpack" ? "Versiones" : "Instalar"}
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* CURSEFORGE */}
        {subTab === "curseforge" && (
          <div className="galaxy-scrollbar flex-1 space-y-4 overflow-y-auto pr-1">
            <div className="rounded-[10px] border border-[#1F1F23] bg-[#09090B] p-5 text-xs">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#FAFAFA]">
                <AlertTriangle className="h-4 w-4 text-[#A1A1AA]" />
                <span>CurseForge no está conectado todavía</span>
              </div>
              <p className="leading-relaxed text-[#A1A1AA]">
                {cfStatus?.statusMessage ||
                  "Por seguridad, este cliente no incluye claves embebidas de CurseForge. Puedes importar modpacks .zip descargados manualmente desde la pestaña Importar."}
              </p>
            </div>
          </div>
        )}

        {/* IMPORTAR / COMPARTIR */}
        {subTab === "import" && (
          <div className="galaxy-scrollbar grid flex-1 grid-cols-1 gap-4 overflow-y-auto pr-1 lg:grid-cols-2">
            <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#09090B] p-5">
              <div className="flex items-center gap-2">
                <Share2 className="h-4 w-4 text-[#A1A1AA]" />
                <h2 className="text-sm font-semibold text-[#FAFAFA]">Importar código compartido</h2>
              </div>
              <p className="text-xs text-[#71717A]">
                Pega un código compartido de Nebula para instalar la instancia y sus mods.
              </p>
              <textarea
                rows={4}
                value={shareCode}
                onChange={(e) => setShareCode(e.target.value)}
                placeholder="Pega aquí tu código..."
                className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] p-3 font-mono text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
              />
              <button
                type="button"
                disabled={importing || !shareCode.trim()}
                onClick={() => void handleRedeemCode()}
                className="obs-btn-primary inline-flex cursor-pointer items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed"
              >
                {importing ? "Importando..." : "Importar código"}
              </button>
            </section>

            <section className="flex flex-col gap-3 rounded-[10px] border border-[#1F1F23] bg-[#09090B] p-5">
              <div className="flex items-center gap-2">
                <FileArchive className="h-4 w-4 text-[#A1A1AA]" />
                <h2 className="text-sm font-semibold text-[#FAFAFA]">Importar archivo local</h2>
              </div>
              <p className="text-xs text-[#71717A]">
                Compatible con archivos .mrpack (Modrinth) y .zip (CurseForge).
              </p>

              <input
                type="text"
                value={customImportName}
                onChange={(e) => setCustomImportName(e.target.value)}
                placeholder="Nombre personalizado (opcional)"
                className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
              />

              <div className="flex gap-2">
                <input
                  type="text"
                  value={localPath}
                  onChange={(e) => setLocalPath(e.target.value)}
                  placeholder="Ruta al archivo .mrpack o .zip"
                  className="flex-1 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 font-mono text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={importing || !localPath.trim()}
                  onClick={() => void handleImportByPath()}
                  className="obs-btn-secondary cursor-pointer px-3.5 py-2 text-xs font-medium disabled:opacity-50"
                >
                  Importar
                </button>
              </div>

              <label className="obs-btn-secondary flex cursor-pointer items-center justify-center gap-2 border-dashed px-4 py-3 text-xs font-medium">
                <Upload className="h-4 w-4" />
                <span>Seleccionar .mrpack o .zip</span>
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
                <div className="rounded-[8px] border border-[#27272A] bg-[#18181B] p-3 text-[11px] text-[#A1A1AA]">
                  <div className="mb-1 font-medium text-[#FAFAFA]">Avisos</div>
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

      {/* Modal selector de versión */}
      {versionModalItem && (
        <div role="dialog" aria-modal="true" aria-label="Elegir versión" className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090B]/82 p-4">
          <div className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-[10px] border border-[#27272A] bg-[#111113] shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-[#1F1F23] px-5 py-3.5">
              <div className="flex min-w-0 items-center gap-3">
                {versionModalItem.iconUrl && !failedIcons.has(versionModalItem.iconUrl) && (
                  <img
                    src={versionModalItem.iconUrl}
                    alt={versionModalItem.title}
                    className="h-9 w-9 shrink-0 rounded-[7px] border border-[#1F1F23] object-cover"
                  />
                )}
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-[#FAFAFA]">
                    {versionModalItem.title}
                  </h2>
                  <p className="tabular-nums text-[11px] text-[#71717A]">
                    {versionModalItem.author} · {versionList.length} versiones
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVersionModalItem(null)}
                aria-label="Cerrar selector"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F1F23] bg-[#09090B] px-5 py-2.5 text-xs">
              {versionModalType === "modpack" ? (
                <input
                  type="text"
                  value={packNameDraft}
                  onChange={(e) => setPackNameDraft(e.target.value)}
                  placeholder="Nombre de la instancia"
                  className="min-w-[200px] flex-1 rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                />
              ) : (
                <span className="text-[11px] text-[#A1A1AA]">
                  Destino: <strong className="text-[#FAFAFA]">{activeInstance?.name ?? "Ninguna"}</strong>
                </span>
              )}
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#A1A1AA]">
                <input
                  type="checkbox"
                  checked={showAllVersions}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setShowAllVersions(next);
                    void loadProjectVersions(versionModalItem, versionModalType, next);
                  }}
                  className="galaxy-checkbox"
                />
                Mostrar todas
              </label>
            </div>

            <div className="galaxy-scrollbar flex-1 space-y-2 overflow-y-auto p-5 text-xs">
              {loadingVersions ? (
                <Skeletons />
              ) : versionError ? (
                <div className="rounded-[8px] border border-[#FAFAFA]/40 bg-[#18181B] p-3 text-[#FAFAFA]">
                  {versionError}
                </div>
              ) : versionList.length === 0 ? (
                <div className="rounded-[8px] border border-dashed border-[#27272A] bg-[#09090B] py-8 text-center text-[#71717A]">
                  Sin versiones para este filtro. Marca &ldquo;Mostrar todas&rdquo;.
                </div>
              ) : (
                versionList.slice(0, 50).map((ver) => {
                  const primary = ver.files.find((f) => f.primary) ?? ver.files[0];
                  return (
                    <div
                      key={ver.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#1F1F23] bg-[#09090B] p-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-[#FAFAFA]">{ver.versionNumber}</span>
                          <span className="rounded-[5px] border border-[#27272A] bg-[#18181B] px-1.5 py-0.5 text-[10px] capitalize text-[#A1A1AA]">
                            {ver.versionType}
                          </span>
                          <span className="tabular-nums text-[10px] text-[#71717A]">
                            {ver.datePublished.slice(0, 10)}
                          </span>
                        </div>
                        <div className="tabular-nums flex flex-wrap items-center gap-1.5 text-[10px] text-[#71717A]">
                          <span>MC {ver.gameVersions.slice(0, 4).join(", ")}</span>
                          {ver.loaders.length > 0 && <span>· {ver.loaders.join(", ")}</span>}
                          {primary && primary.size > 0 && (
                            <span>· {(primary.size / 1024).toFixed(0)} KB</span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === versionModalItem.projectId}
                        onClick={() =>
                          void handleInstallItem(versionModalItem, ver.id, packNameDraft)
                        }
                        className="obs-btn-grid inline-flex shrink-0 cursor-pointer items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium disabled:opacity-50"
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
