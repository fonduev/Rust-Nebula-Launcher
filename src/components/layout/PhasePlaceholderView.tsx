import React from "react";
import { ShieldCheck, Layers, ArrowLeft } from "lucide-react";
import type { NavTab } from "../layout/TopNav";

interface PhasePlaceholderViewProps {
  tab: NavTab;
  sandboxDir: string;
  onBackHome: () => void;
}

const TAB_DETAILS: Record<
  Exclude<NavTab, "home">,
  { title: string; phase: string; summary: string }
> = {
  instances: {
    title: "Gestor de Instancias y Loaders",
    phase: "Fases 1 y 2",
    summary:
      "Lanzamiento multi-instancia (Fabric, Quilt, Forge, NeoForge, OptiFine), edición de mods/cuarentena, consola en vivo y exportación/share codes.",
  },
  discover: {
    title: "Explorar Modpacks, Mods, Texturas y Shaders",
    phase: "Fase 2",
    summary:
      "Buscador nativo directo contra Modrinth API v2, instalador .mrpack/.zip paralelo y contrato preparado para proxy propio de CurseForge (sin API key en binario).",
  },
  wardrobe: {
    title: "Armario 3D, Ropa y Taller de Skins",
    phase: "Fase 3",
    summary:
      "Compositor de prendas desde assets/clothing/, editor 2D/3D de skins, ladrón de skins y subida directa a Mojang / nebula-skin-agent.jar.",
  },
  social: {
    title: "Social y Amigos",
    phase: "Fase 4 (UI + Contrato)",
    summary:
      "Se construirá únicamente la interfaz de amigos, chat y solicitudes junto al contrato de API desacoplado, sin backend en esta etapa.",
  },
  servers: {
    title: "Servidores y Ping SLP en Vivo",
    phase: "Fase 3",
    summary:
      "Listado de servidores favoritos y patrocinados con ping TCP SLP nativo en Rust en paralelo.",
  },
  settings: {
    title: "Ajustes, Auth PKCE, Migración y Galaxia",
    phase: "Fases 1, 3 y 4",
    summary:
      "OAuth2 + PKCE en navegador del sistema (client ID d8340ae5-ec14-4827-a0dd-7cff7a3f8090), tokens DPAPI/CredMan, migración segura desde Electron, Java/RAM/GPU compat, limpiador, donaciones y Términos/Privacidad.",
  },
};

export const PhasePlaceholderView: React.FC<PhasePlaceholderViewProps> = ({
  tab,
  sandboxDir,
  onBackHome,
}) => {
  if (tab === "home") return null;
  const info = TAB_DETAILS[tab];

  return (
    <div className="relative z-10 flex flex-1 items-center justify-center px-8 pb-8">
      <div className="galaxy-glass-strong max-w-xl rounded-3xl p-8 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/35 bg-violet-500/15 px-3 py-1 text-xs font-semibold text-violet-200">
            <Layers className="h-3.5 w-3.5" />
            {info.phase}
          </span>
          <button
            type="button"
            onClick={onBackHome}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200 transition hover:bg-white/10"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver a Inicio
          </button>
        </div>

        <h2 className="text-2xl font-bold tracking-tight text-white">{info.title}</h2>
        <p className="mt-3 text-sm leading-relaxed text-slate-300">{info.summary}</p>

        <div className="mt-6 flex items-center gap-2 rounded-2xl border border-emerald-400/20 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-300" />
          <span>
            Sandbox activo en <code className="text-emerald-100">{sandboxDir}</code> (sin modificar tu{" "}
            <code className="text-emerald-100">.minecraft</code> original).
          </span>
        </div>
      </div>
    </div>
  );
};
