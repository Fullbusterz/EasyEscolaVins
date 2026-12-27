import { test } from 'node:test';
import assert from 'node:assert/strict';
import { navUrl, appLink } from '../js/geo.js';

// En Android el enlace tiene que ir derecho a la app: con el https de Waze, Chrome (y la APK) abren la
// página de Waze y el repartidor tiene que tocar «abrir la app» en cada parada.
function withUserAgent(ua, fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'navigator');
  const before = had ? Object.getOwnPropertyDescriptor(globalThis, 'navigator') : null;
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: ua }, configurable: true, writable: true });
  try { fn(); } finally {
    if (before) Object.defineProperty(globalThis, 'navigator', before);
    else delete globalThis.navigator;
  }
}

const P = { lat: 41.372, lon: 2.077 };

test('en Android, Waze se abre en su app (intent://) y no en la web', () => {
  withUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/131 Mobile', () => {
    const url = navUrl('waze', P);
    assert.match(url, /^intent:\/\/waze\.com\/ul\?ll=41\.372,2\.077&navigate=yes#Intent;/);
    assert.match(url, /;scheme=https;/);
    assert.match(url, /;package=com\.waze;/);
    // Sin web de recambio: si la lleva, Edge abre la web de Waze aunque la app esté instalada.
    assert.doesNotMatch(url, /browser_fallback_url/);
    assert.match(url, /;end$/);
  });
});

test('en Android con Edge, Waze va en formato geo: para que no pregunte en cada parada', () => {
  const edge = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36 EdgA/159.0.0.0';
  withUserAgent(edge, () => {
    assert.equal(navUrl('waze', P), 'intent:41.372,2.077?q=41.372,2.077#Intent;scheme=geo;package=com.waze;end');
    // Maps no cambia: Edge abre la app sin preguntar.
    assert.match(navUrl('gmaps', P), /^intent:\/\/www\.google\.com\/maps\/dir\//);
  });
  // El Edge del ordenador no es Android: enlace de siempre.
  withUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0', () => {
    assert.equal(navUrl('waze', P), 'https://waze.com/ul?ll=41.372,2.077&navigate=yes');
  });
});

test('en Android, Google Maps también va a su app', () => {
  withUserAgent('Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile', () => {
    const url = navUrl('gmaps', P);
    assert.match(url, /^intent:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=41\.372,2\.077/);
    assert.match(url, /;package=com\.google\.android\.apps\.maps;/);
    // Maps sí conserva la web de recambio: Edge abre la app igualmente, y quien no la tenga ve el mapa.
    const fallback = decodeURIComponent(/S\.browser_fallback_url=([^;]+);/.exec(url)[1]);
    assert.equal(fallback, 'https://www.google.com/maps/dir/?api=1&destination=41.372,2.077&travelmode=driving&dir_action=navigate');
    // El de a pie, igual (el botón «A pie» desde el aparcamiento).
    assert.match(appLink('https://www.google.com/maps/dir/?api=1&destination=41.372,2.077&travelmode=walking'), /^intent:\/\//);
  });
});

test('en iPhone y en el ordenador, el enlace de siempre', () => {
  for (const ua of ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari', 'Mozilla/5.0 (Macintosh) Chrome/131']) {
    withUserAgent(ua, () => {
      assert.equal(navUrl('waze', P), 'https://waze.com/ul?ll=41.372,2.077&navigate=yes');
      assert.match(navUrl('gmaps', P), /^https:\/\/www\.google\.com\/maps\//);
    });
  }
});

test('un enlace que no es de navegación no se toca', () => {
  withUserAgent('Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile', () => {
    assert.equal(appLink('https://eines.icgc.cat/geocodificador/autocompletar?text=x'), 'https://eines.icgc.cat/geocodificador/autocompletar?text=x');
  });
});
