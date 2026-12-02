// Pici térképrajzoló a példaoldalhoz — SAJÁT, OpenStreetMap-csempékből.
//
// Ez szándékosan nincs a magban: a mag csak koordinátákat ad, a
// megjelenítés a te dolgod. Ez itt egy ~150 soros minta arra, hogy a
// Közúttól kapott vonal és a ráolvasott akadályok hogyan kerülnek a saját
// térképedre. Nyugodtan cseréld Leafletre, MapLibre-ra vagy bármi másra.

const CSEMPE = 256;

const mercX = (lon) => (lon + 180) / 360;
const mercY = (lat) => {
  const s = Math.sin(lat * Math.PI / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
const mercLon = (x) => x * 360 - 180;
const mercLat = (y) => {
  const n = Math.PI * (1 - 2 * y);
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
};

export function terkep(vaszon, opciok = {}) {
  const {
    csempeUrl = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    felirat = '© OpenStreetMap közreműködők',
  } = opciok;

  const ctx = vaszon.getContext('2d');
  const kepek = new Map();
  let nezet = { kozepX: mercX(19.5), kozepY: mercY(47.1), zoom: 7 };
  let vonal = [];
  let jelek = [];
  let koppintas = null;

  function meret() {
    const a = vaszon.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    vaszon.width = Math.round(a.width * dpr);
    vaszon.height = Math.round(a.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w: a.width, h: a.height };
  }

  /** világkoordináta (0..1) → képernyő */
  function kepre(x, y, w, h) {
    const m = CSEMPE * 2 ** nezet.zoom;
    return [(x - nezet.kozepX) * m + w / 2, (y - nezet.kozepY) * m + h / 2];
  }
  function keprol(px, py, w, h) {
    const m = CSEMPE * 2 ** nezet.zoom;
    return [(px - w / 2) / m + nezet.kozepX, (py - h / 2) / m + nezet.kozepY];
  }

  function csempe(z, x, y) {
    const kulcs = `${z}/${x}/${y}`;
    if (kepek.has(kulcs)) return kepek.get(kulcs);
    const kep = new Image();
    kep.crossOrigin = 'anonymous';
    kep.onload = () => rajzol();
    kep.onerror = () => { kep.hibas = true; };
    kep.src = csempeUrl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    kepek.set(kulcs, kep);
    return kep;
  }

  function rajzol() {
    const { w, h } = meret();
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#e9edf4';
    ctx.fillRect(0, 0, w, h);

    const z = Math.round(nezet.zoom);
    const db = 2 ** z;
    const lepes = CSEMPE * 2 ** (nezet.zoom - z);
    const [bx, by] = kepre(0, 0, w, h);
    const tolX = Math.floor((-bx) / lepes);
    const tolY = Math.floor((-by) / lepes);
    const igX = Math.ceil((w - bx) / lepes);
    const igY = Math.ceil((h - by) / lepes);
    for (let ty = tolY; ty < igY; ty++) {
      for (let tx = tolX; tx < igX; tx++) {
        if (ty < 0 || ty >= db) continue;
        const x = ((tx % db) + db) % db;
        const kep = csempe(z, x, ty);
        if (!kep.complete || kep.hibas) continue;
        ctx.drawImage(kep, bx + tx * lepes, by + ty * lepes, lepes + 1, lepes + 1);
      }
    }

    // az útvonal
    if (vonal.length > 1) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = 7;
      vonalRajz(w, h);
      ctx.strokeStyle = '#1f6feb';
      ctx.lineWidth = 3.5;
      vonalRajz(w, h);
    }

    // az akadályok
    for (const j of jelek) {
      if (j.lat == null) continue;
      const [px, py] = kepre(mercX(j.lon), mercY(j.lat), w, h);
      if (px < -20 || py < -20 || px > w + 20 || py > h + 20) continue;
      const piros = j.sulyossag === 'utkozes';
      ctx.beginPath();
      ctx.arc(px, py, 7, 0, Math.PI * 2);
      ctx.fillStyle = piros ? '#d9534f' : '#f0a93c';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }

    if (koppintas) {
      const [px, py] = kepre(mercX(koppintas.lon), mercY(koppintas.lat), w, h);
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.font = '11px system-ui, sans-serif';
    const sz = ctx.measureText(felirat).width + 10;
    ctx.fillStyle = 'rgba(255,255,255,.78)';
    ctx.fillRect(w - sz, h - 17, sz, 17);
    ctx.fillStyle = '#333';
    ctx.fillText(felirat, w - sz + 5, h - 5);
  }

  function vonalRajz(w, h) {
    ctx.beginPath();
    for (let i = 0; i < vonal.length; i++) {
      const [px, py] = kepre(mercX(vonal[i].lon), mercY(vonal[i].lat), w, h);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  /* ------------------------------------------------------ kezelés */

  let huzas = null;
  vaszon.addEventListener('pointerdown', (e) => {
    vaszon.setPointerCapture(e.pointerId);
    huzas = { x: e.clientX, y: e.clientY, mozgott: 0 };
  });
  vaszon.addEventListener('pointermove', (e) => {
    if (!huzas) return;
    const m = CSEMPE * 2 ** nezet.zoom;
    nezet.kozepX -= (e.clientX - huzas.x) / m;
    nezet.kozepY -= (e.clientY - huzas.y) / m;
    huzas.mozgott += Math.abs(e.clientX - huzas.x) + Math.abs(e.clientY - huzas.y);
    huzas.x = e.clientX;
    huzas.y = e.clientY;
    rajzol();
  });
  vaszon.addEventListener('pointerup', (e) => {
    const volt = huzas;
    huzas = null;
    if (!volt || volt.mozgott > 6 || !api.onKoppintas) return;
    const a = vaszon.getBoundingClientRect();
    const [x, y] = keprol(e.clientX - a.left, e.clientY - a.top, a.width, a.height);
    koppintas = { lat: mercLat(y), lon: mercLon(x) };
    rajzol();
    api.onKoppintas(koppintas);
  });
  vaszon.addEventListener('wheel', (e) => {
    e.preventDefault();
    const a = vaszon.getBoundingClientRect();
    const [cx, cy] = keprol(e.clientX - a.left, e.clientY - a.top, a.width, a.height);
    nezet.zoom = Math.max(3, Math.min(18, nezet.zoom - Math.sign(e.deltaY) * 0.5));
    const [ux, uy] = keprol(e.clientX - a.left, e.clientY - a.top, a.width, a.height);
    nezet.kozepX += cx - ux;
    nezet.kozepY += cy - uy;
    rajzol();
  }, { passive: false });

  const api = {
    onKoppintas: null,
    utvonal(pts) { vonal = pts || []; rajzol(); },
    akadalyok(lista) { jelek = lista || []; rajzol(); },
    /** A megadott pontok mind látszódjanak. */
    illeszt(pts) {
      const lista = (pts || []).filter((p) => p && p.lat != null);
      if (!lista.length) return;
      const xs = lista.map((p) => mercX(p.lon));
      const ys = lista.map((p) => mercY(p.lat));
      const x0 = Math.min(...xs); const x1 = Math.max(...xs);
      const y0 = Math.min(...ys); const y1 = Math.max(...ys);
      const { w, h } = meret();
      const sz = Math.max(x1 - x0, 1e-6);
      const ma = Math.max(y1 - y0, 1e-6);
      nezet.zoom = Math.max(3, Math.min(17,
        Math.log2(Math.min((w - 40) / (sz * CSEMPE), (h - 40) / (ma * CSEMPE)))));
      nezet.kozepX = (x0 + x1) / 2;
      nezet.kozepY = (y0 + y1) / 2;
      rajzol();
    },
    ugras(lat, lon, zoom = 14) {
      nezet = { kozepX: mercX(lon), kozepY: mercY(lat), zoom };
      koppintas = { lat, lon };
      rajzol();
    },
    rajzol,
  };
  new ResizeObserver(() => rajzol()).observe(vaszon);
  rajzol();
  return api;
}
