// Vonalas ikonkészlet az utvonalbejaras.hu arculatához.
//
// Miért nem emodzsi: az emodzsi minden rendszeren másképp néz ki (a Windows
// kék kameráját az Android sárgára rajzolja), nem lehet színezni, és
// nyomtatásban is ugyanaz a baj. Ezek vonalas SVG-k: mindenhol ugyanazok,
// a szöveg színét veszik fel, és a jelentésükhöz tartozó színt kapják.

// A rajzok az index.html-ben, egyetlen közös készletben vannak
// (`<symbol id="ik-…">`). Itt csak a régi neveket feleltetjük meg nekik,
// hogy mindenhol ugyanaz az ikon látsszon.
const NEV = {
  hely: 'pont',
  ceruza: 'rajz',
};
const keszletNev = (nev) => NEV[nev] || nev;

/** Az ikon SVG-je szövegként — az `el(..., { html })` ezt várja. */
export function ikonSvg(nev, meret = 18) {
  // a méret beépített stílussal, hogy az `.ik` alapértelmezését felülírja
  return `<svg class="ik" style="width:${meret}px;height:${meret}px" aria-hidden="true">`
    + `<use href="#ik-${keszletNev(nev)}"/></svg>`;
}

/**
 * Ikon elemként, gombba téve. A `szin` egy jelentéshez tartozó osztály
 * (pl. 'danger'), ha az ikon ne a szöveg színét vegye fel.
 */
export function ikonEl(nev, szin, meret = 18) {
  const s = document.createElement('span');
  s.className = 'btn-ikon' + (szin ? ' szin-' + szin : '');
  s.innerHTML = ikonSvg(nev, meret);
  s.setAttribute('aria-hidden', 'true');
  return s;
}

/** Gomb felirata ikonnal: az `el(...)` gyerekeiként adható át. */
export function ikonos(nev, szoveg, szin) {
  return [ikonEl(nev, szin), szoveg];
}
