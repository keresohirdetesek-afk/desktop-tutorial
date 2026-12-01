// Utcás átvezetés a Közút szakaszlistájából.
//
// Az engedélyben a két szelvényezett szakasz közé néha utcanevek kerülnek:
//
//   81 45 -> 27 km
//   Mór, Ipar u. - Hammerstein u. - Mester u. - Gyár u. - Deák Ferenc u.
//   81 26 -> 2 km
//
// Ezek belterületi utak: a NAP országos szelvényadatában nincsenek benne,
// ezért eddig egyenes maradt a helyükön. Itt a nyílt térképadatból
// (OpenStreetMap) kérjük le a megnevezett utcák vonalát, és a két szakasz
// vége között CSAK ezeken az utcákon keresünk utat. Ha nem áll össze,
// inkább nem rajzolunk semmit — a félrevezető vonalnál jobb a figyelmeztetés.
//
// Hálózat kell hozzá, ezért ugyanaz a kapcsoló vonatkozik rá, mint az
// online útkövetésre: „Online kiegészítés”.

// Több kiszolgáló: a nyilvános Overpass-példányok rendszeresen túlterheltek
// vagy épp karbantartás alatt állnak. Sorban próbáljuk őket, az első
// használható válasz nyer. (Saját példány a beállításban megadható.)
// A kumi.systems példányt a Private.coffee vette át: ugyanaz a kiszolgáló,
// ezért csak egyszer szerepel. A maps.mail.ru tükröt kivettük: a Firefox
// nyomkövetés-védelme eleve blokkolja, és nem szeretnénk oda küldeni a
// bejárás koordinátáit.
const UTCA_OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const IDOKORLAT_MS = 12000;      // ennyi után a kiszolgáló úgyis túlterhelt
const LEPCSO_MS = 2500;          // ennyi várakozás után indul a következő kiszolgáló
const MIN_SUGAR = 3000;          // ekkora körben mindenképpen keresünk
const MAX_SUGAR = 8000;          // ennél nagyobb kört nem kérdezünk le
const KERULO_SZOROZO = 6;        // ennél hosszabb út nem lehet az átvezetés

function overpassUrlak() {
  try {
    const sajat = localStorage.getItem('utadatUrl');
    if (sajat) return [sajat, ...UTCA_OVERPASS.filter((u) => u !== sajat)];
  } catch (_) { /* privát ablak */ }
  return UTCA_OVERPASS.slice();
}

/* ------------------------------------------------------------ nevek */

/** Összehasonlításhoz: kisbetű, egy szóköz, pont nélkül. */
function utcaNorm(s) {
  return String(s || '').toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
}

// az „út” és az „utca” ugyanaz a fajta — az engedély és az OSM gyakran eltér
const UTCA_FAJTA = { utca: 'u', út: 'u', ut: 'u', körút: 'krt', krt: 'krt' };
const fajta = (szo) => UTCA_FAJTA[szo] || szo;

/**
 * Egyezik-e az OSM utcaneve a listában megadottal.
 * „Hammerstein utca” illeszkedik a „Hammerstein Richárd utca” névre is,
 * mert az engedélyben gyakran rövidítve szerepel.
 */
export function utcaEgyezik(osmNev, kertNev) {
  const n = utcaNorm(osmNev);
  const k = utcaNorm(kertNev);
  if (!n || !k) return false;
  if (n === k) return true;
  const nw = n.split(' ');
  const kw = k.split(' ');
  if (nw.length < 2 || kw.length < 2) return false;
  if (fajta(nw[nw.length - 1]) !== fajta(kw[kw.length - 1])) return false;
  const nBase = nw.slice(0, -1);
  const kBase = kw.slice(0, -1);
  return kBase.every((w) => nBase.includes(w));
}

/**
 * Overpass névszűrő a kért utcákhoz: a név eleje a megnevezés fajtaszó
 * nélküli része („Deák Ferenc utca” → „Deák Ferenc”), így a kiszolgáló
 * csak ezeket az utakat küldi vissza — pár kilobájtot, nem megabájtokat.
 */
export function nevSzuro(nevek) {
  const tagok = [];
  for (const n of nevek) {
    const szavak = utcaNorm(n).split(' ');
    const alap = (szavak.length > 1 ? szavak.slice(0, -1) : szavak).join(' ');
    if (!alap) continue;
    // a reguláris kifejezés különleges jeleit és az idézőjelet semlegesítjük
    const biztos = alap.replace(/[\\^$.*+?()[\]{}|"]/g, '\\$&');
    if (!tagok.includes(biztos)) tagok.push(biztos);
  }
  // kis- és nagybetű mindegy: az OSM nevei nagybetűvel kezdődnek
  return `^(${tagok.join('|')})[ -]`;
}

/* ------------------------------------------------------- geometria */

const UTCA_DEG = Math.PI / 180;

function tavolsag(a, b) {
  const dLat = (b.lat - a.lat) * 110574;
  const dLon = (b.lon - a.lon) * 111320 * Math.cos(((a.lat + b.lat) / 2) * UTCA_DEG);
  return Math.hypot(dLat, dLon);
}

/** Csomópont-kulcs: kb. 1 méteres rácsra kerekítve. */
const csomo = (lat, lon) => `${lat.toFixed(5)},${lon.toFixed(5)}`;

/* ---------------------------------------------------------- lekérés */

/** Egy kiszolgáló megkérdezése. A hiba okát is visszaadjuk, hogy kiírhassuk. */
async function egyKerdes(url, query) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), IDOKORLAT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query),
    });
    if (!res.ok) {
      return { ok: false, miert: res.status === 429 || res.status === 504
        ? 'a szolgáltató túlterhelt' : 'HTTP ' + res.status };
    }
    const data = await res.json();
    if (!data || !Array.isArray(data.elements)) return { ok: false, miert: 'érthetetlen válasz' };
    return { ok: true, data };
  } catch (e) {
    return { ok: false, miert: e && e.name === 'AbortError' ? 'időtúllépés' : 'nem érhető el' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lekérdezés a kiszolgálók sorban próbálásával.
 * @returns {{data?: object, miert?: string}}
 */
// A néma kiszolgálót nem kérdezzük újra azonnal: egy beolvasás két
// lekérést is indít, és nincs értelme mindegyiknél végigvárni az időkorlátot.
const utcaNemaIg = new Map();
const UTCA_SZUNET_MS = 120000;

const hostNev = (url) => { try { return new URL(url).hostname; } catch (_) { return url; } };

/**
 * Lekérdezés lépcsőzetes indítással: az elsőt rögtön elküldjük, és ha pár
 * másodperc alatt nem jön válasz, a következőt is — nem egymás után
 * végigvárva. Az első használható válasz nyer.
 *
 * Egymás utáni próbálgatással négy néma kiszolgáló négyszer húsz
 * másodpercet jelentett; így a leggyorsabb válasz ideje a mérvadó.
 * @returns {{data?: object, miert?: string}}
 */
async function overpassKerdes(query) {
  const urlak = overpassUrlak().filter((u) => !(utcaNemaIg.get(u) > Date.now()));
  const pihenok = overpassUrlak().filter((u) => utcaNemaIg.get(u) > Date.now());
  const okok = pihenok.map((u) => `${hostNev(u)}: az előbb sem válaszolt`);
  if (!urlak.length) return { miert: okok.join('; '), nemProbaltuk: true };

  return new Promise((resolve) => {
    let kesz = false;
    let hatra = urlak.length;
    const idozitok = [];
    const vege = (v) => {
      if (kesz) return;
      kesz = true;
      for (const t of idozitok) clearTimeout(t);
      resolve(v);
    };
    urlak.forEach((url, i) => {
      idozitok.push(setTimeout(async () => {
        if (kesz) return;
        const r = await egyKerdes(url, query);
        if (kesz) return;
        if (r.ok) { utcaNemaIg.delete(url); vege({ data: r.data }); return; }
        utcaNemaIg.set(url, Date.now() + UTCA_SZUNET_MS);
        okok.push(`${hostNev(url)}: ${r.miert}`);
        hatra -= 1;
        if (hatra <= 0) vege({ miert: okok.join('; ') });
      }, i * LEPCSO_MS));
    });
  });
}

/* ------------------------------------------------------------- út */

/** Legrövidebb út a gráfban (Dijkstra, kis gráfra elég egy egyszerű kupac). */
function legrovidebb(elek, start, cel) {
  const tav = new Map([[start, 0]]);
  const elozo = new Map();
  const kesz = new Set();
  // kis halmaz: egyszerű minimumkeresés is elég gyors (pár ezer csomópont)
  const varo = new Set([start]);
  while (varo.size) {
    let n = null;
    for (const v of varo) if (n === null || tav.get(v) < tav.get(n)) n = v;
    varo.delete(n);
    if (n === cel) break;
    kesz.add(n);
    for (const [szomszed, hossz] of (elek.get(n) || [])) {
      if (kesz.has(szomszed)) continue;
      const uj = tav.get(n) + hossz;
      if (!tav.has(szomszed) || uj < tav.get(szomszed)) {
        tav.set(szomszed, uj);
        elozo.set(szomszed, n);
        varo.add(szomszed);
      }
    }
  }
  if (!tav.has(cel)) return null;
  const ut = [cel];
  let n = cel;
  while (elozo.has(n)) { n = elozo.get(n); ut.push(n); }
  ut.reverse();
  return { ut, hossz: tav.get(cel) };
}

/**
 * A megnevezett utcákból álló vonal a két pont között.
 * A válasz feldolgozása külön, hogy hálózat nélkül is próbálható legyen.
 * Siker esetén `pts`-szel tér vissza, különben `hiba`-val — hogy a
 * felhasználó megtudja, miért nem sikerült, és mit tegyen.
 * @returns {{pts?: Array, hossz?: number, utcak?: string[],
 *            hiba?: string, talalt: string[], hianyzo: string[]}}
 */
export function utcaVonalbol(data, nevek, honnan, hova) {
  if (!data || !Array.isArray(data.elements)) {
    return { hiba: 'nincs-valasz', talalt: [], hianyzo: nevek.slice() };
  }

  const elek = new Map();
  const pont = new Map();            // csomókulcs → {lat, lon}
  const talaltUtcak = new Set();
  const hozzaad = (a, b, h) => {
    if (!elek.has(a)) elek.set(a, []);
    elek.get(a).push([b, h]);
  };

  for (const el of data.elements) {
    if (el.type !== 'way' || !el.tags || !Array.isArray(el.geometry)) continue;
    const nev = el.tags.name;
    if (!nev) continue;
    const kert = nevek.find((n) => utcaEgyezik(nev, n));
    if (!kert) continue;
    talaltUtcak.add(nev);
    const g = el.geometry;
    for (let i = 1; i < g.length; i++) {
      const a = csomo(g[i - 1].lat, g[i - 1].lon);
      const b = csomo(g[i].lat, g[i].lon);
      if (a === b) continue;
      pont.set(a, { lat: g[i - 1].lat, lon: g[i - 1].lon });
      pont.set(b, { lat: g[i].lat, lon: g[i].lon });
      const h = tavolsag(g[i - 1], g[i]);
      hozzaad(a, b, h);
      // az egyirányúságot szándékosan nem nézzük: a kísérő útvonalát
      // rajzoljuk, nem navigálunk — a táblák a helyszínen döntenek
      hozzaad(b, a, h);
    }
  }
  // melyik kért utcanévhez nem találtunk semmit — ez a leggyakoribb ok
  const talalt = [...talaltUtcak];
  const hianyzo = nevek.filter((n) => !talalt.some((t) => utcaEgyezik(t, n)));
  const alap = { talalt, hianyzo };
  if (!pont.size) return { ...alap, hiba: 'nincs-utca' };

  // a két vége: a szakaszvégekhez legközelebbi csomópont
  const legkozelebbi = (p) => {
    let best = null;
    for (const [kulcs, c] of pont) {
      const t = tavolsag(p, c);
      if (!best || t < best.t) best = { kulcs, t, c };
    }
    return best;
  };
  const a = legkozelebbi(honnan);
  const b = legkozelebbi(hova);
  if (!a || !b || a.kulcs === b.kulcs) return { ...alap, hiba: 'nem-all-ossze' };

  const ut = legrovidebb(elek, a.kulcs, b.kulcs);
  if (!ut) return { ...alap, hiba: 'nem-all-ossze' };

  // józansági próba: az átvezetés nem lehet sokszorosa a légvonalnak
  const legvonal = Math.max(120, tavolsag(honnan, hova));
  if (ut.hossz > legvonal * KERULO_SZOROZO) {
    return { ...alap, hiba: 'tul-hosszu', hossz: Math.round(ut.hossz) };
  }

  return {
    ...alap,
    pts: ut.ut.map((k) => pont.get(k)),
    hossz: Math.round(ut.hossz),
    utcak: talalt,
  };
}

/**
 * Utcás átvezetés lekérése és megrajzolása.
 * @param {{telepules?: string, nevek: string[]}} atvezetes
 * @param {{lat:number, lon:number}} honnan  az előző szakasz vége
 * @param {{lat:number, lon:number}} hova    a következő szakasz eleje
 */
export async function utcaVonal(atvezetes, honnan, hova) {
  const nevek = (atvezetes && atvezetes.nevek) || [];
  const ures = { hiba: 'nincs-valasz', talalt: [], hianyzo: nevek.slice() };
  if (!nevek.length) return ures;
  if (!honnan || !hova || honnan.lat == null || hova.lat == null) return ures;

  const kozep = { lat: (honnan.lat + hova.lat) / 2, lon: (honnan.lon + hova.lon) / 2 };
  // A kitérő sokkal hosszabb lehet, mint a két szakaszvég távolsága: Móron
  // az ipari utcák másfél kilométerre vannak a 81-estől, és egy szűk körből
  // épp azok maradtak ki. A névszűrő miatt a nagyobb kör sem drága.
  const sugar = Math.min(MAX_SUGAR, Math.max(MIN_SUGAR, Math.round(tavolsag(honnan, hova) * 3)));
  const hely = `${sugar},${kozep.lat.toFixed(6)},${kozep.lon.toFixed(6)}`;
  const szuro = nevSzuro(nevek);

  // Ha tudjuk a település nevét, elsőként a településen belül keresünk:
  // ez pontosan az a terület, amiről az engedély beszél.
  let valasz = { data: null };
  const telepules = (atvezetes.telepules || '').trim();
  if (telepules) {
    const t = telepules.replace(/["\\]/g, '');
    const r = await overpassKerdes(`[out:json][timeout:15];
area[name="${t}"][boundary=administrative]->.t;
way(area.t)[highway][name~"${szuro}",i];
out geom;`);
    if (r.data && r.data.elements.length) valasz = r;
    else if (r.miert) valasz = r;                 // nem jött válasz: ne kérdezzünk újra
  }

  // Település nélkül (vagy ha az nem adott semmit) a hézag köré rajzolt körben.
  // CSAK a megnevezett utcákat kérjük (névszűrővel): a válasz így pár kilobájt.
  if (!valasz.data || !valasz.data.elements.length) {
    const r = await overpassKerdes(`[out:json][timeout:15];
way(around:${hely})[highway][name~"${szuro}",i];
out geom;`);
    if (r.data || !valasz.miert) valasz = r;
  }

  // Ha a szűrő nem talált semmit (pl. ékezet- vagy névforma-eltérés),
  // egyszer megpróbáljuk a teljes listát is.
  if (valasz.data && !valasz.data.elements.length) {
    const teljes = await overpassKerdes(`[out:json][timeout:15];
way(around:${hely})[highway][name];
out geom;`);
    if (teljes.data) valasz = teljes;
  }

  if (!valasz.data) return { ...ures, miert: valasz.miert };
  return utcaVonalbol(valasz.data, nevek, honnan, hova);
}
