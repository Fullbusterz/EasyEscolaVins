import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const BASE = 'https://ejemplo.test/ruta/';

// Carga sw.js con una caché que solo tiene index.html y devuelve quién contesta a cada navegación.
function navigate() {
  const on = {};
  const cache = { match: async (r) => (r === 'index.html' ? 'app' : undefined) };
  const self = { addEventListener: (type, fn) => { on[type] = fn; } };
  vm.runInNewContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), {
    self, URL, Request, location: new URL('sw.js', BASE), caches: { open: async () => cache }, fetch: async () => 'red',
  });
  return (path) => new Promise((resolve) => {
    on.fetch({ request: { method: 'GET', mode: 'navigate', url: new URL(path, BASE).href }, respondWith: resolve });
  });
}

test('abrir la app sale de la caché, también con ?apk= y con #portal=', async () => {
  const go = navigate();
  for (const path of ['./', './?apk=1.8.0', 'index.html', './#portal=x']) assert.equal(await go(path), 'app', path);
});

test('la política de privacidad se abre de verdad, no la tapa la app', async () => {
  assert.equal(await navigate()('privacidad.html'), 'red');
});
