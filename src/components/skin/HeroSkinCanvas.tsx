import React, { useEffect, useRef, useState } from "react";
import { RotateCw } from "lucide-react";
import { IdleAnimation, SkinViewer, WalkingAnimation } from "skinview3d";

export type SkinPose = "idle" | "walk" | "static";

interface HeroSkinCanvasProps {
  skinUrl?: string;
  playerName: string;
  accountStatus?: string;
  pose: SkinPose;
  onChangePose: (pose: SkinPose) => void;
  compact?: boolean;
}

const POSE_OPTIONS: { id: SkinPose; label: string }[] = [
  { id: "idle", label: "Reposo" },
  { id: "walk", label: "Caminar" },
  { id: "static", label: "Quieto" },
];

export const HeroSkinCanvas: React.FC<HeroSkinCanvasProps> = ({
  skinUrl = "/textures/default_skin.png",
  playerName,
  accountStatus,
  pose,
  onChangePose,
  compact = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewerRef = useRef<SkinViewer | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const initialRect = container.getBoundingClientRect();
    const minH = compact ? 150 : 280;
    const initialWidth = Math.max(200, Math.floor(initialRect.width || 360));
    const initialHeight = Math.max(minH, Math.floor(initialRect.height || (compact ? 180 : 420)));

    let viewer: SkinViewer;
    try {
      viewer = new SkinViewer({
        canvas,
        width: initialWidth,
        height: initialHeight,
        skin: skinUrl,
        model: "auto-detect",
        fov: 40,
        zoom: 0.9,
        enableControls: true,
      });
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : "No se pudo inicializar WebGL.");
      return;
    }

    viewer.controls.enableZoom = false;
    viewer.controls.enablePan = false;
    viewer.camera.position.set(16, 12, 54);
    viewer.controls.update();
    viewerRef.current = viewer;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || viewer.disposed) return;
      const w = Math.max(200, Math.floor(entry.contentRect.width));
      const h = Math.max(minH, Math.floor(entry.contentRect.height));
      viewer.setSize(w, h);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      viewerRef.current = null;
      viewer.dispose();
    };
  }, []);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;
    void viewer.loadSkin(skinUrl, { model: "auto-detect" }).catch(() => {
      // Mantiene la textura previa si falla la carga remota/local
    });
  }, [skinUrl]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;

    if (pose === "idle") {
      viewer.animation = new IdleAnimation();
    } else if (pose === "walk") {
      viewer.animation = new WalkingAnimation();
    } else {
      viewer.animation = null;
    }
  }, [pose]);

  return (
    <div className="group/skin relative flex h-full min-h-0 w-full flex-col items-center justify-center overflow-hidden">
      {/* Placa discreta de jugador sobre la skin */}
      {!compact && (
        <div className="z-10 mb-1 flex items-center gap-2 rounded-[8px] border border-[#1F1F23] bg-[#111113]/85 px-3 py-1 text-xs">
          <span className="h-1.5 w-1.5 rounded-full bg-[#FAFAFA]" />
          <span className="font-medium text-[#FAFAFA]">{playerName}</span>
          {accountStatus && (
            <>
              <span className="text-[#71717A]">·</span>
              <span className="tabular-nums text-[11px] text-[#A1A1AA]">{accountStatus}</span>
            </>
          )}
        </div>
      )}

      {/* Área central WebGL 3D */}
      <div
        ref={containerRef}
        className={`relative flex w-full max-w-[440px] flex-1 items-center justify-center ${
          compact ? "min-h-0" : "min-h-[280px]"
        }`}
      >
        {webglError ? (
          <div className="max-w-xs rounded-[10px] border border-[#1F1F23] bg-[#111113] p-4 text-center text-xs text-[#A1A1AA]">
            Visor 3D no disponible ({webglError}).
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            className="h-full w-full cursor-grab active:cursor-grabbing focus:outline-none"
            aria-label="Visor 3D interactivo de skin"
          />
        )}
      </div>

      {/* Barra mate de pose: oculta en reposo, aparece suavemente al pasar el mouse sobre el visor */}
      <div className="pointer-events-none z-10 mt-1 flex items-center gap-1 rounded-[8px] border border-[#1F1F23] bg-[#111113]/95 p-1 text-[11px] opacity-0 transition-opacity duration-200 group-hover/skin:pointer-events-auto group-hover/skin:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
        {POSE_OPTIONS.map((option) => {
          const active = pose === option.id;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => onChangePose(option.id)}
              className={`cursor-pointer rounded-[6px] px-2.5 py-1 font-medium transition-colors ${
                active
                  ? "bg-[#FAFAFA] text-[#09090B]"
                  : "text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]"
              }`}
            >
              {option.label}
            </button>
          );
        })}
        <span className="hidden items-center gap-1 border-l border-[#1F1F23] pl-2 pr-2 text-[10px] text-[#71717A] sm:inline-flex">
          <RotateCw className="h-3 w-3" />
          Arrastra
        </span>
      </div>
    </div>
  );
};
