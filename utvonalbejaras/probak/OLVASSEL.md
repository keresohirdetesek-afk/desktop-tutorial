# Próbák

Böngészős (Playwright) és hálózat nélküli ellenőrzések az alkalmazáshoz.
A fejlesztői gépen futnak, az alkalmazás működéséhez nem kellenek.

## Indítás

```bash
./szerverek.sh          # helyi kiszolgálók (app 8099, csempe 8097, OSM 8096, néma 8093)
node smoke-rajz-gyors.mjs
node dbg-rajzol.mjs
```

## Kiszolgálók

| fájl | port | mit csinál |
|---|---|---|
| `szerverek.sh` | — | elindítja, ami még nem fut, és kiírja az állapotot |
| `csempeszerver.mjs` | 8097 | üres térképcsempék (nem kell valódi térkép a próbákhoz) |
| `overpassserver.mjs` | 8096 | OpenStreetMap-utánzat: a 81-es út kilométerkövei és a móri utcalánc |
| `nemaszerver.mjs` | 8093 | elfogadja a kapcsolatot, de **soha nem válaszol** — a túlterhelt nyilvános kiszolgálót utánozza |
| `naviterszerver.mjs` | 8092 | a Közút Naviter „viewer” végpontját utánozza (terv geometriája) |
| `osrmszerver.mjs` | 8098 | OSRM-utánzat: útvonaltervezés és útra illesztés (sűrített, oldalra tolt vonal) |

A 8099-es porton az alkalmazás saját könyvtára van kiszolgálva
(`python3 -m http.server`).

## Próbák

- **`smoke-rajz-gyors.mjs`** — rajzolás néma online kiszolgálóval. A koppintásnak
  azonnal látszania kell a térképen. (Ez a hiba fordult elő élesben: minden
  koppintás végigvárta az összes hálózati időkorlátot, és úgy tűnt, mintha a
  rajzolás nem csinálna semmit.)
- **`smoke-gesztus.mjs`** — térképmozdulatok: csippentés, tolás két ujjal, az
  egyik ujj felemelése (itt ugrott el a térkép), húzás, koppintás.
- **`smoke-csippentes.mjs`** — ugyanaz VALÓDI érintéssel (a böngésző
  érintéskezelésén át), a bejárás térképén és a szerkesztőben is.
- **`smoke-billentyuzet.mjs`** — beviteli ablakok 330 képpontos képernyőn:
  a mezőnek és a gomboknak a billentyűzet mellett is elérhetőnek kell lennie.
- **`smoke-utcas.mjs`** — belterületi, utcás átvezetés a Közút listájából:
  figyelmeztetés online nélkül, megrajzolás online-nal, hiányzó utcanév.
- **`smoke-utca-tartalek.mjs`** — az OpenStreetMap-kiszolgálók lépcsőzetes
  indítása és a hibaokok (hálózat nélkül fut).
- **`smoke-potlas.mjs`** — a kézzel megrajzolt átvezetés beillesztése a Közút
  útvonalába, az egyenes helyére.
- **`smoke-qr.mjs`** — QR-kód beolvasása mindhárom úton: képfájlból,
  vágólapra másolt képből és élő kamerával (a böngésző olvasóját és a
  kamerát a próbában kicseréljük), és hogy a Közút tervét rögtön letölti.
- **`smoke-naviter.mjs`** — az engedély QR-kódjának linkjéből a Közút saját
  tervének letöltése és megrajzolása (és az érthető hibaüzenet).
- **`smoke-meroallomas.mjs`** — mérőállomások: keresés az útvonal mentén, az
  „Elfér a szerelvény?” ablak doboza, és a menet közbeni jelzés.
- **`smoke-allomasok.mjs`** — az engedély két vége („Induló állomás”,
  „Célállomás”): összegző, szakasznév, bejárás adatlapja, tárolás.
- **`smoke-utra-illesztes.mjs`** — a szelvények szerinti (kilométerenként egy
  pontos) vonal ráhúzása a valódi úthálózatra, és a visszavonás.
- **`smoke-vasut.mjs`** — szintbeni vasúti átjárók: keresés az útvonal
  mentén, útszám és szelvény, és az „Elfér a szerelvény?” ablak doboza.
- **`smoke-atjaroletoltes.mjs`** — az átjáróadat letöltője mock Overpass
  kiszolgálóval: kvótahiba, hibás válasz, DNS-hiba, tartalék lekérdezés.
  Böngésző nem kell hozzá, önállóan fut.
- **`dbg-rajzol.mjs`** — a Közút-lista beolvasásának mind a négy kimenetele:
  online nélkül, kézi rajzolással, online kiegészítéssel, és néma OSM-mel.
- **`dbg-nagyitas-sebesseg.mjs`** — hány rajzolás és mennyi idő egy nagyítás
  több ezer pontos útvonalon (`node dbg-nagyitas-sebesseg.mjs 6000`).

## Beállítások, amiket a próbák használnak

A `localStorage` kulcsaival kapcsolható ki, ami zavarná a gépi futtatást:

| kulcs | érték | hatás |
|---|---|---|
| `tileUrl` | cím | másik csempeforrás |
| `varazslo` | `0` | nincs vezetett indulás új bejárásnál |
| `helyMod` | `gps` | gépen se kérdezze meg, hová kerüljön a jegyzet |
| `beepitettAdat` | `0` | ne töltse be az országos szelvényadatot |
| `onlineUt` | `1` | online kiegészítés bekapcsolva |
| `onlineUtUrl` | cím | másik útvonaltervező |
| `utadatUrl` | cím | másik OpenStreetMap (Overpass) kiszolgáló |

## smoke-qrdekoder.mjs — saját QR-olvasó

A böngésző beépített olvasója (`BarcodeDetector`) csak Androidon és
macOS-en létezik; Windowson a Chrome és az Edge sem tudja. Ezért a
`js/qrdekoder.js` maga fejti meg a kódot. Ez a próba kikapcsolja a
beépített olvasót, és valódi QR-képeken méri a sajátunkat:

- `minta-qr.png` — tiszta kód,
- `minta-qr-lap.jpg` — lapfotó: a kód ferdén, elmosva, egyenetlen fényben.

Végigjátssza azt is, hogy a lapfotóról beolvasott kódból letöltődik a
Közút terve (a `naviterszerver.mjs` utánzatából, 8092-es port).

## smoke-bezaras.mjs — Esc és a telefon vissza gombja

A teljes képernyős felületeket (szerkesztő, akadálylap, Közút-űrlapok,
élő kísérés, nézegető) korábban csak a ✕ zárta be: telefonon a vissza gomb
kilépett az alkalmazásból, gépen az Esc nem csinált semmit. Ez a próba
ellenőrzi, hogy

- az Esc a legfelső felületet zárja,
- párbeszéd fölötte: az Esc azé, és az alatta lévő felület nyitva marad,
- a vissza gomb a felületet zárja, nem hagyja el a lapot,
- a ✕ után nem marad „holt” lépés a böngésző előzményében.

## smoke-ikonok.mjs — vonalas ikonok és érintőfelületek

Az emodzsik helyett egy közös, vonalas ikonkészlet dolgozik (az index.html
`<symbol id="ik-…">` elemei). Ez a próba 390 pixel széles telefonon fut, és
ellenőrzi, hogy

- minden ikonhivatkozás létező rajzra mutat, és az ikonok ki is rajzolódnak,
- a gombokon nem maradt emodzsi (kezdőlap, bejárás, szerkesztő),
- a szerkesztő mind a hat módja koppintható, elég nagy, van ikonja, és a
  felirata elfér telefonon,
- a kiválasztott mód halványan ki van emelve.

## smoke-mag.mjs — a megosztható útvonaltervező mag

A `mag/utvonalmag.js` az a csomag, amit más alkalmazás egy sorral behúz.
A próba egy **üres lapot** tölt be (`probak/mag-pelda.html`), amin az
appból semmi nincs — csak a mag, pontosan úgy, ahogy másik alkalmazásban
lenne. Így az is kiderül, ha a mag véletlenül az app valamelyik részére
támaszkodna. Amit végigmér:

- elindul-e, betölti-e az országos szelvényadatot, és megvan-e mindkét
  adatdátum meg a kötelező forrásmegjelölés,
- koordinátából útszám és km szelvény,
- szakaszlistából útvonal (a 81-es út 0–30 km-e),
- QR-hivatkozás felismerése és a Közút tervének letöltése,
- a nyomvonal szakaszokra bontása és az akadályellenőrzés,
- határátkelők és mérőállomások,
- EOV ⇄ WGS84 (az útszámkereső adatán ellenőrizve),
- hálózat nélküli üzemmód.

## smoke-vasut.mjs — szintbeni vasúti átjárók

Az átjáróadat havonta frissül, és a tárolóban kezdetben üres helyőrző van,
ezért a próba **saját próbaadattal** dolgozik: a `vasutiatjarok-proba.json`
hat átjárót tartalmaz valódi koordinátákkal, és ugyanúgy a lapba sütve
érkezik (`window.__UB_VASUT`), ahogy az egyfájlos változatban. Amit mér:

- betöltődik-e az állomány, és megvan-e az adatdátum,
- az útvonal mentén lévőket megtalálja-e, a távoliakat nem veszi-e fel,
- a sorrend a haladás szerinti — oda-vissza is,
- az útszám és a szelvény a NAP adatból kerül-e mellé,
- a ponthoz legközelebbi átjáró keresése,
- a nem villamosított és a hiányzó adat helyesen látszik-e (nem talál ki
  sorompót, ahol nincs megadva),
- az „Elfér a szerelvény?” ablakban megjelenik-e a doboz: darabszám,
  felsővezeték-figyelmeztetés, útszám és szelvény a sorban, forrásmegjelölés,
  és az összegző sorban az átjárók száma.


## smoke-atjaroletoltes.mjs — az átjáróadat letöltője

A letöltő havonta egyszer fut, a CI-ben, hálózaton — amikor elhasal,
későn derül ki. A próba ezért mock Overpass-kiszolgálóval méri végig
azokat az eseteket, amik éles futásban tényleg előjöttek:

- **200-as válasz `elements` nélkül.** Az Overpass ilyenkor a `remark`
  mezőben mondja meg, mi a baj. Eddig ettől egy érthetetlen „Cannot read
  properties of undefined” jött; most a kiszolgáló indoka látszik.
- **HTTP 429** — betelt az ingyenes kvóta: a következő kiszolgáló veszi át.
- **Nem létező kiszolgáló** (DNS-hiba): nem áll meg, megy tovább.
- **Tartalék lekérdezés.** Ha az országhatár szerinti nem megy (az `area`
  feloldása a legdrágább rész), befoglaló téglalappal próbálja. Ilyenkor
  a határ túloldaláról is kerül bele átjáró — az állomány ezt jelzi.
- **Gyanúsan kevés találat** (1000 alatt): nem írja felül a meglévő adatot.

A kiszolgálók listája és a várakozások próbából átállíthatók:
`UB_OVERPASS`, `UB_OVERPASS_KOROK`.
