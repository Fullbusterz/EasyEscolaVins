// Direcciones y tiempos de viaje, solo con servicios que permiten este uso (de empresa) y guardar resultados:
// - Direcciones: ICGC (Institut Cartogràfic i Geològic de Catalunya) y, si no, CartoCiudad (IGN). Ambos CC BY 4.0.
//   Para buscar un local por su nombre: OpenStreetMap (Nominatim), con calma (1 petición/s).
// - Tiempos entre paradas: openrouteservice (HeiGIT). Tráfico de la ruta: TomTom.

import { nativePosition } from './native.js';

// Almacén (Sant Joan Despí): sin población escrita, el buscador prefiere lo que queda cerca.
const BCN = { lat: 41.372, lon: 2.077 };
// Zona de reparto: toda Cataluña (los buscadores solo devuelven resultados dentro). Antes era solo el área
// de Barcelona y una ruta por Terrassa, el Masnou o Canovelles se quedaba sin ninguna dirección.
const BOX = { minLon: 0.15, minLat: 40.5, maxLon: 3.35, maxLat: 42.9 };
const inBox = (p) => p.lon >= BOX.minLon && p.lon <= BOX.maxLon && p.lat >= BOX.minLat && p.lat <= BOX.maxLat;

// Con poca cobertura una petición puede quedarse colgada: mejor fallar rápido y seguir con lo que hay.
function get(url, opts = {}, ms = 12000) {
  return fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });
}

// Las etiquetas de los buscadores traen comarca, provincia y país: sobran para ir a repartir.
export function cleanLabel(label) {
  return String(label || '')
    .split(', ')
    .filter((p) => !/^(catalunya|cataluña|españa|espanya|spain|barcelona \(provincia\)|bajo llobregat|baix llobregat|barcelonès|barcelones|área metropolitana de barcelona|àrea metropolitana de barcelona|\d{5})$/i.test(p.trim()))
    .join(', ');
}

export function haversineKm(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// Coordenadas pegadas a mano o dentro de un enlace de mapas.
export function coordsFromText(text) {
  const s = String(text || '');
  const m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
    s.match(/[?&](?:q|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || s.match(/^\s*(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})\s*$/);
  return m ? { lat: +m[1], lon: +m[2] } : null;
}

// ---------- Búsqueda de direcciones ----------

const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^(l'|el |la )/, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Los nombres oficiales están en catalán: "Calle Mayor, Esplugas" no lo encuentra, "Carrer Major, Esplugues" sí.
const TYPE_ES_CA = [
  [/^(c\/|c\.|cl\.|calle)\s*/i, 'Carrer '], [/^(avda\.?|avenida|av\.|av(?=\s))\s*/i, 'Avinguda '], [/^(paseo|pg\.|pº)\s*/i, 'Passeig '],
  [/^(plaza|pl\.|pza\.?)\s*/i, 'Plaça '], [/^(rbla\.)\s*/i, 'Rambla '], [/^(ctra\.?)\s*/i, 'Carretera '], [/^(trav\.|travesera)\s*/i, 'Travessera '],
  [/^(ptge\.|pasaje)\s*/i, 'Passatge '], [/^plazoleta\s*/i, 'Placeta '],
];
const TOWN_ES_CA = {
  'san juan despi': 'Sant Joan Despí', 'cornella': 'Cornellà de Llobregat', 'hospitalet': "L'Hospitalet de Llobregat",
  'hospitalet de llobregat': "L'Hospitalet de Llobregat", 'san feliu': 'Sant Feliu de Llobregat', 'san feliu de llobregat': 'Sant Feliu de Llobregat',
  'esplugas': 'Esplugues de Llobregat', 'esplugas de llobregat': 'Esplugues de Llobregat', 'prat': 'El Prat de Llobregat',
  'san boi': 'Sant Boi de Llobregat', 'san baudilio de llobregat': 'Sant Boi de Llobregat', 'molins de rey': 'Molins de Rei',
  'gava': 'Gavà', 'san just': 'Sant Just Desvern', 'san just desvern': 'Sant Just Desvern', 'san vicente dels horts': 'Sant Vicenç dels Horts',
  'castelldefels': 'Castelldefels', 'viladecans': 'Viladecans', 'santa coloma de cervello': 'Santa Coloma de Cervelló',
  'pallejà': 'Pallejà', 'palleja': 'Pallejà', 'badalona': 'Badalona', 'barcelona': 'Barcelona',
};

// Lo que es del local y no del portal: los buscadores no lo entienden y no devuelven nada.
const LOCAL_WORDS = String.raw`(?:local|loc\.|bajos|baixos|bjos?\.?|bxs\.?|tienda|botiga|planta|piso|pis|esc\.?|escalera|escala|naves?|nau)`;
const LOCAL_PART = new RegExp(String.raw`^\s*${LOCAL_WORDS}(?![\p{L}])`, 'iu');
// También entre guiones o paréntesis: «14 -NAVE CAN CASTELLS-», «7 (LOCAL 2)».
const LOCAL_TAIL = new RegExp(String.raw`(\b\d+\s*[a-z]?)(?:\s+|\s*[-–(]\s*)${LOCAL_WORDS}(?![\p{L}]).*$`, 'iu');
// «93 1°4a», «268 bis 4º1ª»: el ordinal es el piso, pero el portal (con bis/ter) se conserva.
const ORDINAL_TAIL = /(\b\d+(?:-\d+)?[a-z]?(?:\s+(?:bis|ter)\b)?)\s+\d+[ºª°].*$/i;
// «C.C.GRAN VIA- GRAN VIA, 75» o «CENTRO COMERCIAL X, CALLE…»: el nombre del centro comercial delante de la calle.
const MALL = /^\s*(?:c\.\s?c\.?|c\.c\b|centro comercial|centre comercial)\s*[^,-]*(?:-\s*|,\s*(?=[^,]*,))/i;
// «268 BIS», «12 TER», «5 DUP»: el bis es parte del portal, no de la calle, y el callejero casi nunca lo tiene.
// Con el sufijo, ICGC se va a otra población (busca «Provença 268 bis» y devuelve «Provença 2 bis, Montcada»)
// y CartoCiudad devuelve los portales de al lado (267, 269), así que la parada se queda sin ubicar. Se busca el
// portal sin el sufijo: es la misma puerta o la de al lado, a unos metros, y para ir a repartir da igual.
const PORTAL_SUFFIX = /(\d)\s*(?:bis|ter|quater|dup(?:licado|do)?|dpdo)\b\.?/gi;

// Calles que solo con su nombre corto el buscador confunde con otra, por población.
const STREET_ALIAS = { "L'Hospitalet de Llobregat": [[/^\s*gran\s+via\b/i, 'Avinguda de la Gran Via']] };
const DISTRICTS = new Set(['ciutat vella', 'eixample', 'sants montjuic', 'les corts', 'sarria sant gervasi', 'gracia',
  'horta guinardo', 'nou barris', 'sant andreu', 'sant marti']);

export function normalizeAddress(q) {
  let s = String(q || '').trim().replace(/\s+/g, ' ').replace(MALL, '');
  for (const [re, rep] of TYPE_ES_CA) s = s.replace(re, rep);
  // Los tramos de la Rambla (Canaletes, Caputxins, Santa Mònica…) son una sola calle con una sola numeración
  // en el callejero: «Rambla dels Caputxins 31» no la encuentra nadie; «La Rambla 31» sí.
  s = s.replace(/^\s*(?:la\s+)?rambla\s+(?:de\s+les\s+|de\s+la\s+|dels?\s+|de\s+)?(?:canaletes|estudis|sant\s+josep|caputxins|santa\s+m[oò]nica|flors)\b/i, 'La Rambla');
  s = s.replace(/ de las /gi, ' de les ').replace(/ de los /gi, ' dels ').replace(/\bn[ºo°]\.?\s*/gi, '');
  // Lo que va tras el número es del local ("75 LOCAL 2", "12 BAJOS", "3 PISO 2"): los buscadores no lo
  // entienden y no devuelven nada. Se busca el portal.
  const parts = s.split(',').map((p) => {
    const portal = p.replace(ORDINAL_TAIL, '$1');
    return (portal === p ? p.replace(PORTAL_SUFFIX, '$1') : portal).replace(LOCAL_TAIL, '$1').trimEnd();
  })
    // Lo mismo en un trozo aparte ("25, LOCAL IZQUIERDA", "54, BAJOS") y el distrito metido en medio
    // ("31, CIUTAT VELLA, BARCELONA"): con eso el buscador no encuentra nada o da el número de enfrente.
    .filter((p, i, all) => i === 0 || i === all.length - 1 || !(LOCAL_PART.test(p) || DISTRICTS.has(fold(p).replace(/[^a-z]+/g, ' ').trim())));
  if (parts.length > 1) {
    const town = TOWN_ES_CA[fold(parts[parts.length - 1])];
    if (town) parts[parts.length - 1] = ` ${town}`;
    for (const [re, rep] of STREET_ALIAS[town] || []) parts[0] = parts[0].replace(re, rep);
  }
  return parts.join(',').trim();
}

// Población escrita por el conductor (lo que va tras la última coma), para comprobar que el resultado cae ahí.
function wantedTown(q) {
  const parts = String(q).split(',');
  if (parts.length < 2) return '';
  const t = fold(parts[parts.length - 1].replace(/\b\d{5}\b/, ''));
  return /[a-z]/.test(t) ? t : '';
}
const sameTown = (want, got) => !want || (got && (fold(got).includes(want) || want.includes(fold(got))));

// Palabras clave de la calle escrita ("Carrer de la Marquesa 20" → marquesa), para detectar que el
// buscador ha devuelto otra calle parecida.
const STREET_STOP = new Set(['carrer', 'calle', 'avinguda', 'avenida', 'passeig', 'paseo', 'placa', 'plaza', 'rambla', 'ronda', 'carretera',
  'travessera', 'passatge', 'placeta', 'cami', 'via', 'de', 'del', 'dels', 'la', 'les', 'el', 'els', 'i', 'y', 'sn', 'local', 'bloc', 'bajos', 'baixos']);
export function streetWords(q) {
  const first = String(q).split(',')[0];
  const words = (x) => fold(x).split(' ').filter((w) => w.length > 2 && !/\d/.test(w) && !STREET_STOP.has(w));
  // Lo que va detrás del número es del portal, no de la calle («268 BIS», «12 esquina Aribau»). El callejero no
  // lo devuelve en la etiqueta, así que exigirlo tumbaba resultados buenos. Si al cortar no queda nombre
  // (calles que empiezan por un número, «11 de Setembre»), se mira la línea entera como antes.
  const before = words(first.replace(/\b\d{1,4}\b[\s\S]*$/, ''));
  return before.length ? before : words(first);
}
// Nombre en castellano frente al catalán del mapa: "aragon"/"arago", "corcega"/"corsega", "valencia"/"valencia".
function nearWord(w, l) {
  if (w.length < 5 || l.slice(0, 2) !== w.slice(0, 2) || Math.abs(w.length - l.length) > 2) return false;
  if (w.startsWith(l) || l.startsWith(w)) return true;
  let prev = Array.from({ length: l.length + 1 }, (_, j) => j);
  for (let i = 1; i <= w.length; i++) {
    const row = [i];
    for (let j = 1; j <= l.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (w[i - 1] === l[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[l.length] <= 1;
}
const sameStreet = (words, label) => {
  const l = fold(label);
  const lw = l.split(/[^a-z0-9]+/);
  return words.every((w) => l.includes(w) || lw.some((x) => nearWord(w, x)));
};

// near: preferir lo cercano al almacén. Solo sin población escrita: con ella, el punto cambia el orden y
// «La Rambla 31, Barcelona» pasaba a dar la Rambla de la Muntanya.
async function icgc(q, near) {
  const url = `https://eines.icgc.cat/geocodificador/cerca?text=${encodeURIComponent(q)}&layers=address&size=5` +
    `&boundary.rect.min_lon=${BOX.minLon}&boundary.rect.min_lat=${BOX.minLat}&boundary.rect.max_lon=${BOX.maxLon}&boundary.rect.max_lat=${BOX.maxLat}` +
    (near ? `&focus.point.lat=${BCN.lat}&focus.point.lon=${BCN.lon}` : '');
  const res = await get(url);
  if (!res.ok) throw new Error(`ICGC ${res.status}`);
  const data = await res.json();
  return (data.features || []).map((f) => ({
    lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0],
    label: f.properties.etiqueta || f.properties.nom, town: f.properties.municipi, source: 'icgc',
  }));
}

// CartoCiudad devuelve "CALLE LAUREA MIRO 301" y a veces ya incluye la población.
function cartoLabel(c) {
  const street = String(c.address || '').toLowerCase().replace(/(^|[\s'(-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  return cleanLabel(fold(street).includes(fold(c.muni)) ? street : `${street}, ${c.muni}`);
}

async function cartociudad(q) {
  const res = await get(`https://www.cartociudad.es/geocoder/api/geocoder/candidates?q=${encodeURIComponent(q)}&limit=5`);
  if (!res.ok) throw new Error(`CartoCiudad ${res.status}`);
  const data = await res.json();
  return (Array.isArray(data) ? data : [])
    // Solo portales: también devuelve puntos de recarga u otros lugares con nombres parecidos.
    .filter((c) => c.type === 'portal' && c.lat != null)
    .map((c) => ({ lat: c.lat, lon: c.lng, label: cartoLabel(c), town: c.muni, source: 'cartociudad' }))
    .filter(inBox);
}

// Calles de polígono que el callejero tiene sin portales (Joan de la Cierva, Canovelles): ningún buscador da el
// número, pero CartoCiudad sí tiene la calle entera. Se ubica en medio de la calle, sin número, y solo si es de la
// población escrita: en un polígono la calle es corta y el conductor lo revisa al llegar.
async function cartoStreet(q, want) {
  const parts = q.split(',');
  if (!want || parts.length < 2) return [];
  const street = parts[0].replace(/\s+\d{1,4}\b.*$/, '').trim();
  const town = parts[parts.length - 1].trim();
  const res = await get(`https://www.cartociudad.es/geocoder/api/geocoder/candidates?q=${encodeURIComponent(`${street}, ${town}`)}&limit=5`);
  if (!res.ok) throw new Error(`CartoCiudad ${res.status}`);
  const data = await res.json();
  // La misma calle en las dos direcciones: el buscador también da las que se le parecen («Riera» → «Riera Basté»).
  const words = streetWords(street);
  const c = (Array.isArray(data) ? data : []).find((x) => {
    const name = String(x.address || '').split(',')[0];
    return x.type === 'callejero' && x.id && sameTown(want, x.muni) && words.length &&
      sameStreet(words, name) && sameStreet(streetWords(name), street);
  });
  if (!c) return [];
  const found = await get(`https://www.cartociudad.es/geocoder/api/geocoder/find?id=${encodeURIComponent(c.id)}&type=callejero`);
  if (!found.ok) throw new Error(`CartoCiudad ${found.status}`);
  const geom = String((await found.json()).geom || '');
  const pts = [...geom.matchAll(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)].map((m) => ({ lon: +m[1], lat: +m[2] }));
  const mid = pts[Math.floor(pts.length / 2)];
  if (!mid || !inBox(mid)) return [];
  const name = cartoLabel({ address: String(c.address).split(',')[0], muni: '' }).replace(/,\s*$/, '');
  return [{ ...mid, label: `${name} (sin número), ${c.muni}`, town: c.muni, source: 'cartociudad', noNumber: true }];
}

let lastNominatim = 0;
async function nominatim(q) {
  const wait = lastNominatim + 1100 - Date.now(); // máx. 1 petición/s según su política de uso
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastNominatim = Date.now();
  const res = await get(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=es&bounded=1` +
    `&viewbox=${BOX.minLon},${BOX.maxLat},${BOX.maxLon},${BOX.minLat}&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'es' } });
  if (!res.ok) throw new Error(`OpenStreetMap ${res.status}`);
  const data = await res.json();
  return data.map((r) => ({ lat: +r.lat, lon: +r.lon, label: cleanLabel(r.display_name).split(', ').slice(0, 4).join(', '), source: 'osm' }));
}

/**
 * Devuelve candidatos [{lat, lon, label, source, otherTown, doubt}] del más fiable al menos.
 * kind 'address' (por defecto): ICGC → CartoCiudad → OpenStreetMap. kind 'name': un local por su nombre (OpenStreetMap).
 * otherTown: no está en la población escrita. otherNumber: otro portal. doubt: otra población, calle o número; hay que revisarlo.
 */
// Números de portal de una dirección («6-8» → [6, 8]), sin el código postal.
const numbersOf = (s) => (String(s).match(/\b\d{1,4}\b(?:\s*-\s*\d{1,4}\b)?/g) || []).map((n) => n.split('-').map((x) => +x));
/** ¿El resultado es el portal buscado? Un buscador puede dar la calle buena con otro número (la otra acera, otra punta). */
export function sameNumber(query, label) {
  const want = numbersOf(String(query).split(',').slice(0, -1).join(',') || query);
  const got = numbersOf(label);
  if (!want.length || !got.length) return true;
  const inRange = (n, [a, b = a]) => n >= Math.min(a, b) && n <= Math.max(a, b);
  return want.some((w) => got.some((g) => w.some((n) => inRange(n, g)) || g.some((n) => inRange(n, w))));
}

export async function geocode(query, { kind = 'address' } = {}) {
  const raw = String(query || '').trim();
  if (!raw) return [];
  const direct = coordsFromText(raw);
  if (direct) return [{ ...direct, label: `${direct.lat.toFixed(5)}, ${direct.lon.toFixed(5)}`, source: 'coords', otherTown: false, doubt: false }];

  const want = wantedTown(normalizeAddress(raw));
  const words = kind === 'name' ? [] : streetWords(normalizeAddress(raw));
  const mark = (list) => list.map((c) => {
    const otherTown = !sameTown(want, c.town || c.label);
    const otherNumber = kind !== 'name' && !sameNumber(normalizeAddress(raw), c.label);
    return { ...c, otherTown, otherNumber, doubt: otherTown || otherNumber || !sameStreet(words, c.label) };
  });
  if (kind === 'name') return mark(await nominatim(raw));

  const q = normalizeAddress(raw);
  const tried = [];
  for (const provider of [() => icgc(q, !want), () => cartociudad(q), () => nominatim(raw), () => cartoStreet(q, want)]) {
    let list;
    try { list = mark(await provider()); } catch { continue; }
    if (list.some((c) => !c.doubt)) return [...list.filter((c) => !c.doubt), ...list.filter((c) => c.doubt), ...tried].slice(0, 5);
    tried.push(...list);
  }
  return tried.slice(0, 5);
}

// ---------- Tiempos de viaje ----------

// ORS da tiempos de carretera vacía. Corrección orientativa para el área de Barcelona.
export function trafficFactor(date) {
  const h = date.getHours() + date.getMinutes() / 60;
  const weekend = date.getDay() === 0 || date.getDay() === 6;
  if (weekend) return 1.1;
  if (h >= 7 && h < 9.75) return 1.45;
  if (h >= 9.75 && h < 13) return 1.2;
  if (h >= 13 && h < 16) return 1.15;
  if (h >= 16 && h < 20) return 1.4;
  return 1.1;
}

// Sin servicio de rutas: estimación prudente, 1,4× la línea recta a 25 km/h + 3 min de aparcar.
export function estimate(a, b) {
  return (haversineKm(a, b) * 1.4 / 25) * 60 + 3;
}

const ORS_MAX_CELLS = 3500;
const TOMTOM_MAX_POINTS = 150;

// Consultas hechas por este móvil, para enseñarlas en Ajustes.
let usageHook = () => {};
export function onRouteUsage(fn) { usageHook = typeof fn === 'function' ? fn : () => {}; }

const pointKey = (p) => `${Number(p.lon).toFixed(6)},${Number(p.lat).toFixed(6)}`;

async function orsRequest(origins, destinations, key) {
  const points = [], indexes = new Map();
  const index = (p) => {
    const k = pointKey(p);
    if (!indexes.has(k)) { indexes.set(k, points.length); points.push([+Number(p.lon).toFixed(6), +Number(p.lat).toFixed(6)]); }
    return indexes.get(k);
  };
  const sources = origins.map(index), dests = destinations.map(index);
  const res = await get('https://api.heigit.org/openrouteservice/v2/matrix/driving-car', {
    method: 'POST', headers: { Authorization: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ locations: points, sources, destinations: dests, metrics: ['duration', 'distance'], units: 'km' }),
  }, 20000);
  if (res.status === 401 || res.status === 403) throw new Error('La clave de openrouteservice no es válida o se ha gastado la cuota de hoy');
  if (res.status === 429) throw new Error('Demasiadas consultas seguidas a openrouteservice: espera un minuto');
  if (!res.ok) throw new Error(`openrouteservice ${res.status}`);
  usageHook({ matrix: 1 });
  return res.json();
}

async function orsChunk(origins, destinations, requested, key) {
  const data = await orsRequest(origins, destinations, key);
  const out = [];
  const originIndex = new Map(origins.map((_, i) => [i, i]));
  const destIndex = new Map(destinations.map((_, j) => [j, j]));
  for (const [i, j] of requested) {
    const oi = originIndex.get(i), dj = destIndex.get(j);
    const seconds = data.durations?.[oi]?.[dj], km = data.distances?.[oi]?.[dj];
    if (seconds == null) continue;
    out.push({ i, j, min: seconds / 60, km: km ?? haversineKm(origins[oi], destinations[dj]) });
  }
  return out;
}

function splitOrs(origins, destinations, cells) {
  if (origins.length * destinations.length <= ORS_MAX_CELLS) return [[origins, destinations, cells]];
  if (origins.length > 1) {
    const mid = Math.ceil(origins.length / 2), left = new Set(origins.slice(0, mid));
    return [
      ...splitOrs(origins.slice(0, mid), destinations, cells.filter(([i]) => left.has(i))),
      ...splitOrs(origins.slice(mid), destinations, cells.filter(([i]) => !left.has(i))),
    ];
  }
  const mid = ORS_MAX_CELLS;
  const out = [];
  for (let k = 0; k < destinations.length; k += mid) {
    const ds = destinations.slice(k, k + mid), set = new Set(ds);
    out.push([origins, ds, cells.filter(([, j]) => set.has(j))]);
  }
  return out;
}

/**
 * Minutos por kilómetro en línea recta según lo que el servicio acaba de decir: con eso se estiman los pares que no
 * se han pedido. Mediana, para que un par raro (un puente, una salida de ronda) no lo tuerza.
 */
export function calibrate(samples) {
  const r = samples.filter((x) => x.km > 0.3 && x.min > 0).map((x) => x.min / x.km).sort((a, b) => a - b);
  if (r.length < 3) return null;
  return Math.min(8, Math.max(1.2, r[Math.floor(r.length / 2)]));
}

/** Estimación de un par sin consulta: la línea recta a los minutos/km de esa ruta, o la prudente de siempre. */
export function guess(a, b, perKm) {
  if (sameSpot(a, b)) return 0;
  return perKm ? Math.max(1.5, haversineKm(a, b) * perKm) : estimate(a, b);
}

/**
 * Tiempos sin tráfico de ORS para los pares pedidos. `cells` es la lista de pares [i, j] (índices de
 * `origins` y `destinations`); sin ella se piden todos.
 * Devuelve [{ i, j, min, km }] con los minutos de carretera vacía (sin el factor de la hora: así valen todo
 * el día y el factor se pone al usarlos).
 */
export async function orsMatrix(origins, destinations, { key, cells = null } = {}) {
  if (!key) throw new Error('Falta la clave de openrouteservice');
  const wanted = cells || origins.flatMap((_, i) => destinations.map((__, j) => [i, j]));
  const filtered = wanted.filter(([i, j]) => origins[i] && destinations[j] && !sameSpot(origins[i], destinations[j]));
  if (!filtered.length) return [];
  const os = [...new Set(filtered.map(([i]) => i))], ds = [...new Set(filtered.map(([, j]) => j))];
  const chunks = splitOrs(os, ds, filtered);
  const out = [];
  for (const [oi, dj, chunkCells] of chunks) {
    const got = await orsChunk(oi.map((i) => origins[i]), dj.map((j) => destinations[j]), chunkCells.map(([i, j]) => [oi.indexOf(i), dj.indexOf(j)]), key);
    for (const x of got) {
      const i = oi[x.i], j = dj[x.j];
      out.push({ i, j, min: x.min, km: x.km });
    }
  }
  return out;
}

// Devuelve { minutes[o][d], km[o][d], source }: todos con todos. Sin clave, estimación.
export async function travelMatrix(origins, destinations, { orsKey, departAt } = {}) {
  const depart = departAt instanceof Date ? departAt : new Date();
  if (orsKey) {
    try {
      const got = await orsMatrix(origins, destinations, { key: orsKey });
      const mx = estimateMatrix(origins, destinations, depart);
      const f = trafficFactor(depart);
      for (const x of got) { mx.minutes[x.i][x.j] = x.min * f; mx.km[x.i][x.j] = x.km; }
      return { ...mx, source: 'ors' };
    } catch (e) {
      return { ...estimateMatrix(origins, destinations, depart), warning: netWarning(e) };
    }
  }
  return estimateMatrix(origins, destinations, depart);
}

export const netWarning = (e) => (e?.name === 'TimeoutError' || e?.name === 'TypeError' ? 'Sin conexión con el servicio de rutas' : e?.message || 'El servicio de rutas no ha respondido');

function estimateMatrix(origins, destinations, depart) {
  return {
    minutes: origins.map((a) => destinations.map((b) => (sameSpot(a, b) ? 0 : estimate(a, b) * trafficFactor(depart)))),
    km: origins.map((a) => destinations.map((b) => haversineKm(a, b) * 1.4)),
    source: 'estimate',
  };
}

export function sameSpot(a, b) {
  return Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lon - b.lon) < 1e-5;
}

/**
 * Tiempos con tráfico de TomTom para una ruta ya ordenada: points = [salida, parada1, ..., (almacén)].
 * Una consulta por hasta 150 puntos. Devuelve los minutos de cada tramo, o null si no se pudo.
 * live: tráfico de ahora (al salir y en ruta); si no, el previsto para departAt.
 * Una clave mala o sin permiso lanza el error (hay que decírselo a alguien); lo demás devuelve null.
 */
export async function trafficLegs(points, { key, departAt, live }) {
  if (!key || points.length < 2) return null;
  const step = TOMTOM_MAX_POINTS - 1;
  const chunks = [];
  for (let k = 0; k < points.length - 1; k += step) chunks.push(points.slice(k, k + step + 1));
  const when = live || !(departAt instanceof Date && departAt.getTime() > Date.now() + 60000) ? 'now' : localIso(departAt);
  const legs = [];
  for (const pts of chunks) {
    const path = pts.map((p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`).join(':');
    const url = `https://api.tomtom.com/routing/1/calculateRoute/${path}/json?key=${encodeURIComponent(key)}&traffic=true&departAt=${encodeURIComponent(when)}&routeType=fastest&travelMode=car&routeRepresentation=summaryOnly`;
    const res = await get(url, {}, 15000);
    if (res.status === 401 || res.status === 403) throw new Error('La clave de TomTom no es válida o se ha gastado la cuota del mes');
    if (!res.ok) return null;
    const data = await res.json();
    usageHook({ routes: 1 });
    const ls = data?.routes?.[0]?.legs;
    if (!Array.isArray(ls) || ls.length !== pts.length - 1) return null;
    for (const l of ls) {
      const seconds = l.summary?.travelTimeInSeconds;
      if (seconds == null) return null;
      legs.push(seconds / 60);
    }
  }
  return legs.length === points.length - 1 ? legs : null;
}

function localIso(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`;
}

// ---------- Navegación ----------

// En Android el enlace de siempre (https://waze.com/ul…) se queda en el navegador aunque Waze esté
// instalado: abre la página de Waze y hay que tocar «abrir la app». Pasa en la APK y en Chrome, porque
// Android solo salta a la app si la web está verificada para ella, y la de Waze no siempre lo está.
// Con intent:// el enlace va derecho a la app.
// El de Waze va sin web de recambio (browser_fallback_url) a propósito: con ella, Edge abre la web de Waze
// aunque la app esté instalada (comprobado en un móvil con Edge 159; Chrome sí abre la app). La APK usa el
// navegador que cada uno tenga por defecto, así que ahí también pasa. A quien no la tenga instalada,
// Android le abre su ficha de Google Play.
// Aun así, Edge pregunta «¿Abrir Waze?» en cada parada, y no deja recordarlo. Con el mismo punto en formato
// geo: no pregunta, y Waze arranca la ruta igual. Solo para Edge: en los demás, el enlace que documenta Waze.
// (google.navigation: también lo entiende Waze, pero Edge pregunta.)
// A Maps no le pasa, y conserva la web de recambio.
// En iPhone y en el ordenador no hace falta y se deja el enlace normal.
const ANDROID_NAV_APPS = [
  { url: /^https:\/\/waze\.com\//, pkg: 'com.waze', webFallback: false },
  { url: /^https:\/\/www\.google\.com\/maps\//, pkg: 'com.google.android.apps.maps', webFallback: true },
];

const isAndroidUA = () => { try { return /Android/i.test(navigator.userAgent || ''); } catch { return false; } };
const isEdgeAndroidUA = () => isAndroidUA() && /\bEdgA\//.test(navigator.userAgent);

/** El mismo enlace, pero dirigido a la app de navegación cuando el móvil es Android. */
export function appLink(url) {
  if (!isAndroidUA()) return url;
  const nav = ANDROID_NAV_APPS.find((x) => x.url.test(url));
  if (!nav) return url;
  // La web de recambio va codificada: lleva & y =, que aquí separarían los campos del intent.
  const fallback = nav.webFallback ? `S.browser_fallback_url=${encodeURIComponent(url)};` : '';
  return `intent://${url.replace(/^https:\/\//, '')}#Intent;scheme=https;package=${nav.pkg};${fallback}end`;
}

export function navUrl(app, p) {
  p = { lat: Number(p.lat), lon: Number(p.lon) };
  if (app === 'gmaps') return appLink(`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=driving&dir_action=navigate`);
  if (isEdgeAndroidUA()) return `intent:${p.lat},${p.lon}?q=${p.lat},${p.lon}#Intent;scheme=geo;package=com.waze;end`;
  return appLink(`https://waze.com/ul?ll=${p.lat},${p.lon}&navigate=yes`);
}

export async function currentPosition(timeout = 8000) {
  const native = await nativePosition(timeout);
  if (native !== undefined) return native;
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout, maximumAge: 60000 },
    );
  });
}
