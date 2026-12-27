import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const store = await import('../js/store.js');

test('mover una parada fija el orden manual sin cambiar la lista original', () => {
  const r = { manual: null }, order = ['a', 'b', 'c', 'd'];
  assert.equal(store.reorder(r, order, 'd', 2), true);
  assert.deepEqual(r.manual, ['a', 'd', 'b', 'c']);
  assert.deepEqual(order, ['a', 'b', 'c', 'd']);
  assert.equal(store.reorder(r, r.manual, 'a', 4), true);
  assert.deepEqual(r.manual, ['d', 'b', 'c', 'a']);
});

test('el orden manual limita la posición y no cambia ante ids ausentes o la misma posición', () => {
  const r = { manual: null }, order = ['a', 'b', 'c'];
  assert.equal(store.reorder(r, order, 'b', 2), false);
  assert.equal(store.reorder(r, order, 'missing', 1), false);
  assert.equal(store.reorder(r, order, 'a', NaN), false);
  assert.equal(r.manual, null);
  assert.equal(store.reorder(r, order, 'c', -10), true);
  assert.deepEqual(r.manual, ['c', 'a', 'b']);
  assert.equal(store.reorder(r, r.manual, 'c', 99), true);
  assert.deepEqual(r.manual, ['a', 'b', 'c']);
  const manual = r.manual;
  assert.equal(store.reorder(r, manual, 'c', 3), false);
  assert.equal(r.manual, manual);
  assert.equal(store.reorder(r, [], 'c', 1), false);
});

test('importar un archivo manipulado no cuela HTML ni tipos raros', () => {
  const evil = JSON.stringify({ clients: {
    a: { name: 'Bar <b>X</b>', visits: '<img src=x onerror=alert(1)>', service: '"><img src=x>', windows: 'abc', phone: 600123123, lat: '41', lon: 2, updatedAt: 9e15 },
    b: { name: 'constructor', address: 'C/ Major 1' },
    c: { name: '__proto__', address: 'x' },
    d: { name: 'Bodega', windows: [[540, 690], ['a', 3], [700, 600], [0, 99999]], lat: 41.3, lon: 2.07, updatedAt: 1 },
  } });
  const { added } = store.importClients(evil);
  assert.equal(added, 4);
  const x = store.findClient('Bar <b>X</b>');
  assert.equal(x.visits, 0);
  assert.equal(x.service, 12);
  assert.deepEqual(x.windows, []);
  assert.equal(x.phone, '600123123');
  assert.equal(x.lat, null); // "41" no es un número: sin ubicar
  assert.ok(x.updatedAt <= Date.now());
  assert.equal(store.findClient('constructor').address, 'C/ Major 1');
  assert.equal(Object.prototype.polluted, undefined);
  const d = store.findClient('bodega');
  assert.deepEqual(d.windows, [[540, 690]]);
  assert.equal(d.needsCheck, true); // ubicación que viene de otro móvil: a revisar
  assert.equal(store.findClient('toString'), null);
});

test('importar no machaca un cliente más reciente y conserva las visitas', () => {
  store.rememberClient({ name: 'Vinos Paco', address: 'C/ Nueva 1', visits: 7 });
  store.importClients(JSON.stringify({ clients: { v: { name: 'Vinos Paco', address: 'C/ Vieja 9', visits: 2, updatedAt: 5 } } }));
  assert.equal(store.findClient('vinos paco').address, 'C/ Nueva 1');
  assert.throws(() => store.importClients('x'.repeat(3_000_001)), /grande/);
  assert.throws(() => store.importClients('{"clients": []}'), /válido/);
});

test('renombrar un cliente conserva sus visitas; null borra una ubicación vieja', () => {
  store.rememberClient({ name: 'Celler Vell', visits: 3, lat: 41.3, lon: 2.1 });
  store.rememberClient({ name: 'Celler Nou', lat: null, lon: null }, { renamedFrom: 'celler vell' });
  assert.equal(store.findClient('celler vell'), null);
  const c = store.findClient('celler nou');
  assert.equal(c.visits, 3);
  assert.equal(c.lat, null);
});

test('si no cabe, libera los tiempos guardados de otros días y avisa si aun así falla', () => {
  let errors = 0;
  store.setSaveErrorHandler(() => errors++);
  const r = store.route('2020-01-01');
  r.pairs = { big: 'x'.repeat(1000) };
  const real = globalThis.localStorage.setItem;
  let calls = 0;
  globalThis.localStorage.setItem = (k, v) => { calls++; if (calls === 1) throw new Error('QuotaExceededError'); real(k, v); };
  assert.equal(store.save(), true);
  assert.deepEqual(store.route('2020-01-01').pairs, {});
  globalThis.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.equal(store.save(), false);
  assert.equal(errors, 1);
  globalThis.localStorage.setItem = real;
});

test('aprende el tiempo de descarga: con 3 entregas usa la mediana', () => {
  store.rememberClient({ name: 'Bar Lento', service: 10 });
  store.learnService('Bar Lento', 22);
  store.learnService('Bar Lento', 18.4);
  assert.equal(store.findClient('bar lento').service, 10); // aún 2 datos
  store.learnService('Bar Lento', 95); // fuera de rango: se ignora
  store.learnService('Bar Lento', 25);
  const c = store.findClient('bar lento');
  assert.deepEqual(c.serviceLog, [22, 18, 25]);
  assert.equal(c.service, 22);
  assert.equal(c.serviceLearned, true);
});

test('copia de seguridad: sin claves, y al restaurar recupera clientes y días que faltan', () => {
  store.setSettings({ orsKey: 'secreto-ors', tomtomKey: 'secreto-tomtom', usage: { month: '2099-01', matrix: 5, routes: 7 } });
  store.rememberClient({ name: 'Celler Copia', address: 'C/ Major 1', windows: [[540, 600]] });
  const r = store.route('2099-12-24');
  r.stops.push({ id: 'x1', name: 'Celler Copia', address: 'C/ Major 1', lat: 41.3, lon: 2.1, windows: [[540, 600]], service: 10, done: true, doneAt: 5 });
  const json = store.exportBackup();
  assert.ok(!json.includes('secreto-ors'));
  assert.ok(!json.includes('secreto-tomtom'));
  assert.ok(!json.includes('2099-01'));
  delete store.db().routes['2099-12-24'];
  store.forgetClient('celler copia');
  const res = store.importClients(json);
  assert.equal(store.findClient('celler copia').address, 'C/ Major 1');
  assert.ok(res.routes >= 1);
  assert.equal(store.route('2099-12-24').status, 'done');
  assert.equal(store.route('2099-12-24').stops[0].name, 'Celler Copia');
});

test('restaurar una copia rellena el día que la app acaba de crear vacío, sin pisar uno con paradas', () => {
  const stop = (id, name) => ({ id, name, address: 'C/ Major 1', lat: 41.3, lon: 2.1, windows: [], service: 10 });
  store.db().routes = {};
  store.route('2099-11-01').stops.push(stop('c1', 'De la copia'));
  store.route('2099-11-02').stops.push(stop('c2', 'De la copia'));
  const json = store.exportBackup();
  store.db().routes = {};
  store.route('2099-11-01'); // al abrir la app nueva, el día en pantalla ya existe, vacío
  store.route('2099-11-02').stops.push(stop('m1', 'Mía'));
  assert.equal(store.importClients(json).routes, 1);
  assert.deepEqual(store.route('2099-11-01').stops.map((x) => x.name), ['De la copia']);
  assert.deepEqual(store.route('2099-11-02').stops.map((x) => x.name), ['Mía']);
});

test('restaurar una copia en una app sin estrenar recupera los ajustes; si ya hay datos, se respetan los de aquí', () => {
  const previous = { ...store.settings() };
  store.db().clients = {}; store.db().routes = {};
  store.setSettings({ orsKey: 'ClavePersonalORS123456', nav: 'gmaps', shiftStart: '06:15', useWindows: false, returnToDepot: false, depot: { name: 'Otro almacén', lat: 41.4, lon: 2.2 } });
  store.rememberClient({ name: 'Celler Ajustes', address: 'C/ Major 1' });
  const json = store.exportBackup();
  const defaults = { orsKey: '', nav: 'waze', shiftStart: '07:30', useWindows: true, returnToDepot: true, depot: store.DEFAULT_DEPOT };

  store.db().clients = {}; store.setSettings(defaults); store.route('2099-11-03');
  assert.equal(store.importClients(json).settings, true);
  const { nav, shiftStart, useWindows, returnToDepot, depot, orsKey } = store.settings();
  assert.deepEqual({ nav, shiftStart, useWindows, returnToDepot, depot: depot.name, orsKey }, { nav: 'gmaps', shiftStart: '06:15', useWindows: false, returnToDepot: false, depot: 'Otro almacén', orsKey: '' });

  store.setSettings(defaults);
  assert.equal(store.importClients(json).settings, false);
  assert.equal(store.settings().nav, 'waze');
  store.db().clients = {}; store.db().routes = {}; store.setSettings(previous);
});

test('pasar configuración: almacén y horario, nunca las claves; al importar solo se aceptan valores válidos', () => {
  store.setSettings({ orsKey: 'ClavePersonalORS123456', tomtomKey: 'ClavePersonalTomTom123', shiftStart: '07:00' });
  const text = store.exportConfig();
  const cfg = JSON.parse(text);
  assert.equal(cfg.kind, 'config');
  assert.ok(!text.includes('ClavePersonalORS123456'), 'el archivo no lleva la clave ORS');
  assert.ok(!text.includes('ClavePersonalTomTom123'), 'el archivo no lleva la clave TomTom');
  store.setSettings({ orsKey: 'ClavePersonalORS123456', tomtomKey: 'ClavePersonalTomTom123', shiftStart: '07:30' });
  const applied = store.applyConfig(cfg.settings);
  assert.deepEqual(applied, ['almacén', 'hora de inicio']);
  assert.equal(store.settings().orsKey, 'ClavePersonalORS123456');
  assert.equal(store.settings().tomtomKey, 'ClavePersonalTomTom123');
  assert.equal(store.settings().shiftStart, '07:00');
  // Un archivo con las claves de otro: se ignoran, no pisan ni rellenan las tuyas.
  assert.deepEqual(store.applyConfig({ orsKey: 'ClaveDeOtroRepartidor1', tomtomKey: 'ClaveDeOtroTomTom123' }), []);
  assert.equal(store.settings().orsKey, 'ClavePersonalORS123456');
  assert.equal(store.settings().tomtomKey, 'ClavePersonalTomTom123');
  // Archivo manipulado: nada raro entra en los ajustes
  const evil = store.applyConfig({ orsKey: '<script>alert(1)</script>', tomtomKey: '<script>alert(1)</script>', depot: { name: '<b>x</b>', lat: 'a', lon: 2 }, shiftStart: '99', nav: 'javascript:', service: 9999 });
  assert.deepEqual(evil, []);
  assert.equal(store.settings().orsKey, 'ClavePersonalORS123456');
  assert.equal(store.settings().tomtomKey, 'ClavePersonalTomTom123');
  assert.equal(store.settings().shiftStart, '07:00');
  assert.notEqual(store.settings().nav, 'javascript:');
  assert.ok(store.settings().service <= 180);
});

test('pegar configuración reconstruye almacén, horario y clientes con el texto exportado', () => {
  const previous = { ...store.settings() };
  const depot = { name: 'Almacén compañero', lat: 41.38, lon: 2.09 };
  store.setSettings({ depot, shiftStart: '06:45' });
  store.rememberClient({ name: 'Celler Texto Pegado', address: 'C/ Major 7', windows: [[540, 780]], phone: '600123456' });
  const text = store.exportConfig();
  const cfg = JSON.parse(text);
  assert.equal(cfg.kind, 'config');

  store.setSettings({ depot: store.DEFAULT_DEPOT, shiftStart: '08:30' });
  store.forgetClient('celler texto pegado');
  store.applyConfig(cfg.settings);
  const result = store.importClients(text);
  assert.deepEqual(store.settings().depot, depot);
  assert.equal(store.settings().shiftStart, '06:45');
  assert.equal(result.added, 1);
  const client = store.findClient('celler texto pegado');
  assert.equal(client.address, 'C/ Major 7');
  assert.deepEqual(client.windows, [[540, 780]]);
  assert.equal(client.phone, '600123456');
  store.setSettings(previous);
  store.forgetClient('celler texto pegado');
});

test('lo que dices que tardas se guarda en el cliente y se sanea', () => {
  store.rememberClient({ name: 'Ikebana', told: 45 });
  assert.equal(store.findClient('ikebana').told, 45);
  // Se puede quitar: vuelve a mandar el cálculo de la app.
  store.rememberClient({ name: 'Ikebana', told: null });
  assert.equal(store.findClient('ikebana').told, null);
  // De un archivo solo entran minutos con sentido.
  store.importClients(JSON.stringify({ clients: {
    a: { name: 'Raro 1', told: '"><img src=x>', updatedAt: Date.now() },
    b: { name: 'Raro 2', told: 999, updatedAt: Date.now() },
    c: { name: 'Raro 3', told: 0, updatedAt: Date.now() },
    d: { name: 'Bueno', told: 30, updatedAt: Date.now() },
  } }));
  assert.equal(store.findClient('raro 1').told, null);
  assert.equal(store.findClient('raro 2').told, null);
  assert.equal(store.findClient('raro 3').told, null);
  assert.equal(store.findClient('bueno').told, 30);
});

test('preguntar los tiempos viene encendido y se pasa a un compañero', () => {
  assert.equal(store.settings().askTold, true);
  store.setSettings({ askTold: false });
  const cfg = JSON.parse(store.exportConfig());
  assert.equal(cfg.settings.askTold, false);
  store.applyConfig({ askTold: true });
  assert.equal(store.settings().askTold, true);
  store.applyConfig({ askTold: 'sí' }); // valor raro: no toca lo que había
  assert.equal(store.settings().askTold, true);
});

test('el punto de entrada viaja con el cliente (pasar configuración y copia) y se sanea al importar', () => {
  const shop = { lat: 41.38, lon: 2.09 };
  const ramp = { lat: 41.38, lon: 2.0918, note: 'Rampa c/ Girona' };
  store.rememberClient({ name: 'Bodega Rampa', address: 'C/ Major 3', ...shop, entry: ramp });
  const cfg = JSON.parse(store.exportConfig());
  const sent = Object.values(cfg.clients).find((c) => c.name === 'Bodega Rampa');
  assert.deepEqual(sent.entry, ramp);
  store.forgetClient('bodega rampa');
  store.importClients(JSON.stringify({ clients: cfg.clients }));
  assert.deepEqual(store.findClient('bodega rampa').entry, ramp);
  // Manipulado o lejos de la dirección: no entra.
  store.importClients(JSON.stringify({ clients: {
    a: { name: 'Entrada Lejos', ...shop, entry: { lat: 41.40, lon: 2.09 }, updatedAt: Date.now() },
    b: { name: 'Entrada Rara', ...shop, entry: { lat: '41.38', lon: 2.0918, note: '<b>' }, updatedAt: Date.now() },
    c: { name: 'Entrada Sin Dirección', entry: ramp, updatedAt: Date.now() },
  } }));
  assert.equal(store.findClient('entrada lejos').entry, null);
  assert.equal(store.findClient('entrada rara').entry, null);
  assert.equal(store.findClient('entrada sin dirección').entry, null);
  // Y en los días de una copia de seguridad, las paradas conservan su punto de entrada.
  const r = store.route('2099-11-02');
  r.stops.push({ id: 'e1', name: 'Bodega Rampa', ...shop, entry: ramp, windows: [], service: 10, done: false });
  const json = store.exportBackup();
  delete store.db().routes['2099-11-02'];
  store.importClients(json);
  assert.deepEqual(store.route('2099-11-02').stops[0].entry, ramp);
});

test('un día que se queda sin paradas vuelve a estar por planificar', () => {
  const r = store.route('2098-01-01');
  Object.assign(r, {
    stops: [], status: 'active', plan: { order: ['a'], legs: [] }, current: 'a', manual: ['a'], postponed: ['a'],
    lastChange: { x: 1 }, vanAt: { lat: 41, lon: 2 }, pairs: { 'a>b': { m: 3 } },
  });
  assert.equal(store.resetIfEmpty(r), true);
  assert.equal(r.status, 'draft');
  for (const k of ['plan', 'current', 'manual', 'lastChange', 'vanAt']) assert.equal(r[k], null, k);
  assert.deepEqual(r.postponed, []);
  assert.deepEqual(r.pairs, {});
});

test('con paradas, hechas o pendientes, la ruta no se toca', () => {
  const r = { stops: [{ id: 'a', done: true }], status: 'done', plan: { order: ['a'] }, current: null };
  const before = structuredClone(r);
  assert.equal(store.resetIfEmpty(r), false);
  assert.deepEqual(r, before);
});

test('al abrir la app se arregla un día que ya se había quedado en «Ruta terminada» sin paradas', () => {
  const stuck = store.route(store.isoDate());
  Object.assign(stuck, { stops: [], status: 'done', plan: { order: [], legs: [] } });
  const finished = store.route('2098-01-02');
  Object.assign(finished, { stops: [{ id: 'z', done: true }], status: 'done' });
  store.pruneOldRoutes();
  assert.equal(store.route(store.isoDate()).status, 'draft');
  assert.equal(store.route('2098-01-02').status, 'done');
});
