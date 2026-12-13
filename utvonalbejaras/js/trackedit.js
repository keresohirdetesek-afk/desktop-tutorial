// Nyomvonal-szerkesztő: a rögzített nyomvonalon utólag kijelölhető egy
// szakasz, amely elvetetté tehető (megmarad, indoklással, de nem számít
// bele a hivatalos útvonalba) vagy véglegesen törölhető.
//
// A kísérőautó útja nem feltétlenül a jóváhagyandó útvonal: akadály miatt
// vissza kellett fordulni, kerülőt kellett keresni. Ezt csak utólag,
// térképen lehet rendbe tenni.

import {
  renderTrack, lengthByStatus, rejectedSections, trackLength, drawnLength, detectTurnaround,
  formatDistance, formatDuration, formatCoord, mercator, rebaseView, REJECTED, isRejected,
} from './geo.js';
import { onTileLoad, setTilesEnabled, tilesEnabled, cachedTileCount } from './tiles.js';
import { MapView, clampZoom } from './terkepnezet.js';
import { $, el, toast, modal, ikon } from './ui.js';
import { naviterHivatkozas } from './naviter.js';
import { qrValasztassal, qrKamera, qrVagolaprol } from './qr.js';

/** Miért nem sikerült az utcás átvezetés — és mit lehet tenni. */
function utcaHibaSzoveg(u) {
  const hianyzo = (u.hianyzo || []).length ? ` (nem találtam: ${u.hianyzo.join(', ')})` : '';
  if (u.oka === 'nincs-valasz') {
    return 'Nem értem el a nyílt térképadatot'
      + (u.miert ? ` — ${u.miert}.` : ' (nincs kapcsolat, vagy nem válaszolt).');
  }
  if (u.oka === 'nincs-utca') {
    return `Ezeket az utcaneveket nem találtam a térképen${hianyzo}.`;
  }
  if (u.oka === 'nem-all-ossze') {
    return `A megadott utcák nem érnek össze a két szakasz vége között${hianyzo}.`;
  }
  if (u.oka === 'tul-hosszu') {
    return 'A talált út gyanúsan hosszú lett, ezért nem rajzoltam meg.';
  }
  return '';
}

/**
 * Szelvény a közúton szokásos alakban: 7,371 km → „7+371”, 27 km → „27”.
 * A listában is így szerepel, így könnyebb visszakeresni az engedélyben.
 */
function kmSzoveg(km) {
  if (km == null || !isFinite(km)) return '?';
  const m = Math.round(km * 1000);
  return m % 1000 === 0 ? String(m / 1000) : `${Math.floor(m / 1000)}+${String(m % 1000).padStart(3, '0')}`;
}

const SNAP_PX = 26; // ennél közelebb a meglévő nyomvonalhoz odaillesztjük a csúcsot

export class TrackEditor {
  constructor(root) {
    this.root = root;
    this.canvas = $('#trackedit-canvas', root);
    this.points = [];
    this.items = [];
    this.sel = null;                  // { from, to } — indexek a points tömbben
    this.hit = null;
    this.dirty = false;
    this.mode = 'view';               // view | draw | add | select
    this.hoverPt = null;              // egérmutató a vásznon (előnézethez)
    this.mapView = new MapView(this.canvas, {
      draw: () => this.draw(),
      onTap: (p) => this.tap(p),
      onHover: (p) => this.onHover(p),
      doubleTap: false,   // itt a koppintás kijelöl / csúcsot rak le
    });
    // a nézet kívülről is olvasható: a mozdulatok próbái ezt mérik
    window.__ubEditorView = this.mapView;
    // egérrel más a szöveg („kattintson”), mint ujjal („koppintson”)
    this.mouse = !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
    this._bind();
  }

  /** A nagyítás/mozgatás állapota — a renderTrack ezt kapja meg. */
  get view() { return this.mapView.view; }

  /**
   * @returns {Promise<boolean>} true, ha változott a nyomvonal
   */
  /**
   * @param {object} o
   * @param {object} [o.pick]  helyszín kijelölése a térképen: { lat, lon, cim }
   *   — ilyenkor a szerkesztő egyetlen pont megadására szolgál (GPS nélküli,
   *   otthoni szerkesztéshez), és a kiválasztott koordinátával tér vissza.
   */
  open({ points, items = [], drawn = [], akadalyok = [], onApply, pick = null,
    onAddPoint = null, onSignForRange = null,
    onOpenItem = null, resolvePlace = null, road = null }) {
    this.onAddPoint = onAddPoint;               // új pont felvétele a térképről
    this.onSignForRange = onSignForRange;       // jelzéskép a kijelölt szakaszra
    this.onOpenItem = onOpenItem;       // meglévő jelölésre koppintva
    this.resolvePlace = resolvePlace;   // „ugrás helyre” feloldása
    this.road = road;                   // úthálózat: illesztés és útkövetés
    this.roadSnap = !!(road && road.ready && road.ready());
    this.points = points;
    this.items = items;
    this.drawn = drawn;
    this.akadalyok = akadalyok;     // az ellenőrzés jelei a térképen
    this.onApply = onApply;
    this.pick = pick;
    this.adding = false;
    this.mode = 'view';
    this.hoverPt = null;
    this.picked = pick && pick.lat != null ? { lat: pick.lat, lon: pick.lon } : null;
    this.sel = null;
    this.draft = null;        // éppen rajzolt szakasz
    this.selectedDrawn = null;
    this.drawnSel = null;      // rész a berajzolt szakaszon belül
    this.mapView.reset();
    this.lastFit = null;
    this.dirty = false;
    this.root.hidden = false;
    document.body.classList.add('modal-open');
    this.syncMapButton();
    // a befutó csempék után újra kell rajzolni
    onTileLoad(() => { if (!this.root.hidden) this.draw(); });
    requestAnimationFrame(() => { this.draw(); this.renderPanel(); });
    return new Promise((resolve) => { this._resolve = resolve; });
  }

  close() {
    const bar = $('#trackedit-pickbar', this.root);
    if (bar) bar.hidden = true;
    this.hoverPt = null;
    onTileLoad(null);
    this.root.hidden = true;
    document.body.classList.remove('modal-open');
    const r = this._resolve;
    this._resolve = null;
    if (r) r(this.dirty);
  }

  /* ------------------------------------------------------------- vezérlés */

  _bind() {
    // a vászon gesztusait (csippentés, húzás, dupla koppintás, görgő) a
    // MapView kezeli — lásd a konstruktort

    $('#trackedit-close', this.root).addEventListener('click', () => this.close());
    $('#trackedit-map', this.root).addEventListener('click', () => this.toggleMap());
    $('#trackedit-zoom-in', this.root).addEventListener('click', () => this.mapView.zoomBy(1.5));
    $('#trackedit-zoom-out', this.root).addEventListener('click', () => this.mapView.zoomBy(1 / 1.5));
    $('#trackedit-fit', this.root).addEventListener('click', () => this.mapView.reset());

    $('#trackedit-reject', this.root).addEventListener('click', () => this.markSelection(REJECTED));
    $('#trackedit-accept', this.root).addEventListener('click', () => this.markSelection('ok'));
    $('#trackedit-delete', this.root).addEventListener('click', () => this.deleteSelection());
    $('#trackedit-clear-sel', this.root).addEventListener('click', () => {
      this.sel = null;
      this.draw();
      this.renderPanel();
    });

    $('#trackedit-turnaround', this.root).addEventListener('click', () => this.markTurnaround());

    // módválasztó: egyetlen helyen dől el, mit csinál a koppintás
    for (const b of this.root.querySelectorAll('#trackedit-modes .mode')) {
      b.addEventListener('click', () => {
        // a Közút útvonala nem „mód”, hanem egyetlen művelet: beolvas és
        // megrajzol, utána marad az eddigi mód
        if (b.dataset.mode === 'kozut') { this.kijeloltUtvonal(); return; }
        this.setMode(b.dataset.mode);
      });
    }

    // asztali gépen billentyűkkel is: Esc kilép, Enter kész, Ctrl+Z vissza
    this._onKey = (e) => {
      if (this.root.hidden || this.pick) return;
      // ha párbeszéd vagy a kamerás QR-olvasó van fölötte, az Esc azé —
      // különben a párbeszéddel együtt a szerkesztő is bezárulna
      if (document.querySelector('.modal-backdrop') || document.querySelector('.qr-kamera')) return;
      const t = e.target;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (this.mode !== 'view') this.setMode('view');
        else this.close();
      } else if (e.key === 'Enter' && this.mode === 'draw' && this.draft && this.draft.pts.length > 1) {
        e.preventDefault();
        this.finishDraw();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && this.mode === 'draw') {
        e.preventDefault();
        this.undoVertex();
      }
    };
    document.addEventListener('keydown', this._onKey);

    $('#trackedit-roadsnap', this.root).addEventListener('click', () => this.toggleRoadSnap());
    $('#trackedit-goto', this.root).addEventListener('click', () => this.gotoPlace());
    $('#trackedit-draw-undo', this.root).addEventListener('click', () => this.undoVertex());
    $('#trackedit-draw-done', this.root).addEventListener('click', () => this.finishDraw());
    $('#trackedit-draw-cancel', this.root).addEventListener('click', () => {
      this.draft = { pts: [] };
      this.draw();
      this.renderPanel();
      toast('Eldobva. Kattintson az első pontra, ha újrakezdi.');
    });
    $('#trackedit-drawnsel-del', this.root).addEventListener('click', () => this.deleteDrawnRange());
    $('#trackedit-drawnsel-split', this.root).addEventListener('click', () => this.splitDrawn());
    $('#trackedit-jelzes-szakasz', this.root).addEventListener('click', () => this.jelzesSzakaszra('nyomvonal'));
    $('#trackedit-drawnsel-jelzes', this.root).addEventListener('click', () => this.jelzesSzakaszra('rajzolt'));
    $('#trackedit-drawnsel-clear', this.root).addEventListener('click', () => {
      this.drawnSel = null;
      this.draw();
      this.renderPanel();
    });
    $('#trackedit-drawn-delete', this.root).addEventListener('click', () => this.deleteDrawn());
    $('#trackedit-drawn-rename', this.root).addEventListener('click', () => this.renameDrawn());
    $('#trackedit-drawn-illeszt', this.root).addEventListener('click', () => this.illesztUtra());

    for (const id of ['#trackedit-from', '#trackedit-to']) {
      $(id, this.root).addEventListener('input', (e) => {
        if (!this.sel) return;
        const v = Number(e.target.value);
        if (id === '#trackedit-from') this.sel.from = Math.min(v, this.sel.to);
        else this.sel.to = Math.max(v, this.sel.from);
        this.draw();
        this.renderPanel();
      });
    }

    if (window.ResizeObserver) {
      let pending = false;
      new ResizeObserver(() => {
        if (this.root.hidden || pending) return;
        pending = true;
        requestAnimationFrame(() => { pending = false; this.draw(); });
      }).observe($('#trackedit-stage', this.root));
    }
  }

  /** Alaptérkép be/ki — offline vagy takarékos használathoz kikapcsolható. */
  async toggleMap() {
    const on = !tilesEnabled();
    setTilesEnabled(on);
    try { localStorage.setItem('tiles', on ? '1' : '0'); } catch (_) {}
    this.syncMapButton();
    this.draw();
    if (on) {
      toast('Térkép bekapcsolva — a betöltött csempék offline is megmaradnak.');
    } else {
      const n = await cachedTileCount();
      toast(`Térkép kikapcsolva.${n ? ` ${n} csempe marad tárolva.` : ''}`);
    }
  }

  syncMapButton() {
    const b = $('#trackedit-map', this.root);
    const on = tilesEnabled();
    // a feliratot külön elem tartja, hogy keskeny kijelzőn elrejthető legyen
    b.innerHTML = '';
    b.append(ikon('terkep'), el('span', { class: 'lbl', text: on ? ' Térkép' : ' Vázlat' }));
    b.classList.toggle('active', on);
    b.title = on ? 'Alaptérkép kikapcsolása' : 'Alaptérkép bekapcsolása';
  }

  /** Egyetlen pont megadása a térképen — GPS nélküli szerkesztéshez. */
  renderPickPanel() {
    for (const id of ['#trackedit-drawbar', '#trackedit-normalbar', '#trackedit-modes',
      '#trackedit-selinfo', '#trackedit-sections-wrap', '#trackedit-drawn-wrap',
      '#trackedit-drawnsel',
      '#trackedit-turnaround', '#trackedit-keys', '#trackedit-badge']) {
      const node = $(id, this.root);
      if (node) node.hidden = true;
    }
    const hint = $('#trackedit-hint', this.root);
    hint.hidden = false;
    hint.textContent = this.picked
      ? `Kijelölve: ${formatCoord(this.picked.lat, this.picked.lon)} — `
        + 'koppintson máshova, ha módosítja, vagy mentse.'
      : (this.pick.cim ? `„${this.pick.cim}” helyszíne: ` : '')
        + 'nagyítson rá a helyre, és koppintson a pontos helyszínre.';

    let bar = $('#trackedit-pickbar', this.root);
    if (!bar) {
      bar = el('div', { class: 'editor-row', id: 'trackedit-pickbar' }, [
        el('button', {
          id: 'trackedit-pick-save', class: 'btn primary small', type: 'button',
          text: 'Helyszín mentése',
          onclick: () => {
            if (!this.picked) { toast('Koppintson a térképen a helyszínre.', 'error'); return; }
            const r = this._resolve;
            this._resolve = null;
            this.pick = null;
            this.root.hidden = true;
            document.body.classList.remove('modal-open');
            onTileLoad(null);
            if (r) r(this.picked);
          },
        }),
        el('button', {
          class: 'btn ghost small', type: 'button', text: 'Mégse',
          onclick: () => { this.pick = null; this.close(); },
        }),
      ]);
      hint.parentNode.insertBefore(bar, hint.nextSibling);
    }
    bar.hidden = false;
    $('#trackedit-pick-save', this.root).disabled = !this.picked;
  }

  /* ------------------------------------------------------------- módok

  A szerkesztőben ugyanaz a koppintás négyfélét jelenthet: megnézni egy
  jelölést, útvonalat rajzolni, új pontot letenni, szakaszt kijelölni.
  Ezért egyetlen módválasztó dönti el, mi történik — és az éppen aktív mód
  a térkép sarkában is látszik, a hozzá tartozó gombokkal együtt.        */

  setMode(mode, { quiet = false, force = false } = {}) {
    if (this.pick) return;
    if (mode === this.mode && !force) {
      // ugyanarra a módra koppintva vissza a nézegetéshez
      if (mode !== 'view') mode = 'view'; else return;
    }

    // a félbehagyott rajz ne vesszen el szó nélkül
    if (this.mode === 'draw' && this.draft && this.draft.pts.length > 1 && mode !== 'draw') {
      toast('A megkezdett szakasz megmaradt — a Rajzolás gombbal folytathatja.');
    }
    this.mode = mode;
    this.adding = mode === 'add';
    this.hoverPt = null;

    if (mode === 'draw') {
      if (!this.draft) this.draft = { pts: [] };
      this.sel = null;
    } else if (mode !== 'select') {
      this.sel = null;
    }
    if (mode !== 'draw' && this.draft && !this.draft.pts.length) this.draft = null;

    const body = $('#trackedit-body', this.root);
    if (body) body.className = 'm-' + mode;
    if (!quiet && mode === 'draw' && this.draft && !this.draft.pts.length) {
      toast(this.roadSnap
        ? 'Tervezés: elég a szakasz elejére és végére kattintani — a vonal az utat követi.'
        : 'Tervezés: kattintson sorban a pontokra.');
    }
    this.draw();
    this.renderPanel();
  }

  /**
   * Úthoz illesztés be/ki. Ha egyik forrás sincs meg, nem némán nem
   * csinálunk semmit: felajánljuk az online útkövetést, és elmondjuk, mi
   * jár vele.
   */
  async toggleRoadSnap() {
    const ready = !!(this.road && this.road.ready && this.road.ready());
    if (!ready) {
      const online = this.road && this.road.online;
      if (!online) {
        toast('Ehhez úthálózati adat kell: Közút dokumentumok → Úthálózati adat betöltése (NAP).');
        return;
      }
      const ok = await modal({
        title: 'Bekapcsoljuk az online kiegészítést?',
        text: 'Nincs betöltve úthálózati (NAP) adat, ezért a rajzolt vonal most egyenes '
          + 'szakaszokból áll, és az útszám sem derül ki. Bekapcsolható helyette az online '
          + 'kiegészítés, ami kettőt tud: a rajzolt vonal követi az utat, és a rögzített '
          + 'pontokra ráírja az útszámot (a kilométerkövekből a szelvényt is, becsült '
          + 'értékként, ≈ jellel).\n\n'
          + 'Amit tudni kell: internet kell hozzá, és a pontok koordinátái elhagyják a '
          + 'készüléket (a bejárás, a fotók, a jegyzetek NEM). A hiteles útszám-szelvény '
          + 'továbbra is a NAP-adat. Bármikor kikapcsolható.',
        okText: 'Bekapcsolom',
        cancelText: 'Most nem',
      });
      if (!ok) return;
      online.set(true);
      this.roadSnap = true;
      this.renderPanel();
      toast('Online kiegészítés bekapcsolva. Kattintson a szakasz elejére, majd a végére.');
      return;
    }

    this.roadSnap = !this.roadSnap;
    this.renderPanel();
    toast(this.roadSnap
      ? 'Úthoz illesztés bekapcsolva — a pontok az útra kerülnek, a vonal az utat követi.'
      : 'Úthoz illesztés kikapcsolva — a pontok oda kerülnek, ahová koppint.');
  }

  undoVertex() {
    if (!this.draft || !this.draft.pts.length) return;
    // az úton vezetett közbenső pontokat egyben vesszük vissza, különben
    // csúcsonként kellene kattintgatni visszafelé
    const pts = this.draft.pts;
    pts.pop();
    while (pts.length && pts[pts.length - 1].snap === 'road' && pts[pts.length - 1].routed) pts.pop();
    this.draw();
    this.renderPanel();
  }

  /** Egérmutató a vásznon — rajzoláskor előnézeti vonalat húzunk utána. */
  onHover(p) {
    if (this.mode !== 'draw' || !this.draft || !this.draft.pts.length) {
      if (this.hoverPt) { this.hoverPt = null; this.draw(); }
      return;
    }
    this.hoverPt = p;
    if (this._hoverRaf) return;
    this._hoverRaf = requestAnimationFrame(() => { this._hoverRaf = null; this.draw(); });
  }

  /**
   * Ugrás egy helyre: koordináta (GPS vagy EOV), útszám + szelvény, vagy
   * település — amit az app fel tud oldani.
   */
  async gotoPlace() {
    const res = await modal({
      title: 'Ugrás helyre',
      text: 'Írjon be koordinátát (47.4979, 19.0402), EOV-t (650000, 240000), '
        + 'útszámot szelvénnyel (81 27+387) vagy települést — ez utóbbi kettőhöz '
        + 'be kell tölteni az úthálózati adatot a Közút dokumentumoknál.',
      fields: [{ name: 'hely', label: 'Hely', value: '' }],
      okText: 'Ugrás',
    });
    if (!res || !res.hely.trim()) return;
    const at = this.resolvePlace ? await this.resolvePlace(res.hely.trim()) : null;
    if (!at) { toast('Ezt a helyet nem találom.', 'error'); return; }
    this.centerOn(at.lat, at.lon, at.span || 600);
    toast(at.cim ? `Ide ugrottunk: ${at.cim}` : 'Kész.');
  }

  /** A térkép a megadott pontra áll, kb. ennyi méter széles kivágattal. */
  centerOn(lat, lon, spanMeters = 600) {
    if (!this.hit || !this.hit.fit) return;
    const { scale, cx, cy } = this.hit.fit;
    const w = this.hit.width, h = this.hit.height;
    const m = mercator(lat, lon);
    const metersPerWorld = 40075016.686 * Math.cos((lat * Math.PI) / 180);
    const wanted = (w * metersPerWorld) / Math.max(50, spanMeters);   // képpont / világegység
    const k = clampZoom(wanted / scale);
    const view = this.mapView.view;
    view.k = k;
    view.tx = w / 2 - (w / 2 + (m.x - cx) * scale) * k;
    view.ty = h / 2 - (h / 2 + (m.y - cy) * scale) * k;
    this.mapView.changed();
    this.draw();
  }

  /* ------------------------------------------------------------ kijelölés */

  tap(p) {
    if (this.pick) {
      if (!this.hit || !this.hit.unproject) return;
      this.picked = this.hit.unproject(p.x, p.y);
      this.draw();
      this.renderPanel();
      return;
    }
    if (!this.hit || !this.hit.nearest) return;

    // rajzolás: a koppintás helyére kerül a következő csúcs
    if (this.mode === 'draw') { this.addVertex(p); return; }

    // pontfelvétel: a koppintás helyén új elem keletkezik
    if (this.mode === 'add' && this.hit.unproject) {
      const at = this.hit.unproject(p.x, p.y);
      if (this.onAddPoint) this.onAddPoint(at);
      return;
    }

    // meglévő jelölésre koppintva azt nyitjuk meg (minden módban) — így a
    // rossz helyre került jelzéskép is megnyitható és törölhető
    const box = (this.hit.hitboxes || []).find((b) => Math.hypot(b.x - p.x, b.y - p.y) < b.r + 4);
    if (box && this.onOpenItem && !(this.mode === 'jelzes' && this.jelzesA)) {
      this.onOpenItem(box.id);
      return;
    }

    // jelzéskép módban két koppintás jelöli ki a szakaszt
    if (this.mode === 'jelzes') { this.jelzesKattintas(p); return; }

    // berajzolt szakaszra koppintva azt jelöljük ki
    // Folyamatban lévő kijelölésnél maradjunk ugyanazon a szakaszon: két
    // egymásra rajzolt útvonalnál különben minden koppintás átugrana a
    // másikra, és a kijelölés sosem állna össze.
    let dn = this.hit.nearestDrawn(p.x, p.y);
    if (this.mode === 'select' && this.drawnSel) {
      const sajat = this.hit.nearestDrawn(p.x, p.y, this.drawnSel.id);
      if (sajat && sajat.distance < 60) dn = sajat;
    }
    if (this.mode === 'jelzes' && this.jelzesA && this.jelzesA.fajta === 'rajzolt') {
      const sajat = this.hit.nearestDrawn(p.x, p.y, this.jelzesA.id);
      if (sajat && sajat.distance < 60) dn = sajat;
    }
    const { index, distance } = this.hit.nearest(p.x, p.y);
    if (dn.distance < 26 && dn.distance < distance) {
      // Kijelölő módban a berajzolt szakaszon belül is lehet részt kijelölni:
      // az első koppintás az egyik vége, a második a másik. Így a fölösleges
      // kerülő kivehető anélkül, hogy az egész szakaszt el kellene dobni.
      if (this.mode === 'select') {
        this.jeloldKirajzoltban(dn);
      } else {
        this.selectedDrawn = this.selectedDrawn === dn.id ? null : dn.id;
        this.drawnSel = null;
      }
      this.sel = null;
      this.draw();
      this.renderPanel();
      return;
    }

    // a nyomvonalon szakaszt csak a kijelölő módban jelölünk ki
    if (this.mode !== 'select') return;
    if (index < 0 || distance > 44) return; // nem a nyomvonalra koppintott
    this.selectedDrawn = null;

    if (!this.sel) {
      this.sel = { from: index, to: index };
      toast('Most jelölje ki a szakasz másik végét.');
    } else if (this.sel.from === this.sel.to) {
      // Az első koppintás az A pont, a második a B: a szakasz a kettő közt
      // van, akármelyik irányban. (Korábban a „közelebbi fogópont” szabály
      // ilyenkor ugyanazt a végét mozgatta, és a kijelölés egy pont maradt.)
      const a = this.sel.from;
      this.sel = { from: Math.min(a, index), to: Math.max(a, index) };
    } else {
      // kész szakasznál a közelebbi véget igazítjuk
      const dFrom = Math.abs(index - this.sel.from);
      const dTo = Math.abs(index - this.sel.to);
      if (dFrom <= dTo) this.sel.from = Math.min(index, this.sel.to);
      else this.sel.to = Math.max(index, this.sel.from);
    }
    this.draw();
    this.renderPanel();
  }

  selectedPoints() {
    if (!this.sel) return [];
    return this.points.slice(this.sel.from, this.sel.to + 1);
  }

  /* ------------------- rész kijelölése egy berajzolt szakaszon belül */

  /** Az első koppintás az egyik vég, a második a másik; utána a közelebbi. */
  jeloldKirajzoltban(dn) {
    this.selectedDrawn = dn.id;
    const d = this.drawnSel;
    if (!d || d.id !== dn.id) {
      this.drawnSel = { id: dn.id, from: dn.index, to: dn.index };
      toast('Most koppintson a kivenni kívánt rész másik végére.');
      return;
    }
    if (d.from === d.to) {
      this.drawnSel = {
        id: dn.id,
        from: Math.min(d.from, dn.index),
        to: Math.max(d.from, dn.index),
      };
      return;
    }
    // kész kijelölésnél a közelebbi véget igazítjuk
    if (Math.abs(dn.index - d.from) <= Math.abs(dn.index - d.to)) {
      this.drawnSel = { id: d.id, from: Math.min(dn.index, d.to), to: d.to };
    } else {
      this.drawnSel = { id: d.id, from: d.from, to: Math.max(dn.index, d.from) };
    }
  }

  /** A kijelölt rész pontjai — a panel és a megerősítés ebből számol. */
  drawnSelPts() {
    const d = this.drawnSel;
    if (!d) return [];
    const seg = this.drawn.find((s) => s.id === d.id);
    return seg ? seg.pts.slice(d.from, d.to + 1) : [];
  }

  /**
   * A kijelölt rész kivétele a berajzolt szakaszból. A két megmaradó vég
   * összeér: ha a kivett rész középen volt, egyenes köti össze őket — ezt
   * utána az „Úthoz illesztve” újrarajzolással lehet pontosítani.
   */
  async deleteDrawnRange() {
    const d = this.drawnSel;
    const seg = d && this.drawn.find((s) => s.id === d.id);
    if (!seg) return;
    const kivett = seg.pts.slice(d.from, d.to + 1);
    const marad = seg.pts.length - kivett.length;
    const kozepen = d.from > 0 && d.to < seg.pts.length - 1;

    const ok = await modal({
      title: 'Kijelölt rész törlése?',
      text: `${formatDistance(trackLength(kivett))} · ${kivett.length} pont kerül ki`
        + (marad < 2 ? '\n\nEzzel az egész berajzolt szakasz elfogy, tehát törlöm.' : '')
        + (kozepen && marad >= 2 ? '\n\nA két megmaradó vég egyenessel ér össze.' : ''),
      okText: 'Törlés',
    });
    if (!ok) return;

    if (marad < 2) {
      this.drawn = this.drawn.filter((s) => s.id !== seg.id);
      this.selectedDrawn = null;
    } else {
      seg.pts = seg.pts.slice(0, d.from).concat(seg.pts.slice(d.to + 1));
    }
    this.drawnSel = null;
    await this.onApply({ drawn: this.drawn });
    this.dirty = true;
    this.draw();
    this.renderPanel();
    toast(marad < 2 ? 'A berajzolt szakasz törölve.' : 'A kijelölt rész kivéve.');
  }

  /**
   * Kettévágás: a kijelölés elejénél kettészeli a szakaszt. Így a fölösleges
   * fele külön szakasz lesz, és egyben törölhető.
   */
  async splitDrawn() {
    const d = this.drawnSel;
    const seg = d && this.drawn.find((s) => s.id === d.id);
    if (!seg) return;
    const at = d.from;
    if (at < 1 || at > seg.pts.length - 2) {
      toast('A szakasz végén nincs mit kettévágni — koppintson beljebb.', 'error');
      return;
    }
    const masodik = {
      id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: (seg.name || 'Szakasz') + ' (2)',
      note: seg.note || '',
      pts: seg.pts.slice(at),
    };
    seg.pts = seg.pts.slice(0, at + 1);
    this.drawn.push(masodik);
    this.drawnSel = null;
    this.selectedDrawn = masodik.id;
    await this.onApply({ drawn: this.drawn });
    this.dirty = true;
    this.draw();
    this.renderPanel();
    toast('Kettévágva. A két fele külön-külön törölhető.');
  }

  /* ------------------------------------------- kézzel berajzolt szakasz

  Ha a kísérőautó nem járta végig a helyes kerülőt, nincs róla GPS-nyom —
  ilyenkor a hiányzó szakasz közvetlenül a térképre rajzolható. A csúcsok a
  meglévő nyomvonalhoz illeszkednek, hogy hézag nélkül csatlakozzanak.    */

  async addVertex(p) {
    const un = this.hit.unproject(p.x, p.y);
    let pt = { lat: un.lat, lon: un.lon };

    // illesztés a meglévő nyomvonalhoz vagy egy másik berajzolt csúcshoz
    const nt = this.hit.nearest(p.x, p.y);
    const nd = this.hit.nearestDrawn(p.x, p.y);
    if (nt.index >= 0 && nt.distance < SNAP_PX && nt.distance <= nd.distance) {
      const s = this.points[nt.index];
      pt = { lat: s.lat, lon: s.lon, snap: 'track' };
    } else if (nd.distance < SNAP_PX) {
      pt = { lat: nd.point.lat, lon: nd.point.lon, snap: 'drawn' };
    }

    // A koppintott pont AZONNAL megjelenik. Az útra illesztés és az
    // útvonaltervezés másodpercekig tarthat (online kiszolgálónál pláne),
    // addig is látszódjon, hogy a koppintás megtörtént.
    const prev = this.draft.pts[this.draft.pts.length - 1];
    const ideiglenes = { lat: pt.lat, lon: pt.lon, snap: pt.snap, ideiglenes: true };
    this.draft.pts.push(ideiglenes);
    this.draw();
    this.renderPanel();

    // illesztés az úthálózatra: a koppintott pont az útra kerül
    let utszam = null;
    if (!pt.snap && this.roadSnap && this.road && this.road.snap) {
      const hit = await this.road.snap(pt);
      if (hit) {
        pt = { lat: hit.lat, lon: hit.lon, snap: 'road' };
        utszam = hit.utszam;
      }
    }

    // az ideiglenes pont helyére kerül a végleges (és elé az úton vezetés)
    const hol = this.draft.pts.indexOf(ideiglenes);
    if (hol >= 0) this.draft.pts.splice(hol, 1);

    // a két pont közötti vonal kövesse az utat
    let routed = 0;
    if (prev && this.roadSnap && this.road && this.road.route) {
      const mid = await this.road.route(prev, pt);
      if (mid && mid.length) {
        for (const m of mid) this.draft.pts.push({ lat: m.lat, lon: m.lon, snap: 'road', routed: true });
        routed = mid.length;
      } else if (mid === null) {
        // mondjuk meg, MIÉRT nem sikerült — a „nem találtam utat” önmagában
        // csak bosszantó, mert nem derül ki belőle, mit lehet tenni
        const tervezheto = this.road.routeReady ? this.road.routeReady() : true;
        toast(!tervezheto
          ? 'Nincs miből útvonalat tervezni — egyenes vonallal kötöm össze.'
          : this.road.source && this.road.source() === 'online'
            ? 'Az útvonaltervező nem válaszolt (vagy nincs net) — egyenes vonallal kötöm össze.'
            : 'A két pont nem ugyanarra az útszámra esik (vagy csomóponton át vezet), '
              + 'ezért egyenes vonallal kötöm össze. Tegyen közbe egy pontot a '
              + 'csomópontnál, vagy kapcsolja be az online kiegészítést.');
      }
    }

    this.draft.pts.push(pt);
    if (routed) toast(`Úton vezetve: ${utszam ? utszam + ' · ' : ''}${routed + 1} pont.`);
    else if (pt.snap === 'road') toast(`Illesztve az útra${utszam ? ': ' + utszam : ''}.`);
    else if (pt.snap) toast('Illesztve a meglévő útvonalhoz.');
    this.draw();
    this.renderPanel();
  }

  async finishDraw() {
    const pts = this.draft ? this.draft.pts : [];
    if (pts.length < 2) {
      toast('Legalább két pont kell a szakaszhoz.', 'error');
      return;
    }
    // hiányzó belterületi átvezetés pótlása: a Közút útvonalába illesztjük
    if (this.potlas && await this.potlasBeillesztes(pts)) return;
    const res = await modal({
      title: 'Tervezett szakasz mentése',
      text: `${pts.length} pont · ${formatDistance(trackLength(pts))}`,
      fields: [
        { name: 'name', label: 'Megnevezés', placeholder: 'pl. kerülő a Fő utcán át' },
        { name: 'note', label: 'Megjegyzés', type: 'textarea', rows: 2,
          placeholder: 'pl. a bejáráskor nem hajtottunk végig rajta' },
      ],
      okText: 'Mentés',
    });
    if (!res) return;

    this.drawn.push({
      id: 'seg-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7),
      name: res.name,
      note: res.note,
      pts,
      created: Date.now(),
    });
    this.draft = this.mode === 'draw' ? { pts: [] } : null;
    await this.onApply({ drawn: this.drawn });
    this.dirty = true;
    this.draw();
    this.renderPanel();
    toast('Szakasz mentve. Rajzolhat továbbit, vagy válasszon másik módot.');
  }

  /**
   * A kijelölt szakasz ráillesztése a valódi úthálózatra.
   *
   * Az országos szelvényadatban kilométerenként van egy pont, ezért a vonal
   * kanyarban és csomópontnál levágja a kanyart. Nyílt térképadatból (OSM)
   * ráhúzzuk a tényleges útvonalra. Az eredetit megtartjuk: visszavonható.
   */
  async illesztUtra() {
    const szakasz = this.drawn.find((s) => s.id === this.selectedDrawn);
    if (!szakasz || !Array.isArray(szakasz.pts) || szakasz.pts.length < 2) {
      toast('Előbb jelöljön ki egy tervezett szakaszt.', 'error');
      return;
    }
    // ha már illesztve van, a gomb visszaállít
    if (szakasz.eredetiPts) {
      const vissza = await modal({
        title: 'Visszaállítás',
        text: 'Ez a szakasz már az úthoz van illesztve. Visszaállítsam az '
          + 'eredeti, szelvények szerinti vonalat?',
        okText: 'Visszaállítom',
      });
      if (!vissza) return;
      szakasz.pts = szakasz.eredetiPts;
      delete szakasz.eredetiPts;
      await this.onApply({ drawn: this.drawn });
      this.dirty = true;
      this.draw();
      this.renderPanel();
      toast('Az eredeti vonal visszaállítva.');
      return;
    }

    if (!this.road || !this.road.illeszt) { toast('Ez a művelet most nem érhető el.', 'error'); return; }
    if (this.road.online && !this.road.online.enabled()) {
      const be = await modal({
        title: 'Ehhez online kiegészítés kell',
        text: 'Az országos szelvényadatban kilométerenként van egy pont, ezért '
          + 'a vonal kanyarban levágja a kanyart. A valódi útvonalat nyílt '
          + 'térképadatból tudom ráhúzni — ehhez be kell kapcsolni az online '
          + 'kiegészítést.',
        okText: 'Bekapcsolom',
      });
      if (!be) return;
      this.road.online.set(true);
    }

    toast('Illesztés az úthoz… ez eltarthat egy ideig.');
    const eredeti = szakasz.pts;
    const res = await this.road.illeszt(eredeti, (arany) => {
      toast(`Illesztés az úthoz… ${Math.round(arany * 100)}%`);
    });
    if (!res || !res.pts || res.pts.length < 2) {
      toast('Nem sikerült elérni a térképadatot — a vonal változatlan.', 'error');
      return;
    }
    const elterites = Math.round(Math.abs(trackLength(res.pts) - trackLength(eredeti)));
    const ok = await modal({
      title: 'Illesztve az úthoz',
      text: `${res.illesztett}/${res.osszes} adag illeszkedett.\n`
        + `${eredeti.length} pont helyett ${res.pts.length} pont.\n`
        + `A hossz ${elterites} méterrel változott.\n\n`
        + 'A vonal mostantól az utat követi. A forrás nyílt térképadat '
        + '(OpenStreetMap) — a helyszíni viszonyok döntenek.',
      okText: 'Megtartom',
      cancelText: 'Mégse',
    });
    if (!ok) return;
    szakasz.eredetiPts = eredeti;
    szakasz.pts = res.pts;
    await this.onApply({ drawn: this.drawn });
    this.dirty = true;
    this.draw();
    this.renderPanel();
    toast('Kész: a vonal az utat követi.');
  }

  /**
   * A kézzel megrajzolt belterületi átvezetés beillesztése a Közút
   * útvonalába, a két szakasz közötti egyenes helyére. Igazzal tér vissza,
   * ha megtörtént (ilyenkor nem keletkezik külön szakasz).
   */
  async potlasBeillesztes(pts) {
    const p = this.potlas;
    const cel = this.drawn.find((d) => d.id === p.szakaszId);
    if (!cel || !Array.isArray(cel.pts)) { this.potlas = null; return false; }

    const azonos = (a, b) => a && b && a.lat === b.lat && a.lon === b.lon;
    const hol = cel.pts.findIndex((q) => azonos(q, p.hol));
    if (hol < 0) { this.potlas = null; return false; }

    // a rajz iránya mindegy: ahhoz a véghez igazítjuk, amelyik közelebb van
    const tav = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 74000);
    const sor = tav(pts[0], p.hol) <= tav(pts[pts.length - 1], p.hol) ? pts : [...pts].reverse();

    const ok = await modal({
      title: 'Beillesztem a Közút útvonalába?',
      text: `${p.nev || 'Belterületi átvezetés'}\n`
        + `${sor.length} pont · ${formatDistance(trackLength(sor))}\n\n`
        + 'A megrajzolt vonal a két szelvényezett szakasz közötti egyenes '
        + 'helyére kerül. Ha inkább külön szakaszként mentené, válassza a '
        + '„Külön szakaszként” lehetőséget.',
      okText: 'Beillesztem',
      cancelText: 'Mégse',
      extra: { text: 'Külön szakaszként', value: 'kulon', danger: false },
    });
    if (!ok) return true;                       // mégse: a rajz marad, ahogy volt
    if (ok === 'kulon') { this.potlas = null; return false; }

    const tiszta = sor.map((q) => ({ lat: q.lat, lon: q.lon, kezi: true }));
    cel.pts.splice(hol + 1, 0, ...tiszta);
    this.potlas = null;
    this.draft = { pts: [] };
    await this.onApply({ drawn: this.drawn });
    this.dirty = true;
    this.setMode('view', { quiet: true });
    this.draw();
    this.renderPanel();
    toast(`Beillesztve a Közút útvonalába: ${formatDistance(trackLength(sor))}.`);
    return true;
  }

  /**
   * A Közút által kijelölt útvonal beolvasása. Az engedélyben nem térkép
   * van, hanem szakaszok listája („51 179 -> 159 km”); ebből a betöltött
   * úthálózat alapján kirajzolható a tényleges nyomvonal.
   */
  /**
   * Miért nem jött ki egyetlen szakasz sem? Megmondjuk, mi van betöltve, és
   * felajánljuk a visszaállást a beépített országos adatra — tapasztalat
   * szerint a baj szinte mindig egy korábban kézzel betöltött, szelvény
   * nélküli (vagy más útszám-jelölésű) állomány.
   */
  async kijeloltHiba(ki) {
    const info = this.road.halozatInfo ? await this.road.halozatInfo() : null;
    const sorok = ['A felismert szakaszokhoz nem találtam adatot az úthálózatban.', ''];
    if (info) {
      sorok.push(`Betöltött úthálózat: ${info.nev}`);
      sorok.push(`${info.utak} útszám · ${info.szakaszok} szakasz · `
        + (info.szelvenyes ? 'szelvényezéssel' : 'SZELVÉNY NÉLKÜL'));
      if (info.pelda && info.pelda.length) {
        sorok.push('Útszámok benne: ' + info.pelda.join(', ') + '…');
      }
      sorok.push('');
    }
    if (ki.hiany && ki.hiany.length) {
      sorok.push('Szakaszonként:');
      for (const h of ki.hiany.slice(0, 10)) sorok.push(`  ${h.ut} ${kmSzoveg(h.tol)}–${kmSzoveg(h.ig)} km — ${h.ok}`);
      if (ki.hiany.length > 10) sorok.push(`  …és még ${ki.hiany.length - 10} szakasz`);
      sorok.push('');
    }
    const sajat = info && !info.beepitett;
    sorok.push(sajat
      ? 'Ez egy kézzel betöltött állomány. A beépített országos adattal ez a lista '
        + 'működik — visszaállítsam?'
      : 'Ellenőrizze, hogy az útszámok úgy szerepelnek-e a listában, ahogy a Közút '
        + 'írja (pl. „M5”, „405”, „1”).');

    const vissza = await modal({
      title: 'Nem sikerült megrajzolni',
      text: sorok.join('\n'),
      okText: sajat ? 'Országos adat visszaállítása' : 'Értem',
      cancelText: sajat ? 'Most nem' : 'Bezárás',
    });
    if (!vissza || !sajat || !this.road.orszagosVissza) return;
    toast('Országos adat visszaállítása…');
    const ok = await this.road.orszagosVissza();
    toast(ok ? 'Kész. Próbálja újra a beolvasást.' : 'Nem sikerült visszaállítani.', ok ? 'info' : 'error');
  }

  /**
   * A Közút útvonalának beolvasása.
   *
   * @param {string} [kezdoSzoveg] amit a mezőbe előre beírunk
   * @param {string} [indit] ha 'qr-kamera' vagy 'qr', a párbeszéd
   *   kihagyásával rögtön a QR-olvasó indul — a vezetett indulás innen
   *   küldi ide azt, aki a QR-t választotta
   */
  async kijeloltUtvonal(kezdoSzoveg = '', indit = '') {
    if (!this.road || !this.road.kijelolt) {
      toast('Ehhez az országos úthálózati adat kell — töltse újra az oldalt, '
        + 'és próbálja újra.', 'error');
      return;
    }
    // Vágólapról beillesztett KÉP: abból is kiolvassuk a QR-kódot. Gépen
    // ez a természetes mozdulat — az engedély PDF-jéből kimásolt kódot
    // nem kell előbb fájlba menteni.
    const beillesztes = async (e) => {
      const q = await qrVagolaprol(e);
      if (!q) return;                       // sima szöveg: menjen a mezőbe
      e.preventDefault();
      if (q.hiba) { toast('QR: ' + q.hiba, 'error'); return; }
      const mezo = document.querySelector('#f-szoveg');
      if (mezo) mezo.value = q.szoveg;
      toast('QR-kód beolvasva a vágólapról.');
      // rögtön indul a feldolgozás, nem kell külön megnyomni
      const gomb = document.querySelector('.modal-backdrop .modal-actions .btn.primary');
      if (gomb) gomb.click();
    };
    document.addEventListener('paste', beillesztes);

    // Telefonon a felugró billentyűzet elfedi a mezőt, ha hosszú a leírás:
    // ezért csak egy sor marad kint, a többi lenyitható.
    const res = indit || await modal({
      title: 'A Közút által kijelölt útvonal',
      text: 'Olvassa be a QR-kódot, vagy illessze be a linkjét.',
      fields: [{
        name: 'szoveg',
        label: 'Szakaszok',
        type: 'textarea',
        rows: 5,
        value: kezdoSzoveg || '',
        placeholder: '51 179 -> 159 km\nM44 44 -> 57 km',
      }],
      reszletek: {
        cim: 'Milyen sorokat ismer fel?',
        szoveg: 'QR-kód (ez a legjobb): az engedélyen lévő „Útvonal” kódból '
          + 'a Közút saját vonalát töltöm le, valódi utakon, belterületen is.\n'
          + 'Három út vezet hozzá: a „QR kamerával” gomb (telefonon és gépen '
          + 'is), a „QR képről” gomb (fotó vagy képernyőkép), vagy a kód '
          + 'képének beillesztése ide, Ctrl+V-vel. A linkje is jó:\n'
          + '    https://naviter.kozut.hu/manual-planning?externalPlanId=…\n\n'
          + 'Szakasz: útszám, kezdő és vég km szelvény.\n'
          + '    51 179 -> 159 km\n'
          + '    M44 44 -> 57 km\n'
          + 'A szelvény km+m alakban is jöhet: 813 7+371 -> 8+89 km.\n\n'
          + 'Az induló és a célállomás sorát kihagyom.\n'
          + 'Átvezető út (pl. „Tata - 8139. sz. út - Komárom”): azon vezetem át.\n'
          + 'Belterületi utcasor (pl. „Mór, Ipar u. - Mester u.”): bekapcsolt '
          + 'online kiegészítéssel rajzolom meg.',
      },
      okText: 'Beolvasás',
      // a QR-kódot az app maga olvassa ki: kamerával, képről vagy vágólapról
      extra: [
        { text: 'QR kamerával', value: 'qr-kamera', danger: false, ikon: 'foto' },
        { text: 'QR képről', value: 'qr', danger: false, ikon: 'terkep' },
      ],
    });

    document.removeEventListener('paste', beillesztes);

    // QR-kód beolvasása: élő kamerával vagy képből
    if (res === 'qr' || res === 'qr-kamera') {
      const q = res === 'qr-kamera' ? await qrKamera() : await qrValasztassal();
      if (q == null) return this.kijeloltUtvonal(kezdoSzoveg);
      if (q.hiba) {
        toast('QR: ' + q.hiba, 'error');
        return this.kijeloltUtvonal(kezdoSzoveg);
      }
      // ha a QR a Közút tervére mutat, rögtön letöltjük — nincs több koppintás
      if (this.road.naviter && naviterHivatkozas(q.szoveg)) {
        toast('QR-kód beolvasva — töltöm a Közút tervét.');
        if (await this.naviterBeolvas(q.szoveg)) return;
      }
      toast('QR-kód beolvasva.');
      return this.kijeloltUtvonal(q.szoveg);
    }
    if (!res || !res.szoveg) return;

    // Az engedélyen lévő QR-kód (vagy a belőle kapott cím) a Közút saját
    // tervét adja: valódi utakon, belterületen is. Ha ilyet kaptunk, azt
    // töltjük le — nem kell a szelvényekből visszafejteni.
    if (this.road.naviter && naviterHivatkozas(res.szoveg)) {
      if (await this.naviterBeolvas(res.szoveg)) return;
      // ha nem sikerült, essünk vissza a szelvénylistás feldolgozásra
    }

    toast('Útvonal összeállítása a szelvényekből…');
    let ki = await this.road.kijelolt(res.szoveg);
    if (!ki) {
      toast('Ehhez előbb be kell töltődnie az országos úthálózati adatnak.', 'error');
      return;
    }
    if (!ki.szakaszok.length) {
      toast('Egyetlen szakaszt sem ismertem fel. Soronként egy kell: „51 179 -> 159 km”.', 'error');
      return;
    }
    if (!ki.pts.length) {
      await this.kijeloltHiba(ki);
      return;
    }

    // Az összegzés megerősítése. Ha az online kiegészítés ki van kapcsolva,
    // de kellene (utcás átvezetés, nagy hézag), itt helyben felajánljuk —
    // és bekapcsolás után újraszámolunk, nem kell a beállításokat keresgélni.
    let dontes = null;
    for (let proba = 0; proba < 3; proba++) {
      dontes = await this.kijeloltOsszegzo(ki);
      if (dontes !== 'online' && dontes !== 'orszagos') break;
      if (dontes === 'online') {
        if (this.road.online && this.road.online.set) this.road.online.set(true);
        toast('Online kiegészítés bekapcsolva — újraszámolom…');
      } else {
        toast('Országos adat visszaállítása…');
        const sikerult = await this.road.orszagosVissza();
        if (!sikerult) { toast('Nem sikerült visszaállítani az országos adatot.', 'error'); break; }
      }
      const ujra = await this.road.kijelolt(res.szoveg);
      if (ujra && ujra.pts && ujra.pts.length) ki = ujra;
    }
    if (!dontes) return;

    const utonHossz = ki.reszek.reduce((sum, r) => sum + r.hossz, 0);
    const szakaszId = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    // a szakasz neve az engedély két vége legyen, ha megvan a listából
    const veg = ki.indulo && ki.cel ? `${ki.indulo} → ${ki.cel}`
      : (ki.indulo || ki.cel || null);
    this.drawn.push({
      id: szakaszId,
      name: veg ? `Közút: ${veg}` : 'Közút által kijelölt útvonal',
      note: ki.reszek.map((r) => `${r.ut} ${kmSzoveg(r.tol)}–${kmSzoveg(r.ig)} km`).join(', '),
      pts: ki.pts,
      kijelolt: true,
      indulo: ki.indulo || null,
      cel: ki.cel || null,
    });
    await this.onApply({ drawn: this.drawn, utvonal: { indulo: ki.indulo, cel: ki.cel } });
    this.dirty = true;
    const ide = this.kezzelIde;
    this.kezzelIde = null;
    if (ide) {
      // A hiányzó belterületi rész: odanagyítunk és rajzolásra kapcsolunk.
      // Az úthoz illesztést kikapcsoljuk: ezek az utcák nincsenek benne az
      // országos adatban, az illesztés csak elrángatná a koppintásokat.
      // A kész rajzot a Közút útvonalába illesztjük, az egyenes helyére.
      this.potlas = {
        szakaszId,
        hol: ide.hol || ide,
        hova: ide.hova || null,
        nev: [ide.telepules, (ide.nevek || []).join(' → ')].filter(Boolean).join(': '),
      };
      this.setMode('draw', { quiet: true });
      this.roadSnap = false;
      this.centerOn(this.potlas.hol.lat, this.potlas.hol.lon, 1500);
      this.renderPanel();
      toast('Itt hiányzik a belterületi átvezetés — koppintson sorban az utcákra, '
        + 'majd „Kész”. Az egyenes helyére illesztem be.');
      return;
    }
    this.setMode('view', { quiet: true });
    this.mapView.reset();            // az egész útvonal látszódjon
    this.draw();
    this.renderPanel();
    toast(`Megrajzolva: ${ki.reszek.length} szakasz, ${formatDistance(utonHossz)} az utakon.`);

    // kérésre rögtön rá is illesztjük a valódi úthálózatra
    if (this.illesztMajd) {
      this.illesztMajd = false;
      this.selectedDrawn = szakaszId;
      this.renderPanel();
      await this.illesztUtra();
    }
  }

  /**
   * A Közút saját tervének beolvasása az engedély QR-kódjából (vagy a
   * belőle kapott címből). Igazzal tér vissza, ha megtörtént.
   */
  async naviterBeolvas(szoveg) {
    const hiv = naviterHivatkozas(szoveg);
    toast('A Közút tervének letöltése…');
    const terv = await this.road.naviter(hiv);
    if (!terv || terv.hiba) {
      const ok = await modal({
        title: 'A tervet nem sikerült letölteni',
        text: `${terv && terv.hiba ? terv.hiba : 'ismeretlen hiba'}\n\n`
          + 'Ehhez internet kell. Megpróbálhatja a szakaszlistával is: '
          + 'másolja be az engedély „E. Útvonal” részét.',
        okText: 'Értem',
        cancelText: 'Mégse',
      });
      return ok === null ? true : false;        // Mégse: ne menjen tovább
    }

    const hossz = trackLength(terv.pts);
    const elteres = terv.km ? Math.abs(hossz / 1000 - terv.km) : 0;
    // a két vég: ha határátkelő, nevezzük is meg — ebből látszik az irány
    const vegek = this.road.vegpontNeve
      ? await this.road.vegpontNeve(terv.pts[0], terv.pts[terv.pts.length - 1])
      : null;
    const iranySor = vegek && (vegek.indulo || vegek.cel)
      ? `${vegek.indulo || '?'}  →  ${vegek.cel || '?'}\n` : '';
    const rendben = await modal({
      title: 'A Közút útvonala',
      text: iranySor
        + `${formatDistance(hossz)} · ${terv.pts.length} pont\n`
        + (terv.km ? `A Közút szerint ${String(terv.km.toFixed(1)).replace('.', ',')} km`
          + (elteres > 1 ? ` (az eltérés ${elteres.toFixed(1)} km)` : ' — egyezik') + '\n' : '')
        + '\nEz a Közút saját vonala: valódi utakon megy, belterületen is. '
        + 'Nem a km-szelvényekből van visszafejtve, ezért nem vágja le a kanyarokat.',
      okText: 'Megrajzolom',
      cancelText: 'Mégse',
    });
    if (!rendben) return true;

    const nev = vegek && vegek.indulo && vegek.cel
      ? `Közút: ${vegek.indulo} → ${vegek.cel}`
      : 'Közút útvonala (terv)';
    this.drawn.push({
      id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: nev,
      note: `Naviter terv · ${terv.id}`,
      pts: terv.pts,
      kijelolt: true,
      naviter: terv.id,
    });
    await this.onApply({
      drawn: this.drawn,
      utvonal: vegek && (vegek.indulo || vegek.cel)
        ? { indulo: vegek.indulo, cel: vegek.cel } : null,
    });
    this.dirty = true;
    this.setMode('view', { quiet: true });
    this.mapView.reset();
    this.draw();
    this.renderPanel();
    toast(`Megrajzolva a Közút terve: ${formatDistance(hossz)}.`);
    return true;
  }

  /**
   * A beolvasott útvonal összegzése és megerősítése.
   * @returns {Promise<true|'online'|null>} rajzolás, online újrapróbálás, vagy mégse
   */
  async kijeloltOsszegzo(ki) {
    const hossz = trackLength(ki.pts);
    // Hiányos úthálózati adat: a megépült szakasz jóval rövidebb, mint
    // amekkorát az engedély kér. Ilyenkor nem a lista rossz, hanem az adat.
    const hianyosak = ki.reszek.filter((r) => r.kert > 1500 && r.hossz < r.kert * 0.6);
    const kertOssz = ki.reszek.reduce((s, r) => s + (r.kert || 0), 0);
    const halozatInfo = this.road.halozatInfo ? await this.road.halozatInfo() : null;
    this.hianyosAdat = hianyosak.length > 0 && halozatInfo && !halozatInfo.beepitett;
    this.hianyosElol = this.hianyosAdat
      ? '⚠ A betöltött úthálózati adat hiányos — ezért rövidek a szakaszok és '
        + 'hosszúak az ugrások. Nyomja meg az „⤴ Országos adat vissza, és újra” gombot.'
      : null;
    // a szakaszokon megtett út, a csomóponti összekötések nélkül
    const utonHossz = ki.reszek.reduce((sum, r) => sum + r.hossz, 0);
    const ugrasok = ki.reszek.filter((r) => r.ugras > 1500);
    const atvezetesek = ki.reszek.filter((r) => r.atvezetes);
    // az engedély két vége: a listából olvassuk ki, és ha ÚVR-helynév,
    // a beépített határátkelő-listából a koordinátáját is tudjuk
    const vegSorok = [];
    if (ki.indulo || ki.cel) {
      vegSorok.push(`${ki.indulo || '?'}  →  ${ki.cel || '?'}`);
      for (const v of ki.vegpontok || []) {
        const cimke = v.fajta === 'indulo' ? 'Induló állomás' : 'Célállomás';
        if (v.ismeretlen) {
          vegSorok.push(`  ${cimke}: nincs a határátkelők között — nem tudom a térképre tenni.`);
        } else if (v.hozzaadva) {
          vegSorok.push(`  ${cimke}: ${v.tav} m-re volt a vonal végétől — `
            + `hozzátettem (${formatDistance(v.hozzaadva)}${v.uton ? ', valódi úton' : ', egyenessel'}).`);
        } else {
          vegSorok.push(`  ${cimke}: megvan, a vonal ott kezdődik (${v.tav} m).`);
        }
        if (v.mero) vegSorok.push('    Mérőállomás: a kérelmet be kell adni, online nem fizethető.');
      }
      vegSorok.push('');
    }

    const sorok = [
      // a hiányos adat mindent elront — ez legyen a legelső, amit lát
      ...(this.hianyosElol ? [this.hianyosElol, ''] : []),
      ...vegSorok,
      `${ki.reszek.length - atvezetesek.length} szakasz · ${formatDistance(utonHossz)} az utakon`
        + ` · ${ki.pts.length} pont`,
      `A megrajzolt vonal ${formatDistance(hossz)}, mert a szakaszok közötti `
        + 'csomópontokat egyenes köti össze.',
    ];
    if (ki.onlineKitoltes) {
      sorok.push('', `${ki.onlineKitoltes} hézagot az online útvonaltervezővel kötöttem össze.`);
    }
    if (atvezetesek.length) {
      sorok.push('', 'Átvezetés a listában megadott úton:');
      for (const a of atvezetesek) sorok.push(`  ${a.ut} · ${formatDistance(a.hossz)}`);
    }
    // belterületi átvezetés utcanevekkel („Mór, Ipar u. - Hammerstein u. …”)
    const utcasok = ki.utcasok || [];
    if (utcasok.length) {
      sorok.push('', 'Belterületi átvezetés utcákon:');
      for (const u of utcasok) {
        const hely = u.telepules ? u.telepules + ': ' : '';
        sorok.push(u.megrajzolva
          ? `  ${hely}${u.nevek.join(' → ')} — megrajzolva, ${formatDistance(u.hossz)}`
          : u.tervezett
            ? `  ${hely}${u.nevek.join(' → ')} — az útvonaltervező útján, ${formatDistance(u.hossz)}`
            : `  ${hely}${u.nevek.join(' → ')} — ezt a részt kézzel kell megrajzolni`);
        if (!u.megrajzolva && u.oka) sorok.push('    ' + utcaHibaSzoveg(u));
        if (u.tervezett) {
          sorok.push('    Ez valódi utakon megy, de nem biztos, hogy pont a '
            + 'megadott utcákon — ellenőrizze a térképen.');
        }
      }
      if (utcasok.some((u) => u.megrajzolva)) {
        sorok.push('Az utcák vonala nyílt térképadatból (OpenStreetMap) van — '
          + 'a helyszínen ellenőrizze.');
      }
      if (utcasok.some((u) => !u.megrajzolva)) {
        sorok.push(ki.online
          ? 'A belterületi utcák nincsenek benne az országos szelvényadatban, és '
            + 'most a nyílt térképadatból sem jöttek össze — ezt a részt rajzolja meg kézzel.'
          : 'A belterületi utcák nincsenek benne az országos szelvényadatban. '
            + 'Az „Online kiegészítés” bekapcsolásával (Bejárások fül, alul) meg tudom '
            + 'rajzolni őket, különben a helyükön egyenes marad.');
      }
    }
    if (ki.hiany.length) {
      sorok.push('', 'Nem találtam adatot ezekhez:');
      for (const h of ki.hiany) sorok.push(`  ${h.ut} ${kmSzoveg(h.tol)}–${kmSzoveg(h.ig)} km — ${h.ok}`);
    }

    if (!hianyosak.length && halozatInfo && !halozatInfo.beepitett) {
      sorok.push('', `A betöltött úthálózati adat: ${halozatInfo.nev} (saját állomány, `
        + `${halozatInfo.utak} útszám).`);
    }
    if (hianyosak.length) {
      sorok.push('', '⚠ Hiányos úthálózati adat — ezekből csak egy rész épült meg:');
      for (const r of hianyosak.slice(0, 8)) {
        sorok.push(`  ${r.ut} ${kmSzoveg(r.tol)}–${kmSzoveg(r.ig)} km: `
          + `${formatDistance(r.hossz)} a kért ${formatDistance(r.kert)} helyett`);
      }
      sorok.push(`Összesen ${formatDistance(utonHossz)} épült meg a kért `
        + `${formatDistance(kertOssz)}-ból.`);
      const info = halozatInfo;
      if (info) {
        sorok.push(`A betöltött adat: ${info.nev} — ${info.utak} útszám, `
          + `${info.szakaszok} szakasz${info.beepitett ? ' (beépített országos)' : ' (saját állomány)'}.`);
      }
      sorok.push(info && !info.beepitett
        ? 'Ez egy kézzel betöltött állomány. A „Közút dokumentumok” ablakban '
          + 'az „⤴ Vissza az országos adatra” gombbal állítható vissza a teljes adat.'
        : 'Töltse újra az oldalt, hogy az országos adat frissüljön. Ha így is '
          + 'hiányos marad, írja meg, melyik útszámnál.');
    }
    if (ugrasok.length) {
      sorok.push('', 'Nagyobb ugrás a szakaszok között (a csomópontot egyenes köti össze):');
      for (const u of ugrasok) {
        sorok.push(u.tol == null
          ? `  ${u.ut} átvezetés előtt ${u.ugras} m`
          : `  ${u.ut} ${kmSzoveg(u.tol)}–${kmSzoveg(u.ig)} km előtt ${u.ugras} m`);
      }
    }
    if (ugrasok.length && !ki.onlineKitoltes) {
      sorok.push(ki.online
        ? 'Ezeket most nem sikerült valódi úton átvezetni (nincs kapcsolat, '
          + 'vagy a tervező nem talált utat) — a helyükön egyenes maradt.'
        : 'Ezeket az „Online kiegészítés” bekapcsolásával valódi úton '
          + 'vezetem át (Bejárások fül, alul).');
    }
    if (ki.kihagyott.length) {
      sorok.push('', `Kihagyott sorok: ${ki.kihagyott.length} (pl. induló és célállomás)`);
    }

    // ha az online kiegészítéssel többre mennénk, egy gombbal elérhető
    const online = this.road.online && this.road.online.set;
    const segitene = !ki.online && (utcasok.some((u) => !u.megrajzolva) || ugrasok.length);
    const kezzel = utcasok.find((u) => !u.megrajzolva && !u.tervezett && u.hol && u.hol.lat != null);
    const extra = [];
    if (online && segitene) {
      extra.push({ text: 'Online kiegészítés be, és újra', value: 'online', danger: false, ikon: 'ut' });
    }
    // Az országos adat kilométerenként ad egy pontot, ezért a vonal kanyarban
    // levágja a kanyart. Itt mindjárt felajánljuk a valódi útra illesztést.
    if (this.road.illeszt) {
      extra.push({ text: 'Megrajzolom, útra illesztve', value: 'illeszt', danger: false, ikon: 'ut' });
    }
    if (kezzel) {
      extra.push({ text: 'Megrajzolom kézzel', value: 'kezzel', danger: false, ikon: 'rajz' });
    }
    // hiányos saját állománynál egy koppintással visszaállítható az országos
    if (this.hianyosAdat && this.road.orszagosVissza) {
      extra.push({ text: '⤴ Országos adat vissza, és újra', value: 'orszagos', danger: false });
    }
    const ok = await modal({
      title: 'Ezt rajzoljam meg?',
      text: sorok.join('\n'),
      okText: 'Megrajzolom',
      cancelText: 'Mégse',
      extra,
    });
    if (ok === 'online') return 'online';
    if (ok === 'orszagos') return 'orszagos';
    // kézi rajzolás: az útvonal megrajzolása után a hiányzó részre ugrunk
    if (ok === 'kezzel') { this.kezzelIde = kezzel; return true; }
    // megrajzolás, majd rögtön ráillesztés a valódi úthálózatra
    if (ok === 'illeszt') { this.illesztMajd = true; return true; }
    return ok ? true : null;
  }

  /**
   * Jelzéskép mód: az első koppintás a szakasz eleje, a második a vége.
   * Mindkettő az útra illesztve, és a kettő közötti vonal az utat követi.
   */
  /**
   * Hová esik a koppintás: a berajzolt útvonalra, a bejárt nyomvonalra,
   * vagy egyikre sem. A jelzéskép hatályát elsősorban a már meglévő
   * útvonalhoz igazítjuk — az a tényleges út, amin a szállítmány megy.
   */
  jelzesPont(p) {
    let nd = this.hit.nearestDrawn(p.x, p.y);
    if (this.jelzesA && this.jelzesA.fajta === 'rajzolt') {
      const sajat = this.hit.nearestDrawn(p.x, p.y, this.jelzesA.id);
      if (sajat && sajat.distance < 60) nd = sajat;
    }
    const nt = this.hit.nearest(p.x, p.y);
    const hatar = 34;
    if (nd && nd.distance < hatar && (nt.index < 0 || nd.distance <= nt.distance)) {
      return { lat: nd.point.lat, lon: nd.point.lon, fajta: 'rajzolt', id: nd.id, index: nd.index };
    }
    if (nt.index >= 0 && nt.distance < hatar) {
      const q = this.points[nt.index];
      return { lat: q.lat, lon: q.lon, fajta: 'nyomvonal', index: nt.index };
    }
    return null;
  }

  /** A két vég közötti vonal — lehetőleg a meglévő útvonal mentén. */
  async jelzesVonal(a, b) {
    if (a.fajta === 'rajzolt' && b.fajta === 'rajzolt' && a.id === b.id) {
      const seg = this.drawn.find((x) => x.id === a.id);
      if (seg && seg.pts.length > 1) {
        const [i, j] = a.index <= b.index ? [a.index, b.index] : [b.index, a.index];
        const resz = seg.pts.slice(i, j + 1).map((q) => ({ lat: q.lat, lon: q.lon }));
        if (resz.length > 1) return a.index <= b.index ? resz : resz.reverse();
      }
    }
    if (a.fajta === 'nyomvonal' && b.fajta === 'nyomvonal') {
      const [i, j] = a.index <= b.index ? [a.index, b.index] : [b.index, a.index];
      const resz = this.points.slice(i, j + 1).map((q) => ({ lat: q.lat, lon: q.lon }));
      if (resz.length > 1) return a.index <= b.index ? resz : resz.reverse();
    }
    // nincs közös útvonal: az úthálózatból próbáljuk, ha egy útszámra esnek
    if (this.road && this.road.szakaszVonal) {
      try {
        const r = await this.road.szakaszVonal(a, b);
        if (r && r.pts && r.pts.length > 1) return r.pts;
      } catch (_) { /* marad az egyenes */ }
    }
    return null;
  }

  async jelzesKattintas(p) {
    if (!this.onSignForRange || !this.hit || !this.hit.unproject) return;
    let pt = this.jelzesPont(p);
    if (!pt) {
      const at = this.hit.unproject(p.x, p.y);
      pt = { lat: at.lat, lon: at.lon, fajta: null };
      if (this.road && this.road.snap) {
        try {
          const h = await this.road.snap(pt);
          if (h && h.lat != null) pt = { lat: h.lat, lon: h.lon, utszam: h.utszam, fajta: 'ut' };
        } catch (_) { /* illesztés nélkül is megy */ }
      }
    }

    if (!this.jelzesA) {
      this.jelzesA = pt;
      this.draw();
      this.renderPanel();
      toast(pt.fajta === 'rajzolt' || pt.fajta === 'nyomvonal'
        ? 'Kezdet az útvonalon. Most koppintson a szakasz végére.'
        : pt.utszam
          ? `Nem az útvonalra koppintott — a(z) ${pt.utszam} útra illesztettem. `
            + 'Most a szakasz vége jön.'
          : 'Nem az útvonalra koppintott, és utat sem találtam itt. '
            + 'Most a szakasz vége jön.');
      return;
    }

    const a = this.jelzesA;
    this.jelzesA = null;
    const vonal = await this.jelzesVonal(a, pt);
    if (!vonal) {
      toast('A két vég nem egy útvonalra esik — egyenessel kötöm össze. '
        + 'Koppintson magára a vonalra, ha az utat kövesse.');
    }
    await this.onSignForRange({ lat: a.lat, lon: a.lon }, { lat: pt.lat, lon: pt.lon }, vonal);
    this.draw();
    this.renderPanel();
  }

  /**
   * A kijelölt szakaszra jelzéskép. Gépen ez a természetes út: előbb a
   * térképen kijelöljük, hol kell a tábla, és csak utána mondjuk meg, melyik.
   */
  async jelzesSzakaszra(honnan) {
    if (!this.onSignForRange) return;
    let a = null; let b = null;
    if (honnan === 'rajzolt') {
      const pts = this.drawnSelPts();
      if (pts.length < 2) { toast('Jelöljön ki egy szakaszt a vonalon.', 'error'); return; }
      a = pts[0];
      b = pts[pts.length - 1];
    } else {
      const pts = this.selectedPoints();
      if (pts.length < 2) { toast('Jelöljön ki egy szakaszt a nyomvonalon.', 'error'); return; }
      a = pts[0];
      b = pts[pts.length - 1];
    }
    const ok = await this.onSignForRange(
      { lat: a.lat, lon: a.lon },
      { lat: b.lat, lon: b.lon }
    );
    if (!ok) return;
    this.sel = null;
    this.drawnSel = null;
    this.draw();
    this.renderPanel();
  }

  currentDrawn() {
    return this.drawn.find((s) => s.id === this.selectedDrawn) || null;
  }

  async renameDrawn() {
    const seg = this.currentDrawn();
    if (!seg) return;
    const res = await modal({
      title: 'Tervezett szakasz',
      fields: [
        { name: 'name', label: 'Megnevezés', value: seg.name || '' },
        { name: 'note', label: 'Megjegyzés', type: 'textarea', rows: 2, value: seg.note || '' },
      ],
    });
    if (!res) return;
    seg.name = res.name;
    seg.note = res.note;
    await this.onApply({ drawn: this.drawn });
    this.dirty = true;
    this.renderPanel();
    toast('Mentve.');
  }

  async deleteDrawn() {
    const seg = this.currentDrawn();
    if (!seg) return;
    const ok = await modal({
      title: 'Tervezett szakasz törlése?',
      text: `${seg.name || 'Névtelen szakasz'} — ${formatDistance(trackLength(seg.pts))}`,
      okText: 'Törlés',
    });
    if (!ok) return;
    this.drawn = this.drawn.filter((s) => s.id !== seg.id);
    this.selectedDrawn = null;
    await this.onApply({ drawn: this.drawn });
    this.dirty = true;
    this.draw();
    this.renderPanel();
    toast('Szakasz törölve.');
  }

  /**
   * Egy koppintás — kész szakasz. A fordulóponttól kiindulva megkeresi a
   * teljes zsákutcát (oda- és visszautat), megmutatja, és elvetteti.
   */
  async markTurnaround() {
    if (!this.sel) {
      toast('Előbb koppintson a nyomvonalra ott, ahol visszafordultak.', 'error');
      return;
    }
    const pivot = Math.round((this.sel.from + this.sel.to) / 2);
    const found = detectTurnaround(this.points, pivot);

    if (!found.ok) {
      toast('Itt nem látok oda-vissza utat. Jelölje ki a szakaszt kézzel az A és B ponttal.', 'error');
      return;
    }

    // előbb mutassuk meg, mit talált, és csak utána kérdezzünk
    this.sel = { from: found.from, to: found.to };
    this.draw();
    this.renderPanel();

    const pts = this.selectedPoints();
    const res = await modal({
      title: 'Zsákutca elvetése',
      text: `A fordulóponttól visszafelé és előre is megtaláltam az utat: `
        + `${pts.length} pont, ${formatDistance(found.length)}. `
        + 'Ez kikerül a hivatalos útvonalból, de megmarad a felvételben.',
      fields: [{
        name: 'reason',
        label: 'Miért kellett visszafordulni?',
        type: 'textarea',
        rows: 2,
        value: 'Visszafordulás — nem járható tovább',
        placeholder: 'pl. 3,8 m magasságkorlát a hídnál',
      }],
      okText: 'Elvetés',
    });
    if (!res) return;

    for (const p of pts) { p.status = REJECTED; p.reason = res.reason; }
    await this.onApply({ updated: pts });
    this.dirty = true;
    this.sel = null;
    this.draw();
    this.renderPanel();
    toast(`Zsákutca elvetve: ${formatDistance(found.length)}.`);
  }

  /* -------------------------------------------------------------- műveletek */

  async markSelection(status) {
    const pts = this.selectedPoints();
    if (pts.length < 2) {
      toast('Jelöljön ki legalább két pontot a nyomvonalon.', 'error');
      return;
    }

    let reason = '';
    if (status === REJECTED) {
      const prev = pts.find((p) => p.reason);
      const res = await modal({
        title: 'Szakasz elvetése',
        text: `${pts.length} pont, ${formatDistance(trackLength(pts))} — az adat megmarad, de nem számít bele a hivatalos útvonalba.`,
        fields: [{
          name: 'reason',
          label: 'Miért nem járható ez a szakasz?',
          type: 'textarea',
          rows: 3,
          value: prev ? prev.reason : '',
          placeholder: 'pl. 3,8 m magasságkorlát a hídnál, vissza kellett fordulni',
        }],
        okText: 'Elvetés',
      });
      if (!res) return;
      reason = res.reason;
    }

    for (const p of pts) {
      if (status === REJECTED) { p.status = REJECTED; p.reason = reason; }
      else { delete p.status; delete p.reason; }
    }
    await this.onApply({ updated: pts });
    this.dirty = true;
    this.draw();
    this.renderPanel();
    toast(status === REJECTED ? 'Szakasz elvetve.' : 'Szakasz visszaállítva érvényesre.');
  }

  async deleteSelection() {
    const pts = this.selectedPoints();
    if (!pts.length) return;
    const ok = await modal({
      title: 'Szakasz végleges törlése?',
      text: `${pts.length} nyomvonalpont (${formatDistance(trackLength(pts))}) törlődik. Ha az információra később szükség lehet, inkább vesse el a szakaszt törlés helyett.`,
      okText: 'Végleges törlés',
    });
    if (!ok) return;

    const ids = pts.map((p) => p.id).filter((id) => id != null);
    this.points.splice(this.sel.from, this.sel.to - this.sel.from + 1);
    await this.onApply({ deleted: ids });
    this.dirty = true;
    this.sel = null;
    this.draw();
    this.renderPanel();
    toast('Szakasz törölve.');
  }

  /* --------------------------------------------------------------- kirajz */

  draw() {
    if (this.root.hidden) return;
    const prevFit = this.lastFit;
    const last = this.draft && this.draft.pts.length
      ? this.draft.pts[this.draft.pts.length - 1]
      : null;
    const opts = {
      here: this.jelzesA
        ? { lat: this.jelzesA.lat, lon: this.jelzesA.lon, color: '#f59e0b' }
        : (this.picked ? { ...this.picked, color: '#ffd60a' } : null),
      view: this.view,
      selection: this.sel,
      drawn: this.drawn,
      akadalyok: this.akadalyok,
      draft: this.draft,
      // egérrel: halvány vonal az utolsó ponttól a kurzorig
      ghost: this.mode === 'draw' && last && this.hoverPt
        ? { from: last, to: this.hoverPt }
        : (this.mode === 'jelzes' && this.jelzesA && this.hoverPt
          ? { from: this.jelzesA, to: this.hoverPt } : null),
      selectedDrawn: this.selectedDrawn,
      drawnSel: this.drawnSel,
      lineWidth: 5,
    };
    this.hit = renderTrack(this.canvas, this.points, this.items, opts);

    // ha közben megváltozott a térkép illesztése (új pont, berajzolt szakasz),
    // a nézetet igazítsuk vissza, hogy ne ugorjon el a térkép
    if (prevFit && this.hit.fit
        && rebaseView(this.mapView.view, prevFit, this.hit.fit)) {
      this.mapView.changed();
      this.hit = renderTrack(this.canvas, this.points, this.items, opts);
    }
    this.lastFit = this.hit.fit;
  }

  renderPanel() {
    if (this.pick) {
      this.renderPickPanel();
      return;
    }
    const len = lengthByStatus(this.points);
    const drawnLen = drawnLength(this.drawn);
    $('#te-ok', this.root).textContent = formatDistance(len.ok);
    $('#te-rejected', this.root).textContent = formatDistance(len.rejected);
    $('#te-drawn', this.root).textContent = formatDistance(drawnLen);
    $('#te-drawn-item', this.root).hidden = !this.drawn.length && !this.draft;

    const mode = this.mode;
    const tap = this.mouse ? 'kattintson' : 'koppintson';
    const Tap = this.mouse ? 'Kattintson' : 'Koppintson';

    for (const b of this.root.querySelectorAll('#trackedit-modes .mode')) {
      b.classList.toggle('on', b.dataset.mode === mode);
      b.setAttribute('aria-selected', b.dataset.mode === mode ? 'true' : 'false');
    }
    const body = $('#trackedit-body', this.root);
    if (body) body.className = 'm-' + mode;

    // csak az aktuális módhoz tartozó gombok látszanak
    $('#trackedit-drawbar', this.root).hidden = mode !== 'draw';
    $('#trackedit-normalbar', this.root).hidden = mode !== 'select';
    $('#trackedit-turnaround', this.root).hidden = mode !== 'select';
    $('#trackedit-selinfo', this.root).hidden = mode !== 'select' || !this.sel;
    $('#trackedit-drawnsel', this.root).hidden = mode !== 'select' || !this.drawnSel;
    const jsz = $('#trackedit-jelzes-szakasz', this.root);
    if (jsz) jsz.hidden = mode !== 'select' || !this.onSignForRange;
    // a berajzolt vonalon belüli kijelölés csak a kijelölő módban él
    if (mode !== 'select') this.drawnSel = null;
    if (mode !== 'jelzes') this.jelzesA = null;

    const hint = $('#trackedit-hint', this.root);
    const keys = $('#trackedit-keys', this.root);
    const badge = $('#trackedit-badge', this.root);
    keys.hidden = !this.mouse || mode === 'view';
    keys.textContent = mode === 'draw'
      ? 'Enter: szakasz kész · Ctrl+Z: egy pont vissza · Esc: kilépés a módból'
      : 'Esc: kilépés a módból · görgő: nagyítás';

    const snapReady = !!(this.road && this.road.ready && this.road.ready());
    const forras = snapReady && this.road.source ? this.road.source() : null;
    const snapBtn = $('#trackedit-roadsnap', this.root);
    snapBtn.hidden = mode !== 'draw';
    // A felirat azt mondja, mi történik koppintásra — a mostani állapotot a
    // gomb kiemelése mutatja. (Korábban „Úthoz illesztés ki” állt rajta, amit
    // parancsnak is lehetett érteni, pedig az állapotot jelentette.)
    const snapSzoveg = !snapReady
      ? 'Úthoz illesztés beállítása'
      : !this.roadSnap ? 'Úthoz illesztés bekapcsolása'
        : forras === 'online'
          ? 'Úthoz illesztve (online) — kikapcsolás'
          : 'Úthoz illesztve (NAP) — kikapcsolás';
    snapBtn.innerHTML = '';
    snapBtn.append(ikon('ut'), ' ' + snapSzoveg);
    snapBtn.title = snapReady
      ? (forras === 'online'
        ? 'Online útvonaltervezővel. Útszámot és szelvényt a NAP-adat ad.'
        : 'A betöltött NAP úthálózati adatból, offline.')
      : 'Kattintson ide: vagy a NAP-adatot tölti be, vagy online útkövetést kapcsol be';
    snapBtn.classList.toggle('active', snapReady && this.roadSnap);

    this.renderDrawnList();
    this.renderSections();

    if (mode === 'draw') {
      const n = this.draft ? this.draft.pts.length : 0;
      const hossz = n ? formatDistance(trackLength(this.draft.pts)) : '';
      hint.hidden = false;
      hint.textContent = n
        ? `${n} pont · ${hossz} — ${tap} a következő pontra.`
          + (snapReady && !this.roadSnap ? ' Az úthoz illesztés most ki van kapcsolva.' : '')
        : snapReady && this.roadSnap
          ? `${Tap} a szakasz elejére, majd a végére — a vonal magától az utat követi.`
          : `${Tap} sorban a szakasz pontjaira. Ha az utat kövesse magától: „Úthoz illesztés bekapcsolása”.`;
      badge.hidden = false;
      badge.innerHTML = `<svg class="ik"><use href="#ik-rajz"/></svg> Útvonal tervezése<span class="sub">${
        n ? ` · ${n} pont · ${hossz}` : (snapReady && this.roadSnap ? ' · úthoz illesztve' : '')
      }</span>`;
      $('#trackedit-draw-done', this.root).disabled = n < 2;
      $('#trackedit-draw-undo', this.root).disabled = n === 0;
      $('#trackedit-draw-cancel', this.root).disabled = n === 0;
      return;
    }

    if (mode === 'add') {
      hint.hidden = false;
      hint.textContent = `${Tap} a térképen oda, ahová az új pont kerüljön. Utána adhat hozzá `
        + 'fotót, jegyzetet, hangot, jelzésképet — ugyanúgy, mint a terepen. Több pont is '
        + 'felvehető egymás után.';
      badge.hidden = false;
      badge.innerHTML = '<svg class="ik"><use href="#ik-pont"/></svg> Pont felvétele<span class="sub"> · ' + tap + ' a helyére</span>';
      return;
    }

    if (mode === 'select') {
      // berajzolt szakaszon belüli kijelölés: saját gombsor
      const dpts = this.drawnSelPts();
      const dbox = $('#trackedit-drawnsel', this.root);
      dbox.hidden = dpts.length === 0;
      if (dpts.length) {
        $('#trackedit-drawnsel-stats', this.root).textContent =
          `${dpts.length} pont · ${formatDistance(trackLength(dpts))}`;
        $('#trackedit-drawnsel-del', this.root).disabled = dpts.length < 1;
        $('#trackedit-drawnsel-split', this.root).disabled = dpts.length < 1;
        hint.hidden = false;
        hint.textContent = this.drawnSel.from === this.drawnSel.to
          ? `Most ${tap} a kivenni kívánt rész másik végére.`
          : 'A pirossal jelölt rész kerül ki. A két megmaradó vég összeér.';
        badge.hidden = false;
        badge.innerHTML = '<svg class="ik"><use href="#ik-szakasz"/></svg> Szakasz kijelölése<span class="sub"> · a berajzolt vonalon</span>';
        return;
      }

      const hasSel = !!this.sel;
      for (const id of ['#trackedit-reject', '#trackedit-accept', '#trackedit-delete',
                        '#trackedit-clear-sel', '#trackedit-turnaround',
                        '#trackedit-jelzes-szakasz']) {
        $(id, this.root).disabled = !hasSel;
      }
      hint.hidden = false;
      hint.textContent = hasSel
        ? 'A csúszkákkal pontosítható a két vég. Utána: elvetett, érvényes vagy törlés.'
        : `${Tap} a nyomvonalra — vagy a berajzolt vonalra — a kivenni kívánt `
          + 'rész elejénél, majd a végénél.';
      badge.hidden = false;
      badge.innerHTML = '<svg class="ik"><use href="#ik-szakasz"/></svg> Szakasz kijelölése<span class="sub"> · a bejárt nyomvonalon</span>';

      if (!hasSel) return;
      const pts = this.selectedPoints();
      const rejected = pts.filter(isRejected).length;
      $('#trackedit-selstats', this.root).textContent =
        `${pts.length} pont · ${formatDistance(trackLength(pts))} · ${
          formatDuration((pts[pts.length - 1]?.t || 0) - (pts[0]?.t || 0))
        }${rejected ? ` · ${rejected} már elvetett` : ''}`;

      const max = Math.max(0, this.points.length - 1);
      const from = $('#trackedit-from', this.root);
      const to = $('#trackedit-to', this.root);
      from.max = to.max = String(max);
      from.value = String(this.sel.from);
      to.value = String(this.sel.to);
      return;
    }

    if (mode === 'jelzes') {
      hint.hidden = false;
      hint.textContent = this.jelzesA
        ? `${Tap} a szakasz végére. A vonal az utat fogja követni.`
        : `${Tap} magára az útvonalra ott, ahol a jelzéskép hatálya kezdődik, `
          + 'majd ott, ahol véget ér. A sáv a megrajzolt útvonalat fogja követni.';
      badge.hidden = false;
      badge.innerHTML = '<svg class="ik"><use href="#ik-jelzes"/></svg> Jelzéskép<span class="sub">'
        + (this.jelzesA ? ' · most a vége' : ' · a szakasz eleje') + '</span>';
      return;
    }

    // nézegetés
    badge.hidden = true;
    hint.hidden = false;
    hint.textContent = this.currentDrawn()
      ? 'Kijelölt berajzolt szakasz — átnevezhető vagy törölhető alább.'
      : 'Nagyítás, mozgatás, a jelölésekre ' + tap + ' a megnyitáshoz. '
        + 'Szerkesztéshez válasszon módot fent.';
  }

  /** Az elvetett szakaszok listája (koppintásra kijelöli). */
  renderSections() {
    const secs = rejectedSections(this.points);
    const list = $('#trackedit-sections', this.root);
    list.innerHTML = '';
    $('#trackedit-sections-wrap', this.root).hidden = secs.length === 0;
    secs.forEach((sec, i) => {
      list.appendChild(
        el('button', {
          class: 'section-row',
          type: 'button',
          onclick: () => {
            this.sel = { from: sec.from, to: sec.to };
            this.setMode('select', { quiet: true, force: true });
          },
        }, [
          el('span', { class: 'section-idx', text: String(i + 1) }),
          el('span', { class: 'section-body' }, [
            el('span', { class: 'section-reason', text: sec.reason || 'Elvetett szakasz (nincs indoklás)' }),
            el('span', { class: 'section-sub', text: `${formatDistance(sec.length)} · ${sec.count} pont` }),
          ]),
        ])
      );
    });
  }

  renderDrawnList() {
    const wrap = $('#trackedit-drawn-wrap', this.root);
    const list = $('#trackedit-drawn-list', this.root);
    wrap.hidden = this.drawn.length === 0;
    list.innerHTML = '';
    this.drawn.forEach((seg, i) => {
      const row = el('button', {
        class: 'section-row drawn' + (seg.id === this.selectedDrawn ? ' active' : ''),
        type: 'button',
        onclick: () => {
          this.selectedDrawn = seg.id === this.selectedDrawn ? null : seg.id;
          this.sel = null;
          this.draw();
          this.renderPanel();
        },
      }, [
        el('span', { class: 'section-idx', text: String(i + 1) }),
        el('span', { class: 'section-body' }, [
          el('span', { class: 'section-reason', text: seg.name || 'Tervezett szakasz' }),
          el('span', { class: 'section-sub', text: `${formatDistance(trackLength(seg.pts))} · ${seg.pts.length} pont` }),
        ]),
      ]);
      // törlés közvetlenül a listából: eddig előbb ki kellett jelölni a
      // térképen, és csak utána jelent meg a törlés gomb
      const torles = el('button', {
        class: 'section-torles', type: 'button', title: 'Szakasz törlése',
        'aria-label': 'Szakasz törlése',
        onclick: async (e) => {
          e.stopPropagation();
          this.selectedDrawn = seg.id;
          await this.deleteDrawn();
        },
      });
      torles.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" '
        + 'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
        + '<path d="M4 6.5h16"/><path d="M9 6.5V4h6v2.5"/>'
        + '<path d="M6 6.5 7 20a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5l1-13.5"/></svg>';
      const sor = el('div', { class: 'section-sor' }, [row, torles]);
      list.appendChild(sor);
    });
    // Az átnevezés/törlés gombsor csak kijelölt szakasznál van értelme —
    // eddig soha nem jelent meg, így az átnevezés elérhetetlen volt.
    const acts = $('#trackedit-drawn-actions', this.root);
    if (acts) {
      acts.hidden = !this.drawn.some((s) => s.id === this.selectedDrawn);
    }
  }
}
