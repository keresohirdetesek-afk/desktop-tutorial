# Útvonaltervező mag

Ez az Útvonalbejárás útvonaltervező része, felület nélkül, önálló modulként.
Más alkalmazás egy sorral behúzhatja — nem kell újraépítenie.

Kipróbálni itt lehet: **[pelda.html](https://www.utvonalbejaras.hu/mag/pelda.html)**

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
import { utvonalMag } from 'https://www.utvonalbejaras.hu/mag/utvonalmag.js';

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
