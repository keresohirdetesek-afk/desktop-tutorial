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
export function adatAlapAllit(cim) {
  alap = cim ? String(cim).replace(/\/+$/, '') + '/' : null;
}

/** A beállított adatmappa (vagy null, ha a lap melletti `adatok/`). */
export function adatAlap() {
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
export function adatUt(nev) {
  const a = adatAlap();
  return a ? a + nev : 'adatok/' + nev;
}
