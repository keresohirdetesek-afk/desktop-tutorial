// Mérőállomások: az útvonal mentén a listában, menet közben az „Előttünk”
// dobozban. Forrás: ÚVR (beépített állomány, internet nélkül is megy).
import { chromium, devices } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const b = await chromium.launch();

/* --------------------------- 1. a keresés maga (böngészőben, adat nélkül) */
{
  const p = await (await b.newContext()).newPage();
  await p.goto('http://127.0.0.1:8099/index.html');
  await p.waitForSelector('#home-edit');
  const r = await p.evaluate(async () => {
    const h = await import('./js/hatarpont.js?v=m1');
    const lista = await h.meroAllomasok();
    // a 43-as/M43 mellett lévő Kéthalom a Szeged–Nagylak útvonalon van
    const vonal = [
      { lat: 46.2746, lon: 20.4360 }, { lat: 46.2600, lon: 20.5000 },
      { lat: 46.2200, lon: 20.7000 },
    ];
    const talalt = await h.meroUtvonalon(vonal, 1500);
    return { darab: lista ? lista.darab : 0, talalt: talalt.map((m) => m.nev) };
  });
  ok(r.darab === 65, 'nem töltődött be mind a 65 mérőállomás: ' + r.darab);
  ok(r.talalt.some((n) => /Kéthalom/.test(n)),
    'az útvonal melletti mérőállomást nem találta meg: ' + JSON.stringify(r.talalt));
  ok(!r.talalt.some((n) => /Záhony|Sopron/.test(n)),
    'távoli mérőállomást is az útvonalra tett: ' + JSON.stringify(r.talalt));
}

/* ------------------- 2. az „Elfér a szerelvény?” ablakban megjelenik-e */
{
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
    const d = await import('./js/db.js?v=m2');
    return !!(await d.getNetwork());
  }, null, { timeout: 90000 });
  await p.click('#home-edit');
  await p.click('#new-session');
  await p.waitForSelector('#f-name');
  await p.fill('#f-name', 'Mérőállomás');
  await p.fill('#f-weight', '62');
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForSelector('#scr-session:not([hidden])');
  await p.click('#edit-track');
  await p.waitForSelector('#trackedit:not([hidden])');
  await p.click('#trackedit-modes .mode[data-mode="kozut"]');
  await p.waitForSelector('#f-szoveg');
  // M43: Szeged → Nagylak, a Kéthalom mérőállomás mellett
  await p.fill('#f-szoveg', 'M43 0 -> 57 km');
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForSelector('.modal-backdrop .modal-text', { timeout: 60000 });
  await p.click('.modal-backdrop .modal-actions .btn.primary');
  await p.waitForTimeout(1500);
  await p.click('#trackedit-close');
  await p.waitForSelector('#trackedit', { state: 'hidden' });

  await p.click('#check-clearance');
  await p.waitForSelector('#akadalyok:not([hidden])', { timeout: 60000 });
  await p.waitForSelector('.mero-doboz:not([hidden])', { timeout: 20000 });
  const doboz = await p.$eval('.mero-doboz', (n) => n.textContent);
  ok(/Mérőállomás az útvonalon/.test(doboz), 'nincs mérőállomás-doboz: ' + doboz.slice(0, 80));
  ok(/Kéthalom/.test(doboz), 'a Kéthalom mérőállomás nincs a listában: ' + doboz.slice(0, 200));
  ok(/online nem fizethető/.test(doboz), 'nem írja ki a beadási szabályt');
  await ctx.close();
}

/* ------------------------- 3. menet közben az „Előttünk” dobozban */
// a próbapontokat magából az úthálózatból vesszük, hogy biztosan az úton legyenek
const utonLevoPontok = await (async () => {
  const p0 = await (await b.newContext()).newPage();
  await p0.goto('http://127.0.0.1:8099/index.html');
  await p0.waitForSelector('#home-edit');
  await p0.waitForFunction(async () => {
    const d = await import('./js/db.js?v=m0');
    return !!(await d.getNetwork());
  }, null, { timeout: 90000 });
  const r = await p0.evaluate(async () => {
    const d = await import('./js/db.js?v=m0b');
    const u = await import('./js/uthalozat.js?v=m0b');
    const net = await d.getNetwork();
    return [25000, 27000, 29000].map((m) => u.pointOnRoad(net, 'M43', m));
  });
  await p0.context().close();
  return r;
})();
ok(utonLevoPontok.every((q) => q && q.lat), 'nem kaptam pontot az M43-ról: ' + JSON.stringify(utonLevoPontok));

{
  const ctx = await b.newContext({
    ...devices['iPhone 13'],
    permissions: ['geolocation'],
    // M43, a Kéthalom mérőállomás (31,2 km) előtt pár kilométerrel
    geolocation: { latitude: utonLevoPontok[0].lat, longitude: utonLevoPontok[0].lon, accuracy: 8 },
  });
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
    const d = await import('./js/db.js?v=m3');
    return !!(await d.getNetwork());
  }, null, { timeout: 90000 });
  await p.click('#tabbar .tab[data-screen="helyzet"]');
  await p.waitForSelector('#scr-helyzet:not([hidden])');
  await p.waitForFunction(() => document.querySelector('#hz-ut').textContent.trim() !== '—',
    null, { timeout: 30000 });
  // elindulunk a mérőállomás felé (növekvő szelvény)
  for (const q of utonLevoPontok.slice(1)) {
    await ctx.setGeolocation({ latitude: q.lat, longitude: q.lon, accuracy: 6 });
    await p.waitForTimeout(1300);
  }
  const sorok = await p.$$eval('#hz-elottunk .hz-sor', (ns) => ns.map((n) => n.textContent));
  ok(sorok.some((t) => /⚖️|mérőállomás/i.test(t)),
    'menet közben nem jelzi az előttünk lévő mérőállomást: ' + JSON.stringify(sorok.slice(0, 4)));
  await ctx.close();
}

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ mérőállomások: nincs hiba');
process.exit(hiba.length ? 1 : 0);
