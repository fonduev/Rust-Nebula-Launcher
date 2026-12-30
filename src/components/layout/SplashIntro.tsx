import React, { useEffect, useState } from "react";

const STORAGE_KEY = "nebula.launchIntroEnabled";
export const SPLASH_TOTAL_MS = 780;
export const SPLASH_FADE_START_MS = 240;
export const SPLASH_REDUCED_MS = 200;

export function isLaunchIntroEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return true;
    return raw !== "false";
  } catch {
    return true;
  }
}

export function setLaunchIntroEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Silencioso si localStorage no está disponible
  }
}

export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

interface SplashIntroProps {
  reducedMotion: boolean;
  onDone: () => void;
}

/**
 * Intro splash GPU-accelerated (~780ms, solo transform + opacity):
 * - 0..240ms: logo asienta scale(0.90) -> scale(1.00), opacity 0 -> 1.
 * - 240..780ms: zoom hacia cámara scale(1.00) -> scale(3.5), fade out y pointer-events: none.
 * - prefers-reduced-motion: fade simple de 200ms sin zoom.
 */
export const SplashIntro: React.FC<SplashIntroProps> = ({ reducedMotion, onDone }) => {
  const [passThrough, setPassThrough] = useState(reducedMotion);

  useEffect(() => {
    const fadeTimer = reducedMotion
      ? null
      : window.setTimeout(() => {
          setPassThrough(true);
        }, SPLASH_FADE_START_MS);

    const endTimer = window.setTimeout(
      onDone,
      reducedMotion ? SPLASH_REDUCED_MS : SPLASH_TOTAL_MS
    );

    return () => {
      if (fadeTimer !== null) window.clearTimeout(fadeTimer);
      window.clearTimeout(endTimer);
    };
  }, [reducedMotion, onDone]);

  return (
    <div
      aria-hidden="true"
      className={`nebula-splash-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-[#09090B] ${
        passThrough ? "pointer-events-none" : "pointer-events-auto"
      }`}
    >
      <img
        src="/logos/nebula-logo.png"
        alt=""
        draggable={false}
        width={96}
        height={96}
        className="nebula-splash-logo h-24 w-24 select-none object-contain"
      />
    </div>
  );
};
