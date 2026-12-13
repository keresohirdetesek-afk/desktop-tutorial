// Szintbeni vasúti átjárók az útvonalon.
//
// Túlméretes szerelvénnyel az átjáró külön kockázat:
//   • felsővezeték alatt magassági korlát van,
//   • a bukkanón a hosszú, alacsony rakomány felülhet,
//   • elakadás esetén azonnal értesíteni kell a vasutat — a hívható szám
//     a helyszíni táblán van.
//
// Az adat az OpenStreetMapből származik (ODbL), és az alkalmazással
// együtt érkezik, tehát offline is megvan. Közösségi adat: a HELY jó, de
// a biztosítás módja hiányozhat, és a FELSŐVEZETÉK MAGASSÁGA NINCS BENNE.
// A villamosítottság a vasútvonalról jön: azt mondja meg, hogy van
// felsővezeték, nem azt, hogy milyen magasan.

import { adatUt } from './adatalap.js';

const VASUT_ALLOMANY = () => adatUt('vasutiatjarok.json');

let vasutAdatok = null;
let vasutToltes = null;

/** Az állomány betöltése (egyszer). */
export async function vasutAdat() {
  if (vasutAdatok) return vasutAdatok;
  if (vasutToltes) return vasutToltes;
  vasutToltes = (async () => {
    try {
      // az egyfájlos változatban a lapba van sütve
      const nyers = globalThis.__UB_VASUT
        || await (await fetch(VASUT_ALLOMANY(), { cache: 'no-cache' })).json();
      vasutAdatok = nyers && nyers.darab ? nyers : null;
    } catch (_) {
      vasutAdatok = null;
    }
    return vasutAdatok;
  })();
  return vasutToltes;
}

/** Mikori az adat. */
export const vasutAdatKeszult = () => (vasutAdatok ? vasutAdatok.keszult : null);

/** Hány átjáró van az adatban. */
export const vasutAdatDarab = () => (vasutAdatok ? vasutAdatok.darab : 0);

const vasutSzotarbol = (lista, i) => (i != null && i >= 0 && lista ? lista[i] : null);

/** Egy átjáró olvasható alakban. */
function vasutiAtjaro(i) {
  const d = vasutAdatok;
  const vill = d.vill[i];
  return {
    id: d.id[i],
    lat: d.lat[i],
    lon: d.lon[i],
    nev: d.nev[i] || null,
    utszam: vasutSzotarbol(d.utak, d.ut[i]),
    vonal: vasutSzotarbol(d.vonalak, d.vonal[i]),
    uzemelteto: vasutSzotarbol(d.uzemeltetok, d.uzem[i]),
    sorompo: vasutSzotarbol(d.sorompok, d.sorompo[i]),
    fenyjelzo: !!d.feny[i],
    vagany: d.vagany[i] || null,
    villamos: vill === 1,
    villamosSzoveg: vill === 1 ? 'felsővezeték'
      : vill === 0 ? 'nem villamosított'
        : vill === 2 ? 'egyéb villamosítás' : 'nem ismert',
    feszultseg: d.volt[i] || null,
  };
}

/* ------------------------------------------------------------ mérés */

const VASUT_FOK = Math.PI / 180;

function vasutTav(aLat, aLon, bLat, bLon) {
  const dLat = (bLat - aLat) * VASUT_FOK;
  const dLon = (bLon - aLon) * VASUT_FOK * Math.cos(((aLat + bLat) / 2) * VASUT_FOK);
  return Math.hypot(dLat, dLon) * 6371000;
}

/**
 * Pont és szakasz távolsága méterben. A fok-koordinátákat előbb méterre
 * váltjuk (helyi síkon), különben a hosszúság-különbség túl nagy súlyt
 * kapna — Magyarországon egy fok hosszúság kb. 75 km, egy fok szélesség
 * viszont 111 km.
 */
function vasutSzakaszTav(p, a, b) {
  const k = Math.cos(((a.lat + b.lat) / 2) * VASUT_FOK);
  const px = p.lon * k * 111320; const py = p.lat * 110574;
  const ax = a.lon * k * 111320; const ay = a.lat * 110574;
  const bx = b.lon * k * 111320; const by = b.lat * 110574;
  const vx = bx - ax; const vy = by - ay;
  const h = vx * vx + vy * vy;
  let t = h ? ((px - ax) * vx + (py - ay) * vy) / h : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(ax + vx * t - px, ay + vy * t - py);
}

/**
 * Az útvonal mentén lévő átjárók.
 *
 * @param {Array<{lat:number,lon:number}>} pts a nyomvonal
 * @param {number} [maxTav] ennél messzebbi átjáró már nem a mi utunkon van
 * @returns {Promise<Array>} az átjárók, a vonal eleje felől sorban
 */
export async function atjarokUtvonalon(pts, maxTav = 60) {
  const d = await vasutAdat();
  if (!d || !pts || pts.length < 2) return [];

  // durva szűrés a befoglaló téglalappal, hogy ne nézzünk meg mindent
  let latMin = Infinity; let latMax = -Infinity;
  let lonMin = Infinity; let lonMax = -Infinity;
  for (const p of pts) {
    if (p.lat == null) continue;
    if (p.lat < latMin) latMin = p.lat;
    if (p.lat > latMax) latMax = p.lat;
    if (p.lon < lonMin) lonMin = p.lon;
    if (p.lon > lonMax) lonMax = p.lon;
  }
  if (!isFinite(latMin)) return [];
  const rLat = maxTav / 111320;
  const rLon = maxTav / (111320 * Math.cos(((latMin + latMax) / 2) * VASUT_FOK) || 1);
  latMin -= rLat; latMax += rLat; lonMin -= rLon; lonMax += rLon;

  // a lat szerint rendezett tömbben bináris kereséssel szűkítünk
  let lo = 0; let hi = d.darab;
  while (lo < hi) { const m = (lo + hi) >> 1; if (d.lat[m] < latMin) lo = m + 1; else hi = m; }

  const talalt = [];
  for (let i = lo; i < d.darab && d.lat[i] <= latMax; i++) {
    if (d.lon[i] < lonMin || d.lon[i] > lonMax) continue;
    const p = { lat: d.lat[i], lon: d.lon[i] };
    let legkozelebb = Infinity;
    let hol = 0;
    let megtett = 0;
    for (let j = 1; j < pts.length; j++) {
      const a = pts[j - 1]; const b = pts[j];
      if (a.lat == null || b.lat == null) continue;
      const t = vasutSzakaszTav(p, a, b);
      if (t < legkozelebb) { legkozelebb = t; hol = megtett; }
      megtett += vasutTav(a.lat, a.lon, b.lat, b.lon);
      if (legkozelebb <= 1) break;
    }
    if (legkozelebb <= maxTav) {
      talalt.push({ ...vasutiAtjaro(i), tavolsag: Math.round(legkozelebb), utvonalon: Math.round(hol) });
    }
  }
  talalt.sort((a, b) => a.utvonalon - b.utvonalon);
  return talalt;
}

/**
 * Egy ponthoz legközelebbi átjáró.
 * @returns {Promise<object|null>}
 */
export async function atjaroPontnal(lat, lon, sugar = 200) {
  const d = await vasutAdat();
  if (!d) return null;
  const rLat = sugar / 111320;
  let lo = 0; let hi = d.darab;
  const latMin = lat - rLat;
  while (lo < hi) { const m = (lo + hi) >> 1; if (d.lat[m] < latMin) lo = m + 1; else hi = m; }
  let best = null;
  for (let i = lo; i < d.darab && d.lat[i] <= lat + rLat; i++) {
    const t = vasutTav(lat, lon, d.lat[i], d.lon[i]);
    if (t <= sugar && (!best || t < best.tavolsag)) best = { ...vasutiAtjaro(i), tavolsag: Math.round(t) };
  }
  return best;
}

/** Egy mondat az átjáróról — listába, jegyzőkönyvbe. */
export function atjaroSzoveg(a) {
  if (!a) return '';
  const reszek = [];
  if (a.vonal) reszek.push(`${a.vonal}. vonal`);
  if (a.uzemelteto) reszek.push(a.uzemelteto);
  reszek.push(a.villamosSzoveg);
  if (a.sorompo) reszek.push(a.sorompo);
  else if (a.fenyjelzo) reszek.push('fénysorompó');
  if (a.vagany) reszek.push(`${a.vagany} vágány`);
  return reszek.join(' · ');
}
