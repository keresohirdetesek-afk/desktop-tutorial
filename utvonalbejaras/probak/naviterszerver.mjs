// A Közút Naviter „viewer” végpontját utánzó helyi kiszolgáló (8092).
//
//   GET /api/viewer/plan/{id}
//   → { geometry: { type: 'LineString', coordinates: [[lon, lat], …] },
//       distanceInKm: … }
//
// Egy ismert azonosítóra a hegyeshalom–nagylak vonal rövidített változatát
// adja, ismeretlenre 404-et, egy külön azonosítóra 401-et (nem nyilvános terv).
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const ISMERT = '7ee6f724-eb16-4607-af2b-698eff0f737e';
const ZART = '00000000-0000-4000-8000-000000000001';

// Hegyeshalom → Nagylak, néhány tucat ponttal (a valódi 3619 helyett)
const A = [17.110964, 47.924447];
const B = [20.759025, 46.213335];
const KOORD = [];
for (let i = 0; i <= 60; i++) {
  const t = i / 60;
  // enyhe ívvel, hogy ne egyenes legyen
  KOORD.push([
    A[0] + (B[0] - A[0]) * t,
    A[1] + (B[1] - A[1]) * t + Math.sin(t * Math.PI) * 0.12,
  ]);
}

// Egy VALÓDI úton fekvő terv: a NAP szelvényadatból kiolvassuk az M1
// 100–170 km közötti szakaszát. Erre már rá lehet olvasni az útszámot, a
// szelvényt és az akadályokat — pont úgy, ahogy az éles Közút-tervre.
const VALODI = '11111111-1111-4111-8111-111111111111';
let valodiKoord = null;
try {
  const nyers = JSON.parse(
    readFileSync(new URL('../adatok/szelvenyjelek.json', import.meta.url), 'utf8'));
  const sor = [];
  for (let i = 0; i < nyers.darab; i++) {
    if (nyers.utak[nyers.ut[i]] !== 'M1') continue;
    const km = nyers.km[i];
    if (km < 100 || km > 170) continue;
    sor.push({ km, lon: nyers.lon[i], lat: nyers.lat[i] });
  }
  sor.sort((x, y) => x.km - y.km);
  valodiKoord = sor.map((x) => [x.lon, x.lat]);
  console.log(`naviter: valódi M1-terv ${valodiKoord.length} ponttal`);
} catch (e) {
  console.log('naviter: a valódi tervhez nincs szelvényadat — ' + e.message);
}

// a 8091-es port a „fejlesztői” példányt utánozza: nem válaszol soha
createServer(() => {}).listen(8091, '127.0.0.1', () => console.log('naviter-dev 8091 (néma)'));

createServer((req, res) => {
  res.setHeader('access-control-allow-origin', req.headers.origin || '*');
  res.setHeader('access-control-allow-credentials', 'true');
  res.setHeader('content-type', 'application/json');
  const m = /^\/api\/viewer\/plan\/([^/?]+)/.exec(req.url || '');
  if (!m) { res.writeHead(404); res.end('{}'); return; }
  const id = decodeURIComponent(m[1]);
  if (id === ZART) { res.writeHead(401); res.end('{}'); return; }
  if (id === VALODI && valodiKoord) {
    res.end(JSON.stringify({
      geometry: { type: 'LineString', coordinates: valodiKoord },
      distanceInKm: 70,
    }));
    return;
  }
  if (id !== ISMERT) { res.writeHead(404); res.end('{}'); return; }
  res.end(JSON.stringify({
    geometry: { type: 'LineString', coordinates: KOORD },
    distanceInKm: 382.044,
  }));
}).listen(8092, '127.0.0.1', () => console.log('naviter 8092'));
