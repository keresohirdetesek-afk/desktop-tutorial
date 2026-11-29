// Mennyire bírja a nagyítás egy valódi méretű (több ezer pontos) útvonallal?
import { chromium, devices } from '/opt/node-tools/node_modules/playwright/index.mjs';

const PONTOK = Number(process.argv[2] || 6000);
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 13'] });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.addInitScript(() => {
  localStorage.setItem('tileUrl', 'http://127.0.0.1:8097/{z}/{x}/{y}.png');
  localStorage.setItem('varazslo', '0');
  localStorage.setItem('helyMod', 'gps');
});
await p.goto('http://127.0.0.1:8099/index.html');
await p.waitForSelector('#home-edit');
await p.click('#home-edit');
await p.click('#new-session');
await p.waitForSelector('#f-name');
await p.fill('#f-name', 'Sebesség');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('#scr-session:not([hidden])');
await p.waitForTimeout(600);

// több ezer pontos megrajzolt útvonal (Budapest → Szeged nagyságrend)
await p.evaluate(async (n) => {
  const d = await import('./js/db.js?v=seb');
  const s = (await d.listSessions())[0];
  const pts = [];
  for (let i = 0; i < n; i++) {
    pts.push({ lat: 47.5 - (i / n) * 1.3 + Math.sin(i / 7) * 0.0006,
      lon: 19.05 + (i / n) * 1.1 + Math.cos(i / 5) * 0.0006 });
  }
  s.drawn = [{ id: 'nagy', name: 'Nagy útvonal', pts, kijelolt: true }];
  await d.saveSession(s);
}, PONTOK);
await p.reload();
await p.waitForSelector('#home-edit');
await p.click('#tabbar .tab[data-screen="list"]');
await p.click('#session-list .card');
await p.waitForSelector('#scr-session:not([hidden])');
await p.waitForTimeout(1200);
await p.click('#edit-track');
await p.waitForSelector('#trackedit:not([hidden])');
await p.waitForTimeout(1500);

const cdp = await ctx.newCDPSession(p);
const dob = await p.$eval('#trackedit-canvas', (n) => {
  const r = n.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});

// hány rajzolás fut le, és mennyi ideig
await p.evaluate(() => {
  window.__rajz = { db: 0, ido: 0 };
  const v = window.__ubEditorView;
  const eredeti = v.drawFn;
  v.drawFn = () => {
    const t = performance.now();
    eredeti();
    window.__rajz.db += 1;
    window.__rajz.ido += performance.now() - t;
  };
});

const pont = (dx) => [
  { x: dob.x - dx, y: dob.y, id: 1 },
  { x: dob.x + dx, y: dob.y, id: 2 },
];
const t0 = Date.now();
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pont(40) });
for (let i = 1; i <= 20; i++) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pont(40 + i * 6) });
  await p.waitForTimeout(16);
}
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await p.waitForTimeout(400);
const ossz = Date.now() - t0;
const r = await p.evaluate(() => window.__rajz);
const k = await p.evaluate(() => window.__ubEditorView.view.k);

console.log(`${PONTOK} pont · 20 mozdulat ${ossz} ms alatt`);
console.log(`  rajzolások: ${r.db} db · összesen ${Math.round(r.ido)} ms`
  + ` · átlag ${(r.ido / Math.max(1, r.db)).toFixed(1)} ms`);
console.log(`  nagyítás: ${k.toFixed(2)}×`);
await b.close();
