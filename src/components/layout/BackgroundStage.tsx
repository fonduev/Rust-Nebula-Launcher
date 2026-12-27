import React, { useEffect, useRef, useState } from "react";
import { NebulaCanvasBackground } from "./NebulaCanvasBackground";

interface BackgroundStageProps {
  wallpaper: string;
  backgroundUrl?: string | null;
  performanceMode?: boolean;
}

const CANVAS_TOKEN = "__NEBULA_CANVAS__";

export const BackgroundStage: React.FC<BackgroundStageProps> = ({
  wallpaper,
  backgroundUrl = null,
  performanceMode = false,
}) => {
  const fallbackToken = performanceMode ? `/wallpapers/${wallpaper}` : CANVAS_TOKEN;
  const targetSrc = backgroundUrl || fallbackToken;

  const [layers, setLayers] = useState<[string, string]>([targetSrc, targetSrc]);
  const [activeLayer, setActiveLayer] = useState<0 | 1>(0);
  const currentRef = useRef(targetSrc);

  useEffect(() => {
    if (targetSrc === currentRef.current) return;
    currentRef.current = targetSrc;
    const nextLayer: 0 | 1 = activeLayer === 0 ? 1 : 0;
    setLayers((prev) => {
      const next: [string, string] = [prev[0], prev[1]];
      next[nextLayer] = targetSrc;
      return next;
    });
    const raf = requestAnimationFrame(() => setActiveLayer(nextLayer));
    return () => cancelAnimationFrame(raf);
  }, [targetSrc, activeLayer]);

  const handleImgError = (idx: 0 | 1) => {
    setLayers((prev) => {
      if (prev[idx] === fallbackToken) return prev;
      const next: [string, string] = [prev[0], prev[1]];
      next[idx] = fallbackToken;
      return next;
    });
  };

  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden bg-[#050611]">
      {([0, 1] as const).map((idx) => {
        const src = layers[idx];
        const isActive = activeLayer === idx;
        // Montar el Canvas animado únicamente cuando es la capa activa o saliente visible,
        // para no consumir CPU/GPU mientras un panorama o banner real lo cubre.
        if (src === CANVAS_TOKEN) {
          if (!isActive && targetSrc !== CANVAS_TOKEN) {
            return null;
          }
          return (
            <div
              key={idx}
              className={`absolute inset-0 transition-opacity duration-700 ease-in-out ${
                isActive ? "opacity-100" : "opacity-0"
              }`}
            >
              <NebulaCanvasBackground />
            </div>
          );
        }

        return (
          <img
            key={idx}
            src={src}
            alt=""
            aria-hidden="true"
            onError={() => handleImgError(idx)}
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ease-in-out ${
              isActive ? "opacity-100" : "opacity-0"
            }`}
            style={{
              transform: "scale(1.04)",
              filter: "brightness(0.68) saturate(1.12)",
            }}
          />
        );
      })}

      {/* Viñeta oscura lateral e inferior estilo cinemático para contraste */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 54% 46%, rgba(16, 12, 38, 0.14) 0%, rgba(7, 8, 22, 0.62) 56%, rgba(4, 5, 14, 0.92) 100%)",
        }}
      />

      {/* Degradado inferior para dar lectura nítida al carrusel */}
      <div
        className="absolute inset-x-0 bottom-0 h-60"
        style={{
          background:
            "linear-gradient(to top, rgba(4, 5, 14, 0.96) 0%, rgba(4, 5, 14, 0.68) 52%, transparent 100%)",
        }}
      />

      {/* Halo sutil cósmico detrás de la skin central */}
      <div
        className="absolute left-1/2 top-[46%] h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-45 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(139, 92, 246, 0.34) 0%, rgba(244, 114, 182, 0.14) 36%, rgba(34, 211, 238, 0.12) 60%, transparent 74%)",
        }}
      />

      {/* Textura sutil de grano (~4%) para romper el acabado plástico del glassmorphism */}
      <div aria-hidden="true" className="nebula-grain absolute inset-0" />
    </div>
  );
};
