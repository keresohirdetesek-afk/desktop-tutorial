// Hiányzó belterületi átvezetés pótlása kézzel, és beillesztése a Közút
// útvonalába — az egyenes helyére, nem külön szakaszként.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const LISTA = `81 45 -> 27 km
Mór, Ipar u. - Hammerstein u. - Mester u. - Gyár u. - Deák Ferenc u.
81 26 -> 2 km`;

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const p = await ctx.newPage();
p.on('pageerror', (e) => hiba.push('pageerror: ' + e.message));
await p.addInitScript(() => {
  localStorage.setItem('tileUrl', 'http://127.0.0.1:8097/{z}/{x}/{y}.png');
  localStorage.setItem('varazslo', '0');
  localStorage.setItem('helyMod', 'gps');
  // online kiegészítés nélkül: ilyenkor marad a kézi pótlás
});
await p.goto('http://127.0.0.1:8099/index.html');
await p.waitForSelector('#home-edit');
await p.waitForFunction(async () => {
  const d = await import('./js/db.js?v=pot');
  return !!(await d.getNetwork());
}, null, { timeout: 90000 });

await p.click('#home-edit');
await p.click('#new-session');
await p.waitForSelector('#f-name');
await p.fill('#f-name', 'Pótlás');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('#scr-session:not([hidden])');
await p.click('#edit-track');
await p.waitForSelector('#trackedit:not([hidden])');
await p.click('#trackedit-modes .mode[data-mode="kozut"]');
await p.waitForSelector('#f-szoveg');
await p.fill('#f-szoveg', LISTA);
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('.modal-backdrop .modal-text', { timeout: 60000 });

/** A megrajzolt szakaszok a tárolóból. */
const szakaszok = () => p.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('utvonalbejaras');
  r.onsuccess = () => {
    const t = r.result.transaction('sessions').objectStore('sessions').getAll();
    t.onsuccess = () => {
      const s = t.result[t.result.length - 1];
      res((s.drawn || []).map((d) => ({ nev: d.name, pontok: d.pts.length, kezi: d.pts.filter((q) => q.kezi).length })));
    };
  };
}));

// „Megrajzolom kézzel”
await p.click('.modal-backdrop button.modal-extra:has-text("Megrajzolom kézzel")');
await p.waitForTimeout(2000);
const mod = await p.$eval('#trackedit-modes .mode.on', (n) => n.dataset.mode);
ok(mod === 'draw', 'nem rajzolás módba került: ' + mod);
const elotte = await szakaszok();
ok(elotte.length === 1, 'nem egy szakasz jött létre a beolvasásból: ' + JSON.stringify(elotte));

// az úthoz illesztés legyen kikapcsolva (a belterületi utcák nincsenek az adatban)
const illesztes = await p.$eval('#trackedit-roadsnap', (n) => n.classList.contains('active')).catch(() => null);
ok(illesztes === false, 'az úthoz illesztés nem lett kikapcsolva a kézi rajzoláshoz');

// rajzolunk négy pontot a térkép közepe körül
const dob = await p.$eval('#trackedit-canvas', (n) => {
  const r = n.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
for (const [dx, dy] of [[-60, -40], [-20, 10], [30, 40], [70, 60]]) {
  await p.mouse.click(dob.x + dx, dob.y + dy);
  await p.waitForTimeout(250);
}
const draftSzoveg = await p.$eval('#trackedit-hint', (n) => n.textContent);
ok(/4 pont/.test(draftSzoveg), 'nem négy pont került a rajzba: ' + draftSzoveg);

// Kész → beillesztés
await p.click('#trackedit-draw-done');
await p.waitForSelector('.modal-backdrop .modal-title', { timeout: 10000 });
const cim = await p.$eval('.modal-backdrop .modal-title', (n) => n.textContent);
ok(/Beillesztem a Közút útvonalába/.test(cim), 'nem a beillesztést ajánlja: ' + cim);
const szoveg = await p.$eval('.modal-backdrop .modal-text', (n) => n.textContent);
ok(/Mór/.test(szoveg), 'az ablak nem mondja meg, melyik átvezetésről van szó: ' + szoveg);
ok(/Külön szakaszként/.test(await p.$eval('.modal-backdrop .modal-extra', (n) => n.textContent)),
  'nincs lehetőség külön szakaszként menteni');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForTimeout(1200);

const utana = await szakaszok();
ok(utana.length === 1, 'külön szakasz keletkezett a pótlásból: ' + JSON.stringify(utana));
ok(utana[0].pontok === elotte[0].pontok + 4,
  `nem került be a négy pont a Közút útvonalába (${elotte[0].pontok} → ${utana[0].pontok})`);
ok(utana[0].kezi === 4, 'a beillesztett pontok nincsenek megjelölve kéziként: ' + utana[0].kezi);
ok(utana[0].nev === 'Közút által kijelölt útvonal', 'elveszett a szakasz neve: ' + utana[0].nev);

await p.screenshot({ path: new URL('ki-potlas.png', import.meta.url).pathname });
await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ átvezetés pótlása: nincs hiba');
process.exit(hiba.length ? 1 : 0);
