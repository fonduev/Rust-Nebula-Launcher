import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CornerDownLeft, Search, X } from "lucide-react";
import { appT } from "../../i18n/app";

export interface PaletteCommand {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  keywords?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  language?: string;
  commands: PaletteCommand[];
  onClose: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  language = "es",
  commands,
  onClose,
}) => {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) =>
      `${c.label} ${c.group} ${c.subtitle ?? ""} ${c.keywords ?? ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIdx(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === "Enter" && filtered[activeIdx]) {
        e.preventDefault();
        const cmd = filtered[activeIdx];
        onClose();
        cmd.run();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, filtered, activeIdx, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={appT(language, "palette.title")}
      className="fixed inset-0 z-[220] flex items-start justify-center bg-[#09090B]/78 px-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="nebula-pop w-full max-w-lg overflow-hidden rounded-[12px] border border-[#27272A] bg-[#111113] shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-[#1F1F23] px-4 py-3 focus-within:border-[#FAFAFA]/50">
          <Search className="h-4 w-4 shrink-0 text-[#71717A]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={appT(language, "palette.placeholder")}
            aria-label={appT(language, "palette.title")}
            className="w-full bg-transparent px-1 text-sm text-[#FAFAFA] placeholder:text-[#71717A] focus:outline-none focus-visible:!outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={appT(language, "common.close")}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="galaxy-scrollbar max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-[#71717A]">
              {appT(language, "palette.empty")}
            </div>
          ) : (
            filtered.map((cmd, idx) => {
              const selected = idx === activeIdx;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    onClose();
                    cmd.run();
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[8px] px-3 py-2 text-left text-xs transition-colors ${
                    selected ? "bg-[#27272A] text-[#FAFAFA]" : "text-[#A1A1AA] hover:bg-[#18181B]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[#FAFAFA]">{cmd.label}</div>
                    <div className="truncate text-[10px] text-[#71717A]">
                      {cmd.group}
                      {cmd.subtitle ? ` · ${cmd.subtitle}` : ""}
                    </div>
                  </div>
                  {selected && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
