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

const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();

const ROAD_TYPES = [
  ['Carrer', 'calle|cl|cr|c/|c'], ['Avinguda', 'avenida|avgda|avda|av'],
  ['Passeig', 'paseo|pseo|pso|pg|p\\.?[º°]'], ['Plaça', 'plaza|plza|pza|pça|pl'],
  ['Rambla', 'rbla'], ['Ronda', 'rda'], ['Carretera', 'ctra|crta'],
  ['Travessera', 'travesera|travesía|trav'], ['Passatge', 'pasaje|ptge|psje|pje'],
  ['Camí', 'camino|cami|cno'], ['Baixada', 'bajada|bda'], ['Carreró', 'callejón|carrero'],
  ['Polígon industrial', 'pol[ií]gono(?: industrial)?|pol\\.?\\s*ind'], ['Placeta', 'plazoleta'],
].map(([name, aliases]) => [name, new RegExp('^(?:' + aliases + '|' + name + ')(?:\\.\\s*|\\s+|$|(?<=/))', 'iu')]);

function roadType(s) {
  if (/^C[ -]\d/i.test(s)) return null;
  return ROAD_TYPES.find(([, re]) => re.test(s));
}

// La primera forma castellana de cada grupo sirve también para probar el nombre en el callejero.
const WORD_PAIRS = [
  ['Sant', 'San'], ['Josep', 'José'], ['Joan', 'Juan'], ['Jaume', 'Jaime'], ['Vicenç', 'Vicente'],
  ['Pere', 'Pedro'], ['Pau', 'Paz'], ['Pau', 'Pablo'], ['Antoni', 'Antonio'], ['Francesc', 'Francisco'], ['Andreu', 'Andrés'],
  ['Esteve', 'Esteban'], ['Llorenç', 'Lorenzo'], ['Jordi', 'Jorge'], ['Adrià', 'Adrián'], ['Quirze', 'Quirico'],
  ['Boi', 'Baudilio'], ['Genís', 'Ginés'], ['Hilari', 'Hilario'], ['Miquel', 'Miguel'], ['Lluís', 'Luis'],
  ['Carles', 'Carlos'], ['Nou', 'Nuevo'], ['Nova', 'Nueva'], ['Major', 'Mayor'], ['Església', 'Iglesia'],
  ['Creu', 'Cruz'], ['Mestre', 'Maestro'], ['Doctor', 'Dr'], ['Catalunya', 'Cataluña'], ['Espanya', 'España'],
  ['Indústria', 'Industria'], ['Estació', 'Estación'], ['Constitució', 'Constitución'], ['Independència', 'Independencia'],
  ['Rei', 'Rey'], ['Vilafranca', 'Villafranca'], ['Vilanova', 'Villanueva'], ['Geltrú', 'Geltrú'],
  ['Vallès', 'Vallés'], ['Penedès', 'Panadés', 'Penedés'], ['Besòs', 'Besós'], ['Llavaneres', 'Llavaneras'],
  ['Ribes', 'Ribas'], ['Faust', 'Fausto'], ['Aragó', 'Aragón'], ['Saragossa', 'Zaragoza'], ['Setembre', 'Septiembre'],
  ['Girona', 'Gerona'], ['Lleida', 'Lérida'], ['Terrassa', 'Tarrasa'], ['Cerdanyola', 'Sardañola'],
  ['Montcada', 'Moncada'], ['Vilassar', 'Vilasar'], ['Esplugues', 'Esplugas'], ['Romà', 'Román'], ['i', 'y'],
  // Calles de Barcelona y alrededores que en catalán no se parecen lo bastante.
  ['Consell', 'Consejo'], ['Cent', 'Ciento', 'Cien'], ['Paral·lel', 'Paralelo', 'Paralel', 'Parallel'], ['Coberta', 'Cubierta'],
  ['Rosselló', 'Rosellón'], ['Sardenya', 'Cerdeña'], ['Llúria', 'Lauria'], ['Enric', 'Enrique'], ['Comte', 'Conde'],
  ['Urgell', 'Urgel'], ['Almogàvers', 'Almogávares'], ['Guipúscoa', 'Guipúzcoa'], ['Universitat', 'Universidad'],
  ['Ferran', 'Fernando'], ['Abat', 'Abad'], ['Maig', 'Mayo'], ['Mossèn', 'Mosén'], ['Jacint', 'Cinto'], ['Jacint', 'Jacinto'],
  ['Verge', 'Virgen'], ['Caterina', 'Catalina'], ['Catòlics', 'Católicos'], ['Vila', 'Villa'], ['Escola', 'Escuela'], ['Escoles', 'Escuelas'], ['Font', 'Fuente'],
  ['Molí', 'Molino'], ['Pont', 'Puente'], ['Porta', 'Puerta'], ['Port', 'Puerto'], ['Platja', 'Playa'], ['Bosc', 'Bosque'],
  ['Pi', 'Pino'], ['Pins', 'Pinos'], ['Castell', 'Castillo'], ['Ajuntament', 'Ayuntamiento'], ['Mercat', 'Mercado'],
  ['Llibertat', 'Libertad'], ['Nord', 'Norte'], ['Sud', 'Sur'], ['Cristòfol', 'Cristóbal'], ['Bartomeu', 'Bartolomé'],
  ['Ignasi', 'Ignacio'], ['Marc', 'Marcos'], ['Lluc', 'Lucas'], ['Bisbe', 'Obispo'], ['Reis', 'Reyes'], ['Duc', 'Duque'],
  ['Illa', 'Isla'], ['Riu', 'Río'], ['Horta', 'Huerta'], ['Vell', 'Viejo'], ['Vella', 'Vieja'], ['Eloi', 'Eloy'],
  // Nombres de calle frecuentes en la zona, según OpenStreetMap.
  ['Just', 'Justo'], ['Pelai', 'Pelayo'], ['Frederic', 'Federico'], ['Benet', 'Benito'], ['Guillem', 'Guillermo'],
  ['Canonge', 'Canónigo'], ['Roc', 'Roque'], ['Alexandre', 'Alejandro'], ['Lleó', 'León'], ['Remei', 'Remedio'],
  ['Trinitat', 'Trinidad'], ['Xavier', 'Javier'], ['Gaietà', 'Cayetano'], ['Pius', 'Pío'], ['Neus', 'Nieves'],
  ['Climent', 'Clemente'], ['Príncep', 'Príncipe'], ['Rossend', 'Rosendo'], ['Elionor', 'Leonor'], ['Mercè', 'Mercedes'],
  ['Lluïsa', 'Luisa'], ['Domènec', 'Domingo'], ['Oleguer', 'Olegario'], ['Sadurní', 'Saturnino'], ['Bernat', 'Bernardo'],
  ['Pompeu', 'Pompeyo'], ['Roser', 'Rosario'], ['Assumpció', 'Asunción'], ['Helena', 'Elena'], ['Llúcia', 'Lucía'],
  ['Anna', 'Ana'], ['Agnès', 'Inés'], ['Martí', 'Martín'], ['Comtessa', 'Condesa'], ['Cavaller', 'Caballero'],
  ['Germà', 'Hermano'], ['Germans', 'Hermanos'], ['Germanes', 'Hermanas'], ['Mare', 'Madre'], ['Pare', 'Padre'],
  ['Déu', 'Dios'], ['Metge', 'Médico'], ['Enginyer', 'Ingeniero'], ['Mestra', 'Maestra'], ['Teixidor', 'Tejedor'],
  ['Teixidors', 'Tejedores'], ['Vinya', 'Viña'], ['Vinyes', 'Viñas'], ['Racó', 'Rincón'], ['Forn', 'Horno'],
  ['Cementiri', 'Cementerio'], ['Cova', 'Cueva'], ['Ebre', 'Ebro'], ['Muntanya', 'Montaña'], ['Pedra', 'Piedra'],
  ['Camp', 'Campo'], ['Hort', 'Huerto'], ['Horts', 'Huertos'], ['Pou', 'Pozo'], ['Pati', 'Patio'], ['Aigua', 'Agua'],
  ['Aigües', 'Aguas'], ['Fonts', 'Fuentes'], ['Llevant', 'Levante'], ['Est', 'Este'], ['Gener', 'Enero'], ['Març', 'Marzo'],
  ['Juny', 'Junio'], ['Desembre', 'Diciembre'], ['Vent', 'Viento'], ['Vents', 'Vientos'], ['Lluna', 'Luna'],
  ['Llum', 'Luz'], ['Migdia', 'Mediodía'], ['Oms', 'Olmos'], ['Roure', 'Roble'], ['Roures', 'Robles'], ['Alzina', 'Encina'],
  ['Alzines', 'Encinas'], ['Olivera', 'Olivo'], ['Oliveres', 'Olivos'], ['Ametller', 'Almendro'],
  ['Ametllers', 'Almendros'], ['Castanyer', 'Castaño'], ['Castanyers', 'Castaños'], ['Garrofer', 'Algarrobo'],
  ['Garrofers', 'Algarrobos'], ['Taronger', 'Naranjo'], ['Tarongers', 'Naranjos'], ['Cirerer', 'Cerezo'],
  ['Cirerers', 'Cerezos'], ['Xiprer', 'Ciprés'], ['Xiprers', 'Cipreses'], ['Figuera', 'Higuera'], ['Ocells', 'Pájaros'],
  ['Rossinyol', 'Ruiseñor'], ['Oreneta', 'Golondrina'], ['Orenetes', 'Golondrinas'], ['Cavall', 'Caballo'],
  ['Illes', 'Islas'], ['Monestir', 'Monasterio'], ['Castells', 'Castillos'], ['Generalitat', 'Generalidad'],
  ['Treball', 'Trabajo'], ['Escorxador', 'Matadero'], ['Drassanes', 'Atarazanas'], ['Far', 'Faro'], ['Rellotge', 'Reloj'],
  ['Safareig', 'Lavadero'], ['Safareigs', 'Lavaderos'], ['Jocs', 'Juegos'], ['Esport', 'Deporte'], ['Esports', 'Deportes'],
  ['Joventut', 'Juventud'], ['Ciutat', 'Ciudad'], ['Poble', 'Pueblo'], ['Nostra', 'Nuestra'], ['Senyora', 'Señora'], ['Reial', 'Real'],
  ['Llarga', 'Larga'], ['Xica', 'Chica'], ['Antic', 'Antiguo'], ['Baix', 'Bajo'], ['Mig', 'Medio'], ['Ferro', 'Hierro'],
  ['Conca', 'Cuenca'], ['Osca', 'Huesca'], ['Terol', 'Teruel'], ['Alacant', 'Alicante'], ['Eivissa', 'Ibiza'],
  ['Biscaia', 'Vizcaya'], ['Anglaterra', 'Inglaterra'], ['Xile', 'Chile'], ['Equador', 'Ecuador'], ['Vic', 'Vich'],
];
const TO_CA = new Map(), TO_ES = new Map();
for (const [ca, es, ...others] of WORD_PAIRS) {
  for (const word of [ca, es, ...others]) {
    TO_CA.set(fold(word), ca);
    TO_ES.set(fold(word), es);
  }
}

function translate(s, dict) {
  const name = dict === TO_CA ? s.replace(/\bde los\b/gi, 'dels').replace(/\bde las\b/gi, 'de les')
    : s.replace(/\bdels\b/gi, 'de los').replace(/\bde les\b/gi, 'de las');
  return name.replace(/\p{L}+/gu, (word) => dict.get(fold(word)) ?? word);
}
// En L'Hospitalet, el callejero la llama «Avinguda Granvia de l'Hospitalet».
const canonical = (s) => fold(translate(s || '', TO_CA)).replace(/\bgranvia(?: de l hospitalet)?\b/, 'gran via')
  // «Virgen de Montserrat» es «Mare de Déu de Montserrat».
  .replace(/\b(?:mare de deu|nostra senyora)\b/, 'verge');
const townKey = (s) => canonical(s).replace(/^(?:l|el|la|els|les) /, '');

const TOWN_ES_CA = new Map();
// Se conserva la forma corta cuando puede corresponder a más de un municipio.
for (const [town, ...aliases] of [
  ['Sant Joan Despí'], ['Cornellà de Llobregat', 'Cornellà'], ["L'Hospitalet de Llobregat", 'Hospitalet'],
  ['Sant Feliu de Llobregat', 'San Feliu'], ['Esplugues de Llobregat', 'Esplugas'], ['El Prat de Llobregat', 'Prat'],
  ['Sant Boi de Llobregat', 'Sant Boi'], ['Molins de Rei', 'Molins'], ['Gavà'], ['Sant Just Desvern', 'San Just'],
  ['Sant Vicenç dels Horts'], ['Castelldefels'], ['Viladecans'], ['Santa Coloma de Cervelló'], ['Pallejà'],
  ['Badalona'], ['Barcelona'], ['Sant Cugat del Vallès'], ['Sant Celoni'], ['Vilafranca del Penedès'],
  ['Sant Adrià de Besòs'], ['Sant Andreu de la Barca'], ['Sant Andreu de Llavaneres'], ['Vilanova i la Geltrú', 'Villanueva y Geltrú'],
  ['Sant Quirze del Vallès'], ['Sant Fost de Campsentelles', 'San Fausto', 'Sant Faust de Campsentelles'],
  ['Sant Pere de Ribes'], ["Sant Sadurní d'Anoia", 'San Sadurní'], ['Terrassa'], ['Cerdanyola del Vallès', 'Sardañola'],
  ['Montcada i Reixac', 'Moncada'], ['Mollet del Vallès', 'Mollet'], ['Granollers'], ['El Masnou'], ['Premià'],
  ['Vilassar'], ['Rubí'], ['Ripollet'], ['Barberà del Vallès', 'Barberá'], ['Santa Perpètua de Mogoda', 'Santa Perpetua'],
  ['Parets del Vallès', 'Parets'], ['Martorell'], ['Olesa de Montserrat', 'Olesa'], ['Esparreguera', 'Esparraguera'],
  ['Abrera'], ['Girona'], ['Lleida'], ['Premià de Mar'], ['Premià de Dalt'], ['Vilassar de Mar'], ['Vilassar de Dalt'],
]) {
  for (const name of [town, ...aliases]) TOWN_ES_CA.set(townKey(name), town);
}

// Lo que es del local y no del portal: los buscadores no lo entienden y no devuelven nada.
const LOCAL_WORDS = String.raw`(?:local|loc|lc|bajos|baix(?:os)?|bjos?|bjs|bxs?|tienda|tda|botiga|ent|pral|pta|planta|piso|pis|escalera|escala|esc|naves?|nau|blo(?:c|que)|blq|edifici?o?|edif|interior|int|porta|puerta)\.?`;
// «…, 364, 5a planta» o «…, 89, 2a»: un ordinal suelto también es el piso.
const LOCAL_PART = new RegExp(String.raw`^\s*(?:${LOCAL_WORDS}(?![\p{L}])|\d{1,2}\s*(?:[ºª°]|(?:er|a|r|n|t|è)(?![\p{L}\p{N}])))`, 'iu');
// También entre guiones o paréntesis: «14 -NAVE CAN CASTELLS-», «7 (LOCAL 2)».
const LOCAL_TAIL = new RegExp(String.raw`(\b\d+\s*[a-z]?)(?:\s+|\s*[-–(]\s*)${LOCAL_WORDS}(?![\p{L}]).*$`, 'iu');
// «93 1°4a», «268 bis 4º1ª»: el ordinal es el piso, pero el portal (con bis/ter) se conserva.
const ORDINAL_TAIL = /(\b\d+(?:-\d+)?[a-z]?(?:\s+(?:bis|ter)\b)?)\s+\d+[ºª°].*$/i;
// «C.C.GRAN VIA- GRAN VIA, 75» o «CENTRO COMERCIAL X, CALLE…»: el nombre del centro comercial delante de la calle.
// Solo «C.C.» suelto: «C. Cartagena, 157» es una calle, no un centro comercial.
const MALL = /^\s*(?:c\.\s?c(?:\.|(?![\p{L}\p{N}]))|centro comercial|centre comercial)\s*[^,-]*(?:-\s*|,\s*(?=[^,]*,))/iu;
// «S/N», «s/nº», «sin número»: no hay portal que buscar y el callejero no entiende las siglas.
const NO_NUMBER = /(^|[\s,])(?:s\s*[/.]\s*n(?:[uú]m(?:ero)?)?[.ºª°]*|sn|s[ie]n(?:se)?\s+n[uú]m(?:ero)?\.?)(?![\p{L}\p{N}])/giu;
// Dos calles en la misma dirección («28/c. Terrassa, 47», «49 i pg. Lluïsa, 62»): manda la primera. La población va al final.
const ROAD_WORD = String.raw`(?:c|cl|calle|carrer|av|avda|avinguda|avenida|pg|passeig|paseo|pl|pla[çz]a|rbla|rambla|rda|ronda|ctra|carretera|ptge|passatge|cam[ií])`;
const SECOND_STREET = new RegExp(String.raw`(?:\s*/\s*${ROAD_WORD}(?:\.|\s|/)|(?<=\d[a-z]?)\s+[iy]\s+(?:${ROAD_WORD}(?:\.|\s|/)|\p{L}[^,\d]*,?\s*\d)).*?(?=,[^,\d]*$|$)`, 'iu');
// «268 BIS», «12 TER», «5 DUP»: el bis es parte del portal, no de la calle, y el callejero casi nunca lo tiene.
// Con el sufijo, ICGC se va a otra población (busca «Provença 268 bis» y devuelve «Provença 2 bis, Montcada»)
// y CartoCiudad devuelve los portales de al lado (267, 269), así que la parada se queda sin ubicar. Se busca el
// portal sin el sufijo: es la misma puerta o la de al lado, a unos metros, y para ir a repartir da igual.
const PORTAL_SUFFIX = /(\d)\s*(?:bis|ter|quater|dup(?:licado|do)?|dpdo)\b\.?/gi;

// Calles que solo con su nombre corto el buscador confunde con otra, por población.
const STREET_ALIAS = {
  "L'Hospitalet de Llobregat": [[/^\s*gran\s+via\b/i, 'Avinguda de la Gran Via']],
  Barcelona: [[/^\s*(?:(?:carrer|avinguda)\s+)?gran\s+v[ií]a(?=\s*(?:\d|$))/i, 'Gran Via de les Corts Catalanes'],
    [/^\s*(?:carrer\s+)?ma[yj]or\s+de\s+gr[aà]cia\b/i, 'Carrer Gran de Gràcia']],
};
const DISTRICTS = new Set(['ciutat vella', 'eixample', 'sants montjuic', 'les corts', 'sarria sant gervasi', 'gracia',
  'horta guinardo', 'nou barris', 'sant andreu', 'sant marti']);

// Abreviaturas que el callejero no entiende: «Sant Antoni M. Claret», «Sta. Eulàlia», «Mn. Cinto».
const SHORT_WORDS = [[/(?<=[\s.]|^)sta\.?\s*(?=\p{L})/giu, 'Santa '], [/(?<=[\s.]|^)st\.\s*(?=\p{L})/giu, 'Sant '],
  [/(?<=[\s.]|^)ntra\.?\s*sra\.?\s*(?=\p{L})/giu, 'Nuestra Señora '], [/(?<=[\s.]|^)m\.?ª\.?\s*(?=\p{L})/giu, 'Maria '],
  [/(?<=[\s.])(?:hnos|germ)\.\s*(?=\p{L})/giu, 'Germans '],
  [/(?<=\s)mn\.?\s*(?=\p{L})/giu, 'Mossèn '], [/(?<=\s)(?:gral|gnral)\.?\s*(?=\p{L})/giu, 'General '],
  [/(?<=\s)(?:antoni|antonio)\s+m[.ªa]*\s+(?=claret)/giu, 'Antoni Maria ']];

const POSTCODE = /\b\d{5}\b/;
const HOUSE_END = /(?:^|[\s,])(\d{1,4}(?:\s*-\s*\d{1,4})?(?:\s*[a-z]|\s+(?:bis|ter))?)$/i;

function parseAddress(q) {
  let s = String(q || '').trim().replace(/\s+/g, ' ').replace(MALL, '');
  const postalCode = s.match(POSTCODE)?.[0];
  s = s.replace(POSTCODE, '').replace(/\([^)]*\)(?=\s*,)/g, ' ').replace(NO_NUMBER, '$1').replace(SECOND_STREET, '')
    .replace(/(\d)\s*-\s*([a-z])(?![\p{L}\p{N}])/giu, '$1 $2').replace(/^\s*p\.\s*(?=[^\P{L}ºª])/iu, '').replace(/\s+/g, ' ').trim();
  for (const [re, word] of SHORT_WORDS) s = s.replace(re, word);
  // «2-4-6» son varios portales seguidos: cuentan el primero y el último.
  s = s.replace(/\b(\d{1,4})(?:-\d{1,4})+-(\d{1,4})\b/g, '$1-$2');
  // «c. Via Augusta»: el tipo de vía ya va en el nombre.
  s = s.replace(/^\s*(?:c\.|c\/|cl\.?|calle|carrer)\s*(?=v[ií]a\s+\p{L})/iu, '');
  const type = roadType(s);
  if (type && !s.toLowerCase().startsWith(type[0].toLowerCase() + ' ')) s = s.replace(type[1], type[0] + ' ');
  // Los tramos de la Rambla comparten una sola numeración en el callejero.
  s = s.replace(/^(?:la\s+)?rambla\s+(?:de\s+les\s+|de\s+la\s+|dels?\s+|de\s+)?(?:canaletes|estudis|sant\s+josep|caputxins|santa\s+m[oò]nica|flors)\b/i, 'La Rambla');
  s = s.replace(/ de las /gi, ' de les ').replace(/ de los /gi, ' dels ').replace(/(?<![\p{L}\p{N}])n(?:[º°]\.?|o\.?|[uú]m(?:ero)?\.?)\s*(?=\d)/giu, '');
  const parts = s.split(',').map(p => p.trim()).filter(Boolean)
    .filter((p, i, all) => !i || (!LOCAL_PART.test(p) && (i === all.length - 1 || !DISTRICTS.has(fold(p)))))
    .map(p => {
      const portal = p.replace(ORDINAL_TAIL, '$1');
      return (portal === p ? p.replace(PORTAL_SUFFIX, '$1') : portal).replace(LOCAL_TAIL, '$1').trim();
    });
  const last = parts.at(-1) || '';
  // El portal separa calle y población cuando el conductor omite la coma.
  const tail = last.match(/^(.*?\b\d{1,4}(?:-\d{1,4})?[a-z]?)\s+([\p{L}][\p{L} .’'-]*)$/iu);
  if (tail && tail[2].length > 1 && !/^(?:bis|ter|esquina|cantonada|de|del|dels)\b/i.test(tail[2]) && !LOCAL_PART.test(tail[2])) {
    parts.splice(-1, 1, tail[1], tail[2]);
  }
  let town = '', writtenTown = '';
  if (parts.length > 1 && /^\.*\s*\p{L}[\p{L} .'’·-]*$/u.test(parts.at(-1)) && !/^(?:bis|ter|esquina|cantonada)\b/i.test(parts.at(-1))) {
    writtenTown = parts.pop().replace(/^\.+\s*/, '').trim();
    const official = TOWN_ES_CA.get(townKey(writtenTown));
    town = official || writtenTown;
    // Si ya viene el nombre oficial completo, se puede mandar tal como está.
    if (/\s/.test(town) && writtenTown.toLowerCase() === town.toLowerCase()) town = writtenTown;
    for (const [re, rep] of STREET_ALIAS[official] || []) parts[0] = parts[0].replace(re, rep);
  }
  const line = parts.join(', ');
  const address = line.replace(/\s+(?:esquina|cantonada)\b.*$/i, '').trim();
  const portal = /^C[ -]\d+$/i.test(address) ? null : address.match(HOUSE_END);
  const number = portal?.[1] || '';
  const street = (portal ? address.slice(0, portal.index) : address).replace(/[,\s]+$/, '');
  return { q: [...parts, town].filter(Boolean).join(', '), street, number, town, writtenTown, postalCode };
}

export function normalizeAddress(q) { return parseAddress(q).q; }

function sameTown(want, got) {
  const name = townKey(got), short = townKey(want);
  return !!short && (name === short || name.startsWith(short + ' '));
}

const STREET_STOP = new Set(['via', 'd', 'l', 'de', 'del', 'dels', 'la', 'les', 'las', 'el', 'els', 'los', 'i', 'sn', 'local', 'bloc', 'bajos', 'baixos',
  ...ROAD_TYPES.map(([name]) => fold(name))]);
export function streetWords(q) {
  const first = String(q).split(',')[0].trim();
  const name = first.replace(roadType(first)?.[1] || /^$/, '');
  const words = (s) => canonical(s).split(' ').filter(w => w && !/\d/.test(w) && !STREET_STOP.has(w) && !roadType(w));
  const before = words(name.replace(/\b\d{1,4}\b[\s\S]*$/, ''));
  return before.length ? before : words(name);
}
// Nombre en castellano frente al catalán del mapa: "aragon"/"arago", "corcega"/"corsega", "valencia"/"valencia".
function nearWord(w, l) {
  // «Caspe» es «Casp»; «Bruch», «Bruc»; «Barón», «Baró».
  const [short, long] = w.length < l.length ? [w, l] : [l, w];
  if (short.length === 4 && long.length === 5 && long.startsWith(short) && /[ehn]$/.test(long)) return true;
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
// «Primer de Maig» es «1 de Maig» y «Onze de Setembre», «11 de Setembre».
const NUMERALS = new Map(Object.entries({ primer: 1, primero: 1, dos: 2, tres: 3, quatre: 4, cuatro: 4, cinc: 5, cinco: 5, sis: 6, seis: 6,
  siete: 7, vuit: 8, ocho: 8, deu: 10, diez: 10, onze: 11, once: 11, dotze: 12, doce: 12, catorze: 14, catorce: 14, quinze: 15, quince: 15 }));
const withDigits = s => String(s).replace(/\p{L}+/gu, w => NUMERALS.get(fold(w)) ?? w);
function matchesStreet(a, b) {
  return sameWords(a, b) || (withDigits(a) !== a || withDigits(b) !== b) && sameWords(withDigits(a), withDigits(b));
}
function sameWords(written, found) {
  const words = streetWords(written), got = streetWords(found);
  if (!words.length || !got.length) {
    // «La Rambla» también figura como «Paseo La Rambla».
    const bare = s => townKey(s.replace(roadType(s)?.[1] || /^$/, '')) || townKey(s);
    return !!written && !!found && bare(written) === bare(found);
  }
  // Un número en el nombre distingue calles como «11 de Setembre» y «Setembre».
  if (String(written.match(/\d+/g)) !== String(found.match(/\d+/g))) return false;
  // Una palabra corriente está bien escrita: «Major» no es una errata de «Masor».
  const same = (w, x) => w === x || !COMMON.has(w) && nearWord(w, x);
  return words.every(w => got.some(x => same(w, x))) && got.every(x => words.some(w => same(w, x)));
}
// Palabras que llevan muchas calles: solas no dicen cuál es («Riera» no es «Riera Basté»).
const COMMON = new Set(('riera sant santa sants nou nova major mar esglesia estacio moli font creu torre castell camp sol can mas doctor mossen '
  + 'pare mare deu verge rei poligon industrial parc mercat escoles escola ajuntament pont prat pla bosc vall mont president mestre general '
  + 'nord sud est oest baix alt vell vella antic antiga maria josep joan jaume pere pau antoni francesc andreu jordi miquel lluis carles ramon marti').split(' '));
// Tratamientos que se escriben o no: «Doctor Dalmases» y «Dalmases».
const TITLES = new Set('doctor mossen mestre general president pare marques comte bisbe'.split(' '));
/** El nombre escrito es una parte del oficial («Dalmases» → «Ramon de Dalmases») o solo le sobra el tratamiento. */
function partOfName(written, found) {
  if (String(written.match(/\d+/g)) !== String(found.match(/\d+/g))) return false;
  const want = streetWords(written), got = streetWords(found);
  const left = want.filter(w => !got.includes(w));
  if (!want.some(w => w.length > 3 && !COMMON.has(w) && got.includes(w)) || !left.every(w => TITLES.has(w))) return false;
  const type = roadType(written)?.[0];
  return !type || type === 'Carrer' || want.length > 1 || type === roadType(found)?.[0];
}
const sameStreetName = (a, b) => streetWords(a).sort().join(' ') === streetWords(b).sort().join(' ');

let icgcRetryAt = 0;
export function resetProviders() { icgcRetryAt = 0; }

async function icgc(q, near) {
  if (Date.now() < icgcRetryAt) return [];
  const url = `https://eines.icgc.cat/geocodificador/cerca?text=${encodeURIComponent(q)}&layers=address&size=5` +
    `&boundary.rect.min_lon=${BOX.minLon}&boundary.rect.min_lat=${BOX.minLat}&boundary.rect.max_lon=${BOX.maxLon}&boundary.rect.max_lat=${BOX.maxLat}` +
    (near ? `&focus.point.lat=${BCN.lat}&focus.point.lon=${BCN.lon}` : '');
  let data;
  try {
    const res = await get(url, {}, 5000);
    if (res.status >= 500) throw new Error();
    if (!res.ok) return [];
    data = await res.json();
  } catch {
    icgcRetryAt = Date.now() + 600000;
    return [];
  }
  return (data.features || []).map(f => {
    const p = f.properties, label = p.etiqueta || p.nom || '';
    const [first, second] = label.split(',').map(part => part.trim());
    const line = /^\d/.test(second || '') ? first + ' ' + second : first;
    const portal = line.match(HOUSE_END);
    return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], label, town: p.municipi,
      street: portal ? line.slice(0, portal.index) : line, number: portal?.[1], source: 'icgc' };
  });
}

// El límite incluye la consulta de la geometría cuando se busca la calle entera.
function cartoRequests() {
  const seen = new Map();
  return async (path) => {
    if (!seen.has(path)) {
      if (seen.size >= 5) return [];
      seen.set(path, (async () => {
        const res = await get('https://www.cartociudad.es/geocoder/api/geocoder/' + path);
        if (!res.ok) throw new Error(`CartoCiudad ${res.status}`);
        return res.json();
      })());
    }
    return seen.get(path);
  };
}
// Con «157-159» no devuelve nada: se pregunta por el primer número. Las fechas las tiene en letra
// («Primer de Maig») y la Gran Via de L'Hospitalet, en una palabra.
const cartoQuery = (q) => q.replace(/(\b\d{1,4})\s*-\s*\d{1,4}\b/, '$1')
  .replace(/\b1r?\s+de\s+(?:maig|mayo)\b/i, 'Primer de Maig').replace(/\b11\s+de\s+se(?:tembre|ptiembre)\b/i, 'Onze de Setembre')
  .replace(/^Avinguda de la Gran Via(?=.*Hospitalet)/i, "Avinguda Granvia de l'Hospitalet");
const cartoPath = (q, cp) => 'candidates?q=' + encodeURIComponent(cartoQuery(q)) + '&limit=10' + (cp ? '&cod_postal_filter=' + cp : '');
// CartoCiudad escribe L"Hospitalet con comillas.
const apostrophe = (s) => String(s || '').replace(/(^|\s)([dl])\s*["´`’]\s*/gi, "$1$2'");
const title = (s) => apostrophe(s).toLowerCase().replace(/(^|[\s'(-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
  .replace(/\b(?:De|Del|Dels|La|Les|El|Els)\b|\b[DL](?=')/g, word => word.toLowerCase());

function cartoPortal(c) {
  const first = title(c.address.split(',')[0]).trim();
  // Algunas extensiones son números de local y podrían confundirse con el portal.
  const suffix = [c.portalNumber, c.extension].filter(x => x != null && x !== '').join(' ');
  const hasSuffix = c.extension && first.toLowerCase().endsWith(' ' + suffix.toLowerCase());
  const portal = hasSuffix ? null : first.match(HOUSE_END);
  const number = portal?.[1].includes('-') ? portal[1] : String(c.portalNumber ?? portal?.[1] ?? '');
  const street = hasSuffix ? first.slice(0, -suffix.length - 1) : portal ? first.slice(0, portal.index) : first;
  const door = hasSuffix || portal ? first : [first, suffix].filter(Boolean).join(' ');
  return { lat: c.lat, lon: c.lng, street, number, type: c.tip_via, town: apostrophe(c.muni), locality: apostrophe(c.poblacion),
    postalCode: c.postalCode, label: [door, apostrophe(c.poblacion || c.muni)].filter(Boolean).join(', '), source: 'cartociudad' };
}

function inTown(addr, town) {
  return sameTown(addr.writtenTown, town) || sameTown(addr.town, town);
}

function writtenLocality(addr, locality) {
  const place = townKey(locality);
  return !!place && (place === townKey(addr.writtenTown) || place === townKey(addr.town));
}

async function cartoStreet(addr, request, streets) {
  if (!addr.town || !addr.street) return [];
  const matches = data => data.filter(x => x.type === 'callejero' && x.id && (inTown(addr, x.muni) || inTown(addr, x.poblacion))
    && matchesStreet(addr.street, x.address.split(',')[0]));
  let rows = matches(streets);
  if (!rows.length) rows = matches(await request(cartoPath(addr.street + ', ' + addr.town)));
  const type = roadType(addr.street)?.[0];
  const score = x => 4 * writtenLocality(addr, x.poblacion) + 2 * (!!addr.postalCode && String(x.postalCode).split(/\s+/).includes(addr.postalCode))
    + (!!type && type === roadType(x.tip_via || x.address)?.[0]);
  const c = rows.sort((a, b) => score(b) - score(a))[0];
  if (!c) return [];
  const found = await request('find?id=' + encodeURIComponent(c.id) + '&type=callejero');
  const pts = [...String(found.geom || '').matchAll(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)].map(m => ({ lon: +m[1], lat: +m[2] }));
  const mid = pts[Math.floor(pts.length / 2)];
  if (!mid || !inBox(mid)) return [];
  const street = title(c.address.split(',')[0]);
  return [{ ...mid, street, town: apostrophe(c.muni), locality: apostrophe(c.poblacion), source: 'cartociudad', noNumber: true,
    label: street + ' (sin número), ' + apostrophe(c.poblacion || c.muni) }];
}

let nominatimSlot = Promise.resolve(), lastNominatim = 0;
async function nominatim(q, addr, byName = false) {
  // También se respeta la pausa si se están buscando dos direcciones a la vez.
  nominatimSlot = nominatimSlot.then(async () => {
    const wait = lastNominatim + 1100 - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    lastNominatim = Date.now();
  });
  await nominatimSlot;
  const res = await get(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=es&bounded=1` +
    `&viewbox=${BOX.minLon},${BOX.maxLat},${BOX.maxLon},${BOX.minLat}&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'es' } });
  if (!res.ok) throw new Error(`OpenStreetMap ${res.status}`);
  const data = await res.json();
  return data.map(r => {
    const a = r.address || {};
    const towns = [a.city, a.town, a.village, a.municipality, a.hamlet, a.suburb].filter(Boolean);
    const town = towns[0] || '', street = a.road || a.pedestrian || a.residential || a.footway || a.path || '';
    const noNumber = !byName && !!addr.number && !a.house_number;
    const line = [street, a.house_number || (noNumber ? '(sin número)' : '')].filter(Boolean).join(' ');
    const label = [byName ? (r.name || r.display_name?.split(',')[0]) : '', line, town].filter(Boolean).join(', ');
    return { lat: +r.lat, lon: +r.lon, street, number: a.house_number, towns, town, postalCode: a.postcode,
      label: label || cleanLabel(r.display_name), source: 'osm', noNumber };
  }).filter(inBox);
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

function variants(addr) {
  const queries = [addr.q];
  for (const dict of [TO_CA, TO_ES]) {
    const name = translate(addr.street, dict).replace(/\bDoctor\./gi, 'Doctor');
    let q = name + addr.q.slice(addr.street.length);
    if (addr.town && !TOWN_ES_CA.has(townKey(addr.town))) q = q.slice(0, -addr.town.length) + translate(addr.town, dict);
    if (!queries.some(prev => prev.toLowerCase() === q.toLowerCase())) queries.push(q);
  }
  // El callejero usa los dos nombres: «Verge del Pilar» y «Mare de Déu de Montserrat».
  const virgin = queries[0].replace(/\b(?:Virgen|Verge|Nuestra Señora|Nostra Senyora)(?=\s)/i, 'Mare de Déu');
  if (virgin !== queries[0]) queries.splice(1, 0, virgin);
  return queries;
}

function rankCandidates(rows, addr, byName, streets = []) {
  const type = roadType(addr.street)?.[0];
  const localStreet = rows.some(c => writtenLocality(addr, c.locality) && matchesStreet(addr.street, c.street))
    || streets.some(c => writtenLocality(addr, c.poblacion) && matchesStreet(addr.street, c.address.split(',')[0]));
  // Si el buscador conoce la calle con el nombre exacto, otra parecida no vale: «Tamariu» no es «Tamarit».
  const exact = new Set(rows.filter(c => sameStreetName(addr.street, c.street) && (!addr.town || [c.town, c.locality, ...(c.towns || [])].some(t => inTown(addr, t)))).map(c => c.source));
  if (streets.some(c => sameStreetName(addr.street, c.address.split(',')[0]) && (!addr.town || [c.muni, c.poblacion].some(t => inTown(addr, t))))) exact.add('cartociudad');
  // Un nombre incompleto solo vale si en esa población no hay otra calle que también encaje.
  const partial = new Set();
  if (addr.town && !byName && !exact.size) {
    for (const c of rows) if ([c.town, c.locality, ...(c.towns || [])].some(t => inTown(addr, t))) partial.add(c.street);
    for (const c of streets) if ([c.muni, c.poblacion].some(t => inTown(addr, t))) partial.add(c.address.split(',')[0]);
    const known = [...partial];
    partial.clear();
    if (!known.some(name => matchesStreet(addr.street, name))) {
      const like = known.filter(name => partOfName(addr.street, name));
      if (like.every(name => matchesStreet(like[0], name))) like.forEach(name => partial.add(name));
    }
  }
  return rows.map(c => {
    const otherTown = !!addr.town && (![c.town, c.locality, ...(c.towns || [])].some(t => inTown(addr, t))
      || !!(localStreet && c.locality && !writtenLocality(addr, c.locality)));
    const similarName = !otherTown && partial.has(c.street);
    const streetOK = byName || similarName || (exact.has(c.source) ? sameStreetName : matchesStreet)(addr.street, c.street);
    const checkNumber = !byName && !!addr.number;
    const noNumber = c.noNumber || (checkNumber && !c.number);
    const digits = s => String(s || '').replace(/(\d)[a-z]\b/gi, '$1');
    const wanted = digits(addr.number), got = digits(c.number);
    const mismatch = checkNumber && !noNumber && (!numbersOf(got).length || !sameNumber(wanted, got));
    let distance = Infinity, parity = false;
    if (mismatch && streetOK && addr.town && !otherTown) {
      for (const a of numbersOf(wanted).flat()) {
        for (const b of numbersOf(got).flat()) {
          const diff = Math.abs(a - b);
          if (diff < distance) { distance = diff; parity = a % 2 === b % 2; }
        }
      }
    }
    const nearNumber = distance <= 10;
    const otherNumber = !!mismatch && !nearNumber;
    const doubt = !!(otherTown || !streetOK || otherNumber || (noNumber && !addr.town));
    let label = c.label;
    if (nearNumber || (noNumber && !c.noNumber)) {
      const door = nearNumber ? c.number + ' (cerca del ' + addr.number + ')' : '(sin número)';
      label = [c.street + ' ' + door, c.locality || c.town].filter(Boolean).join(', ');
    }
    return {
      hit: { lat: c.lat, lon: c.lon, label, source: c.source, town: c.town || '', otherTown, otherNumber, doubt,
        ...(noNumber && { noNumber: true }), ...(nearNumber && { nearNumber: true }),
        ...(similarName && { similarName: true }) },
      rank: doubt ? 3 : similarName ? 2.5 : noNumber ? 2 : nearNumber ? 1 : 0, distance, parity,
      postal: !!addr.postalCode && String(c.postalCode || '').split(/\s+/).includes(addr.postalCode),
      type: !!type && type === roadType((c.type || c.street).trim())?.[0],
    };
  }).sort((a, b) => a.rank - b.rank || (a.rank === 1 && (a.distance - b.distance || b.parity - a.parity))
    || b.postal - a.postal || b.type - a.type);
}

export async function geocode(query, { kind = 'address' } = {}) {
  const raw = String(query || '').trim();
  if (!raw) return [];
  const direct = coordsFromText(raw);
  if (direct) return [{ ...direct, label: direct.lat.toFixed(5) + ', ' + direct.lon.toFixed(5), source: 'coords',
    town: '', otherTown: false, otherNumber: false, doubt: false }];

  const addr = parseAddress(raw), byName = kind === 'name';
  if (byName) {
    const [name, ...parts] = raw.split(',');
    const q = [name, normalizeAddress(parts.join(','))].filter(Boolean).join(', ');
    return rankCandidates(await nominatim(q, addr, true), addr, true).slice(0, 5).map(c => c.hit);
  }
  if (!addr.street) return [];
  const queries = variants(addr), request = cartoRequests(), streets = [];
  const providers = queries.map(q => () => icgc(q, !addr.town));
  const carto = (q, cp) => async () => {
    const data = await request(cartoPath(q, cp));
    streets.push(...data.filter(c => c.type === 'callejero' && c.address));
    return data.filter(c => c.type === 'portal' && c.address && c.lat != null && c.lng != null).map(cartoPortal).filter(inBox);
  };
  providers.push(carto(addr.q));
  if (addr.postalCode) providers.push(carto(addr.q, addr.postalCode));
  // CartoCiudad guarda «CALLE D"ARAGO» y con el tipo de vía delante no encuentra el portal: también se busca solo el nombre.
  const plain = addr.street.replace(roadType(addr.street)?.[1] || /^$/, '').replace(/^(?:(?:de|del|dels|la|les|el|els)\s+|[dl]['’]\s*)+/i, '');
  if (plain && addr.number && addr.town) providers.push(carto(translate(plain, TO_CA) + addr.q.slice(addr.street.length)));
  providers.push(...queries.slice(1).map(q => carto(q)), ...queries.slice(0, 2).map(q => () => nominatim(q, addr)));

  let ranked = [];
  const rows = [];
  // Solo se busca la calle entera si tampoco ha salido un portal cercano.
  providers.push(() => ranked[0]?.rank <= 2 ? [] : cartoStreet(addr, request, streets));
  for (const provider of providers) {
    try {
      const candidates = await provider();
      if (!candidates.length && !rows.length) continue;
      rows.push(...candidates);
      ranked = rankCandidates(rows, addr, false, streets);
    } catch { continue; }
    if (ranked[0]?.rank === 0) break;
  }
  const unique = [];
  for (const { hit, rank } of ranked) {
    if ((hit.nearNumber || hit.noNumber || hit.similarName) && rank > ranked[0].rank) continue;
    if (!unique.some(c => c.lat === hit.lat && c.lon === hit.lon && c.label === hit.label)) unique.push(hit);
    if (unique.length === 5) break;
  }
  return unique;
}

// ---------- Tiempos de viaje ----------

// Una hora de transición alrededor de cada cambio de franja. El fin de semana se mantiene en 1,1.
const bands = [[0, 1.1], [390, 1.1], [450, 1.45], [555, 1.45], [615, 1.2], [750, 1.2],
  [810, 1.15], [930, 1.15], [990, 1.4], [1170, 1.4], [1230, 1.1], [1440, 1.1]];
const weekdayFactors = Array.from({ length: 97 }, (_, i) => {
  const t = i * 15, j = bands.findIndex(([end]) => end >= t);
  if (!j) return bands[0][1];
  const [a, x] = bands[j - 1], [b, y] = bands[j];
  return x + (y - x) * ((t - a) / (b - a));
});
const week = Array.from({ length: 7 * 96 }, (_, i) => i < 96 || i >= 6 * 96 ? 1.1 : weekdayFactors[i % 96]);
week.push(week[0]);

// El optimizador usa minutos desde medianoche. Se fija el calendario una vez por ruta.
export function trafficClock(date, start) {
  const offset = date.getDay() * 1440 + date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60 - start;
  return (t, base) => {
    let minute = t + offset;
    if (minute < 0 || minute >= 10080) minute -= 10080 * Math.floor(minute / 10080);
    const slot = minute / 15;
    const i = Math.floor(slot);
    let f = week[i] + (week[i + 1] - week[i]) * (slot - i);
    // La bajada más rápida es 0,30 en 60 min. Solo un tramo de más de 200 min podría
    // llegar antes saliendo después. En ese caso se respeta la última llegada posible.
    if (base > 200) {
      let elapsed = (slot - i) * 15;
      for (let k = i; elapsed < (1.45 - f) * base && k > i - 672; k--, elapsed += 15) {
        f = Math.max(f, week[(k + 672) % 672] - elapsed / base);
      }
    }
    return f;
  };
}

export function trafficFactor(date) {
  return trafficClock(date, 0)(0);
}

// A los primeros kilómetros por ciudad se suma el recorrido a velocidad de carretera.
const roadMinutes = (km) => 0.88 * km + 11.3 * -Math.expm1(-km / 3.3);

export function estimate(a, b) {
  return roadMinutes(haversineKm(a, b));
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

// Escala local de la curva de carretera. La mediana limita el peso de los desvíos aislados.
export function median(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  return (sorted[mid] + sorted[(sorted.length - 1) >> 1]) / 2;
}

export function calibrate(samples) {
  const ratios = samples.filter((x) => x.km > 0.3 && x.min > 0).map((x) => x.min / roadMinutes(x.km));
  return ratios.length >= 3 ? median(ratios) : null;
}

export function guess(a, b, scale) {
  return sameSpot(a, b) ? 0 : estimate(a, b) * (scale ?? 1);
}

// ORS se queda corto en los tramos lentos de ciudad y largo en los de autopista. Valores ajustados con 600 tramos
// de TomTom del área de Barcelona y comprobados con otros 600 (enero de 2027, de 8:00 a 14:00).
const LEG = { mean: -0.05, slope: -0.3, speed: -0.385, all: 0.004, bySpeed: 0.02, byPlace: 0.0042, reach: 13.5, noise: 0.0056 };
const legSpeed = (s) => (s.road && s.min > 0 && s.km > 0 ? Math.max(-2, Math.min(1, Math.log(s.km / s.min) - LEG.speed)) : 0);
const legMean = (s) => (s.road ? LEG.mean + LEG.slope * legSpeed(s) : 0);
const near = (p, q) => Math.exp(-haversineKm(p, q) / LEG.reach);
const legsAlike = (p, q) => LEG.all + LEG.bySpeed * legSpeed(p) * legSpeed(q)
  + LEG.byPlace * (near(p.a, q.a) + near(p.b, q.b) + (near(p.a, q.b) + near(p.b, q.a)) / 2);

/**
 * Cociente esperado tráfico/previsión de un tramo sin medir, a partir de los medidos: pesan más los que salen o
 * llegan cerca y los de velocidad parecida (regresión de procesos gaussianos).
 * Tramos: { a, b, min, km, road }, con `road` si los minutos son de carretera; los medidos llevan además `ratio`.
 */
export function trafficModel(measured) {
  const legs = measured.filter((s) => s.ratio > 0).slice(-150);
  const L = [], w = [];
  legs.forEach((p, i) => {
    // Un atasco aislado cuenta, pero no arrastra a toda la zona.
    let y = Math.max(-0.7, Math.min(0.8, Math.log(p.ratio) - legMean(p)));
    const row = L[i] = [];
    for (let j = 0; j <= i; j++) {
      let v = legsAlike(p, legs[j]) + (i === j ? LEG.noise : 0);
      for (let k = 0; k < j; k++) v -= row[k] * L[j][k];
      row.push(i === j ? Math.sqrt(v) : v / L[j][j]);
    }
    for (let k = 0; k < i; k++) y -= row[k] * w[k];
    w.push(y / row[i]);
  });
  for (let i = legs.length - 1; i >= 0; i--) {
    for (let k = i + 1; k < legs.length; k++) w[i] -= L[k][i] * w[k];
    w[i] /= L[i][i];
  }
  return (s) => Math.exp(legs.reduce((sum, p, i) => sum + w[i] * legsAlike(p, s), legMean(s)));
}

/**
 * Tiempos sin tráfico de ORS para los pares pedidos. `cells` es la lista de pares [i, j] (índices de
 * `origins` y `destinations`); se aprovecha todo el rectángulo de la respuesta.
 * Devuelve [{ i, j, min, km }] con los minutos de carretera vacía (sin el factor de la hora: así valen todo
 * el día y el factor se pone al usarlos).
 */
export async function orsMatrix(origins, destinations, { key, cells = null } = {}) {
  if (!key) throw new Error('Falta la clave de openrouteservice');
  const wanted = cells || origins.flatMap((_, i) => destinations.map((__, j) => [i, j]));
  const filtered = wanted.filter(([i, j]) => origins[i] && destinations[j] && !sameSpot(origins[i], destinations[j]));
  if (!filtered.length) return [];
  const os = [...new Set(filtered.map(([i]) => i))], ds = [...new Set(filtered.map(([, j]) => j))];
  const out = [];
  for (let col = 0; col < ds.length; col += ORS_MAX_CELLS) {
    const cols = ds.slice(col, col + ORS_MAX_CELLS);
    const height = Math.floor(ORS_MAX_CELLS / cols.length);
    for (let row = 0; row < os.length; row += height) {
      const rows = os.slice(row, row + height);
      const data = await orsRequest(rows.map((i) => origins[i]), cols.map((j) => destinations[j]), key);
      rows.forEach((i, r) => cols.forEach((j, c) => {
        const seconds = data.durations?.[r]?.[c];
        if (seconds == null) return;
        out.push({ i, j, min: seconds / 60, km: data.distances?.[r]?.[c] ?? haversineKm(origins[i], destinations[j]) });
      }));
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

let postPauses = true;

// Pausas en segundos al final de cada tramo. Sin pausas se usa el GET de comprobación de clave.
export async function trafficLegs(points, options) {
  const legs = await trafficRoute(points, options);
  return legs && legs.map((leg) => leg.min);
}

export async function trafficRoute(points, { key, departAt, live, pauses }) {
  if (!key || points.length < 2) return null;
  const step = TOMTOM_MAX_POINTS - 1;
  let when = live || !(departAt instanceof Date && departAt.getTime() > Date.now() + 60000) ? 'now' : localIso(departAt);
  const start = when === 'now' ? Date.now() : +departAt;
  let elapsedMin = 0;
  const legs = [];
  for (let k = 0; k < points.length - 1; k += step) {
    const pts = points.slice(k, k + step + 1);
    const path = pts.map((p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`).join(':');
    const url = `https://api.tomtom.com/routing/1/calculateRoute/${path}/json?key=${encodeURIComponent(key)}&traffic=true&departAt=${encodeURIComponent(when)}&routeType=fastest&travelMode=car&routeRepresentation=summaryOnly`;
    const request = async (post) => {
      const stops = post && pts.slice(1).map((_, i) => i < pts.length - 2 && pauses[k + i]
        ? { routeStop: { pauseTimeInSeconds: pauses[k + i] } } : {});
      const res = await get(url, post ? { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ legs: stops }) } : {}, 15000);
      if (!res.ok) return { status: res.status };
      const data = await res.json();
      const ls = data?.routes?.[0]?.legs;
      if (ls?.length !== pts.length - 1) return {};
      const minutes = ls.map((leg, i) => {
        const sec = leg.summary?.travelTimeInSeconds;
        if (!Number.isFinite(sec) || sec < 0) return NaN;
        if (post && i < ls.length - 1) {
          const pause = pauses[k + i] || 0;
          const elapsed = (Date.parse(ls[i + 1].summary?.departureTime) - Date.parse(leg.summary.departureTime)) / 1000 - pause;
          if (elapsed >= 0 && elapsed >= sec - pause - 2 && elapsed <= sec + 2) return elapsed / 60;
        }
        return sec / 60;
      });
      return minutes.every(Number.isFinite) ? { minutes, post } : {};
    };
    let result;
    if (pauses && postPauses) {
      try { result = await request(true); } catch { result = {}; }
      if (!result.minutes && ![401, 403, 429].includes(result.status)) {
        postPauses = false;
        result = null;
      }
    }
    result ??= await request(false);
    if ([401, 403].includes(result.status)) throw new Error('La clave de TomTom no es válida o se ha gastado la cuota del mes');
    if (!result.minutes) return null;
    usageHook({ routes: 1 });
    result.minutes.forEach((min, i) => {
      legs.push({ min, elapsedMin });
      elapsedMin += min;
      // Tras un GET los tramos del mismo bloque se midieron conduciendo de un tirón.
      if (pauses && (result.post || i === result.minutes.length - 1)) elapsedMin += (pauses[k + i] || 0) / 60;
    });
    if (pauses && k + step < points.length - 1) when = localIso(new Date(start + elapsedMin * 60000));
  }
  return legs;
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
