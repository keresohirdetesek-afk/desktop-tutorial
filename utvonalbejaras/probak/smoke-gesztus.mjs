// Térképmozdulatok: csippentés, tolás csippentés közben, és a legfontosabb —
// amikor az egyik ujj felemelkedik, a térkép NE ugorjon a maradék ujjhoz.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };
const kozel = (a, b, tures, m) => ok(Math.abs(a - b) <= tures, `${m} (${a.toFixed(1)} ≠ ${b.toFixed(1)})`);

const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 800, height: 600 } })).newPage();
p.on('pageerror', (e) => hiba.push('pageerror: ' + e.message));
await p.goto('http://127.0.0.1:8099/index.html');
await p.waitForSelector('#home-edit');

// A nézetkezelőt önálló vásznon próbáljuk ki: így pontosan a mozdulatokat
// mérjük, nem a rajzolást.
const eredmeny = await p.evaluate(async () => {
  const { MapView } = await import('./js/terkepnezet.js?v=gesz');
  const c = document.createElement('canvas');
  c.width = 400; c.height = 400;
  c.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:400px';
  document.body.appendChild(c);
  const nezet = new MapView(c, { draw: () => {}, doubleTap: false });

  const ujj = (tipus, id, x, y) => c.dispatchEvent(new PointerEvent(tipus, {
    pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, isPrimary: id === 1,
  }));
  const allapot = () => ({ k: nezet.view.k, tx: nezet.view.tx, ty: nezet.view.ty });
  const ki = {};

  /* 1. csippentés: két ujj széthúzása a vászon közepén */
  ujj('pointerdown', 1, 150, 200);
  ujj('pointerdown', 2, 250, 200);
  ujj('pointermove', 1, 100, 200);
  ujj('pointermove', 2, 300, 200);
  ki.nagyitas = allapot();

  /* 2. tolás csippentés közben: mindkét ujj 40 képponttal jobbra */
  ujj('pointermove', 1, 140, 200);
  ujj('pointermove', 2, 340, 200);
  ki.tolas = allapot();

  /* 3. az egyik ujj felemelkedik — itt ugrott el eddig a térkép */
  ujj('pointerup', 2, 340, 200);
  ki.felemelesUtan = allapot();

  /* 4. a maradék ujj egy helyben: a nézet nem változhat */
  ujj('pointermove', 1, 140, 200);
  ki.allvaMarad = allapot();

  /* 5. a maradék ujjal húzunk 60 képpontot jobbra, 20-at le */
  ujj('pointermove', 1, 200, 220);
  ki.huzas = allapot();
  ujj('pointerup', 1, 200, 220);

  /* 6. egyujjas koppintás után ne maradjon beragadt fogás */
  let koppintas = null;
  nezet.onTap = (pt) => { koppintas = pt; return false; };
  ujj('pointerdown', 3, 50, 50);
  ujj('pointerup', 3, 50, 50);
  ki.koppintas = koppintas;

  /* 7. csippentés után felengedve NE legyen koppintás */
  let koppintas2 = null;
  nezet.onTap = (pt) => { koppintas2 = pt; return false; };
  ujj('pointerdown', 4, 150, 150);
  ujj('pointerdown', 5, 250, 150);
  ujj('pointermove', 4, 140, 150);
  ujj('pointerup', 5, 250, 150);
  ujj('pointerup', 4, 140, 150);
  ki.koppintasCsippentesUtan = koppintas2;

  c.remove();
  return ki;
});

/* 1. széthúzás: 100 → 200 képpont távolság = kétszeres nagyítás */
kozel(eredmeny.nagyitas.k, 2, 0.01, 'a csippentés nem kétszeresre nagyított');

/* 2. a két ujj együtt 40 képponttal jobbra: a térkép is annyit menjen */
kozel(eredmeny.tolas.tx - eredmeny.nagyitas.tx, 40, 0.5,
  'csippentés közben a térkép nem követi a két ujj mozgását');
kozel(eredmeny.tolas.k, 2, 0.01, 'a tolás közben elmászott a nagyítás');

/* 3-4. a felemelés és az azt követő „állás” nem mozdíthatja a térképet */
kozel(eredmeny.felemelesUtan.tx, eredmeny.tolas.tx, 0.01, 'az ujj felemelésekor elugrott a térkép');
kozel(eredmeny.allvaMarad.tx, eredmeny.tolas.tx, 0.01,
  'a maradék ujj mozdulatlanul is elvitte a térképet (ez volt a hiba)');
kozel(eredmeny.allvaMarad.ty, eredmeny.tolas.ty, 0.01, 'a térkép függőlegesen ugrott el');

/* 5. a maradék ujjal való húzás pontosan annyit mozgasson */
kozel(eredmeny.huzas.tx - eredmeny.allvaMarad.tx, 60, 0.01, 'a húzás nem pontosan követi az ujjat');
kozel(eredmeny.huzas.ty - eredmeny.allvaMarad.ty, 20, 0.01, 'a függőleges húzás nem pontos');

/* 6-7. koppintás igen, csippentés utáni felengedés nem */
ok(eredmeny.koppintas != null, 'az egyszerű koppintás elveszett');
ok(eredmeny.koppintasCsippentesUtan == null, 'a csippentés végén koppintásnak vette a felengedést');

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ térképmozdulatok: nincs hiba');
process.exit(hiba.length ? 1 : 0);
