import React from "react";

interface NebulaCanvasBackgroundProps {
  className?: string;
}

/* Tema Obsidiana: fondo sólido neutro puro #09090B sin nebulosas ni degradados morados. */
export const NebulaCanvasBackground: React.FC<NebulaCanvasBackgroundProps> = ({
  className = "",
}) => {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none block h-full w-full bg-[#09090B] ${className}`}
    />
  );
};
