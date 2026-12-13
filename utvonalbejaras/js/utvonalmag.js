// Útvonaltervező mag — felület nélkül.
//
// Ez a modul mindazt tudja, ami egy túlméretes szállítmány útvonalának
// összerakásához kell, de SEMMIT nem tud a képernyőről: nincs benne gomb,
// párbeszéd, térkép. Így más alkalmazás is használhatja anélkül, hogy
// bármit újra kellene építenie.
//
// Mit ad:
//   • a Közút engedélyén lévő QR-kód kiolvasása (kép, vágólap, kamera),
//   • a QR mögötti Közút-terv letöltése (Naviter) — valódi úton, méterre,
//   • a szelvénylistából („51 179 -> 159 km”) vonal a NAP országos
//     szelvényadatából, csomóponti és belterületi átvezetéssel,
//   • bármely ponthoz az útszám és a km szelvény,
//   • hidak, teherbírás, magasság- és súlykorlátozások az útvonalon,
//   • határátkelők és mérőállomások,
//   • nyomvonal ráillesztése a valódi úthálózatra.
//
// Használat:
//
//   import { utvonalMag } from './utvonalmag.js';
//   const mag = await utvonalMag();                   // beépített NAP adat
//   const terv = await mag.qrKepbol(fajl);            // QR → Közút terve
//   const epitett = await mag.szelvenyekbol(szoveg);  // szakaszlista → vonal
//   const hol = await mag.utszamPonthoz(47.37, 18.19);
//
// Adatforrás: Nemzeti Adathozzáférési Pont (NAP), CC BY 4.0. A
// forrásmegjelölés kötelező — lásd `mag.forras()`.

import {
  lookupRoad, routeBetween, findPlace, parseKijeloltUtvonal, utvonalSzelvenyekbol, pointOnRoad, utIndexe,
  utvonalEgyUton, szelvenyMeters, buildNetwork, NAP_FORRAS,
} from './uthalozat.js';
import { beepitettAdat } from './orszagos.js';
import { szakaszAdat, szakaszInfo, utkozesek, szelvenySzoveg, szakaszAdatKeszult } from './szakaszadat.js';
import { naviterTerv, naviterHivatkozas, naviterAlapAllit } from './naviter.js';
import { qrKepbol, qrVagolaprol, qrKamera, qrValasztassal } from './qr.js';
import { snapOnline, routeOnline, illesztOnline } from './utvonalterv.js';
import { utcaVonal } from './utcak.js';
import { hatarPont, hatarPontok, meroUtvonalon, meroAllomasok } from './hatarpont.js';
import { vasutAdat, vasutAdatKeszult, vasutAdatDarab, atjarokUtvonalon, atjaroPontnal, atjaroSzoveg } from './vasut.js';
import { wgs84ToEov, eovToWgs84, formatEov } from './eov.js';
import * as db from './db.js';

/* --------------------------------------------------------------- mérés */

const FOK = Math.PI / 180;

/** Két pont távolsága méterben. */
export function tavolsag(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return 0;
  const dLat = (b.lat - a.lat) * FOK;
  const dLon = (b.lon - a.lon) * FOK;
  const kLat = 6371000;
  const x = dLon * Math.cos(((a.lat + b.lat) / 2) * FOK);
  return Math.hypot(dLat, x) * kLat;
}

/** Egy vonal hossza méterben. */
export function vonalHossz(pts) {
  let s = 0;
  for (let i = 1; i < (pts || []).length; i++) s += tavolsag(pts[i - 1], pts[i]);
  return s;
}

/** Ritkítás: legalább `lepes` méterenként egy pont (a két vég mindig marad). */
function magMintavetel(pts, lepes = 40) {
  const ki = [];
  let gyult = lepes;
  for (let i = 0; i < pts.length; i++) {
    if (i === 0 || i === pts.length - 1) { ki.push(pts[i]); gyult = 0; continue; }
    gyult += tavolsag(pts[i - 1], pts[i]);
    if (gyult >= lepes) { ki.push(pts[i]); gyult = 0; }
  }
  return ki;
}

/* ===================================================================
   A mag
   =================================================================== */

/**
 * @typedef {object} MagBeallitas
 * @property {boolean} [online] Szabad-e hálózatot használni az olyan
 *   kiegészítésekhez, amik nincsenek a beépített adatban (belterületi
 *   utcasor, csomóponti átvezetés, útra illesztés). Alapban: igen.
 * @property {(uzenet: string) => void} [naplo] Hosszabb lépésekről szól.
 * @property {boolean} [sajatHalozat] Ha igaz, nem tölti be a beépített
 *   országos adatot — a `halozatBetoltes()`-sel adható meg saját állomány.
 * @property {object} [halozat] Már betöltött úthálózat átvétele (így nem
 *   lesz belőle két példány a memóriában).
 * @property {string} [kozutAlap] Saját továbbító a Közút-tervekhez
 *   (pl. '/api/kozut'), ha a böngészős lekérdezést a Közút nem engedi a
 *   te lapodról.
 */

/**
 * Az útvonaltervező mag elindítása.
 * @param {MagBeallitas} [beallitas]
 */
export async function utvonalMag(beallitas = {}) {
  const {
    online = true, naplo = () => {}, sajatHalozat = false, halozat: kapott = null,
    kozutAlap = null,
  } = beallitas;
  // Ha a Közút nem engedi a böngészőből a te lapodról a lekérdezést, a
  // saját kiszolgálód továbbíthatja — itt adható meg az ő címe.
  if (kozutAlap) naviterAlapAllit(kozutAlap);
  let halozat = kapott;
  let onlineBe = online;

  if (!halozat && !sajatHalozat) {
    const res = await beepitettAdat(naplo);
    halozat = (res && res.net) || null;
  } else if (!halozat) {
    halozat = await db.getNetwork().catch(() => null);
  }
  // a szakaszadat (hidak, korlátozások) és a vasúti átjárók a háttérben töltődnek
  const szakaszKesz = szakaszAdat().catch(() => null);
  const vasutKesz = vasutAdat().catch(() => null);

  const kellOnline = () => onlineBe;

  /** A két vég neve (ÚVR állomásnév), ha határátkelőre esik. */
  async function hatarNeve(pont) {
    if (!pont || pont.lat == null) return null;
    const lista = await hatarPontok();
    if (!lista) return null;
    let best = null;
    for (const h of lista.pontok) {
      const t = tavolsag({ lat: h.lat, lon: h.lon }, pont);
      if (!best || t < best.t) best = { t, h };
    }
    return best && best.t < 1000 ? best.h.nev : null;
  }

  /** A vonal kiegészítése az induló és a cél állomásig. */
  async function allomasokRa(alap, indulo, cel) {
    const ki = [];
    if (!alap.pts.length) return ki;
    const vegek = [
      { fajta: 'indulo', nev: indulo, pont: alap.pts[0] },
      { fajta: 'cel', nev: cel, pont: alap.pts[alap.pts.length - 1] },
    ];
    for (const v of vegek) {
      if (!v.nev) continue;
      const hp = await hatarPont(v.nev);
      if (!hp) { ki.push({ ...v, ismeretlen: true }); continue; }
      const tav = Math.round(tavolsag({ lat: hp.lat, lon: hp.lon }, v.pont));
      const jel = {
        fajta: v.fajta, nev: v.nev, cim: hp.nev,
        lat: hp.lat, lon: hp.lon, tav, mero: !!hp.mero,
      };
      if (tav > 300) {
        let szakasz = null;
        if (kellOnline()) {
          const terv = v.fajta === 'indulo'
            ? await routeOnline({ lat: hp.lat, lon: hp.lon }, v.pont)
            : await routeOnline(v.pont, { lat: hp.lat, lon: hp.lon });
          if (terv && terv.length) szakasz = terv;
        }
        const vonal = v.fajta === 'indulo'
          ? [{ lat: hp.lat, lon: hp.lon }, ...(szakasz || [])]
          : [...(szakasz || []), { lat: hp.lat, lon: hp.lon }];
        if (v.fajta === 'indulo') alap.pts.unshift(...vonal);
        else alap.pts.push(...vonal);
        jel.hozzaadva = Math.round(vonalHossz(v.fajta === 'indulo'
          ? [...vonal, v.pont] : [v.pont, ...vonal]));
        jel.uton = !!szakasz;
      }
      ki.push(jel);
    }
    return ki;
  }

  const mag = {
    /* --------------------------------------------------- állapot */

    /** Van-e betöltött úthálózati adat. */
    keszen: () => !!halozat,

    /** Mi van betöltve. */
    halozatInfo() {
      if (!halozat) return null;
      return {
        nev: halozat.name || 'úthálózat',
        utak: halozat.roads ? halozat.roads.length : 0,
        szakaszok: halozat.count || 0,
        szelvenyes: !!halozat.hasSzelveny,
        beepitett: !!halozat.beepitett,
        keszult: halozat.beepitettKeszult || null,
        pelda: (halozat.roads || []).slice(0, 8),
      };
    },

    /** A hidak és korlátozások adatának dátuma. */
    async szakaszAdatInfo() {
      await szakaszKesz;
      return { keszult: szakaszAdatKeszult() };
    },

    /** Kötelező forrásmegjelölés (CC BY 4.0). */
    forras: () => (halozat && halozat.forrasSzoveg) || NAP_FORRAS,

    /** Szabad-e hálózatot használni a kiegészítésekhez. */
    online: {
      be: () => onlineBe,
      allit: (ertek) => { onlineBe = !!ertek; },
    },

    /**
     * Kívülről kapott úthálózat átvétele. Akkor kell, ha a befoglaló
     * alkalmazás maga kezeli a betöltést — így nem lesz két példány
     * ugyanabból a sok megabájtos adatból.
     */
    halozatAtvetel(net) { halozat = net || null; return mag.halozatInfo(); },

    /** Saját úthálózati állomány betöltése (GeoJSON vagy shapefile). */
    async halozatBetoltes(fajl, mezok = null, halad = () => {}) {
      halozat = await buildNetwork(fajl, mezok, halad);
      await db.saveNetwork(halozat);
      return mag.halozatInfo();
    },

    /* ------------------------------------------------------- QR-kód */

    /** QR kiolvasása képfájlból (fotó, képernyőkép). */
    qrKepbol,
    /** QR kiolvasása beillesztett képből (`paste` esemény). */
    qrVagolaprol,
    /** Élő kamerás QR-olvasó (felületet nyit, Esc/Mégse zárja). */
    qrKamera,
    /** Képválasztó megnyitása, és QR a választott képből. */
    qrValasztassal,

    /** A szövegben lévő Közút-hivatkozás (QR tartalma vagy link). */
    kozutHivatkozas: naviterHivatkozas,

    /* ------------------------------------------- a Közút saját terve */

    /**
     * A Közút által kijelölt útvonal letöltése a QR-kód mögül.
     * @param {string} linkVagyId a QR tartalma, a link, vagy a terv azonosítója
     * @returns {Promise<{pts: Array<{lat:number,lon:number}>, km: number}
     *   | {hiba: string} | null>} null: a szöveg nem Közút-hivatkozás
     */
    async kozutTerv(linkVagyId) {
      const h = naviterHivatkozas(linkVagyId);
      if (!h) return null;
      const terv = await naviterTerv(h);
      if (!terv || !terv.pts || terv.pts.length < 2) {
        return { hiba: (terv && terv.hiba) || 'a terv nem tölthető le' };
      }
      return {
        pts: terv.pts,
        km: terv.km != null ? terv.km : Math.round(vonalHossz(terv.pts) / 100) / 10,
        id: terv.id,
        forras: 'kozut',
      };
    },

    /** Egy lépésben: képfájlból QR, és abból a Közút terve. */
    async kozutTervKeprol(fajl) {
      const q = await qrKepbol(fajl);
      if (!q || q.hiba) return { hiba: (q && q.hiba) || 'nem sikerült beolvasni' };
      const terv = await mag.kozutTerv(q.szoveg);
      if (!terv) return { hiba: 'a QR-kód nem a Közút útvonalára mutat', szoveg: q.szoveg };
      if (terv.hiba) return { ...terv, szoveg: q.szoveg };
      return { ...terv, szoveg: q.szoveg };
    },

    /* --------------------------------- szelvénylistából vonal (NAP) */

    /** Csak a szöveg feldolgozása, rajzolás nélkül. */
    szelvenyekParsolas: parseKijeloltUtvonal,

    /**
     * Az engedély szakaszlistájából („51 179 -> 159 km” sorok) útvonal.
     * Ugyanaz a logika, amit az Útvonalbejárás használ: csomóponti
     * átvezetés, belterületi utcasor, az induló és a cél állomásig
     * kiegészítés.
     */
    async szelvenyekbol(szoveg) {
      if (!halozat) return null;
      const { szakaszok, kihagyott, indulo, cel } = parseKijeloltUtvonal(szoveg);
      if (!szakaszok.length) {
        return { pts: [], reszek: [], hiany: [], szakaszok, kihagyott, utcasok: [], indulo, cel };
      }
      const alap = utvonalSzelvenyekbol(halozat, szakaszok);

      // belterületi átvezetés utcanevekkel
      const utcasok = [];
      for (let i = alap.reszek.length - 1; i >= 0; i--) {
        const r = alap.reszek[i];
        if (!r.utcak || !r.kezdet) continue;
        const honnan = alap.pts[r.kezdet - 1];
        const hova = alap.pts[r.kezdet];
        const jelentes = {
          telepules: r.utcak.telepules, nevek: r.utcak.nevek, ut: r.ut,
          hol: honnan, hova, megrajzolva: false, hossz: 0, talalt: [],
        };
        if (kellOnline() && honnan && hova) {
          try {
            const vonal = await utcaVonal(r.utcak, honnan, hova);
            if (vonal && vonal.pts && vonal.pts.length > 1) {
              alap.pts.splice(r.kezdet, 0, ...vonal.pts);
              jelentes.megrajzolva = true;
              jelentes.hossz = vonal.hossz;
              jelentes.talalt = vonal.utcak;
            } else if (vonal) {
              jelentes.oka = vonal.hiba;
              jelentes.miert = vonal.miert || '';
              jelentes.talalt = vonal.talalt || [];
              jelentes.hianyzo = vonal.hianyzo || [];
              const terv = await routeOnline(honnan, hova);
              if (terv && terv.length) {
                alap.pts.splice(r.kezdet, 0, ...terv);
                jelentes.tervezett = true;
                jelentes.hossz = Math.round(vonalHossz([honnan, ...terv, hova]));
              }
            }
          } catch (_) { jelentes.oka = 'nincs-valasz'; }
        }
        utcasok.push(jelentes);
      }
      utcasok.reverse();

      // a szakaszok közti hézagok valódi úton
      let onlineKitoltes = 0;
      if (kellOnline() && alap.pts.length > 1) {
        const ki = [alap.pts[0]];
        for (let i = 1; i < alap.pts.length; i++) {
          const elozo = alap.pts[i - 1];
          const most = alap.pts[i];
          if (vonalHossz([elozo, most]) > 2000) {
            try {
              const mid = await routeOnline(elozo, most);
              if (mid && mid.length) { ki.push(...mid); onlineKitoltes += 1; }
            } catch (_) { /* marad az egyenes */ }
          }
          ki.push(most);
        }
        alap.pts = ki;
      }

      const vegpontok = await allomasokRa(alap, indulo, cel);
      return {
        ...alap, onlineKitoltes, szakaszok, kihagyott, indulo, cel, vegpontok,
        utcasok, online: kellOnline(),
        km: Math.round(vonalHossz(alap.pts) / 100) / 10,
      };
    },

    /* ----------------------------------------- pont → útszám, szelvény */

    /**
     * Útszám és km szelvény egy koordinátához a NAP adatból.
     * @returns {{utszam:string, szelveny:string, meters:number,
     *   telepules:string, tavolsag:number}|null}
     */
    utszamPonthoz(lat, lon, sugar = 150) {
      if (!halozat) return null;
      return lookupRoad(halozat, lat, lon, sugar);
    },

    /** A legközelebbi út pontja (online tartalékkal). */
    async utraIllesztPont(pont) {
      if (halozat) {
        const hit = lookupRoad(halozat, pont.lat, pont.lon, 80);
        if (hit) return hit;
      }
      return kellOnline() ? snapOnline(pont) : null;
    },

    /** Két pont közötti útvonal a hálózatból, online tartalékkal. */
    async utvonal(a, b) {
      if (halozat && !halozat.szelvenykoves) {
        const sajat = await routeBetween(halozat, a, b);
        if (sajat && sajat.length) return sajat;
      }
      if (halozat && halozat.szelvenykoves) {
        const egyUton = utvonalEgyUton(halozat, a, b);
        if (egyUton && egyUton.length > 1) return egyUton;
      }
      return kellOnline() ? routeOnline(a, b) : null;
    },

    /** Durva vonal ráillesztése a valódi úthálózatra (OSRM map matching). */
    async utraIllesztes(pts, halad = () => {}) {
      if (!kellOnline()) return null;
      return illesztOnline(pts, halad);
    },

    /** Helynév keresése a betöltött hálózatban. */
    helyKereses: (szoveg) => (halozat ? findPlace(halozat, szoveg) : null),

    /* --------------------------------- hidak, korlátozások, akadályok */

    /**
     * A nyomvonalból útszakaszok (útszám + szelvénytartomány). Erre
     * épül az akadályellenőrzés, és ezt kéri a Közút is a kérelemben.
     * @param {Array<{lat:number,lon:number}>} pts
     * @returns {Array<{utszam:string, palyakod:number, tol:number, ig:number}>}
     */
    vonalSzakaszokra(pts) {
      if (!halozat || !pts || pts.length < 2) return [];
      const szakaszok = [];
      let akt = null;
      for (const p of magMintavetel(pts, 40)) {
        const hit = lookupRoad(halozat, p.lat, p.lon, 70);
        if (!hit || hit.meters == null) { akt = null; continue; }
        const kulcs = hit.utszam + '|' + (hit.palyakod || 0);
        if (akt && akt.kulcs === kulcs) {
          akt.tol = Math.min(akt.tol, hit.meters);
          akt.ig = Math.max(akt.ig, hit.meters);
        } else {
          akt = { kulcs, utszam: hit.utszam, palyakod: hit.palyakod || 0, tol: hit.meters, ig: hit.meters };
          szakaszok.push(akt);
        }
      }
      // ugyanaz az út többször is sorra kerülhet — vonjuk össze
      const egyben = new Map();
      for (const sz of szakaszok) {
        const e = egyben.get(sz.kulcs);
        if (e) { e.tol = Math.min(e.tol, sz.tol); e.ig = Math.max(e.ig, sz.ig); }
        else egyben.set(sz.kulcs, { ...sz });
      }
      return [...egyben.values()];
    },

    /**
     * Elfér-e a szerelvény? Hidak, teherbírás, magasság- és
     * súlykorlátozások az útvonal mentén.
     * @param {Array<{lat:number,lon:number}>|Array<object>} vonalVagySzakaszok
     *   a nyomvonal pontjai, vagy már kész szakaszlista
     * @param {{width?:number, height?:number, csokkHeight?:number,
     *   weight?:number, axleLoad?:number}} jarmu méretek méterben és tonnában
     * @returns {Promise<{talalatok:Array, ellenorzott:number, hiany:Array<string>}>}
     */
    async akadalyok(vonalVagySzakaszok, jarmu = {}) {
      await szakaszKesz;
      const elso = (vonalVagySzakaszok || [])[0] || {};
      const szakaszok = elso.lat != null
        ? mag.vonalSzakaszokra(vonalVagySzakaszok)
        : vonalVagySzakaszok;
      const r = utkozesek(szakaszok, jarmu);
      // Minden találathoz koordinátát is adunk, hogy a hívó a SAJÁT
      // térképére ki tudja rakni — e nélkül csak egy lista maradna.
      const talalatok = r.talalatok.map((t) => {
        if (!halozat || !t.utszam || t.meter == null) return t;
        const p = pointOnRoad(halozat, t.utszam, t.meter);
        return p && p.lat != null ? { ...t, lat: p.lat, lon: p.lon } : t;
      });
      return { ...r, talalatok, szakaszok };
    },

    /**
     * Egy szelvény helye a térképen — „hol van az M1 120+500?”
     * @param {string} utszam pl. 'M1', '81'
     * @param {string|number} szelveny '120+500', '120,5 km' vagy méter
     * @returns {{lat:number, lon:number, utszam:string, meters:number,
     *   szelveny:string}|null}
     */
    szelvenyHelye(utszam, szelveny) {
      if (!halozat || !utszam) return null;
      const ut = String(utszam).trim();
      const meter = typeof szelveny === 'number' ? szelveny : szelvenyMeters(szelveny);
      if (meter == null || !Number.isFinite(meter)) return null;
      // A kért szelvénynek az út adatain BELÜL kell lennie: a nyers
      // keresés a legközelebbi véghez tapadna, és egy nem létező
      // szelvényre is mutatna valahol egy pontot.
      const hatar = mag.utSzelvenyHatar(ut);
      if (!hatar) return null;
      const tures = 1000;
      if (meter < hatar.min - tures || meter > hatar.max + tures) return null;
      const p = pointOnRoad(halozat, ut, meter);
      if (!p || p.lat == null) return null;
      return {
        lat: p.lat, lon: p.lon, utszam: ut,
        meters: meter, szelveny: szelvenySzoveg(meter),
      };
    },

    /**
     * Egy út szelvénytartománya az adatban — „meddig tart az M1?”
     * @returns {{min:number, max:number, utszam:string}|null} méterben
     */
    utSzelvenyHatar(utszam) {
      if (!halozat || !utszam) return null;
      const ut = String(utszam).trim();
      const ri = utIndexe(halozat, ut);
      if (ri < 0) return null;
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < halozat.segRoad.length; i++) {
        if (halozat.segRoad[i] !== ri) continue;
        const km = halozat.segKm[i];
        if (!Number.isFinite(km)) continue;
        if (km < min) min = km;
        const veg = km + (halozat.segLen[i] || 0);
        if (veg > max) max = veg;
      }
      return Number.isFinite(min) ? { min, max, utszam: ut } : null;
    },

    /** Milyen útszámok vannak az adatban (pl. kiegészítéshez gépeléskor). */
    utszamok(kezdet = '') {
      if (!halozat || !halozat.roads) return [];
      const k = String(kezdet).trim().toLowerCase();
      const lista = halozat.roads.filter((r) => !k || String(r).toLowerCase().startsWith(k));
      return lista.slice(0, 50);
    },

    /**
     * A teljes, SZIGORÚ út egy lépésben: az engedély QR-kódjából a Közút
     * saját útvonala, majd arra ráeresztve minden, ami kell.
     *
     * A vonal kizárólag a Közút tervéből származik — nem rajzoljuk újra,
     * nem illesztjük át. A NAP adatból csak RÁOLVASSUK, hogy a vonal
     * melyik út melyik szelvényén halad, és mibe ütközik.
     *
     * @param {object} be
     * @param {Blob|File} [be.kep] a QR-kód képe
     * @param {string} [be.link] a QR tartalma vagy a terv azonosítója
     * @param {object} [be.jarmu] méretek: {width, height, csokkHeight, weight, axleLoad}
     * @param {boolean} [be.meroallomasok] kérjük-e az útvonal menti mérőállomásokat
     */
    async engedelyUtvonal(be = {}) {
      const { kep, link, jarmu = {}, meroallomasok: kellMero = true } = be;
      const terv = kep ? await mag.kozutTervKeprol(kep) : await mag.kozutTerv(link);
      if (!terv) return { hiba: 'a QR-kód nem a Közút útvonalára mutat' };
      if (terv.hiba) return { hiba: terv.hiba, szoveg: terv.szoveg };

      const szakaszok = mag.vonalSzakaszokra(terv.pts);
      const akadaly = await mag.akadalyok(szakaszok, jarmu);
      const vegek = {
        indulo: await hatarNeve(terv.pts[0]),
        cel: await hatarNeve(terv.pts[terv.pts.length - 1]),
      };
      const mero = kellMero ? await meroUtvonalon(terv.pts) : null;
      const atjarok = await mag.atjarok(terv.pts);
      return {
        pts: terv.pts,
        atjarok,
        km: terv.km,
        id: terv.id,
        szoveg: terv.szoveg,
        forras: 'kozut',
        szakaszok,
        akadalyok: akadaly.talalatok,
        hiany: akadaly.hiany,
        vegek,
        meroallomasok: mero,
      };
    },

    /**
     * Egy szelvény adatai: híd, teherbírás, burkolat, sávszám, kezelő.
     * @param {string} utszam @param {number} palyakod @param {number} meter
     */
    async szakaszLeiras(utszam, palyakod = 0, meter = 0) {
      await szakaszKesz;
      return szakaszInfo(utszam, palyakod, meter);
    },

    /** Egy ponthoz tartozó szelvény adatai, a NAP hálózaton keresztül. */
    async szakaszLeirasPonthoz(lat, lon, sugar = 150) {
      const hit = mag.utszamPonthoz(lat, lon, sugar);
      if (!hit) return null;
      await szakaszKesz;
      return {
        ...hit,
        szelvenySzoveg: szelvenySzoveg(hit.meters),
        adat: szakaszInfo(hit.utszam, hit.palyakod || 0, hit.meters),
      };
    },

    /* ----------------------------------- szintbeni vasúti átjárók */

    /**
     * Az útvonal mentén lévő vasúti átjárók.
     *
     * Közösségi adat (OpenStreetMap, ODbL): a HELY jó, a biztosítás módja
     * hiányozhat, a FELSŐVEZETÉK MAGASSÁGA PEDIG NINCS BENNE. A
     * `villamos: true` annyit jelent, hogy van felsővezeték — nem azt,
     * hogy milyen magasan. A hiteles forrás a helyszíni tábla.
     *
     * @param {Array<{lat:number,lon:number}>} pts
     * @param {number} [maxTav] ennél messzebbi átjáró már nem a mi utunkon van
     */
    async atjarok(pts, maxTav = 60) {
      await vasutKesz;
      const lista = await atjarokUtvonalon(pts, maxTav);
      // az útszámot és a szelvényt a NAP adatból tesszük mellé, hogy a
      // jegyzőkönyvben ugyanúgy hivatkozható legyen, mint a hidak
      return lista.map((a) => {
        const hit = halozat ? lookupRoad(halozat, a.lat, a.lon, 80) : null;
        return {
          ...a,
          szoveg: atjaroSzoveg(a),
          utszam: (hit && hit.utszam) || a.utszam || null,
          szelveny: hit ? hit.szelveny : null,
          meter: hit ? hit.meters : null,
          hely: hit ? `${hit.utszam} · ${hit.szelveny}` : null,
        };
      });
    },

    /** Egy ponthoz legközelebbi átjáró. */
    atjaroPontnal,

    /** Mikori a vasúti adat, és hány átjáró van benne. */
    async vasutAdatInfo() {
      await vasutKesz;
      return { keszult: vasutAdatKeszult(), darab: vasutAdatDarab() };
    },

    /* ------------------------------- határátkelők, mérőállomások */

    /** Határátkelő (ÚVR állomásnév alapján). */
    hatarPont,
    /** Minden határátkelő. */
    hatarPontok,
    /** A vonal végének ÚVR-neve, ha határátkelőre esik. */
    hatarNeve,
    /** Az útvonal mentén lévő mérőállomások. */
    meroUtvonalon,
    /** Minden mérőállomás. */
    meroAllomasok,

    /* ------------------------------------------------------ egyebek */

    /** WGS84 → EOV (EPSG:23700). */
    eov: (lat, lon) => wgs84ToEov(lat, lon),
    /** EOV → WGS84. */
    eovbol: (y, x) => eovToWgs84(y, x),
    /** EOV olvasható alakban. */
    eovSzoveg: (lat, lon) => formatEov(lat, lon),
    /** „27+387” → 27387 méter. */
    szelvenyMeterben: szelvenyMeters,
    /** 27387 → „27+387”. */
    szelvenySzovegge: szelvenySzoveg,
    /** Vonalhossz méterben. */
    hossz: vonalHossz,
    /** Két pont távolsága méterben. */
    tavolsag,
  };

  return mag;
}

export default utvonalMag;
