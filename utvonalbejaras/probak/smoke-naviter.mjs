// Az engedély QR-kódja: a Közút saját tervének letöltése és megrajzolása.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const LINK = 'https://naviter.kozut.hu/manual-planning?externalPlanId=7ee6f724-eb16-4607-af2b-698eff0f737e';

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const p = await ctx.newPage();
p.on('pageerror', (e) => hiba.push('pageerror: ' + e.message));
await p.addInitScript(() => {
  localStorage.setItem('tileUrl', 'http://127.0.0.1:8097/{z}/{x}/{y}.png');
  localStorage.setItem('varazslo', '0');
  localStorage.setItem('helyMod', 'gps');
  localStorage.setItem('naviterUrl', 'http://127.0.0.1:8092');
});
await p.goto('http://127.0.0.1:8099/index.html');
await p.waitForSelector('#home-edit');

/* ------------------------------------------- 1. az azonosító kiolvasása */
{
  const r = await p.evaluate(async () => {
    const n = await import('./js/naviter.js?v=n1');
    return {
      link: n.naviterId('https://naviter.kozut.hu/manual-planning?externalPlanId=7ee6f724-eb16-4607-af2b-698eff0f737e'),
      planning: n.naviterId('https://naviter.kozut.hu/manual-planning?planningId=11111111-2222-4333-8444-555555555555'),
      csupasz: n.naviterId('7ee6f724-eb16-4607-af2b-698eff0f737e'),
      lista: n.naviterId('M1 172 -> 106 km\n81 45 -> 27 km'),
      szoveges: n.naviterId('Induló állomás: Hegyeshalom-határ(BE)'),
    };
  });
  ok(r.link === '7ee6f724-eb16-4607-af2b-698eff0f737e', 'a QR-link azonosítóját nem ismerte fel: ' + r.link);
  ok(r.planning === '11111111-2222-4333-8444-555555555555', 'a planningId alakot nem ismerte fel: ' + r.planning);
  ok(r.csupasz === '7ee6f724-eb16-4607-af2b-698eff0f737e', 'a csupasz azonosítót nem ismerte fel: ' + r.csupasz);
  ok(r.lista === null, 'a szakaszlistát tervnek nézte: ' + r.lista);
  ok(r.szoveges === null, 'sima szöveget tervnek nézett: ' + r.szoveges);
}

/* ------------------------------------------ 2. a terv letöltése és rajza */
await p.click('#home-edit');
await p.click('#new-session');
await p.waitForSelector('#f-name');
await p.fill('#f-name', 'QR terv');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('#scr-session:not([hidden])');
await p.click('#edit-track');
await p.waitForSelector('#trackedit:not([hidden])');
await p.click('#trackedit-modes .mode[data-mode="kozut"]');
await p.waitForSelector('#f-szoveg');
const sugo = await p.$eval('.modal-backdrop .modal-text', (n) => n.textContent);
ok(/QR/.test(sugo), 'a beolvasó ablak nem említi a QR-kódot: ' + sugo);
await p.fill('#f-szoveg', LINK);
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('.modal-backdrop .modal-title', { timeout: 30000 });
const cim = await p.$eval('.modal-backdrop .modal-title', (n) => n.textContent);
ok(/A Közút útvonala/.test(cim), 'nem a Közút tervét ajánlja: ' + cim);
const szoveg = await p.$eval('.modal-backdrop .modal-text', (n) => n.textContent);
ok(/382,0 km/.test(szoveg), 'nem írja ki a Közút szerinti hosszt: ' + szoveg);
ok(/Hegyeshalom.*→.*Nagylak/.test(szoveg),
  'nem mondja meg, melyik irányról van szó (a két vég határátkelője): ' + szoveg.split('\n')[0]);
ok(/valódi utakon/.test(szoveg), 'nem mondja meg, mitől jobb ez: ' + szoveg);
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForTimeout(1200);

const szakasz = await p.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('utvonalbejaras');
  r.onsuccess = () => {
    const t = r.result.transaction('sessions').objectStore('sessions').getAll();
    t.onsuccess = () => {
      const s = t.result[t.result.length - 1];
      const d = (s.drawn || [])[0] || {};
      res({ nev: d.name, pontok: (d.pts || []).length, naviter: d.naviter || null,
        elso: (d.pts || [])[0], utolso: (d.pts || [])[(d.pts || []).length - 1] });
    };
  };
}));
ok(szakasz.pontok > 10, 'nem jött létre a terv vonala: ' + JSON.stringify(szakasz));
ok(/Hegyeshalom/.test(szakasz.nev || '') && /Nagylak/.test(szakasz.nev || ''),
  'a szakasz neve nem a két végpont: ' + szakasz.nev);
ok(szakasz.naviter === '7ee6f724-eb16-4607-af2b-698eff0f737e', 'nem mentettük a terv azonosítóját');
// a GeoJSON [hosszúság, szélesség] sorrendet jól fordítottuk-e
ok(Math.abs(szakasz.elso.lat - 47.9244) < 0.01 && Math.abs(szakasz.elso.lon - 17.1109) < 0.01,
  'az első pont rossz (felcserélt koordináta?): ' + JSON.stringify(szakasz.elso));
ok(Math.abs(szakasz.utolso.lat - 46.2133) < 0.01 && Math.abs(szakasz.utolso.lon - 20.7590) < 0.01,
  'az utolsó pont rossz: ' + JSON.stringify(szakasz.utolso));

/* ------------------------------------- 3. ismeretlen terv: érthető üzenet */
{
  await p.click('#trackedit-modes .mode[data-mode="kozut"]');
  await p.waitForSelector('#f-szoveg');
  await p.fill('#f-szoveg', 'https://naviter.kozut.hu/manual-planning?externalPlanId=99999999-9999-4999-8999-999999999999');
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForSelector('.modal-backdrop .modal-title', { timeout: 30000 });
  const c = await p.$eval('.modal-backdrop .modal-title', (n) => n.textContent);
  const t = await p.$eval('.modal-backdrop .modal-text', (n) => n.textContent);
  ok(/nem sikerült letölteni/.test(c), 'ismeretlen tervnél nem jelez: ' + c);
  ok(/nem találja/.test(t), 'nem mondja meg az okot: ' + t);
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForTimeout(400);
}

/* ---- 4. a QR a fejlesztői gépre mutat: essen vissza az éles rendszerre */
{
  await p.click('#trackedit-modes .mode[data-mode="kozut"]');
  await p.waitForSelector('#f-szoveg');
  // a „fejlesztői” cím a 8091-es néma kiszolgáló
  await p.evaluate(() => { localStorage.setItem('naviterUrl', 'http://127.0.0.1:8092'); });
  await p.fill('#f-szoveg', 'http://127.0.0.1:8091/manual-planning?externalPlanId=7ee6f724-eb16-4607-af2b-698eff0f737e');
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForSelector('.modal-backdrop .modal-title', { timeout: 60000 });
  const c = await p.$eval('.modal-backdrop .modal-title', (n) => n.textContent);
  ok(/A Közút útvonala/.test(c),
    'nem váltott át az éles rendszerre, amikor a linkben lévő gép nem válaszolt: ' + c);
  await p.keyboard.press('Escape');
}

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ Közút terv (QR): nincs hiba');
process.exit(hiba.length ? 1 : 0);
