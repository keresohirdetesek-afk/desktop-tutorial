// OSRM-et utánzó helyi kiszolgáló (8098): útvonaltervezés és útra illesztés.
//
// A „match” válasza a kapott pontokat sűríti: minden pont közé betesz
// kettőt, és kicsit oldalra tolja őket — így a próbában látszik, hogy
// tényleg az illesztett vonal került a helyére.
import { createServer } from 'node:http';

const szam = (s) => Number(s);

createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('content-type', 'application/json');
  const u = new URL(req.url, 'http://x');
  const reszek = u.pathname.split('/').filter(Boolean);
  const szolgaltatas = reszek[0];                      // route | match | nearest
  const koordSzoveg = decodeURIComponent(reszek[reszek.length - 1] || '');
  const pontok = koordSzoveg.split(';').map((p) => {
    const [lon, lat] = p.split(',').map(szam);
    return { lat, lon };
  }).filter((p) => isFinite(p.lat) && isFinite(p.lon));

  if (szolgaltatas === 'nearest') {
    const p = pontok[0];
    res.end(JSON.stringify({ code: 'Ok',
      waypoints: [{ location: [p.lon, p.lat], distance: 3, name: 'Próba út' }] }));
    return;
  }

  if (pontok.length < 2) { res.end(JSON.stringify({ code: 'NoSegment' })); return; }

  const sur = [];
  for (let i = 0; i < pontok.length; i++) {
    sur.push([pontok[i].lon, pontok[i].lat]);
    const k = pontok[i + 1];
    if (!k) break;
    for (const t of [0.33, 0.66]) {
      // enyhe oldalirányú eltolás: az „út” nem egyenes a két pont között
      const lon = pontok[i].lon + (k.lon - pontok[i].lon) * t + 0.00035;
      const lat = pontok[i].lat + (k.lat - pontok[i].lat) * t + 0.00015;
      sur.push([lon, lat]);
    }
  }
  const geometry = { type: 'LineString', coordinates: sur };
  if (szolgaltatas === 'match') {
    res.end(JSON.stringify({ code: 'Ok', matchings: [{ confidence: 0.9, geometry }],
      tracepoints: pontok.map(() => ({})) }));
  } else {
    res.end(JSON.stringify({ code: 'Ok', routes: [{ geometry, distance: 1000, duration: 60 }],
      waypoints: [] }));
  }
}).listen(8098, '127.0.0.1', () => console.log('osrm 8098'));
