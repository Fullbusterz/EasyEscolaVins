import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { geocode, normalizeAddress, resetProviders, streetWords } from '../js/geo.js';

beforeEach(resetProviders);

function buscadores(t, { carto, osm, icgc } = {}) {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const u = new URL(url);
    urls.push(u);
    let body;
    if (u.hostname === 'eines.icgc.cat') body = icgc ? icgc(u) : { features: [] };
    else if (u.hostname === 'www.cartociudad.es') body = carto?.(u) || [];
    else if (u.hostname === 'nominatim.openstreetmap.org') body = osm?.(u) || [];
    else throw new Error('Buscador inesperado');
    return { ok: typeof body !== 'number', status: typeof body === 'number' ? body : 200, json: async () => body };
  });
  return urls;
}

function portal(street, number, town, extra = {}) {
  return { type: 'portal', address: street + ' ' + number + ', ' + town, portalNumber: number, muni: town,
    poblacion: town, lat: 41.4, lng: 2.1, ...extra };
}
const osmResult = address => ({ lat: '41.4', lon: '2.1', address });
const candidatos = urls => urls.filter(u => u.pathname.endsWith('/candidates'));

test('el CP desempata portales y se usa como filtro al reintentar', async t => {
  const urls = buscadores(t, { carto: u => {
    if (u.searchParams.get('q').includes('47')) return ['08188', '08004'].map((postalCode, i) =>
      portal('Carrer Flors', 47, 'Barcelona', { postalCode, lng: 2.1 + i / 100 }));
    return u.searchParams.get('cod_postal_filter') === '08188' ? [portal('Carrer Major', 6, 'Vallromanes')] : [];
  } });
  const [bcn] = await geocode('Carrer Flors, 47, 08004 BARCELONA');
  assert.equal(bcn.lon, 2.11);
  assert.equal(bcn.doubt, false);
  assert.equal(candidatos(urls).length, 1);
  urls.length = 0;
  const [vall] = await geocode('Carrer Major, 5-6, 08188 VALLROMANES');
  assert.equal(vall.doubt, false);
  assert.deepEqual(candidatos(urls).map(u => u.searchParams.get('cod_postal_filter')), [null, '08188']);
  assert.ok(candidatos(urls).every(u => u.searchParams.get('limit') === '10' && !u.searchParams.has('municipio_filter')));
  assert.ok(urls.every(u => !/08188/.test(u.searchParams.get('q') || u.searchParams.get('text'))));
  urls.length = 0;
  await geocode('Carrer Flors, 47, 08004');
  assert.ok(urls[0].searchParams.has('focus.point.lat'));
  assert.equal(normalizeAddress('Carrer Flors, 08004'), 'Carrer Flors');
});

test('Nominatim compara todas las poblaciones y avisa si solo conoce la calle', async t => {
  const addr = { road: 'Carrer Flors', city: 'Barcelona', suburb: 'Sant Andreu' };
  const urls = buscadores(t, { osm: () => [osmResult(addr)] });
  const [street] = await geocode('C/ Flors 16 BX, 08004 Sant Andreu');
  assert.equal(street.town, 'Barcelona');
  assert.equal(street.doubt, false);
  assert.equal(street.noNumber, true);
  assert.equal(street.label, 'Carrer Flors (sin número), Barcelona');
  const params = urls.find(u => u.hostname.includes('nominatim')).searchParams;
  assert.equal(params.get('addressdetails'), '1');
  assert.equal(params.get('q'), 'Carrer Flors 16, Sant Andreu');
  addr.house_number = '16';
  const [exact] = await geocode('Carrer Flors 16, Sant Andreu');
  assert.equal(exact.label, 'Carrer Flors 16, Barcelona');
  assert.equal(exact.doubt, false);
  delete addr.house_number;
  const [unknown] = await geocode('Carrer Flors 16');
  assert.equal(unknown.doubt, true);
});

test('la provincia y una población más corta no confirman el municipio escrito', async t => {
  const addr = { road: 'Carrer Flors', house_number: '16', town: 'Sant Climent de Llobregat', province: 'Barcelona' };
  buscadores(t, { osm: () => [{ ...osmResult(addr), display_name: '16, Carrer Flors, Sant Climent de Llobregat, Barcelona' }] });
  const [province] = await geocode('Carrer Flors 16, Barcelona');
  assert.ok(province.otherTown && province.doubt);
  addr.town = 'Sant Andreu';
  const [short] = await geocode('Carrer Flors 16, Sant Andreu de Llavaneres');
  assert.ok(short.otherTown && short.doubt);
  for (const [written, full] of [['Cornellà', 'Cornellà de Llobregat'], ['Prat', 'El Prat de Llobregat']]) {
    addr.town = full;
    assert.equal((await geocode('Carrer Flors 16, ' + written))[0].doubt, false);
  }
});

test('Pau Picasso también se busca como Pablo y se comparan ambos idiomas', async t => {
  const urls = buscadores(t, { carto: u => u.searchParams.get('q').includes('Pablo Picasso')
    ? [portal('Calle Pablo Picasso', 73, 'Sant Boi de Llobregat')] : [] });
  const [hit] = await geocode('Carrer Pau Picasso, 73, Sant Boi');
  assert.equal(hit.doubt, false);
  assert.deepEqual(candidatos(urls).map(u => u.searchParams.get('q')), [
    'Carrer Pau Picasso, 73, Sant Boi de Llobregat', 'Pau Picasso, 73, Sant Boi de Llobregat', 'Carrer Pablo Picasso, 73, Sant Boi de Llobregat',
  ]);
  assert.ok(!urls.some(u => u.hostname.includes('nominatim')));
  assert.equal(normalizeAddress('Carrer Major 3, 08004 .TERRASSA'), 'Carrer Major 3, Terrassa');
  assert.equal(normalizeAddress('Carrer Major 3, San Vicente de los Horts'), 'Carrer Major 3, Sant Vicenç dels Horts');
  assert.equal(normalizeAddress('Carrer Major 3, Villanueva y Geltrú'), 'Carrer Major 3, Vilanova i la Geltrú');
  assert.deepEqual(streetWords('Dr. José Mayor'), streetWords('Doctor Josep Major'));
  urls.length = 0;
  await geocode('Carrer José Mayor, 73, 08004 Barcelona');
  const cartoUrls = urls.filter(u => u.hostname.includes('cartociudad')).map(String);
  assert.ok(cartoUrls.length <= 5);
  assert.equal(new Set(cartoUrls).size, cartoUrls.length);
  assert.equal(urls.filter(u => u.hostname.includes('nominatim')).length, 2);
});

test('las abreviaturas solo sirven para desempatar el tipo de vía', async t => {
  buscadores(t, { carto: () => ['Carrer', 'Plaça'].map(type => portal(type + ' Flors', 16, 'Barcelona', { tip_via: type })) });
  const [hit] = await geocode('PÇA. Flors 16, Barcelona');
  assert.equal(hit.label, 'Plaça Flors 16, Barcelona');
  for (const [type, forms] of [
    ['Carrer', 'c c/ cl cr'], ['Avinguda', 'av avda avgda'], ['Passeig', 'pg pso pseo p.º'],
    ['Plaça', 'pl pza plza pça'], ['Rambla', 'rbla'], ['Ronda', 'rda'], ['Carretera', 'ctra crta'],
    ['Travessera', 'trav'], ['Passatge', 'ptge pje psje pasaje'], ['Camí', 'cno camino cami'],
    ['Baixada', 'bda bajada'], ['Carreró', 'carrero carreró'], ['Polígon industrial', 'polígono'],
  ]) {
    for (const form of forms.split(' ')) {
      assert.deepEqual(streetWords(form + '. Major 3'), ['major'], form);
      assert.equal(normalizeAddress(form + '. Major 3'), type + ' Major 3', form);
    }
  }
  assert.equal(normalizeAddress('POL. IND. Major 3'), 'Polígon industrial Major 3');
  for (const highway of ['C 31', 'C-31']) assert.equal(normalizeAddress(highway), highway);
});

test('los datos del local se quitan tanto pegados al portal como en otro trozo', async t => {
  const urls = buscadores(t, { carto: () => [portal('Carrer Major', 3, 'Sitges')] });
  for (const extra of ['BJS', 'BX', 'BAIX', 'TDA.', 'LOC', 'LC.', 'ENT', 'PRAL.', 'PTA', 'NAU 2', 'NAVE A']) {
    for (const separator of [' ', ', ']) {
      assert.equal((await geocode('Carrer Major 3' + separator + extra + ', Sitges'))[0].doubt, false);
    }
  }
  assert.ok(candidatos(urls).every(u => u.searchParams.get('q') === 'Carrer Major 3, Sitges'));
});

test('sin coma, Sitges tras el portal cuenta como población escrita', async t => {
  const urls = buscadores(t, { carto: () => [portal('Carrer Major', 3, 'Barcelona')] });
  const [hit] = await geocode('CARRER MAJOR 3 SITGES');
  assert.ok(hit.otherTown && hit.doubt);
  assert.ok(!urls[0].searchParams.has('focus.point.lat'));
  for (const suffix of ['bis', 'ter', 'esquina Flors', 'cantonada Flors']) {
    urls.length = 0;
    await geocode('CARRER MAJOR 3 ' + suffix);
    assert.ok(urls[0].searchParams.has('focus.point.lat'), suffix);
  }
});

test('el portal exacto gana al cercano y el cercano a la calle sin número', async t => {
  let number, street = 'Carrer del Bruc';
  const urls = buscadores(t, {
    carto: () => [7, 16, 3].map(n => portal(street, n, 'Sant Celoni')),
    osm: () => [osmResult({ road: 'Carrer del Bruc', house_number: number, town: 'Sant Celoni' })],
  });
  const q = 'Carrer del Bruc 17, Sant Celoni';
  const [near, ...rest] = await geocode(q);
  assert.equal(near.label, 'Carrer del Bruc 16 (cerca del 17), Sant Celoni');
  assert.ok(near.nearNumber && !near.otherNumber && !near.doubt);
  assert.ok(!rest.some(c => c.nearNumber && c.label.includes('Bruc 3 ')));
  assert.ok(urls.some(u => u.hostname.includes('nominatim')));
  number = '17';
  const [exact, ...others] = await geocode(q);
  assert.equal(exact.source, 'osm');
  assert.ok(!exact.doubt && !exact.nearNumber);
  assert.ok(!others.some(c => c.nearNumber || c.noNumber));
  number = undefined;
  assert.ok(!(await geocode('Carrer del Bruc 17')).some(c => !c.doubt));
  assert.ok(!(await geocode('Carrer del Bruc 47, Sant Celoni')).some(c => c.nearNumber));
  street = 'Carrer Riera Basté';
  assert.ok(!(await geocode('Carrer Riera 17, Sant Celoni')).some(c => c.nearNumber));
});

test('un portal del núcleo escrito gana al exacto de otra población del municipio', async t => {
  const street = "Carrer d'Anselm Clavé", town = 'Sant Celoni';
  const rows = [portal(street, 15, town, { poblacion: 'Ordenacio Riells i Viabrea', postalCode: '08476' })];
  const urls = buscadores(t, { carto: () => rows });
  const q = street + ', 15, ' + town;
  assert.equal((await geocode(q))[0].doubt, false);
  rows.push(portal(street, 16, town, { postalCode: '08470' }));
  urls.length = 0;
  const [near, ...rest] = await geocode(q);
  assert.ok(near.nearNumber && !near.doubt);
  assert.ok(rest.every(c => c.doubt));
  assert.ok(candidatos(urls).length <= 4);
  assert.equal(new Set(candidatos(urls).map(String)).size, candidatos(urls).length);
});

test('ICGC espera diez minutos tras un fallo y deja continuar a CartoCiudad', async t => {
  let now = Date.now(), failure = 503;
  t.mock.method(Date, 'now', () => now);
  const timeout = t.mock.method(AbortSignal, 'timeout');
  const urls = buscadores(t, { icgc: () => {
    if (failure instanceof Error) throw failure;
    return failure;
  }, carto: () => [portal('Carrer Major', 3, 'Sitges')] });
  const q = 'Carrer Major 3, Sitges';
  for (failure of [503, new TypeError('red'), new Error('timeout')]) {
    resetProviders();
    urls.length = 0;
    assert.equal((await geocode(q))[0].source, 'cartociudad');
    now += 599999;
    await geocode(q);
    assert.equal(urls.filter(u => u.hostname.includes('icgc')).length, 1);
    now += 1;
    await geocode(q);
    assert.equal(urls.filter(u => u.hostname.includes('icgc')).length, 2);
  }
  assert.equal(timeout.mock.calls[0].arguments[0], 5000);
});

test('limpiar el «nº» no se come el principio de Nou, Nova o Nord', () => {
  for (const [q, want] of [
    ['Carrer Nou 10, Badalona', 'Carrer Nou 10, Badalona'], ['c. Nord, 32, Ripollet', 'Carrer Nord, 32, Ripollet'],
    ['Plaça Nova 5, Barcelona', 'Plaça Nova 5, Barcelona'], ['Carrer Noguera 4, Gavà', 'Carrer Noguera 4, Gavà'],
    ['Calle Balmes nº 20, Barcelona', 'Carrer Balmes 20, Barcelona'], ['Calle Balmes núm. 20, Barcelona', 'Carrer Balmes 20, Barcelona'],
    ['Calle Balmes no. 20, Barcelona', 'Carrer Balmes 20, Barcelona'],
  ]) assert.equal(normalizeAddress(q), want, q);
});

test('una calle que empieza por C no es un centro comercial', () => {
  assert.match(normalizeAddress('C. Cartagena, 157, Barcelona'), /^Carrer Cartagena, 157/);
  assert.match(normalizeAddress('C. Cobalt, 20, Cornellà'), /^Carrer Cobalt, 20/);
  assert.match(normalizeAddress('C.C. GRAN CENTRE - CARRER LLUNA, 75, BARCELONA'), /^CARRER LLUNA, 75/i);
});

test('abreviaturas, «s/n», pisos, varios portales y una segunda calle', () => {
  for (const [q, want] of [
    ['c. Sant Antoni M. Claret, 357, Barcelona', 'Carrer Sant Antoni Maria Claret, 357, Barcelona'],
    ['c. Sta.Madrona,75 i Sta.Maria,30 i 34-36, Badalona', 'Carrer Santa Madrona, 75, Badalona'],
    ['Av. St. Ildefons 20, Gavà', 'Avinguda Sant Ildefons 20, Gavà'],
    ['c. Via Augusta, 364-372, 5a planta, Barcelona', 'Via Augusta, 364-372, Barcelona'],
    ['c. Sant Quintí, 89, bloc E, 2a, Barcelona', 'Carrer Sant Quintí, 89, Barcelona'],
    ['Sant Adrià, 14-18, edifici B, Barcelona', 'Sant Adrià, 14-18, Barcelona'],
    ['Carrer Pelai, 2-4-6, Barcelona', 'Carrer Pelai, 2-6, Barcelona'],
    ['p. Didó, 1/c. de la Rasa, 55, Terrassa', 'Didó, 1, Terrassa'],
  ]) assert.equal(normalizeAddress(q), want, q);
  assert.doesNotMatch(normalizeAddress('Carrer Vicenç Ros, s/n, Martorell'), /s\/n/);
});

test('las calles escritas en castellano son las del callejero', async t => {
  let street;
  buscadores(t, { carto: () => [portal(street, 100, 'Barcelona')] });
  for (const [q, name] of [
    ['Calle Consejo de Ciento', 'CALLE CONSELL DE CENT'], ['Avda Paralelo', 'AVINGUDA PARAL·LEL'], ['Calle Cruz Cubierta', 'CALLE CREU COBERTA'],
    ['Calle Rosellón', 'CALLE ROSSELLO'], ['Calle Cerdeña', 'CALLE SARDENYA'], ['Calle Conde Urgel', "CALLE COMTE D'URGELL"],
    ['Calle Mayor de Gracia', 'CALLE GRAN DE GRACIA'], ['Calle Caspe', 'CALLE CASP'], ['Calle Dos de Mayo', 'CALLE DOS DE MAIG'],
    ['Rambla Justo Oliveras', 'RAMBLA JUST OLIVERAS'], ['Calle Hermanos Bou', 'CALLE GERMANS BOU'], ['Calle Hnos. Bou', 'CALLE GERMANS BOU'],
    ['Calle Naranjos', 'CALLE DELS TARONGERS'], ['Plaza Trinidad', 'PLAÇA TRINITAT'],
    ['Avenida Virgen de Montserrat', 'AVINGUDA MARE DE DEU DE MONTSERRAT'], ['Calle Ntra. Sra. del Coll', 'CALLE MARE DE DEU DEL COLL'],
    ['Calle Virgen del Pilar', 'CALLE VERGE DEL PILAR'],
    ['Calle Lauria', 'CALLE ROGER DE LLURIA'],
  ]) {
    street = name;
    const [c] = await geocode(q + ' 100, Barcelona');
    assert.equal(c?.doubt, false, q);
    assert.equal(!!c.similarName, q === 'Calle Lauria', q);
  }
});

test('un nombre incompleto solo vale si no hay otra calle que encaje, y pide revisarlo', async t => {
  let rows = [portal('Calle Ramon De Dalmases', 6, 'Gavà')];
  buscadores(t, { carto: () => rows });
  const [c] = await geocode('Carrer Dalmases 6, Gavà');
  assert.ok(c.similarName && !c.doubt);
  rows = [...rows, portal('Calle Pere Dalmases', 6, 'Gavà')];
  assert.ok((await geocode('Carrer Dalmases 6, Gavà')).every(x => x.doubt));
  rows = [portal('Calle Industria', 21, 'Gavà')];
  assert.ok((await geocode('Calle Escuela Industrial 21, Gavà')).every(x => x.doubt));
  rows = [portal('Carrer Tamariu', 100, 'Barcelona'), portal('Carrer Tamarit', 102, 'Barcelona')];
  assert.match((await geocode('Carrer Tamarit 100, Barcelona'))[0].label, /Tamarit/);
});

test('una palabra corriente no se toma por una errata de otra calle', async t => {
  let rows;
  buscadores(t, { carto: () => rows });
  for (const [q, name] of [['C/ Major', 'Paseo Masor'], ['Carrer Castell', 'Calle Castells'], ['Carrer Riera', 'Calle Ribera']]) {
    rows = [portal(name, 12, 'Gavà')];
    assert.ok((await geocode(q + ' 12, Gavà')).every(c => c.doubt), q);
  }
  // Una errata de verdad sí se perdona.
  rows = [portal('Calle Francesc Macià', 12, 'Gavà')];
  assert.equal((await geocode('Calle Fransesc Macià 12, Gavà'))[0].doubt, false);
});

test('L\'Hospitalet se enseña con apóstrofo, no con las comillas del callejero', async t => {
  buscadores(t, { carto: () => [portal('RAMBLA JUST OLIVERAS', 30, 'L"Hospitalet de Llobregat')] });
  const [hit] = await geocode('Rambla Just Oliveras 30, Hospitalet');
  assert.equal(hit.label, "Rambla Just Oliveras 30, L'Hospitalet de Llobregat");
  assert.equal(hit.town, "L'Hospitalet de Llobregat");
  assert.equal(hit.otherTown, false);
});
