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

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ReactNode }[] = [
  { id: "home", label: "Inicio", icon: <Home className="h-3.5 w-3.5" /> },
  { id: "instances", label: "Instancias", icon: <FolderGit2 className="h-3.5 w-3.5" /> },
  { id: "discover", label: "Explorar", icon: <Compass className="h-3.5 w-3.5" /> },
  { id: "wardrobe", label: "Armario 3D", icon: <Shirt className="h-3.5 w-3.5" /> },
  { id: "social", label: "Social", icon: <Users className="h-3.5 w-3.5" /> },
  { id: "servers", label: "Servidores", icon: <Server className="h-3.5 w-3.5" /> },
  { id: "stats", label: "Estadísticas", icon: <BarChart3 className="h-3.5 w-3.5" /> },
  { id: "settings", label: "Ajustes", icon: <Settings className="h-3.5 w-3.5" /> },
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

  return (
    <header
      data-tauri-drag-region
      className="relative z-20 flex h-16 shrink-0 items-center justify-between gap-1.5 px-3"
    >
      {/* Marca izquierda */}
      <div data-tauri-drag-region className="flex shrink-0 items-center gap-2">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-violet-400/35 bg-violet-500/15 shadow-[0_0_20px_rgba(139,92,246,0.3)]">
          <svg viewBox="0 0 24 24" className="h-4 w-4 text-violet-300" fill="currentColor">
            <path d="M12 2L14.6 9.4L22 12L14.6 14.6L12 22L9.4 14.6L2 12L9.4 9.4L12 2Z" />
          </svg>
        </div>
        <div data-tauri-drag-region className="leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="whitespace-nowrap text-[11px] font-bold tracking-[0.09em] text-white">
              NEBULA
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-sky-300">
              Rust · {buildMode}
            </span>
          </div>
          <p className="whitespace-nowrap text-[10px] text-slate-400">Launcher · Galaxia</p>
        </div>
      </div>

      {/* Navegación central */}
      <nav className="galaxy-glass flex shrink-0 items-center gap-0.5 rounded-2xl p-1 shadow-lg">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl px-2 py-1.5 text-[11px] font-medium transition-all ${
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
      </nav>

      {/* Acciones derechas y controles de ventana */}
      <div className="flex shrink-0 items-center gap-1">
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
          title={`Cambiar fondo de galaxia actual (${activeWallpaper})`}
          className="galaxy-glass flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-1.5 text-xs text-violet-200 transition hover:border-violet-400/45 hover:bg-violet-500/15"
        >
          <Sparkles className="h-3.5 w-3.5 text-violet-300" />
          <span className="hidden 2xl:inline">{activeWallpaper.replace(".jpg", "")}</span>
        </button>

        <button
          type="button"
          onClick={() => (onSwitchAccount ? onSwitchAccount() : onSelectTab("settings"))}
          title={
            activeMicrosoftAccount
              ? `Cuenta Microsoft: ${activeMicrosoftAccount.username} (clic para cambiar cuenta)`
              : activeNebulaAccount
                ? `Nebula Account: ${activeNebulaAccount.username} (clic para cambiar cuenta)`
                : `Sin Premium: ${offlineUsername} (clic para cambiar cuenta)`
          }
          className="galaxy-glass flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-white/25"
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              activeMicrosoftAccount
                ? "bg-emerald-400"
                : activeNebulaAccount
                  ? "bg-violet-400"
                  : "bg-sky-400"
            }`}
          />
          <span className="max-w-[82px] truncate">
            {activeMicrosoftAccount
              ? activeMicrosoftAccount.username
              : activeNebulaAccount
                ? activeNebulaAccount.username
                : offlineUsername}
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
