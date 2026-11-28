// „Hallgató” kiszolgáló (8093): elfogadja a kapcsolatot, de soha nem válaszol.
// Ezt csinálja a valóságban a túlterhelt nyilvános Overpass/OSRM példány —
// és ettől állt meg a rajzolás, nem a kapcsolathibától.
import { createServer } from 'node:http';
createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  // szándékosan nem válaszolunk
}).listen(8093, '127.0.0.1', () => console.log('néma kiszolgáló: 8093'));
