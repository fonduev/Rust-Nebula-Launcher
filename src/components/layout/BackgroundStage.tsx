import React, { useEffect, useRef, useState } from "react";

interface BackgroundStageProps {
  wallpaper: string;
  backgroundUrl?: string | null;
}

export const BackgroundStage: React.FC<BackgroundStageProps> = ({
  wallpaper,
  backgroundUrl = null,
}) => {
  const fallbackSrc = `/wallpapers/${wallpaper}`;
  const targetSrc = backgroundUrl || fallbackSrc;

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
      if (prev[idx] === fallbackSrc) return prev;
      const next: [string, string] = [prev[0], prev[1]];
      next[idx] = fallbackSrc;
      return next;
    });
  };

  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden bg-[#050611]">
      {([0, 1] as const).map((idx) => (
        <img
          key={idx}
          src={layers[idx]}
          alt=""
          aria-hidden="true"
          onError={() => handleImgError(idx)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ease-in-out ${
            activeLayer === idx ? "opacity-100" : "opacity-0"
          }`}
          style={{
            transform: "scale(1.04)",
            filter: "brightness(0.68) saturate(1.12)",
          }}
        />
      ))}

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
            "radial-gradient(circle, rgba(139, 92, 246, 0.36) 0%, rgba(56, 189, 248, 0.16) 45%, transparent 72%)",
        }}
      />
    </div>
  );
};
