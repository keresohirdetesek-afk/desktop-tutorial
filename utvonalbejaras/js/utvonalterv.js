// Útkövetés online útvonaltervezővel — NAP-adat nélkül is.
//
// A NAP úthálózati állománnyal az app offline, a készüléken számol utat.
// Csakhogy azt a fájlt le kell tölteni, be kell tölteni, és eszközönként
// külön. Ha ez nincs meg, a rajzolt vonal egyenes szakaszokból áll.
//
// Ezért van egy második, kényelmesebb út: egy nyilvános útvonaltervező
// (OSRM, OpenStreetMap-adatból). Két pont koordinátáját elküldjük neki, és
// visszaadja a közöttük vezető út vonalát.
//
// FONTOS, és ezért kapcsolható:
//   - a két pont koordinátája elhagyja a készüléket (maga a bejárás, a
//     fotók és minden más nem),
//   - internet kell hozzá,
//   - a szolgáltatás ingyenes, de nem garantált: ha nem válaszol, a vonal
//     egyenes marad, és az app ezt ki is írja,
//   - az útszámot és a km szelvényt NEM tudja — az továbbra is a NAP-adat
//     dolga.
//
// Alapból ki van kapcsolva; a felhasználó kapcsolja be a szerkesztőben.

const ROUTER_ALAP = 'https://router.project-osrm.org';

// a FOSSGIS példánya tartaléknak: a demó kiszolgáló gyakran korlátoz
const ROUTER_TARTALEK = 'https://routing.openstreetmap.de/routed-car';

/** Saját (céges) OSRM-kiszolgáló is megadható — és a tesztek is ezt használják. */
function router() {
  try { return localStorage.getItem('onlineUtUrl') || ROUTER_ALAP; } catch (_) { return ROUTER_ALAP; }
}

/** A sorban próbálandó kiszolgálók: a sajáté/alapé az elsőbbség. */
function routerek() {
  const elso = router();
  return elso === ROUTER_ALAP ? [ROUTER_ALAP, ROUTER_TARTALEK] : [elso];
}
const TIMEOUT_MS = 7000;
const SNAP_TIMEOUT_MS = 3500;   // koppintásnál ennyit érdemes legfeljebb várni
const SZUNET_MS = 120000;       // a néma kiszolgálót ennyi ideig nem kérdezzük újra
const MAX_PAIR_KM = 200;     // ennél távolabbi két pont biztosan félrekoppintás

// Melyik kiszolgáló hallgatott el és meddig pihentetjük. Enélkül MINDEN
// koppintás újra végigvárta volna az összes időkorlátot — így tűnt úgy,
// mintha a rajzolás nem csinálna semmit.
const nemaIg = new Map();
const elerheto = (url) => !(nemaIg.get(url) > Date.now());
const elhallgatott = (url) => nemaIg.set(url, Date.now() + SZUNET_MS);
const megszolalt = (url) => nemaIg.delete(url);

/** Csak próbálkozásra érdemes kiszolgálók. */
function eloRouterek() {
  return routerek().filter(elerheto);
}

/** Van-e most olyan tervező, amit érdemes megkérdezni. */
export function tervezoElerheto() {
  return onlineRouting() && eloRouterek().length > 0;
}

export function onlineRouting() {
  try { return localStorage.getItem('onlineUt') === '1'; } catch (_) { return false; }
}

export function setOnlineRouting(on) {
  try { localStorage.setItem('onlineUt', on ? '1' : '0'); } catch (_) {}
}

/** Lekérés időkorláttal — a szerkesztő nem állhat meg egy lassú válasz miatt. */
async function egyKeres(url, idokorlat = TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), idokorlat);
  try {
    const res = await fetch(url, { signal: ctrl.signal, mode: 'cors' });
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.code === 'Ok' ? data : null;
  } catch (_) {
    return null;              // nincs net, lassú válasz, elutasított kérés
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lekérés az összes ismert tervezővel, sorban: a nyilvános példányok
 * gyakran túlterheltek, ilyenkor a következő még válaszolhat.
 * @param {(alap: string) => string} utvonal az adott kiszolgálóhoz tartozó cím
 */
async function ask(utvonal, idokorlat = TIMEOUT_MS) {
  for (const alap of eloRouterek()) {
    const data = await egyKeres(utvonal(alap), idokorlat);
    if (data) { megszolalt(alap); return data; }
    elhallgatott(alap);
  }
  return null;
}

const coord = (p) => `${Number(p.lon).toFixed(6)},${Number(p.lat).toFixed(6)}`;

const kmBetween = (a, b) => {
  const dLat = (b.lat - a.lat) * 111.32;
  const dLon = (b.lon - a.lon) * 111.32 * Math.cos(((a.lat + b.lat) / 2 * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
};

/**
 * A ponthoz legközelebbi út pontja.
 * @returns {{lat, lon, nev}|null}
 */
export async function snapOnline(pt) {
  if (!onlineRouting() || pt == null || pt.lat == null) return null;
  // koppintáskor fut: rövidebb időkorláttal, hogy ne álljon meg a rajzolás
  const data = await ask((alap) => `${alap}/nearest/v1/driving/${coord(pt)}?number=1`,
    SNAP_TIMEOUT_MS);
  const w = data && data.waypoints && data.waypoints[0];
  if (!w || !Array.isArray(w.location)) return null;
  // ha az út messzebb van 120 méternél, ne rángassuk oda a pontot
  if (w.distance != null && w.distance > 120) return null;
  return { lat: w.location[1], lon: w.location[0], nev: w.name || '' };
}

/**
 * A két pont között vezető út vonala.
 * @returns {Array<{lat, lon}>|null} a KÖZBENSŐ pontok (a két végpont nélkül),
 *   vagy null, ha nincs útvonal / nincs válasz.
 */
export async function routeOnline(from, to) {
  if (!onlineRouting() || !from || !to) return null;
  if (kmBetween(from, to) > MAX_PAIR_KM) return null;

  const data = await ask((alap) => `${alap}/route/v1/driving/${coord(from)};${coord(to)}`
    + '?overview=full&geometries=geojson&alternatives=false&steps=false');
  const route = data && data.routes && data.routes[0];
  const line = route && route.geometry && route.geometry.coordinates;
  if (!Array.isArray(line) || line.length < 2) return null;

  // A geometria a két végponttal kezdődik és végződik; a hívó maga teszi le
  // a végpontot, ezért csak a közbenső pontok kellenek.
  const mid = line.slice(1, -1)
    .filter((c) => Array.isArray(c) && c.length >= 2)
    .map((c) => ({ lat: c[1], lon: c[0] }));
  return mid;
}

/**
 * Egy durva pontsor ráillesztése a valódi úthálózatra (OSRM „match”).
 *
 * Miért kell: az országos szelvényadatban kilométerenként van egy pont, a
 * köztük lévő vonal egyenes. Egyenes úton ez nem látszik, kanyarban és
 * csomópontnál viszont levágja a kanyart. Az illesztés a megadott pontokra
 * ráhúzza a tényleges útvonalat, így a vonal az utat követi.
 *
 * Ami nem sikerül, az marad az eredeti pontokkal — félig illesztett vonal
 * is jobb, mint a semmi, de a hívó megtudja, mennyi sikerült.
 *
 * @param {Array<{lat:number, lon:number}>} pts
 * @param {(arany:number) => void} [halad] előrehaladás 0..1
 * @returns {Promise<{pts:Array, illesztett:number, osszes:number}|null>}
 */
export async function illesztOnline(pts, halad) {
  if (!onlineRouting() || !Array.isArray(pts) || pts.length < 2) return null;
  const DARAB = 90;              // az OSRM egy kérésben 100 pontot enged
  const ki = [];
  let sikeres = 0;
  let adag = 0;
  for (let i = 0; i < pts.length - 1; i += DARAB - 1) {
    const resz = pts.slice(i, i + DARAB);
    if (resz.length < 2) break;
    adag += 1;
    const coords = resz.map(coord).join(';');
    // a szelvénykövek pár tíz méterre is lehetnek az úttengelytől
    const sugarak = resz.map(() => 60).join(';');
    const data = await ask((alap) => `${alap}/match/v1/driving/${coords}`
      + `?overview=full&geometries=geojson&radiuses=${sugarak}&gaps=ignore&tidy=false`);
    const m = data && data.matchings && data.matchings[0];
    const vonal = m && m.geometry && m.geometry.coordinates;
    if (Array.isArray(vonal) && vonal.length > 1) {
      for (const c of vonal) ki.push({ lat: c[1], lon: c[0], illesztett: true });
      sikeres += 1;
    } else {
      // ez az adag nem ment: maradjanak az eredeti pontjai
      for (const q of resz) ki.push({ lat: q.lat, lon: q.lon });
    }
    if (halad) halad(Math.min(1, (i + DARAB) / pts.length));
  }
  if (!ki.length) return null;
  return { pts: ki, illesztett: sikeres, osszes: adag };
}

export const ROUTER_HOST = 'router.project-osrm.org';
