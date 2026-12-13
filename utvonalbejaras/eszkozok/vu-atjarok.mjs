// Vasúti átjárók a MÁV Végrehajtási Utasításaiból (VU).
//
// MIÉRT KELL
//
// Az OpenStreetMapből tudjuk, HOL van átjáró és van-e felsővezeték. Azt
// nem tudjuk, hogy elakadás esetén KIT kell értesíteni. Ez a VU-kban
// benne van, két helyen:
//
//   • a „Mozdonyvezetők bejelentkezése” táblázatban a vonalszakasz
//     forgalomirányítója és annak telefonszáma,
//   • az útátjáró-táblázatokban soronként a „Visszajelentés helye”.
//
// A kettő összevethető: a „Visszajelentés helye” cellában lévő központ
// neve megegyezik a telefonos táblázat forgalomirányítójának nevével.
//
// MIT AD ÉS MIT NEM
//
// ADJA: vonalanként a forgalomirányító és a telefonszáma, valamint az
// útátjárók vasúti szelvényszámmal, sorompójelöléssel, a biztosítás
// módjával és a keresztezett közúttal.
//
// NEM ADJA: koordinátát. A VU vasúti szelvényben mér, mi közúti
// szelvényben — a kettő nem váltható át. Ezért a párosítás az OSM-es
// átjárókkal a VONALSZÁM alapján történik (a forgalomirányító az egész
// vonalszakaszra ugyanaz), és ahol a VU megadja a közút számát, ott
// azzal pontosítható. A hiteles, koordinátás nyilvántartás a MÁV
// Térinformatikai Rendszere (MTR) — az közérdekű adatigényléssel kérhető.
//
// HASZNÁLAT
//
//   node eszkozok/vu-atjarok.mjs --lista              a VU-k listája
//   node eszkozok/vu-atjarok.mjs --mind               letöltés + feldolgozás
//   node eszkozok/vu-atjarok.mjs <fájl.pdf> [...]     egy-egy fájl
//
// A szövegkinyeréshez a `pdftotext` kell (poppler-utils).

import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const gyoker = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------------------------------- VU-jegyzék */

// A MÁV területi igazgatóságainak oldalai, ahonnan a VU-k letölthetők.
// Nyomtatási nézet, mert az a sima HTML (nincs benne a süti-ablak).
const JEGYZEK_OLDALAK = [
  'https://www.mavcsoport.hu/print/178486',
  'https://www.mavcsoport.hu/print/178498',
  'https://www.mavcsoport.hu/print/120803',
  'https://www.mavcsoport.hu/print/120811',
  'https://www.mavcsoport.hu/print/151372',
  'https://www.mavcsoport.hu/print/178476',
];

const UGYNOK = 'utvonalbejaras-adatfrissito';

async function szoveg(cim) {
  const v = await fetch(cim, { headers: { 'User-Agent': UGYNOK } });
  if (!v.ok) throw new Error(`${v.status} ${cim}`);
  return v.text();
}

/**
 * A fájlnév elejéről a vonalszám. A MÁV következetesen így nevezi el:
 * `1_vonal_…`, `145._sz._vonal_…`, `120_szajol_…`, `130-146_…`.
 * Több vonalat is jelölhet (elágazás), ezért tömböt adunk vissza.
 */
export function vonalszamok(fajlnev) {
  // A magyar vonalszámok egy–három jegyűek, néha betűvel („30a”). A
  // fájlnév elején viszont állhat iktatószám is (40117_2022_mav_117_…),
  // ezért balról haladva az első olyan darabot vesszük, ami vonalszám
  // lehet, a négy- és többjegyű számokat átugorva. A „130-146” és az
  // „1-es” alak is előfordul.
  // A dátumot előbb kivesszük, különben a „…_2024.08.01_…” nyolcadik
  // vonalnak látszana.
  const nev = path.basename(fajlnev).replace(/\.pdf$/i, '')
    .replace(/20\d\d[._-]\d\d([._-]\d\d)?/g, '_');
  const darabok = nev.split(/[_.]/).filter(Boolean);
  // Csak az elején keressük: hátrébb már az iktatószám, a módosítás
  // sorszáma és a dátum következik. Az ismert előtagokat átugorjuk.
  const ATUGORHATO = /^(vu|vvu|pkk|mav|palya|sz|szamu|vonal|vonali|es|as|os)$/i;
  for (const darab of darabok.slice(0, 4)) {
    if (ATUGORHATO.test(darab)) continue;
    // nincs nullával kezdődő vonalszám — az ilyen iktatószám-töredék
    const szamok = darab.split('-').filter((d) => /^[1-9]\d{0,2}[a-z]?$/.test(d));
    if (szamok.length) return szamok;
    // négy- vagy többjegyű szám (iktatószám) — megyünk tovább
    if (/^\d{4,}$/.test(darab)) continue;
    // bármi más szöveg: itt már nem vonalszám jön, inkább nem találgatunk
    if (/^\d/.test(darab)) return [];
  }
  return [];
}

/** A jegyzékoldalakról összeszedett VU-k. */
export async function vuLista() {
  const talalt = new Map();
  for (const oldal of JEGYZEK_OLDALAK) {
    let html;
    try { html = await szoveg(oldal); } catch (e) { console.error(`  ! ${e.message}`); continue; }
    for (const m of html.matchAll(/href="([^"]+\.pdf)"/g)) {
      const cim = new URL(m[1], oldal).href;
      const nev = decodeURIComponent(path.basename(cim));
      if (!/vu|vegrehajtasi/i.test(nev)) continue;
      // a változásjegyzék csak a módosítás listája, nem tartalmazza a táblákat
      if (/valtozasjegyzek/i.test(nev)) continue;
      if (!talalt.has(cim)) talalt.set(cim, { cim, nev, vonalak: vonalszamok(nev) });
    }
  }
  return [...talalt.values()].sort((a, b) => a.nev.localeCompare(b.nev, 'hu'));
}

/* ------------------------------------------------- szöveggé alakítás */

export function pdfSzoveg(fajl) {
  try {
    return execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', fajl, '-'],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  } catch (e) {
    if (e.code === 'ENOENT') {
      throw new Error('Nincs `pdftotext`. Telepítés: apt-get install -y poppler-utils');
    }
    throw e;
  }
}

/* --------------------------------------- forgalomirányító + telefon */

const TELEFON = /(?:\+36|06)[\s\-/]?(?:\d{1,2})[\s\-/]?\d{3}[\s\-/]?\d{3,4}/g;

const tisztit = (s) => s.replace(/\s+/g, ' ').trim();

/**
 * A forgalomirányítók és telefonszámaik. A VU-ban több táblázat is
 * tartalmazza őket (bejelentkezés, értekező berendezések), ezért minden
 * olyan sort megnézünk, amiben van telefonszám, és a sor szöveges
 * részéből próbáljuk kiolvasni a központ nevét.
 */
export function iranyitokSzovegbol(szov) {
  const sorok = szov.split('\n');
  const ki = new Map();
  for (let i = 0; i < sorok.length; i++) {
    const tel = sorok[i].match(TELEFON);
    if (!tel) continue;
    // a név ugyanabban a sorban, vagy az előző/következő sorban van
    const kornyek = [sorok[i], sorok[i - 1] || '', sorok[i + 1] || ''];
    let nev = null;
    for (const s of kornyek) {
      // a telefonszámot előbb kivesszük, hogy a név ne nyelje be
      const n = s.replace(TELEFON, '  ');
      const m = /(\p{Lu}[\p{L}.\-]*(?:\s+[\p{L}.\-]+){0,3}\s+(?:KÖFI|KÖFE)(?:\s+\d+)?)/u.exec(n)
        || /(\p{Lu}[\p{L}.\-]*(?:\s+[\p{L}.\-]+){0,3}\s+[Kk]özpont)/u.exec(n);
      if (m) { nev = tisztit(m[1]); break; }
    }
    if (!nev) {
      const m = /(forgalomirányító|forgalmi szolgálattevő)/i.exec(kornyek.join(' '));
      if (!m) continue;
      // a sor elején álló szolgálati hely neve
      const eleje = /^\s*([A-ZÁÉÍÓÖŐÚÜŰ][^\d]{2,40}?)\s{2,}/.exec(sorok[i]);
      nev = eleje ? tisztit(eleje[1]) : tisztit(m[1]);
    }
    if (!ki.has(nev)) ki.set(nev, new Set());
    for (const t of tel) ki.get(nev).add(t.replace(/[\s\-/]+/g, '-'));
  }
  return [...ki.entries()].map(([nev, tel]) => ({ nev, telefonok: [...tel] }));
}

/* -------------------------------------------- útátjáró-táblázatok */

const FEJLEC_SZAVAK = ['Szelvény', 'Sorompó', 'Biztosítás', 'Keresztezett', 'Irányfüggőség',
  'Használhatatlanság', 'Visszajelentés'];

const SZELVENY = /^\s{0,20}(\d{2,4})\s*\+\s*(\d{1,3})\b/;

/**
 * Szakaszt jelölő sor: „Püspökladány - Báránd között”, illetve minden
 * középre zárt, egybefüggő felirat, ami végigér a táblázaton. Ezek nem
 * adatsorok, és a hasábközöket is befednék.
 */
function szakaszSor(s) {
  const t = s.trim();
  if (!t) return true;
  if (/között\s*$/.test(t)) return true;
  if (/^\d{1,3}$/.test(t)) return true;            // oldalszám
  return t.length > 24 && !/\S\s{3,}\S/.test(t);  // egy összefüggő felirat
}

/**
 * Egy táblázatblokk sorait rekordokká rendezi.
 *
 * A PDF celláiban a szöveg több sorba törik, és a szelvényszám sora
 * se az első: a „nem / 1121+24 / biztosított” mintában a cella első
 * fele a szelvény FÖLÖTT van. Ezért minden nem üres sort ahhoz a
 * szelvényhez csapunk, amelyikhez a legközelebb esik — a szakaszhatárt
 * jelölő („… – … között”) sorokon viszont nem lépünk át.
 */
function rekordok(sorok, oszlopok) {
  const szelvenySorok = [];
  sorok.forEach((s, i) => { if (SZELVENY.test(s)) szelvenySorok.push(i); });
  if (!szelvenySorok.length) return [];

  const ki = szelvenySorok.map((i) => ({ sorIndexek: [i] }));
  for (let i = 0; i < sorok.length; i++) {
    if (!sorok[i].trim() || SZELVENY.test(sorok[i])) continue;
    if (szakaszSor(sorok[i])) continue;
    if (FEJLEC_SZAVAK.some((w) => sorok[i].includes(w))) continue;
    // melyik szelvényhez a legközelebbi — szakaszhatáron nem átlépve
    let legjobb = -1; let tav = Infinity;
    szelvenySorok.forEach((sz, k) => {
      const a = Math.min(sz, i); const b = Math.max(sz, i);
      for (let j = a + 1; j < b; j++) if (/között\s*$/.test(sorok[j].trim())) return;
      const t = Math.abs(sz - i);
      if (t < tav) { tav = t; legjobb = k; }
    });
    if (legjobb >= 0 && tav <= 3) ki[legjobb].sorIndexek.push(i);
  }

  return ki.map((r) => {
    const cellak = oszlopok.map(() => []);
    for (const i of r.sorIndexek.sort((a, b) => a - b)) {
      oszlopok.forEach((o, k) => {
        const resz = sorok[i].slice(o.tol, o.ig).trim();
        if (resz) cellak[k].push(resz);
      });
    }
    return cellak.map(osszefuz);
  });
}

/**
 * A biztosítás módjának szokásos megnevezései. A cella szövege a
 * PDF-ben szó közepén is eltörhet („félsorompóva” / „l kiegészített”),
 * ezért a szóközök elhagyásával vetjük össze ezekkel: ha egyezik, a
 * teljes alakot írjuk vissza. Ami nincs a listán, az marad úgy, ahogy
 * a dokumentumban van.
 */
const SZOTAR = [
  'nem biztosított', 'Nem biztosított útátjáró', 'nem biztosított útátjáró',
  'fénysorompó', 'félsorompó', 'teljes sorompó',
  'félsorompóval kiegészített fénysorompó', 'fénysorompóval kiegészített félsorompó',
  'Önműködő fénysorompó', 'Önműködő félsorompó',
  'teljes sorompóval biztosított', 'fénysorompóval biztosított',
  'jelzőőrrel biztosított', 'sorompóval nem biztosított',
  'üzemi átjáró', 'gyalogos átkelőhely',
  'Irányfüggetlen', 'Irányfüggő', 'jelöletlen földút', 'jelöletlen út',
];
const SZOTAR_KULCS = new Map(SZOTAR.map((t) => [t.replace(/\s+/g, '').toLowerCase(), t]));

/**
 * Egy cella darabjainak összefűzése. Alapértelmezésben szóközzel — a
 * cellák túlnyomó részt szóhatáron törnek. Ha a szóközök elhagyásával
 * ismert megnevezés jön ki, azt adjuk vissza (ez javítja a szó közepén
 * eltört cellákat).
 */
function osszefuz(darabok) {
  if (!darabok.length) return '';
  const szokozzel = tisztit(darabok.join(' ')).replace(/\s*-\s*$/, '');
  const kulcs = szokozzel.replace(/\s+/g, '').toLowerCase();
  return SZOTAR_KULCS.get(kulcs) || szokozzel;
}

/**
 * Gyanús-e a cella: maradt-e benne szó közepén eltört darab. Az ilyen
 * sorokat megjelöljük, hogy kézzel ellenőrizhetők legyenek — nem
 * találgatunk helyettük.
 */
function gyanus(szoveg) {
  if (!szoveg) return false;
  if (SZOTAR_KULCS.has(szoveg.replace(/\s+/g, '').toLowerCase())) return false;
  return szoveg.split(/\s+/).some((t) => /^[a-záéíóöőúüű]{1,2}$/.test(t));
}

// A fejléc szavai. A PDF-ben el vannak törve („Visszajelenté / s helye”,
// „Keresztezet / t közút”), ezért csak az elejükre keresünk rá.
const FEJLEC = {
  szelveny: 'Szelvény',
  sorompo: 'Soromp',
  biztositas: 'Biztosít',
  kozut: 'Keresztez',
  irany: 'Irányfügg',
  hasznalhatatlan: 'Használhatatlan',
  visszajelentes: 'Visszajelent',
};

/** Hány különböző fejlécszó van ezekben a sorokban, és hol. */
function fejlecSzavak(sorok) {
  const poz = [];
  for (const [kulcs, szo] of Object.entries(FEJLEC)) {
    for (const s of sorok) {
      const i = s.indexOf(szo);
      if (i >= 0) { poz.push({ kulcs, hol: i }); break; }
    }
  }
  return poz;
}

/**
 * Az oszlophatárok a táblázat TÖRZSÉBŐL. A fejléc szavai középre
 * vannak zárva és eltörnek, ezért félrevinnének; a törzsben viszont
 * az oszlopok között végig szóköz van. Megkeressük azokat a
 * karakterpozíciókat, amelyek minden testsorban üresek — ezek a
 * hasábközök —, a köztük lévő sávok az oszlopok.
 */
function oszlophatarok(fejlecSorok, testSorok) {
  const poz = fejlecSzavak(fejlecSorok);
  if (poz.length < 4) return null;
  poz.sort((a, b) => a.hol - b.hol);

  // A hasábközöket csak a VALÓDI adatsorok alapján mérjük. A szakaszt
  // jelölő, középre zárt feliratok („Püspökladány - Báránd között”)
  // végigérnek a táblázaton, és befednék a közöket.
  const adatSorok = testSorok.filter((s) => !szakaszSor(s));
  if (adatSorok.length < 2) return null;
  const szeles = Math.max(...adatSorok.map((s) => s.length), 1);
  const foglalt = new Uint8Array(szeles);
  for (const s of adatSorok) {
    for (let i = 0; i < s.length; i++) if (s[i] !== ' ') foglalt[i] = 1;
  }
  // sávok: a legalább két karakter széles üres közök közötti részek
  const savok = [];
  let eleje = -1; let uresHossz = 0;
  for (let i = 0; i <= szeles; i++) {
    const ures = i === szeles || !foglalt[i];
    if (ures) {
      uresHossz++;
      if (eleje >= 0 && uresHossz >= 2) { savok.push({ tol: eleje, ig: i - uresHossz + 1 }); eleje = -1; }
    } else {
      if (eleje < 0) eleje = i;
      uresHossz = 0;
    }
  }
  if (eleje >= 0) savok.push({ tol: eleje, ig: szeles });
  if (savok.length < 3) return null;

  // minden fejlécszót ahhoz a sávhoz rendelünk, amelyikbe beleesik
  // (vagy amelyik a legközelebb van hozzá)
  const kulcsok = savok.map(() => null);
  for (const p of poz) {
    let k = savok.findIndex((s) => p.hol >= s.tol - 2 && p.hol <= s.ig + 2);
    if (k < 0 || kulcsok[k]) {
      // a legközelebbi MÉG SZABAD sáv — különben a korábbi fejlécszó
      // elvinné a szomszédjáét is, és egy oszlop kulcs nélkül maradna
      k = -1;
      let tav = Infinity;
      savok.forEach((s, j) => {
        if (kulcsok[j]) return;
        const t = p.hol < s.tol ? s.tol - p.hol : p.hol > s.ig ? p.hol - s.ig : 0;
        if (t < tav) { tav = t; k = j; }
      });
    }
    if (k >= 0 && !kulcsok[k]) kulcsok[k] = p.kulcs;
  }
  const ki = savok.map((s, i) => ({ kulcs: kulcsok[i], tol: s.tol, ig: s.ig }))
    .filter((o) => o.kulcs);
  return ki.length >= 3 ? ki : null;
}

/** Az összes útátjáró-táblázat egy VU szövegéből. */
export function atjarokSzovegbol(szov) {
  const sorok = szov.split('\n');
  const ki = [];
  for (let i = 0; i < sorok.length; i++) {
    // Fejléc: egy legfeljebb négy soros ablak, amiben legalább négy
    // különböző fejlécszó szerepel. A fejléc több sorba törik, és
    // nincs mindig ugyanabban a sorrendben.
    const ablak = sorok.slice(i, i + 4);
    if (fejlecSzavak(ablak).length < 4) continue;
    let fejlecVege = i;
    for (let j = i; j < i + 4 && j < sorok.length; j++) {
      if (fejlecSzavak([sorok[j]]).length) fejlecVege = j;
    }
    // A fejléc folytatódhat olyan sorokkal, amikben már nincs kulcsszó
    // („szám”, „jelölése”, „módja  t közút  g  … s helye”). Ezek addig
    // tartanak, amíg üres sor, szakaszfelirat vagy adatsor nem jön.
    for (let j = fejlecVege + 1; j < fejlecVege + 6 && j < sorok.length; j++) {
      if (!sorok[j].trim() || szakaszSor(sorok[j]) || SZELVENY.test(sorok[j])) break;
      fejlecVege = j;
    }
    const fejlec = sorok.slice(i, fejlecVege + 1);

    // a táblázat teste a fejléc után, az első olyan sorig, ami új
    // fejezetet nyit, vagy amíg sok üres sor jön egymás után
    const test = [];
    let ures = 0;
    for (let j = fejlecVege + 1; j < sorok.length; j++) {
      const s = sorok[j];
      if (/^\s*\d+(\.\d+)*\.\s+\p{L}/u.test(s) && !SZELVENY.test(s)) break;
      if (/sz\.\s*melléklet\s*$/.test(s)) break;
      if (fejlecSzavak([s]).length >= 2) break;
      if (!s.trim()) { if (++ures > 6) break; continue; }
      ures = 0;
      test.push(s);
      if (test.length > 400) break;
    }
    const oszlopok = test.length ? oszlophatarok(fejlec, test) : null;
    if (!oszlopok) { continue; }
    for (const sor of rekordok(test, oszlopok)) {
      const r = {};
      oszlopok.forEach((o, k) => { if (sor[k]) r[o.kulcs] = sor[k]; });
      if (!r.szelveny || !SZELVENY.test(' ' + r.szelveny)) continue;
      if (Object.values(r).some(gyanus)) r.bizonytalan = true;
      ki.push(r);
    }
    i = fejlecVege + test.length;
  }
  // ugyanaz az átjáró több táblázatban is szerepelhet
  const latott = new Set();
  return ki.filter((r) => {
    const k = r.szelveny + '|' + (r.kozut || '');
    if (latott.has(k)) return false;
    latott.add(k);
    return true;
  });
}

/** Egy VU feldolgozása. */
export function vuFeldolgoz(fajl, vonalak) {
  const szov = pdfSzoveg(fajl);
  return {
    fajl: path.basename(fajl),
    vonalak: vonalak || vonalszamok(fajl),
    iranyitok: iranyitokSzovegbol(szov),
    atjarok: atjarokSzovegbol(szov),
  };
}

/* ------------------------------------------------------------- futás */

const argv = process.argv.slice(2);
const kozvetlen = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (!kozvetlen) {
  // modulként betöltve nem csinálunk semmit
} else if (argv.includes('--lista')) {
  const lista = await vuLista();
  for (const v of lista) console.log(`${(v.vonalak.join(',') || '?').padEnd(10)} ${v.nev}`);
  console.log(`\n${lista.length} VU`);
} else if (argv.includes('--mind')) {
  const lista = await vuLista();
  console.log(`${lista.length} VU letöltése és feldolgozása…`);
  const munka = path.join(gyoker, '.vu-munka');
  mkdirSync(munka, { recursive: true });
  const eredmeny = [];
  for (const [n, v] of lista.entries()) {
    const cel = path.join(munka, 'vu.pdf');
    try {
      const valasz = await fetch(v.cim, { headers: { 'User-Agent': UGYNOK } });
      if (!valasz.ok) throw new Error(`HTTP ${valasz.status}`);
      writeFileSync(cel, Buffer.from(await valasz.arrayBuffer()));
      const r = vuFeldolgoz(cel, v.vonalak);
      r.cim = v.cim;
      r.fajl = v.nev;
      eredmeny.push(r);
      console.log(`  ${String(n + 1).padStart(3)}/${lista.length} ${v.vonalak.join(',') || '?'} `
        + `— ${r.atjarok.length} átjáró, ${r.iranyitok.length} irányító — ${v.nev.slice(0, 50)}`);
    } catch (e) {
      console.error(`  ${String(n + 1).padStart(3)}/${lista.length} ! ${v.nev}: ${e.message}`);
    } finally {
      rmSync(cel, { force: true });
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  rmSync(munka, { recursive: true, force: true });
  // Szándékosan NEM az `adatok/` mappába: ez nem az app adata, hanem
  // háttéranyag. Az appban nem jelenítjük meg — lásd a README-t.
  const ki = path.join(gyoker, 'dokumentumok', 'vu-atjarok.json');
  writeFileSync(ki, JSON.stringify({
    verzio: 1,
    keszult: new Date().toISOString().slice(0, 10),
    forras: 'MÁV Végrehajtási Utasítások (mavcsoport.hu)',
    figyelmeztetes: 'A VU vasúti szelvényben mér, nem közútiban — koordináta nincs benne. '
      + 'Elakadás esetén a helyszíni táblán lévő szám az irányadó.',
    vuk: eredmeny,
  }));
  const db = eredmeny.reduce((s, r) => s + r.atjarok.length, 0);
  console.log(`\nkész: dokumentumok/vu-atjarok.json · ${eredmeny.length} VU · ${db} átjáró`);
} else if (argv.length) {
  for (const f of argv) {
    if (!existsSync(f)) { console.error(`nincs meg: ${f}`); continue; }
    const r = vuFeldolgoz(f);
    console.log(`\n=== ${r.fajl}  (vonal: ${r.vonalak.join(',') || '?'})`);
    for (const i of r.iranyitok) console.log(`   ☎ ${i.nev}: ${i.telefonok.join(', ')}`);
    for (const a of r.atjarok) {
      console.log(`   ${(a.szelveny || '').padEnd(10)} ${(a.sorompo || '-').padEnd(10)} `
        + `${(a.biztositas || '-').padEnd(40)} ${(a.kozut || '-').padEnd(32)} ${a.visszajelentes || '-'}`);
    }
    console.log(`   (${r.atjarok.length} átjáró)`);
  }
} else {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8')
    .split('\n').filter((s) => s.startsWith('//')).join('\n').replace(/^\/\/ ?/gm, ''));
}
