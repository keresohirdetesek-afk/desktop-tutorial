// Belterületi (utcás) átvezetés a Közút szakaszlistájából:
//   81 45 -> 27 km
//   Mór, Ipar u. - Hammerstein u. - Mester u. - Gyár u. - Deák Ferenc u.
//   81 26 -> 2 km
// Online kiegészítés nélkül figyelmeztet, bekapcsolva megrajzolja az utcákat.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const LISTA = `Induló állomás: Hegyeshalom-határ(BE)
81 45 -> 27 km
Mór, Ipar u. - Hammerstein u. - Mester u. - Gyár u. - Deák Ferenc u.
81 26 -> 2 km
Célállomás: Nagylak ap. határ (KI)`;

const b = await chromium.launch();

/** Egy lap, ahol az útvonal beolvasásáig minden be van állítva. */
async function lap(online) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 950 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => hiba.push('pageerror: ' + e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_|net::|tile|favicon/i.test(m.text())) hiba.push('konzol: ' + m.text());
  });
  await p.addInitScript((on) => {
    localStorage.setItem('tileUrl', 'http://127.0.0.1:8097/{z}/{x}/{y}.png');
    localStorage.setItem('varazslo', '0');
    localStorage.setItem('helyMod', 'gps');
    localStorage.setItem('utadatUrl', 'http://127.0.0.1:8096/api/interpreter');
    localStorage.setItem('onlineUtUrl', 'http://127.0.0.1:8098');
    if (on) localStorage.setItem('onlineUt', '1');
  }, online);
  await p.goto('http://127.0.0.1:8099/index.html');
  await p.waitForSelector('#home-edit');
  await p.waitForFunction(async () => {
    const d = await import('./js/db.js?v=uc');
    return !!(await d.getNetwork());
  }, null, { timeout: 90000 });
  await p.click('#home-edit');
  await p.click('#new-session');
  await p.waitForSelector('#f-name');
  await p.fill('#f-name', 'Utcás átvezetés' + (online ? ' online' : ''));
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForSelector('#scr-session:not([hidden])');
  await p.click('#edit-track');
  await p.waitForSelector('#trackedit:not([hidden])');
  return { ctx, p };
}

/** A lista beolvasása, a megerősítő ablak szövegével tér vissza. */
async function beolvas(p, lista = LISTA) {
  await p.click('#trackedit-modes .mode[data-mode="kozut"]');
  await p.waitForSelector('#f-szoveg');
  await p.fill('#f-szoveg', lista);
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForSelector('.modal-backdrop .modal-text', { timeout: 60000 });
  return p.$eval('.modal-backdrop .modal-text', (n) => n.textContent);
}

/* ------------------------------------------- 1. online kiegészítés nélkül */
{
  const { ctx, p } = await lap(false);
  const szoveg = await beolvas(p);
  ok(/Belterületi átvezetés utcákon/.test(szoveg), 'nem jelzi az utcás átvezetést:\n' + szoveg);
  ok(/Mór: Ipar utca → Hammerstein utca/.test(szoveg), 'nem sorolja fel az utcákat:\n' + szoveg);
  ok(/kézzel kell megrajzolni/.test(szoveg), 'nem mondja meg, mi a teendő:\n' + szoveg);
  ok(/Online kiegészítés/.test(szoveg), 'nem ajánlja az online kiegészítést:\n' + szoveg);
  ok(!/Kihagyott sorok: 3/.test(szoveg), 'az utcasort kihagyottként is beszámítja:\n' + szoveg);

  // egy gombbal bekapcsolható és újraszámol
  const extrak = await p.$$eval('.modal-backdrop .modal-extra', (ns) => ns.map((n) => n.textContent));
  ok(extrak.some((t) => /Online kiegészítés be/.test(t)),
    'nincs gomb az online kiegészítés bekapcsolására: ' + JSON.stringify(extrak));
  await p.click('.modal-backdrop button.modal-extra:has-text("Online kiegészítés be")');
  await p.waitForFunction(
    () => /megrajzolva/.test((document.querySelector('.modal-backdrop .modal-text') || {}).textContent || ''),
    null, { timeout: 60000 },
  ).catch(() => {});
  const ujraSzoveg = await p.$eval('.modal-backdrop .modal-text', (n) => n.textContent);
  ok(/megrajzolva/.test(ujraSzoveg), 'a gomb megnyomása után sem rajzolta meg:\n' + ujraSzoveg);
  await ctx.close();
}

/* ------------------------------- 2. hiányzó utcanév: mondja meg, melyik */
{
  const { ctx, p } = await lap(true);
  const szoveg = await beolvas(p, `81 45 -> 27 km
Mór, Ipar u. - Nincsilyen u.
81 26 -> 2 km`);
  ok(/Nincsilyen utca/.test(szoveg), 'nem mondja meg, melyik utcát nem találta:\n' + szoveg);
  ok(/nem találtam|nem érnek össze/.test(szoveg), 'nem mondja meg az okot:\n' + szoveg);
  await ctx.close();
}

/* ---------------------------------------- 3. online kiegészítéssel: rajzol */
{
  const { ctx, p } = await lap(true);
  const szoveg = await beolvas(p);
  ok(/megrajzolva/.test(szoveg), 'online sem rajzolja meg az utcákat:\n' + szoveg);
  ok(/OpenStreetMap/.test(szoveg), 'nem jelöli meg a forrást:\n' + szoveg);
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForTimeout(1500);

  const vonal = await p.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('utvonalbejaras');
    r.onsuccess = () => {
      const t = r.result.transaction('sessions').objectStore('sessions').getAll();
      t.onsuccess = () => {
        const s = t.result[t.result.length - 1];
        res(((s.drawn || [])[0] || {}).pts || []);
      };
    };
  }));
  ok(vonal.length > 2, 'nem jött létre a megrajzolt útvonal: ' + vonal.length);
  const kitero = vonal.some((pt) => Math.abs(pt.lat - 47.3680) < 0.0005 && Math.abs(pt.lon - 18.1895) < 0.0005);
  ok(kitero, 'a vonal nem megy át a Mester utca sarkán (nincs benne a kitérő)');
  const csali = vonal.some((pt) => Math.abs(pt.lon - 18.2100) < 0.0005 && Math.abs(pt.lat - 47.3690) < 0.0005);
  ok(!csali, 'a vonal a listában nem szereplő Petőfi Sándor utcán megy');
  await ctx.close();
}

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ utcás átvezetés: nincs hiba');
process.exit(hiba.length ? 1 : 0);
