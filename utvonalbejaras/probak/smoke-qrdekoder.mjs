// A saját QR-dekóder: valódi QR-képek kiolvasása a böngésző beépített
// olvasója NÉLKÜL. (Windowson a Chrome és az Edge sem tud QR-t olvasni,
// ezért ezen az úton kell működnie.)
//
// A próbaképek a probak mappában vannak:
//   minta-qr.png      — tiszta kód
//   minta-qr-lap.jpg  — lapfotó: a kód ferdén, elmosva, egyenetlen fényben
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
  // a böngésző olvasója NINCS — a sajátunknak kell dolgoznia
  try { delete window.BarcodeDetector; } catch (_) { /* nem baj */ }
  window.BarcodeDetector = undefined;
});
await p.goto('http://127.0.0.1:8099/index.html');
await p.waitForSelector('#home-edit');

/* ---------------------------------------- 1. tiszta kód és lapfotó */
{
  const r = await p.evaluate(async () => {
    const q = await import('./js/qr.js?v=d1');
    const tolt = async (u) => (await fetch(u)).blob();
    const t0 = performance.now();
    const tiszta = await q.qrKepbol(await tolt('probak/minta-qr.png'));
    const t1 = performance.now();
    const lap = await q.qrKepbol(await tolt('probak/minta-qr-lap.jpg'));
    const t2 = performance.now();
    const nincs = await q.qrKepbol(await tolt('icons/icon-192.png'));
    return {
      tamogatott: q.qrTamogatott(),
      beepitett: typeof window.BarcodeDetector === 'function',
      tiszta, lap, nincs,
      ms1: Math.round(t1 - t0), ms2: Math.round(t2 - t1),
    };
  });
  ok(r.beepitett === false, 'a próbában mégis van beépített olvasó');
  ok(r.tamogatott === true, 'a saját dekóderrel is azt mondja, nincs QR-olvasás');
  ok(r.tiszta && r.tiszta.szoveg === LINK,
    'a tiszta kódot nem olvasta ki: ' + JSON.stringify(r.tiszta));
  ok(r.lap && r.lap.szoveg === LINK,
    'a lapfotóról nem olvasta ki a kódot: ' + JSON.stringify(r.lap));
  ok(r.nincs && /nem találtam QR/.test(r.nincs.hiba || ''),
    'QR nélküli képnél rossz üzenet: ' + JSON.stringify(r.nincs));
  ok(r.ms2 < 4000, 'a lapfotó kiolvasása túl lassú: ' + r.ms2 + ' ms');
  console.log(`   (tiszta: ${r.ms1} ms, lapfotó: ${r.ms2} ms)`);
}

/* -------------- 2. a gombok akkor is ott vannak, ha nincs beépített olvasó */
await p.click('#home-edit');
await p.click('#new-session');
await p.waitForSelector('#f-name');
await p.fill('#f-name', 'QR dekóder');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('#scr-session:not([hidden])');
await p.click('#edit-track');
await p.waitForSelector('#trackedit:not([hidden])');
await p.click('#trackedit-modes .mode[data-mode="kozut"]');
await p.waitForSelector('#f-szoveg');
{
  const gombok = await p.$$eval('.modal-backdrop .modal-extra', (ns) => ns.map((n) => n.textContent));
  ok(gombok.some((t) => /QR képről/.test(t)), 'nincs „QR képről” gomb: ' + JSON.stringify(gombok));
  ok(gombok.some((t) => /QR kamerával/.test(t)), 'nincs „QR kamerával” gomb: ' + JSON.stringify(gombok));
}

/* ------- 3. végig: kép kiválasztása → kód → a Közút tervének letöltése */
{
  const kep = new URL('minta-qr-lap.jpg', import.meta.url).pathname;
  p.on('filechooser', async (fc) => { await fc.setFiles(kep); });
  await p.click('.modal-backdrop button.modal-extra:has-text("QR képről")');
  await p.waitForFunction(
    () => /A Közút útvonala/.test((document.querySelector('.modal-backdrop .modal-title') || {}).textContent || ''),
    null, { timeout: 40000 },
  ).catch(() => {});
  const cim = await p.$eval('.modal-backdrop .modal-title', (n) => n.textContent).catch(() => '(nincs ablak)');
  ok(/A Közút útvonala/.test(cim), 'a lapfotóról beolvasott kód után nem a Közút tervét ajánlja: ' + cim);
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
}

await p.screenshot({ path: new URL('ki-qrdekoder.png', import.meta.url).pathname });
await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ saját QR-dekóder: nincs hiba');
process.exit(hiba.length ? 1 : 0);
