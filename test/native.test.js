import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.Capacitor = { isNativePlatform: () => true, Plugins: {} };
const { shareFileNative } = await import('../js/native.js');

test('compartir nativo sin plugins devuelve null para usar otra vía', async () => {
  assert.equal(await shareFileNative('{}', 'config.json', 'Configuración'), null);
});

test('un fallo al escribir el archivo nativo permite usar otra vía', async () => {
  globalThis.Capacitor.Plugins = {
    Filesystem: { writeFile: async () => { throw new Error('No queda espacio'); } },
    Share: { share: async () => assert.fail('No debe abrirse sin archivo') },
  };
  assert.equal(await shareFileNative('{}', 'config.json', 'Configuración'), null);
});

test('un fallo de la hoja nativa permite usar otra vía', async () => {
  globalThis.Capacitor.Plugins = {
    Filesystem: { writeFile: async () => ({ uri: 'file:///cache/config.json' }) },
    Share: { share: async () => { throw new Error('Share unavailable'); } },
  };
  assert.equal(await shareFileNative('{}', 'config.json', 'Configuración'), null);
});

test('solo cancelar la hoja nativa devuelve false', async () => {
  for (const error of [new Error('User canceled sharing'), Object.assign(new Error(''), { name: 'AbortError' })]) {
    globalThis.Capacitor.Plugins = {
      Filesystem: { writeFile: async () => ({ uri: 'file:///cache/config.json' }) },
      Share: { share: async () => { throw error; } },
    };
    assert.equal(await shareFileNative('{}', 'config.json', 'Configuración'), false);
  }
});

test('compartir nativo entrega el archivo y devuelve true', async () => {
  globalThis.Capacitor.Plugins = {
    Filesystem: { writeFile: async (options) => {
      assert.deepEqual(options, { path: 'config.json', data: '{}', directory: 'CACHE', encoding: 'utf8' });
      return { uri: 'file:///cache/config.json' };
    } },
    Share: { share: async (options) => {
      assert.deepEqual(options, { title: 'Configuración', files: ['file:///cache/config.json'] });
    } },
  };
  assert.equal(await shareFileNative('{}', 'config.json', 'Configuración'), true);
});
