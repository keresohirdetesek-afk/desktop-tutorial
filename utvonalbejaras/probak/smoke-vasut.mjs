// Szintbeni vasúti átjárók az útvonalon.
//
// Az adat az OpenStreetMapből jön, és a CI tölti le havonta. A próba a
// `vasutiatjarok-proba.json` állománnyal dolgozik (6 átjáró, valódi
// koordinátákkal), hogy a logika a valódi adat nélkül is mérhető legyen.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
import { readFileSync } from 'node:fs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const PROBA = JSON.parse(readFileSync(new URL('vasutiatjarok-proba.json', import.meta.url), 'utf8'));

const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1100, height: 800 } })).newPage();
p.on('pageerror', (e) => hiba.push('pageerror: ' + e.message));

// a próbaadatot a lapba sütjük, ahogy az egyfájlos változat is teszi
await p.addInitScript((d) => { window.__UB_VASUT = d; }, PROBA);
await p.goto('http://127.0.0.1:8099/probak/mag-pelda.html');
await p.waitForFunction(() => window.__kesz, null, { timeout: 30000 });

/* ------------------------------------------------- 1. betöltődik-e */
{
  const r = await p.evaluate(async () => {
    window.__mag = await window.__utvonalMag();
    return window.__mag.vasutAdatInfo();
  });
  ok(r.darab === 6, 'nem a próbaadat töltődött be: ' + JSON.stringify(r));
  ok(/\d{4}-\d{2}-\d{2}/.test(r.keszult || ''), 'nincs adatdátum: ' + r.keszult);
}

/* --------------------- 2. az útvonal mentén lévőket találja meg */
{
  const r = await p.evaluate(async () => {
    // az M1 mentén nyugatról keletre: két átjárónak kell az út mellett lennie
    const vonal = [
      { lat: 47.68281, lon: 17.89337 },
      { lat: 47.63500, lon: 17.64200 },
    ];
    const a = await window.__mag.atjarok(vonal, 200);
    // olyan vonal, ami messze van mindentől
    const b = await window.__mag.atjarok([{ lat: 46.1, lon: 20.9 }, { lat: 46.2, lon: 21.0 }], 200);
    return { a, bDb: b.length };
  });
  ok(r.a.length === 2, 'nem a két M1-es átjárót találta: ' + r.a.length);
  ok(r.bDb === 0, 'messzi útvonalra is talált átjárót: ' + r.bDb);
  const elso = r.a[0];
  ok(elso.tavolsag <= 5, 'az útvonalon lévő átjáró távolsága nem nulla körüli: ' + elso.tavolsag);
  ok(elso.vonal === '1', 'rossz vonalszám: ' + elso.vonal);
  ok(elso.villamos === true, 'nem jelzi a felsővezetéket');
  ok(/felsővezeték/.test(elso.szoveg || ''), 'a szövegben nincs benne a felsővezeték: ' + elso.szoveg);
  ok(elso.uzemelteto === 'MÁV', 'rossz üzemeltető: ' + elso.uzemelteto);
  console.log(`   (${r.a.length} átjáró az útvonalon — „${elso.szoveg}”)`);
}

/* ------------------------- 3. sorrend: a vonal eleje felől haladva */
{
  const r = await p.evaluate(async () => {
    const vonal = [
      { lat: 47.68281, lon: 17.89337 },
      { lat: 47.63500, lon: 17.64200 },
    ];
    const elore = await window.__mag.atjarok(vonal, 200);
    const vissza = await window.__mag.atjarok(vonal.slice().reverse(), 200);
    return { elore: elore.map((x) => x.utvonalon), vissza: vissza.map((x) => x.utvonalon) };
  });
  ok(r.elore[0] <= r.elore[1], 'nem a haladás szerint sorrendez: ' + JSON.stringify(r.elore));
  ok(r.vissza[0] <= r.vissza[1], 'visszafelé sem a haladás szerint sorrendez: ' + JSON.stringify(r.vissza));
}

/* ------------------------------ 4. útszám és szelvény a NAP adatból */
{
  const r = await p.evaluate(async () => {
    const a = await window.__mag.atjarok([
      { lat: 47.68281, lon: 17.89337 }, { lat: 47.63500, lon: 17.64200 }], 200);
    return a.map((x) => ({ utszam: x.utszam, szelveny: x.szelveny, hely: x.hely }));
  });
  const vanSzelveny = r.filter((x) => x.szelveny);
  ok(vanSzelveny.length > 0,
    'egyik átjáróhoz sem jött ki útszám és szelvény a NAP adatból: ' + JSON.stringify(r));
  console.log(`   (NAP-szelvény ${vanSzelveny.length}/${r.length} átjáróhoz: `
    + vanSzelveny.map((x) => x.hely).join(', ') + ')');
}

/* ----------------------------------- 5. ponthoz legközelebbi átjáró */
{
  const r = await p.evaluate(async () => {
    const kozel = await window.__mag.atjaroPontnal(47.68290, 17.89340, 200);
    const tavol = await window.__mag.atjaroPontnal(46.0, 21.5, 200);
    return { kozel, tavol };
  });
  ok(r.kozel && r.kozel.tavolsag < 30, 'nem találta a közeli átjárót: ' + JSON.stringify(r.kozel));
  ok(r.tavol === null, 'messzi pontra is adott átjárót: ' + JSON.stringify(r.tavol));
}

/* ------- 6. a nem villamosított és a hiányzó adat is helyesen látszik */
{
  const r = await p.evaluate(async () => {
    const a = await window.__mag.atjarok([{ lat: 46.8999, lon: 19.6999 }, { lat: 46.9001, lon: 19.7001 }], 200);
    return a[0];
  });
  ok(r && r.villamos === false, 'nem villamosítottat villamosítottnak mond');
  ok(r && /nem villamosított/.test(r.szoveg), 'rossz szöveg: ' + (r && r.szoveg));
  ok(r && r.sorompo === null, 'hiányzó sorompóadatot kitalál: ' + (r && r.sorompo));
}

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ vasúti átjárók: nincs hiba');
process.exit(hiba.length ? 1 : 0);
