// A megosztható útvonaltervező mag (mag/utvonalmag.js) önállóan.
//
// A próba egy ÜRES lapot tölt be, amelyen az appból semmi nincs — csak a
// csomagolt mag, úgy behúzva, ahogy egy másik alkalmazás tenné. Így az is
// kiderül, ha a mag véletlenül az app valamelyik részére támaszkodna.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1100, height: 800 } });
const p = await ctx.newPage();
p.on('pageerror', (e) => hiba.push('pageerror: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::/i.test(m.text())) hiba.push('console: ' + m.text().slice(0, 160)); });
await p.addInitScript(() => {
  localStorage.setItem('naviterUrl', 'http://127.0.0.1:8092');
  localStorage.setItem('utadatUrl', 'http://127.0.0.1:8096/api/interpreter');
  localStorage.setItem('tervezoUrl', 'http://127.0.0.1:8098');
});
await p.goto('http://127.0.0.1:8099/probak/mag-pelda.html');
await p.waitForFunction(() => window.__kesz, null, { timeout: 20000 });

/* ------------------------------------------------- 1. elindul-e */
{
  const r = await p.evaluate(async () => {
    const t0 = performance.now();
    window.__mag = await window.__utvonalMag();
    return {
      ms: Math.round(performance.now() - t0),
      keszen: window.__mag.keszen(),
      info: window.__mag.halozatInfo(),
      forras: window.__mag.forras(),
      szakasz: await window.__mag.szakaszAdatInfo(),
    };
  });
  ok(r.keszen === true, 'a mag nem töltötte be az úthálózati adatot');
  ok(r.info && r.info.utak > 1000, 'kevés út a hálózatban: ' + JSON.stringify(r.info));
  ok(r.info && r.info.szakaszok > 10000, 'kevés szelvény: ' + (r.info && r.info.szakaszok));
  ok(r.info && /\d{4}-\d{2}-\d{2}/.test(r.info.keszult || ''), 'nincs adatdátum: ' + (r.info && r.info.keszult));
  ok(/NAP|Adathozzáférési/.test(r.forras || ''), 'nincs forrásmegjelölés: ' + r.forras);
  ok(r.szakasz && /\d{4}-\d{2}-\d{2}/.test(r.szakasz.keszult || ''),
    'nincs szakaszadat-dátum: ' + JSON.stringify(r.szakasz));
  console.log(`   (indulás: ${r.ms} ms, ${r.info.utak} út, ${r.info.szakaszok.toLocaleString('hu')} szelvény)`);
}

/* -------------------------------- 2. koordináta → útszám, szelvény */
{
  const r = await p.evaluate(async () => {
    const hol = window.__mag.utszamPonthoz(47.376131, 18.190796, 400);
    const reszletes = await window.__mag.szakaszLeirasPonthoz(47.376131, 18.190796, 400);
    return { hol, reszletes };
  });
  ok(r.hol && r.hol.utszam, 'nem talált utat a ponthoz: ' + JSON.stringify(r.hol));
  ok(r.hol && /^\d+\s*km\s*\+\s*\d+\s*m$/.test(r.hol.szelveny || ''),
    'nem km+m alakú a szelvény: ' + (r.hol && r.hol.szelveny));
  ok(r.reszletes && r.reszletes.szelvenySzoveg, 'nincs részletes leírás');
  console.log(`   (pont → ${r.hol && r.hol.utszam} ${r.hol && r.hol.szelveny})`);
}

/* ------------------------------------ 3. szakaszlistából útvonal */
{
  const r = await p.evaluate(async () => {
    const e = await window.__mag.szelvenyekbol('81 0 -> 30 km');
    window.__utvonal = e && e.pts;
    return e && {
      pontok: e.pts.length, km: e.km, szakaszok: e.szakaszok.length,
      kihagyott: e.kihagyott, hiany: e.hiany,
    };
  });
  ok(r && r.pontok > 20, 'kevés pont az összeállított útvonalon: ' + JSON.stringify(r));
  ok(r && r.km > 25 && r.km < 36, 'nem stimmel a hossz (kb. 30 km várható): ' + (r && r.km));
  ok(r && r.szakaszok === 1, 'nem egy szakaszt ismert fel: ' + (r && r.szakaszok));
  ok(r && (!r.kihagyott || !r.kihagyott.length), 'kihagyott sor: ' + JSON.stringify(r && r.kihagyott));
  console.log(`   (81-es út 0–30 km → ${r.km} km, ${r.pontok} pont)`);
}

/* ------------------------------------------- 4. QR-link → Közút terve */
{
  const r = await p.evaluate(async () => {
    // a QR-ben lévő teljes cím felismerése
    const link = 'https://naviter.kozut.hu/manual-planning?externalPlanId=7ee6f724-eb16-4607-af2b-698eff0f737e';
    const h = window.__mag.kozutHivatkozas(link);
    // a letöltést a próbakiszolgálóról kérjük (csak az azonosítót adjuk át,
    // így a beállított címre megy)
    const terv = await window.__mag.kozutTerv('7ee6f724-eb16-4607-af2b-698eff0f737e');
    return { id: h && h.id, pontok: terv && terv.pts && terv.pts.length, km: terv && terv.km, hiba: terv && terv.hiba };
  });
  ok(r.id === '7ee6f724-eb16-4607-af2b-698eff0f737e', 'nem ismerte fel a hivatkozást: ' + r.id);
  ok(r.pontok > 2, 'nem töltötte le a Közút tervét: ' + JSON.stringify(r));
  console.log(`   (Közút terve: ${r.km} km, ${r.pontok} pont)`);
}

/* -------------------------------- 5. szakaszokra bontás és akadályok */
{
  const r = await p.evaluate(async () => {
    const szakaszok = window.__mag.vonalSzakaszokra(window.__utvonal);
    const akad = await window.__mag.akadalyok(window.__utvonal,
      { width: 3.2, height: 4.8, weight: 90, axleLoad: 11 });
    return {
      szakaszok: szakaszok.length,
      elso: szakaszok[0],
      talalatok: akad.talalatok.length,
      ellenorzott: akad.ellenorzott,
      hiany: akad.hiany,
      pelda: akad.talalatok.slice(0, 2),
    };
  });
  ok(r.szakaszok >= 1, 'nem bontotta szakaszokra az útvonalat');
  ok(r.elso && r.elso.utszam && Number.isFinite(r.elso.tol) && Number.isFinite(r.elso.ig),
    'hiányos szakasz: ' + JSON.stringify(r.elso));
  ok(r.ellenorzott > 0, 'nem ellenőrzött semmit: ' + JSON.stringify(r));
  ok(Array.isArray(r.hiany) && r.hiany.length === 0,
    'hiányzó járműadatot jelez, pedig mindet megadtuk: ' + JSON.stringify(r.hiany));
  console.log(`   (akadályellenőrzés: ${r.szakaszok} szakasz, ${r.ellenorzott} ellenőrzött elem, `
    + `${r.talalatok} találat)`);
}

/* ====================================================================
   5b. A SZIGORÚ ÚT: a Közút tervéből minden, egy lépésben.
   A vonal kizárólag a Közúttól jön; a NAP adatból csak ráolvassuk, hol
   halad és mibe ütközik. A megjelenítés a hívó dolga — ezért minden
   akadályhoz koordináta is jár.
   ==================================================================== */
{
  const r = await p.evaluate(async () => {
    // a próbakiszolgálón ez a terv valódi úton (M1, 100–170 km) fekszik
    const e = await window.__mag.engedelyUtvonal({
      link: '11111111-1111-4111-8111-111111111111',
      jarmu: { width: 3.2, height: 4.8, weight: 90, axleLoad: 11 },
    });
    window.__engedely = e;
    return e && {
      hiba: e.hiba,
      forras: e.forras,
      km: e.km,
      pontok: e.pts && e.pts.length,
      szakaszok: e.szakaszok,
      akadalyDb: e.akadalyok && e.akadalyok.length,
      koordinatas: e.akadalyok ? e.akadalyok.filter((x) => x.lat != null).length : 0,
      pelda: e.akadalyok && e.akadalyok[0],
      mero: e.meroallomasok && e.meroallomasok.length,
    };
  });
  ok(!r.hiba, 'nem jött létre az engedély-útvonal: ' + r.hiba);
  ok(r.forras === 'kozut', 'nem a Közút a forrás: ' + r.forras);
  ok(r.pontok > 100, 'kevés pont a Közút tervéből: ' + r.pontok);
  ok(r.szakaszok && r.szakaszok.length >= 1,
    'a Közút vonalára nem sikerült ráolvasni az útszámot és a szelvényt');
  const m1 = (r.szakaszok || []).find((x) => x.utszam === 'M1');
  ok(!!m1, 'nem az M1-et ismerte fel: ' + JSON.stringify(r.szakaszok));
  ok(m1 && m1.ig - m1.tol > 60000, 'túl rövid a felismert szakasz: '
    + (m1 && Math.round((m1.ig - m1.tol) / 1000)) + ' km');
  ok(r.akadalyDb > 0, 'nem talált egyetlen akadályt sem a 4,8 m magas, 90 t-s szerelvénynek');
  ok(r.koordinatas === r.akadalyDb,
    `${r.akadalyDb - r.koordinatas} akadályhoz nincs koordináta — azokat nem lehetne kirakni a térképre`);
  ok(r.pelda && r.pelda.hely && r.pelda.szoveg, 'hiányos akadály: ' + JSON.stringify(r.pelda));
  console.log(`   (Közút terve → M1 ${Math.round(m1.tol / 1000)}–${Math.round(m1.ig / 1000)} km, `
    + `${r.akadalyDb} akadály, mind koordinátával)`);
}

/* --------------------------------- 5c. szelvény keresése a térképre */
{
  const r = await p.evaluate(() => {
    const a = window.__mag.szelvenyHelye('M1', '120+500');
    const b = window.__mag.szelvenyHelye('M1', 120500);
    const c = window.__mag.szelvenyHelye('M1', '9999+000');
    const d = window.__mag.szelvenyHelye('NINCSILYEN', '1+000');
    return { a, egyezik: !!a && !!b && Math.abs(a.lat - b.lat) < 1e-9, c, d };
  });
  ok(r.a && Number.isFinite(r.a.lat), 'nem találta meg az M1 120+500-at: ' + JSON.stringify(r.a));
  ok(r.a && r.a.szelveny.includes('120'), 'rossz szelvény jött vissza: ' + (r.a && r.a.szelveny));
  ok(r.egyezik, 'a szöveges és a méteres alak más helyet ad');
  ok(r.c === null, 'nem létező szelvényre is adott helyet');
  ok(r.d === null, 'nem létező útszámra is adott helyet');
  console.log(`   (M1 120+500 → ${r.a.lat.toFixed(5)}, ${r.a.lon.toFixed(5)})`);
}

/* ---------- 5d. saját továbbító a Közút-tervekhez (más eredetű lapnak) */
{
  const r = await p.evaluate(async () => {
    // itt a 8093-as NÉMA kiszolgáló áll be „saját továbbítónak”: ha a mag
    // tényleg oda fordul, időtúllépést kapunk — nem a valódi címet hívja
    const sajat = await window.__utvonalMag({
      halozat: null, sajatHalozat: true, kozutAlap: 'http://127.0.0.1:8092',
    });
    const jo = await sajat.kozutTerv('7ee6f724-eb16-4607-af2b-698eff0f737e');
    return { pontok: jo && jo.pts && jo.pts.length, hiba: jo && jo.hiba };
  });
  ok(r.pontok > 2, 'a saját továbbítón át nem jött meg a terv: ' + JSON.stringify(r));
  console.log(`   (saját továbbítón át: ${r.pontok} pont)`);
}

/* ------------------------------- 6. határátkelő és mérőállomás */
{
  const r = await p.evaluate(async () => {
    const hp = await window.__mag.hatarPont('Hegyeshalom-határ(BE)');
    const mind = await window.__mag.hatarPontok();
    const mero = await window.__mag.meroAllomasok();
    const nev = hp ? await window.__mag.hatarNeve({ lat: hp.lat, lon: hp.lon }) : null;
    return { hp, hatarDb: mind && mind.pontok.length, meroDb: mero && mero.pontok.length, nev };
  });
  ok(r.hp && Number.isFinite(r.hp.lat), 'nem találta a határátkelőt: ' + JSON.stringify(r.hp));
  ok(r.hatarDb > 50, 'kevés határátkelő: ' + r.hatarDb);
  ok(r.meroDb > 50, 'kevés mérőállomás: ' + r.meroDb);
  ok(r.nev && /Hegyeshalom/i.test(r.nev), 'nem ismerte fel a végpont nevét: ' + r.nev);
  console.log(`   (${r.hatarDb} határátkelő, ${r.meroDb} mérőállomás)`);
}

/* ------------------------------------------ 7. EOV és segédek */
{
  const r = await p.evaluate(() => {
    const e = window.__mag.eov(47.376131, 18.190796);
    const vissza = window.__mag.eovbol(e.y, e.x);
    return {
      y: Math.round(e.y * 100) / 100, x: Math.round(e.x * 100) / 100,
      vissza: [Math.round(vissza.lat * 1e5) / 1e5, Math.round(vissza.lon * 1e5) / 1e5],
      szelveny: window.__mag.szelvenyMeterben('27+387'),
      szoveg: window.__mag.szelvenySzovegge(27387),
      hossz: Math.round(window.__mag.hossz([{ lat: 47, lon: 19 }, { lat: 47.01, lon: 19 }])),
    };
  });
  ok(Math.abs(r.y - 585310.16) < 0.5, 'EOV Y eltér: ' + r.y);
  ok(Math.abs(r.x - 226147.28) < 0.5, 'EOV X eltér: ' + r.x);
  ok(Math.abs(r.vissza[0] - 47.376131) < 1e-4, 'nem jön vissza a szélesség: ' + r.vissza[0]);
  ok(r.szelveny === 27387, 'szelvény méterben: ' + r.szelveny);
  ok(r.szoveg === '27+387', 'szelvény szövegként: ' + r.szoveg);
  ok(Math.abs(r.hossz - 1112) < 20, 'hossz-számítás: ' + r.hossz + ' m');
}

/* ---------------------- 8. hálózat nélküli üzemmód (online kikapcsolva) */
{
  const r = await p.evaluate(async () => {
    window.__mag.online.allit(false);
    const e = await window.__mag.szelvenyekbol('81 0 -> 10 km');
    window.__mag.online.allit(true);
    return { pontok: e.pts.length, online: e.online };
  });
  ok(r.online === false, 'nem vette figyelembe az online kapcsolót');
  ok(r.pontok > 5, 'offline nem állt össze az útvonal: ' + r.pontok);
}

await b.close();
console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ megosztható mag: nincs hiba');
process.exit(hiba.length ? 1 : 0);
