import assert from "node:assert/strict";
import test from "node:test";
import {
  applyBrushStroke,
  DEFAULT_VISIBILITY,
  floodFillInActivePart,
  getBodyPartAt,
  MAX_HISTORY_STEPS,
  pushHistorySnapshot,
  stepRedo,
  stepUndo,
} from "./skinEditorUtils.ts";

test("undo/redo history retains 20 steps without losing latest states", () => {
  let current = new Uint8ClampedArray(64 * 64 * 4);
  let history = { past: [] as Uint8ClampedArray[], future: [] as Uint8ClampedArray[] };

  // Realizar 25 cambios consecutivos (valor 1..25 en el píxel 0)
  for (let step = 1; step <= 25; step++) {
    history = pushHistorySnapshot(history, current);
    current = new Uint8ClampedArray(current);
    current[0] = step;
  }

  assert.equal(history.past.length, MAX_HISTORY_STEPS);
  assert.ok(MAX_HISTORY_STEPS >= 20);

  // Deshacer los 20 pasos guardados: debe volver exactamente al paso 5 (25 - 20 = 5)
  for (let i = 0; i < 20; i++) {
    const undone = stepUndo(history, current);
    assert.ok(undone, `undo step ${i} must succeed`);
    current = undone.pixels;
    history = undone.history;
  }
  assert.equal(current[0], 5);
  assert.equal(stepUndo(history, current), null);

  // Rehacer los 20 pasos: debe regresar exactamente al paso 25
  for (let i = 0; i < 20; i++) {
    const redone = stepRedo(history, current);
    assert.ok(redone, `redo step ${i} must succeed`);
    current = redone.pixels;
    history = redone.history;
  }
  assert.equal(current[0], 25);
});

test("flood fill never leaks outside active body part UV or into hidden layers", () => {
  const w = 64;
  const h = 64;
  const pixels = new Uint8ClampedArray(w * h * 4); // todo transparente RGBA(0,0,0,0)

  // Rellenar en el frente de la cabeza (8,8) — adyacente a overlay (x=32,y=8) y torso (y=16)
  assert.equal(getBodyPartAt(8, 8, w, h), "head");
  const filled = floodFillInActivePart(pixels, w, h, 8, 8, [255, 0, 255, 255], DEFAULT_VISIBILITY);
  assert.ok(filled > 0);

  // Verificar que NINGÚN píxel fuera de 'head' fue pintado
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const part = getBodyPartAt(x, y, w, h);
      if (part === "head") {
        assert.equal(pixels[i + 3], 255, `expected head pixel (${x},${y}) filled`);
      } else {
        assert.equal(pixels[i + 3], 0, `flood fill leaked into (${x},${y}) [${part}]`);
      }
    }
  }

  // Si 'head' está oculta, ni bote ni pincel deben modificar sus píxeles
  const hiddenVis = { ...DEFAULT_VISIBILITY, head: false };
  assert.equal(floodFillInActivePart(pixels, w, h, 8, 8, [0, 255, 0, 255], hiddenVis), 0);
  assert.equal(applyBrushStroke(pixels, w, h, 8, 8, 2, [0, 255, 0, 255], hiddenVis), false);
});

test("brush 1px/2px and eraser respect visibility and UV bounds", () => {
  const w = 64;
  const h = 64;
  const pixels = new Uint8ClampedArray(w * h * 4);
  assert.equal(applyBrushStroke(pixels, w, h, 0, 0, 2, [10, 20, 30, 255], DEFAULT_VISIBILITY), false);
  assert.equal(applyBrushStroke(pixels, w, h, 8, 8, 2, [10, 20, 30, 255], DEFAULT_VISIBILITY), true);
  assert.equal(pixels[(8 * w + 8) * 4], 10);
  assert.equal(pixels[(9 * w + 9) * 4 + 3], 255);
  assert.equal(applyBrushStroke(pixels, w, h, 8, 8, 1, [0, 0, 0, 0], DEFAULT_VISIBILITY), true);
  assert.equal(pixels[(8 * w + 8) * 4 + 3], 0);
});
