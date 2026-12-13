#!/usr/bin/env node
// Az ország összes szintbeni vasúti átjárója, tömör állományban.
//
// MIÉRT KELL
//
// Túlméretes szerelvénnyel az átjáró külön kockázat: a felsővezeték
// magassága korlátoz, a bukkanón a hosszú, alacsony rakomány felülhet, és
// elakadás esetén azonnal értesíteni kell a vasutat. Az útvonalon előre
// kell tudni, hol lesz átjáró — ezért az adat az alkalmazással együtt
// utazik, és offline is megvan.
//
// MI EZ AZ ADAT, ÉS MI NEM
//
// Forrás: OpenStreetMap (ODbL). Közösségi adat: a hely jó, de a
// biztosítás módja hiányozhat vagy elavulhat, és a FELSŐVEZETÉK
// MAGASSÁGÁT NEM TARTALMAZZA. A villamosítottság a vasútvonal címkéjéből
// jön, tehát vonalszintű: azt mondja meg, hogy VAN felsővezeték, nem azt,
// hogy milyen magasan. A hiteles forrás a helyszíni tábla, illetve a MÁV
// Pályaműködtetési Zrt. nyilvántartása.
//
//   node eszkozok/vasutiatjarok.mjs [-o adatok/vasutiatjarok.json]
//
// Hálózat kell hozzá (Overpass). A tárolóban a GitHub Actions futtatja.

import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..');

const argv = process.argv.slice(2);
const oIdx = argv.indexOf('-o');
const ki = oIdx > -1 ? argv[oIdx + 1] : path.join(appDir, 'adatok', 'vasutiatjarok.json');

// Próbából más kiszolgálóra (és rövidebb várakozásra) irányítható.
const KISZOLGALOK = (process.env.UB_OVERPASS || [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
].join(',')).split(',').filter(Boolean);

// Az Overpass-kiszolgálók kérik, hogy a kliens megnevezze magát. Csak az
// alkalmazás neve kerül bele — személyes adat nem.
const UGYNOK = 'utvonalbejaras-adatfrissito (OSM adatfrissites, GitHub Actions)';

// Hányszor kerüljük körbe a kiszolgálókat, és mennyit várunk a körök
// között. Az Overpass ingyenes kvótás: a 429 azt jelenti, hogy most
// nincs szabad hely, pár perc múlva viszont van. Türelmesnek kell lenni,
// mert ez a munkafolyamat havonta egyszer fut.
const KOROK = (process.env.UB_OVERPASS_KOROK || '0,60,180,420')
  .split(',').map(Number);

// A csomópont maga adja a helyet; a rajta átmenő vasúti vonalról jön az
// üzemeltető, a villamosítottság és a vonalszám, a közúti vonalról pedig
// az útszám és az útfajta.
const TORZS = `
node["railway"~"^(level_crossing|crossing)$"](SZURO)->.atj;
way(bn.atj)["railway"]["railway"!~"^(platform|abandoned|razed|proposed|construction)$"]->.sin;
way(bn.atj)["highway"]->.ut;
(.atj; .sin; .ut;);
out body;`;

// Elsőre az ország határa szerint kérdezünk. Az `area` feloldása a
// lekérdezés legdrágább része, és néha magától elhasal — ezért van
// tartalékban egy befoglaló téglalapos változat. Az utóbbi a határ
// túloldaláról is behoz átjárókat; ezt a kiírt állomány jelzi.
const LEKERDEZESEK = [
  {
    nev: 'országhatár szerint',
    bbox: false,
    q: `[out:json][timeout:900];
area["ISO3166-1"="HU"][admin_level=2]->.hu;`
      + TORZS.replace('SZURO', 'area.hu'),
  },
  {
    nev: 'befoglaló téglalappal (tartalék)',
    bbox: true,
    q: `[out:json][timeout:900];`
      + TORZS.replace('SZURO', '45.74,16.11,48.59,22.91'),
  },
];

const varj = (mp) => new Promise((r) => setTimeout(r, mp * 1000));

/** Egy kiszolgáló megkérdezése. */
async function lekerdez(url, lekerdezes) {
  const t0 = Date.now();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'user-agent': UGYNOK,
    },
    body: 'data=' + encodeURIComponent(lekerdezes.q),
    signal: AbortSignal.timeout(960000),
  });
  const szoveg = await res.text();
  if (!res.ok) {
    // a 429 és az 504 a kvóta, illetve a túlterhelés jelzése — ezeknél
    // érdemes várni és újrapróbálni, nem más kiszolgálóra ugrani
    const e = new Error('HTTP ' + res.status
      + (szoveg ? ' — ' + szoveg.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) : ''));
    e.varhato = res.status === 429 || res.status === 504 || res.status === 503;
    throw e;
  }
  if (!szoveg.trim().startsWith('{')) {
    throw new Error('nem JSON válasz: ' + szoveg.slice(0, 200).replace(/\s+/g, ' '));
  }
  const adat = JSON.parse(szoveg);
  // 200-as válasz is lehet hibás: az Overpass ilyenkor `remark` mezőben
  // mondja meg, mi a baj, és nincs benne `elements`. Ezt eddig csak egy
  // érthetetlen „Cannot read properties of undefined” jelezte.
  if (!Array.isArray(adat.elements)) {
    const miert = adat.remark || JSON.stringify(adat).slice(0, 200);
    const e = new Error('a kiszolgáló nem adott adatot: ' + miert);
    e.varhato = /rate_limited|too many|slot|load|timed out|memory/i.test(miert);
    throw e;
  }
  console.log(`  ${url.split('/')[2]}: ${adat.elements.length} elem, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return adat;
}

/**
 * Letöltés: minden lekérdezésváltozatra körbejárjuk a kiszolgálókat, és
 * a körök között várunk. Az Overpass ingyenes kvótás — a 429 nem végleges
 * hiba, csak annyit jelent, hogy most nincs szabad hely.
 */
async function letolt() {
  let utolso = null;
  for (const lekerdezes of LEKERDEZESEK) {
    console.log(`\n=== lekérdezés ${lekerdezes.nev}`);
    // Ha az előző körben csak olyan hiba jött, amin a várakozás nem
    // segít (rossz név, hibás lekérdezés), nincs értelme perceket várni.
    let erdemesVarni = true;
    for (const [kor, varakozas] of KOROK.entries()) {
      if (varakozas) {
        const mennyi = erdemesVarni ? varakozas : 5;
        console.log(`  …${mennyi} s várakozás a ${kor + 1}. kör előtt`);
        await varj(mennyi);
      }
      erdemesVarni = false;
      for (const url of KISZOLGALOK) {
        try {
          console.log(`  ${kor + 1}. kör — ${url.split('/')[2]}`);
          const adat = await lekerdez(url, lekerdezes);
          adat.__bbox = lekerdezes.bbox;
          return adat;
        } catch (e) {
          console.warn(`    nem sikerült: ${e.message}`);
          if (e.varhato) erdemesVarni = true;
          utolso = e;
        }
      }
    }
    console.warn(`  ez a lekérdezés egyik kiszolgálón sem ment át`);
  }
  throw utolso || new Error('egyetlen Overpass-kiszolgáló sem válaszolt');
}

/* ------------------------------------------------------- feldolgozás */

/** Villamosítottság egy számba: 0 nincs, 1 felsővezeték, 2 egyéb, 3 ismeretlen. */
function villamos(t) {
  const e = String(t.electrified || '').toLowerCase();
  if (!e) return 3;
  if (e === 'no') return 0;
  if (e === 'contact_line' || e === 'yes' || e === 'overhead') return 1;
  return 2;
}

/** A sorompó fajtája a crossing:barrier címkéből. */
const SOROMPO = { no: 'nincs sorompó', half: 'félsorompó', full: 'teljes sorompó', double_half: 'kettős félsorompó', gate: 'kapu' };

const szotar = () => {
  const lista = [];
  const index = new Map();
  return {
    lista,
    idx(ertek) {
      const v = ertek == null || ertek === '' ? null : String(ertek);
      if (v === null) return -1;
      if (!index.has(v)) { index.set(v, lista.length); lista.push(v); }
      return index.get(v);
    },
  };
};

const adat = await letolt();

const csomopontok = [];
const vonalak = new Map();   // way id -> tags
for (const e of adat.elements) {
  if (e.type === 'node') csomopontok.push(e);
  else if (e.type === 'way') vonalak.set(e.id, { tags: e.tags || {}, nodes: e.nodes || [] });
}
console.log(`csomópont: ${csomopontok.length}, vonal: ${vonalak.size}`);

// melyik csomóponthoz milyen vonalak tartoznak
const sinek = new Map();
const utak = new Map();
for (const [, w] of vonalak) {
  const vasut = !!w.tags.railway;
  for (const n of w.nodes) {
    const cel = vasut ? sinek : utak;
    if (!cel.has(n)) cel.set(n, []);
    cel.get(n).push(w.tags);
  }
}

const uzemSz = szotar();
const vonalSz = szotar();
const utSz = szotar();
const sorompoSz = szotar();

const sor = [];
let villDb = 0;
let utszamDb = 0;
let sorompoDb = 0;

for (const n of csomopontok) {
  const t = n.tags || {};
  const sinTags = sinek.get(n.id) || [];
  const utTags = utak.get(n.id) || [];
  // villamos vasút (HÉV, villamos) külön jelölés nélkül is bekerül, de a
  // gyalogos átkelőt kihagyjuk: oda szerelvény úgysem megy
  if (t.railway === 'crossing' && !utTags.some((u) => u.highway && u.highway !== 'footway' && u.highway !== 'path')) continue;

  const sinT = sinTags[0] || {};
  const utT = utTags.find((u) => u.ref) || utTags[0] || {};

  const vill = villamos(sinT);
  if (vill === 1) villDb += 1;
  const utszam = utT.ref || null;
  if (utszam) utszamDb += 1;
  const sorompo = SOROMPO[String(t['crossing:barrier'] || '').toLowerCase()] || null;
  if (sorompo) sorompoDb += 1;

  sor.push({
    id: n.id,
    lat: Math.round(n.lat * 1e5) / 1e5,
    lon: Math.round(n.lon * 1e5) / 1e5,
    vill,
    volt: Number(sinT.voltage) || 0,
    uzem: uzemSz.idx(sinT.operator),
    vonal: vonalSz.idx(sinT['railway:ref'] || sinT.ref),
    ut: utSz.idx(utszam),
    sorompo: sorompoSz.idx(sorompo),
    fenyjelzo: t['crossing:light'] === 'yes' ? 1 : 0,
    nev: t.name || t.ref || null,
    vagany: Number(t['railway:track_ref']) || 0,
  });
}

sor.sort((a, b) => a.lat - b.lat || a.lon - b.lon);

const oszlop = (f) => sor.map(f);
const ki_adat = {
  verzio: 1,
  keszult: new Date().toISOString().slice(0, 10),
  forras: 'OpenStreetMap közreműködők',
  licenc: 'ODbL 1.0',
  // ha a tartalék lekérdezés futott le, a határ túloldaláról is van benne átjáró
  teglalappal: !!adat.__bbox || undefined,
  figyelmeztetes: 'Közösségi adat. A biztosítás módja hiányozhat vagy elavulhat; '
    + 'a felsővezeték magasságát NEM tartalmazza. A hiteles forrás a helyszíni tábla.'
    + (adat.__bbox ? ' Ez a változat befoglaló téglalappal készült, ezért a határ '
      + 'túloldaláról is tartalmaz átjárókat.' : ''),
  darab: sor.length,
  uzemeltetok: uzemSz.lista,
  vonalak: vonalSz.lista,
  utak: utSz.lista,
  sorompok: sorompoSz.lista,
  id: oszlop((r) => r.id),
  lat: oszlop((r) => r.lat),
  lon: oszlop((r) => r.lon),
  vill: oszlop((r) => r.vill),
  volt: oszlop((r) => r.volt),
  uzem: oszlop((r) => r.uzem),
  vonal: oszlop((r) => r.vonal),
  ut: oszlop((r) => r.ut),
  sorompo: oszlop((r) => r.sorompo),
  feny: oszlop((r) => r.fenyjelzo),
  vagany: oszlop((r) => r.vagany),
  nev: oszlop((r) => r.nev),
};

if (sor.length < 1000) {
  console.error(`Gyanúsan kevés átjáró (${sor.length}) — az állományt nem írom ki.`);
  process.exit(1);
}

mkdirSync(path.dirname(ki), { recursive: true });
writeFileSync(ki, JSON.stringify(ki_adat));
const kb = (n) => (n / 1024).toFixed(0) + ' kB';
console.log(`\nkész: ${path.relative(appDir, ki)} — ${sor.length} átjáró, ${kb(JSON.stringify(ki_adat).length)}`);
console.log(`  felsővezeték alatt: ${villDb}`);
console.log(`  útszámmal:          ${utszamDb}`);
console.log(`  sorompó megadva:    ${sorompoDb}`);
console.log(`  üzemeltetők:        ${uzemSz.lista.slice(0, 6).join(', ')}${uzemSz.lista.length > 6 ? ' …' : ''}`);
console.log(`  vonalszámok:        ${vonalSz.lista.length} különböző`);
