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
  activeWallpaper?: string;
  onCycleWallpaper?: () => void;
  buildMode?: string;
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
  { id: "wardrobe", label: "Armario", icon: <Shirt className="h-3.5 w-3.5" /> },
  { id: "social", label: "Social", icon: <Users className="h-3.5 w-3.5" /> },
  { id: "servers", label: "Servidores", icon: <Server className="h-3.5 w-3.5" /> },
  { id: "stats", label: "Estadísticas", icon: <BarChart3 className="h-3.5 w-3.5" /> },
];

export const TopNav: React.FC<TopNavProps> = ({
  activeTab,
  onSelectTab,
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

  const displayName = activeMicrosoftAccount
    ? activeMicrosoftAccount.username
    : activeNebulaAccount
      ? activeNebulaAccount.username
      : offlineUsername || "NebulaPlayer";

  const isOnlineAccount = Boolean(activeMicrosoftAccount || activeNebulaAccount);

  return (
    <header
      data-tauri-drag-region
      className="relative z-20 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[#1F1F23] bg-[#09090B] px-3"
    >
      {/* Marca izquierda limpia: solo ícono + Nebula */}
      <div data-tauri-drag-region className="flex shrink-0 items-center gap-2">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-[#1F1F23] bg-[#111113]">
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-[#FAFAFA]" fill="currentColor">
            <path d="M12 2L14.6 9.4L22 12L14.6 14.6L12 22L9.4 14.6L2 12L9.4 9.4L12 2Z" />
          </svg>
        </div>
        <span className="font-display whitespace-nowrap text-sm font-semibold tracking-tight text-[#FAFAFA]">
          Nebula
        </span>
      </div>

      {/* Navegación en una sola fila limpia con línea inferior blanca */}
      <nav
        ref={navRef}
        aria-label="Navegación principal"
        className="relative flex h-full shrink-0 items-center gap-1 px-1"
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-0 left-0 z-10 h-[2px] bg-[#FAFAFA] ${
            indicator.animate ? "nebula-nav-indicator" : ""
          }`}
          style={{
            width: `${indicator.width}px`,
            transform: `translate3d(${indicator.left}px, 0, 0)`,
            opacity: indicator.visible ? 1 : 0,
          }}
        />

        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabButtonRefs.current[item.id] = el;
              }}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onSelectTab(item.id)}
              className={`flex h-full cursor-pointer items-center gap-1.5 whitespace-nowrap px-2.5 text-xs font-medium transition-colors duration-150 focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#FAFAFA]/40 ${
                active ? "text-[#FAFAFA]" : "text-[#A1A1AA] hover:text-[#FAFAFA]"
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Derecha: Consola, Ajustes, perfil compacto y controles de ventana */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onOpenConsole}
          title={logCount > 0 ? `Consola (${logCount} líneas)` : "Consola"}
          aria-label="Abrir consola"
          className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
        >
          <Terminal className="h-3.5 w-3.5" />
          {isGameRunning && (
            <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
          )}
        </button>

        <button
          type="button"
          aria-current={activeTab === "settings" ? "page" : undefined}
          onClick={() => onSelectTab("settings")}
          title="Ajustes"
          aria-label="Abrir ajustes"
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] transition-colors ${
            activeTab === "settings"
              ? "bg-[#27272A] text-[#FAFAFA]"
              : "text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]"
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => (onSwitchAccount ? onSwitchAccount() : onSelectTab("settings"))}
          title={`Cuenta: ${displayName}`}
          className="ml-0.5 flex h-8 cursor-pointer items-center gap-2 rounded-[7px] border border-[#1F1F23] bg-[#111113] px-2.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#2E2E34] hover:bg-[#18181B]"
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              isOnlineAccount ? "bg-[#22C55E]" : "bg-[#71717A]"
            }`}
          />
          <span className="max-w-[96px] truncate">{displayName}</span>
        </button>

        <div className="ml-1 flex shrink-0 items-center gap-0.5 border-l border-[#1F1F23] pl-1">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimizar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            aria-label="Maximizar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <Square className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] transition-colors hover:bg-[#EF4444] hover:text-[#FAFAFA]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
