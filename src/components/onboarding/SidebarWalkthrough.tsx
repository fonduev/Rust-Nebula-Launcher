import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

interface WalkthroughStep {
  selectors: string[];
  titleEs: string;
  titleEn: string;
  bodyEs: string;
  bodyEn: string;
}

const STEPS: WalkthroughStep[] = [
  {
    selectors: ['[data-tour="instances"]'],
    titleEs: "Instancias",
    titleEn: "Instances",
    bodyEs: "Crea y organiza tus versiones y modpacks sin mezclar archivos.",
    bodyEn: "Create and organize your versions and modpacks without mixing files.",
  },
  {
    selectors: ['[data-tour="discover"]'],
    titleEs: "Workshop",
    titleEn: "Workshop",
    bodyEs: "Busca mods, shaders y paquetes para añadirlos directo a tus instancias.",
    bodyEn: "Browse mods, shaders, and packs to add directly to your instances.",
  },
  {
    selectors: ['[data-tour="wardrobe"]', '[data-tour="social"]'],
    titleEs: "Skins y Social",
    titleEn: "Skins & Social",
    bodyEs: "Personaliza tu aspecto en el Armario y conecta con tus amigos.",
    bodyEn: "Customize your look in the Wardrobe and connect with friends.",
  },
  {
    selectors: ['[data-tour="settings"]'],
    titleEs: "Ajustes",
    titleEn: "Settings",
    bodyEs:
      "Aquí cambias idioma, RAM, carpeta, apariencia, Java, cachés y diagnóstico.",
    bodyEn:
      "Change language, RAM, folder, appearance, Java, caches, and diagnostics here.",
  },
];

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface SidebarWalkthroughProps {
  open: boolean;
  language: string;
  onFinish: () => void;
}

function measureSelectors(selectors: string[]): RectBox | null {
  const rects = selectors
    .map((sel) => document.querySelector(sel)?.getBoundingClientRect() ?? null)
    .filter((r): r is DOMRect => Boolean(r && r.width > 0 && r.height > 0));
  if (rects.length === 0) return null;
  const top = Math.min(...rects.map((r) => r.top));
  const left = Math.min(...rects.map((r) => r.left));
  const right = Math.max(...rects.map((r) => r.right));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  const insetX = right - left >= 56 ? 8 : -3;
  const padY = 2;
  return {
    top: Math.max(4, top - padY),
    left: Math.max(4, left + insetX),
    width: Math.max(24, right - left - insetX * 2),
    height: bottom - top + padY * 2,
  };
}

export const SidebarWalkthrough: React.FC<SidebarWalkthroughProps> = ({
  open,
  language,
  onFinish,
}) => {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<RectBox | null>(null);
  const isEn = language === "en";
  const step = STEPS[index];

  useEffect(() => {
    if (!open) return;
    setIndex(0);
  }, [open]);

  useEffect(() => {
    if (!open || !step) return;
    const update = () => {
      setBox(measureSelectors(step.selectors));
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [open, step]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onFinish();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onFinish]);

  if (!open || !step) return null;

  const isLast = index === STEPS.length - 1;
  const cardWidth = 288;
  const vh = typeof window !== "undefined" ? window.innerHeight : 760;
  const rawTop = box ? box.top + box.height / 2 - 76 : vh / 2 - 76;
  const clampedTop = Math.max(18, Math.min(rawTop, vh - 190));
  const cardLeft = box ? box.left + box.width + 14 : 78;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? "Quick guide" : "Guía rápida"}
      className="fixed inset-0 z-[210]"
    >
      {/* Fondo sutil (solo si no se pudo medir el elemento objetivo) */}
      <div
        className={`absolute inset-0 ${box ? "bg-transparent" : "bg-[#09090B]/75"}`}
        onClick={onFinish}
        aria-hidden="true"
      />

      {/* Recorte/spotlight limpio alrededor del icono real de la barra lateral */}
      {box && (
        <div
          aria-hidden="true"
          style={{
            position: "fixed",
            top: box.top,
            left: box.left,
            width: box.width,
            height: box.height,
          }}
          className="pointer-events-none rounded-[10px] border border-[#FAFAFA] shadow-[0_0_0_9999px_rgba(9,9,11,0.74)] transition-all duration-150"
        />
      )}

      {/* Tarjeta tooltip */}
      <div
        style={{
          position: "fixed",
          top: clampedTop,
          left: cardLeft,
          width: cardWidth,
        }}
        className="nebula-pop rounded-[10px] border border-[#27272A] bg-[#111113] p-4 shadow-2xl transition-all duration-150"
      >
        <div className="mb-2 flex items-start justify-between gap-2">
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#71717A]">
              {isEn
                ? `Quick guide · ${index + 1}/${STEPS.length}`
                : `Guía rápida · ${index + 1}/${STEPS.length}`}
            </div>
            <h3 className="mt-0.5 font-display text-sm font-semibold text-[#FAFAFA]">
              {isEn ? step.titleEn : step.titleEs}
            </h3>
          </div>
          <button
            type="button"
            onClick={onFinish}
            aria-label={isEn ? "Skip guide" : "Omitir guía"}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-[#A1A1AA]">
          {isEn ? step.bodyEn : step.bodyEs}
        </p>

        <div className="mt-3 flex items-center gap-1">
          {STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-1 flex-1 rounded-full ${
                i <= index ? "bg-[#FAFAFA]" : "bg-[#27272A]"
              }`}
            />
          ))}
        </div>

        <div className="mt-3.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onFinish}
            className="cursor-pointer text-[11px] text-[#A1A1AA] hover:text-[#FAFAFA]"
          >
            {isEn ? "Skip guide" : "Omitir guía"}
          </button>
          <div className="flex items-center gap-1.5">
            {index > 0 && (
              <button
                type="button"
                onClick={() => setIndex((i) => Math.max(0, i - 1))}
                className="obs-btn-secondary cursor-pointer px-2.5 py-1 text-[11px] font-medium"
              >
                {isEn ? "Back" : "Atrás"}
              </button>
            )}
            <button
              type="button"
              onClick={() => (isLast ? onFinish() : setIndex((i) => i + 1))}
              className="obs-btn-primary cursor-pointer px-3 py-1 text-[11px] font-semibold"
            >
              {isLast
                ? isEn
                  ? "Got it"
                  : "Entendido"
                : isEn
                  ? "Next"
                  : "Siguiente"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
