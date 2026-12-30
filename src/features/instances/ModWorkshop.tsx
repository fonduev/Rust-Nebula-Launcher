import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArchiveRestore, ArrowUpCircle, ChevronDown, Clock3, FolderOpen, LoaderCircle, MoreHorizontal, Package, RefreshCw,
  Search, ShieldAlert, ShieldCheck, Trash2, Upload, X, Zap,
} from "lucide-react";
import { EmptyState, notify, Skeletons } from "../../components/ui/Feedback";
import { FloatingMenu } from "../../components/ui/FloatingMenu";
import {
  checkInstanceModUpdates, deleteInstanceMod, deleteQuarantinedMod, detectRenderModConflicts, importInstanceMod,
  installFabricFpsBoost, listInstanceMods, listQuarantinedMods, openInstanceFolder, quarantineInstanceMod,
  restoreQuarantinedMod, toggleInstanceMod, updateInstanceMods,
  type InstalledModEntry, type ModUpdateEntry, type RenderModConflict, type SandboxInstance,
} from "../../lib/tauri";
import { ModCatalog, ModIcon } from "./ModCatalog";
import "./workshop.css";

type Mod = InstalledModEntry;
type Filter = "all" | "on" | "off" | "pending" | "quarantine";
const enabledNext = (mod: Mod) => mod.pending ? !mod.enabled : mod.enabled;
const nameOf = (mod: Mod) => mod.displayName || mod.filename.replace(/\.jar(?:\.disabled)?$/, "");
const fileSize = (bytes: number) => bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : Math.ceil(bytes / 1024) + " KB";
const reportError = (error: unknown) => notify({ ok: false, text: error instanceof Error ? error.message : String(error) });

interface Props {
  instance: SandboxInstance;
  running: boolean;
  preparing: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  onCreate: () => void;
  initialQuery?: string;
}

export function ModWorkshop({ instance, running, preparing, busy, setBusy, onCreate, initialQuery = "" }: Props) {
  const folder = instance.folderName;
  const [mods, setMods] = useState<Mod[]>([]);
  const [quarantine, setQuarantine] = useState<Mod[]>([]);
  const [conflicts, setConflicts] = useState<RenderModConflict[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [menu, setMenu] = useState<{ mod: Mod; anchor: HTMLElement } | null>(null);
  const [deleting, setDeleting] = useState<Mod | null>(null);
  const [progress, setProgress] = useState("");
  const [updates, setUpdates] = useState<ModUpdateEntry[]>([]);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [showUpdatesPanel, setShowUpdatesPanel] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const pending = mods.filter(mod => mod.pending).length;
  const enabled = mods.filter(enabledNext).length;
  const activeCount = enabled === 1 ? "1 activo" : enabled + " activos";
  const inactiveCount = mods.length - enabled === 1 ? "1 inactivo" : (mods.length - enabled) + " inactivos";
  const isolated = filter === "quarantine";
  const blocked = busy || loading || preparing || loadError;
  const locked = blocked || running;
  const canAdd = ["fabric", "quilt", "neoforge", "forge"].includes(instance.loader.toLowerCase());
  const source = isolated ? quarantine : mods;
  const filenames = new Set(source.map(m => m.filename));
  const rowKey = (m: Mod) => {
    const base = m.filename.replace(/\.disabled$/, "");
    return filenames.has(base) ? m.filename : base;
  };
  const visible = source.filter(mod => {
    if (filter === "on" && !enabledNext(mod)) return false;
    if (filter === "off" && enabledNext(mod)) return false;
    if (filter === "pending" && !mod.pending) return false;
    return [mod.filename, mod.displayName, mod.version].join(" ").toLowerCase().includes(query.trim().toLowerCase());
  });

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    try {
      const [files, apart, issues] = await Promise.all([
        listInstanceMods(folder), listQuarantinedMods(folder), detectRenderModConflicts(folder).catch(() => []),
      ]);
      if (request !== generation.current) return;
      setMods(files);
      setQuarantine(apart);
      setConflicts(issues);
      setLoadError(false);
      setDeleting(null);
      setMenu(null);
    } catch {
      if (request === generation.current) setLoadError(true);
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [folder]);

  useEffect(() => {
    setLoading(true);
    setMenu(null);
    setDeleting(null);
    void refresh();
    return () => { generation.current++; };
  }, [refresh, running]);

  function resetLocal() {
    setFilter("all");
    setQuery("");
    setDeleting(null);
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try { await task(); }
    catch (e) { reportError(e); }
    finally { setBusy(false); setProgress(""); }
  }

  function toggle(mod: Mod) {
    if (blocked) return;
    void run(async () => {
      const snapshot = generation.current;
      const updated = await toggleInstanceMod(folder, mod.filename);
      if (snapshot !== generation.current) return refresh();
      setMods(prev => prev.map(item => item.filename === mod.filename ? updated : item));
      if (!updated.pending && !mod.pending) {
        const issues = await detectRenderModConflicts(folder).catch(() => []);
        if (snapshot === generation.current) setConflicts(issues);
      }
      if (filter === "pending" && pending === 1 && !updated.pending) setFilter("all");
      const status = updated.pending ? (updated.enabled ? "Se desactivará al salir" : "Se activará al salir")
        : mod.pending ? "Cambio cancelado" : updated.enabled ? "Activado" : "Desactivado";
      notify({ ok: true, text: status + " · " + nameOf(updated) });
    });
  }

  function move(mod: Mod, action: "quarantine" | "restore" | "delete") {
    if (locked || mod.pending) return;
    void run(async () => {
      const command = action === "quarantine" ? quarantineInstanceMod : action === "restore" ? restoreQuarantinedMod
        : isolated ? deleteQuarantinedMod : deleteInstanceMod;
      await command(folder, mod.filename);
      setDeleting(null);
      await refresh();
      const message = action === "delete" ? "Eliminado" : action === "restore" ? "Restaurado" : "En cuarentena";
      notify({ ok: true, text: message + " · " + nameOf(mod) });
    });
  }

  function addFiles(files: File[]) {
    if (locked || !canAdd || !files.length) return;
    void run(async () => {
      const errors: string[] = [];
      for (const [i, file] of files.entries()) {
        setProgress("Importando " + (i + 1) + " de " + files.length);
        try { await importInstanceMod(folder, file); }
        catch (e) { errors.push(file.name + " · " + String(e)); }
      }
      await refresh();
      resetLocal();
      const installed = files.length - errors.length;
      const summary = installed + " de " + files.length + " archivos instalados.";
      notify({ ok: !errors.length, text: errors.length ? summary + " " + errors[0] : summary });
    });
  }

  function boost() {
    if (locked) return;
    void run(async () => {
      setProgress("Instalando optimizaciones…");
      const result = await installFabricFpsBoost(folder);
      await refresh();
      notify({ ok: !result.warnings.length, text: result.installed.length + " instalados · " + result.skipped.length +
        " ya presentes" + (result.warnings.length ? " · " + result.warnings.join(" · ") : "") });
    });
  }

  async function scanUpdates() {
    if (!canAdd || checkingUpdates || busy) return;
    setCheckingUpdates(true);
    try {
      const list = await checkInstanceModUpdates(folder, instance.mcVersion, instance.loader);
      setUpdates(list);
      setShowUpdatesPanel(list.length > 0);
      notify({
        ok: true,
        text: list.length === 0
          ? "Todos tus mods compatibles están al día."
          : `${list.length} actualizaciones disponibles.`,
      });
    } catch (e) {
      reportError(e);
    } finally {
      setCheckingUpdates(false);
    }
  }

  function applyAllUpdates() {
    if (locked || !updates.length) return;
    void run(async () => {
      setProgress(`Actualizando ${updates.length} mods…`);
      const res = await updateInstanceMods(folder, updates);
      await refresh();
      if (res.failed) {
        notify({
          ok: false,
          text: `${res.rolledBack ? "Cambios revertidos: " : ""}${res.failed}`,
        });
      } else {
        setUpdates([]);
        setShowUpdatesPanel(false);
        notify({ ok: true, text: `${res.updated.length} mods actualizados.` });
      }
    });
  }

  const conflictList = conflicts.filter(c => !mods.some(m => m.pending && [c.modAFile, c.modBFile].includes(m.filename)));
  return (
    <div className="workshop-body">
      {(running || preparing || pending > 0) && (
        <div className="workshop-notice" role="status">
          <Clock3 size={14} />
          {preparing ? "Espera a que termine de iniciar Minecraft." : running
            ? "Los cambios de archivos se aplican al salir del juego. Para módulos en vivo, abre Nebula Client."
            : "Quedan cambios pendientes. Puedes cancelarlos con el interruptor antes del próximo inicio."}
          {pending > 0 && <button onClick={() => {setFilter("pending"); setQuery("");}}>{pending === 1 ? "1 pendiente" : pending + " pendientes"}</button>}
        </div>
      )}
      <div className="workshop-columns">
        <section className="workshop-panel" aria-label="Mods instalados">
          <div className="workshop-heading">
            <h3>Instalados <span className="tabular-nums">{mods.length}</span></h3>
            <div className="flex items-center gap-2">
              <button className="workshop-small" disabled={busy || loading} aria-label="Actualizar lista" title="Actualizar lista"
                onClick={() => { setLoading(true); void refresh(); }}><RefreshCw size={14} className={loading ? "animate-spin" : ""} /></button>
              {canAdd && (
                <button
                  className="obs-btn-secondary workshop-action"
                  disabled={locked || checkingUpdates || mods.length === 0}
                  onClick={() => void (updates.length ? setShowUpdatesPanel(v => !v) : scanUpdates())}
                  title="Comprobar actualizaciones compatibles en Modrinth"
                >
                  {checkingUpdates ? <LoaderCircle size={13} className="animate-spin" /> : <ArrowUpCircle size={13} />}
                  {updates.length ? `Actualizar todo (${updates.length})` : "Buscar actualizaciones"}
                </button>
              )}
              {canAdd && <button className="obs-btn-primary workshop-action" onClick={() => fileInput.current?.click()}
                disabled={locked} title="Selecciona uno o varios mods .jar de confianza"><Upload size={14} />Importar .jar</button>}
              <input ref={fileInput} type="file" multiple accept=".jar" hidden onChange={e => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                addFiles(files);
              }} />
            </div>
          </div>
          <div className="workshop-tools">
            <label className="workshop-field">
              <Search size={15} />
              <input type="text" placeholder="Filtrar instalados" aria-label="Filtrar instalados" value={query}
                onChange={e => { setQuery(e.target.value); setDeleting(null); }} />
              {query && <button aria-label="Limpiar filtro" onClick={() => setQuery("")}><X size={13} /></button>}
            </label>
            <label className="workshop-select">
              <select aria-label="Estado de los mods" value={filter} onChange={e => {
                setFilter(e.target.value as Filter); setDeleting(null); setQuery("");
              }}>
                <option value="all">Todos · {mods.length}</option><option value="on">Activos · {enabled}</option>
                <option value="off">Inactivos · {mods.length - enabled}</option>
                <option value="pending">Pendientes · {pending}</option>
                <option value="quarantine">Cuarentena · {quarantine.length}</option>
              </select><ChevronDown size={13} />
            </label>
          </div>
          <div className="workshop-scroll">
            {showUpdatesPanel && updates.length > 0 && (
              <div className="workshop-result mb-2 space-y-2" role="region" aria-label="Actualizaciones disponibles">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="flex items-center gap-1.5"><ArrowUpCircle size={14} />{updates.length} actualizaciones listas</h4>
                  <div className="flex items-center gap-1.5">
                    <button disabled={locked} className="obs-btn-primary workshop-action" onClick={applyAllUpdates}>
                      Actualizar todo ({updates.length})
                    </button>
                    <button className="workshop-small" aria-label="Cerrar actualizaciones" onClick={() => setShowUpdatesPanel(false)}><X size={13} /></button>
                  </div>
                </div>
                <div className="max-h-28 space-y-1 overflow-y-auto text-[11px] text-[#A1A1AA]">
                  {updates.map(u => (
                    <div key={u.currentFilename} className="flex items-center justify-between gap-2">
                      <span className="truncate text-[#FAFAFA]">{u.currentFilename}</span>
                      <span className="shrink-0 tabular-nums">{u.currentVersion} → {u.latestVersion}</span>
                    </div>
                  ))}
                </div>
                <p className="text-[10.5px] text-[#71717A]">Los archivos actuales se respaldan hasta completar todas las descargas.</p>
              </div>
            )}
            {!isolated && conflictList.map(c => <div className="workshop-result mb-2" key={c.ruleId}>
              <h4 className="flex items-center gap-2"><ShieldAlert size={14} />{c.modALabel} y {c.modBLabel}</h4>
              <p className="my-2 text-[#A1A1AA]">{c.reason}</p>
              <div className="flex flex-wrap gap-2">
                {[[c.modAFile, c.modALabel], [c.modBFile, c.modBLabel]].map(([file, label]) => {
                  const mod = mods.find(m => m.filename === file && m.enabled);
                  return mod && <button key={file} disabled={blocked} className="obs-btn-secondary workshop-action"
                    onClick={() => toggle(mod)}>Desactivar {label}</button>;
                })}
              </div>
            </div>)}
            {loading ? <Skeletons count={5} /> : loadError ?
              <EmptyState icon={FolderOpen} text="No se pudo leer la carpeta de mods." action="Reintentar" onClick={() => void refresh()} />
              : visible.length === 0 ? (
                isolated && !query ? <EmptyState icon={ShieldCheck} text="No hay mods en cuarentena." action="Ver instalados" onClick={resetLocal} />
                  : filter !== "all" || query ? <EmptyState icon={Search} text="Ningún mod coincide con el filtro." action="Ver todos" onClick={resetLocal} />
                  : <EmptyState icon={Package} text={canAdd ? "Añade tu primer mod desde Modrinth o importa un archivo local." : "Esta instancia no tiene mods."}
                      action="Importar .jar" onClick={canAdd && !locked ? () => fileInput.current?.click() : undefined} />
              ) : visible.map(mod => {
                const name = nameOf(mod);
                const enabled = enabledNext(mod);
                const status = mod.pending ? (enabled ? "Se activará" : "Se desactivará") : isolated ? "En cuarentena" : enabled ? "" : "Desactivado";
                return (
                  <div key={rowKey(mod)} className="workshop-row">
                    <ModIcon src={mod.icon} name={name} />
                    <div className="min-w-0 flex-1">
                      <h4 className="truncate" title={mod.filename}>{name}</h4>
                      <p className="mt-1 truncate text-[11px] text-[#A1A1AA]" title={mod.filename}>
                        {[status, mod.version, fileSize(mod.sizeBytes)].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    {mod.pending && <Clock3 size={14} className="shrink-0 text-[#A1A1AA]" aria-label="Cambio pendiente" />}
                    {deleting === mod ? <div className="flex items-center gap-1">
                      <button disabled={locked} className="obs-btn-secondary workshop-action" onClick={() => setDeleting(null)}>Cancelar</button>
                      <button disabled={locked} className="obs-btn-primary workshop-action" onClick={() => move(mod, "delete")}>¿Eliminar?</button>
                    </div> : <>
                      {isolated ? <button disabled={locked} className="obs-btn-secondary workshop-action"
                        onClick={() => move(mod, "restore")}><ArchiveRestore size={13} />Restaurar</button>
                        : <button role="switch" aria-label={name} aria-checked={enabled} className="workshop-switch"
                          aria-disabled={blocked} onClick={() => toggle(mod)}
                          aria-description={mod.pending ? status + " al salir de Minecraft. Pulsa para cancelar." : undefined}
                          title={mod.pending ? "Cancelar cambio" : enabled ? "Desactivar" : "Activar"}><span /></button>}
                      <button aria-label={"Opciones de " + name} aria-expanded={menu?.mod === mod} aria-haspopup="menu"
                        className="workshop-small" disabled={locked || mod.pending} onClick={e => {
                          setMenu(menu?.mod === mod ? null : { anchor: e.currentTarget, mod });
                          setDeleting(null);
                        }}><MoreHorizontal size={16} /></button>
                    </>}
                  </div>
                );
              })}
            <FloatingMenu open={!!menu} anchorEl={menu?.anchor ?? null} onClose={() => setMenu(null)}
              items={menu ? [
                ...(!isolated ? [{ label: "Poner en cuarentena", icon: <ShieldAlert size={14} />, onClick: () => move(menu.mod,"quarantine") }] : []),
                { label: "Eliminar archivo", icon: <Trash2 size={14} />, danger: true, onClick: () => setDeleting(menu.mod) },
              ] : []} />
          </div>
          <div className="workshop-bottom">
            <span className="flex items-center gap-2" role="status">
              {progress ? <><LoaderCircle size={13} className="animate-spin" />{progress}</> :
                pending ? activeCount + " al reiniciar" : activeCount + " · " + inactiveCount}
            </span>
            <div className="flex items-center gap-3">
              {instance.loader.toLowerCase() === "fabric" && <button disabled={locked} onClick={boost}
                title="Instala Sodium, Lithium, FerriteCore y Entity Culling"><Zap size={13} />Optimizar FPS</button>}
              <button onClick={() => void openInstanceFolder(folder, "mods").catch(reportError)}><FolderOpen size={13} />Carpeta</button>
            </div>
          </div>
        </section>
        <ModCatalog initialQuery={initialQuery} instance={instance} mods={mods} quarantine={quarantine} locked={locked}
          setBusy={setBusy} onCreate={onCreate} onInstalled={async () => {resetLocal(); await refresh();}} />
      </div>
    </div>
  );
}
