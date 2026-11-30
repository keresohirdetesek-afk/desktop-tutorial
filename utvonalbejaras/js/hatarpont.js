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

const ALLOMANY = 'adatok/hataratkelok.json';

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
export function hatarIrany(nev) {
  const n = hatarNorm(nev);
  if (/\bbe\b/.test(n) || /belépő/.test(String(nev).toLowerCase())) return 'BE';
  if (/\bki\b/.test(n) || /kilépő/.test(String(nev).toLowerCase())) return 'KI';
  return null;
}

/** Az állomány betöltése (egyszer). */
export async function hatarPontok() {
  if (hatarAdat) return hatarAdat;
  if (!hatarToltes) {
    hatarToltes = (async () => {
      try {
        if (globalThis.__UB_HATAR) { hatarAdat = globalThis.__UB_HATAR; return hatarAdat; }
        const res = await fetch(ALLOMANY);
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
export function hatarKereses(lista, nev) {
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
export async function hatarPont(nev) {
  const lista = await hatarPontok();
  return hatarKereses(lista, nev);
}
