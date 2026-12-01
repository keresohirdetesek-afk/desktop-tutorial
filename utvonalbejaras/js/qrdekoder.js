// QR-kód kiolvasása képből — saját megvalósítás, külső könyvtár nélkül.
//
// Miért kell? A böngészők beépített olvasóját (BarcodeDetector) csak
// Androidon és macOS-en találjuk meg; Windowson a Chrome és az Edge sem
// tudja. Az engedélyen lévő QR-kódot viszont a laptopon is be kell tudni
// olvasni, ezért a kódot itt magunk fejtjük meg.
//
// A lépések a szabvány (ISO/IEC 18004) szerintiek:
//   kép → fekete-fehér → a három kereső („célkereszt”) minta megtalálása
//   → a rács kimintázása → formátum- és maszkinformáció → kódszavak
//   → Reed–Solomon hibajavítás → a szöveg összerakása.

/* ===================================================================
   Galois-test (GF(256)) — a hibajavításhoz
   =================================================================== */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;         // a QR primitív polinomja
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

const szoroz = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);
const reciprok = (a) => EXP[255 - LOG[a]];

/* Polinom: együtthatók tömbje, a legnagyobb fokszám elöl. */
const pNorm = (c) => { let i = 0; while (i < c.length - 1 && c[i] === 0) i++; return i ? c.slice(i) : c; };
const pNulla = (c) => c[0] === 0;
const pFok = (c) => c.length - 1;
const pEgyutthato = (c, fok) => c[c.length - 1 - fok];

function pErtek(c, x) {
  if (x === 0) return c[c.length - 1];
  let y = c[0];
  for (let i = 1; i < c.length; i++) y = szoroz(y, x) ^ c[i];
  return y;
}

function pOsszeg(a, b) {
  if (pNulla(a)) return b;
  if (pNulla(b)) return a;
  const kis = a.length > b.length ? b : a;
  const nagy = a.length > b.length ? a : b;
  const r = nagy.slice();
  const el = nagy.length - kis.length;
  for (let i = 0; i < kis.length; i++) r[el + i] ^= kis[i];
  return pNorm(r);
}

function pSzorzat(a, b) {
  if (pNulla(a) || pNulla(b)) return [0];
  const r = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) r[i + j] ^= szoroz(a[i], b[j]);
  }
  return pNorm(r);
}

const pSkalar = (a, s) => (s === 0 ? [0] : s === 1 ? a : pNorm(a.map((v) => szoroz(v, s))));

function pMonom(fok, egy) {
  if (egy === 0) return [0];
  const r = new Array(fok + 1).fill(0);
  r[0] = egy;
  return r;
}

function pMonomSzor(a, fok, egy) {
  if (egy === 0) return [0];
  const r = new Array(a.length + fok).fill(0);
  for (let i = 0; i < a.length; i++) r[i] = szoroz(a[i], egy);
  return pNorm(r);
}

/**
 * Reed–Solomon hibajavítás (a QR α^0-tól induló generátorral dolgozik).
 * @param {number[]} vett a blokk kódszavai (adat + hibajavító)
 * @param {number} ecDb a hibajavító kódszavak száma
 * @returns {boolean} sikerült-e
 */
function rsJavit(vett, ecDb) {
  const poli = pNorm(vett.slice());
  const szindroma = new Array(ecDb).fill(0);
  let hibatlan = true;
  for (let i = 0; i < ecDb; i++) {
    const e = pErtek(poli, EXP[i]);
    szindroma[ecDb - 1 - i] = e;
    if (e !== 0) hibatlan = false;
  }
  if (hibatlan) return true;

  // kiterjesztett euklideszi algoritmus
  let rElozo = pMonom(ecDb, 1);
  let r = pNorm(szindroma);
  let tElozo = [0];
  let t = [1];
  while (pFok(r) >= ecDb / 2) {
    const rKetto = rElozo;
    const tKetto = tElozo;
    rElozo = r;
    tElozo = t;
    if (pNulla(rElozo)) return false;
    r = rKetto;
    let q = [0];
    const vezetoRecip = reciprok(pEgyutthato(rElozo, pFok(rElozo)));
    let orseg = 0;
    while (pFok(r) >= pFok(rElozo) && !pNulla(r)) {
      if (++orseg > 300) return false;
      const fokKul = pFok(r) - pFok(rElozo);
      const arany = szoroz(pEgyutthato(r, pFok(r)), vezetoRecip);
      q = pOsszeg(q, pMonom(fokKul, arany));
      r = pOsszeg(r, pMonomSzor(rElozo, fokKul, arany));
    }
    t = pOsszeg(pSzorzat(q, tElozo), tKetto);
    if (pFok(r) >= pFok(rElozo)) return false;
  }

  const nullaban = pEgyutthato(t, 0);
  if (nullaban === 0) return false;
  const rec = reciprok(nullaban);
  const sigma = pSkalar(t, rec);
  const omega = pSkalar(r, rec);

  // hibahelyek
  const hibaDb = pFok(sigma);
  if (hibaDb < 1) return false;
  const helyek = [];
  if (hibaDb === 1) {
    helyek.push(pEgyutthato(sigma, 1));
  } else {
    for (let i = 1; i < 256 && helyek.length < hibaDb; i++) {
      if (pErtek(sigma, i) === 0) helyek.push(reciprok(i));
    }
    if (helyek.length !== hibaDb) return false;
  }

  // hibanagyságok (Forney)
  for (let i = 0; i < helyek.length; i++) {
    const xRecip = reciprok(helyek[i]);
    let nevezo = 1;
    for (let j = 0; j < helyek.length; j++) {
      if (i === j) continue;
      const tag = szoroz(helyek[j], xRecip);
      nevezo = szoroz(nevezo, (tag & 1) === 0 ? tag | 1 : tag & ~1);
    }
    const nagysag = szoroz(pErtek(omega, xRecip), reciprok(nevezo));
    const hely = vett.length - 1 - LOG[helyek[i]];
    if (hely < 0 || hely >= vett.length) return false;
    vett[hely] ^= nagysag;
  }
  return true;
}

/* ===================================================================
   Kép előkészítése
   =================================================================== */

function szurkere(kep) {
  const { data, width: w, height: h } = kep;
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) {
    g[j] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }
  return g;
}

/** Egyetlen küszöb az egész képre (Otsu módszere). */
function kuszobGlobal(g, w, h) {
  const hiszt = new Int32Array(256);
  for (let i = 0; i < g.length; i++) hiszt[g[i]]++;
  const ossz = g.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hiszt[i];
  let sumB = 0; let wB = 0; let max = -1; let t = 128;
  for (let i = 0; i < 256; i++) {
    wB += hiszt[i];
    if (!wB) continue;
    const wF = ossz - wB;
    if (!wF) break;
    sumB += i * hiszt[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > max) { max = v; t = i; }
  }
  const bit = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) bit[i] = g[i] <= t ? 1 : 0;
  return bit;
}

/**
 * Helyi küszöbölés 8×8-as blokkonként. Fotónál ez a jó: az egyenetlen
 * megvilágítás nem rontja el a képet.
 */
function kuszobHelyi(g, w, h) {
  const B = 8;
  if (w < B * 5 || h < B * 5) return kuszobGlobal(g, w, h);
  const bx = Math.ceil(w / B);
  const by = Math.ceil(h / B);
  const kuszob = new Int32Array(bx * by);
  for (let y = 0; y < by; y++) {
    for (let x = 0; x < bx; x++) {
      const x0 = Math.min(x * B, w - B);
      const y0 = Math.min(y * B, h - B);
      let min = 255; let max = 0;
      for (let yy = 0; yy < B; yy++) {
        const sor = (y0 + yy) * w + x0;
        for (let xx = 0; xx < B; xx++) {
          const v = g[sor + xx];
          if (v < min) min = v;
          if (v > max) max = v;
        }
      }
      let t;
      if (max - min > 24) {
        t = (min + max) >> 1;
      } else {
        // egyszínű blokk: a szomszédok alapján döntünk, hogy világos-e
        t = min >> 1;
        if (x > 0 && y > 0) {
          const atlag = (kuszob[(y - 1) * bx + x] + 2 * kuszob[y * bx + x - 1]
            + kuszob[(y - 1) * bx + x - 1]) >> 2;
          if (min < atlag) t = atlag;
        }
      }
      kuszob[y * bx + x] = t;
    }
  }
  const bit = new Uint8Array(w * h);
  for (let y = 0; y < by; y++) {
    for (let x = 0; x < bx; x++) {
      const xc = Math.max(2, Math.min(bx - 3, x));
      const yc = Math.max(2, Math.min(by - 3, y));
      let s = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) s += kuszob[(yc + dy) * bx + xc + dx];
      }
      const t = s / 25;
      const x0 = Math.min(x * B, w - B);
      const y0 = Math.min(y * B, h - B);
      for (let yy = 0; yy < B; yy++) {
        const sor = (y0 + yy) * w;
        for (let xx = 0; xx < B; xx++) {
          bit[sor + x0 + xx] = g[sor + x0 + xx] <= t ? 1 : 0;
        }
      }
    }
  }
  return bit;
}

/* ===================================================================
   A három kereső minta megtalálása
   =================================================================== */

function aranyJo(s) {
  let ossz = 0;
  for (let i = 0; i < 5; i++) {
    if (s[i] === 0) return false;
    ossz += s[i];
  }
  if (ossz < 7) return false;
  const m = ossz / 7;
  const elter = m / 2;
  return Math.abs(m - s[0]) < elter
    && Math.abs(m - s[1]) < elter
    && Math.abs(3 * m - s[2]) < 3 * elter
    && Math.abs(m - s[3]) < elter
    && Math.abs(m - s[4]) < elter;
}

const kozepVegrol = (s, veg) => veg - s[4] - s[3] - s[2] / 2;

function fuggolegesEllenor(bit, w, h, sorI, kozepJ, maxDb, eredetiOssz) {
  const s = [0, 0, 0, 0, 0];
  const olv = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : bit[y * w + x]);
  let i = sorI;
  while (i >= 0 && olv(kozepJ, i)) { s[2]++; i--; }
  if (i < 0) return NaN;
  while (i >= 0 && !olv(kozepJ, i) && s[1] <= maxDb) { s[1]++; i--; }
  if (i < 0 || s[1] > maxDb) return NaN;
  while (i >= 0 && olv(kozepJ, i) && s[0] <= maxDb) { s[0]++; i--; }
  if (s[0] > maxDb) return NaN;

  i = sorI + 1;
  while (i < h && olv(kozepJ, i)) { s[2]++; i++; }
  if (i >= h) return NaN;
  while (i < h && !olv(kozepJ, i) && s[3] < maxDb) { s[3]++; i++; }
  if (i >= h || s[3] >= maxDb) return NaN;
  while (i < h && olv(kozepJ, i) && s[4] < maxDb) { s[4]++; i++; }
  if (s[4] >= maxDb) return NaN;

  const ossz = s[0] + s[1] + s[2] + s[3] + s[4];
  if (5 * Math.abs(ossz - eredetiOssz) >= 2 * eredetiOssz) return NaN;
  return aranyJo(s) ? kozepVegrol(s, i) : NaN;
}

function vizszintesEllenor(bit, w, h, kozepI, oszlopJ, maxDb, eredetiOssz) {
  const s = [0, 0, 0, 0, 0];
  const olv = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : bit[y * w + x]);
  let j = oszlopJ;
  while (j >= 0 && olv(j, kozepI)) { s[2]++; j--; }
  if (j < 0) return NaN;
  while (j >= 0 && !olv(j, kozepI) && s[1] <= maxDb) { s[1]++; j--; }
  if (j < 0 || s[1] > maxDb) return NaN;
  while (j >= 0 && olv(j, kozepI) && s[0] <= maxDb) { s[0]++; j--; }
  if (s[0] > maxDb) return NaN;

  j = oszlopJ + 1;
  while (j < w && olv(j, kozepI)) { s[2]++; j++; }
  if (j >= w) return NaN;
  while (j < w && !olv(j, kozepI) && s[3] < maxDb) { s[3]++; j++; }
  if (j >= w || s[3] >= maxDb) return NaN;
  while (j < w && olv(j, kozepI) && s[4] < maxDb) { s[4]++; j++; }
  if (s[4] >= maxDb) return NaN;

  const ossz = s[0] + s[1] + s[2] + s[3] + s[4];
  if (5 * Math.abs(ossz - eredetiOssz) >= eredetiOssz) return NaN;
  return aranyJo(s) ? kozepVegrol(s, j) : NaN;
}

/** Visszaadja a lehetséges kereső mintákat: {x, y, modul, db}. */
function keresoMintak(bit, w, h, lepes = Math.max(1, Math.round(h / 320))) {
  const jeloltek = [];

  const jelolt = (s, sorI, vegJ) => {
    const ossz = s[0] + s[1] + s[2] + s[3] + s[4];
    const kozepJ = kozepVegrol(s, vegJ);
    const kozepI = fuggolegesEllenor(bit, w, h, sorI, Math.round(kozepJ), s[2], ossz);
    if (Number.isNaN(kozepI)) return;
    const vegsoJ = vizszintesEllenor(bit, w, h, Math.round(kozepI), Math.round(kozepJ), s[2], ossz);
    if (Number.isNaN(vegsoJ)) return;
    const modul = ossz / 7;
    for (const p of jeloltek) {
      if (Math.abs(p.y - kozepI) <= modul && Math.abs(p.x - vegsoJ) <= modul
        && Math.abs(p.modul - modul) <= Math.max(1, p.modul * 0.5)) {
        const n = p.db + 1;
        p.x = (p.db * p.x + vegsoJ) / n;
        p.y = (p.db * p.y + kozepI) / n;
        p.modul = (p.db * p.modul + modul) / n;
        p.db = n;
        return;
      }
    }
    jeloltek.push({ x: vegsoJ, y: kozepI, modul, db: 1 });
  };

  for (let i = 0; i < h; i += lepes) {
    const s = [0, 0, 0, 0, 0];
    let all = 0;
    const sor = i * w;
    for (let j = 0; j < w; j++) {
      if (bit[sor + j]) {
        if (all & 1) all++;
        s[all]++;
      } else if ((all & 1) === 0) {
        if (all === 4) {
          if (aranyJo(s)) {
            jelolt(s, i, j);
            s[0] = 0; s[1] = 0; s[2] = 0; s[3] = 0; s[4] = 0;
            all = 0;
          } else {
            s[0] = s[2]; s[1] = s[3]; s[2] = s[4]; s[3] = 1; s[4] = 0;
            all = 3;
          }
        } else {
          s[++all]++;
        }
      } else {
        s[all]++;
      }
    }
    if (all === 4 && aranyJo(s)) jelolt(s, i, w);
  }
  return jeloltek;
}

/* ===================================================================
   Az igazító minta (jobb alsó sarok)
   =================================================================== */

function igazitoKeres(bit, w, h, becsX, becsY, modul, sugar) {
  const x0 = Math.max(0, Math.floor(becsX - sugar));
  const x1 = Math.min(w, Math.ceil(becsX + sugar));
  const y0 = Math.max(0, Math.floor(becsY - sugar));
  const y1 = Math.min(h, Math.ceil(becsY + sugar));
  if (x1 - x0 < 3 * modul || y1 - y0 < 3 * modul) return null;
  const magassag = y1 - y0;
  const kozepSor = y0 + (magassag >> 1);
  const olv = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : bit[y * w + x]);
  const haromJo = (s) => {
    const elter = modul / 2;
    return Math.abs(modul - s[0]) < elter
      && Math.abs(modul - s[1]) < elter
      && Math.abs(modul - s[2]) < elter;
  };

  for (let k = 0; k < magassag; k++) {
    const i = kozepSor + ((k & 1) === 0 ? (k + 1) >> 1 : -((k + 1) >> 1));
    if (i < y0 || i >= y1) continue;
    const s = [0, 0, 0];
    let j = x0;
    while (j < x1 && !olv(j, i)) j++;
    let all = 0;
    while (j < x1) {
      if (olv(j, i)) {
        if (all === 1) {
          s[1]++;
        } else if (all === 2) {
          if (haromJo(s)) {
            const kozepJ = j - s[2] - s[1] / 2;
            const kozepI = igazitoFuggoleges(bit, w, h, i, Math.round(kozepJ), modul);
            if (kozepI !== null) return { x: kozepJ, y: kozepI };
          }
          s[0] = s[2]; s[1] = 1; s[2] = 0;
          all = 1;
        } else {
          s[++all]++;
        }
      } else {
        if (all === 1) all++;
        s[all]++;
      }
      j++;
    }
    if (all === 2 && haromJo(s)) {
      const kozepJ = x1 - s[2] - s[1] / 2;
      const kozepI = igazitoFuggoleges(bit, w, h, i, Math.round(kozepJ), modul);
      if (kozepI !== null) return { x: kozepJ, y: kozepI };
    }
  }
  return null;
}

function igazitoFuggoleges(bit, w, h, sorI, kozepJ, modul) {
  const olv = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : bit[y * w + x]);
  const max = Math.ceil(modul * 2);
  const s = [0, 0, 0];
  let i = sorI;
  while (i >= 0 && olv(kozepJ, i) && s[1] <= max) { s[1]++; i--; }
  if (i < 0 || s[1] > max) return null;
  while (i >= 0 && !olv(kozepJ, i) && s[0] <= max) { s[0]++; i--; }
  if (s[0] > max) return null;
  i = sorI + 1;
  while (i < h && olv(kozepJ, i) && s[1] <= max) { s[1]++; i++; }
  if (s[1] > max) return null;
  while (i < h && !olv(kozepJ, i) && s[2] <= max) { s[2]++; i++; }
  if (s[2] > max) return null;
  const ossz = s[0] + s[1] + s[2];
  if (5 * Math.abs(ossz - 3 * modul) >= 6 * modul) return null;
  return i - s[2] - s[1] / 2;
}

/* ===================================================================
   Perspektív leképezés és a rács kimintázása
   =================================================================== */

function negyzetbolNegyszog(x0, y0, x1, y1, x2, y2, x3, y3) {
  const dx3 = x0 - x1 + x2 - x3;
  const dy3 = y0 - y1 + y2 - y3;
  if (dx3 === 0 && dy3 === 0) {
    return [x1 - x0, x2 - x1, x0, y1 - y0, y2 - y1, y0, 0, 0, 1];
  }
  const dx1 = x1 - x2; const dx2 = x3 - x2;
  const dy1 = y1 - y2; const dy2 = y3 - y2;
  const nev = dx1 * dy2 - dx2 * dy1;
  if (!nev) return null;
  const a13 = (dx3 * dy2 - dx2 * dy3) / nev;
  const a23 = (dx1 * dy3 - dx3 * dy1) / nev;
  return [x1 - x0 + a13 * x1, x3 - x0 + a23 * x3, x0,
    y1 - y0 + a13 * y1, y3 - y0 + a23 * y3, y0,
    a13, a23, 1];
}

function adjungalt(m) {
  const [a11, a21, a31, a12, a22, a32, a13, a23, a33] = m;
  return [
    a22 * a33 - a23 * a32, a23 * a31 - a21 * a33, a21 * a32 - a22 * a31,
    a13 * a32 - a12 * a33, a11 * a33 - a13 * a31, a12 * a31 - a11 * a32,
    a12 * a23 - a13 * a22, a13 * a21 - a11 * a23, a11 * a22 - a12 * a21,
  ];
}

function osszefuz(m, o) {
  const [a11, a21, a31, a12, a22, a32, a13, a23, a33] = m;
  const [b11, b21, b31, b12, b22, b32, b13, b23, b33] = o;
  return [
    a11 * b11 + a21 * b12 + a31 * b13,
    a11 * b21 + a21 * b22 + a31 * b23,
    a11 * b31 + a21 * b32 + a31 * b33,
    a12 * b11 + a22 * b12 + a32 * b13,
    a12 * b21 + a22 * b22 + a32 * b23,
    a12 * b31 + a22 * b32 + a32 * b33,
    a13 * b11 + a23 * b12 + a33 * b13,
    a13 * b21 + a23 * b22 + a33 * b23,
    a13 * b31 + a23 * b32 + a33 * b33,
  ];
}

function negyszogbolNegyszog(f, c) {
  const a = negyzetbolNegyszog(...f);
  const b = negyzetbolNegyszog(...c);
  if (!a || !b) return null;
  return osszefuz(b, adjungalt(a));
}

function lekepez(m, x, y) {
  const nev = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / nev, (m[3] * x + m[4] * y + m[5]) / nev];
}

/** A rács kimintázása: minden modul közepét (és 4 szomszédos pontját) megnézzük. */
function racsot(bit, w, h, meret, m) {
  const racs = new Uint8Array(meret * meret);
  const el = [[0, 0], [-0.26, 0], [0.26, 0], [0, -0.26], [0, 0.26]];
  for (let y = 0; y < meret; y++) {
    for (let x = 0; x < meret; x++) {
      let fekete = 0;
      for (const [dx, dy] of el) {
        const [px, py] = lekepez(m, x + 0.5 + dx, y + 0.5 + dy);
        const ix = Math.round(px);
        const iy = Math.round(py);
        if (ix < 0 || iy < 0 || ix >= w || iy >= h) return null;
        fekete += bit[iy * w + ix];
      }
      racs[y * meret + x] = fekete >= 3 ? 1 : 0;
    }
  }
  return racs;
}

/* ===================================================================
   A bitmátrix megfejtése
   =================================================================== */

/** Az igazító minták középvonalai egy verzióhoz. */
function igazitoKozepek(ver) {
  if (ver < 2) return [];
  const db = Math.floor(ver / 7) + 2;
  const meret = ver * 4 + 17;
  const lepes = ver === 32 ? 26
    : Math.floor((ver * 4 + db * 2 + 1) / (db * 2 - 2)) * 2;
  const r = [];
  for (let p = meret - 7; r.length < db - 1; p -= lepes) r.unshift(p);
  r.unshift(6);
  return r;
}

/** Mely modulok tartoznak a mintázathoz (ezek nem adatok). */
function funkcioMaszk(meret, ver) {
  const f = new Uint8Array(meret * meret);
  const be = (x, y) => { if (x >= 0 && y >= 0 && x < meret && y < meret) f[y * meret + x] = 1; };
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) be(x, y);
  for (let y = 0; y < 9; y++) for (let x = meret - 8; x < meret; x++) be(x, y);
  for (let y = meret - 8; y < meret; y++) for (let x = 0; x < 9; x++) be(x, y);
  for (let i = 0; i < meret; i++) { be(6, i); be(i, 6); }
  const koz = igazitoKozepek(ver);
  for (const cy of koz) {
    for (const cx of koz) {
      if ((cx <= 8 && cy <= 8) || (cx <= 8 && cy >= meret - 9) || (cx >= meret - 9 && cy <= 8)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) be(cx + dx, cy + dy);
    }
  }
  if (ver >= 7) {
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) { be(meret - 11 + j, i); be(i, meret - 11 + j); }
    }
  }
  return f;
}

/** A 32 érvényes formátumkód. */
const FORMATUM_KODOK = (() => {
  const r = [];
  for (let adat = 0; adat < 32; adat++) {
    let d = adat << 10;
    for (let i = 14; i >= 10; i--) if (d & (1 << i)) d ^= 0x537 << (i - 10);
    r.push({ adat, kod: ((adat << 10) | d) ^ 0x5412 });
  }
  return r;
})();

function formatumFejt(a, b) {
  let legjobb = null;
  let legkisebb = 4;
  for (const jelolt of [a, b]) {
    for (const f of FORMATUM_KODOK) {
      let x = jelolt ^ f.kod;
      let t = 0;
      while (x) { t += x & 1; x >>>= 1; }
      if (t < legkisebb) { legkisebb = t; legjobb = f.adat; }
      if (t === 0) return f.adat;
    }
  }
  return legjobb;
}

const MASZK = [
  (i, j) => ((i + j) & 1) === 0,
  (i) => (i & 1) === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (((i >> 1) + Math.floor(j / 3)) & 1) === 0,
  (i, j) => ((i * j) & 1) + ((i * j) % 3) === 0,
  (i, j) => ((((i * j) & 1) + ((i * j) % 3)) & 1) === 0,
  (i, j) => (((((i * j) % 3) + i + j) & 1)) === 0,
];

/** Hány kódszó fér egy verzióba. */
function osszKodszo(ver) {
  let bit = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const db = Math.floor(ver / 7) + 2;
    bit -= (25 * db - 10) * db - 55;
    if (ver >= 7) bit -= 36;
  }
  return Math.floor(bit / 8);
}

// Hibajavító kódszó blokkonként, illetve a blokkok száma. Sorrend: L, M, Q, H.
const EC_KODSZO = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];
const EC_BLOKK = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];
// A formátum 2 bitje → L=1, M=0, Q=3, H=2
const EC_SZINT = { 1: 0, 0: 1, 3: 2, 2: 3 };

const ALFANUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

function karakterSzamBit(ver, mod) {
  const sav = ver <= 9 ? 0 : ver <= 26 ? 1 : 2;
  if (mod === 1) return [10, 12, 14][sav];
  if (mod === 2) return [9, 11, 13][sav];
  if (mod === 4) return [8, 16, 16][sav];
  if (mod === 8) return [8, 10, 12][sav];
  return 0;
}

function bitForras(kodszavak) {
  let bajt = 0;
  let bit = 0;
  return {
    marad: () => 8 * (kodszavak.length - bajt) - bit,
    olvas(db) {
      let ertek = 0;
      let kell = db;
      while (kell > 0) {
        if (bit === 0 && kell >= 8 && bajt < kodszavak.length) {
          ertek = (ertek << 8) | kodszavak[bajt++];
          kell -= 8;
        } else {
          if (bajt >= kodszavak.length) throw new Error('elfogyott');
          const van = 8 - bit;
          const most = Math.min(van, kell);
          const tol = van - most;
          const maszk = (0xff >> (8 - most)) << tol;
          ertek = (ertek << most) | ((kodszavak[bajt] & maszk) >> tol);
          kell -= most;
          bit += most;
          if (bit === 8) { bit = 0; bajt++; }
        }
      }
      return ertek;
    },
  };
}

function bajtokbolSzoveg(bajtok, utf8) {
  const arr = Uint8Array.from(bajtok);
  if (typeof TextDecoder === 'function') {
    if (utf8 !== false) {
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(arr);
      } catch (_) { /* nem UTF-8 */ }
    }
    try {
      return new TextDecoder('iso-8859-1').decode(arr);
    } catch (_) { /* nincs ilyen kódolás */ }
  }
  let s = '';
  for (const b of arr) s += String.fromCharCode(b);
  return s;
}

function szovegetOsszerak(kodszavak, ver) {
  const be = bitForras(kodszavak);
  let ki = '';
  let utf8 = undefined;
  for (;;) {
    if (be.marad() < 4) break;
    const mod = be.olvas(4);
    if (mod === 0) break;                                  // lezárás
    if (mod === 7) {                                       // ECI
      const elso = be.olvas(8);
      let eci;
      if ((elso & 0x80) === 0) eci = elso & 0x7f;
      else if ((elso & 0xc0) === 0x80) eci = ((elso & 0x3f) << 8) | be.olvas(8);
      else eci = ((elso & 0x1f) << 16) | be.olvas(16);
      if (eci === 26) utf8 = true;
      else if (eci === 1 || eci === 3) utf8 = false;
      continue;
    }
    if (mod === 5 || mod === 9) continue;                  // FNC1
    if (mod === 3) { be.olvas(16); continue; }             // összefűzött kód
    const db = be.olvas(karakterSzamBit(ver, mod));
    if (mod === 1) {
      let n = db;
      while (n >= 3) { const v = be.olvas(10); if (v >= 1000) return null; ki += String(v).padStart(3, '0'); n -= 3; }
      if (n === 2) { const v = be.olvas(7); if (v >= 100) return null; ki += String(v).padStart(2, '0'); }
      else if (n === 1) { const v = be.olvas(4); if (v >= 10) return null; ki += String(v); }
    } else if (mod === 2) {
      let n = db;
      while (n >= 2) { const v = be.olvas(11); ki += ALFANUM[Math.floor(v / 45)] + ALFANUM[v % 45]; n -= 2; }
      if (n === 1) ki += ALFANUM[be.olvas(6)];
    } else if (mod === 4) {
      const bajtok = [];
      for (let i = 0; i < db; i++) bajtok.push(be.olvas(8));
      ki += bajtokbolSzoveg(bajtok, utf8);
    } else if (mod === 8) {
      for (let i = 0; i < db; i++) {
        const v = be.olvas(13);
        let sjis = (Math.floor(v / 0xc0) << 8) | (v % 0xc0);
        sjis += sjis < 0x1f00 ? 0x8140 : 0xc140;
        ki += String.fromCharCode(sjis);           // közelítés: ritkán fordul elő
      }
    } else {
      return null;
    }
  }
  return ki;
}

/** A kimintázott rácsból szöveg. */
function matrixbolSzoveg(racs, meret) {
  const ver = (meret - 17) / 4;
  if (!Number.isInteger(ver) || ver < 1 || ver > 40) return null;
  const get = (x, y) => racs[y * meret + x];

  // formátuminformáció
  let f1 = 0;
  for (let i = 0; i < 6; i++) f1 = (f1 << 1) | get(i, 8);
  f1 = (f1 << 1) | get(7, 8);
  f1 = (f1 << 1) | get(8, 8);
  f1 = (f1 << 1) | get(8, 7);
  for (let j = 5; j >= 0; j--) f1 = (f1 << 1) | get(8, j);
  let f2 = 0;
  for (let j = meret - 1; j >= meret - 7; j--) f2 = (f2 << 1) | get(8, j);
  for (let i = meret - 8; i < meret; i++) f2 = (f2 << 1) | get(i, 8);
  const formatum = formatumFejt(f1, f2);
  if (formatum === null) return null;
  const szint = EC_SZINT[(formatum >> 3) & 3];
  const maszk = MASZK[formatum & 7];

  // maszk levétele
  const nyers = racs.slice();
  for (let y = 0; y < meret; y++) {
    for (let x = 0; x < meret; x++) if (maszk(y, x)) nyers[y * meret + x] ^= 1;
  }

  // kódszavak kiolvasása
  const fn = funkcioMaszk(meret, ver);
  const osszes = osszKodszo(ver);
  const kodszavak = new Array(osszes).fill(0);
  let hova = 0;
  let felfele = true;
  let bajt = 0;
  let bitDb = 0;
  for (let j = meret - 1; j > 0; j -= 2) {
    if (j === 6) j--;
    for (let szam = 0; szam < meret; szam++) {
      const i = felfele ? meret - 1 - szam : szam;
      for (let o = 0; o < 2; o++) {
        const x = j - o;
        if (fn[i * meret + x]) continue;
        bajt = (bajt << 1) | nyers[i * meret + x];
        if (++bitDb === 8) {
          if (hova < osszes) kodszavak[hova++] = bajt;
          bajt = 0;
          bitDb = 0;
        }
      }
    }
    felfele = !felfele;
  }
  if (hova !== osszes) return null;

  // blokkokra bontás
  const ecDb = EC_KODSZO[szint][ver];
  const blokkDb = EC_BLOKK[szint][ver];
  const adatOssz = osszes - ecDb * blokkDb;
  if (adatOssz <= 0 || blokkDb <= 0) return null;
  const rovidHossz = Math.floor(adatOssz / blokkDb);
  const rovidDb = blokkDb - (adatOssz % blokkDb);
  const blokkok = [];
  for (let b = 0; b < blokkDb; b++) {
    blokkok.push({ adat: [], ec: [], hossz: rovidHossz + (b < rovidDb ? 0 : 1) });
  }
  let p = 0;
  for (let i = 0; i < rovidHossz; i++) for (const b of blokkok) b.adat.push(kodszavak[p++]);
  for (let b = rovidDb; b < blokkDb; b++) blokkok[b].adat.push(kodszavak[p++]);
  for (let i = 0; i < ecDb; i++) for (const b of blokkok) b.ec.push(kodszavak[p++]);
  if (p !== osszes) return null;

  // hibajavítás blokkonként
  const adat = [];
  for (const b of blokkok) {
    const egyben = b.adat.concat(b.ec);
    if (!rsJavit(egyben, ecDb)) return null;
    for (let i = 0; i < b.adat.length; i++) adat.push(egyben[i]);
  }

  try {
    return szovegetOsszerak(adat, ver);
  } catch (_) {
    return null;
  }
}

/* ===================================================================
   Összefogó: képből szöveg
   =================================================================== */

function haromszogRendez(a, b, c) {
  const t = (p, q) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
  const ab = t(a, b); const ac = t(a, c); const bc = t(b, c);
  let bal; let p; let q;
  if (bc >= ab && bc >= ac) { bal = a; p = b; q = c; }
  else if (ac >= ab && ac >= bc) { bal = b; p = a; q = c; }
  else { bal = c; p = a; q = b; }
  const kereszt = (p.x - bal.x) * (q.y - bal.y) - (p.y - bal.y) * (q.x - bal.x);
  return kereszt > 0 ? { bf: bal, jf: p, ba: q } : { bf: bal, jf: q, ba: p };
}

/**
 * Fekete–fehér–fekete futam hossza egy irányban (Bresenham).
 * Ebből a kereső minta mérete adódik abban az irányban — ferde kódnál is.
 */
function futamHossz(bit, w, h, fx, fy, tx, ty) {
  const meredek = Math.abs(ty - fy) > Math.abs(tx - fx);
  let x0 = fx; let y0 = fy; let x1 = tx; let y1 = ty;
  if (meredek) { [x0, y0] = [y0, x0]; [x1, y1] = [y1, x1]; }
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  let hiba = -(dx >> 1);
  const xl = x0 < x1 ? 1 : -1;
  const yl = y0 < y1 ? 1 : -1;
  let all = 0;
  const hatar = x1 + xl;
  let x = x0; let y = y0;
  for (; x !== hatar; x += xl) {
    const vx = meredek ? y : x;
    const vy = meredek ? x : y;
    const fekete = (vx >= 0 && vy >= 0 && vx < w && vy < h) ? bit[vy * w + vx] : 0;
    if ((all === 1 ? 1 : 0) === fekete) {
      if (all === 2) return Math.hypot(x - x0, y - y0);
      all++;
    }
    hiba += dy;
    if (hiba > 0) {
      if (y === y1) break;
      y += yl;
      hiba -= dx;
    }
  }
  if (all === 2) return Math.hypot(x1 + xl - x0, y1 - y0);
  return NaN;
}

/** Ugyanez a futam a középpont mindkét oldalán, a kép szélére vágva. */
function futamMindketIrany(bit, w, h, fx, fy, tx, ty) {
  let ossz = futamHossz(bit, w, h, fx, fy, tx, ty);
  let arany = 1;
  let mx = fx - (tx - fx);
  if (mx < 0) { arany = fx / (fx - mx); mx = 0; }
  else if (mx >= w) { arany = (w - 1 - fx) / (mx - fx); mx = w - 1; }
  let my = Math.round(fy - (ty - fy) * arany);
  arany = 1;
  if (my < 0) { arany = fy / (fy - my); my = 0; }
  else if (my >= h) { arany = (h - 1 - fy) / (my - fy); my = h - 1; }
  mx = Math.round(fx + (mx - fx) * arany);
  ossz += futamHossz(bit, w, h, fx, fy, mx, my);
  return ossz - 1;
}

/** A modul mérete a két minta közti irányban (7 modulnyi futamból). */
function modulIranyban(bit, w, h, p, q) {
  const kr = (v) => Math.round(v);
  const a = futamMindketIrany(bit, w, h, kr(p.x), kr(p.y), kr(q.x), kr(q.y));
  const b = futamMindketIrany(bit, w, h, kr(q.x), kr(q.y), kr(p.x), kr(p.y));
  if (Number.isNaN(a)) return Number.isNaN(b) ? NaN : b / 7;
  if (Number.isNaN(b)) return a / 7;
  return (a + b) / 14;
}

function egyProba(bit, w, h, a, b, c) {
  const { bf, jf, ba } = haromszogRendez(a, b, c);
  let modul = (modulIranyban(bit, w, h, bf, jf) + modulIranyban(bit, w, h, bf, ba)) / 2;
  if (!Number.isFinite(modul) || modul < 0.9) modul = (bf.modul + jf.modul + ba.modul) / 3;
  if (!(modul > 0.9)) return null;
  const tav = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const vizsz = tav(bf, jf) / modul;
  const fugg = tav(bf, ba) / modul;
  if (!Number.isFinite(vizsz) || !Number.isFinite(fugg)) return null;
  // nagyjából négyzetesnek kell lennie
  if (Math.abs(vizsz - fugg) > Math.max(6, vizsz * 0.4)) return null;
  let meret = Math.round((Math.round(vizsz) + Math.round(fugg)) / 2) + 7;
  switch (meret & 3) {
    case 0: meret++; break;
    case 2: meret--; break;
    case 3: return null;
    default: break;
  }
  if (meret < 21 || meret > 177) return null;
  const ver = (meret - 17) / 4;

  let igazito = null;
  if (ver >= 2) {
    const jaX = jf.x - bf.x + ba.x;
    const jaY = jf.y - bf.y + ba.y;
    const arany = 1 - 3 / (meret - 7);
    const becsX = bf.x + arany * (jaX - bf.x);
    const becsY = bf.y + arany * (jaY - bf.y);
    for (const szorzo of [4, 8, 12]) {
      igazito = igazitoKeres(bit, w, h, becsX, becsY, modul, szorzo * modul);
      if (igazito) break;
    }
  }

  const vege = meret - 3.5;
  const forras = igazito
    ? [3.5, 3.5, vege, 3.5, vege - 3, vege - 3, 3.5, vege]
    : [3.5, 3.5, vege, 3.5, vege, vege, 3.5, vege];
  const cel = igazito
    ? [bf.x, bf.y, jf.x, jf.y, igazito.x, igazito.y, ba.x, ba.y]
    : [bf.x, bf.y, jf.x, jf.y, jf.x - bf.x + ba.x, jf.y - bf.y + ba.y, ba.x, ba.y];
  const m = negyszogbolNegyszog(forras, cel);
  if (!m) return null;
  const racs = racsot(bit, w, h, meret, m);
  if (!racs) return null;
  return matrixbolSzoveg(racs, meret);
}

function egyBitkepbol(bit, w, h, lepes) {
  const jeloltek = keresoMintak(bit, w, h, lepes);
  if (jeloltek.length < 3) return null;
  jeloltek.sort((p, q) => q.db - p.db);
  const lista = jeloltek.slice(0, 6);
  const harmasok = [];
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      for (let k = j + 1; k < lista.length; k++) {
        const [a, b, c] = [lista[i], lista[j], lista[k]];
        const atlag = (a.modul + b.modul + c.modul) / 3;
        const szoras = (Math.abs(a.modul - atlag) + Math.abs(b.modul - atlag)
          + Math.abs(c.modul - atlag)) / atlag;
        harmasok.push({ a, b, c, pont: szoras - (a.db + b.db + c.db) / 50 });
      }
    }
  }
  harmasok.sort((x, y) => x.pont - y.pont);
  for (const { a, b, c } of harmasok.slice(0, 12)) {
    const sz = egyProba(bit, w, h, a, b, c);
    if (sz) return sz;
  }
  return null;
}

function egyKeprol(kep) {
  const { width: w, height: h } = kep;
  if (!w || !h) return null;
  const g = szurkere(kep);
  const durva = Math.max(1, Math.round(h / 320));
  for (const kuszobol of [kuszobHelyi, kuszobGlobal]) {
    const bit = kuszobol(g, w, h);
    // előbb ritkítva pásztázunk (gyors), aztán — ha kell — minden sorban:
    // nagy fényképen a kis QR-kód csak így kerül elő
    for (const lepes of durva > 1 ? [durva, 1] : [1]) {
      const sz = egyBitkepbol(bit, w, h, lepes);
      if (sz) return sz;
    }
  }
  return null;
}

/**
 * QR-kód kiolvasása egy ImageData-ból (vagy {data,width,height} objektumból).
 * @param {{data: Uint8ClampedArray, width: number, height: number}} kep
 * @returns {string|null} a kód tartalma, vagy null
 */
export function qrDekodol(kep) {
  try {
    return egyKeprol(kep);
  } catch (_) {
    return null;
  }
}
