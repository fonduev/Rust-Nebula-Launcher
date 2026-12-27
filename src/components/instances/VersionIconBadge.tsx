import React, { useState } from "react";
import { HelpCircle } from "lucide-react";

interface VersionIconBadgeProps {
  mcVersion: string;
  iconUrl?: string | null;
  eraLabel?: string;
  eraColor?: string;
  size?: "sm" | "md";
}

export const VersionIconBadge: React.FC<VersionIconBadgeProps> = ({
  mcVersion,
  iconUrl = null,
  eraLabel = "Minecraft",
  eraColor = "#a855f7",
  size = "sm",
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const dimClass = size === "md" ? "h-9 w-9 rounded-xl p-1" : "h-8 w-8 rounded-lg p-1";
  const imgClass = size === "md" ? "h-6 w-6" : "h-5 w-5";
  const titleText = `Minecraft ${mcVersion} · ${eraLabel}`;

  if (iconUrl && !imgFailed) {
    return (
      <div
        title={titleText}
        className={`flex shrink-0 items-center justify-center border border-white/25 bg-black/55 shadow-[0_2px_10px_rgba(0,0,0,0.55)] backdrop-blur-sm ${dimClass}`}
      >
        <img
          src={iconUrl}
          alt={titleText}
          onError={() => setImgFailed(true)}
          style={{ imageRendering: "pixelated" }}
          className={`${imgClass} select-none object-contain`}
          draggable={false}
        />
      </div>
    );
  }

  return (
    <div
      title={`${titleText} (sin .jar local: fallback)`}
      style={{
        borderColor: `${eraColor}66`,
        backgroundColor: `${eraColor}26`,
      }}
      className={`flex shrink-0 items-center justify-center border shadow-[0_2px_10px_rgba(0,0,0,0.45)] backdrop-blur-sm ${dimClass}`}
    >
      {eraLabel && eraLabel !== "Minecraft" ? (
        <span
          className="text-[10px] font-black leading-none tracking-tight text-white drop-shadow"
          aria-label={titleText}
        >
          {mcVersion.split(".").slice(0, 2).join(".")}
        </span>
      ) : (
        <HelpCircle className="h-4 w-4 text-slate-200" aria-label={titleText} />
      )}
    </div>
  );
};
