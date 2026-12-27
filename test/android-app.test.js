import test from 'node:test';
import assert from 'node:assert/strict';

// La app de Android con la web dentro (Capacitor): el puente que pone la app, simulado.
const listeners = {};
globalThis.Capacitor = {
  isNativePlatform: () => true,
  getPlatform: () => 'android',
  Plugins: { Portal: { addListener: (name, fn) => { listeners[name] = fn; return Promise.resolve({}); } } },
};
const { isAndroidApp, onDelivery, onBack } = await import('../js/native.js');

test('dentro de la app de Android se sabe que es la de Android', () => {
  assert.equal(isAndroidApp, true);
});

test('la ruta del aviso llega de fiar y un texto compartido, no', () => {
  const got = [];
  onDelivery((d) => got.push(d));
  listeners.entrega({ text: 'ruta', trusted: true });
  listeners.entrega({ text: 'Bar Uno, C/ Major 1' });
  listeners.entrega({ text: 'x', trusted: 'true' });
  assert.deepEqual(got.map((d) => d.trusted), [true, false, false]);
});

test('sin texto no se abre nada y uno enorme se recorta', () => {
  const got = [];
  onDelivery((d) => got.push(d));
  listeners.entrega({});
  listeners.entrega(null);
  listeners.entrega({ text: 'a'.repeat(200000) });
  assert.deepEqual(got.map((d) => d.text.length), [100000]);
});

test('atrás solo se queda en la app si ha cerrado algo', () => {
  onBack(() => true);
  assert.equal(globalThis.rutaAtras(), true);
  onBack(() => undefined);
  assert.equal(globalThis.rutaAtras(), false);
  onBack(() => { throw new Error('fallo'); });
  assert.equal(globalThis.rutaAtras(), false);
});
