// Útra illesztés: a szelvények szerinti (kilométerenként egy pontos) vonal
// ráhúzása a valódi úthálózatra, és a visszavonás.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const p = await ctx.newPage();
p.on('pageerror', (e) => hiba.push('pageerror: ' + e.message));
await p.addInitScript(() => {
  localStorage.setItem('tileUrl', 'http://127.0.0.1:8097/{z}/{x}/{y}.png');
  localStorage.setItem('varazslo', '0');
  localStorage.setItem('helyMod', 'gps');
  localStorage.setItem('onlineUtUrl', 'http://127.0.0.1:8098');
  localStorage.setItem('onlineUt', '1');
});
await p.goto('http://127.0.0.1:8099/index.html');
await p.waitForSelector('#home-edit');
await p.waitForFunction(async () => {
  const d = await import('./js/db.js?v=ill');
  return !!(await d.getNetwork());
}, null, { timeout: 90000 });

await p.click('#home-edit');
await p.click('#new-session');
await p.waitForSelector('#f-name');
await p.fill('#f-name', 'Útra illesztés');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('#scr-session:not([hidden])');
await p.click('#edit-track');
await p.waitForSelector('#trackedit:not([hidden])');

// Közút-lista beolvasása (13-as út: itt látszik a kanyarlevágás)
await p.click('#trackedit-modes .mode[data-mode="kozut"]');
await p.waitForSelector('#f-szoveg');
await p.fill('#f-szoveg', '13 1 -> 30 km');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('.modal-backdrop .modal-text', { timeout: 60000 });
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForTimeout(1200);

const allapot = () => p.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('utvonalbejaras');
  r.onsuccess = () => {
    const t = r.result.transaction('sessions').objectStore('sessions').getAll();
    t.onsuccess = () => {
      const s = t.result[t.result.length - 1];
      const d = (s.drawn || [])[0] || {};
      res({ pontok: (d.pts || []).length, illesztett: (d.pts || []).filter((q) => q.illesztett).length,
        eredeti: (d.eredetiPts || []).length });
    };
  };
}));
const elotte = await allapot();
ok(elotte.pontok > 10, 'nem jött létre a szakasz: ' + JSON.stringify(elotte));

// a szakasz kijelölése a listában, majd illesztés
await p.click('#trackedit-drawn-list .section-row');
await p.waitForTimeout(400);
const gombLatszik = await p.$eval('#trackedit-drawn-actions', (n) => !n.hidden);
ok(gombLatszik, 'kijelölés után sem jelent meg a szakasz gombsora');
await p.click('#trackedit-drawn-illeszt');
await p.waitForSelector('.modal-backdrop .modal-title', { timeout: 60000 });
const cim = await p.$eval('.modal-backdrop .modal-title', (n) => n.textContent);
ok(/Illesztve az úthoz/.test(cim), 'nem az illesztés eredményét mutatja: ' + cim);
const szoveg = await p.$eval('.modal-backdrop .modal-text', (n) => n.textContent);
ok(/adag illeszkedett/.test(szoveg), 'nem írja ki, mennyi sikerült: ' + szoveg);
ok(/OpenStreetMap/.test(szoveg), 'nem jelöli meg a forrást: ' + szoveg);
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForTimeout(1200);

const utana = await allapot();
ok(utana.pontok > elotte.pontok * 2,
  `nem sűrűsödött a vonal (${elotte.pontok} → ${utana.pontok})`);
ok(utana.illesztett > 0, 'a pontok nincsenek megjelölve illesztettként');
ok(utana.eredeti === elotte.pontok, 'nem maradt meg az eredeti vonal a visszavonáshoz');

// ugyanaz a gomb most visszaállít
await p.click('#trackedit-drawn-illeszt');
await p.waitForSelector('.modal-backdrop .modal-title', { timeout: 20000 });
const cim2 = await p.$eval('.modal-backdrop .modal-title', (n) => n.textContent);
ok(/Visszaállítás/.test(cim2), 'nem a visszaállítást ajánlja: ' + cim2);
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForTimeout(1000);
const vegul = await allapot();
ok(vegul.pontok === elotte.pontok, 'a visszaállítás nem hozta vissza az eredetit: ' + JSON.stringify(vegul));
ok(vegul.eredeti === 0, 'visszaállítás után is ott maradt az eredeti másolat');

/* ---------- a beolvasó ablakból egy gombbal: megrajzolom, útra illesztve */
{
  await p.click('#trackedit-modes .mode[data-mode="kozut"]');
  await p.waitForSelector('#f-szoveg');
  await p.fill('#f-szoveg', '81 45 -> 27 km');
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForSelector('.modal-backdrop .modal-text', { timeout: 60000 });
  const extrak = await p.$$eval('.modal-backdrop .modal-extra', (ns) => ns.map((n) => n.textContent));
  ok(extrak.some((t) => /útra illesztve/.test(t)),
    'a beolvasó ablakban nincs „megrajzolom, útra illesztve” gomb: ' + JSON.stringify(extrak));
  await p.click('.modal-backdrop button.modal-extra:has-text("útra illesztve")');
  // előbb megrajzolja, majd magától jön az illesztés eredménye
  await p.waitForFunction(
    () => /Illesztve az úthoz/.test((document.querySelector('.modal-backdrop .modal-title') || {}).textContent || ''),
    null, { timeout: 60000 },
  ).catch(() => {});
  const cim3 = await p.$eval('.modal-backdrop .modal-title', (n) => n.textContent).catch(() => '');
  ok(/Illesztve az úthoz/.test(cim3), 'a gomb után nem futott le az illesztés: ' + cim3);
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForTimeout(1000);
  const ujak = await p.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('utvonalbejaras');
    r.onsuccess = () => {
      const t = r.result.transaction('sessions').objectStore('sessions').getAll();
      t.onsuccess = () => {
        const s = t.result[t.result.length - 1];
        const d = (s.drawn || [])[(s.drawn || []).length - 1] || {};
        res({ illesztett: (d.pts || []).filter((q) => q.illesztett).length, eredeti: (d.eredetiPts || []).length });
      };
    };
  }));
  ok(ujak.illesztett > 0, 'az új szakasz nem lett illesztve: ' + JSON.stringify(ujak));
  ok(ujak.eredeti > 0, 'nem maradt meg az eredeti vonal: ' + JSON.stringify(ujak));
}

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ útra illesztés: nincs hiba');
process.exit(hiba.length ? 1 : 0);
