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

import { qrDekodol } from './qrdekoder.js';

/** Van-e QR-olvasás. A saját dekóder miatt mindig van. */
export function qrTamogatott() {
  return true;
}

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
export async function qrKepbol(fajl) {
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
export async function qrVagolaprol(esemeny) {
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
export async function qrKamera() {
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
    const esc = (e) => { if (e.key === 'Escape') vege(null); };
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
export function qrValasztassal() {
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
