import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  Download,
  Eraser,
  Eye,
  EyeOff,
  PaintBucket,
  Paintbrush,
  Pipette,
  Redo2,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { HeroSkinCanvas, type SkinPose } from "../../components/skin/HeroSkinCanvas";
import {
  applyBrushStroke,
  BASIC_PALETTE,
  BODY_PART_LABELS,
  clonePixels,
  DEFAULT_VISIBILITY,
  floodFillInActivePart,
  getBodyPartAt,
  hexToRgba,
  MAX_HISTORY_STEPS,
  pushHistorySnapshot,
  rgbaToHex,
  stepRedo,
  stepUndo,
  type BodyPartKey,
  type BodyPartVisibility,
  type EditorTool,
  type HistoryState,
} from "./skinEditorUtils";

interface SkinEditor2DModalProps {
  open: boolean;
  initialSkinUrl: string;
  isComposed64?: boolean;
  playerName: string;
  hasNebulaAccount: boolean;
  busy: boolean;
  onClose: () => void;
  onLivePreviewChange: (dataUrl: string) => void;
  onSaveLocal: (dataUrl: string) => Promise<void>;
  onSaveNebula: (dataUrl: string) => Promise<void>;
  onDownloadPng: (dataUrl: string) => void;
}

const ZOOM_LEVELS = [8, 10, 12, 16] as const;

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo cargar la textura para el taller 2D."));
    img.src = src;
  });
}

function pixelsToDataUrl(pixels: Uint8ClampedArray, width: number, height: number): string {
  const off = document.createElement("canvas");
  off.width = width;
  off.height = height;
  const ctx = off.getContext("2d");
  if (!ctx) return "";
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
  return off.toDataURL("image/png");
}

export const SkinEditor2DModal: React.FC<SkinEditor2DModalProps> = ({
  open,
  initialSkinUrl,
  isComposed64 = false,
  playerName,
  hasNebulaAccount,
  busy,
  onClose,
  onLivePreviewChange,
  onSaveLocal,
  onSaveNebula,
  onDownloadPng,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pixelsRef = useRef<Uint8ClampedArray | null>(null);
  const dimsRef = useRef<{ w: number; h: number }>({ w: 64, h: 64 });
  const isDrawingRef = useRef(false);
  const strokeStartedRef = useRef(false);
  const initialSkinUrlRef = useRef(initialSkinUrl);
  initialSkinUrlRef.current = initialSkinUrl;

  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 64, h: 64 });
  const [zoom, setZoom] = useState<number>(8);
  const [tool, setTool] = useState<EditorTool>("brush1");
  const [color, setColor] = useState<string>("#a855f7");
  const [visibility, setVisibility] = useState<BodyPartVisibility>({ ...DEFAULT_VISIBILITY });
  const [history, setHistory] = useState<HistoryState>({ past: [], future: [] });
  const [previewUrl, setPreviewUrl] = useState<string>(initialSkinUrl);
  const [hoverInfo, setHoverInfo] = useState<string>("Pasa el cursor por el lienzo");
  const [pose, setPose] = useState<SkinPose>("static");
  const [loadError, setLoadError] = useState<string | null>(null);

  const paintEditorCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const pixels = pixelsRef.current;
    if (!canvas || !pixels) return;
    const { w, h } = dimsRef.current;
    canvas.width = w * zoom;
    canvas.height = h * zoom;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Fondo ajedrezado para visualizar transparencia
    const half = Math.max(2, Math.floor(zoom / 2));
    for (let y = 0; y < canvas.height; y += half) {
      for (let x = 0; x < canvas.width; x += half) {
        ctx.fillStyle = ((x / half + y / half) & 1) === 0 ? "#181a2a" : "#10121e";
        ctx.fillRect(x, y, half, half);
      }
    }

    // Dibujar píxeles respetando la visibilidad de cada parte/capa
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const part = getBodyPartAt(px, py, w, h);
        const visible = part ? visibility[part] : true;
        const i = (py * w + px) * 4;
        const a = pixels[i + 3];
        if (a > 0) {
          ctx.fillStyle = `rgba(${pixels[i]},${pixels[i + 1]},${pixels[i + 2]},${(a / 255) * (visible ? 1 : 0.14)})`;
          ctx.fillRect(px * zoom, py * zoom, zoom, zoom);
        }
        if (part && !visibility[part]) {
          ctx.fillStyle = "rgba(5, 6, 17, 0.55)";
          ctx.fillRect(px * zoom, py * zoom, zoom, zoom);
        }
      }
    }

    // Cuadrícula sutil por píxel
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= w; x++) {
      const gx = x * zoom + 0.5;
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h * zoom);
    }
    for (let y = 0; y <= h; y++) {
      const gy = y * zoom + 0.5;
      ctx.moveTo(0, gy);
      ctx.lineTo(w * zoom, gy);
    }
    ctx.stroke();
  }, [zoom, visibility]);

  const syncPreview = useCallback(() => {
    const pixels = pixelsRef.current;
    if (!pixels) return;
    const { w, h } = dimsRef.current;
    const url = pixelsToDataUrl(pixels, w, h);
    if (url) {
      setPreviewUrl(url);
      onLivePreviewChange(url);
    }
  }, [onLivePreviewChange]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadError(null);

    void loadImg(initialSkinUrlRef.current)
      .then((img) => {
        if (cancelled) return;
        const w = 64;
        const h = img.height === 32 ? 32 : 64;
        const off = document.createElement("canvas");
        off.width = w;
        off.height = h;
        const ctx = off.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        pixelsRef.current = new Uint8ClampedArray(imgData.data);
        dimsRef.current = { w, h };
        setDims({ w, h });
        setHistory({ past: [], future: [] });
        setVisibility({ ...DEFAULT_VISIBILITY });
        setPreviewUrl(off.toDataURL("image/png"));
        requestAnimationFrame(paintEditorCanvas);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : String(err));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (open) paintEditorCanvas();
  }, [open, zoom, visibility, paintEditorCanvas]);

  const handleUndo = useCallback(() => {
    if (!pixelsRef.current) return;
    const res = stepUndo(history, pixelsRef.current);
    if (!res) return;
    pixelsRef.current = res.pixels;
    setHistory(res.history);
    paintEditorCanvas();
    syncPreview();
  }, [history, paintEditorCanvas, syncPreview]);

  const handleRedo = useCallback(() => {
    if (!pixelsRef.current) return;
    const res = stepRedo(history, pixelsRef.current);
    if (!res) return;
    pixelsRef.current = res.pixels;
    setHistory(res.history);
    paintEditorCanvas();
    syncPreview();
  }, [history, paintEditorCanvas, syncPreview]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "z")
      ) {
        e.preventDefault();
        handleRedo();
      } else if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleUndo, handleRedo, onClose]);

  const getPixelCoords = (e: React.MouseEvent<HTMLCanvasElement>): [number, number] | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const px = Math.floor(((e.clientX - rect.left) * scaleX) / zoom);
    const py = Math.floor(((e.clientY - rect.top) * scaleY) / zoom);
    const { w, h } = dimsRef.current;
    if (px < 0 || py < 0 || px >= w || py >= h) return null;
    return [px, py];
  };

  const applyAtPixel = (px: number, py: number, isInitialClick: boolean) => {
    const pixels = pixelsRef.current;
    if (!pixels) return;
    const { w, h } = dimsRef.current;

    if (tool === "eyedropper") {
      const i = (py * w + px) * 4;
      if (pixels[i + 3] > 0) {
        setColor(rgbaToHex(pixels[i], pixels[i + 1], pixels[i + 2]));
      }
      setTool("brush1");
      return;
    }

    if (tool === "bucket") {
      if (!isInitialClick) return;
      const before = clonePixels(pixels);
      const filled = floodFillInActivePart(pixels, w, h, px, py, hexToRgba(color), visibility);
      if (filled > 0) {
        setHistory((prev) => pushHistorySnapshot(prev, before));
        paintEditorCanvas();
        syncPreview();
      }
      return;
    }

    const rgba: [number, number, number, number] =
      tool === "eraser" ? [0, 0, 0, 0] : hexToRgba(color);
    const size: 1 | 2 = tool === "brush2" ? 2 : 1;

    if (isInitialClick && !strokeStartedRef.current) {
      const before = clonePixels(pixels);
      const changed = applyBrushStroke(pixels, w, h, px, py, size, rgba, visibility);
      if (changed) {
        strokeStartedRef.current = true;
        setHistory((prev) => pushHistorySnapshot(prev, before));
        paintEditorCanvas();
        syncPreview();
      }
      return;
    }

    const changed = applyBrushStroke(pixels, w, h, px, py, size, rgba, visibility);
    if (changed) {
      paintEditorCanvas();
      syncPreview();
    }
  };

  const togglePart = (key: BodyPartKey) => {
    setVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Taller de Skins 2D"
    >
      <div className="galaxy-glass-strong flex max-h-[calc(100vh-24px)] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-white/15 shadow-2xl">
        {/* Cabecera */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-400/40 bg-violet-500/20">
              <Paintbrush className="h-4 w-4 text-violet-200" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Taller de Skins 2D</h2>
              <p className="text-[11px] text-slate-400">
                Textura {dims.w}×{dims.h}
                {isComposed64 && (
                  <span className="ml-1.5 rounded bg-violet-500/25 px-1.5 py-0.5 text-[10px] font-medium text-violet-200">
                    Editas la versión compuesta 64×64
                  </span>
                )}{" "}
                · {hoverInfo} · Historial {history.past.length}/{MAX_HISTORY_STEPS}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/35 p-0.5 text-[11px]">
              {ZOOM_LEVELS.map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoom(z)}
                  className={`cursor-pointer rounded-lg px-2 py-1 font-mono font-semibold ${
                    zoom === z ? "bg-violet-600 text-white" : "text-slate-300 hover:text-white"
                  }`}
                >
                  {z}×
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleUndo}
              disabled={history.past.length === 0}
              title="Deshacer (Ctrl+Z)"
              aria-label="Deshacer"
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-white/15 bg-white/8 px-2.5 py-1.5 text-xs text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={history.future.length === 0}
              title="Rehacer (Ctrl+Y)"
              aria-label="Rehacer"
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-white/15 bg-white/8 px-2.5 py-1.5 text-xs text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar taller"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {loadError && (
          <div className="mx-5 mt-3 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-100">
            {loadError}
          </div>
        )}

        {/* Cuerpo: Lienzo 2D a la izquierda + Controles y visor 3D a la derecha */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden p-4 lg:grid-cols-12">
          <div className="galaxy-scrollbar flex items-start overflow-auto rounded-2xl border border-white/10 bg-[#060714] p-3 lg:col-span-7">
            <canvas
              ref={canvasRef}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                isDrawingRef.current = true;
                strokeStartedRef.current = false;
                const coords = getPixelCoords(e);
                if (coords) applyAtPixel(coords[0], coords[1], true);
              }}
              onMouseMove={(e) => {
                const coords = getPixelCoords(e);
                if (coords) {
                  const part = getBodyPartAt(coords[0], coords[1], dims.w, dims.h);
                  setHoverInfo(
                    `X:${coords[0]} Y:${coords[1]} · ${part ? part : "fuera de UV"}`
                  );
                  if (isDrawingRef.current) {
                    applyAtPixel(coords[0], coords[1], false);
                  }
                }
              }}
              onMouseUp={() => {
                isDrawingRef.current = false;
                strokeStartedRef.current = false;
              }}
              onMouseLeave={() => {
                isDrawingRef.current = false;
                strokeStartedRef.current = false;
              }}
              style={{ imageRendering: "pixelated" }}
              className="mx-auto shrink-0 cursor-crosshair rounded border border-white/15"
            />
          </div>

          <div className="galaxy-scrollbar flex flex-col gap-3 overflow-y-auto pr-1 lg:col-span-5">
            {/* Herramientas */}
            <div className="rounded-2xl border border-white/10 bg-black/30 p-3 text-xs">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Herramientas
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {[
                  { id: "brush1" as const, label: "1px", icon: <Paintbrush className="h-3.5 w-3.5" /> },
                  { id: "brush2" as const, label: "2px", icon: <Paintbrush className="h-4 w-4" /> },
                  { id: "eraser" as const, label: "Borrar", icon: <Eraser className="h-3.5 w-3.5" /> },
                  { id: "bucket" as const, label: "Bote", icon: <PaintBucket className="h-3.5 w-3.5" /> },
                  { id: "eyedropper" as const, label: "Gotero", icon: <Pipette className="h-3.5 w-3.5" /> },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTool(t.id)}
                    className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border px-1.5 py-2 text-[10px] font-medium transition ${
                      tool === t.id
                        ? "border-violet-400 bg-violet-500/30 text-white"
                        : "border-white/10 bg-white/5 text-slate-300 hover:border-white/25"
                    }`}
                  >
                    {t.icon}
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Color y paleta */}
            <div className="rounded-2xl border border-white/10 bg-black/30 p-3 text-xs">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Color
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    aria-label="Selector de color libre"
                    className="h-6 w-8 cursor-pointer rounded border border-white/15 bg-transparent"
                  />
                  <input
                    type="text"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="w-[74px] rounded-lg border border-white/10 bg-black/40 px-2 py-1 font-mono text-[10px] text-white focus:border-violet-400 focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {BASIC_PALETTE.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setColor(swatch)}
                    title={swatch}
                    aria-label={`Color ${swatch}`}
                    style={{ backgroundColor: swatch }}
                    className={`h-6 w-full cursor-pointer rounded-md border transition ${
                      color.toLowerCase() === swatch
                        ? "scale-105 border-white ring-2 ring-violet-400"
                        : "border-white/20 hover:border-white/60"
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Visibilidad por parte del cuerpo */}
            <div className="rounded-2xl border border-white/10 bg-black/30 p-3 text-xs">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Partes / capas visibles
              </div>
              <div className="flex flex-wrap gap-1.5">
                {BODY_PART_LABELS.map((p) => {
                  const active = visibility[p.key];
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => togglePart(p.key)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                        active
                          ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-100"
                          : "border-white/10 bg-white/5 text-slate-500"
                      }`}
                    >
                      {active ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                      <span>{p.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Vista previa 3D en vivo */}
            <div className="flex h-[245px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-black/30 p-2">
              <HeroSkinCanvas
                skinUrl={previewUrl}
                playerName={playerName}
                pose={pose}
                onChangePose={setPose}
                compact
              />
            </div>
          </div>
        </div>

        {/* Footer de acciones reutilizando funciones existentes de WardrobeView */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-5 py-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onSaveLocal(previewUrl)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Aplicar en Inicio y guardar
            </button>
            {hasNebulaAccount && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSaveNebula(previewUrl)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Guardar en Nebula Account
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onDownloadPng(previewUrl)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/15"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar PNG
            </button>
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/10"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
