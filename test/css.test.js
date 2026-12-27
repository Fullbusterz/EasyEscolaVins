import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Una caja con scroll propio en la que solo se dice el alto (overflow-y: auto) también se puede mover de lado si
// algo de dentro sobresale, y en el iPhone el touch-action de body no le llega: la hoja se iba hacia los lados.
test('las cajas con scroll propio solo se mueven en vertical', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const boxes = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => [m[1].trim(), m[2]])
    .filter(([, body]) => /overflow(-[xy])?:[^;]*\b(auto|scroll)\b/.test(body));
  assert.deepEqual(boxes.map(([sel]) => sel).sort(), ['.map-panel', '.sheet']);
  for (const [sel, body] of boxes) {
    assert.match(body, /overflow: hidden auto;/, sel);
    assert.match(body, /overscroll-behavior: none contain;/, sel);
    assert.match(body, /touch-action: pan-y;/, sel);
  }
});
