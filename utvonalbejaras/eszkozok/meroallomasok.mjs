#!/usr/bin/env node
// A mérőállomások listájából (CSV) tömör állomány az alkalmazásnak.
//
// Miért: a túlsúlyos szerelvénynek a mérőállomásnál meg kell állnia, és
// ha a kiinduló hely vagy a célállomás mérőállomás, az engedélyt be kell
// adni (online nem fizethető). Menet közben jól jön tudni, hol a
// következő — ezért az állomány az alkalmazással együtt utazik.
//
//   node eszkozok/meroallomasok.mjs [adatok/meroallomasok.csv] [adatok/meroallomasok.json]
//
// A CSV oszlopai (pontosvesszővel, tizedesvessző):
//   Hely;ÚVR útvonalpont neve;Szélesség;Hosszúság;Határ menti

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..');
const be = process.argv[2] || path.join(appDir, 'adatok', 'meroallomasok.csv');
const ki = process.argv[3] || path.join(appDir, 'adatok', 'meroallomasok.json');

const szam = (s) => Number(String(s || '').replace(',', '.'));
const igen = (s) => /^(igen|x|1|true)$/i.test(String(s || '').trim());

// a BOM-ot levágjuk, különben az első oszlopnév nem illeszkedik
const nyers = readFileSync(be, 'utf8').replace(/^﻿/, '');
const sorok = nyers.split(/\r?\n/).filter((s) => s.trim());
const fej = sorok.shift().split(';').map((s) => s.trim().toLowerCase());
const oszlop = (nev) => fej.findIndex((f) => f.startsWith(nev));
const iHely = oszlop('hely');
const iNev = oszlop('úvr');
const iLat = oszlop('szélesség');
const iLon = oszlop('hosszúság');
const iHatar = oszlop('határ');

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
  pontok.push({
    nev,
    hely: (c[iHely] || '').trim(),
    lat: Math.round(lat * 1e6) / 1e6,
    lon: Math.round(lon * 1e6) / 1e6,
    hatar: igen(c[iHatar]) || undefined,
  });
}

if (!pontok.length) {
  console.error('Egyetlen mérőállomást sem sikerült beolvasni:', be);
  process.exit(1);
}

const out = {
  verzio: 1,
  keszult: new Date().toISOString().slice(0, 10),
  forras: 'ÚVR E-Office (Magyar Közút) — mérőállomások',
  darab: pontok.length,
  pontok,
};
writeFileSync(ki, JSON.stringify(out));
console.log(`kész: ${ki} — ${pontok.length} mérőállomás`);
