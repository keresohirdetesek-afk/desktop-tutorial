// A futó változat a kezdőlapon, és a frissítés keresése.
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
});
await p.goto('http://127.0.0.1:8099/index.html');
await p.waitForSelector('#home-edit');

/* ------------------------------------- 1. a futó változat kiírása */
await p.waitForFunction(
  () => /v\d+/.test((document.querySelector('#home-verzio-fo') || {}).textContent || ''),
  null, { timeout: 30000 },
);
const fo = await p.$eval('#home-verzio-fo', (n) => n.textContent);
ok(/^Útvonalbejárás v\d+$/.test(fo.trim()), 'nem a verziót írja ki: ' + fo);

// a beépített adatok dátuma is ott van
await p.waitForFunction(
  () => /úthálózat: \d{4}-\d{2}-\d{2}/.test((document.querySelector('#home-verzio-alc') || {}).textContent || ''),
  null, { timeout: 60000 },
).catch(() => {});
const alc = await p.$eval('#home-verzio-alc', (n) => n.textContent);
ok(/úthálózat: \d{4}-\d{2}-\d{2}/.test(alc), 'nincs ott az úthálózati adat dátuma: ' + alc);
ok(/hidak, korlátozások: \d{4}-\d{2}-\d{2}/.test(alc), 'nincs ott a szakaszadat dátuma: ' + alc);

/* --------------------- 2. frissítés keresése: ha nincs újabb, megmondja */
{
  await p.click('#home-verzio');
  await p.waitForFunction(
    () => /legfrissebb|Nincs újabb/.test((document.querySelector('#toast') || {}).textContent || ''),
    null, { timeout: 40000 },
  ).catch(() => {});
  const uzenet = await p.$eval('#toast', (n) => n.textContent).catch(() => '');
  ok(/legfrissebb|Nincs újabb/.test(uzenet), 'frissítéskeresés után nem jelez: ' + uzenet);
}

/* -------------- 3. ha a letöltött újabb, mint a futó: átállást ajánl */
{
  // úgy teszünk, mintha egy újabb változat már letöltődött volna
  await p.evaluate(async () => {
    const nevek = await caches.keys();
    const mienk = nevek.filter((n) => /^utvonalbejaras-v\d+$/.test(n));
    const max = Math.max(...mienk.map((n) => Number(n.replace(/\D/g, ''))));
    await caches.open('utvonalbejaras-v' + (max + 1));
  });
  await p.click('#home-verzio');
  await p.waitForSelector('.modal-backdrop .modal-title', { timeout: 30000 });
  const cim = await p.$eval('.modal-backdrop .modal-title', (n) => n.textContent);
  ok(/Új változat/.test(cim), 'nem ajánlja az átállást: ' + cim);
  const sorKiemelt = await p.$eval('#home-verzio', (n) => n.classList.contains('uj'));
  ok(sorKiemelt, 'a verziósor nem lett kiemelve az új változatnál');
  const alc2 = await p.$eval('#home-verzio-alc', (n) => n.textContent);
  ok(/új változat letöltve/.test(alc2), 'nem írja ki, hogy új változat van: ' + alc2);
  // „Később”: ne töltsön újra
  await p.click('.modal-backdrop .modal-actions .btn.ghost');
  await p.waitForTimeout(500);
  ok(await p.$('#home-edit') != null, 'a „Később” után elromlott a kezdőlap');
}

await p.screenshot({ path: new URL('ki-verzio.png', import.meta.url).pathname });
await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ verzió a kezdőlapon: nincs hiba');
process.exit(hiba.length ? 1 : 0);
