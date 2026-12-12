import React, { useState } from "react";
import {
  Clock,
  Compass,
  FolderCheck,
  LayoutGrid,
  Play,
  Shield,
  Shirt,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import type { AppBootstrap, SandboxInstance } from "../../lib/tauri";
import type { NavTab } from "../../components/layout/TopNav";
import { HeroSkinCanvas, type SkinPose } from "../../components/skin/HeroSkinCanvas";

interface HomeViewProps {
  bootstrap: AppBootstrap;
  selectedInstanceFolder: string | null;
  onSelectInstance: (folderName: string) => void;
  onNavigate: (tab: NavTab) => void;
}

function formatPlaytime(minutes: number): string {
  if (!minutes || minutes <= 0) return "0 min";
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) return `${mins} min`;
  return mins > 0 ? `${hours} h ${mins} m` : `${hours} h`;
}

function formatLoaderLabel(loader: string, loaderVersion: string): string {
  if (!loader || loader.toLowerCase() === "vanilla") return "Vanilla";
  const cleanLoader = loader.charAt(0).toUpperCase() + loader.slice(1);
  return loaderVersion ? `${cleanLoader} ${loaderVersion}` : cleanLoader;
}

export const HomeView: React.FC<HomeViewProps> = ({
  bootstrap,
  selectedInstanceFolder,
  onSelectInstance,
  onNavigate,
}) => {
  const [pose, setPose] = useState<SkinPose>("idle");
  const [phaseNotice, setPhaseNotice] = useState<string | null>(null);

  const instances = bootstrap.instances;
  const activeInstance: SandboxInstance | undefined =
    instances.find((item) => item.folderName === selectedInstanceFolder) ?? instances[0];

  const accountStatus = bootstrap.offlineDevUnlocked
    ? "Sin vincular · Offline dev"
    : "Requiere Microsoft OAuth (Fase 1)";

  const handlePlayPlaceholder = () => {
    setPhaseNotice(
      activeInstance
        ? `Instancia "${activeInstance.name}" lista en el sandbox. El motor de lanzamiento en Rust se implementa en Fase 1.`
        : "El motor de lanzamiento en Rust y OAuth PKCE se implementan en Fase 1."
    );
  };

  return (
    <div className="relative z-10 flex flex-1 flex-col justify-between overflow-hidden px-6 pb-5 pt-3">
      {/* Zona Hero central: izquierda instancia, centro skin 3D, derecha estado sandbox */}
      <div className="grid min-h-0 flex-1 grid-cols-12 items-center gap-4">
        {/* Columna izquierda: instancia activa + acciones */}
        <div className="col-span-4 flex flex-col justify-center gap-3 pr-2">
          <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-violet-400/30 bg-violet-500/15 px-3 py-1 text-[11px] font-medium text-violet-200 backdrop-blur-md">
            <Sparkles className="h-3 w-3 text-violet-300" />
            <span>Tema Galaxia · Fase 0</span>
          </div>

          {activeInstance ? (
            <>
              <div className="space-y-1">
                <h1 className="line-clamp-2 text-3xl font-bold tracking-tight text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.65)] xl:text-4xl">
                  {activeInstance.name}
                </h1>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-200/85">
                  <span className="rounded-md bg-white/10 px-2 py-0.5 font-semibold text-white">
                    {activeInstance.mcVersion}
                  </span>
                  <span className="text-violet-200">
                    {formatLoaderLabel(activeInstance.loader, activeInstance.loaderVersion)}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="inline-flex items-center gap-1 text-slate-300">
                    <Clock className="h-3.5 w-3.5 text-sky-300" />
                    {formatPlaytime(activeInstance.playtimeMinutes)}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-1">
              <h1 className="text-3xl font-bold tracking-tight text-white">
                Nebula Launcher
              </h1>
              <p className="text-xs text-slate-300/80">
                No se detectaron instancias todavía en la copia sandbox de .minecraft.
              </p>
            </div>
          )}

          {/* Fila CTA principal */}
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handlePlayPlaceholder}
              className="group inline-flex cursor-pointer items-center gap-2.5 rounded-xl bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-[0_8px_28px_rgba(124,58,237,0.45)] transition hover:brightness-110 active:scale-[0.99]"
            >
              <Play className="h-4 w-4 fill-white transition-transform group-hover:translate-x-0.5" />
              <span>Jugar · Fase 1</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate("settings")}
              title="Ajustes y Auth"
              className="galaxy-glass flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-slate-200 transition hover:border-violet-400/40 hover:bg-white/15 hover:text-white"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate("wardrobe")}
              title="Abrir Armario 3D"
              className="galaxy-glass flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-slate-200 transition hover:border-violet-400/40 hover:bg-white/15 hover:text-white"
            >
              <Shirt className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate("discover")}
              title="Explorar mods y modpacks"
              className="galaxy-glass flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-slate-200 transition hover:border-violet-400/40 hover:bg-white/15 hover:text-white"
            >
              <Compass className="h-4 w-4" />
            </button>
          </div>

          {phaseNotice && (
            <div className="galaxy-glass-strong max-w-md rounded-xl px-3.5 py-2 text-xs text-violet-100">
              {phaseNotice}
            </div>
          )}
        </div>

        {/* Columna central: Skin 3D interactiva centrada */}
        <div className="col-span-5 flex h-full min-h-0 items-center justify-center">
          <HeroSkinCanvas
            skinUrl="/textures/default_skin.png"
            playerName="Steve"
            accountStatus={accountStatus}
            pose={pose}
            onChangePose={setPose}
          />
        </div>

        {/* Columna derecha: tarjeta compacta de entorno sandbox */}
        <div className="col-span-3 flex flex-col items-end justify-center gap-2.5">
          <div className="galaxy-glass w-full max-w-[260px] rounded-2xl p-3.5 text-xs shadow-xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <FolderCheck className="h-3.5 w-3.5 text-emerald-400" />
                Entorno Sandbox
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  bootstrap.sandboxExists
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-amber-500/20 text-amber-200"
                }`}
              >
                {bootstrap.sandboxExists ? "Conectado" : "Sin carpeta"}
              </span>
            </div>
            <p className="truncate font-mono text-[11px] text-slate-300/85" title={bootstrap.sandboxMcDir}>
              {bootstrap.sandboxMcDir}
            </p>
            <div className="mt-2.5 flex items-center justify-between border-t border-white/10 pt-2 text-[11px] text-slate-300/80">
              <span className="inline-flex items-center gap-1">
                <Shield className="h-3 w-3 text-sky-300" />
                Modo {bootstrap.buildMode === "development" ? "Dev" : "Release"}
              </span>
              <span className="text-violet-300">
                {instances.length} {instances.length === 1 ? "instancia" : "instancias"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Carrusel inferior de instancias + botón Todas */}
      <div className="mt-3 flex items-stretch gap-3">
        <div className="galaxy-scrollbar flex flex-1 items-center gap-3 overflow-x-auto pb-1">
          {instances.map((instance) => {
            const isSelected = activeInstance?.folderName === instance.folderName;
            return (
              <button
                key={instance.folderName}
                type="button"
                onClick={() => {
                  onSelectInstance(instance.folderName);
                  setPhaseNotice(null);
                }}
                className={`group relative h-[112px] w-[224px] shrink-0 cursor-pointer overflow-hidden rounded-2xl text-left transition-all ${
                  isSelected
                    ? "border-2 border-violet-400 shadow-[0_0_24px_rgba(139,92,246,0.42)]"
                    : "border border-white/15 opacity-85 hover:border-white/35 hover:opacity-100"
                }`}
              >
                <div
                  className="absolute inset-0 bg-cover bg-center transition-transform duration-500 group-hover:scale-105"
                  style={{
                    backgroundImage: `url("/wallpapers/${instance.bannerWallpaper}")`,
                  }}
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      "linear-gradient(180deg, rgba(6,8,20,0.18) 0%, rgba(6,8,20,0.62) 55%, rgba(5,6,17,0.94) 100%)",
                  }}
                />

                <div className="relative flex h-full flex-col justify-between p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-md bg-black/50 px-2 py-0.5 text-[10px] font-medium text-violet-200 backdrop-blur-sm">
                      {formatLoaderLabel(instance.loader, "")}
                    </span>
                    <span className="text-[10px] text-slate-300/90">
                      {instance.mcVersion}
                    </span>
                  </div>

                  <div>
                    <div className="truncate text-sm font-bold text-white drop-shadow">
                      {instance.name}
                    </div>
                    <div className="text-[10px] text-slate-300/80">
                      {formatPlaytime(instance.playtimeMinutes)}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Tile derecho "Todas" */}
        <button
          type="button"
          onClick={() => onNavigate("instances")}
          title="Ver todas las instancias"
          className="galaxy-glass flex h-[112px] w-[76px] shrink-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl text-slate-200 transition hover:border-violet-400/45 hover:bg-white/12 hover:text-white"
        >
          <LayoutGrid className="h-6 w-6 text-violet-300" />
          <span className="text-[11px] font-medium">Todas</span>
        </button>
      </div>
    </div>
  );
};
