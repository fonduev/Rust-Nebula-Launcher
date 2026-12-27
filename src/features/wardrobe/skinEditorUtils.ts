export type BodyPartKey = "head" | "torso" | "arms" | "legs" | "overlay";

export type BodyPartVisibility = Record<BodyPartKey, boolean>;

export type EditorTool = "brush1" | "brush2" | "eraser" | "bucket" | "eyedropper";

export interface UvRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HistoryState {
  past: Uint8ClampedArray[];
  future: Uint8ClampedArray[];
}

export const MAX_HISTORY_STEPS = 20;

export const DEFAULT_VISIBILITY: BodyPartVisibility = {
  head: true,
  torso: true,
  arms: true,
  legs: true,
  overlay: true,
};

export const BASIC_PALETTE: string[] = [
  "#000000",
  "#ffffff",
  "#f1c27d",
  "#c68642",
  "#8d5524",
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#38bdf8",
  "#6366f1",
  "#a855f7",
];

export const BODY_PART_LABELS: { key: BodyPartKey; label: string }[] = [
  { key: "head", label: "Cabeza" },
  { key: "torso", label: "Torso" },
  { key: "arms", label: "Brazos" },
  { key: "legs", label: "Piernas" },
  { key: "overlay", label: "Overlay" },
];

export function getBodyPartRects(part: BodyPartKey, height: number): UvRect[] {
  const isModern64 = height >= 64;
  switch (part) {
    case "head":
      return [
        { x: 8, y: 0, w: 16, h: 8 },
        { x: 0, y: 8, w: 32, h: 8 },
      ];
    case "torso":
      return [
        { x: 20, y: 16, w: 16, h: 4 },
        { x: 16, y: 20, w: 24, h: 12 },
      ];
    case "arms": {
      const base: UvRect[] = [
        { x: 44, y: 16, w: 8, h: 4 },
        { x: 40, y: 20, w: 16, h: 12 },
      ];
      if (isModern64) {
        base.push({ x: 36, y: 48, w: 8, h: 4 }, { x: 32, y: 52, w: 16, h: 12 });
      }
      return base;
    }
    case "legs": {
      const base: UvRect[] = [
        { x: 4, y: 16, w: 8, h: 4 },
        { x: 0, y: 20, w: 16, h: 12 },
      ];
      if (isModern64) {
        base.push({ x: 20, y: 48, w: 8, h: 4 }, { x: 16, y: 52, w: 16, h: 12 });
      }
      return base;
    }
    case "overlay": {
      const base: UvRect[] = [
        { x: 40, y: 0, w: 16, h: 8 },
        { x: 32, y: 8, w: 32, h: 8 },
      ];
      if (isModern64) {
        base.push(
          { x: 20, y: 32, w: 16, h: 4 },
          { x: 16, y: 36, w: 24, h: 12 },
          { x: 44, y: 32, w: 8, h: 4 },
          { x: 40, y: 36, w: 16, h: 12 },
          { x: 52, y: 48, w: 8, h: 4 },
          { x: 48, y: 52, w: 16, h: 12 },
          { x: 4, y: 32, w: 8, h: 4 },
          { x: 0, y: 36, w: 16, h: 12 },
          { x: 4, y: 48, w: 8, h: 4 },
          { x: 0, y: 52, w: 16, h: 12 }
        );
      }
      return base;
    }
  }
}

export function getBodyPartAt(
  x: number,
  y: number,
  width: number,
  height: number
): BodyPartKey | null {
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  const order: BodyPartKey[] = ["overlay", "head", "torso", "arms", "legs"];
  for (const part of order) {
    for (const r of getBodyPartRects(part, height)) {
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) {
        return part;
      }
    }
  }
  return null;
}

export function isPixelEditable(
  x: number,
  y: number,
  width: number,
  height: number,
  visibility: BodyPartVisibility
): boolean {
  const part = getBodyPartAt(x, y, width, height);
  if (!part) return false;
  return visibility[part];
}

export function hexToRgba(hex: string): [number, number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return [Number.isFinite(r) ? r : 0, Number.isFinite(g) ? g : 0, Number.isFinite(b) ? b : 0, 255];
}

export function rgbaToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function clonePixels(data: Uint8ClampedArray): Uint8ClampedArray {
  return new Uint8ClampedArray(data);
}

export function pushHistorySnapshot(
  history: HistoryState,
  prevPixels: Uint8ClampedArray
): HistoryState {
  const nextPast = [...history.past, clonePixels(prevPixels)];
  const trimmedPast =
    nextPast.length > MAX_HISTORY_STEPS
      ? nextPast.slice(nextPast.length - MAX_HISTORY_STEPS)
      : nextPast;
  return { past: trimmedPast, future: [] };
}

export function stepUndo(
  history: HistoryState,
  currentPixels: Uint8ClampedArray
): { pixels: Uint8ClampedArray; history: HistoryState } | null {
  if (history.past.length === 0) return null;
  const previous = history.past[history.past.length - 1];
  const nextPast = history.past.slice(0, -1);
  const nextFuture = [...history.future, clonePixels(currentPixels)];
  const trimmedFuture =
    nextFuture.length > MAX_HISTORY_STEPS
      ? nextFuture.slice(nextFuture.length - MAX_HISTORY_STEPS)
      : nextFuture;
  return {
    pixels: clonePixels(previous),
    history: { past: nextPast, future: trimmedFuture },
  };
}

export function stepRedo(
  history: HistoryState,
  currentPixels: Uint8ClampedArray
): { pixels: Uint8ClampedArray; history: HistoryState } | null {
  if (history.future.length === 0) return null;
  const next = history.future[history.future.length - 1];
  const nextFuture = history.future.slice(0, -1);
  const nextPast = [...history.past, clonePixels(currentPixels)];
  const trimmedPast =
    nextPast.length > MAX_HISTORY_STEPS
      ? nextPast.slice(nextPast.length - MAX_HISTORY_STEPS)
      : nextPast;
  return {
    pixels: clonePixels(next),
    history: { past: trimmedPast, future: nextFuture },
  };
}

export function applyBrushStroke(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  size: 1 | 2,
  rgba: [number, number, number, number],
  visibility: BodyPartVisibility
): boolean {
  let changed = false;
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const px = cx + dx;
      const py = cy + dy;
      if (!isPixelEditable(px, py, width, height, visibility)) continue;
      const i = (py * width + px) * 4;
      if (
        pixels[i] !== rgba[0] ||
        pixels[i + 1] !== rgba[1] ||
        pixels[i + 2] !== rgba[2] ||
        pixels[i + 3] !== rgba[3]
      ) {
        pixels[i] = rgba[0];
        pixels[i + 1] = rgba[1];
        pixels[i + 2] = rgba[2];
        pixels[i + 3] = rgba[3];
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * Bote de relleno BFS estrictamente acotado al área UV de la parte del cuerpo activa
 * en `(startX, startY)`. Nunca invade otra parte del cuerpo ni capas ocultas.
 */
export function floodFillInActivePart(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillRgba: [number, number, number, number],
  visibility: BodyPartVisibility
): number {
  const originPart = getBodyPartAt(startX, startY, width, height);
  if (!originPart || !visibility[originPart]) return 0;

  const startIdx = (startY * width + startX) * 4;
  const target: [number, number, number, number] = [
    pixels[startIdx],
    pixels[startIdx + 1],
    pixels[startIdx + 2],
    pixels[startIdx + 3],
  ];
  if (
    target[0] === fillRgba[0] &&
    target[1] === fillRgba[1] &&
    target[2] === fillRgba[2] &&
    target[3] === fillRgba[3]
  ) {
    return 0;
  }

  const visited = new Uint8Array(width * height);
  const queue: number[] = [startX, startY];
  visited[startY * width + startX] = 1;
  let filled = 0;

  while (queue.length > 0) {
    const x = queue.shift()!;
    const y = queue.shift()!;
    const idx = (y * width + x) * 4;

    if (
      pixels[idx] !== target[0] ||
      pixels[idx + 1] !== target[1] ||
      pixels[idx + 2] !== target[2] ||
      pixels[idx + 3] !== target[3]
    ) {
      continue;
    }

    pixels[idx] = fillRgba[0];
    pixels[idx + 1] = fillRgba[1];
    pixels[idx + 2] = fillRgba[2];
    pixels[idx + 3] = fillRgba[3];
    filled++;

    const neighbors: [number, number][] = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const flat = ny * width + nx;
      if (visited[flat]) continue;
      if (getBodyPartAt(nx, ny, width, height) !== originPart) continue;
      visited[flat] = 1;
      queue.push(nx, ny);
    }
  }

  return filled;
}
