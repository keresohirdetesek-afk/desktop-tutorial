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

/** A szerkesztő újranyitása, ha közben bezárult (az Esc őt is becsukja). */
async function nyissEditor(p) {
  if (await p.$('#trackedit:not([hidden])')) return;
  await p.click('#edit-track');
  await p.waitForSelector('#trackedit:not([hidden])', { timeout: 15000 });
  await p.waitForTimeout(400);
}

/** Minden nyitott párbeszéd bezárása, hogy a következő rész tisztán induljon. */
async function zarjModalokat(p) {
  for (let i = 0; i < 6; i++) {
    if (!(await p.$('.modal-backdrop'))) break;
    await p.keyboard.press('Escape');
    await p.waitForTimeout(250);
  }
}

const b = await chromium.launch();
const kepernyo = async (p, nev) => { try { await p.screenshot({ path: new URL(nev, import.meta.url).pathname }); } catch (_) {} };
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
ok(gombok.some((t) => /QR képről/.test(t)), 'nincs „kép” gomb a beolvasó ablakban: ' + JSON.stringify(gombok));
ok(gombok.some((t) => /QR kamerával/.test(t)), 'nincs kamera gomb a beolvasó ablakban: ' + JSON.stringify(gombok));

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
await p.click('.modal-backdrop button.modal-extra:has-text("QR képről")');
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

/* ------------------------------- 4. vágólapra másolt KÉP beolvasása */
{
  await zarjModalokat(p);
  await nyissEditor(p);
  await p.click('#trackedit-modes .mode[data-mode="kozut"]');
  await p.waitForSelector('#f-szoveg');
  // beillesztés utánzása: képet teszünk a vágólapra
  await p.evaluate(() => {
    const png = atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
    const b = new Uint8Array(png.length);
    for (let i = 0; i < png.length; i++) b[i] = png.charCodeAt(i);
    const fajl = new File([b], 'qr.png', { type: 'image/png' });
    const dt = new DataTransfer();
    dt.items.add(fajl);
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await p.waitForFunction(
    () => /A Közút útvonala/.test((document.querySelector('.modal-backdrop .modal-title') || {}).textContent || ''),
    null, { timeout: 30000 },
  ).catch(() => {});
  const c = await p.$eval('.modal-backdrop .modal-title', (n) => n.textContent).catch(() => '(nincs)');
  ok(/A Közút útvonala/.test(c), 'a vágólapra másolt QR-képet nem olvasta be: ' + c);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
}

/* ------------------------------------- 5. élő kamerás olvasó felülete */
{
  await zarjModalokat(p);
  await nyissEditor(p);
  await p.evaluate(() => {
    // kamera utánzása: egy üres videófolyam
    const c = document.createElement('canvas');
    c.width = 320; c.height = 240;
    c.getContext('2d').fillRect(0, 0, 320, 240);
    navigator.mediaDevices.getUserMedia = async () => c.captureStream(5);
  });
  await p.click('#trackedit-modes .mode[data-mode="kozut"]');
  await p.waitForSelector('#f-szoveg');
  await p.evaluate(() => { window.__qrValasz = null; });      // ne találjon rögtön
  await p.click('.modal-backdrop button.modal-extra:has-text("QR kamerával")');
  await p.waitForSelector('.qr-kamera', { timeout: 15000 });
  const sugo = await p.$eval('.qr-kamera .qr-sugo', (n) => n.textContent);
  ok(/keretbe/.test(sugo), 'a kamerás olvasón nincs útmutató: ' + sugo);
  // most „meglátja” a kódot
  await p.evaluate((l) => { window.__qrValasz = l; }, LINK);
  await p.waitForFunction(() => !document.querySelector('.qr-kamera'), null, { timeout: 15000 }).catch(() => {});
  ok(await p.$('.qr-kamera') == null, 'a kamerás olvasó nem záródott be a találat után');
  await p.waitForFunction(
    () => /A Közút útvonala/.test((document.querySelector('.modal-backdrop .modal-title') || {}).textContent || ''),
    null, { timeout: 30000 },
  ).catch(() => {});
  const c2 = await p.$eval('.modal-backdrop .modal-title', (n) => n.textContent).catch(() => '(nincs)');
  ok(/A Közút útvonala/.test(c2), 'a kamerával beolvasott kód után nem töltötte le a tervet: ' + c2);
}

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ QR beolvasás: nincs hiba');
process.exit(hiba.length ? 1 : 0);
