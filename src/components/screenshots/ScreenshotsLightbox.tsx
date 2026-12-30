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
      className="fixed inset-0 z-[70] flex flex-col bg-[#09090B]/96"
      role="dialog"
      aria-label="Visor de capturas"
    >
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F1F23] bg-[#111113] px-5 py-3 text-xs">
        <div className="min-w-0">
          <div className="truncate font-mono text-sm font-medium text-[#FAFAFA]">
            {current.filename}
          </div>
          <div className="tabular-nums text-[11px] text-[#71717A]">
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
            className="obs-btn-secondary cursor-pointer p-2"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="tabular-nums min-w-[46px] text-center text-[11px] text-[#A1A1AA]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            title="Acercar (+)"
            aria-label="Acercar"
            onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
            className="obs-btn-secondary cursor-pointer p-2"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Rotar 90° (R)"
            aria-label="Rotar 90 grados"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1 px-2.5 py-2 text-[11px]"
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
            className="obs-btn-secondary cursor-pointer px-2.5 py-2 text-[11px]"
          >
            Reset
          </button>
          <span className="mx-1 h-5 w-px bg-[#27272A]" />
          <button
            type="button"
            title="Copiar al portapapeles"
            onClick={() => onCopy(current)}
            className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1 px-2.5 py-2 text-[11px]"
          >
            <Copy className="h-3.5 w-3.5" />
            Copiar
          </button>
          <button
            type="button"
            title="Mostrar en el Explorador"
            onClick={() => onReveal(current)}
            className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1 px-2.5 py-2 text-[11px]"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Explorador
          </button>
          {confirmDelete ? (
            <>
              <button
                type="button"
                onClick={() => onDelete(current)}
                className="cursor-pointer rounded-[7px] bg-[#27272A] px-2.5 py-2 text-[11px] font-semibold text-[#FAFAFA]"
              >
                Confirmar
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="obs-btn-secondary cursor-pointer px-2 py-2 text-[11px]"
              >
                Cancelar
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1 px-2.5 py-2 text-[11px] hover:border-[#FAFAFA]/60 hover:text-[#FAFAFA]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Eliminar
            </button>
          )}
          <button
            type="button"
            aria-label="Cerrar visor"
            onClick={onClose}
            className="ml-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Canvas area */}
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
            className="obs-btn-secondary absolute left-4 z-10 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {current.previewDataUrl ? (
          <img
            src={current.previewDataUrl}
            alt={current.filename}
            draggable={false}
            className="max-h-[82vh] max-w-[88vw] select-none rounded-[8px] shadow-2xl transition-transform duration-150"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
            }}
          />
        ) : (
          <div className="text-sm text-[#71717A]">Sin vista previa disponible</div>
        )}

        {items.length > 1 && (
          <button
            type="button"
            aria-label="Siguiente captura"
            onClick={(e) => {
              e.stopPropagation();
              onChangeIndex((index + 1) % items.length);
            }}
            className="obs-btn-secondary absolute right-4 z-10 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      <div className="border-t border-[#1F1F23] bg-[#111113] px-5 py-2 text-center text-[10px] text-[#71717A]">
        Atajos: <kbd className="rounded bg-[#18181B] px-1">←</kbd> /{" "}
        <kbd className="rounded bg-[#18181B] px-1">→</kbd> navegar ·{" "}
        <kbd className="rounded bg-[#18181B] px-1">+</kbd>/<kbd className="rounded bg-[#18181B] px-1">-</kbd> zoom ·{" "}
        <kbd className="rounded bg-[#18181B] px-1">R</kbd> rotar ·{" "}
        <kbd className="rounded bg-[#18181B] px-1">Esc</kbd> cerrar
      </div>
    </div>
  );
};
