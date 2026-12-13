// Útvonaltervező mag — Útvonalbejárás (utvonalbejaras.hu)
//
// Ez a fájl gépi úton készült: `node eszkozok/mag-csomag.mjs`.
// NE SZERKESZD — a források a tárolóban, a `utvonalbejaras/js/` mappában
// vannak, és onnan újra elő lehet állítani.
//
// Adat: Nemzeti Adathozzáférési Pont (NAP), CC BY 4.0. A forrásmegjelölés
// kötelező; a `mag.forras()` megadja a pontos szöveget.
//
// Készült: 2026-12-13

/* ======================= js/adatalap.js ======================= */

// Honnan töltsük az adatállományokat (szelvényjelek, szakaszadatok,
// határátkelők, mérőállomások).
//
// Az alkalmazásban ezek a lap melletti `adatok/` mappából jönnek. Ha
// viszont más alkalmazás húzza be a tervező magot egy másik címről, a
// relatív út oda mutatna, ahol nincsenek — ezért a mag induláskor
// beállítja a saját helyét.

let alap = null;

/**
 * Az adatmappa címe. Üres érték visszaállítja az alapértelmezést.
 * @param {string|URL|null} cim
 */
function adatAlapAllit(cim) {
  alap = cim ? String(cim).replace(/\/+$/, '') + '/' : null;
}

/** A beállított adatmappa (vagy null, ha a lap melletti `adatok/`). */
function adatAlap() {
  if (alap) return alap;
  try {
    if (globalThis.__UB_ADAT_ALAP) {
      return String(globalThis.__UB_ADAT_ALAP).replace(/\/+$/, '') + '/';
    }
  } catch (_) { /* nincs globális beállítás */ }
  return null;
}

/**
 * Egy adatállomány teljes címe.
 * @param {string} nev pl. 'szelvenyjelek.json'
 */
function adatUt(nev) {
  const a = adatAlap();
  return a ? a + nev : 'adatok/' + nev;
}

/* ======================= js/eov.js ======================= */

// GPS-koordináta átszámítása EOV-ba (Egységes Országos Vetület, EPSG:23700).
//
// Két helyen kell: a Közút úthálózati állományai (NAP) EOV-ban adják a
// vonalakat és a szelvényjeleket, azokat kell GPS-koordinátára hozni; a
// másik irányba pedig azért, mert a közút felé beadott anyagban az EOV a
// szokásos hivatkozás, a telefon GPS-e viszont WGS84-et ad.
//
// Lépések: WGS84 földrajzi → geocentrikus → HD72 (GRS67) eltolással →
// földrajzi → ferde tengelyű, szögtartó hengervetület (somerc).
// A képletek a szokásos EPSG:23700 paraméterekkel dolgoznak:
//   +proj=somerc +lat_0=47.144393722 +lon_0=19.048571778 +k_0=0.99993
//   +x_0=650000 +y_0=200000 +ellps=GRS67 +towgs84=52.17,-71.82,-14.9
//
// Ellenőrzés (az útszámkereső adata): 47.376131, 18.190796 →
// y = 585310.16, x = 226147.28 — ettől a számításunk 10 cm-en belül van.

const RAD = Math.PI / 180;

/** @returns {{y: number, x: number}} EOV koordináta méterben */
function wgs84ToEov(lat, lon) {
  // 1. WGS84 földrajzi → geocentrikus (a tengerszint feletti magasságtól
  //    vízszintben alig függ, ezért h = 0)
  const aW = 6378137.0;
  const e2W = (1 / 298.257223563) * (2 - 1 / 298.257223563);
  const sl = Math.sin(lat * RAD);
  const cl = Math.cos(lat * RAD);
  const Nw = aW / Math.sqrt(1 - e2W * sl * sl);
  const X = Nw * cl * Math.cos(lon * RAD) - 52.17;
  const Y = Nw * cl * Math.sin(lon * RAD) + 71.82;
  const Z = Nw * (1 - e2W) * sl + 14.9;

  // 2. geocentrikus → GRS67 (HD72) földrajzi
  const a = 6378160.0;
  const f = 1 / 298.247167427;
  const e2 = f * (2 - f);
  const p = Math.hypot(X, Y);
  let phi = Math.atan2(Z, p * (1 - e2));
  for (let i = 0; i < 6; i++) {
    const s = Math.sin(phi);
    const N = a / Math.sqrt(1 - e2 * s * s);
    const h = p / Math.cos(phi) - N;
    phi = Math.atan2(Z, p * (1 - (e2 * N) / (N + h)));
  }
  const lam = Math.atan2(Y, X);

  // 3. vetületbe: Gauss-gömb, majd ferde tengelyű henger
  const lat0 = 47.14439372222222 * RAD;
  const lon0 = 19.04857177777778 * RAD;
  const k0 = 0.99993;
  const e = Math.sqrt(e2);
  const c = Math.sqrt(1 + (e2 * Math.cos(lat0) ** 4) / (1 - e2));
  const b0 = Math.asin(Math.sin(lat0) / c);
  const iso = (p0) => Math.log(Math.tan(Math.PI / 4 + p0 / 2))
    - (e / 2) * Math.log((1 + e * Math.sin(p0)) / (1 - e * Math.sin(p0)));
  const K = Math.log(Math.tan(Math.PI / 4 + b0 / 2)) - c * iso(lat0);
  const R = (k0 * a * Math.sqrt(1 - e2)) / (1 - e2 * Math.sin(lat0) ** 2);

  const b = 2 * (Math.atan(Math.exp(c * iso(phi) + K)) - Math.PI / 4);
  const L = c * (lam - lon0);
  const I = Math.atan2(Math.sin(L), Math.sin(b0) * Math.tan(b) + Math.cos(b0) * Math.cos(L));
  const j = Math.asin(Math.cos(b0) * Math.sin(b) - Math.sin(b0) * Math.cos(b) * Math.cos(L));

  return {
    y: R * I + 650000,
    x: (R / 2) * Math.log((1 + Math.sin(j)) / (1 - Math.sin(j))) + 200000,
  };
}

/** „585310.16, 226147.28” — ebben a sorrendben várja az útszámkereső. */
function formatEov(lat, lon) {
  if (lat == null || lon == null) return '';
  const p = wgs84ToEov(lat, lon);
  return `${p.y.toFixed(2)}, ${p.x.toFixed(2)}`;
}

/**
 * Visszafelé: EOV → WGS84. A NAP úthálózati állományai gyakran EOV-ban
 * vannak, a bejárás viszont GPS-koordinátákkal dolgozik.
 */
function eovToWgs84(y, x) {
  const a = 6378160.0;
  const f = 1 / 298.247167427;
  const e2 = f * (2 - f);
  const e = Math.sqrt(e2);
  const lat0 = 47.14439372222222 * RAD;
  const lon0 = 19.04857177777778 * RAD;
  const k0 = 0.99993;

  const c = Math.sqrt(1 + (e2 * Math.cos(lat0) ** 4) / (1 - e2));
  const b0 = Math.asin(Math.sin(lat0) / c);
  const iso = (p0) => Math.log(Math.tan(Math.PI / 4 + p0 / 2))
    - (e / 2) * Math.log((1 + e * Math.sin(p0)) / (1 - e * Math.sin(p0)));
  const K = Math.log(Math.tan(Math.PI / 4 + b0 / 2)) - c * iso(lat0);
  const R = (k0 * a * Math.sqrt(1 - e2)) / (1 - e2 * Math.sin(lat0) ** 2);

  // a hengerről vissza a Gauss-gömbre
  const j = 2 * (Math.atan(Math.exp((x - 200000) / R)) - Math.PI / 4);
  const I = (y - 650000) / R;
  const b = Math.asin(Math.cos(b0) * Math.sin(j) + Math.sin(b0) * Math.cos(j) * Math.cos(I));
  const L = Math.atan2(Math.sin(I), Math.cos(b0) * Math.cos(I) - Math.sin(b0) * Math.tan(j));

  // gömbi szélességből ellipszoidi (iterációval)
  const target = (Math.log(Math.tan(Math.PI / 4 + b / 2)) - K) / c;
  let phi = b;
  for (let i = 0; i < 12; i++) {
    const d = iso(phi) - target;
    const dd = 1 / Math.cos(phi) / (1 - e2 * Math.sin(phi) ** 2) * (1 - e2);
    phi -= d / (dd || 1);
  }
  const lam = lon0 + L / c;

  // HD72 → WGS84 (az eltolás visszafelé)
  const sl = Math.sin(phi);
  const N = a / Math.sqrt(1 - e2 * sl * sl);
  const X = N * Math.cos(phi) * Math.cos(lam) + 52.17;
  const Y = N * Math.cos(phi) * Math.sin(lam) - 71.82;
  const Z = N * (1 - e2) * sl - 14.9;

  const aW = 6378137.0;
  const e2W = (1 / 298.257223563) * (2 - 1 / 298.257223563);
  const p = Math.hypot(X, Y);
  let lat = Math.atan2(Z, p * (1 - e2W));
  for (let i = 0; i < 6; i++) {
    const s = Math.sin(lat);
    const Nn = aW / Math.sqrt(1 - e2W * s * s);
    const h = p / Math.cos(lat) - Nn;
    lat = Math.atan2(Z, p * (1 - (e2W * Nn) / (Nn + h)));
  }
  return { lat: lat / RAD, lon: Math.atan2(Y, X) / RAD };
}

/* ======================= js/shapefile.js ======================= */

// Shapefile-olvasó — annyi belőle, amennyi az úthálózati adathoz kell.
//
// A NAP-portálról (és a Magyar Közúttól) a rétegek Shape formátumban is
// jönnek. Egy „shapefile” valójában több fájl: a .shp a geometria, a .dbf
// az adatok (útszám, szelvény), a .prj a vetület. Az app eddig csak
// GeoJSON-t olvasott, ezért a letöltést előbb át kellett alakítani — most
// már közvetlenül betölthető.
//
// Amit tud: pont- és vonalrétegek (Point, PolyLine, ezek Z/M változatai),
// és a hozzájuk tartozó .dbf szöveges/szám mezői. Amit nem: többrészes
// poligonok, dátum- és logikai mezők finomságai — ezekre itt nincs szükség.

/** .dbf → sorok tömbje (mezőnév → szöveg). */
function readDbf(buffer) {
  const b = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const nrec = b.getUint32(4, true);
  const hlen = b.getUint16(8, true);
  const rlen = b.getUint16(10, true);

  const dekod = new TextDecoder('utf-8');
  const mezok = [];
  for (let o = 32; o < hlen - 1 && bytes[o] !== 0x0d; o += 32) {
    const nev = dekod.decode(bytes.subarray(o, o + 11)).replace(/\0[\s\S]*$/, '').trim();
    mezok.push({ nev, tipus: String.fromCharCode(bytes[o + 11]), hossz: bytes[o + 16] });
  }

  const sorok = [];
  for (let r = 0; r < nrec; r++) {
    let o = hlen + r * rlen;
    if (o + rlen > bytes.length) break;
    if (bytes[o] === 0x2a) { o += rlen; continue; }      // törölt rekord
    o += 1;
    const sor = {};
    for (const m of mezok) {
      // a NAP állományaiban van NUL-okkal feltöltött, üres mező is
      sor[m.nev] = dekod.decode(bytes.subarray(o, o + m.hossz)).replace(/\0/g, '').trim();
      o += m.hossz;
    }
    sorok.push(sor);
  }
  return { mezok: mezok.map((m) => m.nev), sorok };
}

const PONT = new Set([1, 11, 21]);              // Point, PointZ, PointM
const VONAL = new Set([3, 13, 23]);             // PolyLine, PolyLineZ, PolyLineM

/**
 * .shp → geometriák tömbje.
 * Pontréteg: `{ tipus: 'pont', koordinatak: [[x, y], …] }`
 * Vonalréteg: `{ tipus: 'vonal', koordinatak: [[[x, y], …], …] }` (részenként)
 * A null geometria helyén `null` áll, hogy a .dbf sorai illeszkedjenek.
 */
function readShp(buffer) {
  const b = new DataView(buffer);
  if (b.getUint32(0, false) !== 9994) throw new Error('ez nem .shp fájl');
  const fajlTipus = b.getUint32(32, true);
  const pont = PONT.has(fajlTipus);
  const vonal = VONAL.has(fajlTipus);
  if (!pont && !vonal) {
    throw new Error(`ezt a shape-típust (${fajlTipus}) az app nem olvassa — `
      + 'pont- vagy vonalréteg kell');
  }

  const elemek = [];
  let o = 100;
  while (o + 8 <= buffer.byteLength) {
    const hossz = b.getUint32(o + 4, false) * 2;
    const t = b.getUint32(o + 8, true);
    if (t === 0) {
      elemek.push(null);                                   // null shape
    } else if (PONT.has(t)) {
      elemek.push([b.getFloat64(o + 12, true), b.getFloat64(o + 20, true)]);
    } else if (VONAL.has(t)) {
      // 12: box(4×8) → 44: numParts, 48: numPoints, 52: parts, utána pontok
      const reszek = b.getUint32(o + 44, true);
      const pontok = b.getUint32(o + 48, true);
      const hatarok = [];
      for (let i = 0; i < reszek; i++) hatarok.push(b.getUint32(o + 52 + i * 4, true));
      const kezd = o + 52 + reszek * 4;
      const minden = [];
      for (let i = 0; i < pontok; i++) {
        minden.push([
          b.getFloat64(kezd + i * 16, true),
          b.getFloat64(kezd + i * 16 + 8, true),
        ]);
      }
      const vonalak = [];
      for (let i = 0; i < reszek; i++) {
        vonalak.push(minden.slice(hatarok[i], i + 1 < reszek ? hatarok[i + 1] : pontok));
      }
      elemek.push(vonalak);
    } else {
      elemek.push(null);
    }
    o += 8 + hossz;
  }
  return { tipus: pont ? 'pont' : 'vonal', elemek };
}

/**
 * A .shp és a .dbf összefűzése GeoJSON-ná — innentől az app a megszokott
 * úton dolgozza fel. A koordináták érintetlenül maradnak (EOV is lehet),
 * a vetületet a feldolgozó ismeri fel.
 */
function shapefileToGeoJson(shpBuffer, dbfBuffer) {
  const geo = readShp(shpBuffer);
  const adat = dbfBuffer ? readDbf(dbfBuffer) : { sorok: [] };
  const features = [];
  geo.elemek.forEach((g, i) => {
    if (!g) return;
    const properties = adat.sorok[i] || {};
    if (geo.tipus === 'pont') {
      features.push({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: g } });
    } else if (g.length === 1) {
      features.push({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: g[0] } });
    } else {
      features.push({ type: 'Feature', properties, geometry: { type: 'MultiLineString', coordinates: g } });
    }
  });
  return { type: 'FeatureCollection', features };
}

/* ======================= js/docx.js ======================= */

// Word-dokumentumok (.docx) kitöltése a böngészőben.
//
// A Magyar Közút a bejáráshoz saját, az adott engedélyre kiállított Word
// űrlapokat küld (bejárás, részletező, itiner, jegyzék, rendkívüli jegyzék).
// Ezeket nem átszerkeszteni kell, hanem kitölteni: a dokumentum minden más
// része — fejléc, iktatószám, méretek, aláírásblokk — érintetlen marad.
//
// A .docx valójában egy ZIP, benne a word/document.xml. Itt van a ZIP
// kibontása és visszacsomagolása, valamint a kitöltéshez való XML-műveletek.
// Külső könyvtár nélkül, mert az app offline, telefonon is működik.

const WNS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';

/* ----------------------------------------------------------------- ZIP */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(bytes) {
  let c = -1;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('A böngésző nem tudja kibontani a Word-fájlt (DecompressionStream hiányzik).');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function deflateRaw(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * ZIP kibontása.
 * @returns {Promise<Array<{name: string, data: Uint8Array}>>} az eredeti sorrendben
 */
async function unzip(buffer) {
  const buf = new Uint8Array(buffer);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  // a központi jegyzék vége hátulról kereshető meg
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 66000; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Ez nem Word-fájl (hiányzik a ZIP jegyzéke).');

  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = [];
  const dec = new TextDecoder();

  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Sérült Word-fájl.');
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));

    const lNameLen = dv.getUint16(localOff + 26, true);
    const lExtraLen = dv.getUint16(localOff + 28, true);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + compSize);
    out.push({ name, data: method === 8 ? await inflateRaw(raw) : raw.slice() });

    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** ZIP összeállítása (tömörítve, ha a böngésző tudja). */
async function zipFiles(entries) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;

  for (const e of entries) {
    const nameBytes = enc.encode(e.name);
    const data = e.data;
    const packed = await deflateRaw(data);
    const useDeflate = packed && packed.length < data.length;
    const body = useDeflate ? packed : data;
    const crc = crc32(data);

    const local = new Uint8Array(30 + nameBytes.length);
    const ldv = new DataView(local.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);                    // kell hozzá: 2.0
    ldv.setUint16(6, 0x0800, true);                // UTF-8 nevek
    ldv.setUint16(8, useDeflate ? 8 : 0, true);
    ldv.setUint16(10, 0, true);                    // idő
    ldv.setUint16(12, 0x21, true);                 // dátum (2000.01.01)
    ldv.setUint32(14, crc, true);
    ldv.setUint32(18, body.length, true);
    ldv.setUint32(22, data.length, true);
    ldv.setUint16(26, nameBytes.length, true);
    ldv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    parts.push(local, body);

    const cen = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(cen.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, useDeflate ? 8 : 0, true);
    cdv.setUint16(12, 0, true);
    cdv.setUint16(14, 0x21, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, body.length, true);
    cdv.setUint32(24, data.length, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint32(42, offset, true);
    cen.set(nameBytes, 46);
    central.push(cen);

    offset += local.length + body.length;
  }

  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const edv = new DataView(end.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, centralSize, true);
  edv.setUint32(16, offset, true);

  return new Blob([...parts, ...central, end],
    { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

/* ------------------------------------------------------- Word XML */

function parseDocumentXml(bytes) {
  const text = new TextDecoder().decode(bytes);
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('A Word-fájl tartalma nem olvasható.');
  return doc;
}

function serializeDocumentXml(doc) {
  let xml = new XMLSerializer().serializeToString(doc);
  // egyes böngészők kiírják az XML-fejlécet, mások nem — pontosan egy kell,
  // kettőtől a Word érvénytelennek látná a fájlt
  xml = xml.replace(/^\s*<\?xml[^>]*\?>\s*/, '');
  return new TextEncoder().encode(XML_HEAD + xml);
}

const wTags = (root, tag) => Array.from(root.getElementsByTagNameNS(WNS, tag));

/** Egy elem összes szövege. */
function textOf(el) {
  return wTags(el, 't').map((t) => t.textContent).join('');
}

function tablesOf(doc) {
  return wTags(doc, 'tbl');
}

/** Egy táblázat saját sorai (a beágyazott táblázatokéi nélkül). */
function rowsOf(tbl) {
  return Array.from(tbl.childNodes).filter((n) => n.localName === 'tr');
}

function cellsOf(tr) {
  return Array.from(tr.childNodes).filter((n) => n.localName === 'tc');
}

/**
 * Szöveg beírása egy cellába. A formázás megmarad: a meglévő (üres) futamot
 * írjuk át, vagy a bekezdés saját betűbeállításával hozunk létre újat.
 */
function setCellText(tc, text) {
  const value = String(text == null ? '' : text);
  const paragraphs = wTags(tc, 'p');
  const p = paragraphs[0];
  if (!p) return;

  // a cella többi bekezdése és futama törlődik, hogy ne maradjon régi szöveg
  for (let i = 1; i < paragraphs.length; i++) paragraphs[i].remove();
  const runs = wTags(p, 'r');
  for (let i = 1; i < runs.length; i++) runs[i].remove();

  let run = runs[0];
  if (!run) {
    run = p.ownerDocument.createElementNS(WNS, 'w:r');
    const pPr = wTags(p, 'pPr')[0];
    const rPr = pPr && wTags(pPr, 'rPr')[0];
    if (rPr) run.appendChild(rPr.cloneNode(true));
    p.appendChild(run);
  }

  for (const t of wTags(run, 't')) t.remove();
  for (const br of wTags(run, 'br')) br.remove();

  const lines = value.split('\n');
  lines.forEach((line, i) => {
    if (i) run.appendChild(p.ownerDocument.createElementNS(WNS, 'w:br'));
    const t = p.ownerDocument.createElementNS(WNS, 'w:t');
    t.setAttribute('xml:space', 'preserve');
    t.textContent = line;
    run.appendChild(t);
  });
}

/** Üres (kitöltésre váró) sor-e. */
function isEmptyRow(tr) {
  return !textOf(tr).trim();
}

/**
 * Táblázat kitöltése. Az üres sorokat tölti fel sorban; ha kevés van,
 * az utolsót klónozza — a táblázat szerkezete és stílusa marad.
 *
 * @param {Element} tbl
 * @param {Array<Array<string>>} rows
 */
function fillTable(tbl, rows) {
  const all = wTags(tbl, 'tr');
  const empty = all.filter(isEmptyRow);
  if (!empty.length || !rows.length) return 0;

  const template = empty[empty.length - 1];
  let used = 0;
  for (const data of rows) {
    let tr = empty[used];
    if (!tr) {
      tr = template.cloneNode(true);
      for (const tc of cellsOf(tr)) setCellText(tc, '');
      template.parentNode.insertBefore(tr, template.nextSibling);
      empty.push(tr);
    }
    const cells = cellsOf(tr);
    data.forEach((value, i) => {
      if (cells[i] != null && value != null) setCellText(cells[i], value);
    });
    used += 1;
  }
  return used;
}

/** Az a bekezdés, amelynek szövege tartalmazza a keresett részletet. */
/**
 * „Felirat | érték” alakú táblázatsor kitöltése: megkeresi azt a cellát,
 * amelyik pontosan a feliratot tartalmazza, és a sorban utána következő
 * ÜRES cellába írja az értéket.
 *
 * Csak üresbe ír: a Közút űrlapjain a szerelvény adatai gyakran már ki
 * vannak töltve az engedélykérelemből — azokat nem szabad felülírni.
 */
function fillLabelledCell(doc, label, value, filled = new Set()) {
  if (value == null || value === '') return 0;
  const re = new RegExp(
    '^\\s*' + String(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:?\\s*$', 'i');
  let count = 0;
  for (const tbl of tablesOf(doc)) {
    for (const tr of rowsOf(tbl)) {
      const cells = cellsOf(tr);
      for (let i = 0; i < cells.length - 1; i++) {
        const cel = cells[i + 1];
        if (filled.has(cel)) continue;
        if (!re.test(textOf(cells[i]))) continue;
        if (textOf(cel).trim()) continue;          // már ki van töltve
        setCellText(cel, String(value));
        filled.add(cel);
        count += 1;
      }
    }
  }
  return count;
}

/**
 * Minden ilyen bekezdés. A Word a szövegdobozokat két változatban tárolja
 * (mc:Choice és mc:Fallback), ezért ugyanaz a felirat kétszer is szerepelhet
 * — mindkettőt ki kell tölteni, különben a megnyitó programtól függne, hogy
 * látszik-e a beírt érték.
 */
function findParagraphs(doc, needle) {
  return wTags(doc, 'p').filter((p) => textOf(p).includes(needle));
}

/**
 * Csak a „levél” bekezdések: a szövegdobozt tartalmazó külső bekezdés szövege
 * a dobozban lévőket is magában foglalja, oda beírni félrevinne. Beszúrásnál
 * ezt használjuk, hogy az érték a felirat mellé kerüljön.
 */
function findLeafParagraphs(doc, needle) {
  return findParagraphs(doc, needle).filter((p) => wTags(p, 'p').length === 0);
}

/**
 * A felirathoz tartozó pontozott kitöltőhely feltöltése. A pontsor lehet a
 * felirat bekezdésében vagy az azt követő néhány bekezdésben (a Közút
 * űrlapjain a felirat gyakran szövegdobozban van, a pontsor alatta).
 */
function fillDotsNear(doc, label, text, filled = new Set()) {
  let count = 0;
  for (const p of findParagraphs(doc, label)) {
    let el = p;
    for (let step = 0; step < 4 && el; step++) {
      if (!filled.has(el) && fillDots(el, text)) {
        filled.add(el);
        count += 1;
        break;
      }
      el = el.nextElementSibling;
    }
  }
  return count;
}

/** Szöveg beírása egy meglévő bekezdésbe (a régi futamok helyére). */
function setParagraphText(p, text, opts = {}) {
  const doc = p.ownerDocument;
  for (const r of wTags(p, 'r')) r.remove();
  const run = doc.createElementNS(WNS, 'w:r');
  const pPr = wTags(p, 'pPr')[0];
  const rPr = pPr && wTags(pPr, 'rPr')[0];
  if (rPr) {
    const copyRPr = rPr.cloneNode(true);
    if (opts.plain) for (const b of wTags(copyRPr, 'b')) b.remove();
    run.appendChild(copyRPr);
  }
  String(text).split('\n').forEach((line, i) => {
    if (i) run.appendChild(doc.createElementNS(WNS, 'w:br'));
    const t = doc.createElementNS(WNS, 'w:t');
    t.setAttribute('xml:space', 'preserve');
    t.textContent = line;
    run.appendChild(t);
  });
  p.appendChild(run);
  return p;
}

/**
 * „Felirat, alatta üres hely” alakú űrlap kitöltése. A Közút itinerén a
 * rovatok nem táblázatban vannak: a felirat egy bekezdés, alatta pedig egy
 * üres bekezdés várja a választ. Oda írunk — így a lap elrendezése marad.
 * Ha nincs üres hely, a felirat alá szúrunk be egy új bekezdést.
 */
function fillAfterLabel(doc, label, text, filled = new Set()) {
  if (text == null || text === '') return 0;
  let count = 0;
  for (const p of findLeafParagraphs(doc, label)) {
    if (filled.has(p)) continue;
    let el = p.nextElementSibling;
    let cel = null;
    for (let step = 0; step < 3 && el; step++) {
      if (el.localName === 'p') {
        // csak a közvetlenül következő üres bekezdés a rovat helye; ha ott
        // már a következő felirat áll, új sort szúrunk a felirat alá
        if (!filled.has(el) && !textOf(el).trim()) cel = el;
        break;
      }
      el = el.nextElementSibling;
    }
    if (cel) setParagraphText(cel, text, { plain: true });
    else cel = addParagraphAfter(p, text, { plain: true });
    filled.add(p);
    filled.add(cel);
    count += 1;
  }
  return count;
}

/** Új bekezdés a megadott után, ugyanazzal a formázással. */
function addParagraphAfter(p, text, opts = {}) {
  const doc = p.ownerDocument;
  const copy = p.cloneNode(true);
  for (const r of wTags(copy, 'r')) r.remove();
  for (const bookmark of wTags(copy, 'bookmarkStart').concat(wTags(copy, 'bookmarkEnd'))) {
    bookmark.remove();
  }
  const run = doc.createElementNS(WNS, 'w:r');
  const pPr = wTags(copy, 'pPr')[0];
  const rPr = pPr && wTags(pPr, 'rPr')[0];
  if (rPr) {
    const copyRPr = rPr.cloneNode(true);
    // a kitöltött érték ne legyen félkövér, ha a címke az volt
    if (opts.plain) for (const b of wTags(copyRPr, 'b')) b.remove();
    run.appendChild(copyRPr);
  }
  String(text).split('\n').forEach((line, i) => {
    if (i) run.appendChild(doc.createElementNS(WNS, 'w:br'));
    const t = doc.createElementNS(WNS, 'w:t');
    t.setAttribute('xml:space', 'preserve');
    t.textContent = line;
    run.appendChild(t);
  });
  copy.appendChild(run);
  p.parentNode.insertBefore(copy, p.nextSibling);
  return copy;
}

/**
 * Pontozott kitöltőhely („…………”) feltöltése a megadott szöveggel.
 * A pontsor annyit megtart magából, amennyi a szöveg után még kifér.
 */
function fillDots(el, text, minDots = 6) {
  const value = String(text || '');
  if (!value) return false;
  for (const t of wTags(el, 't')) {
    const m = /([…\.]{5,})/.exec(t.textContent);
    if (!m) continue;
    const keep = Math.max(minDots, m[1].length - value.length);
    t.setAttribute('xml:space', 'preserve');
    t.textContent = t.textContent.replace(m[1], ' ' + value + ' ' + m[1].slice(0, keep));
    return true;
  }
  return false;
}

/* --------------------------------------------------------- képek */

const EMU_PER_PX = 9525;
const MAX_W_EMU = 5040000;   // kb. 14 cm — belefér a lap tükrébe
const MAX_H_EMU = 3600000;   // kb. 10 cm

const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';

/** Egy fájl tartalma szövegként a kibontott listából. */
function partText(files, name) {
  const f = files.find((x) => x.name === name);
  return f ? new TextDecoder().decode(f.data) : null;
}
function setPart(files, name, text) {
  const f = files.find((x) => x.name === name);
  const data = new TextEncoder().encode(text);
  if (f) f.data = data;
  else files.push({ name, data });
}

/** Kiterjesztés bejegyzése a [Content_Types].xml-be, ha még nincs. */
function ensureContentType(files, ext, type) {
  const name = '[Content_Types].xml';
  const text = partText(files, name);
  if (!text || new RegExp(`Extension="${ext}"`, 'i').test(text)) return;
  setPart(files, name, text.replace(/<Types([^>]*)>/,
    `<Types$1><Default Extension="${ext}" ContentType="${type}"/>`));
}

/** Új kapcsolat a document.xml-hez (kép beszúrásához). */
function addRelationship(files, id, target, type) {
  const name = 'word/_rels/document.xml.rels';
  const text = partText(files, name);
  if (!text) throw new Error('hiányzik a dokumentum kapcsolatlistája');
  setPart(files, name, text.replace(/<\/Relationships>\s*$/,
    `<Relationship Id="${id}" Type="${type}" Target="${target}"/></Relationships>`));
}

/**
 * Kép beszúrása a dokumentumba, a megadott bekezdés után.
 *
 * @param {Array} files      a kibontott .docx részei (ide kerül a kép is)
 * @param {Element} after    ez után a bekezdés után
 * @param {object} image     { bytes, ext, width, height }
 * @param {number} index     sorszám (az azonosítók egyediségéhez)
 */
function insertImageAfter(files, after, image, index) {
  const doc = after.ownerDocument;
  const file = `kep${index}.${image.ext}`;
  const relId = `rIdFoto${index}`;

  ensureContentType(files, image.ext, image.ext === 'png' ? 'image/png' : 'image/jpeg');
  files.push({ name: 'word/media/' + file, data: image.bytes });
  addRelationship(files, relId, 'media/' + file,
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image');

  let w = (image.width || 800) * EMU_PER_PX;
  let h = (image.height || 600) * EMU_PER_PX;
  const scale = Math.min(MAX_W_EMU / w, MAX_H_EMU / h, 1);
  w = Math.round(w * scale);
  h = Math.round(h * scale);
  const id = 9000 + index;

  // a w, r és wp névtér a gyökéren van; az a és pic itt, helyben
  const xml = `<w:p xmlns:w="${WNS}"
      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
      xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
      xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
      xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:pPr><w:jc w:val="center"/></w:pPr>
  <w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">
    <wp:extent cx="${w}" cy="${h}"/>
    <wp:effectExtent l="0" t="0" r="0" b="0"/>
    <wp:docPr id="${id}" name="Kep${index}"/>
    <wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
    <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
      <pic:pic>
        <pic:nvPicPr><pic:cNvPr id="${id}" name="${file}"/><pic:cNvPicPr/></pic:nvPicPr>
        <pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
        <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
      </pic:pic>
    </a:graphicData></a:graphic>
  </wp:inline></w:drawing></w:r>
</w:p>`;

  const parsed = new DOMParser().parseFromString(xml, 'application/xml');
  if (parsed.querySelector('parsererror')) throw new Error('a kép beillesztése nem sikerült');
  const node = doc.importNode(parsed.documentElement, true);
  after.parentNode.insertBefore(node, after.nextSibling);
  return node;
}

/* ======================= js/uthalozat.js ======================= */

// Országos úthálózati adat (NAP) betöltése és lekérdezése.
//
// A Nemzeti Adathozzáférési Pont (napportal.kozut.hu) regisztráció után
// közzéteszi az országos úthálózat vonalas állományát — többek között
// GeoJSON formátumban. Ha ezt egyszer betöltjük, a bejárás minden pontjához
// helyben, hálózat nélkül megmondható az útszám és — ha az adat tartalmazza
// a szelvényezést — a km szelvény is.
//
// Az állomány mezőneveit nem ismerjük előre (és verziónként változhatnak),
// ezért az app megpróbálja kitalálni, melyik mező mit jelent, és a
// felhasználó felül tudja bírálni.


/**
 * Forrásmegjelölés. A NAP adatai CC BY 4.0 licenc alatt érhetők el: szabadon
 * felhasználhatók és terjeszthetők, de a forrást meg KELL nevezni. A portál
 * által kért alak: a portál neve + az adatcsomag hivatkozása, nevével együtt.
 *
 * Ezért szerepel az úthálózat kártyáján és minden jegyzőkönyvben, amelyik
 * ezekből az adatokból vett útszámot vagy szelvényt.
 */
const NAP_FORRAS = {
  szoveg: 'Nemzeti Adathozzáférési Pont (NAP): Országos közúthálózat és Szelvényjelek adatcsomag',
  licenc: 'CC BY 4.0',
  portal: 'https://napportal.kozut.hu/',
  csomagok: [
    { nev: 'Országos közúthálózat', url: 'https://napportal.kozut.hu/#/configuration/data-provider/profile/30' },
    { nev: 'Szelvényjelek', url: 'https://napportal.kozut.hu/#/configuration/data-provider/profile/91' },
  ],
};

/** Mezőnév-tippek szerepenként (ékezet és elválasztók nélkül hasonlítunk). */
const FIELD_HINTS = {
  utszam: ['kszam', 'utszam', 'utszama', 'utszamozas', 'utjel', 'jel', 'szam', 'ref', 'road', 'roadnumber', 'roadref', 'kozutszam'],
  kmKezd: ['kszelv', 'kmjel', 'kezdoszelveny', 'kezdoszelv', 'szelvenykezd', 'kmkezd', 'kezdokm', 'kmtol', 'fromkm', 'kmfrom', 'kezdo', 'start'],
  kmVeg: ['vszelv', 'vegszelveny', 'vegszelv', 'szelvenyveg', 'kmveg', 'vegkm', 'kmig', 'tokm', 'kmto', 'veg', 'end'],
  telepules: ['telepules', 'telepulesnev', 'helyseg', 'varos', 'kozigegyseg', 'settlement', 'city', 'town'],
};

const norm = (s) => String(s).toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]/g, '');

/**
 * Melyik mező melyik szerepre a legjobb tipp.
 *
 * A szelvénymezők neve sokféle lehet („KEZDOSZELVENY”, „km szelvény -tól”,
 * „szelv_kezd”), ezért a szelvényre utaló szavak mellett a kezdetre/végre
 * utaló toldalékot is nézzük.
 */
function guessFields(sample) {
  const keys = Object.keys(sample || {});
  const out = {};
  for (const [role, hints] of Object.entries(FIELD_HINTS)) {
    let best = null;
    let bestScore = 0;
    for (const key of keys) {
      const n = norm(key);
      let score = 0;
      for (let i = 0; i < hints.length; i++) {
        const h = hints[i];
        const sc = n === h ? 100 - i : n.includes(h) ? 50 - i : 0;
        if (sc > score) score = sc;
      }
      // „szelvény” vagy „km” + kezdet/vég jelölés
      if ((role === 'kmKezd' || role === 'kmVeg') && (n.includes('szelv') || n.includes('km'))) {
        const kezd = /(tol|kezd|from|start|eleje|^km$)/.test(n);
        const veg = /(ig|veg|end|vege)$/.test(n) || n.includes('tokm') || n.includes('kmig');
        if (role === 'kmKezd' && kezd && score < 40) score = 40;
        if (role === 'kmVeg' && veg && !kezd && score < 40) score = 40;
      }
      if (score > bestScore) { bestScore = score; best = key; }
    }
    if (best) out[role] = best;
  }
  // ugyanaz a mező ne legyen a kezdet és a vég is
  if (out.kmKezd && out.kmKezd === out.kmVeg) delete out.kmVeg;
  return out;
}

/**
 * Szelvényérték méterben: „27+387”, „27,387 km”, „27 km + 387 m”, 27387,
 * 27.387 is lehet — az adatállományokban és kézi beírásnál is sokféle alak
 * fordul elő.
 */
function szelvenyMeters(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') {
    // a 10 000-nél nagyobb szám biztosan méter, az alatta lévő inkább km
    return value > 10000 ? value : value * 1000;
  }
  // „27 km + 387 m” → „27+387”
  const s = String(value).trim().toLowerCase()
    .replace(/\s+/g, '').replace(/km/g, '').replace(/m$/, '');
  let m = /^(\d+)\+(\d+)$/.exec(s);                        // 27+387
  if (m) return Number(m[1]) * 1000 + Number(m[2]);
  m = /^(\d+)[.,](\d+)$/.exec(s);                          // 27,387 (km)
  if (m) return Number(m[1]) * 1000 + Number(m[2].padEnd(3, '0').slice(0, 3));
  const n = Number(s.replace(',', '.'));
  if (!isFinite(n)) return null;
  return n > 10000 ? n : n * 1000;
}

/** „27 km + 387 m” — ahogy az útszámkereső is kiírja. */
function formatSzelveny(meters) {
  if (meters == null || !isFinite(meters)) return '';
  const total = Math.round(meters);          // előbb kerekítünk, különben
  const km = Math.floor(total / 1000);       // „27 km + 1000 m” lenne
  return `${km} km + ${total - km * 1000} m`;
}

const EARTH = 6371008.8;
const DEG = Math.PI / 180;

/** Két pont távolsága méterben (síkbeli közelítés — pár km-en belül pontos). */
function metersBetween(latA, lonA, latB, lonB) {
  const k = Math.cos(((latA + latB) / 2) * DEG);
  return Math.hypot((latA - latB) * DEG * EARTH, (lonA - lonB) * DEG * EARTH * k);
}

/** A ponthoz legközelebbi pont a szakaszon, és a szakasz elejétől mért táv. */
function projectToSegment(lat, lon, aLat, aLon, bLat, bLon) {
  const k = Math.cos(lat * DEG);
  const ax = aLon * k, ay = aLat, bx = bLon * k, by = bLat, px = lon * k, py = lat;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cLat = ay + t * dy;
  const cLon = (ax + t * dx) / (k || 1);
  return { t, distance: metersBetween(lat, lon, cLat, cLon) };
}

/* ------------------------------------------------------- betöltés */

const isZip = (buf) => buf.byteLength > 4 && new Uint8Array(buf, 0, 2)[0] === 0x50
  && new Uint8Array(buf, 0, 2)[1] === 0x4b;

/**
 * GeoJSON kinyerése. Lehet sima fájl, ZIP (benne GeoJSON vagy shapefile),
 * vagy több kijelölt fájl: a NAP letöltése .shp + .dbf + .prj párosban jön.
 */
async function readGeoJson(file) {
  // több fájl egyszerre (shapefile: .shp és .dbf)
  if (Array.isArray(file)) {
    const shp = file.find((f) => /\.shp$/i.test(f.name));
    if (!shp) {
      const egy = file.find((f) => /\.(geojson|json|zip)$/i.test(f.name));
      if (!egy) throw new Error('a kijelölt fájlok között nincs .shp vagy GeoJSON');
      return readGeoJson(egy);
    }
    const dbf = file.find((f) => /\.dbf$/i.test(f.name));
    if (!dbf) {
      throw new Error('a .shp mellé a .dbf fájl is kell — a szelvény és az '
        + 'útszám abban van. Jelölje ki mindkettőt.');
    }
    return shapefileToGeoJson(await shp.arrayBuffer(), await dbf.arrayBuffer());
  }

  const buf = await file.arrayBuffer();
  if (isZip(buf)) {
    const parts = await unzip(buf);
    const geo = parts.find((p) => /\.(geojson|json)$/i.test(p.name));
    if (geo) return JSON.parse(new TextDecoder().decode(geo.data));
    const shp = parts.find((p) => /\.shp$/i.test(p.name));
    const dbf = parts.find((p) => /\.dbf$/i.test(p.name));
    if (shp && dbf) {
      return shapefileToGeoJson(
        shp.data.buffer.slice(shp.data.byteOffset, shp.data.byteOffset + shp.data.byteLength),
        dbf.data.buffer.slice(dbf.data.byteOffset, dbf.data.byteOffset + dbf.data.byteLength));
    }
    throw new Error('a ZIP-ben nincs sem GeoJSON, sem .shp + .dbf páros');
  }
  // sima .shp fájl, .dbf nélkül: a geometria megvan, az adatok nem
  if (buf.byteLength > 100 && new DataView(buf).getUint32(0, false) === 9994) {
    readShp(buf);           // hogy beszédes hibát adjon, ha nem támogatott típus
    throw new Error('a .shp mellé a .dbf fájl is kell — az útszám és a szelvény '
      + 'abban van. Jelölje ki mindkettőt, vagy töltse be a ZIP-et.');
  }
  return JSON.parse(new TextDecoder().decode(buf));
}

/** EOV-nak látszik-e a koordináta (a GeoJSON [x, y] sorrendben tárol). */
function looksLikeEov(c) {
  return Math.abs(c[0]) > 1000 && c[0] > 300000 && c[0] < 1000000
    && c[1] > 20000 && c[1] < 400000;
}

/**
 * Úthálózat feldolgozása keresésre alkalmas, tömör alakra.
 *
 * @param {File|Blob} file   GeoJSON (vagy ZIP, benne GeoJSON)
 * @param {object} [fields]  mezőhozzárendelés; ha nincs, az app tippel
 * @param {(msg: string) => void} [progress]
 */
/**
 * Szelvénykövek pontrétegéből vonalak. A NAP „közúti szelvénykövek” rétege
 * nem vonalas: kilométerenként egy-egy pont, útszámmal, pályakóddal és a
 * kilométer számával. Ezeket útszámonként és pályakódonként sorba fűzzük —
 * így a kész vonalas feldolgozás tud velük dolgozni, és két szelvénykő
 * között arányosan osztja szét a métereket.
 *
 * Ahol a számozásban nagyobb hézag van (külön szakasz, hiányzó kő), ott új
 * vonal kezdődik, hogy ne húzzunk vonalat két távoli pont közé.
 */
function szelvenykovekbolVonalak(features, map, pkodMezo) {
  const utMezo = map.utszam;
  const kmMezo = map.kmKezd;
  const csoportok = new Map();

  for (const f of features) {
    const g = f.geometry;
    if (!g || g.type !== 'Point' || !Array.isArray(g.coordinates)) continue;
    const pr = f.properties || {};
    const ut = String(pr[utMezo] == null ? '' : pr[utMezo]).trim();
    const km = Number(String(pr[kmMezo] == null ? '' : pr[kmMezo]).replace(',', '.'));
    if (!ut || !isFinite(km)) continue;
    const pk = pkodMezo ? String(pr[pkodMezo] == null ? '' : pr[pkodMezo]).trim() : '';
    const kulcs = ut + '\u0000' + pk;
    let arr = csoportok.get(kulcs);
    if (!arr) { arr = []; csoportok.set(kulcs, arr); }
    arr.push({ km, c: g.coordinates, pr, ut });
  }

  const out = [];
  for (const arr of csoportok.values()) {
    arr.sort((a, b) => a.km - b.km);
    let futam = [];
    const zar = () => {
      if (futam.length >= 2) {
        out.push({
          type: 'Feature',
          properties: Object.assign({}, futam[0].pr, {
            [utMezo]: futam[0].ut,
            __kmKezd: futam[0].km,
            __kmVeg: futam[futam.length - 1].km,
          }),
          geometry: { type: 'LineString', coordinates: futam.map((p) => p.c) },
        });
      }
      futam = [];
    };
    for (const p of arr) {
      // két szomszédos kő között legfeljebb 2 km hézagot tűrünk
      if (futam.length && p.km - futam[futam.length - 1].km > 2) zar();
      futam.push(p);
    }
    zar();
  }
  return out;
}

async function buildNetwork(file, fields, progress = () => {}) {
  progress('Úthálózati adat beolvasása…');
  const data = await readGeoJson(file);
  let features = data && (data.features || (data.type === 'Feature' ? [data] : null));
  let szelvenykoves = false;
  if (!features || !features.length) throw new Error('nincs benne úthálózati vonal');

  let sample = (features.find((f) => f.properties) || {}).properties || {};
  let map = Object.assign(guessFields(sample), fields || {});

  // pályakód: osztott pályás (autópálya) szakaszon ebből derül ki, melyik
  // pályán vagyunk. 0 = egypályás út, 1 és 2 = a két pálya.
  const pkMezoKeres = (s) => Object.keys(s || {})
    .find((k) => /^(pkod|palyakod|palya_kod)$/i.test(k));
  let pkMezo = pkMezoKeres(sample);

  // pontréteg (szelvénykövek) → vonalakká fűzzük
  const pontDb = features.filter((f) => f.geometry && f.geometry.type === 'Point').length;
  if (pontDb > features.length / 2 && map.utszam && map.kmKezd) {
    const pkodMezo = pkMezo;
    progress(`Szelvénykövek összefűzése… (${pontDb} kő)`);
    features = szelvenykovekbolVonalak(features, map, pkodMezo);
    if (!features.length) throw new Error('a pontrétegből nem állt össze útvonal');
    sample = features[0].properties || {};
    map = Object.assign({}, map, { kmKezd: '__kmKezd', kmVeg: '__kmVeg' });
    pkMezo = pkMezoKeres(sample);
    szelvenykoves = true;
  }

  if (!map.utszam) {
    // a mezőnevek kiírása sokat segít: ebből látszik, mit kell kézzel kijelölni
    const oszlopok = Object.keys(sample).slice(0, 12).join(', ');
    throw new Error('nem találtam útszám mezőt az adatban'
      + (oszlopok ? ` — a fájl oszlopai: ${oszlopok}` : ''));
  }

  // vetület: EOV vagy már WGS84
  let eov = false;
  for (const f of features) {
    const c = firstCoord(f.geometry);
    if (c) { eov = looksLikeEov(c); break; }
  }

  const roads = [];
  const roadIndex = new Map();
  const places = [];
  const placeIndex = new Map();
  const segPlace = [];
  const aLat = []; const aLon = []; const bLat = []; const bLon = [];
  const segRoad = []; const segKm = []; const segLen = [];
  // melyik forrásvonalból származik a szakasz — ebből derül ki, hogy
  // osztott pályánál melyik oldalon vagyunk, és hol szakad meg a vonal
  const segLine = []; let lineIdx = -1;
  const segPk = [];
  let skipped = 0;

  features.forEach((f, n) => {
    if (n % 5000 === 0) progress(`Úthálózat feldolgozása… (${n}/${features.length})`);
    const g = f.geometry;
    if (!g) return;
    const lines = g.type === 'LineString' ? [g.coordinates]
      : g.type === 'MultiLineString' ? g.coordinates : null;
    if (!lines) { skipped += 1; return; }

    const props = f.properties || {};
    const utszam = props[map.utszam];
    if (utszam == null || utszam === '') { skipped += 1; return; }
    const name = String(utszam).trim();
    let ri = roadIndex.get(name);
    if (ri == null) { ri = roads.length; roads.push(name); roadIndex.set(name, ri); }

    const kmFrom = map.kmKezd ? szelvenyMeters(props[map.kmKezd]) : null;
    const kmTo = map.kmVeg ? szelvenyMeters(props[map.kmVeg]) : null;
    const pkSzam = pkMezo ? Number(String(props[pkMezo]).replace(',', '.')) : 0;
    const pk = isFinite(pkSzam) && pkSzam >= 0 && pkSzam < 100 ? Math.round(pkSzam) : 0;

    // település (ha van ilyen mező): ide is lehet majd ugrani a térképen
    let pi = -1;
    if (map.telepules && props[map.telepules]) {
      const pn = String(props[map.telepules]).trim();
      pi = placeIndex.has(pn) ? placeIndex.get(pn) : -1;
      if (pi < 0) { pi = places.length; places.push(pn); placeIndex.set(pn, pi); }
    }

    for (const line of lines) {
      lineIdx += 1;
      const pts = line.map((c) => (eov ? eovToWgs84(c[0], c[1]) : { lat: c[1], lon: c[0] }));
      // a vonal hossza a szelvény szétosztásához
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        total += metersBetween(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
      }
      let run = 0;
      for (let i = 1; i < pts.length; i++) {
        const d = metersBetween(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
        if (!d) continue;
        aLat.push(pts[i - 1].lat); aLon.push(pts[i - 1].lon);
        bLat.push(pts[i].lat); bLon.push(pts[i].lon);
        segRoad.push(ri);
        segLine.push(lineIdx);
        segPlace.push(pi);
        segPk.push(pk);
        segLen.push(d);
        // a szakasz elejéhez tartozó szelvény (ha van mihez viszonyítani)
        segKm.push(kmFrom == null ? null
          : kmTo != null && total > 0 ? kmFrom + ((kmTo - kmFrom) * run) / total
            : kmFrom + run);
        run += d;
      }
    }
  });

  if (!segRoad.length) {
    // a NAP-portál több rétege pontréteg (pl. „Közúti azonosítópontok”):
    // ezekben nincs vonal, amire a szelvényt rá lehetne osztani
    const pontok = features.filter((f) => f.geometry
      && /^(Multi)?Point$/.test(f.geometry.type)).length;
    if (pontok) {
      throw new Error(`ez pontréteg (${pontok} pont), nem vonalas úthálózat — `
        + 'olyan fájl kell, amiben az útszakaszok vonalként vannak meg '
        + '(pl. „Közút neve, kategóriája és kezelője”)');
    }
    throw new Error('nem találtam vonalas útszakaszt az adatban');
  }

  // rácsos index: 0,02 fok ~ 1,5–2 km, így pár tucat szakaszt kell nézni
  const cells = new Map();
  for (let i = 0; i < segRoad.length; i++) {
    const key = cellKey(aLat[i], aLon[i]);
    let arr = cells.get(key);
    if (!arr) { arr = []; cells.set(key, arr); }
    arr.push(i);
    const key2 = cellKey(bLat[i], bLon[i]);
    if (key2 !== key) {
      arr = cells.get(key2);
      if (!arr) { arr = []; cells.set(key2, arr); }
      arr.push(i);
    }
  }

  progress('Úthálózat mentése…');
  return {
    version: 1,
    created: Date.now(),
    name: (Array.isArray(file) ? (file[0] && file[0].name) : file.name) || 'úthálózat',
    szelvenykoves,
    fields: map,
    sampleKeys: Object.keys(sample),
    roads,
    places,
    segPlace: Int32Array.from(segPlace),
    aLat: Float64Array.from(aLat),
    aLon: Float64Array.from(aLon),
    bLat: Float64Array.from(bLat),
    bLon: Float64Array.from(bLon),
    segRoad: Int32Array.from(segRoad),
    segLine: Int32Array.from(segLine),
    segPk: Uint8Array.from(segPk),
    segKm: Float64Array.from(segKm.map((v) => (v == null ? NaN : v))),
    segLen: Float64Array.from(segLen),
    cells,
    count: segRoad.length,
    skipped,
    hasSzelveny: segKm.some((v) => v != null),
  };
}

function firstCoord(g) {
  if (!g) return null;
  if (g.type === 'LineString') return g.coordinates[0];
  if (g.type === 'MultiLineString') return g.coordinates[0] && g.coordinates[0][0];
  if (g.type === 'Point') return g.coordinates;
  return null;
}

const CELL = 0.02;
const cellKey = (lat, lon) => `${Math.round(lat / CELL)}|${Math.round(lon / CELL)}`;

/* ------------------------------------------------------ lekérdezés */

/**
 * Melyik út melyik szelvényénél van ez a pont.
 * @returns {{utszam: string, szelveny: string, meters: number|null, distance: number}|null}
 */
function lookupRoad(net, lat, lon, maxDistance = 120) {
  if (!net || !net.count) return null;
  let best = -1;
  let bestD = Infinity;
  let bestT = 0;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const arr = net.cells.get(cellKey(lat + dy * CELL, lon + dx * CELL));
      if (!arr) continue;
      for (const i of arr) {
        const p = projectToSegment(lat, lon, net.aLat[i], net.aLon[i], net.bLat[i], net.bLon[i]);
        if (p.distance < bestD) { bestD = p.distance; best = i; bestT = p.t; }
      }
    }
  }
  if (best < 0 || bestD > maxDistance) return null;

  const km = net.segKm[best];
  const meters = isFinite(km) ? km + bestT * net.segLen[best] : null;
  return {
    utszam: net.roads[net.segRoad[best]],
    szelveny: formatSzelveny(meters),
    meters,
    // osztott pályás szakaszon melyik pálya (0 = egypályás út)
    palyakod: net.segPk ? net.segPk[best] : 0,
    // a szakaszhoz tartozó település, ha az adat tartalmazza
    telepules: (net.places && net.segPlace && net.places[net.segPlace[best]]) || '',
    distance: Math.round(bestD),
    // a pont rávetítve az útra — ebből lesz az úthoz illesztett útvonal
    lat: net.aLat[best] + (net.bLat[best] - net.aLat[best]) * bestT,
    lon: net.aLon[best] + (net.bLon[best] - net.aLon[best]) * bestT,
    seg: best,
    t: bestT,
  };
}

/* ------------------------------------------- keresés a hálózatban */

/** Egy út adott szelvényének helye — „81” + 27387 m. */
function pointOnRoad(net, road, meters) {
  if (!net || !net.count) return null;
  const ri = utIndexe(net, road);
  if (ri < 0) return null;

  let best = -1;
  let bestDiff = Infinity;
  let bestT = 0;
  for (let i = 0; i < net.segRoad.length; i++) {
    if (net.segRoad[i] !== ri) continue;
    const km = net.segKm[i];
    if (!isFinite(km)) continue;
    const end = km + net.segLen[i];
    if (meters >= km && meters <= end) {
      return along(net, i, (meters - km) / (net.segLen[i] || 1), road, meters);
    }
    const diff = Math.min(Math.abs(meters - km), Math.abs(meters - end));
    if (diff < bestDiff) { bestDiff = diff; best = i; bestT = meters < km ? 0 : 1; }
  }
  if (best < 0) {
    // szelvény nélküli adat: legalább az út elejét megmutatjuk
    const i = net.segRoad.findIndex((r) => r === ri);
    return i < 0 ? null : along(net, i, 0, road, null);
  }
  return along(net, best, bestT, road, meters);
}

function along(net, i, t, road, meters) {
  const tt = Math.max(0, Math.min(1, t));
  return {
    lat: net.aLat[i] + (net.bLat[i] - net.aLat[i]) * tt,
    lon: net.aLon[i] + (net.bLon[i] - net.aLon[i]) * tt,
    cim: `${road}${meters != null ? ' · ' + formatSzelveny(meters) : ''}`,
  };
}

/** Település helye a hálózatból (a hozzá tartozó szakaszok közepe). */
function findPlace(net, name) {
  if (!net || !net.places || !net.places.length) return null;
  const want = String(name).trim().toLowerCase();
  let pi = net.places.findIndex((p) => String(p).trim().toLowerCase() === want);
  if (pi < 0) pi = net.places.findIndex((p) => String(p).trim().toLowerCase().startsWith(want));
  if (pi < 0) return null;

  let sumLat = 0; let sumLon = 0; let n = 0;
  for (let i = 0; i < net.segPlace.length; i++) {
    if (net.segPlace[i] !== pi) continue;
    sumLat += net.aLat[i]; sumLon += net.aLon[i]; n += 1;
  }
  if (!n) return null;
  return { lat: sumLat / n, lon: sumLon / n, cim: net.places[pi], span: 4000 };
}

/* ------------------------------------- útvonalkeresés az úthálózaton */

const NODE = 1e5;      // csomópont-rács: kb. 1 m-re egyező végpontok egyek
const nodeKey = (lat, lon) => `${Math.round(lat * NODE)}|${Math.round(lon * NODE)}`;

/** A megadott téglalapba eső szakaszok (a rácsos index alapján). */
function segmentsInBox(net, minLat, minLon, maxLat, maxLon) {
  const out = new Set();
  const y0 = Math.round(minLat / CELL) - 1;
  const y1 = Math.round(maxLat / CELL) + 1;
  const x0 = Math.round(minLon / CELL) - 1;
  const x1 = Math.round(maxLon / CELL) + 1;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const arr = net.cells.get(`${y}|${x}`);
      if (arr) for (const i of arr) out.add(i);
    }
  }
  return out;
}

/**
 * Útvonal két pont között, az úthálózaton haladva.
 *
 * Csak a két pont környékére épít gráfot (ezért gyors), és Dijkstrával
 * keresi a legrövidebb utat. Ha nem talál összefüggő utat, null-t ad —
 * ilyenkor a hívó egyenes vonalat húz.
 *
 * @returns {Array<{lat:number, lon:number}>|null} a közbülső pontok
 */
function routeBetween(net, from, to, margin = 3000) {
  if (!net || !net.count) return null;
  const degLat = margin / 111320;
  const degLon = margin / (111320 * Math.cos(((from.lat + to.lat) / 2) * DEG) || 1);
  const segs = segmentsInBox(net,
    Math.min(from.lat, to.lat) - degLat, Math.min(from.lon, to.lon) - degLon,
    Math.max(from.lat, to.lat) + degLat, Math.max(from.lon, to.lon) + degLon);
  if (!segs.size) return null;

  // szomszédsági lista a környékbeli szakaszokból
  const adj = new Map();
  const coord = new Map();
  const link = (k, other, len, i) => {
    let arr = adj.get(k);
    if (!arr) { arr = []; adj.set(k, arr); }
    arr.push({ to: other, len, seg: i });
  };
  for (const i of segs) {
    const ka = nodeKey(net.aLat[i], net.aLon[i]);
    const kb = nodeKey(net.bLat[i], net.bLon[i]);
    if (ka === kb) continue;
    coord.set(ka, { lat: net.aLat[i], lon: net.aLon[i] });
    coord.set(kb, { lat: net.bLat[i], lon: net.bLon[i] });
    link(ka, kb, net.segLen[i], i);
    link(kb, ka, net.segLen[i], i);
  }

  const nearestNode = (p) => {
    let best = null;
    let bestD = Infinity;
    for (const [k, c] of coord) {
      const d = metersBetween(p.lat, p.lon, c.lat, c.lon);
      if (d < bestD) { bestD = d; best = k; }
    }
    return bestD < 400 ? best : null;
  };

  const start = nearestNode(from);
  const goal = nearestNode(to);
  if (!start || !goal) return null;
  if (start === goal) return [];

  // Dijkstra — egyszerű, rendezett sorral; a környék kicsi, ez bőven elég
  const dist = new Map([[start, 0]]);
  const prev = new Map();
  const queue = [{ k: start, d: 0 }];
  const done = new Set();
  let found = false;

  while (queue.length) {
    queue.sort((a, b) => a.d - b.d);
    const cur = queue.shift();
    if (done.has(cur.k)) continue;
    done.add(cur.k);
    if (cur.k === goal) { found = true; break; }
    if (done.size > 60000) break;          // ne fusson el a kereséssel
    for (const edge of adj.get(cur.k) || []) {
      const nd = cur.d + edge.len;
      if (nd < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, nd);
        prev.set(edge.to, cur.k);
        queue.push({ k: edge.to, d: nd });
      }
    }
  }
  if (!found) return null;

  const path = [];
  let k = goal;
  while (k && k !== start) {
    const c = coord.get(k);
    if (c) path.push(c);
    k = prev.get(k);
  }
  path.reverse();
  return path;
}

/* ------------------------------- Közút által kijelölt útvonal szelvényekből

A Közút az engedélyben nem térképet ad, hanem szakaszok listáját:

    51    179 -> 159 km
    M44    44 ->  57 km

Ebből a betöltött úthálózat alapján kirajzolható a tényleges nyomvonal:
minden szakaszhoz kikeressük az adott útszám megadott szelvénytartományba
eső darabjait, és sorrendbe fűzzük őket.                                  */

/** Egy sor: „51 179 -> 159 km”. A nyíl sokféle lehet, a „km” elhagyható. */
// A szelvény kétféleképpen jöhet: tizedesként (27,387) vagy a közúton
// szokásos km+m alakban (27+387). Mindkettőt elfogadjuk, a „km” szó a
// szám után is állhat: „813 7+371 km -> 8+89 km”.
const SZELV = '\\d+(?:\\s*\\+\\s*\\d+|[.,]\\d+)?';
const SZAKASZ_MINTA = new RegExp(
  '^\\s*([A-Za-zÁÉÍÓÖŐÚÜŰ0-9][A-Za-z0-9./-]*)\\s+'
  + `(${SZELV})\\s*(?:km)?\\s*(?:->|→|–|—|-|\\.\\.\\.|\\.\\.)\\s*(${SZELV})\\s*(?:km)?\\s*$`, 'i');

// Utcanév vége: „Ipar u.”, „Deák Ferenc utca”, „Rákóczi út”, „Fő tér”.
const UTCA_VEG = /\s(utca|u|út|ut|körút|krt|tér|ter|köz|sor|sugárút|sgt|fasor|sétány|rakpart|dűlő|part|liget)\.?$/i;
// a rövidítések teljes alakja — így az OSM nevével összevethető
const UTCA_ROVID = [
  [/\bu\.?$/i, 'utca'], [/\bkrt\.?$/i, 'körút'], [/\bsgt\.?$/i, 'sugárút'],
  [/\but$/i, 'út'], [/\bter$/i, 'tér'],
];

/** Egy darabból utcanév, ha az — útszámos átvezetésből nem csinálunk utcát. */
function utcaNeve(darab) {
  const s = String(darab || '').trim().replace(/[.,;]+$/, (v) => (v === '.' ? '.' : ''));
  if (!s || !UTCA_VEG.test(s)) return null;
  if (/^\s*(?:\d{1,5}|[Mm]\d{1,2})\b/.test(s)) return null;        // „8139. sz. út”
  if (/\b(?:sz|j)\.?\s*(?:út|ut)\s*$/i.test(s)) return null;       // „... sz. út”
  let nev = s.replace(/\s+/g, ' ');
  for (const [re, teljes] of UTCA_ROVID) {
    if (re.test(nev)) { nev = nev.replace(re, teljes); break; }
  }
  return nev;
}

// Címsorok: az induló és a célállomás is tartalmazhat utcanevet
// („Célállomás: Berettyóújfalu, Kádár vitéz utca”), de az nem átvezetés,
// hanem a szállítás vége — ezeket kihagyjuk.
const ALLOMAS_SOR =
  /^\s*(?:induló|indulási|kiindulási|kezdő|cél|vég|fel\s*-?\s*rakó|le\s*-?\s*rakó|rakodó|feladó|címzett|telephely)\w*\s*(?:állomás|hely|pont|cím)?\s*:/i;

// Az induló és a cél állomás: a név a kettőspont után áll.
const INDULO_SOR = /^\s*(?:induló|indulási|kiindulási|kezdő|fel\s*-?\s*rakó|feladó)\w*\s*(?:állomás|hely|pont|cím)?\s*:\s*(.+)$/i;
const CEL_SOR = /^\s*(?:cél|vég|le\s*-?\s*rakó|címzett)\w*\s*(?:állomás|hely|pont|cím)?\s*:\s*(.+)$/i;

/**
 * Utcás átvezetés sora: „Mór, Ipar u. - Hammerstein u. - Mester u.”
 * @returns {{telepules: string|null, nevek: string[]}|null}
 */
function parseUtcasSor(sor) {
  const s = String(sor || '').trim();
  if (!s || ALLOMAS_SOR.test(s)) return null;
  let telepules = null;
  let maradek = s;
  const v = s.indexOf(',');
  if (v > 0) {
    const elol = s.slice(0, v).trim();
    // a vessző előtti rész akkor település, ha maga nem utcanév
    if (elol && !UTCA_VEG.test(elol) && elol.split(/\s+/).length <= 3 && !/\d/.test(elol)) {
      telepules = elol;
      maradek = s.slice(v + 1);
    }
  }
  const nevek = [];
  for (const d of maradek.split(/\s+[-–—]\s+|\s*,\s*/)) {
    const n = utcaNeve(d);
    if (n && !nevek.includes(n)) nevek.push(n);
  }
  return nevek.length ? { telepules, nevek } : null;
}

/**
 * A kijelölt útvonal szövegének feldolgozása.
 * @returns {{szakaszok: Array, kihagyott: string[], utcasok: Array}}
 */
function parseKijeloltUtvonal(szoveg) {
  const szakaszok = [];
  const kihagyott = [];
  const utcasok = [];
  let indulo = null;                 // „Induló állomás: Hegyeshalom-határ(BE)”
  let cel = null;                    // „Célállomás: Nagylak ap. határ (KI)”
  // A szakaszok közé szövegesen írt átvezetések, pl.
  // „Tata - 8139. sz. út - Komárom” — ezekből az útszám kell, mert ezen az
  // úton megy az összekötés a két szelvényezett szakasz között.
  const ATVEZETO = /(\d{2,5}|[Mm]\d{1,2})\s*\.?\s*(?:sz\.?|j\.?)\s*(?:út|ut)/g;
  let fuggo = [];
  let fuggoUtcak = null;
  for (const nyers of String(szoveg || '').split(/\r?\n/)) {
    const sor = nyers.trim();
    if (!sor) continue;
    const m = SZAKASZ_MINTA.exec(sor);
    if (!m) {
      // az induló és a cél állomás neve: ez az útvonal két vége
      const ind = INDULO_SOR.exec(sor);
      const cl = CEL_SOR.exec(sor);
      let allomas = false;
      if (ind && !indulo) { indulo = ind[1].trim(); allomas = true; }
      if (cl && !cel) { cel = cl[1].trim(); allomas = true; }
      // a felhasznált állomássor nem „kihagyott”
      if (allomas) continue;
      for (const t of sor.matchAll(ATVEZETO)) fuggo.push(t[1]);
      // belterületi átvezetés utcanevekkel: ezt nem hagyjuk ki, külön kezeljük
      const utcas = fuggo.length ? null : parseUtcasSor(sor);
      if (utcas) {
        utcas.sor = sor;
        utcasok.push(utcas);
        fuggoUtcak = fuggoUtcak
          ? { telepules: fuggoUtcak.telepules || utcas.telepules,
            nevek: [...fuggoUtcak.nevek, ...utcas.nevek] }
          : utcas;
      } else {
        kihagyott.push(sor);
      }
      continue;
    }
    szakaszok.push({
      ut: m[1],
      tol: szelvenyMeters(m[2]) / 1000,
      ig: szelvenyMeters(m[3]) / 1000,
      atvezeto: fuggo,
      utcak: fuggoUtcak,
    });
    fuggo = [];
    fuggoUtcak = null;
  }
  // utcasor a lista legvégén: nincs mihez kötni, ezért kihagyottként jelezzük
  if (fuggoUtcak && utcasok.length) kihagyott.push(utcasok[utcasok.length - 1].sor);
  return { szakaszok, kihagyott, utcasok, indulo, cel };
}

/** Egy pontsor hossza méterben. */
function trackLengthOf(pts) {
  let h = 0;
  for (let i = 1; i < pts.length; i++) {
    h += metersBetween(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
  }
  return h;
}

/** Egy úton a ponthoz legközelebbi szelvénykő-szakasz. */
function legkozelebbiSzelvenyen(net, ri, pont) {
  let best = null;
  for (let i = 0; i < net.segRoad.length; i++) {
    if (net.segRoad[i] !== ri) continue;
    const km = net.segKm[i];
    if (!isFinite(km)) continue;
    const p = projectToSegment(pont.lat, pont.lon, net.aLat[i], net.aLon[i], net.bLat[i], net.bLon[i]);
    if (!best || p.distance < best.tav) {
      best = { seg: i, tav: p.distance, km: km + p.t * (net.segLen ? net.segLen[i] : 0) };
    }
  }
  return best;
}

/**
 * Összekötés két szakasz között a megadott (szövegből kiolvasott) átvezető
 * utakon. Ha egyik sem köti össze a két véget, null.
 */
function atvezetoVonal(net, honnan, hova, utszamok, maxTav = 4000) {
  for (const u of utszamok || []) {
    const ri = utIndexe(net, u);
    if (ri < 0) continue;
    const a = legkozelebbiSzelvenyen(net, ri, honnan);
    const b = legkozelebbiSzelvenyen(net, ri, hova);
    if (!a || !b || a.tav > maxTav || b.tav > maxTav) continue;
    const lo = Math.min(a.km, b.km);
    const hi = Math.max(a.km, b.km);
    const arr = [];
    for (let i = 0; i < net.segRoad.length; i++) {
      if (net.segRoad[i] !== ri) continue;
      const km = net.segKm[i];
      if (!isFinite(km) || km < lo || km > hi) continue;
      arr.push(i);
    }
    if (!arr.length) continue;
    arr.sort((x, y) => net.segKm[x] - net.segKm[y]);
    const pts = arr.map((i) => ({ lat: net.aLat[i], lon: net.aLon[i] }));
    const utolso = arr[arr.length - 1];
    pts.push({ lat: net.bLat[utolso], lon: net.bLon[utolso] });
    if (a.km > b.km) pts.reverse();
    return { ut: net.roads[ri], pts };
  }
  return null;
}

/** Egy út vonala két szelvényérték (méter) között, a megadott irányban. */
function szakaszVonalKm(net, ri, kmTol, kmIg) {
  const lo = Math.min(kmTol, kmIg);
  const hi = Math.max(kmTol, kmIg);
  const arr = [];
  for (let i = 0; i < net.segRoad.length; i++) {
    if (net.segRoad[i] !== ri) continue;
    const km = net.segKm[i];
    if (!isFinite(km) || km < lo || km > hi) continue;
    arr.push(i);
  }
  if (!arr.length) return [];
  arr.sort((x, y) => net.segKm[x] - net.segKm[y]);
  const pts = arr.map((i) => ({ lat: net.aLat[i], lon: net.aLon[i] }));
  const utolso = arr[arr.length - 1];
  pts.push({ lat: net.bLat[utolso], lon: net.bLon[utolso] });
  if (kmTol > kmIg) pts.reverse();
  return pts;
}

/**
 * Átvezetés a két szakasz SAJÁT útjain, a csomópontig.
 *
 * A szelvényadatban nincsenek csomópontok: az egyik út a szelvényénél
 * véget ér, a másik máshol kezdődik, és eddig egyenes kötötte össze a
 * kettőt — a térképen ez levágta a kanyart. Itt megkeressük, hol kerül
 * egymáshoz legközelebb a két út, és odáig az utakon megyünk végig.
 *
 * @returns {Array<{lat:number, lon:number}>|null}
 */
const CSOMO_TAV = 400;        // ennél távolabb a két út nem csomópont
const CSOMO_SETA = 2500;      // ennyit megyünk legfeljebb az úton a csomópontig
const CSOMO_HEZAG = 4000;     // ekkora hézagnál már nem csomópontról van szó

function csomopontVonal(net, honnan, hova, utA, utB) {
  const ra = utIndexe(net, utA);
  const rb = utIndexe(net, utB);
  if (ra < 0 || rb < 0 || ra === rb) return null;

  const legvonal = metersBetween(honnan.lat, honnan.lon, hova.lat, hova.lon);
  // Nagy hézagnál nem csomópont hiányzik, hanem egy egész szakasz: ilyenkor
  // a „legközelebbi találkozás” könnyen a fél ország másik végén lenne.
  if (legvonal > CSOMO_HEZAG) return null;

  const aEleje = legkozelebbiSzelvenyen(net, ra, honnan);
  const bVege = legkozelebbiSzelvenyen(net, rb, hova);
  if (!aEleje || !bVege) return null;

  // Csak a két szakaszvég SZELVÉNYE körüli pontok jöhetnek szóba. Enélkül
  // két párhuzamos út (pl. M0 és M5) bárhol „legközelebb kerülhet”, és
  // tízkilométeres kitérő keletkezne.
  const pontok = (ri, km0) => {
    const ki = [];
    for (let i = 0; i < net.segRoad.length; i++) {
      if (net.segRoad[i] !== ri || !isFinite(net.segKm[i])) continue;
      if (Math.abs(net.segKm[i] - km0) > CSOMO_SETA) continue;
      ki.push({ lat: net.aLat[i], lon: net.aLon[i], km: net.segKm[i] });
    }
    return ki;
  };
  const A = pontok(ra, aEleje.km);
  const B = pontok(rb, bVege.km);
  if (!A.length || !B.length) return null;

  let best = null;
  for (const a of A) {
    for (const b of B) {
      const d = metersBetween(a.lat, a.lon, b.lat, b.lon);
      if (!best || d < best.d) best = { d, a, b };
    }
  }
  // csak akkor van értelme, ha a két út tényleg összeér, és közelebb,
  // mint amilyen messze a két szakaszvég van egymástól
  if (!best || best.d > CSOMO_TAV || best.d >= legvonal) return null;

  // A vonalat közvetlenül a szelvényértékekből építjük. (Visszakereséssel
  // nem lehet: a csomópont közelében a másik út kerülhet közelebb, és
  // akkor azt az utat kapnánk vissza.)
  const egyik = szakaszVonalKm(net, ra, aEleje.km, best.a.km);
  const masik = szakaszVonalKm(net, rb, best.b.km, bVege.km);
  const pts = [...egyik, ...masik];
  if (pts.length < 2) return null;
  // józansági próbák: a kerülő nem lehet sokszorosa a légvonalnak, és a
  // végének tényleg a következő szakasz elejénél kell lennie
  if (trackLengthOf(pts) > Math.max(1500, legvonal * 2.5)) return null;
  const veg = pts[pts.length - 1];
  if (metersBetween(veg.lat, veg.lon, hova.lat, hova.lon) > 1200) return null;
  return pts;
}

/**
 * Nyomvonal a szakaszlistából, a betöltött úthálózat alapján.
 *
 * Osztott pályánál (autópálya) ugyanarra a szelvényre két vonal is esik.
 * Ezért vonalanként csoportosítunk, és azt választjuk, amelyik a megadott
 * tartományt a legjobban lefedi — így nem cikcakkozik a két pálya között.
 *
 * @returns {{pts: Array<{lat:number, lon:number}>, reszek: Array, hiany: Array}}
 */
/**
 * Útszámok összehasonlítása. A listában és az adatban eltérhet a kis- és
 * nagybetű, a szóköz, és a „j.”/„sz.” toldalék — ezektől eltekintünk.
 */
const normUtszam = (s) => String(s == null ? '' : s).trim().toLowerCase()
  .replace(/\s*(j\.?|sz\.?)\s*(út|ut)?\s*$/, '')
  .replace(/[\s.]/g, '');

/** Hányadik útszám ez a hálózatban (robusztus egyezéssel)? */
function utIndexe(net, utszam) {
  if (!net || !net.roads) return -1;
  const pontos = net.roads.indexOf(utszam);
  if (pontos >= 0) return pontos;
  const keresett = normUtszam(utszam);
  if (!keresett) return -1;
  return net.roads.findIndex((r) => normUtszam(r) === keresett);
}

/**
 * Két pont közötti vonal a szelvényjelekből — ha mindkettő UGYANARRA az
 * útra esik. Csomópontokat ez nem tud (a szelvénykövek útszámonként külön
 * vonalat adnak), de a gyakori esetre — „kattints a szakasz elejére, majd a
 * végére ugyanazon az úton” — pont ez kell, és hálózat nélkül is megy.
 *
 * @returns {Array<{lat:number, lon:number}>|null} a köztes pontok, vagy null
 */
function utvonalEgyUton(net, a, b, maxTav = 90) {
  if (!net || !net.count) return null;
  const ha = lookupRoad(net, a.lat, a.lon, maxTav);
  const hb = lookupRoad(net, b.lat, b.lon, maxTav);
  if (!ha || !hb || ha.meters == null || hb.meters == null) return null;
  if (normUtszam(ha.utszam) !== normUtszam(hb.utszam)) return null;

  const ri = net.segRoad[ha.seg];
  const lo = Math.min(ha.meters, hb.meters);
  const hi = Math.max(ha.meters, hb.meters);
  if (hi - lo < 30) return null;              // túl közel: nincs mit követni

  // osztott pályánál a két végpont más vonalra eshet: azt a vonalat
  // választjuk, amelyik a tartományt jobban lefedi
  const jeloltek = new Set([
    net.segLine ? net.segLine[ha.seg] : 0,
    net.segLine ? net.segLine[hb.seg] : 0,
  ]);
  let best = null;
  for (const ln of jeloltek) {
    const arr = [];
    for (let i = 0; i < net.segRoad.length; i++) {
      if (net.segRoad[i] !== ri) continue;
      if (net.segLine && net.segLine[i] !== ln) continue;
      const km = net.segKm[i];
      if (!isFinite(km) || km < lo || km > hi) continue;
      arr.push(i);
    }
    if (!best || arr.length > best.length) best = arr;
  }
  if (!best || !best.length) return null;
  best.sort((x, y) => net.segKm[x] - net.segKm[y]);

  // növekvő szelvény szerint: az első pont a kisebb szelvényhez tartozik
  const pts = [];
  for (const i of best) pts.push({ lat: net.aLat[i], lon: net.aLon[i] });
  const utolso = best[best.length - 1];
  pts.push({ lat: net.bLat[utolso], lon: net.bLon[utolso] });
  if (ha.meters > hb.meters) pts.reverse();
  return pts;
}

function utvonalSzelvenyekbol(net, szakaszok) {
  const pts = [];
  const reszek = [];
  const hiany = [];
  if (!net || !net.count) return { pts, reszek, hiany };

  let elozoUt = null;           // az előző szakasz útszáma (a csomóponthoz)
  for (const sz of szakaszok) {
    const ri = utIndexe(net, sz.ut);
    if (ri < 0) {
      hiany.push({ ...sz, ok: 'nincs ilyen útszám a betöltött adatban' });
      continue;
    }
    const lo = Math.min(sz.tol, sz.ig) * 1000;
    const hi = Math.max(sz.tol, sz.ig) * 1000;

    // vonalanként gyűjtjük a tartományba eső szakaszokat
    const vonalak = new Map();
    for (let i = 0; i < net.segRoad.length; i++) {
      if (net.segRoad[i] !== ri) continue;
      const km = net.segKm[i];
      if (!isFinite(km) || km < lo || km > hi) continue;
      const kulcs = net.segLine ? net.segLine[i] : 0;
      let arr = vonalak.get(kulcs);
      if (!arr) { arr = []; vonalak.set(kulcs, arr); }
      arr.push(i);
    }
    if (!vonalak.size) {
      hiany.push({ ...sz, ok: 'erre a szelvénytartományra nincs adat' });
      continue;
    }

    // a legtöbb szakaszt adó vonal nyer (osztott pályánál az egyik oldal)
    let best = null;
    for (const arr of vonalak.values()) if (!best || arr.length > best.length) best = arr;
    best.sort((a, b) => net.segKm[a] - net.segKm[b]);

    const resz = [];
    for (const i of best) resz.push({ lat: net.aLat[i], lon: net.aLon[i] });
    const utolso = best[best.length - 1];
    resz.push({ lat: net.bLat[utolso], lon: net.bLon[utolso] });
    if (sz.tol > sz.ig) resz.reverse();

    let hossz = 0;
    for (let i = 1; i < resz.length; i++) {
      hossz += metersBetween(resz[i - 1].lat, resz[i - 1].lon, resz[i].lat, resz[i].lon);
    }
    // a szakaszok közötti ugrás: a csomópont a két szelvénykő között van,
    // ezért pár száz méter természetes; a nagyobb hézagot jelezzük
    let ugras = pts.length
      ? Math.round(metersBetween(pts[pts.length - 1].lat, pts[pts.length - 1].lon, resz[0].lat, resz[0].lon))
      : 0;

    // Ha a listában szövegesen ott az átvezető út („Tata - 8139. sz. út -
    // Komárom”), azon vezetjük át — különben hosszú egyenes maradna.
    let atvezetve = null;
    if (ugras > 1500 && sz.atvezeto && sz.atvezeto.length) {
      const hid = atvezetoVonal(net, pts[pts.length - 1], resz[0], sz.atvezeto);
      if (hid && hid.pts.length > 1) {
        pts.push(...hid.pts);
        atvezetve = hid.ut;
        ugras = Math.round(metersBetween(
          hid.pts[hid.pts.length - 1].lat, hid.pts[hid.pts.length - 1].lon,
          resz[0].lat, resz[0].lon
        ));
        reszek.push({
          ut: hid.ut, tol: null, ig: null, atvezetes: true,
          pontok: hid.pts.length, hossz: trackLengthOf(hid.pts), ugras: 0,
        });
      }
    }
    // Ha maradt hézag, a két szakasz SAJÁT útjain vezetünk át a csomópontig.
    // Enélkül egy egyenes vágná le a kanyart a térképen.
    let csomopont = false;
    if (!atvezetve && ugras > 250 && pts.length && elozoUt) {
      const vonal = csomopontVonal(net, pts[pts.length - 1], resz[0], elozoUt, sz.ut);
      if (vonal && vonal.length > 1) {
        pts.push(...vonal);
        csomopont = true;
        ugras = Math.round(metersBetween(
          vonal[vonal.length - 1].lat, vonal[vonal.length - 1].lon,
          resz[0].lat, resz[0].lon
        ));
        reszek.push({
          ut: `${elozoUt} → ${sz.ut}`, tol: null, ig: null, atvezetes: true, csomopont: true,
          pontok: vonal.length, hossz: trackLengthOf(vonal), ugras: 0,
        });
      }
    }
    // kezdet: hányadik pontnál kezdődik ez a szakasz a teljes vonalban —
    // ide fűzhető be utólag a belterületi (utcás) átvezetés
    // kert: amekkora szakaszt az engedély kér — ha ennél jóval rövidebb
    // épült meg, az úthálózati adat hiányos ezen az úton
    reszek.push({
      ...sz, pontok: resz.length, hossz, ugras, atvezetve, csomopont,
      kert: Math.round(Math.abs(sz.ig - sz.tol) * 1000),
      kezdet: pts.length,
    });
    pts.push(...resz);
    elozoUt = sz.ut;
  }
  return { pts, reszek, hiany };
}

/* ======================= js/db.js ======================= */

// IndexedDB réteg — bejárások, nyomvonalpontok, elemek (fotó / hang / jegyzet)

const DB_NAME = 'utvonalbejaras';
const DB_VER = 2;

let dbPromise = null;

function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;

      if (!db.objectStoreNames.contains('sessions')) {
        const s = db.createObjectStore('sessions', { keyPath: 'id' });
        s.createIndex('created', 'created');
      }
      if (!db.objectStoreNames.contains('points')) {
        const p = db.createObjectStore('points', { keyPath: 'id', autoIncrement: true });
        p.createIndex('sessionId', 'sessionId');
        p.createIndex('sessionTime', ['sessionId', 't']);
      }
      // az országos úthálózati adat (NAP) feldolgozott változata
      if (!db.objectStoreNames.contains('net')) {
        db.createObjectStore('net');
      }
      if (!db.objectStoreNames.contains('items')) {
        const i = db.createObjectStore('items', { keyPath: 'id' });
        i.createIndex('sessionId', 'sessionId');
        i.createIndex('sessionCreated', ['sessionId', 'created']);
        i.createIndex('type', 'type');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let out;
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
    const names = Array.isArray(stores) ? stores : [stores];
    const handles = names.map((n) => t.objectStore(n));
    Promise.resolve(fn(...handles))
      .then((r) => { out = r; })
      .catch((e) => { try { t.abort(); } catch (_) {} reject(e); });
  });
}

const wrap = (req) => new Promise((res, rej) => {
  req.onsuccess = () => res(req.result);
  req.onerror = () => rej(req.error);
});

/* ---------------------------------------------------------- bejárások */

async function createSession(data = {}) {
  const now = Date.now();
  const session = {
    id: uid(),
    name: data.name || 'Névtelen bejárás',
    created: now,
    updated: now,
    note: data.note || '',
    // túlméretes szerelvény adatai
    vehicle: Object.assign(
      { plate: '', length: '', width: '', height: '', csokkHeight: '', weight: '', axleLoad: '' },
      data.vehicle || {}
    ),
    // összegzett nyomvonal-statisztika (a felvétel alatt frissül)
    stats: { distance: 0, points: 0, startedAt: null, endedAt: null },
  };
  await tx('sessions', 'readwrite', (s) => wrap(s.put(session)));
  return session;
}

async function saveSession(session) {
  session.updated = Date.now();
  await tx('sessions', 'readwrite', (s) => wrap(s.put(session)));
  return session;
}

async function getSession(id) {
  return tx('sessions', 'readonly', (s) => wrap(s.get(id)));
}

async function listSessions() {
  const all = await tx('sessions', 'readonly', (s) => wrap(s.getAll()));
  return all.sort((a, b) => b.created - a.created);
}

async function deleteSession(id) {
  await tx(['sessions', 'points', 'items'], 'readwrite', async (sessions, points, items) => {
    await wrap(sessions.delete(id));
    const pKeys = await wrap(points.index('sessionId').getAllKeys(IDBKeyRange.only(id)));
    for (const k of pKeys) points.delete(k);
    const iKeys = await wrap(items.index('sessionId').getAllKeys(IDBKeyRange.only(id)));
    for (const k of iKeys) items.delete(k);
  });
}

/* ------------------------------------------------------ nyomvonalpont */

async function addPoint(point) {
  return tx('points', 'readwrite', (p) => wrap(p.add(point)));
}

/** Meglévő pontok módosítása (pl. szakasz elvetése). */
async function updatePoints(list) {
  if (!list.length) return;
  return tx('points', 'readwrite', (p) => {
    for (const pt of list) p.put(pt);
  });
}

/** Pontok végleges törlése. */
async function deletePoints(ids) {
  if (!ids.length) return;
  return tx('points', 'readwrite', (p) => {
    for (const id of ids) p.delete(id);
  });
}

async function getPoints(sessionId) {
  const pts = await tx('points', 'readonly', (p) =>
    wrap(p.index('sessionId').getAll(IDBKeyRange.only(sessionId)))
  );
  return pts.sort((a, b) => a.t - b.t);
}

/* -------------------------------------------------------------- elemek */

async function saveItem(item) {
  item.updated = Date.now();
  await tx('items', 'readwrite', (s) => wrap(s.put(item)));
  return item;
}

async function getItem(id) {
  return tx('items', 'readonly', (s) => wrap(s.get(id)));
}

async function getItems(sessionId) {
  const list = await tx('items', 'readonly', (s) =>
    wrap(s.index('sessionId').getAll(IDBKeyRange.only(sessionId)))
  );
  return list.sort((a, b) => a.created - b.created);
}

async function allItems() {
  return tx('items', 'readonly', (s) => wrap(s.getAll()));
}

async function deleteItem(id) {
  await tx('items', 'readwrite', (s) => wrap(s.delete(id)));
}

/* ------------------------------------------------------------ statisztika */

/* ------------------------------------------------- úthálózati adat */

function saveNetwork(index) {
  return tx('net', 'readwrite', (n) => wrap(n.put(index, 'uthalozat')));
}

function getNetwork() {
  return tx('net', 'readonly', (n) => wrap(n.get('uthalozat')));
}

function clearNetwork() {
  return tx('net', 'readwrite', (n) => wrap(n.delete('uthalozat')));
}

async function storageEstimate() {
  if (!navigator.storage || !navigator.storage.estimate) return null;
  try {
    return await navigator.storage.estimate();
  } catch (_) {
    return null;
  }
}

/* ======================= js/orszagos.js ======================= */

// Beépített országos szelvényadat — a felhasználónak nincs vele dolga.
//
// Az alkalmazással együtt érkezik a NAP „szelvényjelek” adatcsomagjából
// készült tömör állomány (adatok/szelvenyjelek.json). Az app első
// indításkor feldolgozza és elteszi a készülékre; onnantól offline megy,
// és minden ponthoz kiírja az útszámot és a km szelvényt.
//
// Az állomány hetente frissül a tárolóban (GitHub Actions), így a
// készüléken lévő is magától megújul — letöltés és feltöltés nélkül.
//
// Forrás: Nemzeti Adathozzáférési Pont (NAP), CC BY 4.0.


const FAJL = () => adatUt('szelvenyjelek.json');

// A feldolgozó változata. Ha itt emelünk, a készüléken lévő adat egyszer
// újraépül — akkor is, ha maga a NAP-állomány nem változott. (2: pályakód
// is bekerül a hálózatba, ebből látszik az osztott pályán, melyik pálya.)
const EPITO = 2;

/** A tömör, oszlopos alakból a feldolgozó által várt pontréteg. */
function geoJsonBol(adat) {
  const features = [];
  for (let i = 0; i < adat.darab; i++) {
    features.push({
      type: 'Feature',
      properties: {
        kszam: adat.utak[adat.ut[i]],
        pkod: adat.pk[i],
        kmjel: adat.km[i],
      },
      geometry: { type: 'Point', coordinates: [adat.lon[i], adat.lat[i]] },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Kell-e telepíteni vagy frissíteni a beépített adatot? */
function frissitendo(meglevo, adat) {
  if (!meglevo) return true;
  // kézzel betöltött állományt nem írunk felül
  if (!meglevo.beepitett) return false;
  if (Number(meglevo.epito || 1) !== EPITO) return true;
  return String(meglevo.beepitettKeszult || '') !== String(adat.keszult || '');
}

/**
 * A beépített adat telepítése, ha kell. Hálózat nélkül csendben kilép —
 * a már eltett adat ilyenkor is megvan.
 *
 * @returns {Promise<{allapot:string, net?:object}>}
 *   allapot: 'telepitve' | 'frissitve' | 'megvolt' | 'sajat' | 'nincs'
 */
async function beepitettAdat(progress = () => {}) {
  // kikapcsolható: aki kizárólag a saját állományával akar dolgozni
  try {
    if (localStorage.getItem('beepitettAdat') === '0') {
      return { allapot: 'kikapcsolva', net: await db.getNetwork().catch(() => null) };
    }
  } catch (_) { /* privát ablakban nincs tárolás — menjen tovább */ }

  let meglevo = null;
  try { meglevo = await db.getNetwork(); } catch (_) { /* nincs még */ }

  let adat = null;
  try {
    // az egyfájlos változatban az adat a lapba van sütve, nincs mit letölteni
    if (globalThis.__UB_SZELVENY) {
      adat = globalThis.__UB_SZELVENY;
    } else {
      const res = await fetch(FAJL(), { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      adat = await res.json();
    }
  } catch (_) {
    // offline vagy hiányzik az állomány — ami megvan, az marad
    return { allapot: meglevo ? 'megvolt' : 'nincs', net: meglevo };
  }

  if (!frissitendo(meglevo, adat)) {
    return { allapot: meglevo && !meglevo.beepitett ? 'sajat' : 'megvolt', net: meglevo };
  }

  progress(meglevo ? 'Országos szelvényadat frissítése…' : 'Országos szelvényadat előkészítése…');
  const net = await buildNetwork(
    { name: 'NAP szelvényjelek', arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(geoJsonBol(adat))).buffer },
    null,
    () => {}
  );
  net.name = `NAP szelvényjelek (${adat.keszult})`;
  net.beepitett = true;
  net.epito = EPITO;
  net.beepitettKeszult = adat.keszult;
  net.forrasSzoveg = adat.forras;
  net.licenc = adat.licenc;
  await db.saveNetwork(net);
  return { allapot: meglevo ? 'frissitve' : 'telepitve', net };
}

/* ======================= js/szakaszadat.js ======================= */

// Szakaszos úthálózati adatok: hidak, korlátozások, burkolat, sávszám,
// belterület, kezelő — a NAP statikus adatcsomagjaiból.
//
// Az állomány (adatok/szakaszadatok.json) az alkalmazással együtt érkezik,
// és a szelvényjelekkel együtt frissül. Geometria nincs benne: a helyet a
// szelvényjel-hálózat adja meg (útszám + pályakód + szelvény méterben),
// ehhez keresünk itt tartományt.
//
// Forrás: Nemzeti Adathozzáférési Pont (NAP), CC BY 4.0.


const SZAKASZ_FAJL = () => adatUt('szakaszadatok.json');

let adat = null;
let betoltes = null;
let utIndex = null;          // útszám (szöveg) → index az `utak` tömbben
const retegIndex = new Map(); // réteg neve → Map(ut → sorszámok)

/** Útszám-egyezés: a NAP néha „4812” , néha „4812 j.” alakban hozza. */
const normUt = (s) => String(s == null ? '' : s).trim().toLowerCase()
  .replace(/\s*j\.?\s*(út)?$/, '').replace(/\s+/g, '');

function indexel() {
  utIndex = new Map();
  adat.utak.forEach((nev, i) => utIndex.set(normUt(nev), i));

  for (const reteg of ['burkolat', 'lakott', 'sav']) {
    const r = adat[reteg];
    const m = new Map();
    if (r && r.ut) {
      for (let i = 0; i < r.ut.length; i++) {
        let arr = m.get(r.ut[i]);
        if (!arr) { arr = []; m.set(r.ut[i], arr); }
        arr.push(i);
      }
    }
    retegIndex.set(reteg, m);
  }
  for (const reteg of ['hidak', 'korlatok']) {
    const r = adat[reteg] || [];
    const m = new Map();
    r.forEach((sor, i) => {
      let arr = m.get(sor.ut);
      if (!arr) { arr = []; m.set(sor.ut, arr); }
      arr.push(i);
    });
    retegIndex.set(reteg, m);
  }
  const u = adat.utAdat || { ut: [] };
  const m = new Map();
  u.ut.forEach((ui, i) => m.set(ui, i));
  retegIndex.set('utAdat', m);
}

/** Betöltés (egyszer). Offline is megy: a fájl a gyorsítótárban van. */
async function szakaszAdat() {
  if (adat) return adat;
  if (betoltes) return betoltes;
  betoltes = (async () => {
    try {
      // az egyfájlos változatban az adat a lapba van sütve
      adat = globalThis.__UB_SZAKASZ || await (await fetch(SZAKASZ_FAJL(), { cache: 'no-cache' })).json();
      indexel();
      return adat;
    } catch (_) {
      adat = null;
      return null;
    } finally {
      betoltes = null;
    }
  })();
  return betoltes;
}

/** Mikor készült az állomány (a forrásmegjelöléshez). */
const szakaszAdatKeszult = () => (adat ? adat.keszult : null);

const utSorszam = (utszam) => (utIndex ? utIndex.get(normUt(utszam)) : undefined);

/** Egy tartományos réteg találata a megadott szelvénynél. */
function tartomanyErtek(reteg, ui, pk, meter) {
  const r = adat[reteg];
  const idx = retegIndex.get(reteg);
  if (!r || !idx) return null;
  const sorok = idx.get(ui);
  if (!sorok) return null;
  let maskPalya = null;
  for (const i of sorok) {
    if (meter < r.k[i] || meter > r.v[i]) continue;
    if (r.pk[i] === pk || r.pk[i] === 0 || pk === 0) return i;
    maskPalya = i;                    // a másik pálya adata jobb, mint a semmi
  }
  return maskPalya;
}

/**
 * Minden, amit erről a pontról tudunk: út neve, kategóriája, kezelője,
 * belterület-e, burkolat, sávszám.
 *
 * @param {string} utszam  pl. „42”
 * @param {number} pk      pályakód (0 = egypályás)
 * @param {number} meter   szelvény méterben
 */
function szakaszInfo(utszam, pk = 0, meter = 0) {
  if (!adat) return null;
  const ui = utSorszam(utszam);
  if (ui === undefined) return null;
  const ki = {};

  const ua = retegIndex.get('utAdat').get(ui);
  if (ua !== undefined) {
    const u = adat.utAdat;
    ki.utNev = adat.utnevek[u.nev[ua]] || '';
    ki.kategoria = adat.kategoriak[u.kat[ua]] || '';
    ki.kezelo = adat.kezelok[u.kez[ua]] || '';
    ki.kezeloVegyes = !!u.vegyes[ua];
  }

  const b = tartomanyErtek('burkolat', ui, pk, meter);
  if (b != null) {
    const sz = adat.burkolat.sz[b];
    if (sz) ki.burkolatSzelesseg = sz / 100;      // cm → m
    ki.burkolatTipus = adat.burkolattipusok[adat.burkolat.t[b]] || '';
  }
  const s = tartomanyErtek('sav', ui, pk, meter);
  if (s != null && adat.sav.n[s]) ki.savszam = adat.sav.n[s];

  const l = tartomanyErtek('lakott', ui, pk, meter);
  if (l != null) ki.belterulet = adat.lakott.a[l] === 1;

  return ki;
}

/** Egy híd adatai megjelenítésre előkészítve. */
function hidKi(h) {
  return {
    utszam: adat.utak[h.ut],
    palyakod: h.pk,
    meter: h.m,
    hidszam: h.sz,
    nev: h.nev,
    fajta: adat.hidnemek[h.nem] || '',
    felettunk: h.f === 1,                     // közút feletti híd: alatta megyünk el
    teherbiras: adat.teherbirasok[h.tb] || '',
    korlatozasok: (h.korl || []).map((k) => ({
      fajta: k.f,
      ertek: k.e,
      nev: adat.korlatnevek[k.n] || '',
    })),
  };
}

/** Hidak egy útszakaszon (szelvénytartományban). */
function hidakSzakaszon(utszam, pk, tol, ig) {
  if (!adat) return [];
  const ui = utSorszam(utszam);
  if (ui === undefined) return [];
  const sorok = retegIndex.get('hidak').get(ui) || [];
  const a = Math.min(tol, ig); const b = Math.max(tol, ig);
  const ki = [];
  for (const i of sorok) {
    const h = adat.hidak[i];
    if (h.m < a - 50 || h.m > b + 50) continue;
    if (pk && h.pk && h.pk !== pk) continue;
    ki.push(hidKi(h));
  }
  return ki;
}

/** Tehergépjármű-korlátozások egy útszakaszon. */
function korlatozasokSzakaszon(utszam, pk, tol, ig) {
  if (!adat) return [];
  const ui = utSorszam(utszam);
  if (ui === undefined) return [];
  const sorok = retegIndex.get('korlatok').get(ui) || [];
  const a = Math.min(tol, ig); const b = Math.max(tol, ig);
  const ki = [];
  for (const i of sorok) {
    const k = adat.korlatok[i];
    if (k.v < a || k.k > b) continue;
    if (pk && k.pk && k.pk !== pk) continue;
    ki.push({
      utszam: adat.utak[k.ut],
      palyakod: k.pk,
      tol: k.k,
      ig: k.v,
      kezelo: adat.kezelok[k.kez] || '',
      korlatozasok: (k.korl || []).map((x) => ({
        fajta: x.f,
        ertek: x.e,
        nev: adat.korlatnevek[x.n] || '',
        kiegeszites: adat.kiegeszitok[x.kieg] || '',
      })),
    });
  }
  return ki;
}

/** „40 t. (sz: 1986)” → 40 */
function teherbirasTonna(szoveg) {
  const m = /(\d+(?:[.,]\d+)?)\s*t/i.exec(String(szoveg || ''));
  return m ? Number(m[1].replace(',', '.')) : null;
}

/* ----------------------------------------------- ütközésvizsgálat */

const szam = (v) => {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(',', '.').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Elfér-e a szerelvény? Végigmegy a megadott útszakaszokon, és kigyűjti,
 * hol ütközik a jármű mérete vagy tömege a hidak és a korlátozások
 * adataival.
 *
 * @param {Array<{utszam:string, palyakod?:number, tol:number, ig:number}>} szakaszok
 * @param {{width?:string|number, height?:string|number, csokkHeight?:string|number,
 *          weight?:string|number, axleLoad?:string|number}} jarmu
 * @returns {{talalatok:Array, ellenorzott:number, hiany:Array<string>}}
 */
function utkozesek(szakaszok, jarmu = {}) {
  const talalatok = [];
  const hiany = [];
  if (!adat) return { talalatok, ellenorzott: 0, hiany: ['Az adat még nem töltődött be.'] };

  const szelesseg = szam(jarmu.width);
  const magassag = szam(jarmu.height);
  const csokk = szam(jarmu.csokkHeight);
  const tomeg = szam(jarmu.weight);
  const tengely = szam(jarmu.axleLoad);
  if (!szelesseg) hiany.push('szélesség');
  if (!magassag) hiany.push('magasság');
  if (!tomeg) hiany.push('össztömeg');
  if (!tengely) hiany.push('tengelyterhelés');

  // a legkisebb magasság, amivel el tud menni (ha van leengedhető rakomány)
  const legkisebbMagassag = csokk && magassag ? Math.min(csokk, magassag) : (magassag || csokk);

  const hozzaad = (t) => {
    // ugyanaz a híd több szakaszon is előjöhet — egyszer soroljuk fel
    const kulcs = [t.utszam, t.meter, t.mi, t.hatar].join('|');
    if (talalatok.some((x) => x.kulcs === kulcs)) return;
    talalatok.push({ ...t, kulcs });
  };

  for (const sz of szakaszok) {
    const pk = sz.palyakod || 0;

    for (const h of hidakSzakaszon(sz.utszam, pk, sz.tol, sz.ig)) {
      const hol = { utszam: h.utszam, meter: h.meter, hely: `${h.utszam} · ${szelvenySzoveg(h.meter)}`,
        nev: h.nev || ('híd ' + h.hidszam), forras: 'híd' };

      // a híd teherbírása (üzemi besorolás)
      // A híd üzemi teherbírása nem kitáblázott tilalom: túlsúlyos
      // szállításnál ilyenkor a közútkezelő egyedi hídvizsgálata dönt.
      // Ezért ez figyelmeztetés, nem „nem fér el”.
      const tb = teherbirasTonna(h.teherbiras);
      if (!h.felettunk && tomeg && tb && tomeg > tb) {
        hozzaad({ ...hol, sulyossag: 'figyelem', mi: 'hidteherbiras', hatar: tb, egyseg: 't',
          mienk: tomeg,
          szoveg: `A híd üzemi teherbírása ${h.teherbiras}, a szerelvény ${tomeg} t — `
            + 'ehhez a közútkezelő egyedi hídvizsgálata kell.' });
      }

      for (const k of h.korlatozasok) {
        if (k.ertek == null) {
          if (k.fajta !== 'sebesseg' && k.fajta !== 'kovetes') {
            hozzaad({ ...hol, sulyossag: 'figyelem', mi: k.nev, hatar: null, egyseg: '',
              mienk: null, szoveg: k.nev });
          }
          continue;
        }
        const vizsgal = (ertek, mi, egyseg) => {
          if (ertek == null) return;
          if (ertek > k.ertek) {
            hozzaad({ ...hol, sulyossag: 'utkozes', mi, hatar: k.ertek, egyseg,
              mienk: ertek, szoveg: `${k.nev}: ${k.ertek} ${egyseg} — a szerelvény ${ertek} ${egyseg}.` });
          } else if (ertek > k.ertek - (egyseg === 'm' ? 0.2 : 1)) {
            hozzaad({ ...hol, sulyossag: 'figyelem', mi, hatar: k.ertek, egyseg,
              mienk: ertek, szoveg: `${k.nev}: ${k.ertek} ${egyseg} — a szerelvény ${ertek} ${egyseg}, épphogy elfér.` });
          }
        };
        if (k.fajta === 'tomeg') vizsgal(tomeg, 'össztömeg', 't');
        else if (k.fajta === 'tengely') vizsgal(tengely, 'tengelyterhelés', 't');
        else if (k.fajta === 'szelesseg') vizsgal(szelesseg, 'szélesség', 'm');
        else if (k.fajta === 'alattMagassag' || k.fajta === 'kapu' || k.fajta === 'magassag') {
          vizsgal(legkisebbMagassag, 'magasság', 'm');
        }
      }
    }

    for (const k of korlatozasokSzakaszon(sz.utszam, pk, sz.tol, sz.ig)) {
      const hol = {
        utszam: k.utszam,
        meter: k.tol,
        hely: `${k.utszam} · ${szelvenySzoveg(k.tol)} – ${szelvenySzoveg(k.ig)}`,
        nev: 'Súlykorlátozott szakasz',
        forras: 'korlátozás',
      };
      for (const x of k.korlatozasok) {
        const kieg = x.kiegeszites ? ` (${x.kiegeszites})` : '';
        if (x.fajta === 'tilalom') {
          hozzaad({ ...hol, sulyossag: 'figyelem', mi: x.nev, hatar: null, egyseg: '', mienk: null,
            szoveg: `${x.nev}${kieg} — engedéllyel vagy célforgalomban járható lehet.` });
          continue;
        }
        if (x.ertek == null) continue;
        const mienk = x.fajta === 'tengely' ? tengely : tomeg;
        const mi = x.fajta === 'tengely' ? 'tengelyterhelés' : 'össztömeg';
        if (mienk && mienk > x.ertek) {
          hozzaad({ ...hol, sulyossag: 'utkozes', mi, hatar: x.ertek, egyseg: 't', mienk,
            szoveg: `${x.nev}: ${x.ertek} t${kieg} — a szerelvény ${mienk} t.` });
        }
      }
    }
  }

  talalatok.sort((a, b) => (a.sulyossag === b.sulyossag ? 0 : a.sulyossag === 'utkozes' ? -1 : 1));
  return { talalatok, ellenorzott: szakaszok.length, hiany };
}

/** 27387 → „27+387” */
function szelvenySzoveg(meter) {
  if (meter == null || !Number.isFinite(meter)) return '';
  const km = Math.floor(meter / 1000);
  const m = Math.round(meter - km * 1000);
  return `${km}+${String(m).padStart(3, '0')}`;
}

/* ======================= js/naviter.js ======================= */

// A Közút saját útvonaltervének (Naviter) beolvasása.
//
// Az engedélyeken 2026 decembere óta QR-kód van „Útvonal” felirattal. A
// kód egy ilyen címet tartalmaz:
//
//   https://naviter.kozut.hu/manual-planning?externalPlanId=7ee6f724-…
//
// A terv geometriáját egy nyilvános végpont adja vissza, bejelentkezés
// nélkül, GeoJSON vonalként:
//
//   GET https://naviter.kozut.hu/api/viewer/plan/{id}
//   → { geometry: { type: "LineString", coordinates: [[lon, lat], …] },
//       distanceInKm: 382.044 }
//
// Ez a KÖZÚT SAJÁT vonala: valódi utakon megy, belterületen is, és nem
// kell a km-szelvényekből visszafejteni. Ahol ez elérhető, ez az irányadó.

const NAVITER_ALAP = 'https://naviter.kozut.hu';
const NAVITER_IDOKORLAT_MS = 20000;

let sajatAlap = null;

/**
 * Saját kiszolgáló beállítása a Közút-tervekhez.
 *
 * Erre akkor van szükség, ha a lapod máshonnan szolgál ki, mint ahonnan a
 * Közút engedi a böngészős lekérdezést: ilyenkor a saját kiszolgálód
 * továbbítja a kérést (a szerverek közt nincs CORS). A modul
 * `<alap>/api/viewer/plan/<azonosító>` alakban kérdez.
 *
 * @param {string|null} cim pl. '/api/kozut'; üres érték visszaállítja
 */
function naviterAlapAllit(cim) {
  sajatAlap = cim ? String(cim).replace(/\/+$/, '') : null;
}

/** Saját kiszolgáló is megadható (a próbák ezt használják). */
function naviterAlap() {
  if (sajatAlap) return sajatAlap;
  try { return localStorage.getItem('naviterUrl') || NAVITER_ALAP; } catch (_) { return NAVITER_ALAP; }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Melyik kiszolgálóhoz fordulhatunk. A QR-kód a Közút éles rendszerére
 * mutat, de előfordul a fejlesztői példány címe is — azt is elfogadjuk.
 * Minden más címre nem megyünk el: a QR-kód bárhová mutathatna.
 */
function engedettHost(host) {
  const h = String(host || '').toLowerCase();
  return /^naviter(\.[a-z0-9-]+)*\.kozut\.hu$/.test(h)
    || /^naviter(\.[a-z0-9-]+)*\.effectivegroup\.hu$/.test(h);
}

/**
 * A terv azonosítója (és ha a szöveg cím volt, a kiszolgálója is) egy
 * beillesztett szövegből. Elfogadja a teljes címet (externalPlanId vagy
 * planningId paraméterrel) és a csupasz azonosítót is.
 * @returns {{id: string, alap: string|null}|null}
 */
function naviterHivatkozas(szoveg) {
  const s = String(szoveg || '').trim();
  if (!s) return null;

  // teljes cím: innen az azonosító ÉS a kiszolgáló is megvan
  const cimEgyez = /https?:\/\/[^\s"'<>]+/i.exec(s);
  if (cimEgyez) {
    try {
      const u = new URL(cimEgyez[0]);
      const p = u.searchParams.get('externalPlanId') || u.searchParams.get('planningId');
      const id = (p && UUID.test(p) ? p : (UUID.exec(u.href) || [])[0]) || null;
      if (id && engedettHost(u.hostname)) return { id, alap: u.origin };
      if (id) return { id, alap: null };        // ismeretlen kiszolgáló: az alapértelmezettel
    } catch (_) { /* nem érvényes cím */ }
  }

  const parosEgyez = /(?:externalPlanId|planningId)=([0-9a-f-]{36})/i.exec(s);
  if (parosEgyez) return { id: parosEgyez[1], alap: null };

  const m = UUID.exec(s);
  if (!m) return null;
  // önálló azonosító: csak ha a szövegben más nincs
  return s.replace(UUID, '').trim() === '' ? { id: m[0], alap: null } : null;
}

/** Csak az azonosító (a régi hívási mód kedvéért). */
function naviterId(szoveg) {
  const h = naviterHivatkozas(szoveg);
  return h ? h.id : null;
}

/**
 * A terv letöltése.
 * @returns {Promise<{pts: Array<{lat:number, lon:number}>, km: number}|{hiba: string}>}
 */
async function naviterTerv(hivatkozas) {
  // elfogad azonosítót és a naviterHivatkozas() eredményét is
  const h = typeof hivatkozas === 'string' ? { id: hivatkozas, alap: null } : (hivatkozas || {});
  const id = h.id;
  if (!id) return { hiba: 'nincs azonosító' };

  // A QR-kódban előfordul a fejlesztői példány címe, ami a nyilvános
  // hálózatról nem érhető el — ilyenkor ugyanazt az azonosítót az éles
  // rendszerben is megnézzük (a terv ott is megvan).
  const alapok = [];
  if (h.alap) alapok.push(h.alap);
  const ales = naviterAlap();
  if (!alapok.includes(ales)) alapok.push(ales);

  let utolsoHiba = 'nem érhető el';
  for (const alap of alapok) {
    const r = await egyTerv(alap, id);
    if (r.pts) return { ...r, id, alap };
    utolsoHiba = r.hiba;
    // 401/403 esetén nincs értelme másik kiszolgálót próbálni
    if (r.vegleges) break;
  }
  return { hiba: utolsoHiba };
}

/** Egy kiszolgáló megkérdezése. */
async function egyTerv(alap, id) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), NAVITER_IDOKORLAT_MS);
  try {
    const res = await fetch(`${alap}/api/viewer/plan/${encodeURIComponent(id)}`, {
      signal: ctrl.signal,
      headers: { accept: 'application/json' },
    });
    if (res.status === 404) return { hiba: 'ezt a tervet nem találja a Közút rendszere' };
    if (res.status === 401 || res.status === 403) {
      return { hiba: 'a terv nem nyilvános (bejelentkezés kellene hozzá)', vegleges: true };
    }
    if (!res.ok) return { hiba: 'HTTP ' + res.status };
    const adat = await res.json();
    const koord = adat && adat.geometry && adat.geometry.coordinates;
    if (!Array.isArray(koord) || koord.length < 2) return { hiba: 'a terv nem tartalmaz útvonalat' };
    const pts = [];
    for (const c of koord) {
      if (!Array.isArray(c) || c.length < 2) continue;
      const lon = Number(c[0]);
      const lat = Number(c[1]);
      if (!isFinite(lat) || !isFinite(lon)) continue;
      // a Naviter [hosszúság, szélesség] sorrendben adja (GeoJSON)
      pts.push({ lat, lon, kozut: true });
    }
    if (pts.length < 2) return { hiba: 'a terv vonala üres' };
    return { pts, km: Number(adat.distanceInKm) || null };
  } catch (e) {
    return { hiba: e && e.name === 'AbortError' ? 'időtúllépés' : 'nem érhető el' };
  } finally {
    clearTimeout(timer);
  }
}

/* ======================= js/qrdekoder.js ======================= */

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
function qrDekodol(kep) {
  try {
    return egyKeprol(kep);
  } catch (_) {
    return null;
  }
}

/* ======================= js/qr.js ======================= */

// QR-kód kiolvasása képből.
//
// Az engedélyen „Útvonal” felirattal QR-kód van, benne a Közút saját
// útvonaltervének címe. Ezt a felhasználónak eddig be kellett gépelnie
// vagy más alkalmazással beolvasnia — itt elég lefotóznia vagy
// kiválasztania a képet.
//
// Ha a böngészőnek van beépített olvasója (BarcodeDetector), azt
// használjuk — ez Androidon a Chrome-ban és a Samsung Internetben van meg.
// Windowson és Linuxon nincs, ezért ott a saját dekóderünk dolgozik
// (js/qrdekoder.js). Így minden gépen és telefonon működik.


/** Van-e a böngészőnek saját, gyors olvasója. */
function beepitett() {
  return typeof globalThis.BarcodeDetector === 'function';
}

const MAX_OLDAL = 1600;        // ennél nagyobb videoképet lekicsinyítünk

/** Rajzolható forrásból ImageData, szükség esetén kisebbítve. */
function kepAdat(forras, maxOldal) {
  const w0 = forras.videoWidth || forras.naturalWidth || forras.width;
  const h0 = forras.videoHeight || forras.naturalHeight || forras.height;
  if (!w0 || !h0) return null;
  const hatar = maxOldal || Infinity;
  const arany = Math.min(1, hatar / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * arany));
  const h = Math.max(1, Math.round(h0 * arany));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(forras, 0, 0, w, h);
  try {
    return ctx.getImageData(0, 0, w, h);
  } catch (_) {
    return null;                 // más eredetről származó kép
  }
}

/**
 * Egy rajzolható forrás (kép, vászon, videó) beolvasása.
 * Előbb a böngésző olvasójával, utána a sajátunkkal.
 * @returns {Promise<string|null>}
 */
async function olvasForrasbol(forras, detector, maxOldal) {
  if (detector) {
    try {
      const talalt = await detector.detect(forras);
      const elso = (talalt || []).find((t) => t && t.rawValue);
      if (elso) return String(elso.rawValue);
    } catch (_) { /* megy tovább a sajátunkkal */ }
  }
  const adat = kepAdat(forras, maxOldal);
  if (!adat) return null;
  return qrDekodol(adat);
}

function ujDetector() {
  if (!beepitett()) return null;
  try {
    return new globalThis.BarcodeDetector({ formats: ['qr_code'] });
  } catch (_) {
    return null;
  }
}

/** A kép betöltése rajzolható alakban. */
async function kepBe(forras) {
  if (typeof createImageBitmap === 'function') return createImageBitmap(forras);
  // régebbi böngésző: <img> elemen át
  const url = URL.createObjectURL(forras);
  try {
    const img = new Image();
    await new Promise((jo, rossz) => {
      img.onload = jo;
      img.onerror = () => rossz(new Error('a képet nem sikerült megnyitni'));
      img.src = url;
    });
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

/** A kép kirajzolása adott nagyítással, és visszaadása vászonként. */
function vasznon(kep, szorzo) {
  const w = Math.round((kep.width || kep.naturalWidth) * szorzo);
  const h = Math.round((kep.height || kep.naturalHeight) * szorzo);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = szorzo < 1;
  ctx.drawImage(kep, 0, 0, w, h);
  return c;
}

/**
 * QR-kód kiolvasása egy képfájlból (fotó vagy képernyőkép).
 * @param {Blob|File} fajl
 * @returns {Promise<{szoveg: string}|{hiba: string}>}
 */
async function qrKepbol(fajl) {
  if (!fajl || !fajl.size) return { hiba: 'nincs kép' };
  let kep;
  try {
    kep = await kepBe(fajl);
  } catch (_) {
    return { hiba: 'a képet nem sikerült megnyitni' };
  }

  const detector = ujDetector();
  // A fotók gyakran elmosódottak vagy nagyon nagyok: több méretben is
  // megpróbáljuk. Az első találat nyer. Az eredeti méret megy elsőként:
  // a saját dekóderünknek az a legjobb.
  for (const szorzo of [1, 2, 0.5, 4]) {
    try {
      const forras = szorzo === 1 ? kep : vasznon(kep, szorzo);
      const sz = await olvasForrasbol(forras, detector);
      if (sz) return { szoveg: sz };
    } catch (_) { /* próbáljuk a következő méretben */ }
  }
  return { hiba: 'nem találtam QR-kódot a képen' };
}

/**
 * QR kiolvasása a vágólapról (beillesztett kép).
 * @param {ClipboardEvent} esemeny
 * @returns {Promise<{szoveg:string}|{hiba:string}|null>} null: nem kép volt
 */
async function qrVagolaprol(esemeny) {
  const adat = esemeny && (esemeny.clipboardData || globalThis.clipboardData);
  if (!adat) return null;
  const elemek = adat.items ? Array.from(adat.items) : [];
  const kepElem = elemek.find((i) => i && i.kind === 'file' && /^image\//.test(i.type || ''));
  if (kepElem) {
    const fajl = kepElem.getAsFile();
    if (fajl) return qrKepbol(fajl);
  }
  // néhány böngésző a files listában adja
  const fajlok = adat.files ? Array.from(adat.files) : [];
  const kep = fajlok.find((f) => /^image\//.test(f.type || ''));
  if (kep) return qrKepbol(kep);
  return null;                       // sima szöveg: nem a mi dolgunk
}

/**
 * Élő kamerakép: a QR-kódot menet közben keressük.
 * Telefonon a hátlapi kamerát kéri, gépen a webkamerát.
 * @returns {Promise<{szoveg:string}|{hiba:string}|null>} null: megszakítva
 */
async function qrKamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return { hiba: 'ez a böngésző nem ad hozzáférést a kamerához' };
  }

  let folyam = null;
  try {
    folyam = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
  } catch (e) {
    const nev = e && e.name;
    return {
      hiba: nev === 'NotAllowedError' ? 'a kamera használata nincs engedélyezve'
        : nev === 'NotFoundError' ? 'nem találtam kamerát'
          : 'a kamera nem indult el',
    };
  }

  const reteg = document.createElement('div');
  reteg.className = 'qr-kamera';
  reteg.innerHTML = '<div class="qr-kep"><video playsinline muted autoplay></video>'
    + '<div class="qr-keret"></div></div>'
    + '<p class="qr-sugo">Tartsa a QR-kódot a keretbe — magától beolvasom.</p>'
    + '<button type="button" class="btn ghost qr-megse">Mégse</button>';
  document.body.appendChild(reteg);
  const video = reteg.querySelector('video');
  video.srcObject = folyam;
  // a lejátszás ígéretét NEM várjuk meg: egyes készülékeken sosem teljesül,
  // és akkor el sem indulna a keresés
  try { const i = video.play(); if (i && i.catch) i.catch(() => {}); } catch (_) {}

  const detector = ujDetector();
  return new Promise((kesz) => {
    let fut = true;
    const vege = (ertek) => {
      if (!fut) return;
      fut = false;
      for (const s of folyam.getTracks()) s.stop();
      reteg.remove();
      document.removeEventListener('keydown', esc);
      kesz(ertek);
    };
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); vege(null); } };
    document.addEventListener('keydown', esc);
    reteg.querySelector('.qr-megse').addEventListener('click', () => vege(null));

    (async () => {
      while (fut) {
        try {
          const sz = await olvasForrasbol(video, detector, MAX_OLDAL);
          if (sz) { vege({ szoveg: sz }); return; }
        } catch (_) { /* a kép még nem áll készen */ }
        await new Promise((r) => setTimeout(r, detector ? 200 : 60));
      }
    })();
  });
}

/**
 * Képválasztó megnyitása (Androidon kamera vagy galéria), és a QR
 * kiolvasása a kiválasztott képből.
 * @returns {Promise<{szoveg: string}|{hiba: string}|null>} null: mégse
 */
function qrValasztassal() {
  return new Promise((kesz) => {
    const be = document.createElement('input');
    be.type = 'file';
    be.accept = 'image/*';
    be.style.position = 'fixed';
    be.style.left = '-9999px';
    let lezart = false;
    const vege = (ertek) => {
      if (lezart) return;
      lezart = true;
      be.remove();
      kesz(ertek);
    };
    let valasztott = false;
    be.addEventListener('change', async () => {
      valasztott = true;
      const fajl = be.files && be.files[0];
      if (!fajl) { vege(null); return; }
      vege(await qrKepbol(fajl));
    });
    document.body.appendChild(be);
    be.click();

    // Ha a felhasználó megszakítja a választást, erről a böngésző nem
    // szól — a visszatérő fókuszból látjuk. A figyelést csak a megnyitás
    // UTÁN kapcsoljuk be, különben maga a gombnyomás zárná le azonnal.
    setTimeout(() => {
      if (lezart) return;
      window.addEventListener('focus', () => {
        setTimeout(() => { if (!valasztott) vege(null); }, 1500);
      }, { once: true });
    }, 1200);
  });
}

/* ======================= js/utvonalterv.js ======================= */

// Útkövetés online útvonaltervezővel — NAP-adat nélkül is.
//
// A NAP úthálózati állománnyal az app offline, a készüléken számol utat.
// Csakhogy azt a fájlt le kell tölteni, be kell tölteni, és eszközönként
// külön. Ha ez nincs meg, a rajzolt vonal egyenes szakaszokból áll.
//
// Ezért van egy második, kényelmesebb út: egy nyilvános útvonaltervező
// (OSRM, OpenStreetMap-adatból). Két pont koordinátáját elküldjük neki, és
// visszaadja a közöttük vezető út vonalát.
//
// FONTOS, és ezért kapcsolható:
//   - a két pont koordinátája elhagyja a készüléket (maga a bejárás, a
//     fotók és minden más nem),
//   - internet kell hozzá,
//   - a szolgáltatás ingyenes, de nem garantált: ha nem válaszol, a vonal
//     egyenes marad, és az app ezt ki is írja,
//   - az útszámot és a km szelvényt NEM tudja — az továbbra is a NAP-adat
//     dolga.
//
// Alapból ki van kapcsolva; a felhasználó kapcsolja be a szerkesztőben.

const ROUTER_ALAP = 'https://router.project-osrm.org';

// a FOSSGIS példánya tartaléknak: a demó kiszolgáló gyakran korlátoz
const ROUTER_TARTALEK = 'https://routing.openstreetmap.de/routed-car';

/** Saját (céges) OSRM-kiszolgáló is megadható — és a tesztek is ezt használják. */
function router() {
  try { return localStorage.getItem('onlineUtUrl') || ROUTER_ALAP; } catch (_) { return ROUTER_ALAP; }
}

/** A sorban próbálandó kiszolgálók: a sajáté/alapé az elsőbbség. */
function routerek() {
  const elso = router();
  return elso === ROUTER_ALAP ? [ROUTER_ALAP, ROUTER_TARTALEK] : [elso];
}
const TIMEOUT_MS = 7000;
const SNAP_TIMEOUT_MS = 3500;   // koppintásnál ennyit érdemes legfeljebb várni
const SZUNET_MS = 120000;       // a néma kiszolgálót ennyi ideig nem kérdezzük újra
const MAX_PAIR_KM = 200;     // ennél távolabbi két pont biztosan félrekoppintás

// Melyik kiszolgáló hallgatott el és meddig pihentetjük. Enélkül MINDEN
// koppintás újra végigvárta volna az összes időkorlátot — így tűnt úgy,
// mintha a rajzolás nem csinálna semmit.
const nemaIg = new Map();
const elerheto = (url) => !(nemaIg.get(url) > Date.now());
const elhallgatott = (url) => nemaIg.set(url, Date.now() + SZUNET_MS);
const megszolalt = (url) => nemaIg.delete(url);

/** Csak próbálkozásra érdemes kiszolgálók. */
function eloRouterek() {
  return routerek().filter(elerheto);
}

function onlineRouting() {
  try { return localStorage.getItem('onlineUt') === '1'; } catch (_) { return false; }
}

function setOnlineRouting(on) {
  try { localStorage.setItem('onlineUt', on ? '1' : '0'); } catch (_) {}
}

/** Lekérés időkorláttal — a szerkesztő nem állhat meg egy lassú válasz miatt. */
async function egyKeres(url, idokorlat = TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), idokorlat);
  try {
    const res = await fetch(url, { signal: ctrl.signal, mode: 'cors' });
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.code === 'Ok' ? data : null;
  } catch (_) {
    return null;              // nincs net, lassú válasz, elutasított kérés
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lekérés az összes ismert tervezővel, sorban: a nyilvános példányok
 * gyakran túlterheltek, ilyenkor a következő még válaszolhat.
 * @param {(alap: string) => string} utvonal az adott kiszolgálóhoz tartozó cím
 */
async function ask(utvonal, idokorlat = TIMEOUT_MS) {
  for (const alap of eloRouterek()) {
    const data = await egyKeres(utvonal(alap), idokorlat);
    if (data) { megszolalt(alap); return data; }
    elhallgatott(alap);
  }
  return null;
}

const coord = (p) => `${Number(p.lon).toFixed(6)},${Number(p.lat).toFixed(6)}`;

const kmBetween = (a, b) => {
  const dLat = (b.lat - a.lat) * 111.32;
  const dLon = (b.lon - a.lon) * 111.32 * Math.cos(((a.lat + b.lat) / 2 * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
};

/**
 * A ponthoz legközelebbi út pontja.
 * @returns {{lat, lon, nev}|null}
 */
async function snapOnline(pt) {
  if (!onlineRouting() || pt == null || pt.lat == null) return null;
  // koppintáskor fut: rövidebb időkorláttal, hogy ne álljon meg a rajzolás
  const data = await ask((alap) => `${alap}/nearest/v1/driving/${coord(pt)}?number=1`,
    SNAP_TIMEOUT_MS);
  const w = data && data.waypoints && data.waypoints[0];
  if (!w || !Array.isArray(w.location)) return null;
  // ha az út messzebb van 120 méternél, ne rángassuk oda a pontot
  if (w.distance != null && w.distance > 120) return null;
  return { lat: w.location[1], lon: w.location[0], nev: w.name || '' };
}

/**
 * A két pont között vezető út vonala.
 * @returns {Array<{lat, lon}>|null} a KÖZBENSŐ pontok (a két végpont nélkül),
 *   vagy null, ha nincs útvonal / nincs válasz.
 */
async function routeOnline(from, to) {
  if (!onlineRouting() || !from || !to) return null;
  if (kmBetween(from, to) > MAX_PAIR_KM) return null;

  const data = await ask((alap) => `${alap}/route/v1/driving/${coord(from)};${coord(to)}`
    + '?overview=full&geometries=geojson&alternatives=false&steps=false');
  const route = data && data.routes && data.routes[0];
  const line = route && route.geometry && route.geometry.coordinates;
  if (!Array.isArray(line) || line.length < 2) return null;

  // A geometria a két végponttal kezdődik és végződik; a hívó maga teszi le
  // a végpontot, ezért csak a közbenső pontok kellenek.
  const mid = line.slice(1, -1)
    .filter((c) => Array.isArray(c) && c.length >= 2)
    .map((c) => ({ lat: c[1], lon: c[0] }));
  return mid;
}

/**
 * Egy durva pontsor ráillesztése a valódi úthálózatra (OSRM „match”).
 *
 * Miért kell: az országos szelvényadatban kilométerenként van egy pont, a
 * köztük lévő vonal egyenes. Egyenes úton ez nem látszik, kanyarban és
 * csomópontnál viszont levágja a kanyart. Az illesztés a megadott pontokra
 * ráhúzza a tényleges útvonalat, így a vonal az utat követi.
 *
 * Ami nem sikerül, az marad az eredeti pontokkal — félig illesztett vonal
 * is jobb, mint a semmi, de a hívó megtudja, mennyi sikerült.
 *
 * @param {Array<{lat:number, lon:number}>} pts
 * @param {(arany:number) => void} [halad] előrehaladás 0..1
 * @returns {Promise<{pts:Array, illesztett:number, osszes:number}|null>}
 */
async function illesztOnline(pts, halad) {
  if (!onlineRouting() || !Array.isArray(pts) || pts.length < 2) return null;
  const DARAB = 90;              // az OSRM egy kérésben 100 pontot enged
  const ki = [];
  let sikeres = 0;
  let adag = 0;
  for (let i = 0; i < pts.length - 1; i += DARAB - 1) {
    const resz = pts.slice(i, i + DARAB);
    if (resz.length < 2) break;
    adag += 1;
    const coords = resz.map(coord).join(';');
    // a szelvénykövek pár tíz méterre is lehetnek az úttengelytől
    const sugarak = resz.map(() => 60).join(';');
    const data = await ask((alap) => `${alap}/match/v1/driving/${coords}`
      + `?overview=full&geometries=geojson&radiuses=${sugarak}&gaps=ignore&tidy=false`);
    const m = data && data.matchings && data.matchings[0];
    const vonal = m && m.geometry && m.geometry.coordinates;
    if (Array.isArray(vonal) && vonal.length > 1) {
      for (const c of vonal) ki.push({ lat: c[1], lon: c[0], illesztett: true });
      sikeres += 1;
    } else {
      // ez az adag nem ment: maradjanak az eredeti pontjai
      for (const q of resz) ki.push({ lat: q.lat, lon: q.lon });
    }
    if (halad) halad(Math.min(1, (i + DARAB) / pts.length));
  }
  if (!ki.length) return null;
  return { pts: ki, illesztett: sikeres, osszes: adag };
}

/* ======================= js/utcak.js ======================= */

// Utcás átvezetés a Közút szakaszlistájából.
//
// Az engedélyben a két szelvényezett szakasz közé néha utcanevek kerülnek:
//
//   81 45 -> 27 km
//   Mór, Ipar u. - Hammerstein u. - Mester u. - Gyár u. - Deák Ferenc u.
//   81 26 -> 2 km
//
// Ezek belterületi utak: a NAP országos szelvényadatában nincsenek benne,
// ezért eddig egyenes maradt a helyükön. Itt a nyílt térképadatból
// (OpenStreetMap) kérjük le a megnevezett utcák vonalát, és a két szakasz
// vége között CSAK ezeken az utcákon keresünk utat. Ha nem áll össze,
// inkább nem rajzolunk semmit — a félrevezető vonalnál jobb a figyelmeztetés.
//
// Hálózat kell hozzá, ezért ugyanaz a kapcsoló vonatkozik rá, mint az
// online útkövetésre: „Online kiegészítés”.

// Több kiszolgáló: a nyilvános Overpass-példányok rendszeresen túlterheltek
// vagy épp karbantartás alatt állnak. Sorban próbáljuk őket, az első
// használható válasz nyer. (Saját példány a beállításban megadható.)
// A kumi.systems példányt a Private.coffee vette át: ugyanaz a kiszolgáló,
// ezért csak egyszer szerepel. A maps.mail.ru tükröt kivettük: a Firefox
// nyomkövetés-védelme eleve blokkolja, és nem szeretnénk oda küldeni a
// bejárás koordinátáit.
const UTCA_OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const IDOKORLAT_MS = 12000;      // ennyi után a kiszolgáló úgyis túlterhelt
const LEPCSO_MS = 2500;          // ennyi várakozás után indul a következő kiszolgáló
const MIN_SUGAR = 3000;          // ekkora körben mindenképpen keresünk
const MAX_SUGAR = 8000;          // ennél nagyobb kört nem kérdezünk le
const KERULO_SZOROZO = 6;        // ennél hosszabb út nem lehet az átvezetés

function overpassUrlak() {
  try {
    const sajat = localStorage.getItem('utadatUrl');
    if (sajat) return [sajat, ...UTCA_OVERPASS.filter((u) => u !== sajat)];
  } catch (_) { /* privát ablak */ }
  return UTCA_OVERPASS.slice();
}

/* ------------------------------------------------------------ nevek */

/** Összehasonlításhoz: kisbetű, egy szóköz, pont nélkül. */
function utcaNorm(s) {
  return String(s || '').toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
}

// az „út” és az „utca” ugyanaz a fajta — az engedély és az OSM gyakran eltér
const UTCA_FAJTA = { utca: 'u', út: 'u', ut: 'u', körút: 'krt', krt: 'krt' };
const fajta = (szo) => UTCA_FAJTA[szo] || szo;

/**
 * Egyezik-e az OSM utcaneve a listában megadottal.
 * „Hammerstein utca” illeszkedik a „Hammerstein Richárd utca” névre is,
 * mert az engedélyben gyakran rövidítve szerepel.
 */
function utcaEgyezik(osmNev, kertNev) {
  const n = utcaNorm(osmNev);
  const k = utcaNorm(kertNev);
  if (!n || !k) return false;
  if (n === k) return true;
  const nw = n.split(' ');
  const kw = k.split(' ');
  if (nw.length < 2 || kw.length < 2) return false;
  if (fajta(nw[nw.length - 1]) !== fajta(kw[kw.length - 1])) return false;
  const nBase = nw.slice(0, -1);
  const kBase = kw.slice(0, -1);
  return kBase.every((w) => nBase.includes(w));
}

/**
 * Overpass névszűrő a kért utcákhoz: a név eleje a megnevezés fajtaszó
 * nélküli része („Deák Ferenc utca” → „Deák Ferenc”), így a kiszolgáló
 * csak ezeket az utakat küldi vissza — pár kilobájtot, nem megabájtokat.
 */
function nevSzuro(nevek) {
  const tagok = [];
  for (const n of nevek) {
    const szavak = utcaNorm(n).split(' ');
    const alap = (szavak.length > 1 ? szavak.slice(0, -1) : szavak).join(' ');
    if (!alap) continue;
    // a reguláris kifejezés különleges jeleit és az idézőjelet semlegesítjük
    const biztos = alap.replace(/[\\^$.*+?()[\]{}|"]/g, '\\$&');
    if (!tagok.includes(biztos)) tagok.push(biztos);
  }
  // kis- és nagybetű mindegy: az OSM nevei nagybetűvel kezdődnek
  return `^(${tagok.join('|')})[ -]`;
}

/* ------------------------------------------------------- geometria */

const UTCA_DEG = Math.PI / 180;

function utcaTav(a, b) {
  const dLat = (b.lat - a.lat) * 110574;
  const dLon = (b.lon - a.lon) * 111320 * Math.cos(((a.lat + b.lat) / 2) * UTCA_DEG);
  return Math.hypot(dLat, dLon);
}

/** Csomópont-kulcs: kb. 1 méteres rácsra kerekítve. */
const csomo = (lat, lon) => `${lat.toFixed(5)},${lon.toFixed(5)}`;

/* ---------------------------------------------------------- lekérés */

/** Egy kiszolgáló megkérdezése. A hiba okát is visszaadjuk, hogy kiírhassuk. */
async function egyKerdes(url, query) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), IDOKORLAT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query),
    });
    if (!res.ok) {
      return { ok: false, miert: res.status === 429 || res.status === 504
        ? 'a szolgáltató túlterhelt' : 'HTTP ' + res.status };
    }
    const data = await res.json();
    if (!data || !Array.isArray(data.elements)) return { ok: false, miert: 'érthetetlen válasz' };
    return { ok: true, data };
  } catch (e) {
    return { ok: false, miert: e && e.name === 'AbortError' ? 'időtúllépés' : 'nem érhető el' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lekérdezés a kiszolgálók sorban próbálásával.
 * @returns {{data?: object, miert?: string}}
 */
// A néma kiszolgálót nem kérdezzük újra azonnal: egy beolvasás két
// lekérést is indít, és nincs értelme mindegyiknél végigvárni az időkorlátot.
const utcaNemaIg = new Map();
const UTCA_SZUNET_MS = 120000;

const hostNev = (url) => { try { return new URL(url).hostname; } catch (_) { return url; } };

/**
 * Lekérdezés lépcsőzetes indítással: az elsőt rögtön elküldjük, és ha pár
 * másodperc alatt nem jön válasz, a következőt is — nem egymás után
 * végigvárva. Az első használható válasz nyer.
 *
 * Egymás utáni próbálgatással négy néma kiszolgáló négyszer húsz
 * másodpercet jelentett; így a leggyorsabb válasz ideje a mérvadó.
 * @returns {{data?: object, miert?: string}}
 */
async function overpassKerdes(query) {
  const urlak = overpassUrlak().filter((u) => !(utcaNemaIg.get(u) > Date.now()));
  const pihenok = overpassUrlak().filter((u) => utcaNemaIg.get(u) > Date.now());
  const okok = pihenok.map((u) => `${hostNev(u)}: az előbb sem válaszolt`);
  if (!urlak.length) return { miert: okok.join('; '), nemProbaltuk: true };

  return new Promise((resolve) => {
    let kesz = false;
    let hatra = urlak.length;
    const idozitok = [];
    const vege = (v) => {
      if (kesz) return;
      kesz = true;
      for (const t of idozitok) clearTimeout(t);
      resolve(v);
    };
    urlak.forEach((url, i) => {
      idozitok.push(setTimeout(async () => {
        if (kesz) return;
        const r = await egyKerdes(url, query);
        if (kesz) return;
        if (r.ok) { utcaNemaIg.delete(url); vege({ data: r.data }); return; }
        utcaNemaIg.set(url, Date.now() + UTCA_SZUNET_MS);
        okok.push(`${hostNev(url)}: ${r.miert}`);
        hatra -= 1;
        if (hatra <= 0) vege({ miert: okok.join('; ') });
      }, i * LEPCSO_MS));
    });
  });
}

/* ------------------------------------------------------------- út */

/** Legrövidebb út a gráfban (Dijkstra, kis gráfra elég egy egyszerű kupac). */
function legrovidebb(elek, start, cel) {
  const tav = new Map([[start, 0]]);
  const elozo = new Map();
  const kesz = new Set();
  // kis halmaz: egyszerű minimumkeresés is elég gyors (pár ezer csomópont)
  const varo = new Set([start]);
  while (varo.size) {
    let n = null;
    for (const v of varo) if (n === null || tav.get(v) < tav.get(n)) n = v;
    varo.delete(n);
    if (n === cel) break;
    kesz.add(n);
    for (const [szomszed, hossz] of (elek.get(n) || [])) {
      if (kesz.has(szomszed)) continue;
      const uj = tav.get(n) + hossz;
      if (!tav.has(szomszed) || uj < tav.get(szomszed)) {
        tav.set(szomszed, uj);
        elozo.set(szomszed, n);
        varo.add(szomszed);
      }
    }
  }
  if (!tav.has(cel)) return null;
  const ut = [cel];
  let n = cel;
  while (elozo.has(n)) { n = elozo.get(n); ut.push(n); }
  ut.reverse();
  return { ut, hossz: tav.get(cel) };
}

/**
 * A megnevezett utcákból álló vonal a két pont között.
 * A válasz feldolgozása külön, hogy hálózat nélkül is próbálható legyen.
 * Siker esetén `pts`-szel tér vissza, különben `hiba`-val — hogy a
 * felhasználó megtudja, miért nem sikerült, és mit tegyen.
 * @returns {{pts?: Array, hossz?: number, utcak?: string[],
 *            hiba?: string, talalt: string[], hianyzo: string[]}}
 */
function utcaVonalbol(data, nevek, honnan, hova) {
  if (!data || !Array.isArray(data.elements)) {
    return { hiba: 'nincs-valasz', talalt: [], hianyzo: nevek.slice() };
  }

  const elek = new Map();
  const pont = new Map();            // csomókulcs → {lat, lon}
  const talaltUtcak = new Set();
  const hozzaad = (a, b, h) => {
    if (!elek.has(a)) elek.set(a, []);
    elek.get(a).push([b, h]);
  };

  for (const el of data.elements) {
    if (el.type !== 'way' || !el.tags || !Array.isArray(el.geometry)) continue;
    const nev = el.tags.name;
    if (!nev) continue;
    const kert = nevek.find((n) => utcaEgyezik(nev, n));
    if (!kert) continue;
    talaltUtcak.add(nev);
    const g = el.geometry;
    for (let i = 1; i < g.length; i++) {
      const a = csomo(g[i - 1].lat, g[i - 1].lon);
      const b = csomo(g[i].lat, g[i].lon);
      if (a === b) continue;
      pont.set(a, { lat: g[i - 1].lat, lon: g[i - 1].lon });
      pont.set(b, { lat: g[i].lat, lon: g[i].lon });
      const h = utcaTav(g[i - 1], g[i]);
      hozzaad(a, b, h);
      // az egyirányúságot szándékosan nem nézzük: a kísérő útvonalát
      // rajzoljuk, nem navigálunk — a táblák a helyszínen döntenek
      hozzaad(b, a, h);
    }
  }
  // melyik kért utcanévhez nem találtunk semmit — ez a leggyakoribb ok
  const talalt = [...talaltUtcak];
  const hianyzo = nevek.filter((n) => !talalt.some((t) => utcaEgyezik(t, n)));
  const alap = { talalt, hianyzo };
  if (!pont.size) return { ...alap, hiba: 'nincs-utca' };

  // a két vége: a szakaszvégekhez legközelebbi csomópont
  const legkozelebbi = (p) => {
    let best = null;
    for (const [kulcs, c] of pont) {
      const t = utcaTav(p, c);
      if (!best || t < best.t) best = { kulcs, t, c };
    }
    return best;
  };
  const a = legkozelebbi(honnan);
  const b = legkozelebbi(hova);
  if (!a || !b || a.kulcs === b.kulcs) return { ...alap, hiba: 'nem-all-ossze' };

  const ut = legrovidebb(elek, a.kulcs, b.kulcs);
  if (!ut) return { ...alap, hiba: 'nem-all-ossze' };

  // józansági próba: az átvezetés nem lehet sokszorosa a légvonalnak
  const legvonal = Math.max(120, utcaTav(honnan, hova));
  if (ut.hossz > legvonal * KERULO_SZOROZO) {
    return { ...alap, hiba: 'tul-hosszu', hossz: Math.round(ut.hossz) };
  }

  return {
    ...alap,
    pts: ut.ut.map((k) => pont.get(k)),
    hossz: Math.round(ut.hossz),
    utcak: talalt,
  };
}

/**
 * Utcás átvezetés lekérése és megrajzolása.
 * @param {{telepules?: string, nevek: string[]}} atvezetes
 * @param {{lat:number, lon:number}} honnan  az előző szakasz vége
 * @param {{lat:number, lon:number}} hova    a következő szakasz eleje
 */
async function utcaVonal(atvezetes, honnan, hova) {
  const nevek = (atvezetes && atvezetes.nevek) || [];
  const ures = { hiba: 'nincs-valasz', talalt: [], hianyzo: nevek.slice() };
  if (!nevek.length) return ures;
  if (!honnan || !hova || honnan.lat == null || hova.lat == null) return ures;

  const kozep = { lat: (honnan.lat + hova.lat) / 2, lon: (honnan.lon + hova.lon) / 2 };
  // A kitérő sokkal hosszabb lehet, mint a két szakaszvég távolsága: Móron
  // az ipari utcák másfél kilométerre vannak a 81-estől, és egy szűk körből
  // épp azok maradtak ki. A névszűrő miatt a nagyobb kör sem drága.
  const sugar = Math.min(MAX_SUGAR, Math.max(MIN_SUGAR, Math.round(utcaTav(honnan, hova) * 3)));
  const hely = `${sugar},${kozep.lat.toFixed(6)},${kozep.lon.toFixed(6)}`;
  const szuro = nevSzuro(nevek);

  // Ha tudjuk a település nevét, elsőként a településen belül keresünk:
  // ez pontosan az a terület, amiről az engedély beszél.
  let valasz = { data: null };
  const telepules = (atvezetes.telepules || '').trim();
  if (telepules) {
    const t = telepules.replace(/["\\]/g, '');
    const r = await overpassKerdes(`[out:json][timeout:15];
area[name="${t}"][boundary=administrative]->.t;
way(area.t)[highway][name~"${szuro}",i];
out geom;`);
    if (r.data && r.data.elements.length) valasz = r;
    else if (r.miert) valasz = r;                 // nem jött válasz: ne kérdezzünk újra
  }

  // Település nélkül (vagy ha az nem adott semmit) a hézag köré rajzolt körben.
  // CSAK a megnevezett utcákat kérjük (névszűrővel): a válasz így pár kilobájt.
  if (!valasz.data || !valasz.data.elements.length) {
    const r = await overpassKerdes(`[out:json][timeout:15];
way(around:${hely})[highway][name~"${szuro}",i];
out geom;`);
    if (r.data || !valasz.miert) valasz = r;
  }

  // Ha a szűrő nem talált semmit (pl. ékezet- vagy névforma-eltérés),
  // egyszer megpróbáljuk a teljes listát is.
  if (valasz.data && !valasz.data.elements.length) {
    const teljes = await overpassKerdes(`[out:json][timeout:15];
way(around:${hely})[highway][name];
out geom;`);
    if (teljes.data) valasz = teljes;
  }

  if (!valasz.data) return { ...ures, miert: valasz.miert };
  return utcaVonalbol(valasz.data, nevek, honnan, hova);
}

/* ======================= js/hatarpont.js ======================= */

// Határátkelők: az ÚVR helynevei és koordinátáik.
//
// Az engedély első és utolsó sora az induló és a cél állomás:
//
//   Induló állomás: Hegyeshalom-határ(BE)
//   Célállomás: Nagylak ap. határ (KI)
//
// Ezek az ÚVR saját helynevei. Az országos szelvényadat nem ismeri őket
// (nincs benne településnév), ezért külön, kis állományban tartjuk a
// koordinátájukat — így internet nélkül is a térképre tehetők, és
// ellenőrizhető, hogy az útvonal tényleg ott kezdődik-e.
//
// Forrás: ÚVR E-Office helykereső (Magyar Közút).


const ALLOMANY = () => adatUt('hataratkelok.json');

let hatarAdat = null;
let hatarToltes = null;

/** Névösszevetéshez: kisbetű, ékezet marad, írásjelek és szóközök nélkül. */
function hatarNorm(s) {
  return String(s || '').toLowerCase()
    .replace(/[().,;:–—-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Csak a lényeg: a „határ”, „ap”, „be”, „ki” szavak nélkül. */
function mag(s) {
  return hatarNorm(s).split(' ')
    .filter((w) => !['határ', 'hatar', 'ap', 'be', 'ki', 'sz', 'út', 'ut', 'oldali',
      'belépő', 'kilépő', 'belepo', 'kilepo'].includes(w))
    .join(' ');
}

/** A (BE) vagy (KI) irány a névből. */
function hatarIrany(nev) {
  const n = hatarNorm(nev);
  if (/\bbe\b/.test(n) || /belépő/.test(String(nev).toLowerCase())) return 'BE';
  if (/\bki\b/.test(n) || /kilépő/.test(String(nev).toLowerCase())) return 'KI';
  return null;
}

/** Az állomány betöltése (egyszer). */
async function hatarPontok() {
  if (hatarAdat) return hatarAdat;
  if (!hatarToltes) {
    hatarToltes = (async () => {
      try {
        if (globalThis.__UB_HATAR) { hatarAdat = globalThis.__UB_HATAR; return hatarAdat; }
        const res = await fetch(ALLOMANY());
        if (!res.ok) return null;
        const j = await res.json();
        hatarAdat = j && Array.isArray(j.pontok) ? j : null;
        return hatarAdat;
      } catch (_) {
        return null;             // offline és nincs gyorsítótárban
      }
    })();
  }
  return hatarToltes;
}

/**
 * Határátkelő keresése név szerint.
 *
 * Elsőként pontos egyezést nézünk, majd a lényegi részt (a „-határ (BE)”
 * toldalékok nélkül) és az irányt. Így a „Hegyeshalom-határ(BE)” és a
 * „Hegyeshalom határ (BE)” is ugyanazt adja.
 *
 * @returns {{nev, telepules, lat, lon, irany, mero}|null}
 */
function hatarKereses(lista, nev) {
  if (!lista || !Array.isArray(lista.pontok) || !nev) return null;
  const n = hatarNorm(nev);
  const pontos = lista.pontok.find((p) => hatarNorm(p.nev) === n);
  if (pontos) return pontos;

  const m = mag(nev);
  if (!m) return null;
  const irany = hatarIrany(nev);
  const jelolt = lista.pontok.filter((p) => mag(p.nev) === m);
  if (jelolt.length) {
    return jelolt.find((p) => !irany || p.irany === irany) || jelolt[0];
  }
  // település szerint (pl. „Hegyeshalom” önmagában)
  const telepules = lista.pontok.filter((p) => hatarNorm(p.telepules) === m);
  if (telepules.length) {
    return telepules.find((p) => !irany || p.irany === irany) || telepules[0];
  }
  return null;
}

/** Határátkelő keresése egy lépésben (betöltéssel együtt). */
async function hatarPont(nev) {
  const lista = await hatarPontok();
  return hatarKereses(lista, nev);
}

/* ------------------------------------------------- mérőállomások */

// A túlsúlyos szerelvénynek itt meg kell állnia, ezért menet közben is
// tudni kell, hol a következő. Ugyanabból a forrásból (ÚVR) valók.
const MERO_ALLOMANY = () => adatUt('meroallomasok.json');
let meroAdat = null;
let meroToltes = null;

/** A mérőállomások listája (egyszer töltjük be). */
async function meroAllomasok() {
  if (meroAdat) return meroAdat;
  if (!meroToltes) {
    meroToltes = (async () => {
      try {
        if (globalThis.__UB_MERO) { meroAdat = globalThis.__UB_MERO; return meroAdat; }
        const res = await fetch(MERO_ALLOMANY());
        if (!res.ok) return null;
        const j = await res.json();
        meroAdat = j && Array.isArray(j.pontok) ? j : null;
        return meroAdat;
      } catch (_) {
        return null;
      }
    })();
  }
  return meroToltes;
}

/** Két pont távolsága méterben (kis távolságra pontos). */
function meroTavolsag(a, b) {
  const dLat = (b.lat - a.lat) * 110574;
  const dLon = (b.lon - a.lon) * 111320 * Math.cos(((a.lat + b.lat) / 2 * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
}

/**
 * Mérőállomások egy pontsor (útvonal) mentén.
 * @param {Array<{lat:number, lon:number}>} pts a vizsgált vonal pontjai
 * @param {number} [maxTav] ennél messzebbi állomás már nem az útvonalon van
 */
async function meroUtvonalon(pts, maxTav = 1500) {
  const lista = await meroAllomasok();
  if (!lista || !Array.isArray(pts) || !pts.length) return [];
  const ki = [];
  for (const m of lista.pontok) {
    let best = Infinity;
    let hol = -1;
    for (let i = 0; i < pts.length; i++) {
      const d = meroTavolsag(m, pts[i]);
      if (d < best) { best = d; hol = i; }
    }
    if (best <= maxTav) ki.push({ ...m, tav: Math.round(best), index: hol });
  }
  // az útvonal sorrendjében, hogy menetirányban olvasható legyen
  ki.sort((a, b) => a.index - b.index);
  return ki;
}

/* ======================= js/vasut.js ======================= */

// Szintbeni vasúti átjárók az útvonalon.
//
// Túlméretes szerelvénnyel az átjáró külön kockázat:
//   • felsővezeték alatt magassági korlát van,
//   • a bukkanón a hosszú, alacsony rakomány felülhet,
//   • elakadás esetén azonnal értesíteni kell a vasutat — a hívható szám
//     a helyszíni táblán van.
//
// Az adat az OpenStreetMapből származik (ODbL), és az alkalmazással
// együtt érkezik, tehát offline is megvan. Közösségi adat: a HELY jó, de
// a biztosítás módja hiányozhat, és a FELSŐVEZETÉK MAGASSÁGA NINCS BENNE.
// A villamosítottság a vasútvonalról jön: azt mondja meg, hogy van
// felsővezeték, nem azt, hogy milyen magasan.


const VASUT_ALLOMANY = () => adatUt('vasutiatjarok.json');

let vasutAdatok = null;
let vasutToltes = null;

/** Az állomány betöltése (egyszer). */
async function vasutAdat() {
  if (vasutAdatok) return vasutAdatok;
  if (vasutToltes) return vasutToltes;
  vasutToltes = (async () => {
    try {
      // az egyfájlos változatban a lapba van sütve
      const nyers = globalThis.__UB_VASUT
        || await (await fetch(VASUT_ALLOMANY(), { cache: 'no-cache' })).json();
      vasutAdatok = nyers && nyers.darab ? nyers : null;
    } catch (_) {
      vasutAdatok = null;
    }
    return vasutAdatok;
  })();
  return vasutToltes;
}

/** Mikori az adat. */
const vasutAdatKeszult = () => (vasutAdatok ? vasutAdatok.keszult : null);

/** Hány átjáró van az adatban. */
const vasutAdatDarab = () => (vasutAdatok ? vasutAdatok.darab : 0);

const vasutSzotarbol = (lista, i) => (i != null && i >= 0 && lista ? lista[i] : null);

/** Egy átjáró olvasható alakban. */
function vasutiAtjaro(i) {
  const d = vasutAdatok;
  const vill = d.vill[i];
  return {
    id: d.id[i],
    lat: d.lat[i],
    lon: d.lon[i],
    nev: d.nev[i] || null,
    utszam: vasutSzotarbol(d.utak, d.ut[i]),
    vonal: vasutSzotarbol(d.vonalak, d.vonal[i]),
    uzemelteto: vasutSzotarbol(d.uzemeltetok, d.uzem[i]),
    sorompo: vasutSzotarbol(d.sorompok, d.sorompo[i]),
    fenyjelzo: !!d.feny[i],
    vagany: d.vagany[i] || null,
    villamos: vill === 1,
    villamosSzoveg: vill === 1 ? 'felsővezeték'
      : vill === 0 ? 'nem villamosított'
        : vill === 2 ? 'egyéb villamosítás' : 'nem ismert',
    feszultseg: d.volt[i] || null,
  };
}

/* ------------------------------------------------------------ mérés */

const VASUT_FOK = Math.PI / 180;

function vasutTav(aLat, aLon, bLat, bLon) {
  const dLat = (bLat - aLat) * VASUT_FOK;
  const dLon = (bLon - aLon) * VASUT_FOK * Math.cos(((aLat + bLat) / 2) * VASUT_FOK);
  return Math.hypot(dLat, dLon) * 6371000;
}

/**
 * Pont és szakasz távolsága méterben. A fok-koordinátákat előbb méterre
 * váltjuk (helyi síkon), különben a hosszúság-különbség túl nagy súlyt
 * kapna — Magyarországon egy fok hosszúság kb. 75 km, egy fok szélesség
 * viszont 111 km.
 */
function vasutSzakaszTav(p, a, b) {
  const k = Math.cos(((a.lat + b.lat) / 2) * VASUT_FOK);
  const px = p.lon * k * 111320; const py = p.lat * 110574;
  const ax = a.lon * k * 111320; const ay = a.lat * 110574;
  const bx = b.lon * k * 111320; const by = b.lat * 110574;
  const vx = bx - ax; const vy = by - ay;
  const h = vx * vx + vy * vy;
  let t = h ? ((px - ax) * vx + (py - ay) * vy) / h : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(ax + vx * t - px, ay + vy * t - py);
}

/**
 * Az útvonal mentén lévő átjárók.
 *
 * @param {Array<{lat:number,lon:number}>} pts a nyomvonal
 * @param {number} [maxTav] ennél messzebbi átjáró már nem a mi utunkon van
 * @returns {Promise<Array>} az átjárók, a vonal eleje felől sorban
 */
async function atjarokUtvonalon(pts, maxTav = 60) {
  const d = await vasutAdat();
  if (!d || !pts || pts.length < 2) return [];

  // durva szűrés a befoglaló téglalappal, hogy ne nézzünk meg mindent
  let latMin = Infinity; let latMax = -Infinity;
  let lonMin = Infinity; let lonMax = -Infinity;
  for (const p of pts) {
    if (p.lat == null) continue;
    if (p.lat < latMin) latMin = p.lat;
    if (p.lat > latMax) latMax = p.lat;
    if (p.lon < lonMin) lonMin = p.lon;
    if (p.lon > lonMax) lonMax = p.lon;
  }
  if (!isFinite(latMin)) return [];
  const rLat = maxTav / 111320;
  const rLon = maxTav / (111320 * Math.cos(((latMin + latMax) / 2) * VASUT_FOK) || 1);
  latMin -= rLat; latMax += rLat; lonMin -= rLon; lonMax += rLon;

  // a lat szerint rendezett tömbben bináris kereséssel szűkítünk
  let lo = 0; let hi = d.darab;
  while (lo < hi) { const m = (lo + hi) >> 1; if (d.lat[m] < latMin) lo = m + 1; else hi = m; }

  const talalt = [];
  for (let i = lo; i < d.darab && d.lat[i] <= latMax; i++) {
    if (d.lon[i] < lonMin || d.lon[i] > lonMax) continue;
    const p = { lat: d.lat[i], lon: d.lon[i] };
    let legkozelebb = Infinity;
    let hol = 0;
    let megtett = 0;
    for (let j = 1; j < pts.length; j++) {
      const a = pts[j - 1]; const b = pts[j];
      if (a.lat == null || b.lat == null) continue;
      const t = vasutSzakaszTav(p, a, b);
      if (t < legkozelebb) { legkozelebb = t; hol = megtett; }
      megtett += vasutTav(a.lat, a.lon, b.lat, b.lon);
      if (legkozelebb <= 1) break;
    }
    if (legkozelebb <= maxTav) {
      talalt.push({ ...vasutiAtjaro(i), tavolsag: Math.round(legkozelebb), utvonalon: Math.round(hol) });
    }
  }
  talalt.sort((a, b) => a.utvonalon - b.utvonalon);
  return talalt;
}

/**
 * Egy ponthoz legközelebbi átjáró.
 * @returns {Promise<object|null>}
 */
async function atjaroPontnal(lat, lon, sugar = 200) {
  const d = await vasutAdat();
  if (!d) return null;
  const rLat = sugar / 111320;
  let lo = 0; let hi = d.darab;
  const latMin = lat - rLat;
  while (lo < hi) { const m = (lo + hi) >> 1; if (d.lat[m] < latMin) lo = m + 1; else hi = m; }
  let best = null;
  for (let i = lo; i < d.darab && d.lat[i] <= lat + rLat; i++) {
    const t = vasutTav(lat, lon, d.lat[i], d.lon[i]);
    if (t <= sugar && (!best || t < best.tavolsag)) best = { ...vasutiAtjaro(i), tavolsag: Math.round(t) };
  }
  return best;
}

/** Egy mondat az átjáróról — listába, jegyzőkönyvbe. */
function atjaroSzoveg(a) {
  if (!a) return '';
  const reszek = [];
  if (a.vonal) reszek.push(`${a.vonal}. vonal`);
  if (a.uzemelteto) reszek.push(a.uzemelteto);
  reszek.push(a.villamosSzoveg);
  if (a.sorompo) reszek.push(a.sorompo);
  else if (a.fenyjelzo) reszek.push('fénysorompó');
  if (a.vagany) reszek.push(`${a.vagany} vágány`);
  return reszek.join(' · ');
}

/* ======================= js/utadat.js ======================= */

// Útszám és km szelvény nyílt térképadatból (OpenStreetMap / Overpass).
//
// A hiteles forrás a Közút NAP-állománya: ha az be van töltve, mindig az
// dönt. Csakhogy amíg nincs, eddig semmi nem derült ki a helyszínről —
// pedig a közút felé az útszám és a szelvény a legfontosabb adat.
//
// Ez a modul ezt pótolja, amennyire nyílt adatból lehet:
//
//   útszám   – az OSM utak `ref` címkéjéből (81, M35, 4808 …). Ez a
//              térképen is ez a szám, tehát ugyanaz, amit a táblán látni.
//   szelvény – a kilométerkövekből (`highway=milestone`, `distance`):
//              a ponthoz legközelebbi két kő közé arányosan beosztva.
//              Ahol nincs kő feltérképezve, ott nem ad értéket — inkább
//              semmit, mint rosszat.
//
// A szelvény így BECSÜLT érték: a jegyzőkönyvben és az adatlapon meg is
// jelöljük, és kézzel bármikor felülírható.
//
// Hálózat kell hozzá, ezért ugyanaz a kapcsoló vonatkozik rá, mint az
// online útkövetésre (utvonalterv.js), és a lekérdezések eredményét
// eltároljuk, hogy egy bejárás ne küldjön ugyanarra a helyre többször.


const OVERPASS_ALAP = 'https://overpass-api.de/api/interpreter';
const OSM_TIMEOUT_MS = 9000;
const UT_TAVOLSAG = 80;      // ennél messzebbi utat nem veszünk a ponthoz
const KO_SUGAR = 7000;       // ekkora körben keresünk kilométerkövet

function osmOverpass() {
  try { return localStorage.getItem('utadatUrl') || OVERPASS_ALAP; } catch (_) { return OVERPASS_ALAP; }
}

/* ----------------------------------------------------------- számítás */

const OSM_DEG = Math.PI / 180;

/** Méter-koordináták egy helyi síkon (pár km-en belül pontos). */
function osmMeters(lat, lon, lat0) {
  const k = Math.cos(lat0 * OSM_DEG);
  return { x: lon * 111320 * k, y: lat * 110574 };
}

/** Pont és szakasz távolsága méterben, és a vetítés aránya a szakaszon. */
function osmToSegment(p, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  let t = len2 ? ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const dx = a.x + vx * t - p.x, dy = a.y + vy * t - p.y;
  return { distance: Math.hypot(dx, dy), t };
}

/* --------------------------------------------------------- lekérdezés */

async function osmAsk(query) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), OSM_TIMEOUT_MS);
  try {
    const res = await fetch(osmOverpass(), {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data && Array.isArray(data.elements) ? data : null;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ugyanarra a környékre ne kérdezzünk újra: kb. 100 méteres rácsra kerekítve
const osmCache = new Map();
const osmCellKey = (lat, lon) => `${lat.toFixed(3)}|${lon.toFixed(3)}`;

/**
 * Útszám és (ha van kilométerkő) szelvény egy ponthoz.
 * @returns {{utszam, szelveny, meters, telepules, tavolsag, becsult}|null}
 */
async function lookupOsm(lat, lon) {
  if (lat == null || lon == null) return null;
  const key = osmCellKey(lat, lon);
  if (osmCache.has(key)) return osmCache.get(key);

  const q = `[out:json][timeout:25];
(
  way(around:${UT_TAVOLSAG},${lat},${lon})[highway][ref];
  node(around:${KO_SUGAR},${lat},${lon})[highway=milestone];
);
out geom;`;

  const data = await osmAsk(q);
  if (!data) return null;                 // nincs net / nem válaszolt: ne tároljuk

  const result = parseOsm(data, lat, lon);
  osmCache.set(key, result);
  return result;
}

/** A válasz feldolgozása — külön, hogy tesztelhető legyen. */
function parseOsm(data, lat, lon) {
  const lat0 = lat;
  const p = osmMeters(lat, lon, lat0);

  // 1. a ponthoz legközelebbi út, aminek van útszáma
  let best = null;
  for (const el of data.elements) {
    if (el.type !== 'way' || !el.tags || !el.tags.ref || !Array.isArray(el.geometry)) continue;
    const g = el.geometry.map((c) => osmMeters(c.lat, c.lon, lat0));
    for (let i = 1; i < g.length; i++) {
      const s = osmToSegment(p, g[i - 1], g[i]);
      if (!best || s.distance < best.distance) {
        best = { distance: s.distance, ref: String(el.tags.ref).trim(), tags: el.tags };
      }
    }
  }
  if (!best) return null;

  // Az OSM több útszámot is írhat egy útra („4808;4817”) — az elsőt vesszük,
  // de a többit is megtartjuk, hogy a felhasználó lássa.
  const refs = best.ref.split(';').map((r) => r.trim()).filter(Boolean);
  const utszam = refs[0] || '';

  // 2. kilométerkövek ugyanazon az útszámon
  const kovek = [];
  for (const el of data.elements) {
    if (el.type !== 'node' || !el.tags) continue;
    const d = el.tags.distance != null ? el.tags.distance : el.tags.kms;
    const km = szamKm(d);
    if (km == null) continue;
    const koRef = (el.tags.ref || el.tags['ref:road'] || '').split(';').map((r) => r.trim());
    if (utszam && koRef.length && koRef[0] && !koRef.includes(utszam)) continue;
    kovek.push({ km, ...osmMeters(el.lat, el.lon, lat0) });
  }

  let szelvenyM = null;
  if (kovek.length >= 2) {
    kovek.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    const [m1, m2] = kovek;
    const vx = m2.x - m1.x, vy = m2.y - m1.y;
    const len2 = vx * vx + vy * vy;
    if (len2 > 1 && m1.km !== m2.km) {
      const t = ((p.x - m1.x) * vx + (p.y - m1.y) * vy) / len2;
      szelvenyM = (m1.km + t * (m2.km - m1.km)) * 1000;
    }
  } else if (kovek.length === 1) {
    // egyetlen kő: a tőle mért távolsággal becsülünk (irány nélkül, ezért
    // csak akkor, ha egészen közel van)
    const k = kovek[0];
    const d = Math.hypot(k.x - p.x, k.y - p.y);
    if (d < 1200) szelvenyM = k.km * 1000 + d;
  }

  return {
    utszam,
    tovabbiUtszamok: refs.slice(1),
    szelveny: szelvenyM == null ? '' : formatSzelveny(szelvenyM),
    meters: szelvenyM,
    telepules: '',
    tavolsag: Math.round(best.distance),
    nev: best.tags.name || '',
    // honnan jön, és hogy a szelvény csak becslés
    forras: 'osm',
    becsult: szelvenyM != null,
  };
}

/** „27”, „27.4”, „27+387”, „27,4 km” → kilométerben kifejezett szám. */
function szamKm(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const s = String(v).trim().toLowerCase().replace(/\s+/g, '').replace(/km$/, '');
  let m = /^(\d+)\+(\d+)$/.exec(s);
  if (m) return Number(m[1]) + Number(m[2]) / 1000;
  const n = Number(s.replace(',', '.'));
  return isFinite(n) ? n : null;
}

/* ======================= js/utvonalmag.js ======================= */

// Útvonaltervező mag — felület nélkül.
//
// Ez a modul mindazt tudja, ami egy túlméretes szállítmány útvonalának
// összerakásához kell, de SEMMIT nem tud a képernyőről: nincs benne gomb,
// párbeszéd, térkép. Így más alkalmazás is használhatja anélkül, hogy
// bármit újra kellene építenie.
//
// Mit ad:
//   • a Közút engedélyén lévő QR-kód kiolvasása (kép, vágólap, kamera),
//   • a QR mögötti Közút-terv letöltése (Naviter) — valódi úton, méterre,
//   • a szelvénylistából („51 179 -> 159 km”) vonal a NAP országos
//     szelvényadatából, csomóponti és belterületi átvezetéssel,
//   • bármely ponthoz az útszám és a km szelvény,
//   • hidak, teherbírás, magasság- és súlykorlátozások az útvonalon,
//   • határátkelők és mérőállomások,
//   • nyomvonal ráillesztése a valódi úthálózatra.
//
// Használat:
//
//   import { utvonalMag } from './utvonalmag.js';
//   const mag = await utvonalMag();                   // beépített NAP adat
//   const terv = await mag.qrKepbol(fajl);            // QR → Közút terve
//   const epitett = await mag.szelvenyekbol(szoveg);  // szakaszlista → vonal
//   const hol = await mag.utszamPonthoz(47.37, 18.19);
//
// Adatforrás: Nemzeti Adathozzáférési Pont (NAP), CC BY 4.0. A
// forrásmegjelölés kötelező — lásd `mag.forras()`.


/* --------------------------------------------------------------- mérés */

const FOK = Math.PI / 180;

/** Két pont távolsága méterben. */
function tavolsag(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return 0;
  const dLat = (b.lat - a.lat) * FOK;
  const dLon = (b.lon - a.lon) * FOK;
  const kLat = 6371000;
  const x = dLon * Math.cos(((a.lat + b.lat) / 2) * FOK);
  return Math.hypot(dLat, x) * kLat;
}

/** Egy vonal hossza méterben. */
function vonalHossz(pts) {
  let s = 0;
  for (let i = 1; i < (pts || []).length; i++) s += tavolsag(pts[i - 1], pts[i]);
  return s;
}

/** Ritkítás: legalább `lepes` méterenként egy pont (a két vég mindig marad). */
function magMintavetel(pts, lepes = 40) {
  const ki = [];
  let gyult = lepes;
  for (let i = 0; i < pts.length; i++) {
    if (i === 0 || i === pts.length - 1) { ki.push(pts[i]); gyult = 0; continue; }
    gyult += tavolsag(pts[i - 1], pts[i]);
    if (gyult >= lepes) { ki.push(pts[i]); gyult = 0; }
  }
  return ki;
}

/* ===================================================================
   A mag
   =================================================================== */

/**
 * @typedef {object} MagBeallitas
 * @property {boolean} [online] Szabad-e hálózatot használni az olyan
 *   kiegészítésekhez, amik nincsenek a beépített adatban (belterületi
 *   utcasor, csomóponti átvezetés, útra illesztés). Alapban: igen.
 * @property {(uzenet: string) => void} [naplo] Hosszabb lépésekről szól.
 * @property {boolean} [sajatHalozat] Ha igaz, nem tölti be a beépített
 *   országos adatot — a `halozatBetoltes()`-sel adható meg saját állomány.
 * @property {object} [halozat] Már betöltött úthálózat átvétele (így nem
 *   lesz belőle két példány a memóriában).
 * @property {string} [kozutAlap] Saját továbbító a Közút-tervekhez
 *   (pl. '/api/kozut'), ha a böngészős lekérdezést a Közút nem engedi a
 *   te lapodról.
 */

/**
 * Az útvonaltervező mag elindítása.
 * @param {MagBeallitas} [beallitas]
 */
async function utvonalMag(beallitas = {}) {
  const {
    online = true, naplo = () => {}, sajatHalozat = false, halozat: kapott = null,
    kozutAlap = null,
  } = beallitas;
  // Ha a Közút nem engedi a böngészőből a te lapodról a lekérdezést, a
  // saját kiszolgálód továbbíthatja — itt adható meg az ő címe.
  if (kozutAlap) naviterAlapAllit(kozutAlap);
  let halozat = kapott;
  let onlineBe = online;

  if (!halozat && !sajatHalozat) {
    const res = await beepitettAdat(naplo);
    halozat = (res && res.net) || null;
  } else if (!halozat) {
    halozat = await db.getNetwork().catch(() => null);
  }
  // a szakaszadat (hidak, korlátozások) és a vasúti átjárók a háttérben töltődnek
  const szakaszKesz = szakaszAdat().catch(() => null);
  const vasutKesz = vasutAdat().catch(() => null);

  const kellOnline = () => onlineBe;

  /** A két vég neve (ÚVR állomásnév), ha határátkelőre esik. */
  async function hatarNeve(pont) {
    if (!pont || pont.lat == null) return null;
    const lista = await hatarPontok();
    if (!lista) return null;
    let best = null;
    for (const h of lista.pontok) {
      const t = tavolsag({ lat: h.lat, lon: h.lon }, pont);
      if (!best || t < best.t) best = { t, h };
    }
    return best && best.t < 1000 ? best.h.nev : null;
  }

  /** A vonal kiegészítése az induló és a cél állomásig. */
  async function allomasokRa(alap, indulo, cel) {
    const ki = [];
    if (!alap.pts.length) return ki;
    const vegek = [
      { fajta: 'indulo', nev: indulo, pont: alap.pts[0] },
      { fajta: 'cel', nev: cel, pont: alap.pts[alap.pts.length - 1] },
    ];
    for (const v of vegek) {
      if (!v.nev) continue;
      const hp = await hatarPont(v.nev);
      if (!hp) { ki.push({ ...v, ismeretlen: true }); continue; }
      const tav = Math.round(tavolsag({ lat: hp.lat, lon: hp.lon }, v.pont));
      const jel = {
        fajta: v.fajta, nev: v.nev, cim: hp.nev,
        lat: hp.lat, lon: hp.lon, tav, mero: !!hp.mero,
      };
      if (tav > 300) {
        let szakasz = null;
        if (kellOnline()) {
          const terv = v.fajta === 'indulo'
            ? await routeOnline({ lat: hp.lat, lon: hp.lon }, v.pont)
            : await routeOnline(v.pont, { lat: hp.lat, lon: hp.lon });
          if (terv && terv.length) szakasz = terv;
        }
        const vonal = v.fajta === 'indulo'
          ? [{ lat: hp.lat, lon: hp.lon }, ...(szakasz || [])]
          : [...(szakasz || []), { lat: hp.lat, lon: hp.lon }];
        if (v.fajta === 'indulo') alap.pts.unshift(...vonal);
        else alap.pts.push(...vonal);
        jel.hozzaadva = Math.round(vonalHossz(v.fajta === 'indulo'
          ? [...vonal, v.pont] : [v.pont, ...vonal]));
        jel.uton = !!szakasz;
      }
      ki.push(jel);
    }
    return ki;
  }

  const mag = {
    /* --------------------------------------------------- állapot */

    /** Van-e betöltött úthálózati adat. */
    keszen: () => !!halozat,

    /** Mi van betöltve. */
    halozatInfo() {
      if (!halozat) return null;
      return {
        nev: halozat.name || 'úthálózat',
        utak: halozat.roads ? halozat.roads.length : 0,
        szakaszok: halozat.count || 0,
        szelvenyes: !!halozat.hasSzelveny,
        beepitett: !!halozat.beepitett,
        keszult: halozat.beepitettKeszult || null,
        pelda: (halozat.roads || []).slice(0, 8),
      };
    },

    /** A hidak és korlátozások adatának dátuma. */
    async szakaszAdatInfo() {
      await szakaszKesz;
      return { keszult: szakaszAdatKeszult() };
    },

    /** Kötelező forrásmegjelölés (CC BY 4.0). */
    forras: () => (halozat && halozat.forrasSzoveg) || NAP_FORRAS,

    /** Szabad-e hálózatot használni a kiegészítésekhez. */
    online: {
      be: () => onlineBe,
      allit: (ertek) => { onlineBe = !!ertek; },
    },

    /**
     * Kívülről kapott úthálózat átvétele. Akkor kell, ha a befoglaló
     * alkalmazás maga kezeli a betöltést — így nem lesz két példány
     * ugyanabból a sok megabájtos adatból.
     */
    halozatAtvetel(net) { halozat = net || null; return mag.halozatInfo(); },

    /** Saját úthálózati állomány betöltése (GeoJSON vagy shapefile). */
    async halozatBetoltes(fajl, mezok = null, halad = () => {}) {
      halozat = await buildNetwork(fajl, mezok, halad);
      await db.saveNetwork(halozat);
      return mag.halozatInfo();
    },

    /* ------------------------------------------------------- QR-kód */

    /** QR kiolvasása képfájlból (fotó, képernyőkép). */
    qrKepbol,
    /** QR kiolvasása beillesztett képből (`paste` esemény). */
    qrVagolaprol,
    /** Élő kamerás QR-olvasó (felületet nyit, Esc/Mégse zárja). */
    qrKamera,
    /** Képválasztó megnyitása, és QR a választott képből. */
    qrValasztassal,

    /** A szövegben lévő Közút-hivatkozás (QR tartalma vagy link). */
    kozutHivatkozas: naviterHivatkozas,

    /* ------------------------------------------- a Közút saját terve */

    /**
     * A Közút által kijelölt útvonal letöltése a QR-kód mögül.
     * @param {string} linkVagyId a QR tartalma, a link, vagy a terv azonosítója
     * @returns {Promise<{pts: Array<{lat:number,lon:number}>, km: number}
     *   | {hiba: string} | null>} null: a szöveg nem Közút-hivatkozás
     */
    async kozutTerv(linkVagyId) {
      const h = naviterHivatkozas(linkVagyId);
      if (!h) return null;
      const terv = await naviterTerv(h);
      if (!terv || !terv.pts || terv.pts.length < 2) {
        return { hiba: (terv && terv.hiba) || 'a terv nem tölthető le' };
      }
      return {
        pts: terv.pts,
        km: terv.km != null ? terv.km : Math.round(vonalHossz(terv.pts) / 100) / 10,
        id: terv.id,
        forras: 'kozut',
      };
    },

    /** Egy lépésben: képfájlból QR, és abból a Közút terve. */
    async kozutTervKeprol(fajl) {
      const q = await qrKepbol(fajl);
      if (!q || q.hiba) return { hiba: (q && q.hiba) || 'nem sikerült beolvasni' };
      const terv = await mag.kozutTerv(q.szoveg);
      if (!terv) return { hiba: 'a QR-kód nem a Közút útvonalára mutat', szoveg: q.szoveg };
      if (terv.hiba) return { ...terv, szoveg: q.szoveg };
      return { ...terv, szoveg: q.szoveg };
    },

    /* --------------------------------- szelvénylistából vonal (NAP) */

    /** Csak a szöveg feldolgozása, rajzolás nélkül. */
    szelvenyekParsolas: parseKijeloltUtvonal,

    /**
     * Az engedély szakaszlistájából („51 179 -> 159 km” sorok) útvonal.
     * Ugyanaz a logika, amit az Útvonalbejárás használ: csomóponti
     * átvezetés, belterületi utcasor, az induló és a cél állomásig
     * kiegészítés.
     */
    async szelvenyekbol(szoveg) {
      if (!halozat) return null;
      const { szakaszok, kihagyott, indulo, cel } = parseKijeloltUtvonal(szoveg);
      if (!szakaszok.length) {
        return { pts: [], reszek: [], hiany: [], szakaszok, kihagyott, utcasok: [], indulo, cel };
      }
      const alap = utvonalSzelvenyekbol(halozat, szakaszok);

      // belterületi átvezetés utcanevekkel
      const utcasok = [];
      for (let i = alap.reszek.length - 1; i >= 0; i--) {
        const r = alap.reszek[i];
        if (!r.utcak || !r.kezdet) continue;
        const honnan = alap.pts[r.kezdet - 1];
        const hova = alap.pts[r.kezdet];
        const jelentes = {
          telepules: r.utcak.telepules, nevek: r.utcak.nevek, ut: r.ut,
          hol: honnan, hova, megrajzolva: false, hossz: 0, talalt: [],
        };
        if (kellOnline() && honnan && hova) {
          try {
            const vonal = await utcaVonal(r.utcak, honnan, hova);
            if (vonal && vonal.pts && vonal.pts.length > 1) {
              alap.pts.splice(r.kezdet, 0, ...vonal.pts);
              jelentes.megrajzolva = true;
              jelentes.hossz = vonal.hossz;
              jelentes.talalt = vonal.utcak;
            } else if (vonal) {
              jelentes.oka = vonal.hiba;
              jelentes.miert = vonal.miert || '';
              jelentes.talalt = vonal.talalt || [];
              jelentes.hianyzo = vonal.hianyzo || [];
              const terv = await routeOnline(honnan, hova);
              if (terv && terv.length) {
                alap.pts.splice(r.kezdet, 0, ...terv);
                jelentes.tervezett = true;
                jelentes.hossz = Math.round(vonalHossz([honnan, ...terv, hova]));
              }
            }
          } catch (_) { jelentes.oka = 'nincs-valasz'; }
        }
        utcasok.push(jelentes);
      }
      utcasok.reverse();

      // a szakaszok közti hézagok valódi úton
      let onlineKitoltes = 0;
      if (kellOnline() && alap.pts.length > 1) {
        const ki = [alap.pts[0]];
        for (let i = 1; i < alap.pts.length; i++) {
          const elozo = alap.pts[i - 1];
          const most = alap.pts[i];
          if (vonalHossz([elozo, most]) > 2000) {
            try {
              const mid = await routeOnline(elozo, most);
              if (mid && mid.length) { ki.push(...mid); onlineKitoltes += 1; }
            } catch (_) { /* marad az egyenes */ }
          }
          ki.push(most);
        }
        alap.pts = ki;
      }

      const vegpontok = await allomasokRa(alap, indulo, cel);
      return {
        ...alap, onlineKitoltes, szakaszok, kihagyott, indulo, cel, vegpontok,
        utcasok, online: kellOnline(),
        km: Math.round(vonalHossz(alap.pts) / 100) / 10,
      };
    },

    /* ----------------------------------------- pont → útszám, szelvény */

    /**
     * Útszám és km szelvény egy koordinátához a NAP adatból.
     * @returns {{utszam:string, szelveny:string, meters:number,
     *   telepules:string, tavolsag:number}|null}
     */
    utszamPonthoz(lat, lon, sugar = 150) {
      if (!halozat) return null;
      return lookupRoad(halozat, lat, lon, sugar);
    },

    /** A legközelebbi út pontja (online tartalékkal). */
    async utraIllesztPont(pont) {
      if (halozat) {
        const hit = lookupRoad(halozat, pont.lat, pont.lon, 80);
        if (hit) return hit;
      }
      return kellOnline() ? snapOnline(pont) : null;
    },

    /** Két pont közötti útvonal a hálózatból, online tartalékkal. */
    async utvonal(a, b) {
      if (halozat && !halozat.szelvenykoves) {
        const sajat = await routeBetween(halozat, a, b);
        if (sajat && sajat.length) return sajat;
      }
      if (halozat && halozat.szelvenykoves) {
        const egyUton = utvonalEgyUton(halozat, a, b);
        if (egyUton && egyUton.length > 1) return egyUton;
      }
      return kellOnline() ? routeOnline(a, b) : null;
    },

    /** Durva vonal ráillesztése a valódi úthálózatra (OSRM map matching). */
    async utraIllesztes(pts, halad = () => {}) {
      if (!kellOnline()) return null;
      return illesztOnline(pts, halad);
    },

    /** Helynév keresése a betöltött hálózatban. */
    helyKereses: (szoveg) => (halozat ? findPlace(halozat, szoveg) : null),

    /* --------------------------------- hidak, korlátozások, akadályok */

    /**
     * A nyomvonalból útszakaszok (útszám + szelvénytartomány). Erre
     * épül az akadályellenőrzés, és ezt kéri a Közút is a kérelemben.
     * @param {Array<{lat:number,lon:number}>} pts
     * @returns {Array<{utszam:string, palyakod:number, tol:number, ig:number}>}
     */
    vonalSzakaszokra(pts) {
      if (!halozat || !pts || pts.length < 2) return [];
      const szakaszok = [];
      let akt = null;
      for (const p of magMintavetel(pts, 40)) {
        const hit = lookupRoad(halozat, p.lat, p.lon, 70);
        if (!hit || hit.meters == null) { akt = null; continue; }
        const kulcs = hit.utszam + '|' + (hit.palyakod || 0);
        if (akt && akt.kulcs === kulcs) {
          akt.tol = Math.min(akt.tol, hit.meters);
          akt.ig = Math.max(akt.ig, hit.meters);
        } else {
          akt = { kulcs, utszam: hit.utszam, palyakod: hit.palyakod || 0, tol: hit.meters, ig: hit.meters };
          szakaszok.push(akt);
        }
      }
      // ugyanaz az út többször is sorra kerülhet — vonjuk össze
      const egyben = new Map();
      for (const sz of szakaszok) {
        const e = egyben.get(sz.kulcs);
        if (e) { e.tol = Math.min(e.tol, sz.tol); e.ig = Math.max(e.ig, sz.ig); }
        else egyben.set(sz.kulcs, { ...sz });
      }
      return [...egyben.values()];
    },

    /**
     * Elfér-e a szerelvény? Hidak, teherbírás, magasság- és
     * súlykorlátozások az útvonal mentén.
     * @param {Array<{lat:number,lon:number}>|Array<object>} vonalVagySzakaszok
     *   a nyomvonal pontjai, vagy már kész szakaszlista
     * @param {{width?:number, height?:number, csokkHeight?:number,
     *   weight?:number, axleLoad?:number}} jarmu méretek méterben és tonnában
     * @returns {Promise<{talalatok:Array, ellenorzott:number, hiany:Array<string>}>}
     */
    async akadalyok(vonalVagySzakaszok, jarmu = {}) {
      await szakaszKesz;
      const elso = (vonalVagySzakaszok || [])[0] || {};
      const szakaszok = elso.lat != null
        ? mag.vonalSzakaszokra(vonalVagySzakaszok)
        : vonalVagySzakaszok;
      const r = utkozesek(szakaszok, jarmu);
      // Minden találathoz koordinátát is adunk, hogy a hívó a SAJÁT
      // térképére ki tudja rakni — e nélkül csak egy lista maradna.
      const talalatok = r.talalatok.map((t) => {
        if (!halozat || !t.utszam || t.meter == null) return t;
        const p = pointOnRoad(halozat, t.utszam, t.meter);
        return p && p.lat != null ? { ...t, lat: p.lat, lon: p.lon } : t;
      });
      return { ...r, talalatok, szakaszok };
    },

    /**
     * Egy szelvény helye a térképen — „hol van az M1 120+500?”
     * @param {string} utszam pl. 'M1', '81'
     * @param {string|number} szelveny '120+500', '120,5 km' vagy méter
     * @returns {{lat:number, lon:number, utszam:string, meters:number,
     *   szelveny:string}|null}
     */
    szelvenyHelye(utszam, szelveny) {
      if (!halozat || !utszam) return null;
      const ut = String(utszam).trim();
      const meter = typeof szelveny === 'number' ? szelveny : szelvenyMeters(szelveny);
      if (meter == null || !Number.isFinite(meter)) return null;
      // A kért szelvénynek az út adatain BELÜL kell lennie: a nyers
      // keresés a legközelebbi véghez tapadna, és egy nem létező
      // szelvényre is mutatna valahol egy pontot.
      const hatar = mag.utSzelvenyHatar(ut);
      if (!hatar) return null;
      const tures = 1000;
      if (meter < hatar.min - tures || meter > hatar.max + tures) return null;
      const p = pointOnRoad(halozat, ut, meter);
      if (!p || p.lat == null) return null;
      return {
        lat: p.lat, lon: p.lon, utszam: ut,
        meters: meter, szelveny: szelvenySzoveg(meter),
      };
    },

    /**
     * Egy út szelvénytartománya az adatban — „meddig tart az M1?”
     * @returns {{min:number, max:number, utszam:string}|null} méterben
     */
    utSzelvenyHatar(utszam) {
      if (!halozat || !utszam) return null;
      const ut = String(utszam).trim();
      const ri = utIndexe(halozat, ut);
      if (ri < 0) return null;
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < halozat.segRoad.length; i++) {
        if (halozat.segRoad[i] !== ri) continue;
        const km = halozat.segKm[i];
        if (!Number.isFinite(km)) continue;
        if (km < min) min = km;
        const veg = km + (halozat.segLen[i] || 0);
        if (veg > max) max = veg;
      }
      return Number.isFinite(min) ? { min, max, utszam: ut } : null;
    },

    /** Milyen útszámok vannak az adatban (pl. kiegészítéshez gépeléskor). */
    utszamok(kezdet = '') {
      if (!halozat || !halozat.roads) return [];
      const k = String(kezdet).trim().toLowerCase();
      const lista = halozat.roads.filter((r) => !k || String(r).toLowerCase().startsWith(k));
      return lista.slice(0, 50);
    },

    /**
     * A teljes, SZIGORÚ út egy lépésben: az engedély QR-kódjából a Közút
     * saját útvonala, majd arra ráeresztve minden, ami kell.
     *
     * A vonal kizárólag a Közút tervéből származik — nem rajzoljuk újra,
     * nem illesztjük át. A NAP adatból csak RÁOLVASSUK, hogy a vonal
     * melyik út melyik szelvényén halad, és mibe ütközik.
     *
     * @param {object} be
     * @param {Blob|File} [be.kep] a QR-kód képe
     * @param {string} [be.link] a QR tartalma vagy a terv azonosítója
     * @param {object} [be.jarmu] méretek: {width, height, csokkHeight, weight, axleLoad}
     * @param {boolean} [be.meroallomasok] kérjük-e az útvonal menti mérőállomásokat
     */
    async engedelyUtvonal(be = {}) {
      const { kep, link, jarmu = {}, meroallomasok: kellMero = true } = be;
      const terv = kep ? await mag.kozutTervKeprol(kep) : await mag.kozutTerv(link);
      if (!terv) return { hiba: 'a QR-kód nem a Közút útvonalára mutat' };
      if (terv.hiba) return { hiba: terv.hiba, szoveg: terv.szoveg };

      const szakaszok = mag.vonalSzakaszokra(terv.pts);
      const akadaly = await mag.akadalyok(szakaszok, jarmu);
      const vegek = {
        indulo: await hatarNeve(terv.pts[0]),
        cel: await hatarNeve(terv.pts[terv.pts.length - 1]),
      };
      const mero = kellMero ? await meroUtvonalon(terv.pts) : null;
      const atjarok = await mag.atjarok(terv.pts);
      return {
        pts: terv.pts,
        atjarok,
        km: terv.km,
        id: terv.id,
        szoveg: terv.szoveg,
        forras: 'kozut',
        szakaszok,
        akadalyok: akadaly.talalatok,
        hiany: akadaly.hiany,
        vegek,
        meroallomasok: mero,
      };
    },

    /**
     * Egy szelvény adatai: híd, teherbírás, burkolat, sávszám, kezelő.
     * @param {string} utszam @param {number} palyakod @param {number} meter
     */
    async szakaszLeiras(utszam, palyakod = 0, meter = 0) {
      await szakaszKesz;
      return szakaszInfo(utszam, palyakod, meter);
    },

    /** Egy ponthoz tartozó szelvény adatai, a NAP hálózaton keresztül. */
    async szakaszLeirasPonthoz(lat, lon, sugar = 150) {
      const hit = mag.utszamPonthoz(lat, lon, sugar);
      if (!hit) return null;
      await szakaszKesz;
      return {
        ...hit,
        szelvenySzoveg: szelvenySzoveg(hit.meters),
        adat: szakaszInfo(hit.utszam, hit.palyakod || 0, hit.meters),
      };
    },

    /* ----------------------------------- szintbeni vasúti átjárók */

    /**
     * Az útvonal mentén lévő vasúti átjárók.
     *
     * Közösségi adat (OpenStreetMap, ODbL): a HELY jó, a biztosítás módja
     * hiányozhat, a FELSŐVEZETÉK MAGASSÁGA PEDIG NINCS BENNE. A
     * `villamos: true` annyit jelent, hogy van felsővezeték — nem azt,
     * hogy milyen magasan. A hiteles forrás a helyszíni tábla.
     *
     * @param {Array<{lat:number,lon:number}>} pts
     * @param {number} [maxTav] ennél messzebbi átjáró már nem a mi utunkon van
     */
    async atjarok(pts, maxTav = 60) {
      await vasutKesz;
      const lista = await atjarokUtvonalon(pts, maxTav);
      // az útszámot és a szelvényt a NAP adatból tesszük mellé, hogy a
      // jegyzőkönyvben ugyanúgy hivatkozható legyen, mint a hidak
      return lista.map((a) => {
        const hit = halozat ? lookupRoad(halozat, a.lat, a.lon, 80) : null;
        return {
          ...a,
          szoveg: atjaroSzoveg(a),
          utszam: (hit && hit.utszam) || a.utszam || null,
          szelveny: hit ? hit.szelveny : null,
          meter: hit ? hit.meters : null,
          hely: hit ? `${hit.utszam} · ${hit.szelveny}` : null,
        };
      });
    },

    /** Egy ponthoz legközelebbi átjáró. */
    atjaroPontnal,

    /** Mikori a vasúti adat, és hány átjáró van benne. */
    async vasutAdatInfo() {
      await vasutKesz;
      return { keszult: vasutAdatKeszult(), darab: vasutAdatDarab() };
    },

    /* ------------------------------- határátkelők, mérőállomások */

    /** Határátkelő (ÚVR állomásnév alapján). */
    hatarPont,
    /** Minden határátkelő. */
    hatarPontok,
    /** A vonal végének ÚVR-neve, ha határátkelőre esik. */
    hatarNeve,
    /** Az útvonal mentén lévő mérőállomások. */
    meroUtvonalon,
    /** Minden mérőállomás. */
    meroAllomasok,

    /* ------------------------------------------------------ egyebek */

    /** WGS84 → EOV (EPSG:23700). */
    eov: (lat, lon) => wgs84ToEov(lat, lon),
    /** EOV → WGS84. */
    eovbol: (y, x) => eovToWgs84(y, x),
    /** EOV olvasható alakban. */
    eovSzoveg: (lat, lon) => formatEov(lat, lon),
    /** „27+387” → 27387 méter. */
    szelvenyMeterben: szelvenyMeters,
    /** 27387 → „27+387”. */
    szelvenySzovegge: szelvenySzoveg,
    /** Vonalhossz méterben. */
    hossz: vonalHossz,
    /** Két pont távolsága méterben. */
    tavolsag,
  };

  return mag;
}

/* a tároló névtere (az utvonalmag.js `db.valami()` alakban hívja) */
const db = { uid, createSession, saveSession, getSession, listSessions, deleteSession, addPoint, updatePoints, deletePoints, getPoints, saveItem, getItem, getItems, deleteItem, storageEstimate, saveNetwork, getNetwork, clearNetwork };

/* Az adatállományok alapból a modul MELLETTI mappából jönnek (a közzétett
   oldalon ez a /adatok/), bárhonnan is húzza be valaki ezt a fájlt. Ha
   máshová tetted őket, egy sorral átállítható:

     import { adatAlapAllit } from '.../utvonalmag.js';
     adatAlapAllit('https://www.utvonalbejaras.hu/adatok/');
*/
try { adatAlapAllit(new URL('../adatok/', import.meta.url).href); } catch (_) { /* régi böngésző */ }

export {
  utvonalMag,
  tavolsag,
  vonalHossz,
  naviterTerv,
  naviterHivatkozas,
  qrDekodol,
  qrKepbol,
  qrKamera,
  lookupRoad,
  pointOnRoad,
  utIndexe,
  parseKijeloltUtvonal,
  utvonalSzelvenyekbol,
  buildNetwork,
  szakaszAdat,
  szakaszInfo,
  utkozesek,
  szelvenySzoveg,
  hatarPont,
  hatarPontok,
  meroAllomasok,
  meroUtvonalon,
  vasutAdat,
  atjarokUtvonalon,
  atjaroPontnal,
  atjaroSzoveg,
  wgs84ToEov,
  eovToWgs84,
  formatEov,
  szelvenyMeters,
  formatSzelveny,
  onlineRouting,
  setOnlineRouting,
  naviterAlapAllit,
  routeOnline,
  snapOnline,
  illesztOnline,
  adatAlapAllit,
  adatUt,
};

export default utvonalMag;
