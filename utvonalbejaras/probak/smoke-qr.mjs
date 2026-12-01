// QR-kód beolvasása képből: a beolvasó ablak gombja, a kép feldolgozása,
// és hogy a Közút tervére mutató kódot rögtön letölti.
//
// A böngésző beépített olvasóját (BarcodeDetector) a próbában kicseréljük,
// mert a futtatott Chromiumban nincs bekapcsolva — így magát a logikát
// mérjük: a kép megnyitását, a hibaüzeneteket és a továbblépést.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const LINK = 'https://naviter.kozut.hu/manual-planning?externalPlanId=7ee6f724-eb16-4607-af2b-698eff0f737e';

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const p = await ctx.newPage();
p.on('pageerror', (e) => hiba.push('pageerror: ' + e.message));

// a BarcodeDetector utánzata: a kép méretétől függ, mit „olvas ki”
await p.addInitScript((link) => {
  localStorage.setItem('tileUrl', 'http://127.0.0.1:8097/{z}/{x}/{y}.png');
  localStorage.setItem('varazslo', '0');
  localStorage.setItem('helyMod', 'gps');
  localStorage.setItem('naviterUrl', 'http://127.0.0.1:8092');
  window.__qrValasz = link;                 // ezt „olvassa ki” a próbaolvasó
  window.__qrEredeti = link;
  window.BarcodeDetector = class {
    constructor() {}
    async detect() {
      return window.__qrValasz ? [{ rawValue: window.__qrValasz, format: 'qr_code' }] : [];
    }
  };
}, LINK);
await p.goto('http://127.0.0.1:8099/index.html');
await p.waitForSelector('#home-edit');

/* ------------------------------------------- 1. a modul maga: kép → szöveg */
{
  const r = await p.evaluate(async () => {
    const q = await import('./js/qr.js?v=q1');
    // apró png kép (1×1), a próbaolvasó úgyis a beállított szöveget adja
    const png = await (await fetch('icons/icon-192.png')).blob();
    const jo = await q.qrKepbol(png);
    window.__qrValasz = null;               // most ne találjon semmit
    const rossz = await q.qrKepbol(png);
    const ures = await q.qrKepbol(null);
    window.__qrValasz = window.__qrEredeti;
    return { tamogatott: q.qrTamogatott(), jo, rossz, ures };
  });
  ok(r.tamogatott === true, 'nem látja a böngésző olvasóját');
  ok(r.jo && /naviter/.test(r.jo.szoveg || ''), 'nem olvasta ki a kódot: ' + JSON.stringify(r.jo));
  ok(r.rossz && /nem találtam QR/.test(r.rossz.hiba || ''), 'üres találatnál rossz üzenet: ' + JSON.stringify(r.rossz));
  ok(r.ures && /nincs kép/.test(r.ures.hiba || ''), 'kép nélkül rossz üzenet: ' + JSON.stringify(r.ures));
}

/* ------------------------------- 2. a gomb ott van a beolvasó ablakban */
await p.click('#home-edit');
await p.click('#new-session');
await p.waitForSelector('#f-name');
await p.fill('#f-name', 'QR gomb');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('#scr-session:not([hidden])');
await p.click('#edit-track');
await p.waitForSelector('#trackedit:not([hidden])');
await p.click('#trackedit-modes .mode[data-mode="kozut"]');
await p.waitForSelector('#f-szoveg');
const gombok = await p.$$eval('.modal-backdrop .modal-extra', (ns) => ns.map((n) => n.textContent));
ok(gombok.some((t) => /QR-kód képről/.test(t)), 'nincs QR gomb a beolvasó ablakban: ' + JSON.stringify(gombok));

/* --------------- 3. a gomb megnyomása után a kép QR-jéből letölti a tervet */
// a fájlválasztót elkapjuk, és a próbaképet adjuk neki
p.on('filechooser', async (fc) => {
  await fc.setFiles({
    name: 'engedely.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'),
  });
});
await p.click('.modal-backdrop button.modal-extra:has-text("QR-kód képről")');
await p.waitForFunction(
  () => /A Közút útvonala/.test((document.querySelector('.modal-backdrop .modal-title') || {}).textContent || ''),
  null, { timeout: 30000 },
).catch(() => {});
const cim = await p.$eval('.modal-backdrop .modal-title', (n) => n.textContent).catch(() => '(nincs ablak)');
ok(/A Közút útvonala/.test(cim), 'a beolvasott QR után nem a Közút tervét ajánlja: ' + cim);
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForTimeout(1200);
const pontok = await p.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('utvonalbejaras');
  r.onsuccess = () => {
    const t = r.result.transaction('sessions').objectStore('sessions').getAll();
    t.onsuccess = () => {
      const s = t.result[t.result.length - 1];
      res((((s.drawn || [])[0] || {}).pts || []).length);
    };
  };
}));
ok(pontok > 10, 'a QR-ből nem rajzolódott meg az útvonal: ' + pontok);

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ QR beolvasás: nincs hiba');
process.exit(hiba.length ? 1 : 0);
