// Országos úthálózati adat (NAP) betöltése és lekérdezése.
//
// A Nemzeti Adathozzáférési Pont (napportal.kozut.hu) regisztráció után
// közzéteszi az országos úthálózat vonalas állományát — többek között
// GeoJSON formátumban. Ha ezt egyszer betöltjük, a bejárás minden pontjához
// helyben, hálózat nélkül megmondható az útszám és — ha az adat tartalmazza
// a szelvényezést — a km szelvény is.
//
// Az állomány mezőneveit nem ismerjük előre (és verziónként változhatnak),
// ezért az app megpróbálja kitalálni, melyik mező mit jelent, és a
// felhasználó felül tudja bírálni.

import { eovToWgs84 } from './eov.js';
import { unzip } from './docx.js';
import { shapefileToGeoJson, readShp } from './shapefile.js';

/**
 * Forrásmegjelölés. A NAP adatai CC BY 4.0 licenc alatt érhetők el: szabadon
 * felhasználhatók és terjeszthetők, de a forrást meg KELL nevezni. A portál
 * által kért alak: a portál neve + az adatcsomag hivatkozása, nevével együtt.
 *
 * Ezért szerepel az úthálózat kártyáján és minden jegyzőkönyvben, amelyik
 * ezekből az adatokból vett útszámot vagy szelvényt.
 */
export const NAP_FORRAS = {
  szoveg: 'Nemzeti Adathozzáférési Pont (NAP): Országos közúthálózat és Szelvényjelek adatcsomag',
  licenc: 'CC BY 4.0',
  portal: 'https://napportal.kozut.hu/',
  csomagok: [
    { nev: 'Országos közúthálózat', url: 'https://napportal.kozut.hu/#/configuration/data-provider/profile/30' },
    { nev: 'Szelvényjelek', url: 'https://napportal.kozut.hu/#/configuration/data-provider/profile/91' },
  ],
};

/** Egy sorban, sima szövegként — ahova nem fér ki hivatkozás. */
export const napForrasSor = () =>
  `${NAP_FORRAS.szoveg} (${NAP_FORRAS.licenc}) — ${NAP_FORRAS.portal}`;

/** Mezőnév-tippek szerepenként (ékezet és elválasztók nélkül hasonlítunk). */
const FIELD_HINTS = {
  utszam: ['kszam', 'utszam', 'utszama', 'utszamozas', 'utjel', 'jel', 'szam', 'ref', 'road', 'roadnumber', 'roadref', 'kozutszam'],
  kmKezd: ['kszelv', 'kmjel', 'kezdoszelveny', 'kezdoszelv', 'szelvenykezd', 'kmkezd', 'kezdokm', 'kmtol', 'fromkm', 'kmfrom', 'kezdo', 'start'],
  kmVeg: ['vszelv', 'vegszelveny', 'vegszelv', 'szelvenyveg', 'kmveg', 'vegkm', 'kmig', 'tokm', 'kmto', 'veg', 'end'],
  telepules: ['telepules', 'telepulesnev', 'helyseg', 'varos', 'kozigegyseg', 'settlement', 'city', 'town'],
};

const norm = (s) => String(s).toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]/g, '');

/**
 * Melyik mező melyik szerepre a legjobb tipp.
 *
 * A szelvénymezők neve sokféle lehet („KEZDOSZELVENY”, „km szelvény -tól”,
 * „szelv_kezd”), ezért a szelvényre utaló szavak mellett a kezdetre/végre
 * utaló toldalékot is nézzük.
 */
export function guessFields(sample) {
  const keys = Object.keys(sample || {});
  const out = {};
  for (const [role, hints] of Object.entries(FIELD_HINTS)) {
    let best = null;
    let bestScore = 0;
    for (const key of keys) {
      const n = norm(key);
      let score = 0;
      for (let i = 0; i < hints.length; i++) {
        const h = hints[i];
        const sc = n === h ? 100 - i : n.includes(h) ? 50 - i : 0;
        if (sc > score) score = sc;
      }
      // „szelvény” vagy „km” + kezdet/vég jelölés
      if ((role === 'kmKezd' || role === 'kmVeg') && (n.includes('szelv') || n.includes('km'))) {
        const kezd = /(tol|kezd|from|start|eleje|^km$)/.test(n);
        const veg = /(ig|veg|end|vege)$/.test(n) || n.includes('tokm') || n.includes('kmig');
        if (role === 'kmKezd' && kezd && score < 40) score = 40;
        if (role === 'kmVeg' && veg && !kezd && score < 40) score = 40;
      }
      if (score > bestScore) { bestScore = score; best = key; }
    }
    if (best) out[role] = best;
  }
  // ugyanaz a mező ne legyen a kezdet és a vég is
  if (out.kmKezd && out.kmKezd === out.kmVeg) delete out.kmVeg;
  return out;
}

/**
 * Szelvényérték méterben: „27+387”, „27,387 km”, „27 km + 387 m”, 27387,
 * 27.387 is lehet — az adatállományokban és kézi beírásnál is sokféle alak
 * fordul elő.
 */
export function szelvenyMeters(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') {
    // a 10 000-nél nagyobb szám biztosan méter, az alatta lévő inkább km
    return value > 10000 ? value : value * 1000;
  }
  // „27 km + 387 m” → „27+387”
  const s = String(value).trim().toLowerCase()
    .replace(/\s+/g, '').replace(/km/g, '').replace(/m$/, '');
  let m = /^(\d+)\+(\d+)$/.exec(s);                        // 27+387
  if (m) return Number(m[1]) * 1000 + Number(m[2]);
  m = /^(\d+)[.,](\d+)$/.exec(s);                          // 27,387 (km)
  if (m) return Number(m[1]) * 1000 + Number(m[2].padEnd(3, '0').slice(0, 3));
  const n = Number(s.replace(',', '.'));
  if (!isFinite(n)) return null;
  return n > 10000 ? n : n * 1000;
}

/** „27 km + 387 m” — ahogy az útszámkereső is kiírja. */
export function formatSzelveny(meters) {
  if (meters == null || !isFinite(meters)) return '';
  const total = Math.round(meters);          // előbb kerekítünk, különben
  const km = Math.floor(total / 1000);       // „27 km + 1000 m” lenne
  return `${km} km + ${total - km * 1000} m`;
}

const EARTH = 6371008.8;
const DEG = Math.PI / 180;

/** Két pont távolsága méterben (síkbeli közelítés — pár km-en belül pontos). */
function metersBetween(latA, lonA, latB, lonB) {
  const k = Math.cos(((latA + latB) / 2) * DEG);
  return Math.hypot((latA - latB) * DEG * EARTH, (lonA - lonB) * DEG * EARTH * k);
}

/** A ponthoz legközelebbi pont a szakaszon, és a szakasz elejétől mért táv. */
function projectToSegment(lat, lon, aLat, aLon, bLat, bLon) {
  const k = Math.cos(lat * DEG);
  const ax = aLon * k, ay = aLat, bx = bLon * k, by = bLat, px = lon * k, py = lat;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cLat = ay + t * dy;
  const cLon = (ax + t * dx) / (k || 1);
  return { t, distance: metersBetween(lat, lon, cLat, cLon) };
}

/* ------------------------------------------------------- betöltés */

const isZip = (buf) => buf.byteLength > 4 && new Uint8Array(buf, 0, 2)[0] === 0x50
  && new Uint8Array(buf, 0, 2)[1] === 0x4b;

/**
 * GeoJSON kinyerése. Lehet sima fájl, ZIP (benne GeoJSON vagy shapefile),
 * vagy több kijelölt fájl: a NAP letöltése .shp + .dbf + .prj párosban jön.
 */
async function readGeoJson(file) {
  // több fájl egyszerre (shapefile: .shp és .dbf)
  if (Array.isArray(file)) {
    const shp = file.find((f) => /\.shp$/i.test(f.name));
    if (!shp) {
      const egy = file.find((f) => /\.(geojson|json|zip)$/i.test(f.name));
      if (!egy) throw new Error('a kijelölt fájlok között nincs .shp vagy GeoJSON');
      return readGeoJson(egy);
    }
    const dbf = file.find((f) => /\.dbf$/i.test(f.name));
    if (!dbf) {
      throw new Error('a .shp mellé a .dbf fájl is kell — a szelvény és az '
        + 'útszám abban van. Jelölje ki mindkettőt.');
    }
    return shapefileToGeoJson(await shp.arrayBuffer(), await dbf.arrayBuffer());
  }

  const buf = await file.arrayBuffer();
  if (isZip(buf)) {
    const parts = await unzip(buf);
    const geo = parts.find((p) => /\.(geojson|json)$/i.test(p.name));
    if (geo) return JSON.parse(new TextDecoder().decode(geo.data));
    const shp = parts.find((p) => /\.shp$/i.test(p.name));
    const dbf = parts.find((p) => /\.dbf$/i.test(p.name));
    if (shp && dbf) {
      return shapefileToGeoJson(
        shp.data.buffer.slice(shp.data.byteOffset, shp.data.byteOffset + shp.data.byteLength),
        dbf.data.buffer.slice(dbf.data.byteOffset, dbf.data.byteOffset + dbf.data.byteLength));
    }
    throw new Error('a ZIP-ben nincs sem GeoJSON, sem .shp + .dbf páros');
  }
  // sima .shp fájl, .dbf nélkül: a geometria megvan, az adatok nem
  if (buf.byteLength > 100 && new DataView(buf).getUint32(0, false) === 9994) {
    readShp(buf);           // hogy beszédes hibát adjon, ha nem támogatott típus
    throw new Error('a .shp mellé a .dbf fájl is kell — az útszám és a szelvény '
      + 'abban van. Jelölje ki mindkettőt, vagy töltse be a ZIP-et.');
  }
  return JSON.parse(new TextDecoder().decode(buf));
}

/** EOV-nak látszik-e a koordináta (a GeoJSON [x, y] sorrendben tárol). */
function looksLikeEov(c) {
  return Math.abs(c[0]) > 1000 && c[0] > 300000 && c[0] < 1000000
    && c[1] > 20000 && c[1] < 400000;
}

/**
 * Úthálózat feldolgozása keresésre alkalmas, tömör alakra.
 *
 * @param {File|Blob} file   GeoJSON (vagy ZIP, benne GeoJSON)
 * @param {object} [fields]  mezőhozzárendelés; ha nincs, az app tippel
 * @param {(msg: string) => void} [progress]
 */
/**
 * Szelvénykövek pontrétegéből vonalak. A NAP „közúti szelvénykövek” rétege
 * nem vonalas: kilométerenként egy-egy pont, útszámmal, pályakóddal és a
 * kilométer számával. Ezeket útszámonként és pályakódonként sorba fűzzük —
 * így a kész vonalas feldolgozás tud velük dolgozni, és két szelvénykő
 * között arányosan osztja szét a métereket.
 *
 * Ahol a számozásban nagyobb hézag van (külön szakasz, hiányzó kő), ott új
 * vonal kezdődik, hogy ne húzzunk vonalat két távoli pont közé.
 */
function szelvenykovekbolVonalak(features, map, pkodMezo) {
  const utMezo = map.utszam;
  const kmMezo = map.kmKezd;
  const csoportok = new Map();

  for (const f of features) {
    const g = f.geometry;
    if (!g || g.type !== 'Point' || !Array.isArray(g.coordinates)) continue;
    const pr = f.properties || {};
    const ut = String(pr[utMezo] == null ? '' : pr[utMezo]).trim();
    const km = Number(String(pr[kmMezo] == null ? '' : pr[kmMezo]).replace(',', '.'));
    if (!ut || !isFinite(km)) continue;
    const pk = pkodMezo ? String(pr[pkodMezo] == null ? '' : pr[pkodMezo]).trim() : '';
    const kulcs = ut + '\u0000' + pk;
    let arr = csoportok.get(kulcs);
    if (!arr) { arr = []; csoportok.set(kulcs, arr); }
    arr.push({ km, c: g.coordinates, pr, ut });
  }

  const out = [];
  for (const arr of csoportok.values()) {
    arr.sort((a, b) => a.km - b.km);
    let futam = [];
    const zar = () => {
      if (futam.length >= 2) {
        out.push({
          type: 'Feature',
          properties: Object.assign({}, futam[0].pr, {
            [utMezo]: futam[0].ut,
            __kmKezd: futam[0].km,
            __kmVeg: futam[futam.length - 1].km,
          }),
          geometry: { type: 'LineString', coordinates: futam.map((p) => p.c) },
        });
      }
      futam = [];
    };
    for (const p of arr) {
      // két szomszédos kő között legfeljebb 2 km hézagot tűrünk
      if (futam.length && p.km - futam[futam.length - 1].km > 2) zar();
      futam.push(p);
    }
    zar();
  }
  return out;
}

export async function buildNetwork(file, fields, progress = () => {}) {
  progress('Úthálózati adat beolvasása…');
  const data = await readGeoJson(file);
  let features = data && (data.features || (data.type === 'Feature' ? [data] : null));
  let szelvenykoves = false;
  if (!features || !features.length) throw new Error('nincs benne úthálózati vonal');

  let sample = (features.find((f) => f.properties) || {}).properties || {};
  let map = Object.assign(guessFields(sample), fields || {});

  // pályakód: osztott pályás (autópálya) szakaszon ebből derül ki, melyik
  // pályán vagyunk. 0 = egypályás út, 1 és 2 = a két pálya.
  const pkMezoKeres = (s) => Object.keys(s || {})
    .find((k) => /^(pkod|palyakod|palya_kod)$/i.test(k));
  let pkMezo = pkMezoKeres(sample);

  // pontréteg (szelvénykövek) → vonalakká fűzzük
  const pontDb = features.filter((f) => f.geometry && f.geometry.type === 'Point').length;
  if (pontDb > features.length / 2 && map.utszam && map.kmKezd) {
    const pkodMezo = pkMezo;
    progress(`Szelvénykövek összefűzése… (${pontDb} kő)`);
    features = szelvenykovekbolVonalak(features, map, pkodMezo);
    if (!features.length) throw new Error('a pontrétegből nem állt össze útvonal');
    sample = features[0].properties || {};
    map = Object.assign({}, map, { kmKezd: '__kmKezd', kmVeg: '__kmVeg' });
    pkMezo = pkMezoKeres(sample);
    szelvenykoves = true;
  }

  if (!map.utszam) {
    // a mezőnevek kiírása sokat segít: ebből látszik, mit kell kézzel kijelölni
    const oszlopok = Object.keys(sample).slice(0, 12).join(', ');
    throw new Error('nem találtam útszám mezőt az adatban'
      + (oszlopok ? ` — a fájl oszlopai: ${oszlopok}` : ''));
  }

  // vetület: EOV vagy már WGS84
  let eov = false;
  for (const f of features) {
    const c = firstCoord(f.geometry);
    if (c) { eov = looksLikeEov(c); break; }
  }

  const roads = [];
  const roadIndex = new Map();
  const places = [];
  const placeIndex = new Map();
  const segPlace = [];
  const aLat = []; const aLon = []; const bLat = []; const bLon = [];
  const segRoad = []; const segKm = []; const segLen = [];
  // melyik forrásvonalból származik a szakasz — ebből derül ki, hogy
  // osztott pályánál melyik oldalon vagyunk, és hol szakad meg a vonal
  const segLine = []; let lineIdx = -1;
  const segPk = [];
  let skipped = 0;

  features.forEach((f, n) => {
    if (n % 5000 === 0) progress(`Úthálózat feldolgozása… (${n}/${features.length})`);
    const g = f.geometry;
    if (!g) return;
    const lines = g.type === 'LineString' ? [g.coordinates]
      : g.type === 'MultiLineString' ? g.coordinates : null;
    if (!lines) { skipped += 1; return; }

    const props = f.properties || {};
    const utszam = props[map.utszam];
    if (utszam == null || utszam === '') { skipped += 1; return; }
    const name = String(utszam).trim();
    let ri = roadIndex.get(name);
    if (ri == null) { ri = roads.length; roads.push(name); roadIndex.set(name, ri); }

    const kmFrom = map.kmKezd ? szelvenyMeters(props[map.kmKezd]) : null;
    const kmTo = map.kmVeg ? szelvenyMeters(props[map.kmVeg]) : null;
    const pkSzam = pkMezo ? Number(String(props[pkMezo]).replace(',', '.')) : 0;
    const pk = isFinite(pkSzam) && pkSzam >= 0 && pkSzam < 100 ? Math.round(pkSzam) : 0;

    // település (ha van ilyen mező): ide is lehet majd ugrani a térképen
    let pi = -1;
    if (map.telepules && props[map.telepules]) {
      const pn = String(props[map.telepules]).trim();
      pi = placeIndex.has(pn) ? placeIndex.get(pn) : -1;
      if (pi < 0) { pi = places.length; places.push(pn); placeIndex.set(pn, pi); }
    }

    for (const line of lines) {
      lineIdx += 1;
      const pts = line.map((c) => (eov ? eovToWgs84(c[0], c[1]) : { lat: c[1], lon: c[0] }));
      // a vonal hossza a szelvény szétosztásához
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        total += metersBetween(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
      }
      let run = 0;
      for (let i = 1; i < pts.length; i++) {
        const d = metersBetween(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
        if (!d) continue;
        aLat.push(pts[i - 1].lat); aLon.push(pts[i - 1].lon);
        bLat.push(pts[i].lat); bLon.push(pts[i].lon);
        segRoad.push(ri);
        segLine.push(lineIdx);
        segPlace.push(pi);
        segPk.push(pk);
        segLen.push(d);
        // a szakasz elejéhez tartozó szelvény (ha van mihez viszonyítani)
        segKm.push(kmFrom == null ? null
          : kmTo != null && total > 0 ? kmFrom + ((kmTo - kmFrom) * run) / total
            : kmFrom + run);
        run += d;
      }
    }
  });

  if (!segRoad.length) {
    // a NAP-portál több rétege pontréteg (pl. „Közúti azonosítópontok”):
    // ezekben nincs vonal, amire a szelvényt rá lehetne osztani
    const pontok = features.filter((f) => f.geometry
      && /^(Multi)?Point$/.test(f.geometry.type)).length;
    if (pontok) {
      throw new Error(`ez pontréteg (${pontok} pont), nem vonalas úthálózat — `
        + 'olyan fájl kell, amiben az útszakaszok vonalként vannak meg '
        + '(pl. „Közút neve, kategóriája és kezelője”)');
    }
    throw new Error('nem találtam vonalas útszakaszt az adatban');
  }

  // rácsos index: 0,02 fok ~ 1,5–2 km, így pár tucat szakaszt kell nézni
  const cells = new Map();
  for (let i = 0; i < segRoad.length; i++) {
    const key = cellKey(aLat[i], aLon[i]);
    let arr = cells.get(key);
    if (!arr) { arr = []; cells.set(key, arr); }
    arr.push(i);
    const key2 = cellKey(bLat[i], bLon[i]);
    if (key2 !== key) {
      arr = cells.get(key2);
      if (!arr) { arr = []; cells.set(key2, arr); }
      arr.push(i);
    }
  }

  progress('Úthálózat mentése…');
  return {
    version: 1,
    created: Date.now(),
    name: (Array.isArray(file) ? (file[0] && file[0].name) : file.name) || 'úthálózat',
    szelvenykoves,
    fields: map,
    sampleKeys: Object.keys(sample),
    roads,
    places,
    segPlace: Int32Array.from(segPlace),
    aLat: Float64Array.from(aLat),
    aLon: Float64Array.from(aLon),
    bLat: Float64Array.from(bLat),
    bLon: Float64Array.from(bLon),
    segRoad: Int32Array.from(segRoad),
    segLine: Int32Array.from(segLine),
    segPk: Uint8Array.from(segPk),
    segKm: Float64Array.from(segKm.map((v) => (v == null ? NaN : v))),
    segLen: Float64Array.from(segLen),
    cells,
    count: segRoad.length,
    skipped,
    hasSzelveny: segKm.some((v) => v != null),
  };
}

function firstCoord(g) {
  if (!g) return null;
  if (g.type === 'LineString') return g.coordinates[0];
  if (g.type === 'MultiLineString') return g.coordinates[0] && g.coordinates[0][0];
  if (g.type === 'Point') return g.coordinates;
  return null;
}

const CELL = 0.02;
const cellKey = (lat, lon) => `${Math.round(lat / CELL)}|${Math.round(lon / CELL)}`;

/* ------------------------------------------------------ lekérdezés */

/**
 * Melyik út melyik szelvényénél van ez a pont.
 * @returns {{utszam: string, szelveny: string, meters: number|null, distance: number}|null}
 */
export function lookupRoad(net, lat, lon, maxDistance = 120) {
  if (!net || !net.count) return null;
  let best = -1;
  let bestD = Infinity;
  let bestT = 0;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const arr = net.cells.get(cellKey(lat + dy * CELL, lon + dx * CELL));
      if (!arr) continue;
      for (const i of arr) {
        const p = projectToSegment(lat, lon, net.aLat[i], net.aLon[i], net.bLat[i], net.bLon[i]);
        if (p.distance < bestD) { bestD = p.distance; best = i; bestT = p.t; }
      }
    }
  }
  if (best < 0 || bestD > maxDistance) return null;

  const km = net.segKm[best];
  const meters = isFinite(km) ? km + bestT * net.segLen[best] : null;
  return {
    utszam: net.roads[net.segRoad[best]],
    szelveny: formatSzelveny(meters),
    meters,
    // osztott pályás szakaszon melyik pálya (0 = egypályás út)
    palyakod: net.segPk ? net.segPk[best] : 0,
    // a szakaszhoz tartozó település, ha az adat tartalmazza
    telepules: (net.places && net.segPlace && net.places[net.segPlace[best]]) || '',
    distance: Math.round(bestD),
    // a pont rávetítve az útra — ebből lesz az úthoz illesztett útvonal
    lat: net.aLat[best] + (net.bLat[best] - net.aLat[best]) * bestT,
    lon: net.aLon[best] + (net.bLon[best] - net.aLon[best]) * bestT,
    seg: best,
    t: bestT,
  };
}

/* ------------------------------------------- keresés a hálózatban */

/** Egy út adott szelvényének helye — „81” + 27387 m. */
export function pointOnRoad(net, road, meters) {
  if (!net || !net.count) return null;
  const ri = utIndexe(net, road);
  if (ri < 0) return null;

  let best = -1;
  let bestDiff = Infinity;
  let bestT = 0;
  for (let i = 0; i < net.segRoad.length; i++) {
    if (net.segRoad[i] !== ri) continue;
    const km = net.segKm[i];
    if (!isFinite(km)) continue;
    const end = km + net.segLen[i];
    if (meters >= km && meters <= end) {
      return along(net, i, (meters - km) / (net.segLen[i] || 1), road, meters);
    }
    const diff = Math.min(Math.abs(meters - km), Math.abs(meters - end));
    if (diff < bestDiff) { bestDiff = diff; best = i; bestT = meters < km ? 0 : 1; }
  }
  if (best < 0) {
    // szelvény nélküli adat: legalább az út elejét megmutatjuk
    const i = net.segRoad.findIndex((r) => r === ri);
    return i < 0 ? null : along(net, i, 0, road, null);
  }
  return along(net, best, bestT, road, meters);
}

function along(net, i, t, road, meters) {
  const tt = Math.max(0, Math.min(1, t));
  return {
    lat: net.aLat[i] + (net.bLat[i] - net.aLat[i]) * tt,
    lon: net.aLon[i] + (net.bLon[i] - net.aLon[i]) * tt,
    cim: `${road}${meters != null ? ' · ' + formatSzelveny(meters) : ''}`,
  };
}

/** Település helye a hálózatból (a hozzá tartozó szakaszok közepe). */
export function findPlace(net, name) {
  if (!net || !net.places || !net.places.length) return null;
  const want = String(name).trim().toLowerCase();
  let pi = net.places.findIndex((p) => String(p).trim().toLowerCase() === want);
  if (pi < 0) pi = net.places.findIndex((p) => String(p).trim().toLowerCase().startsWith(want));
  if (pi < 0) return null;

  let sumLat = 0; let sumLon = 0; let n = 0;
  for (let i = 0; i < net.segPlace.length; i++) {
    if (net.segPlace[i] !== pi) continue;
    sumLat += net.aLat[i]; sumLon += net.aLon[i]; n += 1;
  }
  if (!n) return null;
  return { lat: sumLat / n, lon: sumLon / n, cim: net.places[pi], span: 4000 };
}

/* ------------------------------------- útvonalkeresés az úthálózaton */

const NODE = 1e5;      // csomópont-rács: kb. 1 m-re egyező végpontok egyek
const nodeKey = (lat, lon) => `${Math.round(lat * NODE)}|${Math.round(lon * NODE)}`;

/** A megadott téglalapba eső szakaszok (a rácsos index alapján). */
function segmentsInBox(net, minLat, minLon, maxLat, maxLon) {
  const out = new Set();
  const y0 = Math.round(minLat / CELL) - 1;
  const y1 = Math.round(maxLat / CELL) + 1;
  const x0 = Math.round(minLon / CELL) - 1;
  const x1 = Math.round(maxLon / CELL) + 1;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const arr = net.cells.get(`${y}|${x}`);
      if (arr) for (const i of arr) out.add(i);
    }
  }
  return out;
}

/**
 * Útvonal két pont között, az úthálózaton haladva.
 *
 * Csak a két pont környékére épít gráfot (ezért gyors), és Dijkstrával
 * keresi a legrövidebb utat. Ha nem talál összefüggő utat, null-t ad —
 * ilyenkor a hívó egyenes vonalat húz.
 *
 * @returns {Array<{lat:number, lon:number}>|null} a közbülső pontok
 */
export function routeBetween(net, from, to, margin = 3000) {
  if (!net || !net.count) return null;
  const degLat = margin / 111320;
  const degLon = margin / (111320 * Math.cos(((from.lat + to.lat) / 2) * DEG) || 1);
  const segs = segmentsInBox(net,
    Math.min(from.lat, to.lat) - degLat, Math.min(from.lon, to.lon) - degLon,
    Math.max(from.lat, to.lat) + degLat, Math.max(from.lon, to.lon) + degLon);
  if (!segs.size) return null;

  // szomszédsági lista a környékbeli szakaszokból
  const adj = new Map();
  const coord = new Map();
  const link = (k, other, len, i) => {
    let arr = adj.get(k);
    if (!arr) { arr = []; adj.set(k, arr); }
    arr.push({ to: other, len, seg: i });
  };
  for (const i of segs) {
    const ka = nodeKey(net.aLat[i], net.aLon[i]);
    const kb = nodeKey(net.bLat[i], net.bLon[i]);
    if (ka === kb) continue;
    coord.set(ka, { lat: net.aLat[i], lon: net.aLon[i] });
    coord.set(kb, { lat: net.bLat[i], lon: net.bLon[i] });
    link(ka, kb, net.segLen[i], i);
    link(kb, ka, net.segLen[i], i);
  }

  const nearestNode = (p) => {
    let best = null;
    let bestD = Infinity;
    for (const [k, c] of coord) {
      const d = metersBetween(p.lat, p.lon, c.lat, c.lon);
      if (d < bestD) { bestD = d; best = k; }
    }
    return bestD < 400 ? best : null;
  };

  const start = nearestNode(from);
  const goal = nearestNode(to);
  if (!start || !goal) return null;
  if (start === goal) return [];

  // Dijkstra — egyszerű, rendezett sorral; a környék kicsi, ez bőven elég
  const dist = new Map([[start, 0]]);
  const prev = new Map();
  const queue = [{ k: start, d: 0 }];
  const done = new Set();
  let found = false;

  while (queue.length) {
    queue.sort((a, b) => a.d - b.d);
    const cur = queue.shift();
    if (done.has(cur.k)) continue;
    done.add(cur.k);
    if (cur.k === goal) { found = true; break; }
    if (done.size > 60000) break;          // ne fusson el a kereséssel
    for (const edge of adj.get(cur.k) || []) {
      const nd = cur.d + edge.len;
      if (nd < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, nd);
        prev.set(edge.to, cur.k);
        queue.push({ k: edge.to, d: nd });
      }
    }
  }
  if (!found) return null;

  const path = [];
  let k = goal;
  while (k && k !== start) {
    const c = coord.get(k);
    if (c) path.push(c);
    k = prev.get(k);
  }
  path.reverse();
  return path;
}

/* ------------------------------- Közút által kijelölt útvonal szelvényekből

A Közút az engedélyben nem térképet ad, hanem szakaszok listáját:

    51    179 -> 159 km
    M44    44 ->  57 km

Ebből a betöltött úthálózat alapján kirajzolható a tényleges nyomvonal:
minden szakaszhoz kikeressük az adott útszám megadott szelvénytartományba
eső darabjait, és sorrendbe fűzzük őket.                                  */

/** Egy sor: „51 179 -> 159 km”. A nyíl sokféle lehet, a „km” elhagyható. */
// A szelvény kétféleképpen jöhet: tizedesként (27,387) vagy a közúton
// szokásos km+m alakban (27+387). Mindkettőt elfogadjuk, a „km” szó a
// szám után is állhat: „813 7+371 km -> 8+89 km”.
const SZELV = '\\d+(?:\\s*\\+\\s*\\d+|[.,]\\d+)?';
const SZAKASZ_MINTA = new RegExp(
  '^\\s*([A-Za-zÁÉÍÓÖŐÚÜŰ0-9][A-Za-z0-9./-]*)\\s+'
  + `(${SZELV})\\s*(?:km)?\\s*(?:->|→|–|—|-|\\.\\.\\.|\\.\\.)\\s*(${SZELV})\\s*(?:km)?\\s*$`, 'i');

// Utcanév vége: „Ipar u.”, „Deák Ferenc utca”, „Rákóczi út”, „Fő tér”.
const UTCA_VEG = /\s(utca|u|út|ut|körút|krt|tér|ter|köz|sor|sugárút|sgt|fasor|sétány|rakpart|dűlő|part|liget)\.?$/i;
// a rövidítések teljes alakja — így az OSM nevével összevethető
const UTCA_ROVID = [
  [/\bu\.?$/i, 'utca'], [/\bkrt\.?$/i, 'körút'], [/\bsgt\.?$/i, 'sugárút'],
  [/\but$/i, 'út'], [/\bter$/i, 'tér'],
];

/** Egy darabból utcanév, ha az — útszámos átvezetésből nem csinálunk utcát. */
function utcaNeve(darab) {
  const s = String(darab || '').trim().replace(/[.,;]+$/, (v) => (v === '.' ? '.' : ''));
  if (!s || !UTCA_VEG.test(s)) return null;
  if (/^\s*(?:\d{1,5}|[Mm]\d{1,2})\b/.test(s)) return null;        // „8139. sz. út”
  if (/\b(?:sz|j)\.?\s*(?:út|ut)\s*$/i.test(s)) return null;       // „... sz. út”
  let nev = s.replace(/\s+/g, ' ');
  for (const [re, teljes] of UTCA_ROVID) {
    if (re.test(nev)) { nev = nev.replace(re, teljes); break; }
  }
  return nev;
}

// Címsorok: az induló és a célállomás is tartalmazhat utcanevet
// („Célállomás: Berettyóújfalu, Kádár vitéz utca”), de az nem átvezetés,
// hanem a szállítás vége — ezeket kihagyjuk.
const ALLOMAS_SOR =
  /^\s*(?:induló|indulási|kiindulási|kezdő|cél|vég|fel\s*-?\s*rakó|le\s*-?\s*rakó|rakodó|feladó|címzett|telephely)\w*\s*(?:állomás|hely|pont|cím)?\s*:/i;

// Az induló és a cél állomás: a név a kettőspont után áll.
const INDULO_SOR = /^\s*(?:induló|indulási|kiindulási|kezdő|fel\s*-?\s*rakó|feladó)\w*\s*(?:állomás|hely|pont|cím)?\s*:\s*(.+)$/i;
const CEL_SOR = /^\s*(?:cél|vég|le\s*-?\s*rakó|címzett)\w*\s*(?:állomás|hely|pont|cím)?\s*:\s*(.+)$/i;

/**
 * Utcás átvezetés sora: „Mór, Ipar u. - Hammerstein u. - Mester u.”
 * @returns {{telepules: string|null, nevek: string[]}|null}
 */
export function parseUtcasSor(sor) {
  const s = String(sor || '').trim();
  if (!s || ALLOMAS_SOR.test(s)) return null;
  let telepules = null;
  let maradek = s;
  const v = s.indexOf(',');
  if (v > 0) {
    const elol = s.slice(0, v).trim();
    // a vessző előtti rész akkor település, ha maga nem utcanév
    if (elol && !UTCA_VEG.test(elol) && elol.split(/\s+/).length <= 3 && !/\d/.test(elol)) {
      telepules = elol;
      maradek = s.slice(v + 1);
    }
  }
  const nevek = [];
  for (const d of maradek.split(/\s+[-–—]\s+|\s*,\s*/)) {
    const n = utcaNeve(d);
    if (n && !nevek.includes(n)) nevek.push(n);
  }
  return nevek.length ? { telepules, nevek } : null;
}

/**
 * A kijelölt útvonal szövegének feldolgozása.
 * @returns {{szakaszok: Array, kihagyott: string[], utcasok: Array}}
 */
export function parseKijeloltUtvonal(szoveg) {
  const szakaszok = [];
  const kihagyott = [];
  const utcasok = [];
  let indulo = null;                 // „Induló állomás: Hegyeshalom-határ(BE)”
  let cel = null;                    // „Célállomás: Nagylak ap. határ (KI)”
  // A szakaszok közé szövegesen írt átvezetések, pl.
  // „Tata - 8139. sz. út - Komárom” — ezekből az útszám kell, mert ezen az
  // úton megy az összekötés a két szelvényezett szakasz között.
  const ATVEZETO = /(\d{2,5}|[Mm]\d{1,2})\s*\.?\s*(?:sz\.?|j\.?)\s*(?:út|ut)/g;
  let fuggo = [];
  let fuggoUtcak = null;
  for (const nyers of String(szoveg || '').split(/\r?\n/)) {
    const sor = nyers.trim();
    if (!sor) continue;
    const m = SZAKASZ_MINTA.exec(sor);
    if (!m) {
      // az induló és a cél állomás neve: ez az útvonal két vége
      const ind = INDULO_SOR.exec(sor);
      const cl = CEL_SOR.exec(sor);
      let allomas = false;
      if (ind && !indulo) { indulo = ind[1].trim(); allomas = true; }
      if (cl && !cel) { cel = cl[1].trim(); allomas = true; }
      // a felhasznált állomássor nem „kihagyott”
      if (allomas) continue;
      for (const t of sor.matchAll(ATVEZETO)) fuggo.push(t[1]);
      // belterületi átvezetés utcanevekkel: ezt nem hagyjuk ki, külön kezeljük
      const utcas = fuggo.length ? null : parseUtcasSor(sor);
      if (utcas) {
        utcas.sor = sor;
        utcasok.push(utcas);
        fuggoUtcak = fuggoUtcak
          ? { telepules: fuggoUtcak.telepules || utcas.telepules,
            nevek: [...fuggoUtcak.nevek, ...utcas.nevek] }
          : utcas;
      } else {
        kihagyott.push(sor);
      }
      continue;
    }
    szakaszok.push({
      ut: m[1],
      tol: szelvenyMeters(m[2]) / 1000,
      ig: szelvenyMeters(m[3]) / 1000,
      atvezeto: fuggo,
      utcak: fuggoUtcak,
    });
    fuggo = [];
    fuggoUtcak = null;
  }
  // utcasor a lista legvégén: nincs mihez kötni, ezért kihagyottként jelezzük
  if (fuggoUtcak && utcasok.length) kihagyott.push(utcasok[utcasok.length - 1].sor);
  return { szakaszok, kihagyott, utcasok, indulo, cel };
}

/** Egy pontsor hossza méterben. */
function trackLengthOf(pts) {
  let h = 0;
  for (let i = 1; i < pts.length; i++) {
    h += metersBetween(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
  }
  return h;
}

/** Egy úton a ponthoz legközelebbi szelvénykő-szakasz. */
function legkozelebbiSzelvenyen(net, ri, pont) {
  let best = null;
  for (let i = 0; i < net.segRoad.length; i++) {
    if (net.segRoad[i] !== ri) continue;
    const km = net.segKm[i];
    if (!isFinite(km)) continue;
    const p = projectToSegment(pont.lat, pont.lon, net.aLat[i], net.aLon[i], net.bLat[i], net.bLon[i]);
    if (!best || p.distance < best.tav) {
      best = { seg: i, tav: p.distance, km: km + p.t * (net.segLen ? net.segLen[i] : 0) };
    }
  }
  return best;
}

/**
 * Összekötés két szakasz között a megadott (szövegből kiolvasott) átvezető
 * utakon. Ha egyik sem köti össze a két véget, null.
 */
function atvezetoVonal(net, honnan, hova, utszamok, maxTav = 4000) {
  for (const u of utszamok || []) {
    const ri = utIndexe(net, u);
    if (ri < 0) continue;
    const a = legkozelebbiSzelvenyen(net, ri, honnan);
    const b = legkozelebbiSzelvenyen(net, ri, hova);
    if (!a || !b || a.tav > maxTav || b.tav > maxTav) continue;
    const lo = Math.min(a.km, b.km);
    const hi = Math.max(a.km, b.km);
    const arr = [];
    for (let i = 0; i < net.segRoad.length; i++) {
      if (net.segRoad[i] !== ri) continue;
      const km = net.segKm[i];
      if (!isFinite(km) || km < lo || km > hi) continue;
      arr.push(i);
    }
    if (!arr.length) continue;
    arr.sort((x, y) => net.segKm[x] - net.segKm[y]);
    const pts = arr.map((i) => ({ lat: net.aLat[i], lon: net.aLon[i] }));
    const utolso = arr[arr.length - 1];
    pts.push({ lat: net.bLat[utolso], lon: net.bLon[utolso] });
    if (a.km > b.km) pts.reverse();
    return { ut: net.roads[ri], pts };
  }
  return null;
}

/** Egy út vonala két szelvényérték (méter) között, a megadott irányban. */
function szakaszVonalKm(net, ri, kmTol, kmIg) {
  const lo = Math.min(kmTol, kmIg);
  const hi = Math.max(kmTol, kmIg);
  const arr = [];
  for (let i = 0; i < net.segRoad.length; i++) {
    if (net.segRoad[i] !== ri) continue;
    const km = net.segKm[i];
    if (!isFinite(km) || km < lo || km > hi) continue;
    arr.push(i);
  }
  if (!arr.length) return [];
  arr.sort((x, y) => net.segKm[x] - net.segKm[y]);
  const pts = arr.map((i) => ({ lat: net.aLat[i], lon: net.aLon[i] }));
  const utolso = arr[arr.length - 1];
  pts.push({ lat: net.bLat[utolso], lon: net.bLon[utolso] });
  if (kmTol > kmIg) pts.reverse();
  return pts;
}

/**
 * Átvezetés a két szakasz SAJÁT útjain, a csomópontig.
 *
 * A szelvényadatban nincsenek csomópontok: az egyik út a szelvényénél
 * véget ér, a másik máshol kezdődik, és eddig egyenes kötötte össze a
 * kettőt — a térképen ez levágta a kanyart. Itt megkeressük, hol kerül
 * egymáshoz legközelebb a két út, és odáig az utakon megyünk végig.
 *
 * @returns {Array<{lat:number, lon:number}>|null}
 */
const CSOMO_TAV = 400;        // ennél távolabb a két út nem csomópont
const CSOMO_SETA = 2500;      // ennyit megyünk legfeljebb az úton a csomópontig
const CSOMO_HEZAG = 4000;     // ekkora hézagnál már nem csomópontról van szó

function csomopontVonal(net, honnan, hova, utA, utB) {
  const ra = utIndexe(net, utA);
  const rb = utIndexe(net, utB);
  if (ra < 0 || rb < 0 || ra === rb) return null;

  const legvonal = metersBetween(honnan.lat, honnan.lon, hova.lat, hova.lon);
  // Nagy hézagnál nem csomópont hiányzik, hanem egy egész szakasz: ilyenkor
  // a „legközelebbi találkozás” könnyen a fél ország másik végén lenne.
  if (legvonal > CSOMO_HEZAG) return null;

  const aEleje = legkozelebbiSzelvenyen(net, ra, honnan);
  const bVege = legkozelebbiSzelvenyen(net, rb, hova);
  if (!aEleje || !bVege) return null;

  // Csak a két szakaszvég SZELVÉNYE körüli pontok jöhetnek szóba. Enélkül
  // két párhuzamos út (pl. M0 és M5) bárhol „legközelebb kerülhet”, és
  // tízkilométeres kitérő keletkezne.
  const pontok = (ri, km0) => {
    const ki = [];
    for (let i = 0; i < net.segRoad.length; i++) {
      if (net.segRoad[i] !== ri || !isFinite(net.segKm[i])) continue;
      if (Math.abs(net.segKm[i] - km0) > CSOMO_SETA) continue;
      ki.push({ lat: net.aLat[i], lon: net.aLon[i], km: net.segKm[i] });
    }
    return ki;
  };
  const A = pontok(ra, aEleje.km);
  const B = pontok(rb, bVege.km);
  if (!A.length || !B.length) return null;

  let best = null;
  for (const a of A) {
    for (const b of B) {
      const d = metersBetween(a.lat, a.lon, b.lat, b.lon);
      if (!best || d < best.d) best = { d, a, b };
    }
  }
  // csak akkor van értelme, ha a két út tényleg összeér, és közelebb,
  // mint amilyen messze a két szakaszvég van egymástól
  if (!best || best.d > CSOMO_TAV || best.d >= legvonal) return null;

  // A vonalat közvetlenül a szelvényértékekből építjük. (Visszakereséssel
  // nem lehet: a csomópont közelében a másik út kerülhet közelebb, és
  // akkor azt az utat kapnánk vissza.)
  const egyik = szakaszVonalKm(net, ra, aEleje.km, best.a.km);
  const masik = szakaszVonalKm(net, rb, best.b.km, bVege.km);
  const pts = [...egyik, ...masik];
  if (pts.length < 2) return null;
  // józansági próbák: a kerülő nem lehet sokszorosa a légvonalnak, és a
  // végének tényleg a következő szakasz elejénél kell lennie
  if (trackLengthOf(pts) > Math.max(1500, legvonal * 2.5)) return null;
  const veg = pts[pts.length - 1];
  if (metersBetween(veg.lat, veg.lon, hova.lat, hova.lon) > 1200) return null;
  return pts;
}

/**
 * Nyomvonal a szakaszlistából, a betöltött úthálózat alapján.
 *
 * Osztott pályánál (autópálya) ugyanarra a szelvényre két vonal is esik.
 * Ezért vonalanként csoportosítunk, és azt választjuk, amelyik a megadott
 * tartományt a legjobban lefedi — így nem cikcakkozik a két pálya között.
 *
 * @returns {{pts: Array<{lat:number, lon:number}>, reszek: Array, hiany: Array}}
 */
/**
 * Útszámok összehasonlítása. A listában és az adatban eltérhet a kis- és
 * nagybetű, a szóköz, és a „j.”/„sz.” toldalék — ezektől eltekintünk.
 */
export const normUtszam = (s) => String(s == null ? '' : s).trim().toLowerCase()
  .replace(/\s*(j\.?|sz\.?)\s*(út|ut)?\s*$/, '')
  .replace(/[\s.]/g, '');

/** Hányadik útszám ez a hálózatban (robusztus egyezéssel)? */
export function utIndexe(net, utszam) {
  if (!net || !net.roads) return -1;
  const pontos = net.roads.indexOf(utszam);
  if (pontos >= 0) return pontos;
  const keresett = normUtszam(utszam);
  if (!keresett) return -1;
  return net.roads.findIndex((r) => normUtszam(r) === keresett);
}

/**
 * Két pont közötti vonal a szelvényjelekből — ha mindkettő UGYANARRA az
 * útra esik. Csomópontokat ez nem tud (a szelvénykövek útszámonként külön
 * vonalat adnak), de a gyakori esetre — „kattints a szakasz elejére, majd a
 * végére ugyanazon az úton” — pont ez kell, és hálózat nélkül is megy.
 *
 * @returns {Array<{lat:number, lon:number}>|null} a köztes pontok, vagy null
 */
export function utvonalEgyUton(net, a, b, maxTav = 90) {
  if (!net || !net.count) return null;
  const ha = lookupRoad(net, a.lat, a.lon, maxTav);
  const hb = lookupRoad(net, b.lat, b.lon, maxTav);
  if (!ha || !hb || ha.meters == null || hb.meters == null) return null;
  if (normUtszam(ha.utszam) !== normUtszam(hb.utszam)) return null;

  const ri = net.segRoad[ha.seg];
  const lo = Math.min(ha.meters, hb.meters);
  const hi = Math.max(ha.meters, hb.meters);
  if (hi - lo < 30) return null;              // túl közel: nincs mit követni

  // osztott pályánál a két végpont más vonalra eshet: azt a vonalat
  // választjuk, amelyik a tartományt jobban lefedi
  const jeloltek = new Set([
    net.segLine ? net.segLine[ha.seg] : 0,
    net.segLine ? net.segLine[hb.seg] : 0,
  ]);
  let best = null;
  for (const ln of jeloltek) {
    const arr = [];
    for (let i = 0; i < net.segRoad.length; i++) {
      if (net.segRoad[i] !== ri) continue;
      if (net.segLine && net.segLine[i] !== ln) continue;
      const km = net.segKm[i];
      if (!isFinite(km) || km < lo || km > hi) continue;
      arr.push(i);
    }
    if (!best || arr.length > best.length) best = arr;
  }
  if (!best || !best.length) return null;
  best.sort((x, y) => net.segKm[x] - net.segKm[y]);

  // növekvő szelvény szerint: az első pont a kisebb szelvényhez tartozik
  const pts = [];
  for (const i of best) pts.push({ lat: net.aLat[i], lon: net.aLon[i] });
  const utolso = best[best.length - 1];
  pts.push({ lat: net.bLat[utolso], lon: net.bLon[utolso] });
  if (ha.meters > hb.meters) pts.reverse();
  return pts;
}

export function utvonalSzelvenyekbol(net, szakaszok) {
  const pts = [];
  const reszek = [];
  const hiany = [];
  if (!net || !net.count) return { pts, reszek, hiany };

  let elozoUt = null;           // az előző szakasz útszáma (a csomóponthoz)
  for (const sz of szakaszok) {
    const ri = utIndexe(net, sz.ut);
    if (ri < 0) {
      hiany.push({ ...sz, ok: 'nincs ilyen útszám a betöltött adatban' });
      continue;
    }
    const lo = Math.min(sz.tol, sz.ig) * 1000;
    const hi = Math.max(sz.tol, sz.ig) * 1000;

    // vonalanként gyűjtjük a tartományba eső szakaszokat
    const vonalak = new Map();
    for (let i = 0; i < net.segRoad.length; i++) {
      if (net.segRoad[i] !== ri) continue;
      const km = net.segKm[i];
      if (!isFinite(km) || km < lo || km > hi) continue;
      const kulcs = net.segLine ? net.segLine[i] : 0;
      let arr = vonalak.get(kulcs);
      if (!arr) { arr = []; vonalak.set(kulcs, arr); }
      arr.push(i);
    }
    if (!vonalak.size) {
      hiany.push({ ...sz, ok: 'erre a szelvénytartományra nincs adat' });
      continue;
    }

    // a legtöbb szakaszt adó vonal nyer (osztott pályánál az egyik oldal)
    let best = null;
    for (const arr of vonalak.values()) if (!best || arr.length > best.length) best = arr;
    best.sort((a, b) => net.segKm[a] - net.segKm[b]);

    const resz = [];
    for (const i of best) resz.push({ lat: net.aLat[i], lon: net.aLon[i] });
    const utolso = best[best.length - 1];
    resz.push({ lat: net.bLat[utolso], lon: net.bLon[utolso] });
    if (sz.tol > sz.ig) resz.reverse();

    let hossz = 0;
    for (let i = 1; i < resz.length; i++) {
      hossz += metersBetween(resz[i - 1].lat, resz[i - 1].lon, resz[i].lat, resz[i].lon);
    }
    // a szakaszok közötti ugrás: a csomópont a két szelvénykő között van,
    // ezért pár száz méter természetes; a nagyobb hézagot jelezzük
    let ugras = pts.length
      ? Math.round(metersBetween(pts[pts.length - 1].lat, pts[pts.length - 1].lon, resz[0].lat, resz[0].lon))
      : 0;

    // Ha a listában szövegesen ott az átvezető út („Tata - 8139. sz. út -
    // Komárom”), azon vezetjük át — különben hosszú egyenes maradna.
    let atvezetve = null;
    if (ugras > 1500 && sz.atvezeto && sz.atvezeto.length) {
      const hid = atvezetoVonal(net, pts[pts.length - 1], resz[0], sz.atvezeto);
      if (hid && hid.pts.length > 1) {
        pts.push(...hid.pts);
        atvezetve = hid.ut;
        ugras = Math.round(metersBetween(
          hid.pts[hid.pts.length - 1].lat, hid.pts[hid.pts.length - 1].lon,
          resz[0].lat, resz[0].lon
        ));
        reszek.push({
          ut: hid.ut, tol: null, ig: null, atvezetes: true,
          pontok: hid.pts.length, hossz: trackLengthOf(hid.pts), ugras: 0,
        });
      }
    }
    // Ha maradt hézag, a két szakasz SAJÁT útjain vezetünk át a csomópontig.
    // Enélkül egy egyenes vágná le a kanyart a térképen.
    let csomopont = false;
    if (!atvezetve && ugras > 250 && pts.length && elozoUt) {
      const vonal = csomopontVonal(net, pts[pts.length - 1], resz[0], elozoUt, sz.ut);
      if (vonal && vonal.length > 1) {
        pts.push(...vonal);
        csomopont = true;
        ugras = Math.round(metersBetween(
          vonal[vonal.length - 1].lat, vonal[vonal.length - 1].lon,
          resz[0].lat, resz[0].lon
        ));
        reszek.push({
          ut: `${elozoUt} → ${sz.ut}`, tol: null, ig: null, atvezetes: true, csomopont: true,
          pontok: vonal.length, hossz: trackLengthOf(vonal), ugras: 0,
        });
      }
    }
    // kezdet: hányadik pontnál kezdődik ez a szakasz a teljes vonalban —
    // ide fűzhető be utólag a belterületi (utcás) átvezetés
    // kert: amekkora szakaszt az engedély kér — ha ennél jóval rövidebb
    // épült meg, az úthálózati adat hiányos ezen az úton
    reszek.push({
      ...sz, pontok: resz.length, hossz, ugras, atvezetve, csomopont,
      kert: Math.round(Math.abs(sz.ig - sz.tol) * 1000),
      kezdet: pts.length,
    });
    pts.push(...resz);
    elozoUt = sz.ut;
  }
  return { pts, reszek, hiany };
}
