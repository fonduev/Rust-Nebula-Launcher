import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, Box, Check, ChevronDown, Download, LoaderCircle, Search, WifiOff, X } from "lucide-react";
import { EmptyState, notify, Skeletons } from "../../components/ui/Feedback";
import {
  getModrinthVersions, installModrinthProject, searchModrinth, type InstalledModEntry,
  type ModrinthProjectSummary, type ModrinthSearchRequest, type ModrinthVersionEntry, type SandboxInstance,
} from "../../lib/tauri";

const downloads = new Intl.NumberFormat("es", { notation: "compact", maximumFractionDigits: 1 });
const keyOf = (name: string) => name.toLowerCase().replace(/\.jar(?:\.disabled)?$/, "");
const primaryFile = (v: ModrinthVersionEntry) => v.files.find(f => f.primary) ?? v.files[0];

export function ModIcon({ src, name }: { src?: string | null; name: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  return src && failed !== src
    ? <img loading="lazy" className="workshop-icon" src={src} alt="" onError={() => setFailed(src)} />
    : <span className="workshop-icon" aria-hidden>{name.slice(0, 2).toUpperCase()}</span>;
}

interface Props {
  instance: SandboxInstance;
  mods: InstalledModEntry[];
  quarantine: InstalledModEntry[];
  locked: boolean;
  setBusy: (state: boolean) => void;
  onInstalled: () => Promise<void>;
  onCreate: () => void;
  initialQuery?: string;
}

export function ModCatalog({ instance, mods, quarantine, locked, setBusy, onInstalled, onCreate, initialQuery = "" }: Props) {
  const loader = instance.loader.trim().toLowerCase();
  const compatible = ["fabric", "quilt", "forge", "neoforge"].includes(loader);
  const [query, setQuery] = useState(initialQuery);
  const [sort, setSort] = useState<ModrinthSearchRequest["index"]>("relevance");
  const [retry, setRetry] = useState(0);
  const [hits, setHits] = useState<ModrinthProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState("");
  const [versions, setVersions] = useState<ModrinthVersionEntry[] | null>(null);
  const [selected, setSelected] = useState("");
  const [versionError, setVersionError] = useState("");
  const [installing, setInstalling] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const [knownFiles, setKnownFiles] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!compatible) return;
    const shortcut = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.key.toLowerCase() !== "k" || document.querySelector('[role="menu"]')) return;
      e.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [compatible]);

  useEffect(() => {
    if (!compatible) return;
    let stale = false;
    setLoading(true);
    setFailed(false);
    setExpanded("");
    const timer = window.setTimeout(() => {
      void searchModrinth({
        query: query.trim(), projectType: "mod", mcVersion: instance.mcVersion,
        loader, index: !query.trim() && sort === "relevance" ? "downloads" : sort, limit: 30,
      }).then(data => {
        if (stale) return;
        setHits(data);
        if (resultsRef.current) resultsRef.current.scrollTop = 0;
      }).catch(() => { if (!stale) setFailed(true); })
        .finally(() => { if (!stale) setLoading(false); });
    }, query.trim() ? 320 : 0);
    return () => { stale = true; window.clearTimeout(timer); };
  }, [compatible, query, instance.mcVersion, loader, sort, retry]);

  useEffect(() => {
    if (!expanded) return;
    let stale = false;
    void getModrinthVersions(expanded, instance.mcVersion, loader).then(all => {
      if (stale) return;
      const options = all.filter(v => v.projectId === expanded && v.loaders.includes(loader)
        && v.gameVersions.includes(instance.mcVersion) && primaryFile(v)?.filename.endsWith(".jar"));
      setVersions(options);
      setSelected((options.find(v => v.versionType === "release") ?? options[0])?.id ?? "");
      if (!options.length) setVersionError("Este proyecto no tiene una versión para esta instancia.");
    }).catch(() => {
      if (!stale) setVersionError("No se pudieron consultar las versiones. Vuelve a abrir el proyecto.");
    });
    return () => { stale = true; };
  }, [expanded, instance.mcVersion, loader]);

  function showVersions(id: string) {
    setExpanded(prev => prev === id ? "" : id);
    setVersions(null);
    setSelected("");
    setVersionError("");
  }

  async function install(hit: ModrinthProjectSummary) {
    if (!selected || locked || installing || hit.projectId !== expanded) return;
    setBusy(true);
    setInstalling(hit.projectId);
    try {
      const result = await installModrinthProject({
        projectId: hit.projectId, versionId: selected, projectType: "mod",
        instanceFolder: instance.folderName, mcVersion: instance.mcVersion, loader,
        installDeps: true,
      });
      setKnownFiles(prev => ({ ...prev, [hit.projectId]: keyOf(result.fileName) }));
      setExpanded("");
      await onInstalled();
      const depsAdded = result.dependenciesInstalled?.length ?? 0;
      const depsSkipped = result.dependenciesSkipped?.length ?? 0;
      const depNote = depsAdded || depsSkipped
        ? ` (+${depsAdded} dep., ${depsSkipped} ya instaladas)`
        : "";
      notify({
        ok: true,
        text: (result.downloaded ? hit.title + " instalado en " + instance.name : "Ya tienes esta versión") + depNote + ".",
      });
    } catch (e) {
      notify({ ok: false, text: String(e) });
    } finally {
      setInstalling("");
      setBusy(false);
    }
  }

  if (!compatible) return (
    <section className="workshop-panel justify-center">
      <EmptyState icon={Box} text={instance.loader + " no admite este catálogo. Crea una instancia con Fabric, Forge, NeoForge o Quilt para instalar mods."}
        action="Crear instancia" onClick={onCreate} />
    </section>
  );

  const localFiles = [...mods, ...quarantine];
  const byFilename = new Map(localFiles.map(m => [keyOf(m.filename), m]));
  const byTitle = new Map(localFiles.filter(m => m.displayName).map(m => [m.displayName!.toLowerCase(), m]));
  return (
    <section aria-label="Catálogo de Modrinth" className="workshop-panel">
      <div className="workshop-heading">
        <h3>Modrinth</h3>
        <span className="text-[#A1A1AA]">{instance.loader} · {instance.mcVersion}</span>
      </div>
      <div className="workshop-tools">
        <label className="workshop-field">
          <Search size={15} />
          <input ref={searchRef} aria-label="Buscar mods compatibles" placeholder="Buscar mods compatibles"
            value={query} onChange={e => setQuery(e.target.value)} aria-keyshortcuts="Control+k" />
          {query ? <button aria-label="Limpiar búsqueda" onClick={() => setQuery("")}><X size={13} /></button> : <kbd>Ctrl K</kbd>}
        </label>
        <label className="workshop-select">
          <select value={sort} aria-label="Ordenar catálogo" onChange={e => setSort(e.target.value as ModrinthSearchRequest["index"])}>
            <option value="relevance">Relevancia</option><option value="downloads">Descargas</option>
            <option value="updated">Actualizados</option><option value="newest">Nuevos</option>
          </select><ChevronDown size={13} />
        </label>
      </div>
      <div className="workshop-scroll" ref={resultsRef}>
        {loading ? <Skeletons count={5} /> : failed ?
          <EmptyState icon={WifiOff} text="No se pudo conectar con Modrinth." action="Reintentar" onClick={() => setRetry(r => r + 1)} />
          : hits.length === 0 ?
          <EmptyState icon={Search} text="Sin resultados para esta versión." action="Restablecer" onClick={() => { setQuery(""); setSort("relevance"); setRetry(r => r + 1); }} />
          : hits.map(hit => {
            const open = hit.projectId === expanded;
            const exact = byFilename.get(knownFiles[hit.projectId]) ?? (open && versions
              ? versions.flatMap(v => v.files).map(f => byFilename.get(keyOf(f.filename))).find(Boolean) : undefined);
            const local = exact ?? byTitle.get(hit.title.toLowerCase()) ?? byFilename.get(hit.slug.toLowerCase());
            const badge = local && (quarantine.includes(local) ? "En cuarentena" : local.pending ? "Pendiente" : local.enabled ? "Instalado" : "Desactivado");
            return (
              <article key={hit.projectId} className="workshop-result" data-open={open}>
                <div className="flex items-center gap-3">
                  <ModIcon src={hit.iconUrl} name={hit.title} />
                  <div className="min-w-0 flex-1">
                    <h4 className="truncate" title={hit.title}>{hit.title}</h4>
                    <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
                      <span className="truncate">{hit.author || "Modrinth"}</span>
                      <Download size={11} className="shrink-0" />{downloads.format(hit.downloads)}
                    </p>
                  </div>
                  <button className="obs-btn-secondary workshop-action" aria-expanded={open} disabled={!!installing}
                    aria-label={"Ver versiones de " + hit.title} onClick={() => showVersions(hit.projectId)}>
                    {open ? <X size={13} /> : badge ? <Check size={13} /> : <ArrowDownToLine size={13} />}
                    {open ? "Cerrar" : badge || "Añadir"}
                  </button>
                </div>
                <p className="mt-2 line-clamp-2 leading-4 text-[#A1A1AA]" title={hit.description}>{hit.description}</p>
                {open && <div className="nebula-pop mt-3 space-y-2">
                  {versionError ? <p role="alert">{versionError}</p> : !versions ?
                    <div className="nebula-skeleton h-8 rounded-md" aria-label="Cargando versiones" /> :
                    exact ? <p className="break-all">{badge} · {exact.filename}</p> : <>
                      {local && <p>Hay un mod con el mismo nombre. Revisa los instalados para evitar duplicados.</p>}
                      <div className="flex items-center gap-2">
                        <label className="workshop-select min-w-0 flex-1">
                          <select className="w-full truncate" aria-label="Versión del mod" value={selected}
                            onChange={e => setSelected(e.target.value)} disabled={!!installing}>
                            {versions.map(v => <option value={v.id} key={v.id}>{v.versionNumber} · {v.versionType === "release" ? "Estable" : v.versionType}</option>)}
                          </select><ChevronDown size={13} />
                        </label>
                        <button disabled={locked || !selected} className="obs-btn-primary workshop-action" onClick={() => void install(hit)}>
                          {installing === hit.projectId ? <LoaderCircle size={14} className="animate-spin" /> : <Download size={14} />}
                          {installing === hit.projectId ? "Instalando" : "Instalar"}
                        </button>
                      </div>
                      <p className="text-[11px] text-[#A1A1AA]">Las dependencias requeridas se instalan automáticamente.</p>
                    </>}
                </div>}
              </article>
            );
          })}
      </div>
    </section>
  );
}
