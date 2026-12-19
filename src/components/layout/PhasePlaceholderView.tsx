import React from "react";
import { ShieldCheck, Layers, ArrowLeft } from "lucide-react";
import type { NavTab } from "../layout/TopNav";

interface PhasePlaceholderViewProps {
  tab: NavTab;
  sandboxDir: string;
  onBackHome: () => void;
}

const TAB_DETAILS: Record<
  Exclude<NavTab, "home" | "instances">,
  { title: string; phase: string; summary: string }
> = {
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
    phase: "Fases 1B, 3 y 4",
    summary:
      "OAuth2 + PKCE en navegador del sistema (client ID d8340ae5-ec14-4827-a0dd-7cff7a3f8090), tokens DPAPI/CredMan, migración segura desde Electron, Java/RAM/GPU compat, limpiador, donaciones y Términos/Privacidad.",
  },
};

export const PhasePlaceholderView: React.FC<PhasePlaceholderViewProps> = ({
  tab,
  sandboxDir,
  onBackHome,
}) => {
  if (tab === "home" || tab === "instances") return null;
  const info = TAB_DETAILS[tab];

  return (
    <div className="relative z-10 flex flex-1 items-center justify-center px-8 pb-8">
      <div className="galaxy-glass-strong max-w-xl rounded-3xl p-8 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-400/35 bg-violet-500/20">
          <Layers className="h-6 w-6 text-violet-300" />
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/15 px-3 py-1 text-[11px] font-semibold text-sky-200">
          Programado para {info.phase}
        </span>
        <h2 className="mt-3 text-xl font-bold text-white">{info.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-300/85">{info.summary}</p>
        <div className="mt-5 flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-black/30 px-4 py-2.5 text-xs text-slate-300">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <span className="truncate">Sandbox activo: {sandboxDir}</span>
        </div>
        <button
          type="button"
          onClick={onBackHome}
          className="mt-6 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-violet-400/40 bg-violet-500/20 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-500/35"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver a Inicio Galaxia
        </button>
      </div>
    </div>
  );
};
