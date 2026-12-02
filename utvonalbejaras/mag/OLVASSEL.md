# Útvonaltervező mag

Ez az Útvonalbejárás útvonaltervező része, felület nélkül, önálló modulként.
Más alkalmazás egy sorral behúzhatja — nem kell újraépítenie.

Kipróbálni itt lehet: **[pelda.html](https://utvonalbejaras.hu/mag/pelda.html)**

> **Ha 404-et kapsz rá:** a GitHub Pages tíz percig gyorsítótárazza a
> válaszait, a hibásat is. Egy kiadás után elsőre kapott 404 ennyi ideig
> megmarad a böngésződben is — `?v=1`-gyel a cím végén azonnal látszik a
> friss állapot.

## Mit tud

- **QR-kód** kiolvasása az engedélyről: képfájlból, vágólapról vagy kamerával.
  Saját dekóder, nem függ a böngésző beépített olvasójától (Windowson az
  nincs is).
- **A Közút saját útvonala** a QR mögül (Naviter): valódi utakon, méterre —
  ez a legpontosabb forrás, ha az engedélyen van QR.
- **Szakaszlistából útvonal** (`51 179 -> 159 km` sorok) a NAP országos
  szelvényadatából: csomóponti átvezetéssel, belterületi utcasorral, és az
  induló/cél állomásig kiegészítve.
- **Koordináta → útszám és km szelvény**, offline.
- **Elfér a szerelvény?** — hidak, teherbírás, magasság- és súlykorlátozások.
- **Határátkelők** (66) és **mérőállomások** (65) ÚVR-névvel, koordinátával.
- **Útra illesztés** (OSRM), EOV ⇄ WGS84 átszámítás.

## Betöltés

```js
import { utvonalMag } from 'https://utvonalbejaras.hu/mag/utvonalmag.js';

const mag = await utvonalMag();
```

Ennyi. Az országos szelvényadat magától letöltődik, és a böngésző
IndexedDB-jébe kerül; a következő indításnál már onnan jön, offline is.

Ha nem akarsz külső címtől függeni, másold le a mappát:

```sh
node eszkozok/mag-csomag.mjs --onallo /ahova/kell
```

Így az adatok is bekerülnek a csomagba (kb. 4,3 MB). Vagy hagyd a modult a
helyén, és csak az adatok címét add meg:

```js
import { utvonalMag, adatAlapAllit } from './utvonalmag.js';
adatAlapAllit('https://www.utvonalbejaras.hu/adatok/');
const mag = await utvonalMag();
```

## Használat

### A szigorú út: az engedély QR-kódjából, egy lépésben

Ha az engedélyen van QR-kód, **csak az számít**: a vonal a Közút saját
terve, méterre. A mag nem rajzolja újra és nem illeszti át — a NAP adatból
csak *ráolvassa*, hogy melyik út melyik szelvényén halad, és mibe ütközik.

```js
const r = await mag.engedelyUtvonal({
  kep: fajl,                                  // vagy: link: 'https://naviter…' / az azonosító
  jarmu: { width: 3.2, height: 4.5, weight: 80, axleLoad: 11 },
});

r.pts          // a Közút vonala — ezt rajzolod a SAJÁT térképedre
r.km           // a Közút szerinti hossz
r.szakaszok    // [{ utszam: 'M1', palyakod: 2, tol: 99974, ig: 170010 }, …]
r.akadalyok    // minden találat, KOORDINÁTÁVAL — kirakható a térképre
r.vegek        // { indulo: 'Hegyeshalom-határ(BE)', cel: … } ha határra esik
r.meroallomasok
```

A `pts` sima `{lat, lon}` pontok. **A Naviter felületéből semmi nem jön** —
se térkép, se csempe, se megjelenítés. Hogy mit rajzolsz belőle, a te
dolgod; a [példa](https://utvonalbejaras.hu/mag/pelda.html) egy
OpenStreetMap-alapú, saját vásznas térképre teszi
(a `terkep.js` ~150 sor, szabadon átírható Leafletre vagy bármire).

### QR-kód → a Közút útvonala

```js
// képfájlból, egy lépésben
const terv = await mag.kozutTervKeprol(fajl);
// { pts: [{lat, lon}, …], km: 452.5, szoveg: 'https://naviter.kozut.hu/…' }

// vagy lépésenként
const q = await mag.qrKepbol(fajl);          // { szoveg } vagy { hiba }
const t = await mag.kozutTerv(q.szoveg);     // { pts, km }

// élő kamerával (felületet nyit, Esc zárja)
const k = await mag.qrKamera();

// beillesztett képből (paste esemény)
document.addEventListener('paste', async (e) => {
  const r = await mag.qrVagolaprol(e);       // null, ha nem kép volt
});
```

### Szakaszlistából útvonal

```js
const r = await mag.szelvenyekbol(`
  Induló állomás: Hegyeshalom-határ(BE)
  M1 172 -> 106 km
  M0 1 -> 23 km
  Célállomás: Nagylak ap. határ (KI)
`);
```

Amit visszaad:

| mező | mi az |
|---|---|
| `pts` | a nyomvonal pontjai |
| `km` | hossz kilométerben |
| `szakaszok` | a felismert sorok (útszám, -tól, -ig) |
| `kihagyott` | amit nem értett (ezt érdemes a felhasználónak megmutatni) |
| `hiany` | ami az adatból hiányzott, ezért egyenes maradt |
| `utcasok` | belterületi átvezetések: megrajzolva-e, és ha nem, miért |
| `indulo`, `cel` | az ÚVR állomásnevek a listából |
| `vegpontok` | az állomások koordinátája, és mennyit kellett hozzátenni |
| `reszek` | szakaszonkénti bontás (hossz, ugrás, csomópont) |

### Szelvény keresése a térképen

```js
mag.szelvenyHelye('M1', '120+500');   // { lat, lon, utszam, meters, szelveny }
mag.szelvenyHelye('M1', 120500);      // méterrel is
mag.utSzelvenyHatar('M1');            // { min: 0, max: 171000 } — meddig tart
mag.utszamok('M');                    // ['M0', 'M1', 'M15', …] gépeléshez
```

Ha a kért szelvény nincs az út tartományában, `null` jön vissza — nem
tapad a legközelebbi véghez.

### Koordináta → útszám, szelvény

```js
const hol = mag.utszamPonthoz(47.376131, 18.190796);
// { utszam: '81', szelveny: '27+387', meters: 27387, telepules: '…', distance: 12 }

// hidakkal, teherbírással együtt
const reszletes = await mag.szakaszLeirasPonthoz(47.376131, 18.190796);
```

### Elfér a szerelvény?

```js
const r = await mag.akadalyok(utvonal.pts, {
  width: 3.2,        // m
  height: 4.5,       // m
  csokkHeight: 4.1,  // m, ha a rakomány leengedhető
  weight: 80,        // t
  axleLoad: 11,      // t
});
// { talalatok: [...], ellenorzott: 412, hiany: [], szakaszok: [...] }
```

Minden találat így néz ki:

```js
{
  nev: 'HOLT-MARCAL- HID',
  hely: 'M1 · 123+705',
  utszam: 'M1', meter: 123705,
  lat: 47.5321, lon: 17.3102,        // ← ezzel kirakható a térképedre
  sulyossag: 'utkozes',              // vagy 'figyelem'
  mi: 'magasság', hatar: 3.2, mienk: 4.5, egyseg: 'm',
  szoveg: 'Híd alatti merev kapu magassága: 3.2 m — a szerelvény 4.5 m.',
}
```

A `szakaszok` (útszám + szelvénytartomány) önmagában is hasznos: a Közút
kérelmében pont ebben a formában kell az útvonalat megadni. Külön is kérhető:

```js
const szakaszok = mag.vonalSzakaszokra(pts);
```

### Határátkelők, mérőállomások

```js
await mag.hatarPont('Hegyeshalom-határ(BE)');  // { nev, lat, lon, mero }
await mag.meroUtvonalon(pts, 1500);            // az útvonal menti mérőállomások
await mag.hatarNeve(pts[0]);                   // ÚVR-név, ha határra esik
```

### Egyéb

```js
mag.keszen();                   // van-e betöltött úthálózat
mag.halozatInfo();              // mi van betöltve, mikori
mag.online.allit(false);        // hálózat nélkül (csak a beépített adatból)
await mag.utraIllesztes(pts);   // durva vonal ráillesztése a valódi útra
mag.eov(lat, lon);              // EOV (EPSG:23700)
mag.hossz(pts);                 // méter
mag.forras();                   // a kötelező forrásmegjelölés szövege
```

## Next.js, React, bármi — beillesztés

A mag sima ES-modul, nincs build-lépése. Bundlerben (Next.js, Vite) a
legegyszerűbb futásidőben behúzni, hogy a fordító ne akarja feloldani:

```js
// csak a böngészőben van értelme — Next.js-ben 'use client' komponensben
const { utvonalMag } = await import(
  /* webpackIgnore: true */ 'https://utvonalbejaras.hu/mag/utvonalmag.js'
);
const mag = await utvonalMag();
```

Ha nem akarsz külső címtől függeni: másold a csomagot a `public/mag/`
mappába (`node eszkozok/mag-csomag.mjs --onallo public/mag`), és
`await import(/* webpackIgnore: true */ '/mag/utvonalmag.js')`.

### Ha a Közút nem engedi a böngészőből

A NAP-adat és minden más bárhonnan megy (a kiszolgálónk `*`-ot ad
CORS-ban). A **Közút Naviter** viszont nem minden eredetről engedi a
lekérdezést — ha a böngésző konzoljában CORS-hibát látsz rá, a saját
kiszolgálód továbbíthatja. Szerverek között nincs CORS, úgyhogy ez pár
sor. Next.js-ben:

```js
// app/api/kozut/api/viewer/plan/[id]/route.js
export async function GET(_req, { params }) {
  const r = await fetch(
    `https://naviter.kozut.hu/api/viewer/plan/${encodeURIComponent(params.id)}`,
    { headers: { accept: 'application/json' } });
  return new Response(await r.text(),
    { status: r.status, headers: { 'content-type': 'application/json' } });
}
```

majd a magnak megmondod, hogy oda menjen:

```js
const mag = await utvonalMag({ kozutAlap: '/api/kozut' });
```

Ettől kezdve a `kozutTerv()` és az `engedelyUtvonal()` a te kiszolgálódon
át kérdez. A QR beolvasása ettől függetlenül a böngészőben történik — a
kép nem megy sehova.

## Amit tudni kell

**Forrásmegjelölés.** Az adat a Nemzeti Adathozzáférési Ponté (NAP),
CC BY 4.0 alatt. A `mag.forras()` megadja a pontos szöveget — ezt a
felhasználónak látnia kell valahol az alkalmazásban.

**Hálózat.** Az alapok hálózat nélkül is mennek (szelvényadat, hidak,
határpontok — az első letöltés után). Hálózat kell a Közút tervének
letöltéséhez (Naviter), a belterületi utcasorhoz és a csomóponti
átvezetéshez (Overpass, OSRM), valamint az útra illesztéshez. Kikapcsolható:
`mag.online.allit(false)`.

**Böngésző.** ES-modul, IndexedDB, `fetch`. A kamerás QR-olvasáshoz https
(vagy localhost) kell. Nincs külső könyvtár, nincs build-lépés.

**Méret.** A modul kb. 190 kB, az adatok kb. 4,3 MB (ebből 3,4 MB a hidak és
korlátozások). Az adat az első indításkor töltődik le, utána a készüléken
marad.

## Honnan jön

A fájl gépi úton készül a tárolóban lévő forrásokból:

```sh
node eszkozok/mag-csomag.mjs
```

Ugyanazokat a modulokat fűzi össze, amiket maga az Útvonalbejárás is
használ (`utvonalbejaras/js/utvonalmag.js` és társai) — így a két
alkalmazás nem tud szétcsúszni. **A `mag/utvonalmag.js`-t ne szerkeszd**,
mert a következő csomagolás felülírja.
