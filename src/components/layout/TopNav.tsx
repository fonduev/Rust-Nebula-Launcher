import React from "react";
import { Minus, Square, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriRuntime } from "../../lib/tauri";

export type { NavTab } from "./Sidebar";

/**
 * Barra superior frameless ultra minimalista:
 * solo región arrastrable y controles de ventana (- □ ×).
 */
export const TopNav: React.FC<{ transparent?: boolean }> = ({ transparent = false }) => {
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
      className={`relative z-20 flex h-9 shrink-0 items-center justify-end px-2.5 ${
        transparent ? "bg-transparent" : "bg-[#09090B]/95"
      }`}
    >
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={handleMinimize}
          aria-label="Minimizar"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA] focus:outline-none"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleToggleMaximize}
          aria-label="Maximizar"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA] focus:outline-none"
        >
          <Square className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Cerrar"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] transition-colors hover:bg-[#27272A] hover:text-[#FAFAFA] focus:outline-none"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
};
