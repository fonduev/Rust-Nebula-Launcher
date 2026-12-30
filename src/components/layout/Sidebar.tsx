import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BarChart3,
  Compass,
  FolderGit2,
  Home,
  LogOut,
  Server,
  Settings,
  Shirt,
  Terminal,
  Users,
} from "lucide-react";
import type { StoredAccountMeta } from "../../lib/tauri";

export type NavTab =
  | "home"
  | "instances"
  | "discover"
  | "wardrobe"
  | "social"
  | "servers"
  | "stats"
  | "settings";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  activeMicrosoftAccount: StoredAccountMeta | null;
  activeNebulaAccount?: StoredAccountMeta | null;
  offlineUsername?: string;
  onSwitchAccount?: () => void;
  isGameRunning: boolean;
  onOpenConsole: () => void;
  logCount: number;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ReactNode }[] = [
  { id: "home", label: "Inicio", icon: <Home className="h-[18px] w-[18px]" /> },
  { id: "instances", label: "Instancias", icon: <FolderGit2 className="h-[18px] w-[18px]" /> },
  { id: "discover", label: "Explorar", icon: <Compass className="h-[18px] w-[18px]" /> },
  { id: "wardrobe", label: "Armario", icon: <Shirt className="h-[18px] w-[18px]" /> },
  { id: "social", label: "Social", icon: <Users className="h-[18px] w-[18px]" /> },
  { id: "servers", label: "Servidores", icon: <Server className="h-[18px] w-[18px]" /> },
  { id: "stats", label: "Estadísticas", icon: <BarChart3 className="h-[18px] w-[18px]" /> },
];

export const Sidebar: React.FC<SidebarProps> = ({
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
  const [tooltip, setTooltip] = useState<{ label: string; top: number; left: number } | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const avatarBtnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const displayName = activeMicrosoftAccount
    ? activeMicrosoftAccount.username
    : activeNebulaAccount
      ? activeNebulaAccount.username
      : offlineUsername || "NebulaPlayer";

  const accountUuid = activeMicrosoftAccount?.uuid || activeNebulaAccount?.uuid || "";
  const accountModeLabel = activeMicrosoftAccount
    ? "Microsoft"
    : activeNebulaAccount
      ? "Nebula Account"
      : "Modo local";
  const isOnline = Boolean(activeMicrosoftAccount || activeNebulaAccount);

  useEffect(() => {
    setAvatarFailed(false);
  }, [accountUuid, displayName]);

  useEffect(() => {
    if (!accountOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (popoverRef.current?.contains(t) || avatarBtnRef.current?.contains(t)) return;
      setAccountOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAccountOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [accountOpen]);

  const showTooltip = (el: HTMLElement, label: string) => {
    if (accountOpen) return;
    const r = el.getBoundingClientRect();
    setTooltip({ label, top: r.top + r.height / 2, left: r.right + 10 });
  };

  const hideTooltip = () => setTooltip(null);

  return (
    <aside
      aria-label="Navegación principal"
      className="relative z-30 flex h-full w-[64px] shrink-0 flex-col items-center justify-between border-r border-[#1F1F23] bg-[#09090B] py-3"
    >
      {/* Superior: logo Nebula + secciones */}
      <div className="flex w-full flex-col items-center gap-3">
        <button
          type="button"
          onClick={() => onSelectTab("home")}
          onMouseEnter={(e) => showTooltip(e.currentTarget, "Nebula")}
          onMouseLeave={hideTooltip}
          aria-label="Nebula Inicio"
          className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[10px] transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#FAFAFA]/40"
        >
          <img
            src="/logos/nebula-logo.png"
            alt="Nebula"
            draggable={false}
            className="h-8 w-8 select-none object-contain"
          />
        </button>

        <div className="h-px w-7 bg-[#1F1F23]" />

        <nav className="flex w-full flex-col items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-tour={item.id}
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                onClick={() => onSelectTab(item.id)}
                onMouseEnter={(e) => showTooltip(e.currentTarget, item.label)}
                onMouseLeave={hideTooltip}
                className={`group relative flex h-10 w-full cursor-pointer items-center justify-center transition-colors focus:outline-none ${
                  active ? "text-[#FAFAFA]" : "text-[#71717A] hover:text-[#FAFAFA]"
                }`}
              >
                {/* Indicador activo minimalista: barra vertical blanca 2px a la izquierda */}
                <span
                  aria-hidden="true"
                  className={`absolute left-0 top-1/2 w-[2px] -translate-y-1/2 rounded-r-full bg-[#FAFAFA] transition-all duration-150 ${
                    active ? "h-5 opacity-100" : "h-0 opacity-0 group-hover:h-3 group-hover:opacity-40"
                  }`}
                />
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-[8px] transition-colors group-focus-visible:ring-1 group-focus-visible:ring-[#FAFAFA]/25 ${
                    active ? "bg-[#18181B]" : "group-hover:bg-[#111113]"
                  }`}
                >
                  {item.icon}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Pie: Consola, Ajustes y Avatar */}
      <div className="flex w-full flex-col items-center gap-1">
        <button
          type="button"
          onClick={onOpenConsole}
          onMouseEnter={(e) =>
            showTooltip(e.currentTarget, logCount > 0 ? `Consola (${logCount})` : "Consola")
          }
          onMouseLeave={hideTooltip}
          aria-label="Abrir consola"
          className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] text-[#71717A] transition-colors hover:bg-[#111113] hover:text-[#FAFAFA] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#FAFAFA]/35"
        >
          <Terminal className="h-[17px] w-[17px]" />
          {isGameRunning && (
            <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#FAFAFA]" />
          )}
        </button>

        <button
          type="button"
          data-tour="settings"
          aria-label="Abrir ajustes"
          aria-current={activeTab === "settings" ? "page" : undefined}
          onClick={() => onSelectTab("settings")}
          onMouseEnter={(e) => showTooltip(e.currentTarget, "Ajustes")}
          onMouseLeave={hideTooltip}
          className={`group relative flex h-10 w-full cursor-pointer items-center justify-center transition-colors focus:outline-none ${
            activeTab === "settings" ? "text-[#FAFAFA]" : "text-[#71717A] hover:text-[#FAFAFA]"
          }`}
        >
          <span
            aria-hidden="true"
            className={`absolute left-0 top-1/2 w-[2px] -translate-y-1/2 rounded-r-full bg-[#FAFAFA] transition-all duration-150 ${
              activeTab === "settings" ? "h-5 opacity-100" : "h-0 opacity-0"
            }`}
          />
          <span
            className={`flex h-9 w-9 items-center justify-center rounded-[8px] transition-colors group-focus-visible:ring-1 group-focus-visible:ring-[#FAFAFA]/25 ${
              activeTab === "settings" ? "bg-[#18181B]" : "hover:bg-[#111113]"
            }`}
          >
            <Settings className="h-[17px] w-[17px]" />
          </span>
        </button>

        <div className="my-1 h-px w-7 bg-[#1F1F23]" />

        <button
          ref={avatarBtnRef}
          type="button"
          aria-label={`Cuenta: ${displayName}`}
          aria-expanded={accountOpen}
          onClick={() => {
            hideTooltip();
            setAccountOpen((v) => !v);
          }}
          onMouseEnter={(e) => showTooltip(e.currentTarget, displayName)}
          onMouseLeave={hideTooltip}
          className={`relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-[9px] border bg-[#111113] transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#FAFAFA]/40 ${
            accountOpen ? "border-[#FAFAFA]/50" : "border-[#1F1F23] hover:border-[#27272A]"
          }`}
        >
          {accountUuid && !avatarFailed ? (
            <img
              src={`https://mc-heads.net/avatar/${accountUuid}/32`}
              alt={displayName}
              onError={() => setAvatarFailed(true)}
              className="h-full w-full rounded-[8px] object-cover"
            />
          ) : (
            <span className="text-[11px] font-semibold uppercase text-[#FAFAFA]">
              {displayName.slice(0, 2)}
            </span>
          )}
          <span
            className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border-2 border-[#09090B] ${
              isOnline ? "bg-[#FAFAFA]" : "bg-[#71717A]"
            }`}
          />
        </button>
      </div>

      {/* Tooltip flotante (portal para no cortarse) */}
      {tooltip &&
        !accountOpen &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: "fixed",
              top: tooltip.top,
              left: tooltip.left,
              transform: "translateY(-50%)",
            }}
            className="pointer-events-none z-[130] whitespace-nowrap rounded-[6px] border border-[#27272A] bg-[#111113] px-2.5 py-1 text-xs font-medium text-[#FAFAFA] shadow-xl"
          >
            {tooltip.label}
          </div>,
          document.body
        )}

      {/* Popover de cuenta/sesión anclado junto al avatar */}
      {accountOpen &&
        createPortal(
          <div
            data-popover ref={popoverRef}
            style={{
              position: "fixed",
              bottom: 14,
              left: 74,
              width: 224,
            }}
            className="nebula-pop z-[130] rounded-[10px] border border-[#27272A] bg-[#111113] p-1.5 shadow-[0_18px_40px_rgba(0,0,0,0.72)]"
          >
            <div className="flex items-center gap-2.5 px-2.5 py-2">
              <div className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-[7px] border border-[#27272A] bg-[#18181B]">
                {accountUuid && !avatarFailed ? (
                  <img
                    src={`https://mc-heads.net/avatar/${accountUuid}/32`}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-[11px] font-semibold uppercase text-[#FAFAFA]">
                    {displayName.slice(0, 2)}
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-semibold text-[#FAFAFA]">{displayName}</div>
                <div className="flex items-center gap-1.5 text-[10px] text-[#71717A]">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isOnline ? "bg-[#FAFAFA]" : "bg-[#71717A]"
                    }`}
                  />
                  <span>{accountModeLabel}</span>
                </div>
              </div>
            </div>

            <div className="my-1 h-px bg-[#1F1F23]" />

            <button
              type="button"
              onClick={() => {
                setAccountOpen(false);
                onSelectTab("settings");
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-2 text-left text-xs font-medium text-[#FAFAFA] transition-colors hover:bg-[#1F1F23] hover:text-[#FAFAFA]"
            >
              <Settings className="h-3.5 w-3.5 text-[#A1A1AA]" />
              <span>Ajustes y cuentas</span>
            </button>

            {onSwitchAccount && (
              <button
                type="button"
                onClick={() => {
                  setAccountOpen(false);
                  onSwitchAccount();
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-2 text-left text-xs font-medium text-[#FAFAFA] transition-colors hover:bg-[#1F1F23] hover:text-[#FAFAFA]"
              >
                <LogOut className="h-3.5 w-3.5 text-[#A1A1AA]" />
                <span>Cerrar sesión</span>
              </button>
            )}
          </div>,
          document.body
        )}
    </aside>
  );
};
