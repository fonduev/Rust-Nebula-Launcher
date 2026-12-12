import React from "react";

interface BackgroundStageProps {
  wallpaper: string;
}

export const BackgroundStage: React.FC<BackgroundStageProps> = ({ wallpaper }) => {
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden bg-[#050611]">
      <div
        className="absolute inset-0 bg-cover bg-center transition-all duration-700"
        style={{
          backgroundImage: `url("/wallpapers/${wallpaper}")`,
          transform: "scale(1.03)",
          filter: "brightness(0.72) saturate(1.15)",
        }}
      />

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
