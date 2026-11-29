// Beviteli párbeszédek telefonon, felugró billentyűzettel.
// A billentyűzetet a látható magasság csökkentésével utánozzuk: a mezőnek,
// a címkének és a gomboknak ilyenkor is elérhetőnek kell maradnia.
import { chromium, devices } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const b = await chromium.launch();
// iPhone 13 magassága 659 → billentyűzettel kb. 330 képpont marad
const ctx = await b.newContext({ ...devices['iPhone 13'] });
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
await p.fill('#f-name', 'Billentyűzet');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('#scr-session:not([hidden])');
await p.click('#edit-track');
await p.waitForSelector('#trackedit:not([hidden])');
await p.click('#trackedit-modes .mode[data-mode="kozut"]');
await p.waitForSelector('#f-szoveg');
await p.waitForTimeout(400);

/** Mi látszik a megadott magasságú (billentyűzettel csökkentett) képernyőn. */
async function lathato(magassag, fokusz = false) {
  await p.setViewportSize({ width: 390, height: magassag });
  await p.waitForTimeout(400);
  // a telefonon a mezőre koppintva ugrik fel a billentyűzet — ezt utánozzuk
  if (fokusz) { await p.click('#f-szoveg'); await p.waitForTimeout(700); }
  return p.evaluate((h) => {
    const r = (sel) => {
      const n = document.querySelector(sel);
      if (!n) return null;
      const b = n.getBoundingClientRect();
      return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) };
    };
    const lap = document.querySelector('.modal-sheet');
    return {
      mezo: r('#f-szoveg'),
      gomb: r('.modal-backdrop .modal-actions .btn.primary'),
      lapMagas: lap ? Math.round(lap.getBoundingClientRect().height) : 0,
      kepernyo: h,
    };
  }, magassag);
}

/* ---------------------------------- 1. billentyűzet nélkül, teljes magasság */
{
  const v = await lathato(844);
  ok(v.mezo && v.mezo.h > 60, 'a beviteli mező túl alacsony: ' + JSON.stringify(v.mezo));
  ok(v.mezo && v.mezo.bottom <= v.kepernyo, 'a mező kilóg a képernyőről: ' + JSON.stringify(v.mezo));
}

/* ------------------------------------- 2. felugró billentyűzet: 330 képpont */
{
  const v = await lathato(330, true);
  ok(v.mezo != null, 'a beviteli mező eltűnt a billentyűzet mellett');
  ok(v.mezo.top >= -2 && v.mezo.bottom <= v.kepernyo + 2,
    `a mező nem fér a látható területre (mező: ${JSON.stringify(v.mezo)}, képernyő: ${v.kepernyo})`);
  ok(v.mezo.h >= 50, 'a mezőből alig maradt valami: ' + v.mezo.h + 'px');
  ok(v.gomb && v.gomb.bottom <= v.kepernyo + 2,
    'a Beolvasás gomb a képernyőn kívülre került: ' + JSON.stringify(v.gomb));
  ok(v.lapMagas <= v.kepernyo + 2,
    `az ablak magasabb a képernyőnél (${v.lapMagas} > ${v.kepernyo})`);
  await p.screenshot({ path: new URL('ki-billentyuzet.png', import.meta.url).pathname });
}

/* -------------------------------- 3. a magyarázat lenyitható, nem tolja ki */
{
  const reszletek = await p.$('.modal-reszletek');
  ok(reszletek != null, 'nincs lenyitható magyarázat a beolvasó ablakban');
  const nyitva = await p.$eval('.modal-reszletek', (n) => n.open);
  ok(!nyitva, 'a magyarázat alapból nyitva van, és elfoglalja a helyet');
  const szoveg = await p.$eval('.modal-text', (n) => n.textContent);
  ok(szoveg.length < 90, 'a kint maradó leírás túl hosszú: ' + szoveg);
}

/* --------------------------------------- 4. a mező használható is marad */
{
  await p.fill('#f-szoveg', '81 45 -> 27 km');
  const ertek = await p.$eval('#f-szoveg', (n) => n.value);
  ok(ertek === '81 45 -> 27 km', 'a mező nem írható a szűk képernyőn: ' + ertek);
}

/* ------------------- 5. a sok mezős űrlap (új bejárás) is kezelhető marad */
{
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  await p.click('#trackedit-close');
  await p.waitForSelector('#trackedit', { state: 'hidden' });
  await p.click('#tabbar .tab[data-screen="list"]');
  await p.click('#new-session');
  await p.waitForSelector('#f-name');
  await p.setViewportSize({ width: 390, height: 330 });
  await p.waitForTimeout(400);
  await p.click('#f-width');
  await p.waitForTimeout(700);
  const v = await p.evaluate(() => {
    const r = (sel) => {
      const n = document.querySelector(sel);
      if (!n) return null;
      const b = n.getBoundingClientRect();
      return { top: Math.round(b.top), bottom: Math.round(b.bottom) };
    };
    return { mezo: r('#f-width'), gomb: r('.modal-backdrop .modal-actions .btn.primary'), h: window.innerHeight };
  });
  ok(v.mezo && v.mezo.top >= -2 && v.mezo.bottom <= v.h + 2,
    'a szélesség mező nem látszik a billentyűzet mellett: ' + JSON.stringify(v));
  ok(v.gomb && v.gomb.bottom <= v.h + 2,
    'az új bejárás űrlapján a Mentés gomb kicsúszik: ' + JSON.stringify(v));
  await p.fill('#f-width', '3,4');
  ok(await p.$eval('#f-width', (n) => n.value) === '3,4', 'a mező nem írható');
}

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ billentyűzetes párbeszéd: nincs hiba');
process.exit(hiba.length ? 1 : 0);
