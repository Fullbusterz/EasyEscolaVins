import { orsMatrix, trafficRoute, haversineKm, trafficClock, calibrate, guess, sameSpot, netWarning, trafficModel } from './geo.js';
import { optimize, evaluate } from './solver.js';
import { walkPlan, walkMin } from './parking.js';

// La clave incluye la ubicación: si una parada o el almacén se mueven, sus tiempos guardados dejan de valer.
const nodeKey = (p, id) => `${id}@${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
const pairKey = (a, b) => `${a}>${b}`;
const keySpot = (key) => {
  const [lat, lon] = key.slice(key.lastIndexOf('@') + 1).split(',').map(Number);
  return { lat, lon };
};
// Coordenadas de los dos extremos de un tramo guardado, o null si la clave no las lleva.
const pairEnds = (key) => {
  const ends = key.split('>').map(keySpot);
  return ends.length === 2 && ends.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)) ? ends : null;
};

// La salida puede ser una entrega ya hecha. Su fila sigue en memoria hasta que caduca.
function nearbyRow(from, pairs) {
  let nearest = null, distance = 0.15;
  const rows = new Set(Object.keys(pairs).map((k) => k.split('>')[0]));
  for (const row of rows) {
    const km = haversineKm(from, keySpot(row));
    if (km < distance) { nearest = row; distance = km; }
  }
  return nearest;
}

/**
 * from: {lat, lon} punto de salida. stops: [{id, lat, lon, windows:[[a,b]], service}].
 * startMin: minuto del día en que se sale. departAt: Date de salida (para el tráfico).
 * orsKey: clave de openrouteservice. tomtomKey: clave de TomTom. Sin ellas se estima por distancia. live: tráfico de ahora (si no, el previsto).
 * trafficRounds: consultas de tráfico como mucho. Con 0 se reutiliza `hint`, lo que dijo TomTom la última vez
 * (correcciones sobre el tiempo de carretera a la hora del tramo).
 * pairs: tiempos entre paradas ya pedidos ({ "idA@lat,lon>idB@lat,lon": { m, km, at, src } }), en memoria.
 * Son de carretera vacía (sin la hora): el factor de la franja horaria se pone al usarlos.
 * maxAgeMin: antigüedad máxima de esos tiempos para reutilizarlos (las calles no cambian en un día).
 * parking: aparcamientos aceptados [{ids, lat, lon}]: entre paradas del mismo se va a pie pasando por la furgoneta.
 * parkedAt: índice del aparcamiento donde está ahora la furgoneta (si se sale andando desde from).
 * fixedOrder: ids en el orden que ha puesto el repartidor. Se respeta y solo se calculan las horas; las paradas
 * que no estén (añadidas después) van al final y los ids que ya no existen se ignoran.
 */
export async function computePlan({ from, stops, depot, startMin, departAt, orsKey, tomtomKey, live, trafficRounds = 3, hint = null, pairs = {}, maxAgeMin = 12 * 60, returnToDepot = true, parking = [], parkedAt = null, fixedOrder = null }) {
  const now = Date.now(), limit = now - maxAgeMin * 60000;
  const next = Object.fromEntries(Object.entries(pairs).filter(([, p]) => p.src === 'ors' && p.at >= limit));
  const n = stops.length;
  if (!n) return { order: [], legs: [], end: startMin, late: 0, wait: 0, km: 0, pairs: next };
  const depart = departAt instanceof Date ? departAt : new Date();
  const factor = trafficClock(depart, startMin);

  // A pie: dentro de un aparcamiento, de la entrega a la furgoneta y de ahí a la siguiente (sin coche);
  // para llegar a él o salir de él, el coche más el paseo entre la furgoneta y la entrega.
  const wp = walkPlan(stops, parking);
  // Cuántas entregas comparten el aparcamiento de la parada i (1 si va por su cuenta).
  const groupSize = (i) => (wp[i].group < 0 ? 1 : Math.max(1, wp.filter((w) => w.group === wp[i].group).length));
  const fromG = parkedAt != null && parking[parkedAt] ? parkedAt : -1;
  const fromWalk = fromG >= 0 ? walkMin(from, parking[fromG]) : 0;
  const node = (i) => (i === 0 ? { group: fromG, walk: fromWalk } : i === n + 1 ? { group: -1, walk: 0 } : wp[i - 1]);
  const onFoot = (i, j) => { const a = node(i), b = node(j); return a.group >= 0 && a.group === b.group; };
  const walkOf = (i, j) => node(i).walk + node(j).walk;

  // 0 = salida, 1..n = entregas, n+1 = almacén. El coche llega al aparcamiento de cada grupo.
  const points = [from, ...stops, depot].map((p, i) => parking[node(i).group] || p);
  const fromIsDepot = sameSpot(points[0], depot);
  const depotKey = nodeKey(depot, 'depot');
  const keys = [fromIsDepot ? depotKey : nearbyRow(points[0], next) || nearbyRow(points[0], hint?.pairs || {}) || nodeKey(points[0], 'from'),
    ...stops.map((s, i) => nodeKey(points[i + 1], s.id)), depotKey];
  const keyOf = (i, j) => pairKey(keys[i], keys[j]);
  const missing = [];
  for (let i = fromIsDepot ? 0 : 1; i <= n; i++) {
    for (let j = 1; j <= n + 1; j++) {
      if (!sameSpot(points[i], points[j]) && !next[keyOf(i, j)]) missing.push([i, j]);
    }
  }
  let warning;
  if (orsKey && missing.length) {
    try {
      const got = await orsMatrix(points, points, { key: orsKey, cells: missing });
      for (const { i, j, min, km } of got) next[keyOf(i, j)] = { m: min, km, at: now, src: 'ors' };
    } catch (e) { warning = netWarning(e); }
  }
  // Si el GPS cae cerca de la propia entrega, la diagonal guardada no representa ese pequeño trayecto.
  const cached = (i, j) => keys[i] === keys[j] && !sameSpot(points[i], points[j]) ? null : next[keyOf(i, j)];
  const samples = [];
  for (let i = 0; i <= n; i++) {
    for (let j = 1; j <= n + 1; j++) {
      const hit = cached(i, j);
      if (hit) samples.push({ min: hit.m, km: haversineKm(points[i], points[j]) });
    }
  }
  const scale = calibrate(samples);
  const base = points.slice(0, -1).map((a, i) => points.map((b, j) =>
    !j || i === j || onFoot(i, j) ? 0 : cached(i, j)?.m ?? guess(a, b, scale)));
  const kmOf = (i, j) => cached(i, j)?.km ?? haversineKm(points[i], points[j]) * 1.4;
  const trafficPairs = { ...hint?.pairs };
  const ctx = {
    matrix: base,
    factor,
    walk: [fromWalk, ...wp.map((p) => p.walk)],
    start: startMin,
    returnTo: returnToDepot,
    // El cliente tiene que poder recibir el pedido entero antes de cerrar, no solo verte llegar: una descarga de
    // 25 cajas que empieza 4 minutos antes de la hora de cierre acaba media hora después de que hayan cerrado.
    // Por eso se planifica con la ventana recortada por lo que dura la descarga (ver fitService).
    stops: stops.map((s, i) => {
      // Aparcar se paga una vez por sitio, no por entrega: si dejas la furgoneta y haces tres entregas
      // andando desde ahí, son tres descargas y un solo aparcamiento. Se reparte entre las del grupo para
      // que la suma salga bien sea cual sea el orden en que el optimizador las acabe poniendo.
      const service = (s.service ?? 12) + (s.park ?? 0) / groupSize(i) + wp[i].extra;
      return { windows: fitService(s.windows || [], service), service };
    }),
  };
  let fixed = null;
  if (Array.isArray(fixedOrder)) {
    const pos = new Map(stops.map((s, i) => [s.id, i + 1]));
    const listed = [...new Set(fixedOrder)].filter((id) => pos.has(id)).map((id) => pos.get(id));
    fixed = [...listed, ...stops.map((_, i) => i + 1).filter((i) => !listed.includes(i))];
  }
  const solve = () => {
    if (fixed) return evaluateOrder(fixed, ctx);
    if (Object.keys(trafficPairs).length || !ctx.stops.some((s) => s.windows.length)) return optimize(ctx);
    // Al elegir un orden sin tráfico medido, deja holgura ante un tramo más lento que la previsión.
    // Sin carretera conocida, el percentil 90 del cociente real/estimado es aproximadamente 1,25.
    const allowance = samples.length ? 1.1 : 1.25;
    const cautious = ctx.matrix.map((row) => row.map((m) => m * allowance));
    const { order } = optimize({ ...ctx, matrix: cautious, back: cautious.map((row) => row[n + 1]) });
    return evaluateOrder(order, ctx);
  };
  // Cada tramo con su medida de TomTom; los demás, con lo que dicen los medidos de su zona y de su tipo.
  const legOf = (i, j) => ({ a: points[i], b: points[j], min: base[i][j], km: kmOf(i, j), road: !!cached(i, j) });
  const applyTraffic = () => {
    const known = new Map();
    for (const [k, ratio] of Object.entries(trafficPairs)) {
      const ends = pairEnds(k);
      if (!ends) continue;
      const hit = next[k], [a, b] = ends;
      known.set(k, { a, b, min: hit?.m ?? guess(a, b, scale), km: hit?.km ?? haversineKm(a, b) * 1.4, road: !!hit, ratio });
    }
    const expected = trafficModel([...known.values()]);
    ctx.matrix = base.map((row, i) => row.map((m, j) => (m ? m * (trafficPairs[keyOf(i, j)] ?? expected(legOf(i, j))) : 0)));
    ctx.back = ctx.matrix.map((row) => row[n + 1]);
  };
  applyTraffic();
  let best = solve(), checked = null, traffic = false;
  const seen = new Set();
  // Minutos que tiene que ahorrar otro orden para medirlo, y para aceptarlo sin medir: lo no medido suele salir
  // peor de lo previsto, así que al planificar nunca se acepta y en ruta solo para esquivar un atasco claro.
  const margin = 5, unmeasured = live ? 10 : Infinity;
  for (let round = 0; tomtomKey && round < trafficRounds; round++) {
    const order = best.order.join(',');
    if (seen.has(order)) break;
    const nodes = [0, ...best.order, ...(returnToDepot ? [n + 1] : [])];
    const car = [];
    for (let k = 1; k < nodes.length; k++) {
      const a = nodes[k - 1], b = nodes[k];
      if (onFoot(a, b) || sameSpot(points[a], points[b])) continue;
      const t = (k === 1 ? startMin : best.legs[k - 2].begin + ctx.stops[a - 1].service) + node(a).walk;
      const m = ctx.matrix[a][b];
      car.push({ a, b, t, arrive: t + m * factor(t, m) });
    }
    if (!car.length) break;
    const pauses = car.map((leg, k) => car[k + 1] ? Math.max(0, Math.round((car[k + 1].t - leg.arrive) * 60)) : 0);
    const delay = car[0].t - startMin;
    const at = new Date(+(live ? new Date() : depart) + delay * 60000);
    let measured;
    try {
      measured = await trafficRoute([points[car[0].a], ...car.map(({ b }) => points[b])],
        { key: tomtomKey, departAt: at, live: live && delay === 0, pauses });
    } catch (e) { warning = netWarning(e); break; }
    if (!measured) break;
    traffic = true;
    seen.add(order);
    car.forEach(({ a, b }, k) => {
      const m = base[a][b];
      const t = car[0].t + measured[k].elapsedMin;
      if (m > 0) trafficPairs[keyOf(a, b)] = measured[k].min / (m * factor(t, m));
    });
    applyTraffic();
    const verified = evaluateOrder(best.order, ctx);
    if (!checked || verified.cost < checked.cost) checked = verified;
    best = fixed ? verified : solve();
    if (best.cost + margin >= checked.cost) { best = checked; break; }
  }
  if (checked && (seen.has(best.order.join(',')) || best.cost + unmeasured >= checked.cost)) best = checked;

  let km = 0, prev = 0;
  const legs = best.legs.map((leg) => {
    const foot = onFoot(prev, leg.node);
    const distance = foot ? 0 : kmOf(prev, leg.node);
    const walk = walkOf(prev, leg.node);
    km += distance;
    prev = leg.node;
    return { id: stops[leg.node - 1].id, arrive: leg.arrive, begin: leg.begin, wait: leg.wait, late: leg.late, drive: leg.drive, walk, foot, km: distance };
  });
  if (returnToDepot && legs.length) km += kmOf(prev, n + 1);

  return {
    order: legs.map((l) => l.id),
    legs,
    end: best.end,
    late: best.late,
    wait: best.wait,
    km,
    source: traffic || Object.keys(trafficPairs).length ? 'traffic' : samples.length ? 'ors' : 'estimate',
    // Lo que ha dicho TomTom ahora (con tráfico), para no tener que volver a preguntar en un rato (en memoria).
    traffic: traffic ? { pairs: trafficPairs } : null,
    warning,
    live: traffic && !!live,
    computedAt: now,
    startMin,
    pairs: next,
  };
}

// Ventanas recortadas por lo que se tarda en descargar: hay que llegar con tiempo de acabar antes de que cierren.
// Si la descarga no cabe entera en la franja, se deja un hueco mínimo para no declararla imposible (el
// optimizador la pondría «tarde» pase lo que pase y dejaría de ordenarla con criterio).
const MIN_FIT = 10;
export function fitService(windows, service) {
  return (windows || []).map(([open, close]) => [open, Math.max(open + MIN_FIT, close - (service || 0))])
    .filter(([open, close]) => close >= open);
}

function evaluateOrder(order, ctx) {
  return { order, ...evaluate(order, ctx) };
}
