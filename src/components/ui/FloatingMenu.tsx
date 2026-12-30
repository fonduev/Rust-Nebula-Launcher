import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface FloatingMenuItem {
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
}

interface FloatingMenuProps {
  open: boolean;
  anchorEl: HTMLElement | null;
  onClose: () => void;
  items: FloatingMenuItem[];
  align?: "left" | "right";
  width?: number;
}

export const FloatingMenu: React.FC<FloatingMenuProps> = ({
  open,
  anchorEl,
  onClose,
  items,
  align = "right",
  width = 188,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: -9999,
    left: -9999,
    ready: false,
  });

  useLayoutEffect(() => {
    if (!open || !anchorEl) {
      setPos({ top: -9999, left: -9999, ready: false });
      return;
    }

    const update = () => {
      const rect = anchorEl.getBoundingClientRect();
      const menuH = menuRef.current?.offsetHeight || items.length * 34 + 12;
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      let top = rect.bottom + 6;
      if (top + menuH > vh - 12 && rect.top - menuH - 6 >= 12) {
        top = rect.top - menuH - 6;
      } else if (top + menuH > vh - 12) {
        top = Math.max(12, vh - menuH - 12);
      }

      let left = align === "right" ? rect.right - width : rect.left;
      if (left + width > vw - 12) left = vw - width - 12;
      if (left < 12) left = 12;

      setPos({ top, left, ready: true });
    };

    update();
    menuRef.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, anchorEl, align, width, items.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t)) return;
      if (anchorEl?.contains(t)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        anchorEl?.focus({ preventScroll: true });
        onClose();
      } else if (e.key === "Tab") {
        onClose();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button:enabled") ?? []);
        const index = items.findIndex(item => item === document.activeElement);
        items[(index + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    // Capture before the portal stops key events from reaching the parent card.
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, anchorEl, onClose]);

  if (!open || !anchorEl) return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      onKeyDown={e => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: "fixed",
        top: pos.top,
        left: pos.left,
        width,
        opacity: pos.ready ? 1 : 0,
      }}
      className="z-[120] rounded-[9px] border border-[#27272A] bg-[#111113] p-1 shadow-[0_14px_36px_rgba(0,0,0,0.68)] transition-opacity duration-100"
    >
      {items.map((item, idx) => (
        <React.Fragment key={`${item.label}-${idx}`}>
          {item.dividerBefore && <div className="my-1 h-px bg-[#1F1F23]" />}
          <button
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              item.onClick();
            }}
            className={`flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-left text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              item.danger
                ? "text-[#A1A1AA] hover:bg-[#27272A]/15 hover:text-[#FAFAFA]"
                : "text-[#FAFAFA] hover:bg-[#1F1F23] hover:text-[#FAFAFA]"
            }`}
          >
            {item.icon && (
              <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center opacity-80">
                {item.icon}
              </span>
            )}
            <span className="truncate">{item.label}</span>
          </button>
        </React.Fragment>
      ))}
    </div>,
    document.body
  );
};
