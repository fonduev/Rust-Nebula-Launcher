import React, { useEffect, useRef, useState } from "react";

interface BackgroundStageProps {
  wallpaper: string;
  backgroundUrl?: string | null;
  performanceMode?: boolean;
  showWallpaper?: boolean;
}

const SOLID_TOKEN = "__OBSIDIAN_SOLID__";

export const BackgroundStage: React.FC<BackgroundStageProps> = ({
  wallpaper,
  backgroundUrl = null,
  showWallpaper = false,
}) => {
  // Por defecto (tema Obsidiana) fondo sólido neutro #09090B en todas las vistas.
  // En Inicio se conserva el panorama real de Minecraft con velo oscuro neutro.
  const targetSrc =
    backgroundUrl || (showWallpaper && wallpaper ? `/wallpapers/${wallpaper}` : SOLID_TOKEN);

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
      if (prev[idx] === SOLID_TOKEN) return prev;
      const next: [string, string] = [prev[0], prev[1]];
      next[idx] = SOLID_TOKEN;
      return next;
    });
  };

  const hasArtwork = targetSrc !== SOLID_TOKEN;

  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden bg-[#09090B]">
      {([0, 1] as const).map((idx) => {
        const src = layers[idx];
        const isActive = activeLayer === idx;
        if (src === SOLID_TOKEN) {
          return (
            <div
              key={idx}
              className={`absolute inset-0 bg-[#09090B] transition-opacity duration-500 ease-in-out ${
                isActive ? "opacity-100" : "opacity-0"
              }`}
            />
          );
        }

        return (
          <img
            key={idx}
            src={src}
            alt=""
            aria-hidden="true"
            onError={() => handleImgError(idx)}
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ease-in-out ${
              isActive ? "opacity-100" : "opacity-0"
            }`}
            style={{
              transform: "scale(1.03)",
              filter: "brightness(0.55) saturate(0.88)",
            }}
          />
        );
      })}

      {/* Velo oscuro neutro puro para garantizar legibilidad sobre el panorama */}
      {hasArtwork && (
        <>
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(9, 9, 11, 0.72) 0%, rgba(9, 9, 11, 0.48) 42%, rgba(9, 9, 11, 0.94) 100%)",
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(90deg, rgba(9, 9, 11, 0.84) 0%, rgba(9, 9, 11, 0.25) 50%, rgba(9, 9, 11, 0.82) 100%)",
            }}
          />
        </>
      )}
    </div>
  );
};
