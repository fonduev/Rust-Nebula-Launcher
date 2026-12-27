import React, { useLayoutEffect, useRef, useState } from "react";
import {
  BarChart3,
  Compass,
  FolderGit2,
  Home,
  Minus,
  Server,
  Settings,
  Shirt,
  Sparkles,
  Square,
  Terminal,
  Users,
  X,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriRuntime, type StoredAccountMeta } from "../../lib/tauri";

export type NavTab =
  | "home"
  | "instances"
  | "discover"
  | "wardrobe"
  | "social"
  | "servers"
  | "stats"
  | "settings";

interface TopNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  activeWallpaper: string;
  onCycleWallpaper: () => void;
  buildMode: string;
  activeMicrosoftAccount: StoredAccountMeta | null;
  activeNebulaAccount?: StoredAccountMeta | null;
  offlineUsername?: string;
  onSwitchAccount?: () => void;
  isGameRunning: boolean;
  onOpenConsole: () => void;
  logCount: number;
}

const TAB_ACCENT: Record<NavTab, { text: string; line: string; glow: string }> = {
  home: { text: "text-violet-300", line: "#a78bfa", glow: "0 0 12px rgba(167,139,250,0.75)" },
  instances: { text: "text-violet-300", line: "#a78bfa", glow: "0 0 12px rgba(167,139,250,0.75)" },
  discover: { text: "text-sky-300", line: "#38bdf8", glow: "0 0 12px rgba(56,189,248,0.75)" },
  wardrobe: { text: "text-pink-300", line: "#f472b6", glow: "0 0 12px rgba(244,114,182,0.75)" },
  social: { text: "text-violet-300", line: "#a78bfa", glow: "0 0 12px rgba(167,139,250,0.75)" },
  servers: { text: "text-teal-300", line: "#2dd4bf", glow: "0 0 12px rgba(45,212,191,0.75)" },
  stats: { text: "text-cyan-300", line: "#22d3ee", glow: "0 0 12px rgba(34,211,238,0.75)" },
  settings: { text: "text-amber-300", line: "#fbbf24", glow: "0 0 12px rgba(251,191,36,0.75)" },
};

const PLAY_NAV_ITEMS: { id: NavTab; label: string; icon: React.ReactNode }[] = [
  { id: "home", label: "Inicio", icon: <Home className="h-3.5 w-3.5" /> },
  { id: "instances", label: "Instancias", icon: <FolderGit2 className="h-3.5 w-3.5" /> },
  { id: "discover", label: "Explorar", icon: <Compass className="h-3.5 w-3.5" /> },
  { id: "wardrobe", label: "Armario 3D", icon: <Shirt className="h-3.5 w-3.5" /> },
];

const COMMUNITY_NAV_ITEMS: { id: NavTab; label: string; icon: React.ReactNode }[] = [
  { id: "social", label: "Social", icon: <Users className="h-3.5 w-3.5" /> },
  { id: "servers", label: "Servidores", icon: <Server className="h-3.5 w-3.5" /> },
  { id: "stats", label: "Estadísticas", icon: <BarChart3 className="h-3.5 w-3.5" /> },
];

export const TopNav: React.FC<TopNavProps> = ({
  activeTab,
  onSelectTab,
  activeWallpaper,
  onCycleWallpaper,
  buildMode,
  activeMicrosoftAccount,
  activeNebulaAccount = null,
  offlineUsername = "NebulaPlayer",
  onSwitchAccount,
  isGameRunning,
  onOpenConsole,
  logCount,
}) => {
  const navRef = useRef<HTMLElement | null>(null);
  const tabButtonRefs = useRef<Partial<Record<NavTab, HTMLButtonElement | null>>>({});
  const hasMeasuredRef = useRef(false);
  const [indicator, setIndicator] = useState<{
    left: number;
    width: number;
    visible: boolean;
    animate: boolean;
  }>({ left: 0, width: 0, visible: false, animate: false });

  useLayoutEffect(() => {
    const updateIndicator = (allowAnimate: boolean) => {
      const navEl = navRef.current;
      const activeBtn = tabButtonRefs.current[activeTab];
      if (!navEl || !activeBtn) {
        setIndicator((prev) => ({
          ...prev,
          visible: false,
          animate: allowAnimate && prev.width > 0,
        }));
        return;
      }
      const navRect = navEl.getBoundingClientRect();
      const btnRect = activeBtn.getBoundingClientRect();
      const left = btnRect.left - navRect.left - navEl.clientLeft;
      const shouldAnimate = allowAnimate && hasMeasuredRef.current;
      hasMeasuredRef.current = true;
      setIndicator({
        left,
        width: btnRect.width,
        visible: true,
        animate: shouldAnimate,
      });
    };

    updateIndicator(true);
    const onResize = () => updateIndicator(false);
    window.addEventListener("resize", onResize);
    void document.fonts?.ready?.then(() => updateIndicator(false));
    return () => {
      window.removeEventListener("resize", onResize);
    };
  }, [activeTab]);

  const handleMinimize = () => {
    if (isTauriRuntime()) void getCurrentWindow().minimize();
  };

  const handleToggleMaximize = () => {
    if (isTauriRuntime()) void getCurrentWindow().toggleMaximize();
  };

  const handleClose = () => {
    if (isTauriRuntime()) void getCurrentWindow().close();
  };

  const activeAccent = TAB_ACCENT[activeTab];

  const accountBadge = activeMicrosoftAccount
    ? {
        label: "Premium",
        name: activeMicrosoftAccount.username,
        dot: "bg-emerald-400",
        pill: "border-emerald-400/40 text-emerald-100 hover:border-emerald-300/70",
        tag: "text-emerald-300",
        title: `Premium (Microsoft) verificado: ${activeMicrosoftAccount.username} · clic para cambiar cuenta`,
      }
    : activeNebulaAccount
      ? {
          label: "Nebula",
          name: activeNebulaAccount.username,
          dot: "bg-violet-400",
          pill: "border-violet-400/45 text-violet-100 hover:border-violet-300/70",
          tag: "text-violet-300",
          title: `Nebula Account: ${activeNebulaAccount.username} · clic para cambiar cuenta`,
        }
      : {
          label: "Sin Premium",
          name: offlineUsername || "NebulaPlayer",
          dot: "bg-cyan-400",
          pill: "border-cyan-400/35 text-cyan-100 hover:border-cyan-300/65",
          tag: "text-cyan-300",
          title: `Sin Premium (offline): ${offlineUsername || "NebulaPlayer"} · clic para cambiar cuenta`,
        };

  return (
    <header
      data-tauri-drag-region
      className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-violet-400/20 bg-[#070918] px-3"
    >
      {/* Marca izquierda */}
      <div data-tauri-drag-region className="flex shrink-0 items-center gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-violet-400/45 bg-[#111531] shadow-[0_0_18px_rgba(139,92,246,0.28)]">
          <svg
            viewBox="0 0 24 24"
            className="nebula-star-spin h-4 w-4 text-violet-200"
            fill="currentColor"
          >
            <path d="M12 2L14.6 9.4L22 12L14.6 14.6L12 22L9.4 14.6L2 12L9.4 9.4L12 2Z" />
          </svg>
        </div>
        <div data-tauri-drag-region className="flex shrink-0 flex-nowrap items-center gap-2 leading-none">
          <span className="font-display shrink-0 whitespace-nowrap text-sm font-bold tracking-[0.14em] text-white">
            NEBULA
          </span>
          <span
            style={{ whiteSpace: "nowrap" }}
            className="inline-flex shrink-0 items-center whitespace-nowrap border border-cyan-400/35 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase leading-none tracking-wider text-cyan-200"
          >
            Rust · {buildMode}
          </span>
        </div>
      </div>

      {/* Navegación HUD plana con indicador de línea/corchete anguloso (sin pastillas violeta) */}
      <nav
        ref={navRef}
        aria-label="Navegación principal"
        className="relative flex h-full shrink-0 items-end gap-3 px-1"
      >
        {/* Indicador anguloso inferior deslizante */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-0 left-0 z-10 h-[2px] ${
            indicator.animate ? "nebula-nav-indicator" : ""
          }`}
          style={{
            width: `${indicator.width}px`,
            transform: `translate3d(${indicator.left}px, 0, 0)`,
            opacity: indicator.visible ? 1 : 0,
            backgroundColor: activeAccent.line,
            boxShadow: activeAccent.glow,
          }}
        >
          <span
            className="absolute -top-[3px] left-0 h-[3px] w-[2px]"
            style={{ backgroundColor: activeAccent.line }}
          />
          <span
            className="absolute -top-[3px] right-0 h-[3px] w-[2px]"
            style={{ backgroundColor: activeAccent.line }}
          />
        </span>

        <div className="flex h-full flex-col justify-end">
          <span className="mb-0.5 px-2 text-[8px] font-semibold uppercase leading-none tracking-[0.16em] text-slate-500">
            Jugar
          </span>
          <div className="flex items-center gap-0.5">
            {PLAY_NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              const accent = TAB_ACCENT[item.id];
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    tabButtonRefs.current[item.id] = el;
                  }}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => onSelectTab(item.id)}
                  className={`relative z-10 flex cursor-pointer items-center gap-1.5 whitespace-nowrap px-2.5 pb-2.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.06em] transition-colors duration-200 ${
                    active ? accent.text : "text-slate-400 hover:text-slate-100"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <span className="mb-2.5 h-5 w-px shrink-0 bg-violet-400/20" aria-hidden="true" />

        <div className="flex h-full flex-col justify-end">
          <span className="mb-0.5 px-2 text-[8px] font-semibold uppercase leading-none tracking-[0.16em] text-slate-500">
            Comunidad
          </span>
          <div className="flex items-center gap-0.5">
            {COMMUNITY_NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              const accent = TAB_ACCENT[item.id];
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    tabButtonRefs.current[item.id] = el;
                  }}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => onSelectTab(item.id)}
                  className={`relative z-10 flex cursor-pointer items-center gap-1.5 whitespace-nowrap px-2.5 pb-2.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.06em] transition-colors duration-200 ${
                    active ? accent.text : "text-slate-400 hover:text-slate-100"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      {/* Derecha: Ajustes aislado, utilidades planas HUD, cuenta y controles de ventana */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          aria-current={activeTab === "settings" ? "page" : undefined}
          onClick={() => onSelectTab("settings")}
          title="Ajustes del launcher y diagnóstico del sistema"
          className={`relative flex cursor-pointer items-center gap-1 whitespace-nowrap px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] transition-colors duration-200 ${
            activeTab === "settings"
              ? "border-b-2 border-amber-400 text-amber-300"
              : "border-b-2 border-transparent text-slate-400 hover:text-white"
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
          <span>Ajustes</span>
        </button>

        <button
          type="button"
          onClick={onOpenConsole}
          title="Abrir consola en vivo de Minecraft"
          className={`hud-chamfer-sm flex cursor-pointer items-center gap-1 whitespace-nowrap border px-2 py-1.5 text-xs transition-colors ${
            isGameRunning
              ? "border-emerald-400/50 bg-[#0b1f1c] text-emerald-200"
              : "border-white/15 bg-[#0f1328] text-slate-300 hover:border-violet-400/50 hover:text-white"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isGameRunning ? "animate-pulse bg-emerald-400" : "bg-slate-500"
            }`}
          />
          <Terminal className="h-3.5 w-3.5" />
          <span className="hidden 2xl:inline">Consola{logCount > 0 ? ` (${logCount})` : ""}</span>
        </button>

        <button
          type="button"
          onClick={onCycleWallpaper}
          title={`Cambiar fondo actual (${activeWallpaper})`}
          className="hud-chamfer-sm flex cursor-pointer items-center gap-1.5 whitespace-nowrap border border-white/15 bg-[#0f1328] px-2 py-1.5 text-xs text-violet-200 transition-colors hover:border-violet-400/55"
        >
          <Sparkles className="h-3.5 w-3.5 text-pink-300" />
          <span className="hidden 2xl:inline">{activeWallpaper.replace(".jpg", "")}</span>
        </button>

        <button
          type="button"
          onClick={() => (onSwitchAccount ? onSwitchAccount() : onSelectTab("settings"))}
          title={accountBadge.title}
          className={`hud-chamfer-sm flex cursor-pointer items-center gap-1.5 whitespace-nowrap border bg-[#0f1328] px-2.5 py-1 text-left transition-colors ${accountBadge.pill}`}
        >
          <span className={`h-2 w-2 shrink-0 rounded-full ${accountBadge.dot}`} />
          <span className="flex flex-col leading-none">
            <span className={`text-[9px] font-semibold uppercase tracking-wide ${accountBadge.tag}`}>
              {accountBadge.label}
            </span>
            <span className="max-w-[88px] truncate text-[11px] font-semibold text-white">
              {accountBadge.name}
            </span>
          </span>
        </button>

        <div className="ml-0.5 flex shrink-0 items-center gap-0.5 border-l border-white/12 pl-1.5">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimizar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            aria-label="Maximizar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <Square className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center text-slate-400 transition hover:bg-rose-600 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
