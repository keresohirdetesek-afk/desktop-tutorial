// Az utcás átvezetés kiszolgálói: lépcsőzetesen indulnak, az első
// használható válasz nyer, és a hiba okát is megmondjuk.
// Böngésző nélkül fut, a hálózati hívást kicseréljük.
const hiba = [];
const ok = (c, m) => { if (!c) hiba.push(m); };

const A = { lat: 47.37105902, lon: 18.19455503 };
const B = { lat: 47.36382857, lon: 18.20222899 };
const NEVEK = ['Ipar utca', 'Mester utca'];
const UTCAK = [
  { name: 'Ipar utca', geometry: [A, { lat: 47.3700, lon: 18.1900 }] },
  { name: 'Mester utca', geometry: [{ lat: 47.3700, lon: 18.1900 }, B] },
];
const valasz = () => ({
  ok: true,
  json: async () => ({ elements: UTCAK.map((u, i) => ({
    type: 'way', id: i, tags: { highway: 'residential', name: u.name }, geometry: u.geometry,
  })) }),
});
const varj = (ms) => new Promise((r) => setTimeout(r, ms));

let hivasok = [];
const { utcaVonal, nevSzuro } = await import('/home/user/desktop-tutorial/utvonalbejaras/js/utcak.js');

/* ------------- 1. az első néma, a második gyors: ne várjuk végig az elsőt */
{
  hivasok = [];
  globalThis.fetch = async (url, opts) => {
    hivasok.push({ url, mikor: Date.now(), body: decodeURIComponent(String(opts.body || '')) });
    // az első kiszolgáló soha nem válaszol (ezt csinálja a túlterhelt példány)
    if (url.includes('overpass-api.de')) { await varj(60000); throw new Error('késő'); }
    return valasz();
  };
  const t0 = Date.now();
  const v = await utcaVonal({ telepules: 'Mór', nevek: NEVEK }, A, B);
  const ido = Date.now() - t0;
  ok(v && v.pts && v.pts.length > 1, 'a második kiszolgáló válaszából nem lett vonal: ' + JSON.stringify(v));
  ok(ido < 6000, `a néma első kiszolgálót végigvárta (${ido} ms) — nem lépcsőzetesen indít`);
  ok(hivasok.length >= 2, 'nem indította el a másodikat: ' + hivasok.length);
  ok(/name~/.test(hivasok[0].body), 'az első kérés nem szűr névre (fölösleges nagy válasz)');
  ok(/area\[name="Mór"\]/.test(hivasok[0].body),
    'nem a településen belül keres először: ' + hivasok[0].body.slice(0, 120));
}

/* ------- 1b. település nélkül: a hézagnál jóval nagyobb körben keressünk */
{
  hivasok = [];
  globalThis.fetch = async (url, opts) => {
    hivasok.push({ url, body: decodeURIComponent(String(opts.body || '')) });
    return valasz();
  };
  // a két vég kb. 1 km-re van egymástól
  await utcaVonal({ nevek: NEVEK }, A, B);
  const kor = /around:(\d+)/.exec(hivasok[0] ? hivasok[0].body : '');
  ok(kor && Number(kor[1]) >= 3000,
    'a keresési kör túl szűk — a távolabbi utcák kimaradnának: ' + (kor ? kor[1] : '?'));
}

/* --------------------------------- 2. mindegyik bukik: mondja meg, miért */
{
  hivasok = [];
  globalThis.fetch = async (url) => {
    hivasok.push(url);
    if (url.includes('private.coffee')) return { ok: false, status: 429 };
    throw new TypeError('Failed to fetch');
  };
  const v = await utcaVonal({ telepules: 'Mór', nevek: NEVEK }, A, B);
  ok(v && v.hiba === 'nincs-valasz', 'nem jelzi, hogy nem jött válasz: ' + JSON.stringify(v));
  ok(v && /nem érhető el/.test(v.miert || ''), 'nincs benne a hálózati hiba oka: ' + (v && v.miert));
  ok(v && /túlterhelt/.test(v.miert || ''), 'a 429-et nem fordítja le: ' + (v && v.miert));
  ok(v && /overpass-api\.de/.test(v.miert || ''), 'nem mondja meg, melyik kiszolgáló: ' + (v && v.miert));
}

/* --------------- 3. a második próbánál a néma kiszolgálót nem kérdezzük újra */
{
  hivasok = [];
  globalThis.fetch = async (url) => { hivasok.push(url); throw new TypeError('Failed to fetch'); };
  const v = await utcaVonal({ telepules: 'Mór', nevek: NEVEK }, A, B);
  ok(hivasok.length === 0, 'a percekkel korábban elnémult kiszolgálókat újra kérdezte: ' + hivasok.length);
  ok(v && /az előbb sem válaszolt/.test(v.miert || ''), 'nem mondja meg, hogy pihenteti őket: ' + (v && v.miert));
}

/* ---------------------------- 4. a névszűrő a fajtaszó nélküli alakot adja */
{
  const sz = nevSzuro(['Ipar u.', 'Deák Ferenc utca', 'Fő tér']);
  ok(/ipar/.test(sz) && /deák ferenc/.test(sz) && /fő/.test(sz), 'hiányos névszűrő: ' + sz);
  ok(!/utca/.test(sz), 'a fajtaszó bent maradt a szűrőben: ' + sz);
  const re = new RegExp(nevSzuro(['Hammerstein utca']), 'i');
  ok(re.test('Hammerstein Richárd utca'), 'a szűrő kizárja a hosszabb hivatalos nevet');
  ok(!re.test('Hammer utca'), 'a szűrő túl bőkezű: ' + nevSzuro(['Hammerstein utca']));
}

console.log(hiba.length ? '❌\n' + hiba.join('\n') : '✅ utca kiszolgálók: nincs hiba');
process.exit(hiba.length ? 1 : 0);
