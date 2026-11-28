// Overpass-t utánzó helyi kiszolgáló (8096): egy 81-es út két kilométerkővel,
// és a móri utcalánc az utcás átvezetés próbájához.
import { createServer } from 'node:http';
const LON = 18.1908;
const LAT0 = 47.3700;
const A = { lat: 47.37105902, lon: 18.19455503 };   // 81 · 27 km
const B = { lat: 47.36382857, lon: 18.20222899 };   // 81 · 26 km
const P1 = { lat: 47.3700, lon: 18.1900 };
const P2 = { lat: 47.3680, lon: 18.1895 };
const P3 = { lat: 47.3660, lon: 18.1920 };
const P4 = { lat: 47.3645, lon: 18.1980 };
const UTCAK = [
  { name: 'Ipar utca', geometry: [A, P1] },
  { name: 'Hammerstein Richárd utca', geometry: [P1, P2] },
  { name: 'Mester utca', geometry: [P2, P3] },
  { name: 'Gyár utca', geometry: [P3, P4] },
  { name: 'Deák Ferenc utca', geometry: [P4, B] },
  { name: 'Petőfi Sándor utca', geometry: [P1, { lat: 47.3690, lon: 18.2100 }, B] },
];
createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('content-type', 'application/json');
    let keres = body;
    try { keres = decodeURIComponent(body.replace(/^data=/, '').replace(/\+/g, ' ')); } catch (_) {}
    if (/\[highway\]\[name/.test(keres) && !/milestone/.test(keres)) {
      const m = /\[name~"([^"]*)"/.exec(keres);
      const szuro = m ? new RegExp(m[1], 'i') : null;
      const talalt = UTCAK.filter((u) => !szuro || szuro.test(u.name));
      res.end(JSON.stringify({ elements: talalt.map((u, i) => ({
        type: 'way', id: 100 + i, tags: { highway: 'residential', name: u.name }, geometry: u.geometry })) }));
      return;
    }
    const geom = [];
    for (let i = 0; i <= 40; i++) geom.push({ lat: LAT0 + i * 0.0005, lon: LON });
    res.end(JSON.stringify({ elements: [
      { type: 'way', id: 1, tags: { highway: 'primary', ref: '81', name: 'Fő út' }, geometry: geom },
      { type: 'node', id: 11, lat: LAT0 + 0.0090, lon: LON, tags: { highway: 'milestone', distance: '27', ref: '81' } },
      { type: 'node', id: 12, lat: LAT0 + 0.0180, lon: LON, tags: { highway: 'milestone', distance: '28', ref: '81' } },
    ] }));
  });
}).listen(8096, () => console.log('overpass 8096'));
