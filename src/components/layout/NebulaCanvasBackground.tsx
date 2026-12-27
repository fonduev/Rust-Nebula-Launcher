import React, { useEffect, useRef } from "react";

interface StarParticle {
  x: number;
  y: number;
  r: number;
  layer: 0 | 1 | 2;
  speedX: number;
  speedY: number;
  baseAlpha: number;
  twinkleAmp: number;
  twinkleSpeed: number;
  phase: number;
  color: string;
}

interface NebulaCloud {
  canvas: HTMLCanvasElement;
  baseX: number;
  baseY: number;
  radiusRatio: number;
  driftX: number;
  driftY: number;
  speedX: number;
  speedY: number;
  phase: number;
  alpha: number;
}

interface NebulaCanvasBackgroundProps {
  className?: string;
}

const STAR_COLORS = [
  "248,250,252", // --galaxy-text white
  "224,231,255", // soft indigo-white
  "196,181,253", // soft violet
  "34,211,238",  // --galaxy-star-cyan
  "244,114,182", // --galaxy-nebula-pink (sutil)
];

function createCloudSprite(stops: [number, string][]): HTMLCanvasElement {
  const size = 384;
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const ctx = off.getContext("2d");
  if (!ctx) return off;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return off;
}

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function buildStars(): StarParticle[] {
  const rand = createSeededRandom(20261227);
  const stars: StarParticle[] = [];

  // Capa 0: polvo estelar lejano
  for (let i = 0; i < 82; i++) {
    stars.push({
      x: rand(),
      y: rand(),
      r: 0.55 + rand() * 0.75,
      layer: 0,
      speedX: (rand() - 0.5) * 0.004,
      speedY: -0.0015 - rand() * 0.0025,
      baseAlpha: 0.14 + rand() * 0.24,
      twinkleAmp: 0.06,
      twinkleSpeed: 0.6 + rand() * 0.8,
      phase: rand() * Math.PI * 2,
      color: STAR_COLORS[Math.floor(rand() * STAR_COLORS.length)],
    });
  }

  // Capa 1: estrellas medias con parpadeo sutil
  for (let i = 0; i < 66; i++) {
    stars.push({
      x: rand(),
      y: rand(),
      r: 0.95 + rand() * 0.95,
      layer: 1,
      speedX: (rand() - 0.5) * 0.007,
      speedY: -0.0025 - rand() * 0.004,
      baseAlpha: 0.34 + rand() * 0.36,
      twinkleAmp: 0.18 + rand() * 0.14,
      twinkleSpeed: 0.9 + rand() * 1.4,
      phase: rand() * Math.PI * 2,
      color: STAR_COLORS[Math.floor(rand() * STAR_COLORS.length)],
    });
  }

  // Capa 2: acentos brillantes con leve destello
  for (let i = 0; i < 12; i++) {
    stars.push({
      x: rand(),
      y: rand(),
      r: 1.8 + rand() * 0.9,
      layer: 2,
      speedX: (rand() - 0.5) * 0.011,
      speedY: -0.004 - rand() * 0.004,
      baseAlpha: 0.62 + rand() * 0.28,
      twinkleAmp: 0.2,
      twinkleSpeed: 0.8 + rand() * 1.0,
      phase: rand() * Math.PI * 2,
      color: i % 3 === 0 ? "186,230,253" : i % 3 === 1 ? "216,180,254" : "248,250,252",
    });
  }

  return stars;
}

export const NebulaCanvasBackground: React.FC<NebulaCanvasBackgroundProps> = ({
  className = "",
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const clouds: NebulaCloud[] = [
      {
        canvas: createCloudSprite([
          [0, "rgba(139, 92, 246, 0.42)"], // --galaxy-accent violet
          [0.35, "rgba(109, 40, 217, 0.22)"],
          [0.7, "rgba(76, 29, 149, 0.06)"],
          [1, "rgba(5, 6, 17, 0)"],
        ]),
        baseX: 0.28,
        baseY: 0.34,
        radiusRatio: 0.52,
        driftX: 0.06,
        driftY: 0.045,
        speedX: 0.14,
        speedY: 0.1,
        phase: 0.4,
        alpha: 0.92,
      },
      {
        canvas: createCloudSprite([
          [0, "rgba(56, 189, 248, 0.30)"], // --galaxy-accent-2 sky blue
          [0.38, "rgba(59, 130, 246, 0.15)"],
          [0.72, "rgba(30, 58, 138, 0.05)"],
          [1, "rgba(5, 6, 17, 0)"],
        ]),
        baseX: 0.74,
        baseY: 0.62,
        radiusRatio: 0.48,
        driftX: 0.055,
        driftY: 0.05,
        speedX: 0.11,
        speedY: 0.13,
        phase: 2.1,
        alpha: 0.85,
      },
      {
        canvas: createCloudSprite([
          [0, "rgba(168, 85, 247, 0.32)"], // purple-magenta core
          [0.36, "rgba(99, 102, 241, 0.16)"],
          [0.72, "rgba(49, 46, 129, 0.05)"],
          [1, "rgba(5, 6, 17, 0)"],
        ]),
        baseX: 0.52,
        baseY: 0.46,
        radiusRatio: 0.42,
        driftX: 0.05,
        driftY: 0.04,
        speedX: 0.09,
        speedY: 0.12,
        phase: 4.3,
        alpha: 0.8,
      },
    ];

    const stars = buildStars();
    let width = 1280;
    let height = 720;
    let rafId: number | null = null;
    let elapsed = 0;
    let lastTs = 0;
    let pointerTargetX = 0;
    let pointerTargetY = 0;
    let pointerX = 0;
    let pointerY = 0;
    let isWindowActive = !document.hidden && document.hasFocus();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, Math.round(rect.width || window.innerWidth));
      height = Math.max(1, Math.round(rect.height || window.innerHeight));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (t: number) => {
      // Fondo base --galaxy-bg
      const bgGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.42,
        0,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.78
      );
      bgGrad.addColorStop(0, "#0f0b24");
      bgGrad.addColorStop(0.55, "#070818");
      bgGrad.addColorStop(1, "#050611");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // 3 nebulosas con drift lento + parallax sutil (sin filter blur por frame)
      const maxDim = Math.max(width, height);
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      for (const cloud of clouds) {
        const cx =
          (cloud.baseX + Math.sin(t * cloud.speedX + cloud.phase) * cloud.driftX) * width -
          pointerX * 14;
        const cy =
          (cloud.baseY + Math.cos(t * cloud.speedY + cloud.phase) * cloud.driftY) * height -
          pointerY * 10;
        const r = maxDim * cloud.radiusRatio;
        ctx.globalAlpha = cloud.alpha;
        ctx.drawImage(cloud.canvas, cx - r, cy - r, r * 2, r * 2);
      }
      ctx.restore();

      // Capas de polvo estelar y estrellas con parpadeo sutil + coordenadas para constelaciones
      const constellationNodes: { px: number; py: number; alpha: number; color: string }[] = [];
      for (const s of stars) {
        const parallaxMul = s.layer === 0 ? 5 : s.layer === 1 ? 12 : 20;
        let sx = (s.x + t * s.speedX) % 1;
        let sy = (s.y + t * s.speedY) % 1;
        if (sx < 0) sx += 1;
        if (sy < 0) sy += 1;

        const px = sx * width - pointerX * parallaxMul;
        const py = sy * height - pointerY * parallaxMul * 0.7;
        const alpha = Math.max(
          0.05,
          Math.min(1, s.baseAlpha + Math.sin(t * s.twinkleSpeed + s.phase) * s.twinkleAmp)
        );

        if (s.layer >= 1) {
          constellationNodes.push({ px, py, alpha, color: s.color });
        }

        ctx.fillStyle = `rgba(${s.color},${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, s.r, 0, Math.PI * 2);
        ctx.fill();

        if (s.layer === 2) {
          const flare = s.r * 3.2;
          ctx.strokeStyle = `rgba(${s.color},${(alpha * 0.42).toFixed(3)})`;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(px - flare, py);
          ctx.lineTo(px + flare, py);
          ctx.moveTo(px, py - flare);
          ctx.lineTo(px, py + flare);
          ctx.stroke();
        }
      }

      // Líneas finas de constelación (mapa estelar más presente entre nodos cercanos)
      const linkDist = Math.min(210, Math.max(135, width * 0.15));
      const linkDistSq = linkDist * linkDist;
      ctx.save();
      ctx.lineWidth = 0.95;
      for (let i = 0; i < constellationNodes.length; i++) {
        const a = constellationNodes[i];
        let connections = 0;
        for (let j = i + 1; j < constellationNodes.length; j++) {
          if (connections >= 3) break;
          const b = constellationNodes[j];
          const dx = a.px - b.px;
          const dy = a.py - b.py;
          const dSq = dx * dx + dy * dy;
          if (dSq > 800 && dSq < linkDistSq) {
            const strength = 1 - Math.sqrt(dSq) / linkDist;
            const lineAlpha = Math.min(0.42, strength * Math.min(a.alpha, b.alpha) * 0.56);
            if (lineAlpha > 0.03) {
              ctx.strokeStyle =
                i % 4 === 0
                  ? `rgba(34,211,238,${lineAlpha.toFixed(3)})`
                  : `rgba(167,139,250,${lineAlpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.moveTo(a.px, a.py);
              ctx.lineTo(b.px, b.py);
              ctx.stroke();
              connections++;
            }
          }
        }
      }
      ctx.restore();
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTs = 0;
    };

    const tick = (now: number) => {
      rafId = null;
      if (!isWindowActive) return;
      if (lastTs > 0) {
        const dt = Math.min(0.1, (now - lastTs) / 1000);
        elapsed += dt;
        pointerX += (pointerTargetX - pointerX) * Math.min(1, dt * 2.5);
        pointerY += (pointerTargetY - pointerY) * Math.min(1, dt * 2.5);
      }
      lastTs = now;
      drawFrame(elapsed);
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (prefersReducedMotion || !isWindowActive || rafId !== null) return;
      lastTs = 0;
      rafId = requestAnimationFrame(tick);
    };

    const syncActivity = () => {
      isWindowActive = !document.hidden && document.hasFocus();
      if (isWindowActive) {
        startLoop();
      } else {
        stopLoop();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isWindowActive || width <= 0 || height <= 0) return;
      pointerTargetX = (e.clientX / width - 0.5) * 2;
      pointerTargetY = (e.clientY / height - 0.5) * 2;
    };

    resize();
    // Pintar un primer fotograma inmediato para que nunca aparezca vacío al arrancar
    drawFrame(0);
    if (isWindowActive) {
      startLoop();
    }

    window.addEventListener("resize", resize);
    window.addEventListener("blur", syncActivity);
    window.addEventListener("focus", syncActivity);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("visibilitychange", syncActivity);

    return () => {
      stopLoop();
      window.removeEventListener("resize", resize);
      window.removeEventListener("blur", syncActivity);
      window.removeEventListener("focus", syncActivity);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("visibilitychange", syncActivity);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none block h-full w-full ${className}`}
    />
  );
};
