import React, { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  FolderOpen,
  RotateCw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

export interface LightboxShotItem {
  instanceFolder: string;
  instanceName: string;
  filename: string;
  sizeBytes: number;
  createdMs: number;
  width?: number | null;
  height?: number | null;
  previewDataUrl?: string | null;
}

interface ScreenshotsLightboxProps {
  items: LightboxShotItem[];
  index: number;
  onChangeIndex: (next: number) => void;
  onClose: () => void;
  onCopy: (item: LightboxShotItem) => void;
  onReveal: (item: LightboxShotItem) => void;
  onDelete: (item: LightboxShotItem) => void;
}

export const ScreenshotsLightbox: React.FC<ScreenshotsLightboxProps> = ({
  items,
  index,
  onChangeIndex,
  onClose,
  onCopy,
  onReveal,
  onDelete,
}) => {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });
  const [confirmDelete, setConfirmDelete] = useState(false);

  const current = items[index];

  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setPan({ x: 0, y: 0 });
    setConfirmDelete(false);
  }, [index]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" && items.length > 1) {
        onChangeIndex((index - 1 + items.length) % items.length);
      } else if (e.key === "ArrowRight" && items.length > 1) {
        onChangeIndex((index + 1) % items.length);
      } else if (e.key === "+" || e.key === "=") {
        setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))));
      } else if (e.key === "-") {
        setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))));
      } else if (e.key === "r" || e.key === "R") {
        setRotation((r) => (r + 90) % 360);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [index, items.length, onChangeIndex, onClose]);

  if (!current) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-black/92 backdrop-blur-md"
      role="dialog"
      aria-label="Visor de capturas pantalla completa"
    >
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-black/60 px-5 py-3 text-xs">
        <div className="min-w-0">
          <div className="truncate font-mono text-sm font-bold text-white">
            {current.filename}
          </div>
          <div className="text-[11px] text-slate-400">
            {current.instanceName} · {index + 1}/{items.length}
            {current.width && current.height ? ` · ${current.width}×${current.height}` : ""}
            {` · ${(current.sizeBytes / 1024).toFixed(1)} KB`}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            title="Alejar (-)"
            aria-label="Alejar"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            className="cursor-pointer rounded-lg border border-white/15 bg-white/8 p-2 text-slate-200 hover:bg-white/15"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[46px] text-center font-mono text-[11px] text-slate-200">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            title="Acercar (+)"
            aria-label="Acercar"
            onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
            className="cursor-pointer rounded-lg border border-white/15 bg-white/8 p-2 text-slate-200 hover:bg-white/15"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Rotar 90° (R)"
            aria-label="Rotar 90 grados"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/8 px-2.5 py-2 text-[11px] text-slate-200 hover:bg-white/15"
          >
            <RotateCw className="h-3.5 w-3.5" />
            {rotation}°
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setRotation(0);
              setPan({ x: 0, y: 0 });
            }}
            className="cursor-pointer rounded-lg border border-white/15 bg-white/8 px-2.5 py-2 text-[11px] text-slate-200 hover:bg-white/15"
          >
            Reset
          </button>
          <span className="mx-1 h-5 w-px bg-white/15" />
          <button
            type="button"
            title="Copiar al portapapeles"
            onClick={() => onCopy(current)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/8 px-2.5 py-2 text-[11px] text-white hover:bg-white/15"
          >
            <Copy className="h-3.5 w-3.5" />
            Copiar
          </button>
          <button
            type="button"
            title="Revelar en el Explorador de Windows"
            onClick={() => onReveal(current)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 py-2 text-[11px] text-amber-100 hover:bg-amber-500/25"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Explorador
          </button>
          {confirmDelete ? (
            <>
              <button
                type="button"
                onClick={() => onDelete(current)}
                className="cursor-pointer rounded-lg bg-rose-600 px-2.5 py-2 text-[11px] font-bold text-white hover:bg-rose-500"
              >
                Sí, eliminar
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="cursor-pointer rounded-lg border border-white/15 bg-white/8 px-2 py-2 text-[11px] text-slate-200"
              >
                Cancelar
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-400/35 bg-rose-500/15 px-2.5 py-2 text-[11px] text-rose-100 hover:bg-rose-500/25"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Eliminar
            </button>
          )}
          <button
            type="button"
            aria-label="Cerrar visor"
            onClick={onClose}
            className="ml-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Canvas area with zoom / pan / rotate */}
      <div
        className={`relative flex flex-1 items-center justify-center overflow-hidden ${
          dragging ? "cursor-grabbing" : zoom > 1 ? "cursor-grab" : "cursor-default"
        }`}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.15 : -0.15;
          setZoom((z) => Math.max(0.5, Math.min(4, Number((z + delta).toFixed(2)))));
        }}
        onPointerDown={(e) => {
          setDragging(true);
          setDragOrigin({ x: e.clientX - pan.x, y: e.clientY - pan.y });
        }}
        onPointerMove={(e) => {
          if (!dragging) return;
          setPan({ x: e.clientX - dragOrigin.x, y: e.clientY - dragOrigin.y });
        }}
        onPointerUp={() => setDragging(false)}
        onPointerLeave={() => setDragging(false)}
      >
        {items.length > 1 && (
          <button
            type="button"
            aria-label="Captura anterior"
            onClick={(e) => {
              e.stopPropagation();
              onChangeIndex((index - 1 + items.length) % items.length);
            }}
            className="absolute left-4 z-10 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/55 text-white hover:bg-violet-600/70"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}

        {current.previewDataUrl ? (
          <img
            src={current.previewDataUrl}
            alt={current.filename}
            draggable={false}
            className="max-h-[82vh] max-w-[88vw] select-none rounded-xl shadow-2xl transition-transform duration-150"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
            }}
          />
        ) : (
          <div className="text-sm text-slate-400">Sin vista previa disponible</div>
        )}

        {items.length > 1 && (
          <button
            type="button"
            aria-label="Siguiente captura"
            onClick={(e) => {
              e.stopPropagation();
              onChangeIndex((index + 1) % items.length);
            }}
            className="absolute right-4 z-10 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/55 text-white hover:bg-violet-600/70"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>

      <div className="border-t border-white/10 bg-black/50 px-5 py-2 text-center text-[10px] text-slate-400">
        Atajos: <kbd className="rounded bg-white/10 px-1">←</kbd> /{" "}
        <kbd className="rounded bg-white/10 px-1">→</kbd> navegar ·{" "}
        <kbd className="rounded bg-white/10 px-1">+</kbd>/<kbd className="rounded bg-white/10 px-1">-</kbd> o rueda zoom ·{" "}
        arrastra para mover · <kbd className="rounded bg-white/10 px-1">R</kbd> rotar 90° ·{" "}
        <kbd className="rounded bg-white/10 px-1">Esc</kbd> cerrar
      </div>
    </div>
  );
};
