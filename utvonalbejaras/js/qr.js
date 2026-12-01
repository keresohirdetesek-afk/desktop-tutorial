// QR-kód kiolvasása képből.
//
// Az engedélyen „Útvonal” felirattal QR-kód van, benne a Közút saját
// útvonaltervének címe. Ezt a felhasználónak eddig be kellett gépelnie
// vagy más alkalmazással beolvasnia — itt elég lefotóznia vagy
// kiválasztania a képet.
//
// A böngésző beépített olvasóját használjuk (BarcodeDetector): Androidon
// a Chrome és a Samsung Internet tudja. Ahol nincs, ott megmondjuk, és
// marad a cím beillesztése — külső könyvtárat nem hozunk be miatta.

/** Tudja-e a böngésző a QR-kódot olvasni. */
export function qrTamogatott() {
  return typeof globalThis.BarcodeDetector === 'function';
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
  if (!qrTamogatott()) {
    return { hiba: 'ez a böngésző nem tud QR-kódot olvasni' };
  }
  if (!fajl || !fajl.size) return { hiba: 'nincs kép' };
  let kep;
  try {
    kep = await kepBe(fajl);
  } catch (_) {
    return { hiba: 'a képet nem sikerült megnyitni' };
  }

  const detector = new globalThis.BarcodeDetector({ formats: ['qr_code'] });
  // A fotók gyakran elmosódottak vagy nagyon nagyok: több méretben is
  // megpróbáljuk. Az első találat nyer.
  const probak = [1, 2, 0.5, 4];
  for (const szorzo of probak) {
    try {
      const forras = szorzo === 1 ? kep : vasznon(kep, szorzo);
      const talalt = await detector.detect(forras);
      const elso = (talalt || []).find((t) => t && t.rawValue);
      if (elso) return { szoveg: String(elso.rawValue) };
    } catch (_) { /* próbáljuk a következő méretben */ }
  }
  return { hiba: 'nem találtam QR-kódot a képen' };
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
