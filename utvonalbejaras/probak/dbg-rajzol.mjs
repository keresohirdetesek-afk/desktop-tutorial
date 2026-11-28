import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const LISTA = `81 45 -> 27 km
Mór, Ipar u. - Hammerstein u. - Mester u. - Gyár u. - Deák Ferenc u.
81 26 -> 2 km`;
const b = await chromium.launch();
async function proba(cimke, gomb, online, overpass = 'http://127.0.0.1:8096/api/interpreter') {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 950 } });
  const p = await ctx.newPage();
  const hibak = [];
  p.on('pageerror', (e) => hibak.push('PAGEERROR: ' + e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_|net::|tile|favicon/i.test(m.text())) hibak.push('konzol: ' + m.text());
  });
  await p.addInitScript(([on, ovp]) => {
    localStorage.setItem('tileUrl', 'http://127.0.0.1:8097/{z}/{x}/{y}.png');
    localStorage.setItem('varazslo', '0');
    localStorage.setItem('helyMod', 'gps');
    localStorage.setItem('utadatUrl', ovp);
    localStorage.setItem('onlineUtUrl', 'http://127.0.0.1:8098');
    if (on) localStorage.setItem('onlineUt', '1');
  }, [online, overpass]);
  await p.goto('http://127.0.0.1:8099/index.html');
  await p.waitForSelector('#home-edit');
  await p.waitForFunction(async () => {
    const d = await import('./js/db.js?v=rj');
    return !!(await d.getNetwork());
  }, null, { timeout: 90000 });
  await p.click('#home-edit');
  await p.click('#new-session');
  await p.waitForSelector('#f-name');
  await p.fill('#f-name', cimke);
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForSelector('#scr-session:not([hidden])');
  await p.click('#edit-track');
  await p.waitForSelector('#trackedit:not([hidden])');
  await p.click('#trackedit-modes .mode[data-mode="kozut"]');
  await p.waitForSelector('#f-szoveg');
  await p.fill('#f-szoveg', LISTA);
  const t0 = Date.now();
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForSelector('.modal-backdrop .modal-text', { timeout: 90000 });
  const varakozas = Math.round((Date.now() - t0) / 1000);
  const gombok = await p.$$eval('.modal-backdrop .modal-actions .btn', (ns) => ns.map((n) => n.textContent.trim()));
  if (gomb === 'primary') await p.click('.modal-backdrop .modal-actions .btn.primary');
  else await p.click(`.modal-backdrop button.modal-extra:has-text("${gomb}")`);
  await p.waitForTimeout(2500);
  const allapot = await p.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('utvonalbejaras');
    r.onsuccess = () => {
      const t = r.result.transaction('sessions').objectStore('sessions').getAll();
      t.onsuccess = () => {
        const s = t.result[t.result.length - 1];
        res({ drawn: (s.drawn || []).length, pts: (((s.drawn || [])[0] || {}).pts || []).length });
      };
    };
  }));
  const mod = await p.$eval('#trackedit-modes .mode.on', (n) => n.dataset.mode).catch(() => '?');
  console.log(`${cimke}: beolvasás ${varakozas}s · gombok=${JSON.stringify(gombok)}`
    + ` → drawn=${allapot.drawn} pts=${allapot.pts} mód=${mod} ${hibak.join(' | ')}`);
  await ctx.close();
}
await proba('A-offline-megrajzolom', 'primary', false);
await proba('B-offline-kezzel', 'Megrajzolom kézzel', false);
await proba('C-online-megrajzolom', 'primary', true);
await proba('D-nema-overpass', 'primary', true, 'http://127.0.0.1:9/api/interpreter');
await b.close();
