import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Download,
  FolderPlus,
  Layers,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Square,
} from "lucide-react";
import {
  checkVersionJava,
  createVanillaInstance,
  detectJavas,
  fetchVanillaVersions,
  type AppBootstrap,
  type JavaCompatibilityReport,
  type JavaRuntime,
  type RemoteVersionSummary,
  type SandboxInstance,
  type VersionManifestOverview,
} from "../../lib/tauri";

interface InstancesViewProps {
  bootstrap: AppBootstrap;
  selectedInstanceFolder: string | null;
  onSelectInstance: (folderName: string) => void;
  onRefreshBootstrap: () => Promise<void>;
  onLaunchVanilla: (versionId: string, instanceFolder: string | null) => Promise<void>;
  onStopGame: () => Promise<void>;
  isGameRunning: boolean;
  isPreparing: boolean;
}

export const InstancesView: React.FC<InstancesViewProps> = ({
  bootstrap,
  selectedInstanceFolder,
  onSelectInstance,
  onRefreshBootstrap,
  onLaunchVanilla,
  onStopGame,
  isGameRunning,
  isPreparing,
}) => {
  const [subTab, setSubTab] = useState<"instances" | "versions" | "java">("instances");
  const [manifest, setManifest] = useState<VersionManifestOverview | null>(null);
  const [loadingManifest, setLoadingManifest] = useState(false);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [searchVersion, setSearchVersion] = useState("");
  const [selectedVersionId, setSelectedVersionId] = useState<string>("1.21.1");
  const [javaReport, setJavaReport] = useState<JavaCompatibilityReport | null>(null);
  const [javas, setJavas] = useState<JavaRuntime[]>(bootstrap.detectedJavas);
  const [creatingInstance, setCreatingInstance] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setJavas(bootstrap.detectedJavas);
  }, [bootstrap.detectedJavas]);

  const loadManifest = async (forceRefresh = false) => {
    setLoadingManifest(true);
    setManifestError(null);
    try {
      const data = await fetchVanillaVersions(forceRefresh);
      setManifest(data);
    } catch (err) {
      setManifestError(
        err instanceof Error ? err.message : "No se pudo consultar version_manifest_v2."
      );
    } finally {
      setLoadingManifest(false);
    }
  };

  useEffect(() => {
    if (subTab === "versions" && !manifest) {
      void loadManifest(false);
    }
  }, [subTab, manifest]);

  const selectedLocalMeta = useMemo(
    () => bootstrap.localVersions.find((v) => v.id === selectedVersionId),
    [bootstrap.localVersions, selectedVersionId]
  );

  useEffect(() => {
    const reqMajor = selectedLocalMeta?.javaMajorVersion ?? 21;
    void checkVersionJava(reqMajor)
      .then(setJavaReport)
      .catch(() => setJavaReport(null));
  }, [selectedVersionId, selectedLocalMeta, javas.length]);

  const filteredRemoteVersions = useMemo<RemoteVersionSummary[]>(() => {
    const list = manifest?.versions ?? [];
    const q = searchVersion.trim().toLowerCase();
    return list
      .filter((v) => {
        if (!showSnapshots && v.versionType !== "release") return false;
        if (q && !v.id.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(0, 80);
  }, [manifest, showSnapshots, searchVersion]);

  const handleCreateVanillaInstance = async (versionId: string) => {
    setCreatingInstance(true);
    setFeedback(null);
    try {
      const created: SandboxInstance = await createVanillaInstance(versionId, null);
      await onRefreshBootstrap();
      onSelectInstance(created.folderName);
      setFeedback(`Instancia "${created.name}" lista en ${bootstrap.sandboxMcDir}/instances/${created.folderName}`);
      setSubTab("instances");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "No se pudo crear la instancia.");
    } finally {
      setCreatingInstance(false);
    }
  };

  const handleRescanJavas = async () => {
    const detected = await detectJavas();
    setJavas(detected);
    await onRefreshBootstrap();
  };

  return (
    <div className="relative z-10 flex flex-1 flex-col overflow-hidden px-6 pb-6 pt-3">
      <div className="galaxy-glass flex flex-1 flex-col overflow-hidden rounded-3xl p-5 shadow-2xl">
        {/* Cabecera */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <div>
            <h1 className="text-lg font-bold text-white">
              Instancias, Versiones Vanilla y Java (Sandbox)
            </h1>
            <p className="font-mono text-[11px] text-slate-400">
              {bootstrap.sandboxMcDir} · {bootstrap.instances.length} instancias ·{" "}
              {bootstrap.localVersions.length} versiones en disco
            </p>
          </div>

          <div className="flex items-center gap-1.5 rounded-2xl border border-white/10 bg-black/30 p-1 text-xs">
            <button
              type="button"
              onClick={() => setSubTab("instances")}
              className={`cursor-pointer rounded-xl px-3 py-1.5 font-medium transition ${
                subTab === "instances"
                  ? "bg-violet-500/35 text-white"
                  : "text-slate-300/80 hover:text-white"
              }`}
            >
              Instancias ({bootstrap.instances.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("versions")}
              className={`cursor-pointer rounded-xl px-3 py-1.5 font-medium transition ${
                subTab === "versions"
                  ? "bg-violet-500/35 text-white"
                  : "text-slate-300/80 hover:text-white"
              }`}
            >
              Versiones Vanilla ({bootstrap.localVersions.filter((v) => v.isVanilla).length} loc.)
            </button>
            <button
              type="button"
              onClick={() => setSubTab("java")}
              className={`cursor-pointer rounded-xl px-3 py-1.5 font-medium transition ${
                subTab === "java"
                  ? "bg-violet-500/35 text-white"
                  : "text-slate-300/80 hover:text-white"
              }`}
            >
              Java ({javas.length})
            </button>
          </div>
        </div>

        {feedback && (
          <div className="mb-3 rounded-xl border border-violet-400/30 bg-violet-500/15 px-3.5 py-2 text-xs text-violet-100">
            {feedback}
          </div>
        )}

        {/* TAB 1: INSTANCIAS EN SANDBOX */}
        {subTab === "instances" && (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-300/85">
                En Fase 1A puedes lanzar instancias <strong>Vanilla</strong> en modo offline (solo dev). Los packs Fabric/Quilt quedan listados aquí para Fase 1B.
              </p>
              <button
                type="button"
                onClick={() => setSubTab("versions")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-violet-600/85 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-violet-500"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Nueva instancia Vanilla</span>
              </button>
            </div>

            <div className="galaxy-scrollbar grid flex-1 grid-cols-1 gap-3 overflow-y-auto pr-1 md:grid-cols-2 lg:grid-cols-3">
              {bootstrap.instances.map((inst) => {
                const selected = inst.folderName === selectedInstanceFolder;
                return (
                  <div
                    key={inst.folderName}
                    onClick={() => onSelectInstance(inst.folderName)}
                    className={`group relative flex cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border p-4 transition ${
                      selected
                        ? "border-violet-400 bg-violet-950/35 shadow-[0_0_24px_rgba(139,92,246,0.28)]"
                        : "border-white/10 bg-black/30 hover:border-white/25"
                    }`}
                  >
                    <div>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            inst.isVanilla
                              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                              : "bg-amber-500/15 text-amber-200 border border-amber-400/25"
                          }`}
                        >
                          {inst.isVanilla ? "Vanilla" : `${inst.loader} · Fase 1B`}
                        </span>
                        <span className="font-mono text-xs text-slate-300">{inst.mcVersion}</span>
                      </div>
                      <h3 className="truncate text-base font-bold text-white">{inst.name}</h3>
                      <p className="truncate font-mono text-[11px] text-slate-400">
                        instances/{inst.folderName}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
                      <span className="text-[11px] text-slate-400">
                        {inst.playtimeMinutes} min jugados
                      </span>
                      {inst.isVanilla ? (
                        isGameRunning ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onStopGame();
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-rose-600/85 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
                          >
                            <Square className="h-3 w-3 fill-white" />
                            Detener
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!bootstrap.offlineDevUnlocked || isPreparing}
                            onClick={(e) => {
                              e.stopPropagation();
                              void onLaunchVanilla(inst.mcVersion, inst.folderName);
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
                          >
                            <Play className="h-3 w-3 fill-white" />
                            Jugar
                          </button>
                        )
                      ) : (
                        <span className="text-[11px] text-amber-200/80">
                          Loader en Fase 1B
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: VERSIONES VANILLA + VERSION_MANIFEST_V2 */}
        {subTab === "versions" && (
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Izquierda: Locales + Remotas */}
            <div className="flex min-h-0 flex-col lg:col-span-8">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchVersion}
                    onChange={(e) => setSearchVersion(e.target.value)}
                    placeholder="Buscar versión (ej. 1.21.1, 1.20.1, 26.3)..."
                    className="w-full rounded-xl border border-white/10 bg-black/35 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-400/50 focus:outline-none"
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={showSnapshots}
                    onChange={(e) => setShowSnapshots(e.target.checked)}
                    className="accent-violet-500"
                  />
                  Snapshots
                </label>
                <button
                  type="button"
                  onClick={() => void loadManifest(true)}
                  disabled={loadingManifest}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-200 transition hover:bg-white/10"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingManifest ? "animate-spin" : ""}`} />
                  {manifest?.source === "remote" ? "Manifest OK" : "Actualizar v2"}
                </button>
              </div>

              {manifestError && (
                <div className="mb-2 rounded-xl border border-amber-400/30 bg-amber-500/15 px-3 py-2 text-xs text-amber-100">
                  {manifestError} (mostrando versiones detectadas localmente en sandbox)
                </div>
              )}

              <div className="galaxy-scrollbar flex-1 space-y-2 overflow-y-auto pr-1">
                {/* Versiones Vanilla ya detectadas en sandbox/versions */}
                <div className="text-[11px] font-semibold uppercase tracking-wider text-violet-300">
                  Detectadas en sandbox/versions
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {bootstrap.localVersions
                    .filter((v) => v.isVanilla)
                    .map((v) => {
                      const active = selectedVersionId === v.id;
                      return (
                        <button
                          key={`local-${v.id}`}
                          type="button"
                          onClick={() => setSelectedVersionId(v.id)}
                          className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                            active
                              ? "border-violet-400 bg-violet-500/20 text-white"
                              : "border-white/10 bg-black/30 text-slate-200 hover:border-white/25"
                          }`}
                        >
                          <div>
                            <div className="font-bold">Minecraft {v.id}</div>
                            <div className="text-[10px] text-slate-400">
                              Java {v.javaMajorVersion} ·{" "}
                              {v.clientJarExists ? "client.jar listo" : "Solo JSON (descarga al lanzar)"}
                            </div>
                          </div>
                          <Layers className="h-4 w-4 text-violet-300" />
                        </button>
                      );
                    })}
                </div>

                {/* Catálogo Mojang version_manifest_v2 */}
                <div className="pt-2 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                  Catálogo Mojang version_manifest_v2{" "}
                  {manifest ? `(Última release: ${manifest.latestRelease})` : ""}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {filteredRemoteVersions.map((v) => {
                    const active = selectedVersionId === v.id;
                    return (
                      <button
                        key={`remote-${v.id}`}
                        type="button"
                        onClick={() => setSelectedVersionId(v.id)}
                        className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                          active
                            ? "border-sky-400 bg-sky-500/20 text-white"
                            : "border-white/10 bg-black/25 text-slate-200 hover:border-white/25"
                        }`}
                      >
                        <div>
                          <div className="font-semibold">{v.id}</div>
                          <div className="text-[10px] text-slate-400">
                            {v.versionType} · {v.releaseTime.slice(0, 10)}
                          </div>
                        </div>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] ${
                            v.installedLocally
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-white/10 text-slate-300"
                          }`}
                        >
                          {v.installedLocally ? "JSON local" : "Remota"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Derecha: Panel de lanzamiento y compatibilidad Java */}
            <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-black/35 p-4 lg:col-span-4">
              <div className="space-y-3">
                <div>
                  <span className="rounded-md bg-violet-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-violet-200">
                    Versión Vanilla seleccionada
                  </span>
                  <h2 className="mt-1.5 text-2xl font-bold text-white">
                    Minecraft {selectedVersionId}
                  </h2>
                  <p className="text-xs text-slate-400">
                    Requisito Java:{" "}
                    <strong className="text-slate-200">
                      Java {selectedLocalMeta?.javaMajorVersion ?? 21}
                    </strong>{" "}
                    · descarga verificada SHA-1 al sandbox.
                  </p>
                </div>

                {javaReport && (
                  <div
                    className={`rounded-xl border p-3 text-xs ${
                      javaReport.compatible
                        ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-100"
                        : "border-amber-400/35 bg-amber-500/15 text-amber-100"
                    }`}
                  >
                    <div className="mb-1 flex items-center gap-1.5 font-semibold">
                      {javaReport.compatible ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                      ) : (
                        <ShieldAlert className="h-4 w-4 text-amber-300" />
                      )}
                      <span>
                        {javaReport.compatible ? "Java compatible detectado" : "Java requerido faltante"}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed opacity-90">{javaReport.message}</p>
                  </div>
                )}

                {!bootstrap.offlineDevUnlocked && (
                  <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 p-3 text-xs text-rose-100">
                    Modo offline bloqueado en build release hasta habilitar Microsoft OAuth en Fase 1B.
                  </div>
                )}
              </div>

              <div className="mt-4 space-y-2 border-t border-white/10 pt-3">
                <button
                  type="button"
                  disabled={creatingInstance}
                  onClick={() => void handleCreateVanillaInstance(selectedVersionId)}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/8 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/15 disabled:opacity-50"
                >
                  <FolderPlus className="h-4 w-4 text-violet-300" />
                  Crear instancia "Vanilla {selectedVersionId}"
                </button>

                <button
                  type="button"
                  disabled={
                    !bootstrap.offlineDevUnlocked ||
                    isPreparing ||
                    isGameRunning ||
                    (javaReport ? !javaReport.compatible : false)
                  }
                  onClick={() => void onLaunchVanilla(selectedVersionId, null)}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-3 text-xs font-bold text-white shadow-[0_6px_24px_rgba(124,58,237,0.4)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Download className="h-4 w-4" />
                  Descargar SHA-1 y Lanzar Vanilla {selectedVersionId}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: JAVA DETECTADO */}
        {subTab === "java" && (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs text-slate-300">
                Detección automática en Registro de Windows, <code className="text-violet-300">JAVA_HOME</code>, directorios estándar y PATH (descarga automática de Java queda para Fase 1B).
              </p>
              <button
                type="button"
                onClick={() => void handleRescanJavas()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Re-escanear Java
              </button>
            </div>

            <div className="galaxy-scrollbar flex-1 space-y-2.5 overflow-y-auto pr-1">
              {javas.length === 0 ? (
                <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs text-amber-100">
                  No se detectó ninguna instalación de Java en el equipo.
                </div>
              ) : (
                javas.map((rt) => (
                  <div
                    key={rt.consolePath}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/30 p-4 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15">
                        <Cpu className="h-5 w-5 text-sky-300" />
                      </div>
                      <div>
                        <div className="font-bold text-white">
                          Java {rt.majorVersion} · {rt.vendor}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">{rt.consolePath}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="rounded-md bg-white/10 px-2 py-0.5 text-slate-200">
                        v{rt.versionString}
                      </span>
                      <span className="rounded-md bg-violet-500/20 px-2 py-0.5 text-violet-200">
                        {rt.arch}
                      </span>
                      <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                        {rt.source}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
