// Rajzolás néma online kiszolgálóval: a koppintás AZONNAL látszódjon.
// (Korábban minden koppintás végigvárta az összes időkorlátot, és úgy
// tűnt, mintha a rajzolás nem csinálna semmit.)
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 950 } });
const p = await ctx.newPage();
p.on('pageerror', (e) => hiba.push('pageerror: ' + e.message));
await p.addInitScript(() => {
  localStorage.setItem('tileUrl', 'http://127.0.0.1:8097/{z}/{x}/{y}.png');
  localStorage.setItem('varazslo', '0');
  localStorage.setItem('helyMod', 'gps');
  // néma kiszolgálók: nincs ott senki ezeken a portokon
  localStorage.setItem('onlineUt', '1');
  // országos adat nélkül: a belterületi rajzolás esete
  localStorage.setItem('beepitettAdat', '0');
  localStorage.setItem('onlineUtUrl', 'http://127.0.0.1:8093');
  localStorage.setItem('utadatUrl', 'http://127.0.0.1:8093/api/interpreter');
});
await p.goto('http://127.0.0.1:8099/index.html');
await p.waitForSelector('#home-edit');
await p.click('#home-edit');
await p.click('#new-session');
await p.waitForSelector('#f-name');
await p.fill('#f-name', 'Gyors rajzolás');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('#scr-session:not([hidden])');
await p.click('#edit-track');
await p.waitForSelector('#trackedit:not([hidden])');
// Belterületi rajzolás: nincs országos adat, tehát az illesztés és a
// tervezés is az online kiszolgálót kérdezi — ez a felhasználó esete
for (let i = 0; i < 8; i++) { await p.click('#trackedit-zoom-in'); await p.waitForTimeout(80); }
await p.click('#trackedit-modes .mode[data-mode="draw"]');
await p.waitForTimeout(400);

// a térkép közepe körül koppintunk — itt nincs országos út a közelben,
// tehát az illesztés az online kiszolgálót próbálná
const doboz = await p.$eval('#trackedit-canvas', (n) => {
  const r = n.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});
const pontok = [
  [doboz.x + doboz.w * 0.35, doboz.y + doboz.h * 0.35],
  [doboz.x + doboz.w * 0.45, doboz.y + doboz.h * 0.5],
  [doboz.x + doboz.w * 0.55, doboz.y + doboz.h * 0.62],
];

const draftDb = () => p.evaluate(() => {
  const t = document.querySelector('#trackedit-draft-info, #trackedit-hint');
  return t ? t.textContent : '';
});

const t0 = Date.now();
await p.mouse.click(pontok[0][0], pontok[0][1]);
// 1,5 másodpercen belül látszódnia kell a koppintásnak a vásznon
await p.waitForTimeout(1500);
const vanPont1 = await p.evaluate(() => {
  const c = document.querySelector('#trackedit-canvas');
  const g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  // a rajzolás színe élénk zöld (#3ddc84 környéke)
  for (let i = 0; i < g.length; i += 4) {
    if (Math.abs(g[i] - 0x3d) < 45 && Math.abs(g[i + 1] - 0xdc) < 45 && Math.abs(g[i + 2] - 0x84) < 45) return true;
  }
  return false;
});
ok(vanPont1, 'az első koppintás 1,5 másodperc alatt sem jelent meg a térképen');

for (const [x, y] of pontok.slice(1)) {
  await p.mouse.click(x, y);
  await p.waitForTimeout(900);
}
const ido = Math.round((Date.now() - t0) / 1000);
ok(ido < 20, `három koppintás ${ido} másodpercig tartott — túl lassú`);

// a súgósor mutassa a készülő szakasz pontjait
const info = await draftDb();
ok(/pont/.test(info), 'a készülő szakasz nem jelenik meg a súgóban: ' + info);

await p.screenshot({ path: new URL('ki-rajz-gyors.png', import.meta.url).pathname });
await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : `✅ gyors rajzolás (${ido} s három koppintásra): nincs hiba`);
process.exit(hiba.length ? 1 : 0);
