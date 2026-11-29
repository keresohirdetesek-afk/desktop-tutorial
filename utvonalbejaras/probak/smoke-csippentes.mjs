// Valódi (a böngésző érintéskezelésén átmenő) csippentés a két térképen.
// A szintetikus pointer-események nem mutatják meg, ha a böngésző maga
// viszi el a mozdulatot (touch-action), ezért itt igazi érintést küldünk.
import { chromium, devices } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const b = await chromium.launch();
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
const cdp = await ctx.newCDPSession(p);

/** Két ujjal széthúzás a megadott elem közepén, valódi érintésekkel. */
async function csippentes(sel, lepes = 10) {
  const dob = await p.$eval(sel, (n) => {
    const r = n.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const pont = (dx) => [
    { x: dob.x - dx, y: dob.y, id: 1 },
    { x: dob.x + dx, y: dob.y, id: 2 },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pont(40) });
  for (let i = 1; i <= lepes; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pont(40 + i * 6) });
    await p.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(250);
}

/** Csippentés, majd az egyik ujj felemelése és húzás a maradékkal. */
async function csippentesMajdHuzas(sel) {
  const dob = await p.$eval(sel, (n) => {
    const r = n.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const a = (dx) => ({ x: dob.x - dx, y: dob.y, id: 1 });
  const c = (dx) => ({ x: dob.x + dx, y: dob.y, id: 2 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a(40), c(40)] });
  for (let i = 1; i <= 6; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [a(40 + i * 8), c(40 + i * 8)] });
    await p.waitForTimeout(16);
  }
  // a jobb oldali ujj felemelkedik, a bal marad — itt ugrott eddig a térkép
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [a(88)] });
  await p.waitForTimeout(120);
  const elotte = await nezet();
  // a maradék ujj EGY HELYBEN marad: a nézet nem változhat
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [a(88)] });
  await p.waitForTimeout(120);
  const utana = await nezet();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(150);
  return { elotte, utana };
}

const nezet = () => p.evaluate(() => (window.__ubNezet ? { ...window.__ubNezet() } : null));

/* ---------------------------------------- 1. a bejárás térképe (kezdőlap) */
await p.click('#home-edit');
await p.click('#new-session');
await p.waitForSelector('#f-name');
await p.fill('#f-name', 'Csippentés');
await p.click('.modal-backdrop .modal-actions .btn.primary');
await p.waitForSelector('#scr-session:not([hidden])');
await p.waitForTimeout(800);

// a nézet kiolvasásához kiadjuk a MapView állapotát
await p.evaluate(() => {
  window.__ubNezet = () => {
    const v = window.__ubTrackView;
    return v ? { k: v.view.k, tx: v.view.tx, ty: v.view.ty } : null;
  };
});
const vanKiadva = await p.evaluate(() => !!window.__ubTrackView);
ok(vanKiadva, 'a bejárás térképének nézete nem érhető el a próbából (window.__ubTrackView)');

if (vanKiadva) {
  const elotte = await nezet();
  await csippentes('#track-canvas');
  const utana = await nezet();
  ok(utana.k > elotte.k * 1.3,
    `a bejárás térképén a csippentés nem nagyított (${elotte.k.toFixed(2)} → ${utana.k.toFixed(2)})`);
}

/* ------------------------------------------------- 2. a szerkesztő térképe */
await p.click('#edit-track');
await p.waitForSelector('#trackedit:not([hidden])');
await p.waitForTimeout(600);
await p.evaluate(() => {
  window.__ubNezet = () => {
    const v = window.__ubEditorView;
    return v ? { k: v.view.k, tx: v.view.tx, ty: v.view.ty } : null;
  };
});
const vanSzerk = await p.evaluate(() => !!window.__ubEditorView);
ok(vanSzerk, 'a szerkesztő térképének nézete nem érhető el a próbából (window.__ubEditorView)');

if (vanSzerk) {
  const elotte = await nezet();
  await csippentes('#trackedit-canvas');
  const utana = await nezet();
  ok(utana.k > elotte.k * 1.3,
    `a szerkesztőben a csippentés nem nagyított (${elotte.k.toFixed(2)} → ${utana.k.toFixed(2)})`);

  const { elotte: e2, utana: u2 } = await csippentesMajdHuzas('#trackedit-canvas');
  ok(Math.abs(u2.tx - e2.tx) < 1 && Math.abs(u2.ty - e2.ty) < 1,
    `az ujj felemelése után elugrott a térkép (${JSON.stringify(e2)} → ${JSON.stringify(u2)})`);
}

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ valódi csippentés: nincs hiba');
process.exit(hiba.length ? 1 : 0);
