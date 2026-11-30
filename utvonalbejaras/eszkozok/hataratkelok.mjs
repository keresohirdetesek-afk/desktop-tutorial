#!/usr/bin/env node
// A határátkelők listájából (CSV) tömör állomány az alkalmazásnak.
//
// Miért: az engedély első és utolsó sora az induló és a cél állomás
// („Induló állomás: Hegyeshalom-határ(BE)”). Ezek az ÚVR saját
// helynevei — a hozzájuk tartozó koordinátát az országos szelvényadat
// nem ismeri, ezért külön tartjuk nyilván.
//
//   node eszkozok/hataratkelok.mjs [adatok/hataratkelok.csv] [adatok/hataratkelok.json]
//
// A CSV oszlopai (pontosvesszővel elválasztva, tizedesvessző):
//   Település;Irány;Változat;ÚVR név;Szélesség;Hosszúság;Mérőállomás;Eddig használt

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..');
const be = process.argv[2] || path.join(appDir, 'adatok', 'hataratkelok.csv');
const ki = process.argv[3] || path.join(appDir, 'adatok', 'hataratkelok.json');

const szam = (s) => Number(String(s || '').replace(',', '.'));
const igen = (s) => /^(igen|x|1|true)$/i.test(String(s || '').trim());

const sorok = readFileSync(be, 'utf8').split(/\r?\n/).filter((s) => s.trim());
const fej = sorok.shift().split(';').map((s) => s.trim().toLowerCase());
const oszlop = (nev) => fej.findIndex((f) => f.startsWith(nev));
const iTelepules = oszlop('település');
const iIrany = oszlop('irány');
const iValtozat = oszlop('változat');
const iNev = oszlop('úvr');
const iLat = oszlop('szélesség');
const iLon = oszlop('hosszúság');
const iMero = oszlop('mérőállomás');

const pontok = [];
for (const sor of sorok) {
  const c = sor.split(';');
  const nev = (c[iNev] || '').trim();
  const lat = szam(c[iLat]);
  const lon = szam(c[iLon]);
  if (!nev || !isFinite(lat) || !isFinite(lon)) continue;
  if (lat < 45 || lat > 49 || lon < 16 || lon > 23) {
    console.warn('Magyarországon kívüli koordináta, kihagyva:', nev, lat, lon);
    continue;
  }
  const irany = (c[iIrany] || '').trim().toUpperCase();
  pontok.push({
    nev,
    telepules: (c[iTelepules] || '').trim(),
    irany: irany === 'BE' || irany === 'KI' ? irany : null,
    valtozat: (c[iValtozat] || '').trim() || null,
    lat: Math.round(lat * 1e6) / 1e6,
    lon: Math.round(lon * 1e6) / 1e6,
    mero: igen(c[iMero]) || undefined,
  });
}

if (!pontok.length) {
  console.error('Egyetlen határátkelőt sem sikerült beolvasni:', be);
  process.exit(1);
}

const out = {
  verzio: 1,
  keszult: new Date().toISOString().slice(0, 10),
  forras: 'ÚVR E-Office helykereső (Magyar Közút)',
  darab: pontok.length,
  pontok,
};
writeFileSync(ki, JSON.stringify(out));
console.log(`kész: ${ki} — ${pontok.length} határátkelő`);
