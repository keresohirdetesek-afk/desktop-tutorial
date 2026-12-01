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

/** Saját kiszolgáló is megadható (a próbák ezt használják). */
function naviterAlap() {
  try { return localStorage.getItem('naviterUrl') || NAVITER_ALAP; } catch (_) { return NAVITER_ALAP; }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * A terv azonosítója egy beillesztett szövegből: lehet teljes cím
 * (externalPlanId vagy planningId paraméterrel), vagy maga az azonosító.
 * @returns {string|null}
 */
export function naviterId(szoveg) {
  const s = String(szoveg || '').trim();
  if (!s) return null;
  // csak akkor tekintjük tervnek, ha Naviter-cím vagy önmagában álló azonosító
  const cim = /naviter\.kozut\.hu/i.test(s);
  const parosEgyez = /(?:externalPlanId|planningId)=([0-9a-f-]{36})/i.exec(s);
  if (parosEgyez) return parosEgyez[1];
  const m = UUID.exec(s);
  if (!m) return null;
  if (cim) return m[0];
  // önálló azonosító: csak ha a szövegben más nincs
  return s.replace(UUID, '').trim() === '' ? m[0] : null;
}

/**
 * A terv letöltése.
 * @returns {Promise<{pts: Array<{lat:number, lon:number}>, km: number}|{hiba: string}>}
 */
export async function naviterTerv(id) {
  if (!id) return { hiba: 'nincs azonosító' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), NAVITER_IDOKORLAT_MS);
  try {
    const res = await fetch(`${naviterAlap()}/api/viewer/plan/${encodeURIComponent(id)}`, {
      signal: ctrl.signal,
      headers: { accept: 'application/json' },
    });
    if (res.status === 404) return { hiba: 'ezt a tervet nem találja a Közút rendszere' };
    if (res.status === 401 || res.status === 403) {
      return { hiba: 'a terv nem nyilvános (bejelentkezés kellene hozzá)' };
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
    return { pts, km: Number(adat.distanceInKm) || null, id };
  } catch (e) {
    return { hiba: e && e.name === 'AbortError' ? 'időtúllépés' : 'nem érhető el' };
  } finally {
    clearTimeout(timer);
  }
}
