// Vonalas ikonkészlet és érintőfelületek.
//
// Az emodzsik helyett egységes SVG-ikonok vannak. Ez a próba ellenőrzi,
// hogy minden ikonhivatkozás létezik, hogy a gombokon nem maradt emodzsi,
// és hogy telefonon minden gomb elég nagy a koppintáshoz.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{27BF}\u{2B00}-\u{2BFF}]/u;

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
const p = await ctx.newPage();
p.on('pageerror', (e) => hiba.push('pageerror: ' + e.message));
await p.addInitScript(() => {
  localStorage.setItem('tileUrl', 'http://127.0.0.1:8097/{z}/{x}/{y}.png');
  localStorage.setItem('varazslo', '0');
  localStorage.setItem('helyMod', 'gps');
});
await p.goto('http://127.0.0.1:8099/index.html');
await p.waitForSelector('#home-edit');
await p.waitForTimeout(1500);

/* ------------------------- 1. minden ikonhivatkozás létező rajzra mutat */
{
  const r = await p.evaluate(() => {
    const megvan = new Set([...document.querySelectorAll('symbol[id^="ik-"]')].map((s) => s.id));
    const kell = [...document.querySelectorAll('use')]
      .map((u) => (u.getAttribute('href') || '').replace('#', ''))
      .filter((h) => h.startsWith('ik-'));
    return { hianyzo: [...new Set(kell.filter((h) => !megvan.has(h)))], db: kell.length, keszlet: megvan.size };
  });
  ok(r.hianyzo.length === 0, 'hiányzó ikon: ' + r.hianyzo.join(', '));
  ok(r.db > 30, 'kevés ikonhivatkozás: ' + r.db);
  ok(r.keszlet > 20, 'kevés ikon a készletben: ' + r.keszlet);
}

/* ------------------------------ 2. az ikonok tényleg kirajzolódnak */
{
  const meret = await p.evaluate(() => {
    for (const n of document.querySelectorAll('.ik')) {
      if (n.closest('.ikon-keszlet') || n.offsetParent === null) continue;
      const r = n.getBoundingClientRect();
      if (r.width > 0) return [Math.round(r.width), Math.round(r.height)];
    }
    return null;
  });
  ok(meret && meret[0] >= 12 && meret[1] >= 12, 'az ikonok nem látszanak: ' + JSON.stringify(meret));
}

/* --------------------------------- 3. a gombokon ne maradjon emodzsi */
async function gombSzovegek() {
  return p.$$eval('button:not([hidden])', (ns) => ns
    .filter((n) => n.offsetParent !== null)
    .map((n) => (n.innerText || '').trim())
    .filter(Boolean));
}
{
  const sz = await gombSzovegek();
  const rosszak = sz.filter((t) => /[\u{1F000}-\u{1FAFF}]/u.test(t));
  ok(rosszak.length === 0, 'emodzsi maradt a kezdőlap gombjain: ' + JSON.stringify(rosszak));
}

/* ------------------------------ 4. szerkesztő: módsáv telefonon */
await p.click('#home-edit');
await p.click('#new-session');
await p.waitForSelector('#f-name');
await p.fill('#f-name', 'Ikonok');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('#scr-session:not([hidden])');
{
  const sz = await gombSzovegek();
  const rosszak = sz.filter((t) => EMOJI.test(t));
  ok(rosszak.length === 0, 'emodzsi maradt a bejárás gombjain: ' + JSON.stringify(rosszak));
  // a kiemelt szerkesztés gomb ott van, és beszédes
  const fo = await p.$eval('#edit-track', (n) => n.innerText.replace(/\s+/g, ' ').trim());
  ok(/Útvonal szerkesztése/.test(fo), 'nincs kiemelt szerkesztés gomb: ' + fo);
}

await p.click('#edit-track');
await p.waitForSelector('#trackedit:not([hidden])');
await p.waitForTimeout(900);
{
  // mind a hat mód elérhető, és elég nagy a koppintáshoz
  const modok = await p.$$eval('#trackedit-modes .mode', (ns) => ns.map((n) => {
    const r = n.getBoundingClientRect();
    const k = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return {
      mod: n.dataset.mode,
      w: Math.round(r.width),
      h: Math.round(r.height),
      elerheto: !!k && k.closest('.mode') === n,
      felirat: n.innerText.trim(),
      ikon: !!n.querySelector('.ik use'),
    };
  }));
  ok(modok.length === 6, 'nem hat mód van: ' + modok.length);
  for (const m of modok) {
    ok(m.elerheto, `a(z) „${m.mod}” mód nem koppintható`);
    ok(m.h >= 44, `a(z) „${m.mod}” mód túl alacsony: ${m.h} px`);
    ok(m.w >= 40, `a(z) „${m.mod}” mód túl keskeny: ${m.w} px`);
    ok(m.ikon, `a(z) „${m.mod}” módnak nincs ikonja`);
    ok(!EMOJI.test(m.felirat), `emodzsi a(z) „${m.mod}” feliratában: ${m.felirat}`);
    ok(m.felirat.length <= 9, `túl hosszú felirat telefonra: „${m.felirat}”`);
  }
}

/* --------------------- 5. a kiválasztott mód halványan kiemelve */
{
  await p.click('#trackedit-modes .mode[data-mode="draw"]');
  await p.waitForTimeout(400);
  const r = await p.evaluate(() => {
    const on = document.querySelector('#trackedit-modes .mode.on');
    const ki = document.querySelector('#trackedit-modes .mode:not(.on)');
    const h = (n) => getComputedStyle(n).backgroundColor;
    return { mod: on && on.dataset.mode, onBg: on && h(on), kiBg: ki && h(ki) };
  });
  ok(r.mod === 'draw', 'nem a rajzolás lett az aktív mód: ' + r.mod);
  ok(r.onBg && r.onBg !== r.kiBg, 'az aktív mód nincs kiemelve: ' + r.onBg + ' vs ' + r.kiBg);
}

/* --------------- 6. a szerkesztő gombjain sincs emodzsi */
{
  const sz = await gombSzovegek();
  const rosszak = sz.filter((t) => EMOJI.test(t));
  ok(rosszak.length === 0, 'emodzsi maradt a szerkesztő gombjain: ' + JSON.stringify(rosszak));
}

await p.screenshot({ path: new URL('ki-ikonok.png', import.meta.url).pathname });
await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ ikonok és érintőfelületek: nincs hiba');
process.exit(hiba.length ? 1 : 0);
