import React from "react";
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
  const handleMinimize = () => {
    if (isTauriRuntime()) void getCurrentWindow().minimize();
  };

  const handleToggleMaximize = () => {
    if (isTauriRuntime()) void getCurrentWindow().toggleMaximize();
  };

  const handleClose = () => {
    if (isTauriRuntime()) void getCurrentWindow().close();
  };

  const accountBadge = activeMicrosoftAccount
    ? {
        label: "Premium",
        name: activeMicrosoftAccount.username,
        dot: "bg-emerald-400",
        pill: "border-emerald-400/35 bg-emerald-500/12 text-emerald-100 hover:border-emerald-300/55",
        tag: "text-emerald-300",
        title: `Premium (Microsoft) verificado: ${activeMicrosoftAccount.username} · clic para cambiar cuenta`,
      }
    : activeNebulaAccount
      ? {
          label: "Nebula",
          name: activeNebulaAccount.username,
          dot: "bg-violet-400",
          pill: "border-violet-400/40 bg-violet-500/15 text-violet-100 hover:border-violet-300/60",
          tag: "text-violet-300",
          title: `Nebula Account: ${activeNebulaAccount.username} · clic para cambiar cuenta`,
        }
      : {
          label: "Sin Premium",
          name: offlineUsername || "NebulaPlayer",
          dot: "bg-sky-400",
          pill: "border-sky-400/30 bg-sky-500/10 text-sky-100 hover:border-sky-300/50",
          tag: "text-sky-300",
          title: `Sin Premium (offline): ${offlineUsername || "NebulaPlayer"} · clic para cambiar cuenta`,
        };

  return (
    <header
      data-tauri-drag-region
      className="relative z-20 flex h-16 shrink-0 items-center justify-between gap-2 px-3"
    >
      {/* Marca izquierda */}
      <div data-tauri-drag-region className="flex shrink-0 items-center gap-2">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-violet-400/35 bg-violet-500/15 shadow-[0_0_20px_rgba(139,92,246,0.3)]">
          <svg viewBox="0 0 24 24" className="h-4 w-4 text-violet-300" fill="currentColor">
            <path d="M12 2L14.6 9.4L22 12L14.6 14.6L12 22L9.4 14.6L2 12L9.4 9.4L12 2Z" />
          </svg>
        </div>
        <div data-tauri-drag-region className="flex shrink-0 flex-nowrap items-center gap-1.5 leading-none">
          <span className="shrink-0 whitespace-nowrap text-xs font-bold tracking-[0.09em] text-white">
            NEBULA
          </span>
          <span
            style={{ whiteSpace: "nowrap" }}
            className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase leading-none tracking-wide text-sky-300"
          >
            Rust · {buildMode}
          </span>
        </div>
      </div>

      {/* Navegación central en dos clusters: Jugar | Comunidad */}
      <nav
        aria-label="Navegación principal"
        className="galaxy-glass flex shrink-0 items-center gap-1.5 rounded-2xl px-2 py-1 shadow-lg"
      >
        <div className="flex flex-col items-center">
          <span className="mb-0.5 text-[8px] font-semibold uppercase leading-none tracking-[0.12em] text-slate-400/80">
            Jugar
          </span>
          <div className="flex items-center gap-0.5">
            {PLAY_NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl px-2 py-1 text-[11px] font-medium transition-all ${
                    active
                      ? "bg-gradient-to-r from-violet-600/80 to-indigo-500/80 text-white shadow-[0_0_16px_rgba(139,92,246,0.45)]"
                      : "text-slate-300/80 hover:bg-white/8 hover:text-white"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <span className="h-7 w-px shrink-0 bg-white/15" aria-hidden="true" />

        <div className="flex flex-col items-center">
          <span className="mb-0.5 text-[8px] font-semibold uppercase leading-none tracking-[0.12em] text-slate-400/80">
            Comunidad
          </span>
          <div className="flex items-center gap-0.5">
            {COMMUNITY_NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl px-2 py-1 text-[11px] font-medium transition-all ${
                    active
                      ? "bg-gradient-to-r from-violet-600/80 to-indigo-500/80 text-white shadow-[0_0_16px_rgba(139,92,246,0.45)]"
                      : "text-slate-300/80 hover:bg-white/8 hover:text-white"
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

      {/* Derecha: Ajustes aislado, utilidades, indicador único de cuenta y controles de ventana */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onSelectTab("settings")}
          title="Ajustes del launcher y diagnóstico del sistema"
          className={`flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl border px-2 py-1.5 text-[11px] font-medium transition-all ${
            activeTab === "settings"
              ? "border-violet-400/60 bg-gradient-to-r from-violet-600/80 to-indigo-500/80 text-white shadow-[0_0_16px_rgba(139,92,246,0.45)]"
              : "galaxy-glass text-slate-200 hover:border-violet-400/40 hover:text-white"
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
          <span>Ajustes</span>
        </button>

        <button
          type="button"
          onClick={onOpenConsole}
          title="Abrir consola en vivo de Minecraft"
          className={`galaxy-glass flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl px-2 py-1.5 text-xs transition ${
            isGameRunning
              ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-200"
              : "text-slate-200 hover:border-violet-400/45 hover:text-white"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isGameRunning ? "animate-pulse bg-emerald-400" : "bg-slate-400"
            }`}
          />
          <Terminal className="h-3.5 w-3.5" />
          <span className="hidden 2xl:inline">Consola{logCount > 0 ? ` (${logCount})` : ""}</span>
        </button>

        <button
          type="button"
          onClick={onCycleWallpaper}
          title={`Cambiar fondo actual (${activeWallpaper})`}
          className="galaxy-glass flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-1.5 text-xs text-violet-200 transition hover:border-violet-400/45 hover:bg-violet-500/15"
        >
          <Sparkles className="h-3.5 w-3.5 text-violet-300" />
          <span className="hidden 2xl:inline">{activeWallpaper.replace(".jpg", "")}</span>
        </button>

        <button
          type="button"
          onClick={() => (onSwitchAccount ? onSwitchAccount() : onSelectTab("settings"))}
          title={accountBadge.title}
          className={`flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1 text-left transition ${accountBadge.pill}`}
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

        <div className="ml-0.5 flex shrink-0 items-center gap-0.5 rounded-xl border border-white/10 bg-black/25 p-0.5">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimizar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            aria-label="Maximizar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            <Square className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-300 transition hover:bg-rose-500/80 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
