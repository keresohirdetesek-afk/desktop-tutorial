// Az engedély két vége: „Induló állomás: …” és „Célállomás: …”.
// A beolvasás kiírja, a szakasz nevébe kerül, és a bejárás adatlapján is ott van.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const LISTA = `Induló állomás: Hegyeshalom-határ(BE)
81 45 -> 27 km
81 26 -> 2 km
Célállomás: Nagylak ap. határ (KI)`;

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
await p.waitForFunction(async () => {
  const d = await import('./js/db.js?v=all');
  return !!(await d.getNetwork());
}, null, { timeout: 90000 });

await p.click('#home-edit');
await p.click('#new-session');
await p.waitForSelector('#f-name');
await p.fill('#f-name', 'Állomások');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('#scr-session:not([hidden])');
await p.click('#edit-track');
await p.waitForSelector('#trackedit:not([hidden])');
await p.click('#trackedit-modes .mode[data-mode="kozut"]');
await p.waitForSelector('#f-szoveg');
await p.fill('#f-szoveg', LISTA);
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('.modal-backdrop .modal-text', { timeout: 60000 });

const szoveg = await p.$eval('.modal-backdrop .modal-text', (n) => n.textContent);
ok(/Hegyeshalom-határ\(BE\)\s*→\s*Nagylak ap\. határ \(KI\)/.test(szoveg),
  'a beolvasó összegzőben nincs ott az induló és a cél állomás:\n' + szoveg);
// a határátkelő koordinátája a beépített listából
ok(/Induló állomás: .*(megvan|hozzátettem)/.test(szoveg),
  'nem oldotta fel az induló állomást a határátkelő-listából:\n' + szoveg);
ok(/Célállomás: .*(megvan|hozzátettem)/.test(szoveg),
  'nem oldotta fel a cél állomást:\n' + szoveg);
ok(!/Kihagyott sorok/.test(szoveg), 'az állomássorokat kihagyottként is számolja:\n' + szoveg);
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForTimeout(1200);

// a tervezett szakasz neve a két végpont
const nev = await p.$eval('#trackedit-drawn-list .section-row', (n) => n.textContent);
ok(/Hegyeshalom/.test(nev) && /Nagylak/.test(nev),
  'a szakasz neve nem az útvonal két vége: ' + nev);

// a bejárás adatlapján is látszik
await p.click('#trackedit-close');
await p.waitForSelector('#trackedit', { state: 'hidden' });
await p.waitForTimeout(600);
const meta = await p.$eval('#session-meta', (n) => n.textContent);
ok(/Útvonal/.test(meta) && /Hegyeshalom/.test(meta) && /Nagylak/.test(meta),
  'a bejárás adatlapján nincs ott az útvonal két vége: '
  + (meta.match(/Útvonal[^A-ZÁÉÍÓÖŐÚÜŰ]*/) || ['—'])[0]);

// és a tárolóban is megmarad
const tarolt = await p.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('utvonalbejaras');
  r.onsuccess = () => {
    const t = r.result.transaction('sessions').objectStore('sessions').getAll();
    t.onsuccess = () => res((t.result[t.result.length - 1] || {}).utvonal || null);
  };
}));
ok(tarolt && /Hegyeshalom/.test(tarolt.indulo || ''), 'nem mentődött az induló állomás: ' + JSON.stringify(tarolt));
ok(tarolt && /Nagylak/.test(tarolt.cel || ''), 'nem mentődött a cél állomás: ' + JSON.stringify(tarolt));

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ induló és cél állomás: nincs hiba');
process.exit(hiba.length ? 1 : 0);
