// A vasúti átjárók letöltője — a hibakezelés és az újrapróbálás.
//
// A letöltő havonta egyszer fut, a CI-ben, hálózaton. Amikor elhasal,
// későn derül ki, ezért itt mock kiszolgálóval végigmérjük azokat az
// eseteket, amik éles futásban előjöttek:
//
//   • 200-as válasz `elements` nélkül, `remark` mezővel (eddig ettől egy
//     érthetetlen „Cannot read properties of undefined” jött),
//   • HTTP 429 (az Overpass ingyenes kvótája betelt),
//   • nem létező kiszolgáló (DNS-hiba),
//   • a gyanúsan kevés találat visszautasítása.

import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const eszkoz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'eszkozok', 'vasutiatjarok.mjs');
const munka = mkdtempSync(path.join(tmpdir(), 'atjaro-'));

/** Egy átjáró + a hozzá tartozó vasúti és közúti vonal. */
function mintaElemek(db) {
  const e = [];
  for (let i = 0; i < db; i++) {
    e.push({ type: 'node', id: 1000 + i, lat: 47 + i / 10000, lon: 19 + i / 10000,
      tags: { railway: 'level_crossing', 'crossing:barrier': 'full' } });
    e.push({ type: 'way', id: 5000 + i, nodes: [1000 + i],
      tags: { railway: 'rail', electrified: 'contact_line', voltage: '25000', ref: '1', operator: 'MÁV' } });
    e.push({ type: 'way', id: 9000 + i, nodes: [1000 + i], tags: { highway: 'secondary', ref: '81' } });
  }
  return e;
}

/** Mock Overpass: a `valaszok` sorban fogynak, az utolsó ismétlődik. */
function szerver(valaszok) {
  let n = 0;
  const kapott = [];
  const s = createServer((req, res) => {
    let test = '';
    req.on('data', (c) => { test += c; });
    req.on('end', () => {
      // a törzs `data=<urlencode-olt lekérdezés>` alakban jön
      kapott.push({
        ugynok: req.headers['user-agent'] || '',
        test: decodeURIComponent((test.split('data=')[1] || '').replace(/\+/g, ' ')),
      });
      const v = valaszok[Math.min(n++, valaszok.length - 1)];
      res.writeHead(v.statusz, { 'content-type': v.tipus || 'application/json' });
      res.end(typeof v.test === 'string' ? v.test : JSON.stringify(v.test));
    });
  });
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r({ s, kapott, port: s.address().port })));
}

const futtat = (env) => new Promise((r) => {
  execFile(process.execPath, [eszkoz, '-o', path.join(munka, 'ki.json')],
    { env: { ...process.env, UB_OVERPASS_KOROK: '0,1,1', ...env }, timeout: 60000 },
    (err, kiment, hibaKi) => r({ kod: err ? (err.code ?? 1) : 0, kiment, hibaKi }));
});

/* ------------- 1. 200-as válasz `elements` nélkül: érthető hibaüzenet */
{
  const a = await szerver([{ statusz: 200, test: { version: 0.6, remark: 'runtime error: Query timed out' } }]);
  const r = await futtat({ UB_OVERPASS: `http://127.0.0.1:${a.port}/api/interpreter` });
  a.s.close();
  ok(r.kod !== 0, 'hibás válasz után is sikerrel tért vissza');
  const sz = r.kiment + r.hibaKi;
  ok(/nem adott adatot/.test(sz), 'nem mondja meg, hogy nem jött adat: ' + sz.slice(-300));
  ok(/Query timed out/.test(sz), 'nem írja ki a kiszolgáló indokát (remark): ' + sz.slice(-300));
  ok(!/Cannot read properties/.test(sz), 'még mindig a nyers JS-hiba jön: ' + sz.slice(-300));
}

/* ------------------ 2. HTTP 429 után a következő kiszolgáló megmenti */
{
  const rossz = await szerver([{ statusz: 429, tipus: 'text/html', test: '<html><body>Too Many Requests</body></html>' }]);
  const jo = await szerver([{ statusz: 200, test: { version: 0.6, elements: mintaElemek(1200) } }]);
  const r = await futtat({
    UB_OVERPASS: `http://127.0.0.1:${rossz.port}/a,http://127.0.0.1:${jo.port}/b`,
  });
  rossz.s.close(); jo.s.close();
  ok(r.kod === 0, 'a második kiszolgálóval sem sikerült: ' + (r.hibaKi || '').slice(-300));
  ok(/HTTP 429/.test(r.kiment + r.hibaKi), 'nem jelzi a 429-et');
  const ki = JSON.parse(readFileSync(path.join(munka, 'ki.json'), 'utf8'));
  ok(ki.darab === 1200, 'nem a mock adatát írta ki: ' + ki.darab);
  ok(ki.vill[0] === 1 && ki.sorompok.includes('teljes sorompó'),
    'a feldolgozás elromlott: ' + JSON.stringify({ vill: ki.vill[0], s: ki.sorompok }));
  ok(!ki.teglalappal, 'az országhatáros lekérdezést téglalaposnak jelöli');
  ok(/utvonalbejaras/.test(jo.kapott[0].ugynok), 'nem nevezi meg magát: ' + jo.kapott[0].ugynok);
  ok(/area\["ISO3166-1"="HU"\]/.test(jo.kapott[0].test), 'nem az országhatáros lekérdezés ment ki');
}

/* --------- 3. nem létező kiszolgáló: nem áll meg, megy a következőre */
{
  const jo = await szerver([{ statusz: 200, test: { version: 0.6, elements: mintaElemek(1100) } }]);
  const r = await futtat({
    UB_OVERPASS: `https://nincs-ilyen-kiszolgalo.invalid/api,http://127.0.0.1:${jo.port}/b`,
  });
  jo.s.close();
  ok(r.kod === 0, 'DNS-hiba után feladta: ' + (r.hibaKi || '').slice(-300));
}

/* ------- 4. ha az országhatáros nem megy, a téglalapos a tartalék */
{
  // minden kör minden kiszolgálóján `remark` jön, amíg a téglalapos nem jön
  let latottArea = 0;
  const a = await szerver([{ statusz: 200, test: { version: 0.6, remark: 'runtime error: area is not available' } }]);
  // a mock a lekérdezés szövege alapján dönt
  a.s.removeAllListeners('request');
  a.s.on('request', (req, res) => {
    let test = '';
    req.on('data', (c) => { test += c; });
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      if (/ISO3166-1/.test(test)) {
        latottArea++;
        res.end(JSON.stringify({ version: 0.6, remark: 'runtime error: area is not available' }));
      } else {
        res.end(JSON.stringify({ version: 0.6, elements: mintaElemek(1300) }));
      }
    });
  });
  const r = await futtat({ UB_OVERPASS: `http://127.0.0.1:${a.port}/api/interpreter` });
  a.s.close();
  ok(r.kod === 0, 'a tartalék lekérdezés nem futott le: ' + (r.hibaKi || '').slice(-400));
  ok(latottArea >= 3, 'nem próbálta elégszer az országhatáros lekérdezést: ' + latottArea);
  const ki = JSON.parse(readFileSync(path.join(munka, 'ki.json'), 'utf8'));
  ok(ki.darab === 1300, 'nem a tartalék adatát írta ki: ' + ki.darab);
  ok(ki.teglalappal === true, 'nem jelzi, hogy téglalappal készült');
  ok(/határ/.test(ki.figyelmeztetes), 'a figyelmeztetés nem említi a határt');
}

/* ------------------------ 5. gyanúsan kevés találat: nem írjuk felül */
{
  const a = await szerver([{ statusz: 200, test: { version: 0.6, elements: mintaElemek(7) } }]);
  const r = await futtat({ UB_OVERPASS: `http://127.0.0.1:${a.port}/api/interpreter` });
  a.s.close();
  ok(r.kod !== 0, 'hét átjáróval is kiírta volna az állományt');
  ok(/kevés átjáró/.test(r.kiment + r.hibaKi), 'nem mondja meg, miért nem írta ki');
}

rmSync(munka, { recursive: true, force: true });
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ átjáró-letöltő: nincs hiba');
process.exit(hiba.length ? 1 : 0);
