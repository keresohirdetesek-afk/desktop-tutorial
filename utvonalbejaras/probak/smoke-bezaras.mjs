// Esc és a telefon vissza gombja: a nyitott felületet zárja, nem az
// alkalmazásból lép ki.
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

await p.click('#home-edit');
await p.click('#new-session');
await p.waitForSelector('#f-name');
await p.fill('#f-name', 'Bezárás');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('#scr-session:not([hidden])');

const nyitva = (id) => p.$eval('#' + id, (n) => !n.hidden).catch(() => false);

/* ------------------------------------- 1. Esc zárja a szerkesztőt */
{
  await p.click('#edit-track');
  await p.waitForSelector('#trackedit:not([hidden])');
  await p.waitForTimeout(600);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(500);
  ok(!(await nyitva('trackedit')), 'az Esc nem zárta be a szerkesztőt');
}

/* ---- 1b. rajzolás közben az Esc csak a módból lép ki, nem zár be */
{
  await p.click('#edit-track');
  await p.waitForSelector('#trackedit:not([hidden])');
  await p.waitForTimeout(600);
  await p.click('#trackedit-modes .mode[data-mode="draw"]');
  await p.waitForTimeout(400);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(500);
  ok(await nyitva('trackedit'), 'az Esc a rajzolásból kilépve a szerkesztőt is bezárta');
  const mod = await p.$eval('#trackedit-modes .mode.on', (n) => n.dataset.mode).catch(() => '-');
  ok(mod === 'view', 'az Esc nem a nézegetésre váltott: ' + mod);
  // a módsáv minden gombja elérhető marad
  for (const m of ['kozut', 'add', 'select', 'jelzes']) {
    const lat = await p.$eval(`#trackedit-modes .mode[data-mode="${m}"]`, (n) => {
      const r = n.getBoundingClientRect();
      return r.width > 30 && r.height > 30
        && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.mode') === n;
    }).catch(() => false);
    ok(lat, `a(z) „${m}” mód nem érhető el koppintással`);
  }
  await p.keyboard.press('Escape');
  await p.waitForTimeout(500);
  ok(!(await nyitva('trackedit')), 'a második Esc nem zárta be a szerkesztőt');
}

/* -------------------------- 2. Esc zárja az „Elfér a szerelvény?” lapot */
{
  await p.click('#check-clearance');
  await p.waitForTimeout(1500);
  // a vizsgálat kérdezhet előbb: azt az Esc zárja, utána jön a lap
  for (let i = 0; i < 4 && !(await nyitva('akadalyok')); i++) {
    if (await p.$('.modal-backdrop .modal-actions .btn.primary')) {
      await p.click('.modal-backdrop .modal-actions .btn.primary');
    }
    await p.waitForTimeout(1200);
  }
  if (await nyitva('akadalyok')) {
    await p.keyboard.press('Escape');
    await p.waitForTimeout(500);
    ok(!(await nyitva('akadalyok')), 'az Esc nem zárta be az akadálylapot');
  } else {
    hiba.push('az akadálylap meg sem nyílt');
  }
}

/* --------- 3. a párbeszédet az Esc zárja, az alatta lévő felületet nem */
{
  await p.click('#edit-track');
  await p.waitForSelector('#trackedit:not([hidden])');
  await p.waitForTimeout(500);
  await p.click('#trackedit-modes .mode[data-mode="kozut"]');
  await p.waitForSelector('#f-szoveg');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(400);
  ok(!(await p.$('.modal-backdrop')), 'az Esc nem zárta be a párbeszédet');
  ok(await nyitva('trackedit'), 'az Esc a párbeszéddel együtt a szerkesztőt is bezárta');
}

/* ------- 4. a vissza gomb a felületet zárja, nem lép ki az alkalmazásból */
{
  const cim = p.url();
  await p.goBack();                       // ez a „védőlépés”
  await p.waitForTimeout(600);
  ok(!(await nyitva('trackedit')), 'a vissza gomb nem zárta be a szerkesztőt');
  ok(p.url() === cim, 'a vissza gomb elhagyta az alkalmazást: ' + p.url());
  ok(await p.$('#scr-session:not([hidden])') != null, 'a vissza gomb után nem a bejárás látszik');
}

/* ------ 5. ✕-szel zárva ne maradjon „holt” lépés az előzményben */
{
  const hossz = await p.evaluate(() => history.length);
  await p.click('#edit-track');
  await p.waitForSelector('#trackedit:not([hidden])');
  await p.waitForTimeout(500);
  await p.click('#trackedit-close');           // ✕, nem Esc
  await p.waitForTimeout(700);
  const hossz2 = await p.evaluate(() => history.length);
  ok(hossz2 <= hossz, 'a ✕ után is maradt védőlépés az előzményben: '
    + hossz + ' → ' + hossz2);
  // és a vissza gomb innen már tényleg elhagyja a lapot
  ok(await p.$('#scr-session:not([hidden])') != null, 'a ✕ után nem a bejárás látszik');
}

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ Esc és vissza gomb: nincs hiba');
process.exit(hiba.length ? 1 : 0);
