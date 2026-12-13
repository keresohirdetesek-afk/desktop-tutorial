# Útvonalbejárás

> **Más alkalmazásnak:** az útvonaltervezés (QR-kód, a Közút saját
> útvonala, NAP szelvényadat, hidak és korlátozások) önálló, felület
> nélküli modulként is elérhető — lásd [mag/OLVASSEL.md](mag/OLVASSEL.md).

Önálló, telepíthető webalkalmazás (PWA) **túlméretes szállítmány útvonalbejárásához**.
A megadott útvonalon haladva rögzíti a nyomvonalat, fotókat készít, a fotókra
rajzolhat, méreteket írhat be, **halvány útirány-nyilat** húzhat, és
hangjegyzeteket vehet fel. Minden rögzített elem később visszakereshető.

Nincs szerver és nincs regisztráció: az adatok a készüléken maradnak
(IndexedDB), és offline is elérhetők. Az egyetlen külső forrás a választható
OpenStreetMap alaptérkép, amelynek csempéi szintén tárolódnak offline
használatra.

---

## Mit tud

| Funkció | Hol |
|---|---|
| **Nyomvonal rögzítése** GPS-szel, élő távolság / idő / pontszám / pontosság | Aktív bejárás → *Nyomvonal rögzítése* |
| **Nyomvonal utólagos szerkesztése**: szakasz elvetése indoklással vagy törlése | *Nyomvonal szerkesztése* |
| **Útvonal rajzolása a térképre** (tervezéskor, vagy ahol nincs GPS-nyom), az útra illesztve | *Nyomvonal szerkesztése* → *✏️ Útvonal rajzolása* |
| **Fotó** készítése menet közben, automatikus GPS-koordinátával | *Fotó* gomb (a telefon kameráját nyitja) |
| **Meglévő képek behozatala** (EXIF-ből GPS és idő), helyszín kijelölése a térképen | *Képek a gépről* gomb |
| **Rajzolás a képernyőn** a fotóra (szabadkéz, keret, jelölő nyíl) | Fotó → *Jelölés / méretek* |
| **Méretek beírása**: méretvonal két pont közé + beírt érték (m / cm / t) | Szerkesztő → *Méret* eszköz |
| **Halvány útirány-nyíl** — külön eszköz, saját beállításokkal | Szerkesztő → *Útirány* eszköz |
| **Égtáj (iránytű) minden fotón** — merre nézett a kamera | automatikus, Szerkesztő → *Iránytű* |
| **Felirat (vízjel) a fotókon**: koordináta, útszám-szelvény, település, időpont és halványan a cím | automatikus; kikapcsolható a kezdőképernyő alján |
| **Hangjegyzet** felvétele a helyszínen, önállóan vagy fotóhoz csatolva | *Hangjegyzet* gomb, vagy fotó → *Hangjegyzet* |
| **Videós megjegyzés** a telefon kamerájával, bélyegképpel | *Videó* gomb |
| **Állapot- és táblarögzítés** kategóriával, állapottal, minősítéssel | *Állapot / tábla* gomb |
| **Kísérőautó jelzésképei** (előzni tilos, teherrel előzni tilos, 10–90 km/h, terelés) — bejáráskor és otthoni tervezéskor is | *Jelzéskép* gomb, vagy térkép → *Pont felvétele* |
| **HTML-jegyzőkönyv** önálló fájlban, a közút felé átadható | *Riport (HTML)* gomb |
| **Közút Word-űrlapjainak kitöltése** (bejárás, részletező, itiner, jegyzék, rendkívüli jegyzék) | *Közút dokumentumok* gomb |
| **Élő kísérés a szállítás során**: közeledéskor szól, lejátssza a hangjegyzetet, előhozza a fotót/videót | *Élő kísérés* gomb |
| **Írott jegyzet** és pontjelölés a nyomvonalon | *Jegyzet*, *Pont jelölése* |
| **Visszakeresés** név, jegyzet, képre írt felirat, beírt méret és koordináta szerint | *Keresés* fül |
| **OpenStreetMap alaptérkép** a nyomvonal mögött, offline tárolt csempékkel | Nyomvonal szerkesztése → *Térkép* |
| **Export**: GPX, GeoJSON, teljes JSON mentés, egyedi képek | Aktív bejárás alján |

### Az útirány-nyíl (külön kezelve)

A kérés szerint ez nem egy a rajzeszközök közül, hanem saját panelt kap,
amely csak ennél az eszköznél jelenik meg:

- **Halványság csúszka (10–90%)** — alapérték 35%. A csúszka a képen már
  meglévő útirány-nyilakat is együtt állítja, hogy egységes maradjon a kép.
- **Az ív fogóponttal állítható**: a megrajzolt nyílon három fogópont jelenik
  meg — a két végpont, és középen egy sárga **hajlítás**-pont. Ez utóbbit húzva
  bármelyik irányba, tetszőleges mértékben meggörbíthető a nyíl, így pontosan
  követi a kanyart. A *Nyíl egyenesítése* gomb visszaállítja egyenesre. Egy
  meglévő nyílra koppintva később is előhívhatók a fogópontjai.
- **Gyors beszúrás**: *Balra / Jobbra / Előre / Hátra* — egy koppintással
  elhelyez egy kész nyilat, ami utána a fogópontokkal igazítható.
- A nyíl alapból **fehér**, vastagabb a többi vonalnál, és sötét kontúrt kap,
  így világos és sötét háttéren is látszik anélkül, hogy takarná a részleteket.

A rajzelemek a kép **arányos koordinátáin** tárolódnak, ezért a jelölés
bármekkora kijelzőn és a teljes felbontású exportban is pontosan ugyanoda esik.
A jelölések utólag szerkeszthetők: a fotó megnyitásakor a korábbi elemek
visszatöltődnek, egyenként törölhetők (*Törlés* eszköz), vagy visszavonhatók.

### Égtáj minden fotón

Egy terepi fotó sokszor csak akkor értelmezhető, ha tudni lehet, **merre
nézett a kamera**. Ezért minden képre rákerül egy iránytű-jel, beleégetve a
mentett képbe — így akkor is látszik, ha a fotót kiexportálva, az appon kívül
nézik.

- A korong tetején lévő **sárga háromszög a nézetirány**: azt jelöli, amit a
  képen látunk.
- A korongon belül a **piros tű az északra** mutat, a betűk (É, K, D, Ny)
  vele együtt fordulnak. Így egy pillantással látszik, hogy a képen látható
  dolog melyik égtáj felé esik.
- Alatta a felirat számmal is idézhető: pl. **DK 135°**.

Az irány forrása, sorrendben: a kép **EXIF-adata** (ha a telefon rögzítette),
a készülék **iránytűje**, végül menet közben a **haladási irány**. Az adatlapon
mindig látszik, melyikből származik.

**Ha nincs iránytű-adat** (nincs engedély, vagy a készülék nem ad ilyet), az
app szól, és az égtáj utólag megadható: Szerkesztő → *Iránytű* → *Irány
javítása*, ahol fok (`135`) és égtáj (`DK`) is beírható. Ugyanitt a jel a
képen áthelyezhető, ha eltakarna valamit.

> **iPhone:** az iránytűhöz a rendszer külön engedélyt kér, amit csak
> koppintásra lehet megadni — ezért az engedélykérés a *Fotó* gomb
> megnyomásakor jelenik meg. Ha egyszer elutasították, a Safari
> beállításaiban lehet visszakapcsolni.

Az égtáj a **keresésben** is szerepel: rá lehet keresni arra, hogy
„délkelet”, „DK” vagy „135”.

### Állapotok és táblajegyzék

A bejárás nemcsak az akadályokról szól: egy sérült útpadka vagy szalagkorlát
később vita tárgya lehet, ha csak a szállítás után derül ki. Az *Állapot /
tábla* gombbal rögzíthető a **bejáráskori állapot**:

- **Kategória**: közúti jelzőtábla, útpadka, szalagkorlát, burkolat, híd,
  légvezeték, növényzet, egyéb.
- **Állapot**: ép / sérült / hiányzik / takart.
- **Minősítés**: megfelelő / figyelendő / kritikus — ez adja a színjelölést a
  listán és a riportban.
- **Mért érték** és megjegyzés, majd felajánlja, hogy **fotót** is csatol
  ugyanehhez a bejegyzéshez (nem külön elemként).

A **táblajegyzék** ebből áll össze magától: minden „közúti jelzőtábla”
kategóriájú bejegyzés egy sor a riport táblázatában, GPS-koordinátával együtt.

> Többtagú mért értéket **pontosvesszővel** válasszon el
> (`szabad magasság: 3,80 m; útszélesség: 5,10 m`) — a vessző a tizedesjel.

### Videós megjegyzés

A *Videó* gomb a telefon saját kameraalkalmazását nyitja, és a kész felvételt
veszi át (nincs átkódolás, marad az eredeti minőség). Az app bélyegképet
készít belőle, és rögzíti a hosszát, a pozíciót és a kameairányt. 150 MB
fölött rákérdez, mert a teljes mentés és a riport is ekkorára nő.

### Otthoni szerkesztés — GPS nélkül, meglévő képekből

Ha a helyszínen nem az appot használták (hagyományos fényképezőgép, telefon
galériája), a teljes anyag utólag, otthon is összerakható:

1. **Új bejárás** a szerelvény adataival.
2. **📁 Képek a gépről** — a meglévő fotók behozatala (több is egyszerre). Ha
   a képben van GPS-adat (EXIF), az app átveszi; ha nincs, az elem
   *„📍 nincs helyszín”* jelzést kap.
3. **🗺️ Nyomvonal szerkesztése** — GPS-pont nélkül is megnyílik: az ország
   látszik, onnan rá lehet nagyítani a helyszínre (alaptérképpel, utcákkal),
   és a **✏️ Útvonal rajzolása** móddal megrajzolható a bejárt
   útvonal. Ez lesz a jegyzőkönyvben az útvonal.
4. **Helyszín a fotókhoz**: az elemre koppintva *📍 Hely megadása* →
   *Kijelölés a térképen* → ráközelítve koppintson a pontos helyre.
5. Innentől minden ugyanúgy megy, mint a GPS-es bejárásnál: jelölés és
   méretek a fotókon, iránytű, állapotok és táblák, **jegyzőkönyv**,
   **térképfájl**, **Közút-űrlapok**.

#### A szerkesztő: négy mód, egy sorban

A szerkesztőben a térképre koppintás négyfélét jelenthet. Hogy ne kelljen
találgatni, **egy módválasztó dönti el, mit csinál most a koppintás** — és az
aktív mód a térkép sarkában is ki van írva. Alatta csak az ahhoz a módhoz
tartozó gombok látszanak, semmi más.

| Mód | Mit csinál a koppintás | Mikor kell |
|---|---|---|
| **👆 Nézegetés** | nagyítás, mozgatás; a jelölésekre koppintva megnyílik az adatlap | ez az alapállás, itt nem lehet elrontani semmit |
| **✏️ Útvonal rajzolása** | leteszi a következő pontot, a vonal **magától az utat követi** | tervezéskor, és ahol nincs GPS-nyom |
| **📍 Pont felvétele** | új pont (jegyzet, állapot, jelzéskép) a koppintás helyén | otthoni szerkesztés, utólagos kiegészítés |
| **✂️ Szakasz kijelölése** | kijelöli a bejárt nyomvonal egy darabját (A pont, majd B pont) | elvetett szakasz, visszafordulás, törlés |

Ugyanarra a módra újra koppintva visszaáll a nézegetés. A *🔍 Ugrás helyre*,
a térkép be/ki és a nagyítás a fejlécben van, tehát **bármelyik módban
elérhető** — a megkezdett rajz közben is.

**Asztali gépen** a térkép a teljes bal oldalt elfoglalja, a vezérlők oldalt
állnak (nem a térkép alatt), és billentyűvel is megy:

| Billentyű | Mit tesz |
|---|---|
| `Esc` | kilép a módból (nézegetés), üres nézegetésben bezárja a szerkesztőt |
| `Enter` | rajzolás közben: szakasz kész |
| `Ctrl` / `Cmd` + `Z` | rajzolás közben: egy pont vissza |
| egérgörgő | nagyítás a kurzor helyére |

Rajzoláskor az egérmutató után **halvány előnézeti vonal** húzódik az utolsó
ponttól, így kattintás előtt látszik, hová kerülne a szakasz. Az egérmutató
alakja is jelzi a módot (célkereszt rajzoláskor és pontfelvételkor).

| Mit szeretne | Hogyan |
|---|---|
| **Odaugrani egy helyre** | *🔍 Ugrás helyre* — koordináta (`47.4979, 19.0402`), EOV (`650000, 240000`), útszám szelvénnyel (`81 27+387`) vagy **település neve** (az utóbbi kettőhöz a betöltött úthálózati adat kell) |
| **Új pontot létrehozni** | *📍 Pont felvétele* mód → koppintás a helyére → megnevezés, típus (jegyzet/útpont, állapot/tábla vagy jelzéskép), megjegyzés. Utána **rögtön megnyílik az adatlapja**, ahol fotó, videó, hangjegyzet, megjegyzés és útszám-szelvény is hozzáadható — a térkép közben a háttérben marad, és bezárva ugyanott folytatódik a munka. A mód **bekapcsolva marad**, így egymás után több pont is felvehető |
| **Meglévő pontot megnyitni** | koppintson rá a térképen a pöttyre — megnyílik az adatlapja (bármelyik módban) |
| **Fotót, hangot, jegyzetet hozzáadni** | az elem adatlapján: *📷 Fotó csatolása*, *🎙️ Hangjegyzet*, *📝 Megjegyzés*, *✏️ Jelölés / méretek* |
| **Pontot áthelyezni** | adatlap → *📍 Hely javítása* → *Kijelölés a térképen* |
| **Útvonalat rajzolni** | *✏️ Útvonal rajzolása* mód — koppintás pontról pontra, a vonal magától követi az utat |

> A térkép nem ugrik el munka közben: az éppen rajzolt vonal nem mozdítja a
> nézetet, új pont felvételekor a nagyított kivágat a helyén marad, és
> egyetlen pont körül is értelmes nagyítás marad. Módot váltani sem veszélyes:
> a megkezdett rajz megmarad, és a ✏️ móddal folytatható.

#### Az útvonal magától az útra illeszkedik

Rajzoláskor nem kell minden kanyart végigkattintani. Elég a szakasz elejére
és a végére koppintani — a program a **🛣️ Úthoz illesztés** bekapcsolt
állapotában:

- a koppintást **ráteszi a legközelebbi útra** (kb. 80 méteren belül), így
  nem az út mellé kerül a pont,
- a két koppintás **közé beilleszti az úthálózat szerinti útvonalat**, tehát
  a vonal a valódi kanyarokat követi, nem egyenesen vág át,
- ha az úthálózaton nincs út a két pont között (pl. két külön útról van szó),
  **egyenes vonallal** köti össze, és ezt ki is írja — nem rajzol ki
  valótlan kerülőt.

Az illesztés **két forrásból** dolgozhat:

| Forrás | Mit tud | Mi kell hozzá |
|---|---|---|
| **NAP úthálózat** (ajánlott) | úthoz illesztés **offline**, és a **hiteles útszám + km szelvény** | a NAP-állomány egyszeri betöltése |
| **Online kiegészítés** | úthoz illesztés, **útszám** nyílt térképadatból, és **becsült szelvény** a kilométerkövekből | internet; a *🛣️ Úthoz illesztés bekapcsolása* gombbal, vagy a kezdőképernyő *Online kiegészítés* kapcsolójával |

Ha egyik sincs, a gomb felkínálja az online útkövetést — elmondja, mi jár
vele (a megkattintott pontok koordinátái elhagyják a készüléket, a bejárás
és a fotók nem), és csak elfogadás után kapcsol be. Amíg egyik sincs, a
rajzolás a korábbi módon, koppintásról koppintásra, egyenes szakaszokkal
megy. A gomb bármikor kikapcsolható, ha szándékosan nem úton (pl.
telephelyen, gyárudvaron) kell vonalat húzni.

> Saját (céges) OSRM-kiszolgáló is használható: a böngésző tárolójában az
> `onlineUtUrl` kulcsba írt cím felülírja a nyilvános szolgáltatót.

A berajzolt pontok a nyomvonalhoz és a már berajzolt szakaszokhoz is
hozzátapadnak, ezért a szakaszok hézag nélkül állnak össze.

### Felirat (vízjel) a fotókon

A közút felé beadott képnél az a leggyakrabban hiányzó adat, hogy **hol és
mikor készült**. Ezért a fotó mentésekor egy halvány sáv kerül a kép aljára:

- **koordináta** (és a GPS hibahatára, ha mérésből jön),
- **útszám és km szelvény**, valamint a **település**, ha van betöltött
  úthálózati adat vagy kézzel megadott érték,
- a **felvétel időpontja**,
- a jobb szélen halványan **utvonalbejaras.hu**.

A felirat a mentés előtt, egyszer égetődik a képbe. Ez szándékos: így a
letöltött kép, a jegyzőkönyvbe ágyazott kép és a Word-dokumentumba illesztett
kép is ugyanazt mutatja, külön lépés nélkül. A fotóra rajzolt jelölések
(nyíl, méretvonal, iránytű) ezután kerülnek rá, tehát a felirat alattuk is
megmarad.

**Kikapcsolható**: a kezdőképernyő alján a *Felirat a fotókra* jelölőnégyzet.
A beállítás a következő fotóktól érvényes — a már mentett képeket nem
változtatja meg (a felirat nem levehető róluk).

> A videókra nem kerül felirat: azokat a böngésző nem tudja a telefonon
> újrakódolni anélkül, hogy a minőség és a méret érezhetően romlana.

### A kísérőautó jelzésképei

A túlméretes szerelvény előtt-mögött haladó kísérőautóra az útvonal egyes
pontjain más-más táblát kell kitenni. Az app ezt külön bejegyzésként kezeli,
mert ez nem „állapot”, hanem **utasítás a szállítás napjára**.

**Mikor adható meg:**

| Helyzet | Hogyan |
|---|---|
| **A bejáráson**, ott helyben, ahol kiderül | *🚧 Jelzéskép* gomb — a hely a GPS-ből jön |
| **Otthon, tervezéskor**, térképen | *Nyomvonal szerkesztése* → *➕ Pont felvétele a térképre* → típus: *Jelzéskép a kísérőautóra* |
| **A szállítás közben**, ha menet közben derül ki | Élő kísérés → *🚧 Jelzéskép* |
| **Utólag módosítani** | az elem adatlapján: *🚧 Jelzéskép szerkesztése* |

**A választható táblák** (a lapkákra koppintva, a tábla képével):

- **Előzni tilos**, **Tehergépkocsival előzni tilos**, **Előzési tilalom vége**
- **Sebességkorlátozás** 10, 20, 30, 40, 50, 60, 70, 80, 90 km/h, és
  **Sebességkorlátozás vége**
- **Balra / jobbra kikerülni kötelező**
- **Egyéb jelzéskép** — beírt szöveggel, ha a készlet nem fedi le

Egy ponthoz **több tábla is kijelölhető** (pl. *előzni tilos + 30 km/h*),
mert a kísérőautó egyszerre kettőt is kitesz. Megadható, hogy **miért kell**
(pl. „szűk híd”) — ezt a közút felé beadott anyag is kéri.

**Hol jelenik meg utána:**

- **a térképen magával a táblával** — nem pöttyel, így egy pillantásra
  látszik, hol melyik tábla kell (a bejárás térképén, a szerkesztőben, az
  élő kísérésben és a megosztható térképfájlban is);
- **az élő kísérésben**: a helyszín előtt a tábla nagyban kiugrik a
  képernyőre, „Kitenni: …” felirattal és az indokkal — ezért a jelzésképre
  akkor is szól, ha a *csak a lényeges pontok* szűrő be van kapcsolva;
- **a jegyzőkönyvben**: külön *A kísérőautó jelzésképei* jegyzék, útvonal
  menti sorrendben, a tábla képével, az indoklással és a koordinátával, a
  térképi sorszámra kattintva a megfelelő részletre ugorva;
- **a Közút Word-űrlapjain**: a bejegyzés az *Elvégzendő munka* soraiba
  „Kísérőautó jelzésképe: …” alakban kerül, a településsel, útszámmal és
  szelvénnyel együtt, amit a NAP-adatból vagy kézzel adunk meg.

> A táblarajzok **sematikusak** — a felismerést segítik, nem hivatalos
> KRESZ-ábrák. A kitett tábla mindig a hatályos engedély és a KRESZ szerint
> kell, hogy legyen.

### Nagyítható térkép

Mindhárom térképnézet — a bejárás képernyőjén lévő kis térkép, a
nyomvonal-szerkesztő és az élő kísérés — ugyanúgy kezelhető:

- **két ujjal csippentés** nagyít/kicsinyít,
- **egy ujjal húzás** mozgatja a térképet (a bejárás képernyőjén addig, amíg
  nincs nagyítva, az egyujjas függőleges húzás az oldalt görgeti — nagyítás
  után a térképet mozgatja),
- **dupla koppintás** a megkoppintott helyre nagyít,
- a sarokban lévő **＋ / −** gombok, és a **⤢** gomb visszaáll a teljes
  nyomvonalra,
- asztali gépen az **egérgörgő** nagyít, mindig oda, ahol az egér áll.

A nagyítás **utcaszintig** elmegy akkor is, ha a kiindulás az egész ország
(üres bejárás, otthoni szerkesztés): a térkép csempéi a legnagyobb
szinteken már nagyítva látszanak, de a tájékozódáshoz és a pontos
kattintáshoz elég élesek.

**Kifelé is lehet menni**, nem csak a bejárást befoglaló képig: a görgő és a
**−** gomb a teljes nyomvonal nézeténél jóval távolabbra is enged (kb.
huszonötszörös területre). Erre akkor van szükség, ha a bejárás még rövid —
például két berajzolt szakasz —, és látni kell a környéket, a szomszédos
utakat, vagy egy távolabbi helyre kell elmozdulni. A **⤢ Illesztés** gomb
bármikor visszaugrik a teljes útvonalra.

A nyomvonal-szerkesztőben a dupla koppintás szándékosan nem nagyít: ott a
koppintás jelöli ki a szakaszt és rakja le a berajzolt csúcsokat.

Az élő kísérésben a térkép alapból **követi a saját pozíciót** (📍 gomb). Ha
kézzel elhúzod vagy csippented, a követés kikapcsol — a 📍 gombbal bármikor
visszakérhető, a ⤢ gomb pedig a teljes útvonalat mutatja. A térképi jelölésre
koppintva előjön az ott rögzített anyag.

### A Magyar Közút dokumentumainak kitöltése

A Közút az adott engedélyre kiállított **Word-űrlapokat** küld: *Útvonal
bejárás*, *Útvonal bejárási részletező*, *Itiner*, *Jegyzék* és *Rendkívüli
jegyzék*. Ezek a Közút saját dokumentumai — fejléccel, iktatószámmal, a
szerelvény adataival és a bejárandó útvonallal. Az app **nem írja át őket**,
csak kitölti a kitöltésre váró helyeket, a többi karakter változatlan marad.

A bejárás adatlapján a **📋 Közút dokumentumok kitöltése** gomb nyitja meg:

1. **Fájlok betöltése** — a kapott `.docx` fájlok. Az app a tartalmuk alapján
   felismeri, melyik melyik, és a bejáráshoz menti őket (újratöltés és
   mentés/visszatöltés után is megmaradnak).
2. **Közös adatok** — a bejárást végző(k) neve és elérhetősége, dátum, a
   bejárási nyilatkozat szövege, a kritikus helyszínek vizsgálata, és az
   itiner mezői (kiinduló állomás, indulás, vasúti átkelés, megállók,
   mögöttes forgalom elengedése, érkezés, célállomás, zárási terv). Amit a
   bejárásból tudni lehet — időpontok, kiinduló és célkoordináta, a bejárt
   hossz, a kritikus helyszínek száma —, az előre ki van töltve.
3. **Helyszínek** — **minden rögzített elem egy sor**: a fotók is, nemcsak az
   állapotbejegyzések. Soronként: település, útszám, km szelvény (ezek a
   GPS-ből nem derülnek ki, itt adhatók meg — egy gombbal átmásolhatók a
   többi üres sorba), a leírás (a címből, a mért értékekből, a képre írt
   feliratokból és a megjegyzésből összeállítva), valamint két jelölő:
   *Kerüljön a részletezőbe* és *Jegyzékbe* (elbontandó tábla, érintett
   közúti jelzés — ott a helyreállítás technológiája is megadható). A beírt
   értékek a bejáráshoz mentődnek, legközelebb már ott vannak.
   Ha egy sorhoz nincs megadva település/útszám, a leírás végére a
   **koordináta** kerül, hogy a helyszín akkor is beazonosítható legyen.

   **Az útszám és a km szelvény magától kitöltődik** a beépített országos
   szelvényadatból: ahol az app talál közutat a pont közelében, a sor alatt
   megjelenik, és egy koppintással beírható. Ha egy ponthoz mégsem jön ki
   (nem országos közút, vagy pontatlan volt a GPS), beírható kézzel —
   ebben a sorban vagy az elem adatlapján.

   A sorban az **EOV** koordináta is ott van: a közút felé beadott anyagban
   ez a szokásos hivatkozás.

   > Az átszámítás az EPSG:23700 szokásos paramétereivel dolgozik
   > (somerc vetület, GRS67 ellipszoid, 3 paraméteres HD72-eltolás). A
   > Közút saját adatán ellenőrizve az eltérés **10 cm alatti** — ezt
   > teszt is őrzi.

#### Úthálózati adat (NAP) — az útszám és a szelvény magától

A [Nemzeti Adathozzáférési Pontról](https://napportal.kozut.hu/) (az EU által
előírt, országos adatkapu a közúti adatokhoz) regisztráció után ingyen
letölthető az **országos úthálózat vonalas állománya**, többek között GeoJSON
formátumban. A *Közút dokumentumok* képernyőn betöltve az app minden
rögzített ponthoz kiírja, melyik út melyik szelvényénél van:

- a fájl lehet **WGS84** vagy **EOV** vetületű — az app felismeri és
  átszámítja (ZIP-be csomagolt GeoJSON-t is elfogad);
- a mezőneveket (útszám, kezdő és vég szelvény, település) megpróbálja
  kitalálni — `KEZDOSZELVENY`, `km szelvény -tól`, `szelv_kezd`, `km_from`
  mind megy —, és a *Mezők módosítása* gombbal felül lehet bírálni;
- a szelvény a szakasz kezdő és vég szelvénye közé arányosan osztva, a
  ponthoz legközelebbi útszakaszon mérve adódik („27 km + 387 m”), a sorban
  az is látszik, hány méterre van a pont az úttól;
- egy gombbal minden üres mező kitölthető, soronként is beírható;
- a feldolgozott hálózat a készüléken marad (egyszer kell betölteni, nem
  bejárásonként), és **hálózat nélkül is működik**.

**A szelvény a rögzítés pillanatában rákerül a pontra.** Ha az úthálózati
adat be van töltve, minden felvett helyszín — fotó, hangjegyzet, állapot,
jelzéskép, térképen felvett pont — megkapja az **útszámot, a km szelvényt és
a települést** abban a pillanatban, amikor rögzítjük. Nem kell utólag
kikeresni, és nem vész el, ha később máshol nézzük meg:

- a **listában** a sor alatt ott áll (`🛣️ 81 · 27 km + 387 m`);
- az **adatlapon** külön sorban, a településsel és azzal, hogy hány méterre
  volt a pont az úttól (ez mutatja, mennyire megbízható a hozzárendelés);
- az **élő kísérésben** a figyelt pont mellett;
- a **jegyzőkönyv** minden táblázatában külön *Útszám, szelvény* oszlopként,
  és az elem adatlapján;
- a **GPX** leírásában és a **GeoJSON** `utszam` / `szelveny` / `telepules`
  tulajdonságaiban;
- a **Közút Word-űrlapjain** a helyszínoszlopokban — kitöltés nélkül, mert
  már a bejáráskor megvolt.

Ha az úthálózat csak később kerül be (pl. a bejárás után otthon), a
betöltéskor az app **visszamenőleg is ráírja** a szelvényt minden korábbi
pontra, és kiírja, hány helyszínt pótolt. A hely utólagos javításakor
(*📍 Hely javítása*) a szelvény újraszámolódik.

> A hozzárendelés a ponthoz **legközelebbi** útszakaszra történik, legfeljebb
> 150 méteren belül. Ami ennél messzebb van (telephely, gyárudvar, letérő),
> az szándékosan szelvény nélkül marad, hogy ne kerüljön rá tévesen a
> szomszédos országos út száma. Az adatlapon látszó „az úttól X m” érték
> ennek az ellenőrzésére való. Ha a GPS-fix pontatlan volt (±100 m fölött),
> az adatlap ezt is kiírja — ilyenkor a szomszédos út is lehet a
> „legközelebbi”, érdemes ránézni.

**Online kiegészítéssel, NAP nélkül is.** Ha nincs betöltve a NAP-állomány,
de bekapcsolta az *Online kiegészítést*, az app nyílt térképadatból (OSM)
kikeresi a ponthoz legközelebbi út **útszámát** — ugyanazt a számot, ami a
térképen és a táblán is szerepel. A **szelvényt** a közelben feltérképezett
**kilométerkövekből** becsli, a két legközelebbi kő közé arányosan beosztva.

Ez **becsült érték**, ezért mindenhol meg van jelölve: a lista és a
jegyzőkönyv `≈` jellel írja (`81 · ≈27 km + 387 m`), az adatlap pedig
kiírja, hogy térképadatból származik. Ahol nincs kilométerkő feltérképezve,
ott az app **nem talál ki semmit** — az útszám megvan, a szelvény üresen
marad, és kézzel pótolható.

> A közút felé beadott anyagban a hiteles forrás a NAP-állomány. A becsült
> szelvényt érdemes ellenőrizni, és a helyes értéket az adatlapon beírni —
> a kézzel megadott értéket az app soha nem írja felül.

**Úthálózati adat nélkül is megadható kézzel.** Az elem adatlapján a
**🛣️ Útszám, szelvény** gombbal beírható az útszám, a szelvény és a
település — ez kell akkor, ha nincs (még) betöltve a NAP-állomány, és akkor
is, ha a hálózatból kapott érték rosszul talált rá. A szelvény beírható
`27+387`, `27,387` vagy `27 km + 387 m` alakban is, az app egységesíti. A
kézzel megadott értéket az app nem írja felül: sem az úthálózat betöltése,
sem a hely utólagos javítása nem bántja, és az adatlapon jelzi, hogy kézi
adatról van szó. Innen megy tovább a jegyzőkönyvbe, az exportokba és a
Közút-űrlapokba is.

Minden dokumentum kártyáján látszik, **mi fog belekerülni** („Bekerül: 2 sor
az elvégzendő munkákhoz · dátum”), és ott a saját **Kitöltés** gombja: egy
koppintás, egy letöltés. (A böngészők az egymás után érkező letöltéseket
blokkolhatják, ezért érdemes egyesével; a *Mind kitöltése* gomb is megvan, de
ilyenkor engedélyezni kell a több fájl letöltését.) Kitöltés után a kártya
kiírja, hány helyen írt bele az app.

| Dokumentum | Mi kerül bele automatikusan |
|---|---|
| Útvonal bejárás | a bejárást végzők neve, a bejárási nyilatkozat, a kritikus helyszínek vizsgálata, dátum |
| Részletező | az *Elvégzendő munka* és a *Jegyzék* táblázat sorai, és a **fényképek** a „Fényképfelvétel a kritikus helyszínekről” rész alá, sorszámmal, helyszínnel, időponttal |
| Jegyzék | az elbontandó táblák, jelzések sorai (helyszín, megnevezés, technológia) |
| Itiner | kiinduló állomás, indulás és érkezés időpontja, megállók, zárási terv |
| Rendkívüli jegyzék | a **szállítás közben** (élő kísérésben) rögzített események: helyszín, időpont, leírás, jelleg |

A kész fájlok Wordben megnyithatók, kézzel tovább szerkeszthetők,
nyomtathatók és a Közút felé beadhatók. Ha egy adat nem derül ki a
bejárásból, a dokumentumban üresen marad — a Word-ben pótolható.

> Az app csak a kitöltésre váró helyeket írja: a táblázatok üres sorait, a
> pontozott kitöltőhelyeket és a feliratok alatti helyet. A Közút minden
> eredeti szövege, képe és formázása a helyén marad; ezt teszt ellenőrzi
> (az eredeti dokumentum minden szövegdarabjának meg kell lennie a
> kitöltöttben is).

#### Szintbeni vasúti átjárók (OpenStreetMap)

A NAP adatban **nincs** szintbeni vasúti átjáró — csak vasúti híd, az egész
országban négy. Pedig túlméretes szerelvénnyel az átjáró külön kockázat:
felsővezeték alatt magassági korlát van, a bukkanón a hosszú, alacsony
rakomány felülhet, elakadásnál pedig azonnal értesíteni kell a vasutat.

Ezért az átjárók az **OpenStreetMapből** jönnek (ODbL), külön rétegként:

- az `eszkozok/vasutiatjarok.mjs` Overpassal letölti az ország összes
  szintbeni átjáróját, és tömör, oszlopos JSON-ná alakítja
  (`adatok/vasutiatjarok.json`); a *Vasúti átjárók frissítése (OSM)*
  munkafolyamat havonta lefuttatja és beküldi;
- az állomány az apppal együtt érkezik, tehát **internet nélkül is megy**;
- az *Elfér a szerelvény?* ablak külön dobozban kiírja az útvonal menti
  átjárókat, **NAP-útszámmal és szelvénnyel** (`M1 · 99 km + 975 m`), a
  vasútvonal számával, az üzemeltetővel, a sorompó fajtájával és a
  vágányszámmal; a villamosított sorok ki vannak emelve;
- a sorra koppintva a térkép rááll az átjáróra.

> **Amit az adat nem tud.** A felsővezeték **magassága nincs benne** — a
> `villamosított` jelzés annyit mond, hogy van felsővezeték, nem azt, hogy
> milyen magasan. A hiteles forrás a helyszíni magassági tábla, magas
> rakománynál pedig a vasúttársaság feszültségmentesítése kell. Közösségi
> adat: a hely jó, de a biztosítás módja hiányozhat vagy elavulhat, és
> elakadás esetén mindig a **helyszíni táblán lévő számot** kell hívni.

A tárolóban `adatok/vasutiatjarok.json` kezdetben üres helyőrző (`darab: 0`),
hogy ne legyen hiányzó fájl; az első munkafolyamat-futás írja felül. Amíg
üres, az app egyszerűen nem mutat átjárót.

#### Honnan jöhet még adat: VU és MTR

Az OSM-es réteg két dolgot nem tud, és mindkettő pont a túlméretes
szállításnál számít: **a felsővezeték magasságát**, és hogy **elakadás
esetén kit kell értesíteni**. Két forrás jöhet szóba.

**A MÁV Végrehajtási Utasításai (VU)** nyilvánosak, vonalanként letölthetők
a mavcsoport.hu-ról, és tartalmazzák az útátjárók táblázatát (vasúti
szelvényszám, sorompó jelölése, biztosítás módja, keresztezett közút,
„Visszajelentés helye”), valamint külön táblázatban a forgalomirányító
központok telefonszámát. Az `eszkozok/vu-atjarok.mjs` ezeket szedi ki:

```sh
node eszkozok/vu-atjarok.mjs --lista      # mely VU-k érhetők el
node eszkozok/vu-atjarok.mjs --mind       # letöltés + feldolgozás
node eszkozok/vu-atjarok.mjs valami.pdf   # egy fájl, kiírva
```

A szövegkinyeréshez a `pdftotext` kell (`apt-get install -y poppler-utils`).
A bizonytalanul kiolvasott sorokat `bizonytalan: true` jelöli — a PDF
cellái szó közepén is eltörnek, és nem találgatunk helyettük.

Az országos futás eredménye (`dokumentumok/vu-atjarok.json`, 2026-12-13):
**154 VU, 1632 útátjáró, 56 vasútvonal.**

> **Ez az adat háttéranyag: az app NEM jeleníti meg.** Három okból, és
> mindhárom mérésből jött:
>
> 1. **Nincs benne koordináta.** A VU vasúti szelvényben mér, az app
>    közútiban; a kettő nem váltható át. Átjáróra illeszteni nem tudjuk.
> 2. **A közútszám szerinti párosítás nem működik.** A 1632 sorból
>    mindössze **105** (6%) ad útszámot — a nyíltvonali átjárók többsége
>    jelöletlen földút.
> 3. **A vonalszám szerinti párosítás sem elég.** A forgalomirányító
>    telefonszáma 33 vonalra jön ki, de egy vonalon több központ is
>    osztozik, és a kinyert névből nem derül ki, melyik szakaszhoz
>    tartozik. Elakadáskor rossz számot kiírni rosszabb, mint semmit:
>    a helyszíni táblán lévő szám az irányadó, és az mindig ott van.
>
> A 1632 sorból 599 `bizonytalan: true` jelölést kapott (a PDF-cellák
> eltörése miatt). A fájlnévből olvasott vonalszám is csak közelítés.
> Az anyag arra jó, hogy egy konkrét engedély előkészítésekor kézzel
> bele lehessen nézni — és hogy látsszon, mi hiányzik az MTR-ből.

**A hiteles, koordinátás nyilvántartás a MÁV Térinformatikai Rendszere
(MTR)**, amit a MÁV Pályaműködtetési Zrt. kezel. Nem letölthető, de
közérdekű adatigényléssel kikérhető. A kész levél:
[`dokumentumok/mtr-adatigenyles.md`](dokumentumok/mtr-adatigenyles.md) —
csak a nevet és az e-mail-címet kell beleírni.

### Pontos nyomvonal térképen (önálló térképfájl)

A bejárás adatlapján a **🗺️ Pontos nyomvonal térképen** gomb egy **önálló
HTML-térképet** készít és nyit meg: a ténylegesen bejárt vonal utcákkal,
településekkel, nagyítható és mozgatható, a rögzített elemek számozott
pöttyként — koppintásra kiírja, mi van ott, és merre nézett a kamera.

A fájl elküldhető (e-mailben, pendrive-on), és bármelyik böngészőben
megnyílik. **Az alaptérkép bele van csomagolva**, ezért hálózat nélkül is
látszik, és a fájl semmit nem kér a térképszolgáltatótól. (Ez nem kényelmi
kérdés: a saját gépről megnyitott fájl kéréseit az OpenStreetMap nyilvános
csempeszervere elutasítja — *„Access blocked: App is not following the tile
usage policy”* —, mert ott már nincs hivatkozó oldal. A csempéket ezért az
app gyűjti be a fájl készítésekor.)

A csomag az egész útvonalat lefedi áttekintő szinteken, a rögzített elemek
körül pedig utcaszinten is; amire nem jutott csempe, ott a fölöttes szint
nagyítódik ki (elmosódottan, de a tájékozódáshoz elég). Egy 140 km-es,
20 elemes bejárásnál ez nagyjából 180–190 csempe, néhány MB.

> Korábban ez a gomb a geojson.io oldalra vitte át az adatot a hivatkozásban.
> Az külső oldal: hosszabb nyomvonalnál elvágta az adatot
> („Unterminated string in JSON…”), ezért készít most az app saját fájlt.

### HTML-jegyzőkönyv a közút felé

A *Riport (HTML)* gomb **egyetlen, önálló fájlt** készít: térképpel, a
szerelvény adataival, összegzéssel, táblajegyzékkel, állapottáblázattal, az
elvetett és berajzolt szakaszokkal, majd sorszámozva minden rögzített elemmel
— a jelölt fotókkal, a hangfelvételekkel és (választhatóan) a videókkal
**beágyazva**. Külső hivatkozás nincs benne: e-mailben elküldve vagy
pendrive-on átadva is ugyanazt mutatja, és bármelyik böngészőből **PDF-be
nyomtatható**.

Készítéskor választható, mi kerüljön bele: teljes méretű fotók vagy csak
kisképek, hangjegyzetek igen/nem, videók igen/nem (ez utóbbi dönti el a
fájlméretet).

**A jegyzőkönyv térképe nem vaktérkép**: utcákkal, településekkel együtt
készül. Az alkalmazás a kép elkészítése előtt bevárja az alaptérkép csempéit
(akkor is, ha a szerkesztőben épp vázlatnézet volt bekapcsolva), ezért tart
pár másodpercig. Ha nincs hálózat és korábban sem töltődött le a terület, a
jegyzőkönyv ezt **kiírja a térkép alá** — így nem marad észrevétlen.

**A számok megmutatják, hol vannak, és kattinthatók.** A táblázatok sorszámai
rajta vannak a térképen is, ugyanazzal a jelöléssel — a térképi számra
kattintva a jegyzőkönyv a megfelelő sorra ugrik (és kiemeli):

| Jel | Mit jelöl |
|---|---|
| kék **1**, **2**, … | rögzített elem (fotó, hang, videó, jegyzet, állapot) — a számra kattintva a jegyzőkönyvben az adatlapjára ugrik |
| narancs **E1**, **E2**, … | elvetett szakasz |
| zöld **B1**, **B2**, … | berajzolt szakasz |

A táblázatokban a koordináta is szerepel, így a térképi jel mellett
számszerűen is visszakereshető a hely.

**Minden elemhez helyszínrajz tartozik**: a fotó mellett egy kis
térképkivágat mutatja, hol készült, és — ha az app tudta az irányt — merre
nézett a kamera (kék nyíl). Ez a jegyzőkönyv készítésekor kikapcsolható
(*Helyszínrajzok* → *Kihagyva*), ha gyorsabban kell elkészülnie.

**A fotók kisebb méretben jelennek meg, kattintásra teljes képernyőn
nyílnak** — a jegyzőkönyvben nem kell görgetni a nagy képek között.
Nyomtatáskor (PDF) a kisebb méret kerül a lapra.

### Élő kísérés a valós szállítás során

A kész bejárás nem csak jegyzőkönyv: a szállítás napján **navigációs
segédként** használható. A bejárás képernyőjén az *🚚 Élő kísérés* gombbal
indul, és utána magától dolgozik — nem kell kézzel keresgélni, hol mit
rögzítettünk.

Amit a kísérés közben mutat:

- **Térkép a saját pozícióval**: a nyomvonal, a figyelt pontok és egy kék
  jelölő, amely a haladási irányba fordul.
- **„Következő 4 pont”** távolsággal, 🎙️/🎬 jelzéssel — bármelyikre
  koppintva azonnal előjön az ott rögzített anyag.
- **Riasztás közeledéskor**: a beállított hatótávon (150 / 300 / 500 m)
  belülre érve rezeg, rövid hangjelzést ad, és felugrik az adatlap — a
  **hangjegyzet magától elindul**, mellette a fotó, a videó, a beírt méretek
  és a kameairány. Egy pont csak egyszer szól, hogy ne zavarjon.
- **Csak kritikus pontok** jelölővel szűkíthető a figyelt kör (a mérettel
  rögzített helyekre és a *figyelendő* / *kritikus* állapotokra).
- **Letérés jelzése**: ha 200 m-nél messzebbre kerülünk a jóváhagyott
  nyomvonaltól, figyelmeztet, és kiírja, mennyire tértünk le.

Menet közbeni rögzítés: az alsó sor négy gombjával (*Fotó*, *Videó*,
*Hangjegyzet*, *Állapot / tábla*) ugyanúgy felvehető új észrevétel — ha
például egy kritikus fordulóban azóta megsérült a tábla. Ezek az elemek
**„szállítás közben rögzítve”** megjelölést kapnak, így a jegyzőkönyvben és a
listában elkülönülnek a bejáráskori anyagtól. Amit most rögzítünk, arra a
kísérés nem riaszt vissza.

> A kísérés friss GPS-mérést kér (nem fogadja el a böngésző gyorsítótárából
> az előző helyszín koordinátáját), ezért indításkor nem riaszt olyan pontra,
> amit már elhagytunk. A képernyőt ébren tartja; a térkép a bejáráskor
> letöltött csempékből offline is kirajzolódik.

### A nyomvonal utólagos szerkesztése

A kísérőautó útja nem feltétlenül a jóváhagyandó útvonal: akadály miatt vissza
kellett fordulni, kerülőt kellett keresni. Ezt utólag, térképen lehet rendbe
tenni — a *Nyomvonal szerkesztése* gombbal.

- **↩️ Innen fordultunk vissza — egy koppintás.** A leggyakoribb esetre ez a
  gyors út: koppintson a nyomvonalon oda, ahol visszafordultak, majd nyomja meg
  a gombot. Az app a fordulóponttól kifelé haladva magától megkeresi a teljes
  zsákutcát — az odafelé és a visszafelé utat is —, egészen a becsatlakozásig,
  megmutatja kijelölve, és csak az indoklást kérdezi meg. Nem kell az A és B
  pontot külön beállítani.
- **Szakasz kijelölése kézzel**: koppintson a nyomvonalra a szakasz elejénél,
  majd a végénél (az **A** és **B** fogópont jelzi). A két csúszkával pontosan
  ráhangolható. Két ujjal nagyíthat, húzással mozgathatja a térképet.
- **Elvetett szakasz**: a kijelölés kikerül a hivatalos útvonalból, de
  **benne marad a felvételben** — szaggatott narancs vonallal, a megadott
  indoklással együtt (pl. „3,8 m magasságkorlát a hídnál”). Bármikor
  visszaállítható érvényesre.
- **Törlés**: ha az adatra nincs szükség, a kijelölt pontok véglegesen
  törölhetők.

**Útvonal rajzolása a térképre.** Ha a helyes kerülőn a kísérőautó egyáltalán
nem ment végig, nincs róla GPS-nyom — ilyenkor a *✏️ Útvonal rajzolása*
móddal közvetlenül a térképre rajzolható (tervezéskor ugyanígy). Koppintson sorban a szakasz
pontjaira; a meglévő nyomvonal (vagy egy másik berajzolt szakasz) közelében a
csúcs automatikusan **odailleszkedik**, így hézag nélkül csatlakozik. A
**🛣️ Úthoz illesztés** bekapcsolva a koppintásokat az útra teszi, és a
köztük lévő útvonalat az úthálózat szerint rajzolja ki (lásd *Az útvonal
magától az útra illeszkedik*). A *↶ Vissza* (asztali gépen `Ctrl+Z`) egy
pontot visszavon, a *✓ Szakasz kész* (vagy `Enter`) menti névvel és
megjegyzéssel. A kész
szakasz zölden jelenik meg, a listából kijelölhető, átnevezhető és törölhető.

Ami ilyenkor a helyére kerül:

- a **Táv** mező az **érvényes** útvonal hosszát mutatja, a bejárt teljes út
  külön sorban szerepel az adatlapon;
- a bejárás adatlapján felsorolva látszik minden elvetett szakasz az
  indoklásával;
- a **Pontos nyomvonal térképen** gomb a ténylegesen bejárt vonalat nyitja
  meg egy önálló térképfájlban, utcákkal (a Google Maps útvonaltervezője
  ezzel szemben csak pontokat kap és maga tervez utat — ezért az külön,
  *közelítő* jelöléssel szerepel);
- a **GPX** fő nyomvonala csak az érvényes útvonalat tartalmazza (ott, ahol
  elvetett szakasz szakítja meg, új `trkseg` kezdődik), az elvetett részek
  pedig külön, elnevezett nyomvonalként maradnak a fájlban (`<type>rejected</type>`),
  ahogy a berajzolt szakaszok is (`<type>drawn</type>`);
- a *Megnyitás térképen* is csak az érvényes útvonalat viszi át.

---

## Indítás

Az alkalmazás statikus fájlokból áll, de **nem működik `file://` protokollról**
(ES-modulok és service worker miatt), és a kamera / mikrofon / GPS csak
`https://`-en vagy `localhost`-on érhető el.

### Helyben

```bash
cd utvonalbejaras
python3 -m http.server 8000
# majd: http://localhost:8000
```

### Telefonon (ajánlott)

Tegye ki a mappát bármilyen HTTPS-es helyre — például GitHub Pages
(Settings → Pages → a repó main ága), ekkor az app a
`https://<felhasználó>.github.io/<repó>/utvonalbejaras/` címen érhető el.
A böngésző menüjéből **„Hozzáadás a kezdőképernyőhöz”** — ezután
külön alkalmazásként, teljes képernyőn, offline is indul.

### Saját domainnel (www.utvonalbejaras.hu)

A `.github/workflows/kiadas-utvonalbejaras.yml` munkafolyamat minden `main`
ágra érkező változtatás után újra közzéteszi az oldalt, úgy, hogy **az app a
domain gyökerébe** kerül (az átlagsebesség-oldal a korábbi
`/atlagsebesseg/` útvonalon marad). Külön feltöltés nincs: `git push` →
pár perc → éles.

Egyszeri beállítás a repóban:

1. **Settings → Pages → Source: „GitHub Actions”** (ez kapcsolja át a
   kiadást a munkafolyamatra; enélkül az első futás hibára fut)
2. **Settings → Pages → Custom domain:** `www.utvonalbejaras.hu`
3. **Enforce HTTPS** bekapcsolva (a tanúsítvány magától elkészül)

A domain szolgáltatójánál:

| Név | Típus | Érték |
|---|---|---|
| `www` | CNAME | `<felhasználó>.github.io.` |
| `@` | A | `185.199.108.153` |
| `@` | A | `185.199.109.153` |
| `@` | A | `185.199.110.153` |
| `@` | A | `185.199.111.153` |

> **Figyelem: a tárolt adat a címhez tartozik.** A böngésző minden
> webcímhez külön tárolót ad, ezért a régi (`github.io`-s) címen rögzített
> bejárások **nem jelennek meg** az új domainen. Mielőtt átáll, a régi
> címen készítsen *Teljes mentés (JSON)* fájlt, és az új címen töltse
> vissza. Ugyanez igaz a kezdőképernyőre kitett alkalmazásra: az új címet
> egyszer újra ki kell tenni.

### Egyfájlos változat (gyors megnézéshez)

```bash
node build-single.mjs      # -> utvonalbejaras-egyfajlban.html
```

A szkript egyetlen HTML-fájlba fűzi a teljes appot (CSS, JS, ikon beágyazva),
így megosztható vagy e-mailben elküldhető. A funkciók ugyanazok, de a kamera,
a GPS és a mikrofon itt is csak `https://`-en vagy `localhost`-on érhető el,
ezért éles használatra a rendes, több fájlos verzió való.

### Engedélyek

Első használatkor a böngésző kéri a **helymeghatározás**, a **kamera** és a
**mikrofon** engedélyét. Enélkül az adott funkció nem működik, a többi igen.

---

## Használat menete

1. **Új bejárás indítása** — adja meg a szerelvény adatait (hossz, szélesség,
   magasság, össztömeg, tengelyterhelés, rendszám). Ezek később a keresésben is
   szerepelnek, és rákerülnek az exportra.
2. **Nyomvonal rögzítése** — indulás előtt nyomja meg. Az app 4 méterenként
   rögzít pontot, és kiszűri a 50 m-nél pontatlanabb méréseket.
   Menet közben tartsa nyitva az alkalmazást (a képernyőt igyekszik ébren tartani).
3. **Menet közben**: *Fotó*, *Hangjegyzet*, *Jegyzet*, *Pont jelölése*.
   Minden elem megkapja az aktuális koordinátát, és megjelenik a nyomvonalon
   (a térképvázlaton a pöttyre koppintva közvetlenül megnyílik).
4. **Fotó jelölése**: rajz, méretvonalak a beírt értékkel, útirány-nyíl, feliratok.
5. **Rögzítés leállítása** — a nyomvonal és a statisztika mentődik.
6. **Export**: GPX (bármely térképprogramba betölthető) vagy teljes JSON mentés,
   amely a fotókat és a hangfelvételeket is tartalmazza, és a
   *Mentés visszatöltése* gombbal másik készüléken is megnyitható.
7. **A szállítás napján**: *🚚 Élő kísérés* — ugyanazt a bejárást használva az
   app szól a kritikus helyek előtt, lejátssza a hangjegyzetet, és menet közben
   új észrevétel is rögzíthető.

---

## Alaptérkép (OpenStreetMap)

A nyomvonal mögött **valódi térkép** jelenik meg utcákkal, településekkel —
OpenStreetMap-csempékből, külső térképkönyvtár nélkül, közvetlenül ugyanarra a
vászonra rajzolva. Terepen ez dönti el, hogy egy jelölés melyik útra esik.

- **Be/ki kapcsolható** a nyomvonal-szerkesztő fejlécében (*Térkép* ↔ *Vázlat*).
  A beállítás megjegyződik. Kikapcsolva marad a korábbi, adatforgalom nélküli
  vázlat méretaránnyal és északjelzéssel.
- **Ami letöltődött, offline is megmarad**: a csempék külön gyorsítótárba
  kerülnek, így a már megnézett terület hálózat nélkül is látszik. Ez a
  gyorsítótár az alkalmazás frissítésekor sem törlődik.
- **Nagyítás**: két ujjal, egérgörgővel vagy a +/− gombbal; az app a
  nagyításhoz illő csempeszintet kéri le.
- A térkép forrása fel van tüntetve a vásznon (*© OpenStreetMap
  közreműködők*), ahogy a licenc megköveteli.

### Saját csempeszerver (céges használathoz ajánlott)

Alapértelmezés az OSM nyilvános csempeszervere, ami **közösségi erőforrás**:
alkalmi használatra rendben van, rendszeres céges terheléshez viszont saját
vagy fizetős szolgáltató való. Átállítani a böngésző konzoljában lehet:

```js
localStorage.setItem('tileUrl', 'https://sajat-szerver.hu/{z}/{x}/{y}.png');
```

Ilyenkor a csempekérések oda mennek. Fontos: bekapcsolt térkép esetén a
csempeszerver látja, melyik területet nézi — a bejárás adatai (fotók, jegyzetek,
koordináták) viszont **továbbra sem hagyják el a készüléket**.

## Térképes megjelenítés és útvonaltervezés

Ez két különböző dolog, és érdemes szétválasztani:

| Cél | Eszköz | Pontkorlát |
|---|---|---|
| A bejárt vonal megnézése az appban | beépített OSM-alaptérkép | nincs |
| A bejárt vonal megosztása, nagy képernyőn | *Pontos nyomvonal térképen* (önálló HTML-térkép) | nincs |
| Navigáció a bejárt vonal mentén, terepen | **GPX export** → OsmAnd, Organic Maps | nincs |
| Új útvonal terveztetése | *Útvonalterv Google Maps* | **max. 9 köztes pont**, és újratervez |

A Google Maps hivatkozásos felülete legfeljebb 9 köztes pontot fogad, és a
megadott pontok között a saját útvonalát tervezi meg — ezért ott *közelítő*
jelzéssel szerepel. Ha a pontos vonalat kell követni menet közben, a **GPX
exportot** töltse be egy olyan navigációs alkalmazásba, amely nyomvonalat
tud követni (OsmAnd, Organic Maps): ezek pontszám-korlát nélkül kezelik a
nyomvonalat, és offline térképpel is működnek.

## Helyadatok megbízhatósága

A dokumentáció csak akkor ér valamit, ha a koordináta oda tartozik, ahová
állítja. Ezért:

- **Friss mérés minden elemhez.** Rögzítés közben a nyomvonal utolsó, 10
  másodpercnél nem régebbi fixe használható; egyébként új mérés indul, tárolt
  koordináta elfogadása nélkül. Ha csak tárolt fix érhető el, az elem
  „GPS, tárolt mérés” jelölést kap.
- **Importált képeknél a felvétel helye számít.** Galériából behozott
  fotóknál az app kiolvassa a kép EXIF-adatából a készítés helyét és idejét —
  nem a behozatal pillanatnyi helyét használja. Ha nincs EXIF-adat, az elem
  helyadat nélkül marad, és ezt jelzi is.
- **Kézi helymegadás.** Az elem adatlapján a *Hely megadása / javítása*
  gombbal a koordináta beírható, átvehető friss méréssel, vagy a nyomvonal
  időben legközelebbi pontjáról.
- Az adatlapon mindig látszik, **honnan** való a koordináta és mekkora a
  mérési pontosság.

### GPS-kimaradás

Ha a jel hosszabb időre elveszik (2 percnél tovább, és közben 250 méternél
nagyobbat ugrik a pozíció), vagy a rögzítést leállítják és később
újraindítják, a köztes szakaszt nem jártuk be igazolhatóan. Az ilyen rész
**pontozott, halvány vonalként** jelenik meg, **nem számít bele** a bejárt
távba, az adatlapon külön sorban szerepel, a GPX-ben és a GeoJSON-ban pedig
ott megszakad a nyomvonal. Így nem keletkezik légvonalbeli „szellemút”.

## Biztonsági mentés

Az adatok a böngésző helyi adatbázisában vannak — a böngészőadatok törlése
mindent visz. Ezért a bejárás adatlapján mindig látszik a **mentés állapota**:
mikor készült utoljára teljes mentés, és változott-e azóta bármi. A sávra
koppintva azonnal kiírható a JSON mentés; a rögzítés leállításakor az app
emlékeztet is rá.

## Licencelés

Az alkalmazás **szerver nélkül** ellenőrzi a jogosultságot: a licenckulcsot a
kiadó privát kulcsával aláírják, az app pedig a beágyazott nyilvános kulccsal
ellenőrzi — offline, a készüléken.

**Őszintén a korlátairól:** mivel a kód a felhasználó készülékén fut, aki ért
hozzá, ki tudja kerülni. A védelem igazi ereje nem a zár, hanem a **névre
szólóság**: a licencelt cég neve rákerül a jegyzőkönyvre, licenc nélkül pedig
nagy „PRÓBAVERZIÓ” vízjelet kap. Egy fuvarozó nem ad be a közútnak olyan
jegyzőkönyvet, amin más cég neve vagy ez a felirat szerepel.

### Állapotok

| Állapot | Mit tud |
|---|---|
| **Nincs beállítva** (`PUBLIC_KEY = null`) | Minden korlátozás nélkül — a licencelés ki van kapcsolva |
| **Próbaverzió** (nincs kulcs) | 1 bejárás; a jegyzőkönyv „PRÓBAVERZIÓ” vízjelet kap |
| **Érvényes licenc** | Minden; a jegyzőkönyvön a cég neve és a lejárat |
| **Lejárt licenc** | Új bejárás nem indítható; a jegyzőkönyv „LEJÁRT LICENC” vízjelet kap |

**Alapelv:** a lejárt licenc **soha nem zárja ki a felhasználót a saját
adataiból.** Minden korábbi bejárás megnyitható, és a GPX, a GeoJSON meg a
teljes JSON mentés minden állapotban működik. Csak az *új* munka és a
hivatalosnak látszó jegyzőkönyv van licenchez kötve.

### Kulcspár készítése (egyszeri)

```bash
node eszkozok/licenc.mjs kulcspar
```

A **privát** kulcs a tárolón kívülre kerül (`licenc-privat.json`, a
`.gitignore` kizárja), a **nyilvános** kulcs pedig beíródik a
`js/licenc-kulcs.js` fájlba. A privát kulcsot őrizd meg: ha elveszik, a már
kiadott licencek érvényben maradnak, de újat csak új kulcspárral tudsz
kiadni — ami viszont a régieket érvényteleníti.

### Licenc kiadása ügyfélnek

```bash
node eszkozok/licenc.mjs kiad --ceg "Példa Fuvar Kft." --lejarat 2027-12-31
node eszkozok/licenc.mjs ellenoriz "UB1.…"      # mit tartalmaz, érvényes-e
```

A kapott szöveget az ügyfél az alkalmazásban illeszti be: **Bejárások →
a licencsáv → Licenckulcs**. Internet nem kell hozzá, és a készüléken marad.

### Mire figyelj, ha eladod

- A **tároló legyen privát**, és a fizetős változat ne legyen elérhető
  nyilvános címen. Publikus tárolóból bárki elviheti az egészet.
- Ügyfelenként érdemes **saját példányt** átadni (`node build-single.mjs`),
  nem közös linket.
- A **térképcsempék** forrása ma az OSM közösségi szervere, ami üzleti
  terhelésre nem való — fizetős terméknél saját vagy vásárolt szolgáltató kell.

## Adatkezelés

- Minden adat a böngésző **IndexedDB** tárolójában marad, a készüléken.
- Az app kéri a tartós tárolást (`navigator.storage.persist`), hogy a böngésző
  ne törölje a felvételeket helyszűke esetén.
- A fotók mentés előtt max. 2000 képpontra zsugorodnak (kb. 300–600 kB / kép),
  hogy egy hosszabb bejárás is elférjen.
- A *Teljes mentés (JSON)* a fotókat, a hangjegyzeteket, a **videókat** és a
  Közúttól kapott Word-űrlapokat is tartalmazza — videóval ez nagy fájl lesz.
- Külső oldalt csak az *Útvonalterv Google Maps* és az elemek *Térképen*
  gombja nyit — ezek koordinátákat adnak át a Google-nek. A *Pontos nyomvonal
  térképen* saját fájlt készít: a bejárás adata nem hagyja el a készüléket, és
  a kész fájl sem kér semmit a hálózattól (az alaptérkép bele van csomagolva).
- Az **online kiegészítés** (ha bekapcsolja) a pontok koordinátáit elküldi a
  nyilvános útvonaltervezőnek (`router.project-osrm.org`) és a nyílt
  térképadat lekérdezőjének (`overpass-api.de`). Más nem megy ki: se a
  bejárás, se a fotók, se a jegyzetek. Alapból ki van kapcsolva, és bármikor
  kikapcsolható a kezdőképernyőn.
- A **tárolt adat a címhez tartozik**: amit a `github.io`-s címen rögzített,
  az a saját domainen nem jelenik meg. Átálláskor a régi címen készítsen
  *Teljes mentés (JSON)* fájlt, és az újon töltse vissza.
- A böngészőadatok törlése a bejárásokat is törli — fontos anyagot mentsen ki
  JSON-ba vagy GPX-be.

## Fájlszerkezet

```
utvonalbejaras/
├── index.html              felület váza
├── manifest.webmanifest    PWA leíró
├── sw.js                   offline gyorsítótár
├── css/app.css             megjelenés (sötét/világos témával)
├── icons/                  alkalmazásikonok
└── js/
    ├── app.js              képernyők, bejárások, elemek, keresés, export
    ├── db.js               IndexedDB (sessions / points / items)
    ├── geo.js              GPS-rögzítés, távolság, nyomvonalrajz, GPX
    ├── editor.js           fotó-jelölő (rajz, méret, útirány-nyíl, szöveg)
    ├── tiles.js            OSM-csempék betöltése és offline tárolása
    ├── compass.js          kameairány a készülék tájolásérzékelőjéből
    ├── report.js           önálló HTML-jegyzőkönyv összeállítása
    ├── kiseres.js          élő kísérés a szállítás során (közelségi riasztás)
    ├── terkepnezet.js      nagyítás/mozgatás a térképes vásznakon
    ├── terkepfajl.js       önálló, nagyítható HTML-térkép a nyomvonalról
    ├── docx.js             Word-fájlok (.docx) kibontása, kitöltése, mentése
    ├── eov.js              GPS ↔ EOV átszámítás (EPSG:23700)
    ├── uthalozat.js        NAP úthálózati adat: betöltés, útszám- és szelvénykeresés
    ├── utadat.js           útszám és szelvény: a Közút hídjából, vagy nyílt térképadatból
    ├── utvonalterv.js      online útkövetés (a rajzolt vonal az utat követi)
    ├── kozut.js            a Közút űrlapjainak kitöltése a bejárás adataiból
    ├── media.js            képzsugorítás, bélyegkép, hangfelvétel
    └── ui.js               modális ablakok, értesítés, letöltés
```

## Korlátok

- **Lezárt képernyővel nem lehet rögzíteni.** Ha a képernyő lezár vagy más
  alkalmazásra vált, a böngésző felfüggeszti az oldalt, és a GPS-figyelés
  leáll; erre a webes platformon nincs megoldás. Amit az app tud: ébren
  tartja a képernyőt, és rögzítés közben felkínálja a **🌙 Képernyő
  elsötétítése** gombot — ilyenkor a kijelző szinte fekete (sokkal kevesebbet
  fogyaszt), a mérés viszont fut tovább, és a táv folyamatosan látszik.
  Valódi háttérrögzítéshez az appot natív alkalmazásba kellene csomagolni.
  Ugyanez igaz az **élő kísérésre**: a riasztásokhoz az appnak előtérben kell
  lennie (a képernyőt ébren tartja), ezért kísérés közben érdemes a telefont
  töltőre/tartóra tenni.
- Alaptérkép csak hálózaton tölthető le; offline az marad meg, amit korábban
  már megnézett (a csempék tárolódnak).
- Az iOS Safari a hangfelvételt `audio/mp4`, a Chrome `audio/webm` formátumban
  menti — mindkettő lejátszható az appban és exportálható.
