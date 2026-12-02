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
export function naviterAlapAllit(cim) {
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
export function naviterHivatkozas(szoveg) {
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
export function naviterId(szoveg) {
  const h = naviterHivatkozas(szoveg);
  return h ? h.id : null;
}

/**
 * A terv letöltése.
 * @returns {Promise<{pts: Array<{lat:number, lon:number}>, km: number}|{hiba: string}>}
 */
export async function naviterTerv(hivatkozas) {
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
