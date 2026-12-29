import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAddress, sameNumber, streetWords, trafficClock, trafficFactor, estimate, calibrate, guess, haversineKm, trafficLegs, trafficModel } from '../js/geo.js';

test('al buscar, lo del local tras el número se quita (el buscador quiere el portal)', () => {
  assert.equal(normalizeAddress('CARRER COPERNIC, 75 LOCAL 2, BARCELONA'), 'CARRER COPERNIC, 75, Barcelona');
  assert.match(normalizeAddress('C/ Major 12 bajos, Cornellà'), /Major 12, /);
  assert.match(normalizeAddress('Av. Diagonal 3 piso 2, Barcelona'), /Diagonal 3, /);
  assert.match(normalizeAddress('Carrer Local 5, Barcelona'), /Local 5, /); // "Local" como nombre de calle no se toca
  assert.match(normalizeAddress('GRANADA DEL PENEDES, 19-21, BARCELONA'), /19-21/);
});

test('el piso ordinal compacto se quita sin perder el portal', () => {
  assert.equal(normalizeAddress('calle Barcelona 93 1°4a'), 'Carrer Barcelona 93');
  assert.equal(normalizeAddress('calle Barcelona 93 1º 2ª'), 'Carrer Barcelona 93');
  assert.equal(normalizeAddress('calle Barcelona 93 3º2ª'), 'Carrer Barcelona 93');
  assert.equal(normalizeAddress('calle Barcelona 93 2°'), 'Carrer Barcelona 93');
  assert.equal(normalizeAddress('Avinguda Diagonal 268 bis 4º1ª'), 'Avinguda Diagonal 268 bis');
  assert.equal(normalizeAddress('Carrer Major 2'), 'Carrer Major 2');
  assert.equal(normalizeAddress('Carrer Barcelona 93-95'), 'Carrer Barcelona 93-95');
});

test('el piso ordinal no consume la población ni números sin marca de piso', () => {
  assert.equal(normalizeAddress('calle Barcelona 93 1ª puerta 4, Barcelona'), 'Carrer Barcelona 93, Barcelona');
  assert.equal(normalizeAddress('Carrer Barcelona, 93 1º 2ª, Barcelona'), 'Carrer Barcelona, 93, Barcelona');
  assert.equal(normalizeAddress('Carrer Major 93 4'), 'Carrer Major 93 4');
  assert.equal(normalizeAddress('Carrer Major 2º'), 'Carrer Major 2º');
  assert.equal(normalizeAddress('Carrer del 1º de Maig 93'), 'Carrer del 1º de Maig 93');
});

test('el local, los bajos o el distrito en un trozo aparte (tras una coma) tampoco se buscan', () => {
  assert.equal(normalizeAddress('CARRER SERRA, 12, LOCAL IZQUIERDA, BARCELONA'), 'CARRER SERRA, 12, Barcelona');
  assert.equal(normalizeAddress('VIA AUGUSTA 40, BAJOS, BARCELONA'), 'VIA AUGUSTA 40, Barcelona');
  assert.equal(normalizeAddress('PASSEIG DEL BORN, 8, CIUTAT VELLA, BARCELONA'), 'PASSEIG DEL BORN, 8, Barcelona');
  assert.equal(normalizeAddress('CARRER MAJOR, 3, SANT MARTI, BARCELONA'), 'CARRER MAJOR, 3, Barcelona');
  // El nombre de un distrito como calle o como población se queda
  assert.match(normalizeAddress('CARRER DE GRACIA, 4, BARCELONA'), /GRACIA, 4/);
  assert.match(normalizeAddress('LOCAL, 4, BARCELONA'), /^LOCAL, 4/);
});

test('los tramos de la Rambla se buscan como «La Rambla» (en el callejero es una sola calle)', () => {
  assert.equal(normalizeAddress('RAMBLA DELS CAPUTXINS, 31, CIUTAT VELLA, BARCELONA'), 'La Rambla, 31, Barcelona');
  assert.match(normalizeAddress('Rambla de Santa Mònica 7, Barcelona'), /^La Rambla 7/);
  assert.match(normalizeAddress('RAMBLA CANALETES 2, BARCELONA'), /^La Rambla 2/);
  assert.match(normalizeAddress('RAMBLA DEL RAVAL 9, BARCELONA'), /RAVAL/); // otra rambla: no se toca
});

test('«Av» sin punto es Avinguda, y la nave de un polígono no se busca', () => {
  assert.equal(normalizeAddress('Av Riera 10-12 nave 4, SANT BOI DE LLOBREGAT'), 'Avinguda Riera 10-12, SANT BOI DE LLOBREGAT');
  assert.equal(normalizeAddress('CARRER FERRO, 7, NAU 2, GAVA'), 'CARRER FERRO, 7, Gavà');
  assert.match(normalizeAddress('AVDA. SOL 3, NAVES 1-2, GAVA'), /^Avinguda SOL 3, Gavà$/);
  assert.match(normalizeAddress('Avila 5, Barcelona'), /^Avila 5/); // una calle que empieza por «Av» no se toca
  assert.match(normalizeAddress('CARRER NAVAS, 9, BARCELONA'), /NAVAS, 9/);
});

test('el centro comercial delante de la calle se quita («C.C.X- calle, número»)', () => {
  assert.equal(normalizeAddress('C.C.SOLAR- CARRER LLUNA, 75, BARCELONA'), 'CARRER LLUNA, 75, Barcelona');
  assert.equal(normalizeAddress('C.C. SOLAR - Avda. Lluna 4, Gavà'), 'Avinguda Lluna 4, Gavà');
  assert.equal(normalizeAddress('CENTRO COMERCIAL SOLAR, CARRER LLUNA, 75, BARCELONA'), 'CARRER LLUNA, 75, Barcelona');
  assert.match(normalizeAddress('C. Major 4, Barcelona'), /^Carrer Major 4/); // «C.» solo sigue siendo Carrer
});

test('en L\'Hospitalet la Gran Via es la «Avinguda de la Gran Via» (con solo «Gran Via» el buscador da otra)', () => {
  assert.equal(normalizeAddress('GRAN VIA, 75, HOSPITALET DE LLOBREGAT'), "Avinguda de la Gran Via, 75, L'Hospitalet de Llobregat");
  assert.equal(normalizeAddress('GRAN VIA, 580, BARCELONA'), 'Gran Via de les Corts Catalanes, 580, Barcelona'); // en Barcelona es otra
});

test('el número del resultado tiene que ser el buscado (o caer en su tramo «6-10»)', () => {
  assert.equal(sameNumber('VIA LAIETANA 54, Barcelona', 'Via Laietana 53, Barcelona'), false);
  assert.equal(sameNumber('La Rambla, 31, Barcelona', 'Paseo Dels Caputxins 11, Barcelona'), false);
  assert.equal(sameNumber('ABAIXADORS, 10, Barcelona', 'Carrer dels Abaixadors 6-10, Barcelona'), true);
  assert.equal(sameNumber('ABAIXADORS, 8, Barcelona', 'Carrer dels Abaixadors 6-10, Barcelona'), true);
  assert.equal(sameNumber('PINTOR FORTUNY, 6-8, Barcelona', 'Carrer del Pintor Fortuny 6, Barcelona'), true);
  assert.equal(sameNumber('CARRER MAJOR, Barcelona', 'Carrer Major 3, Barcelona'), true); // sin número no hay qué comparar
  assert.equal(sameNumber('CARRER MAJOR 3, 08001 Barcelona', 'Carrer Major 3, Barcelona'), true); // el código postal no cuenta
});

test('el «bis» del portal no se busca: es de la puerta, no de la calle', () => {
  // Con el sufijo, ICGC devolvía «Provença 2 bis, Montcada» y CartoCiudad los portales de al lado:
  // la parada se quedaba sin ubicar aunque la dirección del portal fuese correcta.
  assert.equal(normalizeAddress('Carrer de Provença 268 BIS, Barcelona'), 'Carrer de Provença 268, Barcelona');
  assert.equal(normalizeAddress('GRAN VIA 123 bis, Barcelona'), 'Gran Via de les Corts Catalanes 123, Barcelona');
  assert.match(normalizeAddress('Carrer Major 12 TER, Cornellà'), /Major 12,/);
  assert.match(normalizeAddress('AVDA DIAGONAL 5 DUPLICADO, BARCELONA'), /DIAGONAL 5,/);
  assert.match(normalizeAddress('C/ Muntaner, 135 BIS, BARCELONA'), /Muntaner, 135,/);
  // «bis» pegado a una palabra, o sin número delante, es nombre de calle y no se toca
  assert.match(normalizeAddress('Carrer del Bisbe 5, Barcelona'), /Bisbe 5/);
  assert.match(normalizeAddress('Carrer Bisbal 7, Barcelona'), /Bisbal 7/);
});

test('lo que va tras el número no se exige en el resultado del buscador', () => {
  // El callejero devuelve «Carrer de Provença, 268, Barcelona»: si se exigiese «bis» no casaría nunca.
  assert.deepEqual(streetWords('Carrer de Provença 268 bis, Barcelona'), ['provenca']);
  assert.deepEqual(streetWords('Carrer Major 12 esquina Aribau, Barcelona'), ['major']);
  assert.deepEqual(streetWords('Gran Via de les Corts Catalanes 670, Barcelona'), ['gran', 'corts', 'catalanes']);
  // Calle que empieza por número: al cortar no queda nombre, así que se mira la línea entera
  assert.deepEqual(streetWords('11 de Setembre 4, Sant Boi'), ['setembre']);
});

test('el tráfico respeta los niveles de cada franja, interpola y nunca adelanta la llegada al salir después', () => {
  const monday = new Date(2026, 10, 2);
  const factor = trafficClock(monday, 0);
  for (const [t, f] of [[180, 1.1], [480, 1.45], [585, 1.325], [660, 1.2], [870, 1.15], [1080, 1.4]]) {
    assert.ok(Math.abs(factor(t, 30) - f) < 1e-10);
  }
  for (const min of [20, 200, 400, 900]) {
    let last = -Infinity;
    for (let t = 0; t < 1440 * 8; t += 0.5) {
      const arrival = t + min * factor(t, min);
      assert.ok(arrival >= last - 1e-9);
      last = arrival;
    }
  }
  assert.equal(trafficFactor(new Date(2026, 10, 7, 8)), 1.1);
  assert.equal(factor(1440 * 5 + 480, 30), 1.1);
});

test('la estimación sin tráfico tiene un ritmo urbano en corto y más rápido en largo, incluso tras calibrarla', () => {
  const a = { lat: 41.37, lon: 2.07 }, near = { ...a, lat: 41.39 }, far = { ...a, lat: 41.67 };
  const perKm = (p) => estimate(a, p) / haversineKm(a, p);
  assert.equal(estimate(a, a), 0);
  assert.ok(perKm(far) < perKm(near) * 0.6);
  const samples = [near, far, { ...a, lat: 41.48 }].map((p) => ({ min: estimate(a, p) * 1.6, km: haversineKm(a, p) }));
  const scale = calibrate([...samples, { min: 300, km: 1 }]);
  for (const p of [near, far]) assert.ok(Math.abs(guess(a, p, scale) - estimate(a, p) * 1.6) < 1e-9);
});

const routePoints = (n) => Array.from({ length: n }, (_, i) => ({ lat: 41 + i * 0.001, lon: 2 }));
const response = (summaries) => ({ ok: true, json: async () => ({ routes: [{ legs: summaries.map((summary) => ({ summary })) }] }) });

test('el POST descuenta la pausa aunque venga sumada al tiempo de viaje y usa el resumen si faltan horas fiables', async (t) => {
  const iso = (seconds) => new Date(seconds * 1000).toISOString();
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(opts.method, 'POST');
    assert.equal(opts.headers['Content-Type'], 'application/json');
    assert.equal(new URL(url).searchParams.get('traffic'), 'true');
    assert.deepEqual(JSON.parse(opts.body), { legs: [{ routeStop: { pauseTimeInSeconds: 610 } }, {}, {}, {}] });
    return response([
      { departureTime: iso(0), travelTimeInSeconds: 730 },
      { departureTime: iso(730), travelTimeInSeconds: 60 },
      { departureTime: iso(100000), travelTimeInSeconds: 90 },
      { travelTimeInSeconds: 120 },
    ]);
  });
  const result = await trafficLegs(routePoints(5), { key: 'tt', live: true, pauses: [610, 0, 0, 0] });
  assert.deepEqual(result, [2, 1, 1.5, 2]);
});

test('al partir el POST la pausa de la última entrega del bloque pasa a la hora de salida del siguiente', async (t) => {
  const at = new Date(2037, 2, 2, 8), requests = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const legs = JSON.parse(opts.body).legs;
    requests.push({ at: new Date(new URL(url).searchParams.get('departAt')), legs });
    return response(legs.map(() => ({ travelTimeInSeconds: 60 })));
  });
  const result = await trafficLegs(routePoints(151), { key: 'tt', departAt: at, pauses: Array(150).fill(60) });
  assert.equal(result.length, 150);
  assert.deepEqual(requests.map((r) => r.legs.length), [149, 1]);
  assert.deepEqual(requests[0].legs.at(-1), {});
  assert.equal(+requests[1].at - +at, 149 * 2 * 60000);
});

test('TomTom no reintenta una clave o cuota rechazada y desactiva el POST tras el primer fallo compatible con GET', async (t) => {
  let status = 401;
  const methods = [];
  t.mock.method(globalThis, 'fetch', async (_, opts) => {
    methods.push(opts.method || 'GET');
    return opts.method === 'POST' ? { ok: false, status } : response([{ travelTimeInSeconds: 180 }]);
  });
  const ask = () => trafficLegs(routePoints(2), { key: 'tt', live: true, pauses: [0] });
  await assert.rejects(ask, /clave/);
  status = 403;
  await assert.rejects(ask, /clave/);
  status = 429;
  assert.equal(await ask(), null);
  status = 400;
  assert.deepEqual(await ask(), [3]);
  assert.deepEqual(await ask(), [3]);
  assert.deepEqual(methods, ['POST', 'POST', 'POST', 'POST', 'GET', 'GET']);
});

test('un tramo sin medir se corrige por su velocidad y por los medidos de su zona', () => {
  const bcn = { lat: 41.39, lon: 2.16 }, gracia = { lat: 41.4, lon: 2.155 }, sants = { lat: 41.378, lon: 2.135 };
  const vic = { lat: 41.93, lon: 2.254 }, manresa = { lat: 41.725, lon: 1.826 };
  const city = { a: bcn, b: gracia, min: 8, km: 2.5, road: true }, motorway = { a: vic, b: manresa, min: 40, km: 50, road: true };
  const plain = trafficModel([]);
  assert.ok(plain(city) > 1 && plain(motorway) < 0.95);
  assert.equal(plain({ ...city, road: false }), 1);
  // Un atasco medido sube lo que sale de al lado mucho más que lo que está lejos.
  const jammed = trafficModel([{ ...city, ratio: 1.9 }, { a: gracia, b: sants, min: 9, km: 3, road: true, ratio: 1.8 }]);
  const next = { a: gracia, b: bcn, min: 8, km: 2.5, road: true };
  assert.ok(jammed(next) / plain(next) > 1.2);
  assert.ok(jammed(motorway) / plain(motorway) < 1.1);
  // Una medida disparatada no arrastra sin límite, y las repetidas no rompen el cálculo.
  assert.ok(trafficModel([{ ...city, ratio: 40 }])(next) < 2.5);
  assert.ok(Number.isFinite(trafficModel(Array(200).fill({ ...city, ratio: 1.2 }))(motorway)));
});
