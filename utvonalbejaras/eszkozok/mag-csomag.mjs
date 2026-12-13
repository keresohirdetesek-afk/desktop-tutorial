// Az útvonaltervező mag csomagolása — hogy más alkalmazás egy sorral
// behúzhassa, és ne kelljen újraépítenie.
//
//   node eszkozok/mag-csomag.mjs
//
// Eredmény (a `mag/` mappában):
//
//   mag/utvonalmag.js       egyetlen ES-modul, minden benne van
//   mag/adatok/*.json       a NAP adatok és a listák
//   mag/pelda.html          működő, kipróbálható példa
//   mag/OLVASSEL.md         rövid leírás az API-ról
//
// A `mag/utvonalmag.js` ugyanazokból a forrásokból készül, amiket maga az
// Útvonalbejárás használ — így a két alkalmazás nem tud szétcsúszni.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const gyoker = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const olvas = (p) => fs.readFileSync(path.join(gyoker, p), 'utf8');

// A sorrend számít: az összefűzött modulban minden egy névtérben van,
// ezért az előbb használt dolognak előbb is kell állnia.
const MODULOK = [
  'js/adatalap.js',
  'js/eov.js',
  'js/shapefile.js',
  'js/docx.js',
  'js/uthalozat.js',
  'js/db.js',
  'js/orszagos.js',
  'js/szakaszadat.js',
  'js/naviter.js',
  'js/qrdekoder.js',
  'js/qr.js',
  'js/utvonalterv.js',
  'js/utcak.js',
  'js/hatarpont.js',
  'js/vasut.js',
  'js/utadat.js',
  'js/utvonalmag.js',
];

// az utvonalmag.js `db.valami()` alakban hivatkozik a tárolóra
const DB_NEVEK = [
  'uid', 'createSession', 'saveSession', 'getSession', 'listSessions', 'deleteSession',
  'addPoint', 'updatePoints', 'deletePoints', 'getPoints',
  'saveItem', 'getItem', 'getItems', 'deleteItem', 'storageEstimate',
  'saveNetwork', 'getNetwork', 'clearNetwork',
];

// amit a csomag kifelé ad
const KIFELE = [
  'utvonalMag', 'tavolsag', 'vonalHossz',
  // a nyers építőelemek is elérhetők, ha valakinek pont az kell
  'naviterTerv', 'naviterHivatkozas', 'qrDekodol', 'qrKepbol', 'qrKamera',
  'lookupRoad', 'pointOnRoad', 'utIndexe', 'parseKijeloltUtvonal', 'utvonalSzelvenyekbol', 'buildNetwork',
  'szakaszAdat', 'szakaszInfo', 'utkozesek', 'szelvenySzoveg',
  'hatarPont', 'hatarPontok', 'meroAllomasok', 'meroUtvonalon',
  'vasutAdat', 'atjarokUtvonalon', 'atjaroPontnal', 'atjaroSzoveg',
  'wgs84ToEov', 'eovToWgs84', 'formatEov', 'szelvenyMeters', 'formatSzelveny',
  'onlineRouting', 'setOnlineRouting', 'naviterAlapAllit', 'routeOnline', 'snapOnline', 'illesztOnline',
  'adatAlapAllit', 'adatUt',
];

/** Teljes-e a modullista: nincs-e olyan hivatkozás, ami kimaradt. */
function listaEllenorzes() {
  const hianyzo = new Set();
  for (const f of MODULOK) {
    const s = olvas(f);
    const atnevezett = s.match(/^import \{[^}]*\bas\b[^}]*\} from/m);
    if (atnevezett) {
      console.error(`Átnevezett import ${f}-ban — az összefűzött változatban nem működik:\n  ${atnevezett[0]}`);
      process.exit(1);
    }
    for (const m of s.matchAll(/from\s*'\.\/([\w.-]+\.js)'/g)) {
      if (!MODULOK.includes('js/' + m[1])) hianyzo.add(`${m[1]} (kell ide: ${f})`);
    }
  }
  if (hianyzo.size) {
    console.error('Hiányzó modulok a listából:\n  ' + [...hianyzo].join('\n  '));
    process.exit(1);
  }
}

/** Ugyanaz a név kétszer? Az összefűzés után ütközne. */
function nevUtkozes(darabok) {
  const hol = new Map();
  const minta = /^(?:export\s+)?(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm;
  for (const { fajl, src } of darabok) {
    for (const m of src.matchAll(minta)) {
      const n = m[1];
      if (hol.has(n) && hol.get(n) !== fajl) {
        console.error(`Névütközés: \`${n}\` (${hol.get(n)} és ${fajl})`);
        process.exit(1);
      }
      hol.set(n, fajl);
    }
  }
}

function modulSzintaxisNelkul(src) {
  return src
    .replace(/^import[\s\S]*?from\s*'[^']*';[ \t]*\n/gm, '')
    .replace(/^import\s*'[^']*';[ \t]*\n/gm, '')
    .replace(/^export\s+default\s+[A-Za-z_$][\w$]*;[ \t]*\n/gm, '')
    .replace(/^export\s+\{[^}]*\};[ \t]*\n/gm, '')
    .replace(/^export\s+/gm, '');
}

listaEllenorzes();

const darabok = MODULOK.map((f) => ({ fajl: f, src: olvas(f) }));
nevUtkozes(darabok);

const fej = `// Útvonaltervező mag — Útvonalbejárás (utvonalbejaras.hu)
//
// Ez a fájl gépi úton készült: \`node eszkozok/mag-csomag.mjs\`.
// NE SZERKESZD — a források a tárolóban, a \`utvonalbejaras/js/\` mappában
// vannak, és onnan újra elő lehet állítani.
//
// Adat: Nemzeti Adathozzáférési Pont (NAP), CC BY 4.0. A forrásmegjelölés
// kötelező; a \`mag.forras()\` megadja a pontos szöveget.
//
// Készült: ${new Date().toISOString().slice(0, 10)}

`;

const torzs = darabok
  .map(({ fajl, src }) => `/* ======================= ${fajl} ======================= */\n\n`
    + modulSzintaxisNelkul(src).trimEnd() + '\n')
  .join('\n');

const dbNevter = `\n/* a tároló névtere (az utvonalmag.js \`db.valami()\` alakban hívja) */\nconst db = { ${DB_NEVEK.join(', ')} };\n`;

// Az adatok alapból a modul melletti `adatok/` mappából jönnek, bárhonnan
// is húzzák be a fájlt.
const adatBeallitas = `
/* Az adatállományok alapból a modul MELLETTI mappából jönnek (a közzétett
   oldalon ez a /adatok/), bárhonnan is húzza be valaki ezt a fájlt. Ha
   máshová tetted őket, egy sorral átállítható:

     import { adatAlapAllit } from '.../utvonalmag.js';
     adatAlapAllit('https://www.utvonalbejaras.hu/adatok/');
*/
try { adatAlapAllit(new URL('../adatok/', import.meta.url).href); } catch (_) { /* régi böngésző */ }
`;

const lab = `\nexport {\n  ${KIFELE.join(',\n  ')},\n};\n\nexport default utvonalMag;\n`;

const ki = fej + torzs + dbNevter + adatBeallitas + lab;

const magDir = path.join(gyoker, 'mag');
fs.mkdirSync(magDir, { recursive: true });
fs.writeFileSync(path.join(magDir, 'utvonalmag.js'), ki);

// Az adatállományokat NEM másoljuk ide: a közzétett oldalon a mag mellett,
// a /adatok/ mappában vannak, és a modul onnan tölti őket. Így nem kerül
// 4 megabájtnyi másolat a tárolóba. A `--onallo <mappa>` kapcsolóval kérhető
// olyan csomag, amiben az adatok is benne vannak (átmásoláshoz).
const ADATOK = ['szelvenyjelek.json', 'szakaszadatok.json', 'hataratkelok.json', 'meroallomasok.json'];
let adatMeret = 0;
for (const a of ADATOK) adatMeret += fs.statSync(path.join(gyoker, 'adatok', a)).size;

const onalloIdx = process.argv.indexOf('--onallo');
if (onalloIdx > -1) {
  const cel = process.argv[onalloIdx + 1];
  if (!cel) { console.error('--onallo után a célmappa kell'); process.exit(1); }
  fs.mkdirSync(path.join(cel, 'adatok'), { recursive: true });
  // önálló csomagban a modul melletti adatok/ mappa a jó
  fs.writeFileSync(path.join(cel, 'utvonalmag.js'),
    ki.replace("new URL('../adatok/', import.meta.url)", "new URL('adatok/', import.meta.url)"));
  for (const a of ADATOK) {
    fs.copyFileSync(path.join(gyoker, 'adatok', a), path.join(cel, 'adatok', a));
  }
  for (const f of ['OLVASSEL.md', 'pelda.html']) {
    const forras = path.join(magDir, f);
    if (fs.existsSync(forras)) fs.copyFileSync(forras, path.join(cel, f));
  }
  console.log(`önálló csomag: ${cel}`);
}

// minden exportált név tényleg létezik-e a csomagban
for (const n of KIFELE) {
  const van = new RegExp(`^(?:async\\s+)?(?:function|class|const|let|var)\\s+${n}\\b`, 'm').test(torzs);
  if (!van) {
    console.error(`A kifelé adott \`${n}\` nincs meg a csomagban.`);
    process.exit(1);
  }
}

const kb = (n) => (n / 1024).toFixed(0) + ' kB';
console.log(`kész: mag/utvonalmag.js ${kb(ki.length)} · adatok ${kb(adatMeret)} · ${MODULOK.length} modul`);
