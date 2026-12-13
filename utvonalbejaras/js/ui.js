// Közös UI segédek: értesítés, modális űrlap, megerősítés, letöltés

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/**
 * Vonalas ikon az index.html-ben lévő készletből (`<symbol id="ik-…">`).
 * Így az emodzsik helyett mindenhol ugyanaz a rajz látszik, és a szöveg
 * színét veszi fel.
 * @param {string} nev pl. 'terkep', 'foto', 'ut'
 */
export function ikon(nev) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'ik');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', '#ik-' + nev);
  svg.appendChild(use);
  return svg;
}

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) {
    if (c == null) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

let toastTimer = null;
export function toast(message, kind = 'info') {
  let box = $('#toast');
  if (!box) {
    box = el('div', { id: 'toast' });
    document.body.appendChild(box);
  }
  box.textContent = message;
  box.className = 'show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.className = ''), 3200);
}

/**
 * Modális űrlap. mezők: {name, label, type, value, placeholder, options, hint, rows}
 * extra: {text, value, danger, ikon} — harmadik gomb (pl. törlés) az űrlap alján.
 * Visszatérés: értékobjektum; null ha megszakították; az `extra.value`
 * sztring, ha a külön műveletet választották.
 */
export function modal({
  title, fields = [], okText = 'Mentés', cancelText = 'Mégse', text, extra = null, reszletek = null,
}) {
  return new Promise((resolve) => {
    const inputs = {};
    const form = el('form', { class: 'modal-form' });

    if (text) form.appendChild(el('p', { class: 'modal-text', text }));
    // Hosszabb magyarázat lenyitható dobozban: telefonon a felugró
    // billentyűzet mellett nem marad hely a bevitelnek, ha minden kilátszik.
    if (reszletek && reszletek.szoveg) {
      const box = el('details', { class: 'modal-reszletek' }, [
        el('summary', { text: reszletek.cim || 'Részletek, példák' }),
        el('p', { class: 'modal-text', text: reszletek.szoveg }),
      ]);
      form.appendChild(box);
    }

    for (const f of fields) {
      const id = 'f-' + f.name;
      const row = el('label', { class: 'field', for: id });
      row.appendChild(el('span', { class: 'field-label', text: f.label }));
      let input;
      if (f.type === 'textarea') {
        input = el('textarea', { id, rows: f.rows || 3, placeholder: f.placeholder || '' });
        input.value = f.value || '';
      } else if (f.type === 'tiles') {
        // Képes választó (pl. jelzésképek): a lapkákra koppintva jelöl ki.
        // Egy rejtett beviteli mező tartja az értéket, így a modál
        // visszatérése ugyanúgy működik, mint a többi mezőnél.
        input = el('input', { id, type: 'hidden' });
        input.value = f.value || '';
        const sel = new Set(String(f.value || '').split(',').filter(Boolean));
        const grid = el('div', { class: 'tile-grid' + (f.multi ? ' multi' : '') });
        const sync = () => {
          input.value = [...sel].join(',');
          for (const b of grid.children) b.classList.toggle('on', sel.has(b.dataset.value));
        };
        for (const o of f.options || []) {
          const tile = el('button', { type: 'button', class: 'tile', 'data-value': o.value, title: o.label }, [
            el('span', { class: 'tile-pic', html: o.html || '' }),
            el('span', { class: 'tile-label', text: o.label }),
          ]);
          tile.addEventListener('click', () => {
            if (f.multi) {
              if (sel.has(o.value)) sel.delete(o.value); else sel.add(o.value);
            } else {
              sel.clear();
              sel.add(o.value);
            }
            sync();
            if (f.onPick) f.onPick(o.value, [...sel]);
          });
          grid.appendChild(tile);
        }
        sync();
        row.appendChild(grid);
      } else if (f.type === 'select') {
        input = el('select', { id });
        for (const o of f.options || []) {
          const opt = el('option', { value: o.value, text: o.label });
          if (o.value === f.value) opt.selected = true;
          input.appendChild(opt);
        }
      } else {
        input = el('input', {
          id,
          type: f.type || 'text',
          placeholder: f.placeholder || '',
          inputmode: f.inputmode || null,
          step: f.step || null,
        });
        input.value = f.value == null ? '' : f.value;
      }
      inputs[f.name] = input;
      row.appendChild(input);
      if (f.hint) row.appendChild(el('span', { class: 'field-hint', text: f.hint }));
      form.appendChild(row);
    }

    const actions = el('div', { class: 'modal-actions' });
    // Külön művelet (pl. törlés): a mentés mellé, de attól elhúzva, hogy
    // ne lehessen véletlenül eltalálni. A modál ekkor sztringgel tér vissza.
    // több külön művelet is lehet: tömbként adható át
    for (const ex of (Array.isArray(extra) ? extra : [extra]).filter(Boolean)) {
      const more = el('button', {
        type: 'button', class: 'btn ' + (ex.danger === false ? 'ghost' : 'danger') + ' modal-extra',
      }, ex.ikon ? [ikon(ex.ikon), ' ' + (ex.text || 'Törlés')] : [ex.text || 'Törlés']);
      more.addEventListener('click', () => close(ex.value || 'extra'));
      actions.appendChild(more);
    }
    const cancel = el('button', { type: 'button', class: 'btn ghost', text: cancelText });
    const ok = el('button', { type: 'submit', class: 'btn primary', text: okText });
    actions.append(cancel, ok);
    form.appendChild(actions);

    const sheet = el('div', { class: 'modal-sheet' }, [
      el('h2', { class: 'modal-title', text: title || '' }),
      form,
    ]);
    const back = el('div', { class: 'modal-backdrop' }, [sheet]);

    const close = (value) => {
      back.remove();
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(null); } };

    cancel.addEventListener('click', () => close(null));
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
    document.addEventListener('keydown', onKey);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const out = {};
      for (const [k, node] of Object.entries(inputs)) out[k] = node.value.trim();
      close(out);
    });

    document.body.appendChild(back);
    // A felugró billentyűzet elfedheti a mezőt: minden beviteli mezőt
    // a látható területre görgetünk, amikor rákerül a fókusz.
    for (const node of Object.values(inputs)) {
      node.addEventListener('focus', () => {
        setTimeout(() => {
          try { node.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
        }, 250);
      });
    }
    const first = Object.values(inputs)[0];
    if (first) setTimeout(() => first.focus(), 50);
    else setTimeout(() => ok.focus(), 50);
  });
}

/**
 * Választó lap: cím és néhány gomb. Akkor jobb a legördülőnél, ha a
 * választás maga a művelet — egy koppintás, nem három.
 *
 * @param {{title:string, text?:string, options:Array<{value:string,label:string,hint?:string}>,
 *          cancelText?:string}} opts
 * @returns {Promise<string|null>} a választott érték, vagy null
 */
export function choose({ title, text, options = [], cancelText = 'Mégse' }) {
  return new Promise((resolve) => {
    const sheet = el('div', { class: 'modal-sheet' }, [
      el('h2', { class: 'modal-title', text: title || '' }),
      text ? el('p', { class: 'modal-text', text }) : null,
    ].filter(Boolean));

    const lista = el('div', { class: 'valaszto' });
    const back = el('div', { class: 'modal-backdrop' }, [sheet]);
    const close = (value) => {
      back.remove();
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(null); } };

    for (const o of options) {
      // nagy, ikonos kártya: egy pillantásra látszik, mi mit csinál
      // `ikon`: név a lap ikonkészletéből; `emoji`: a régebbi hívókhoz
      // nem `ikon`: az elfedné a modul `ikon()` függvényét
      const ikonElem = o.ikon
        ? el('span', { class: 'valaszto-ikon' }, [ikon(o.ikon)])
        : (o.emoji ? el('span', { class: 'valaszto-ikon', text: o.emoji }) : null);
      lista.appendChild(el('button', {
        class: 'btn ghost valaszto-gomb' + (ikonElem ? ' ikonos' : '') + (o.kiemelt ? ' kiemelt' : ''),
        type: 'button',
        onclick: () => close(o.value),
      }, [
        ikonElem,
        el('span', { class: 'valaszto-szoveg' }, [
          el('span', { class: 'valaszto-cim', text: o.label }),
          o.hint ? el('span', { class: 'valaszto-alcim', text: o.hint }) : null,
        ].filter(Boolean)),
      ].filter(Boolean)));
    }
    sheet.appendChild(lista);

    const megse = el('button', { class: 'btn ghost', type: 'button', text: cancelText });
    megse.addEventListener('click', () => close(null));
    sheet.appendChild(el('div', { class: 'modal-actions' }, [megse]));

    back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(back);
    setTimeout(() => { const b = lista.querySelector('button'); if (b) b.focus(); }, 50);
  });
}

/**
 * Fájl letöltése.
 *
 * A böngésző a blob-hivatkozásból olvassa ki az adatot, és egy nagy mentést
 * (több tíz MB fotóval) a telefon lassú tárolójára írni sokáig tarthat. Ha a
 * hivatkozást közben elengedjük, a fájl csonkán marad — ezért csak jóval
 * később, illetve az oldal elhagyásakor engedjük el.
 */
const pendingUrls = new Set();

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  pendingUrls.add(url);

  const a = el('a', { href: url, download: filename, rel: 'noopener' });
  document.body.appendChild(a);
  a.click();
  a.remove();

  // nagyobb fájlnál tovább várunk: nagyjából 10 MB-onként egy perc, max. 10 perc
  const minutes = Math.min(10, Math.max(2, Math.ceil(blob.size / (10 * 1024 * 1024))));
  setTimeout(() => {
    URL.revokeObjectURL(url);
    pendingUrls.delete(url);
  }, minutes * 60000);
}

window.addEventListener('pagehide', () => {
  for (const url of pendingUrls) URL.revokeObjectURL(url);
  pendingUrls.clear();
});

export function formatDateTime(t) {
  if (!t) return '—';
  const d = new Date(t);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}. ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatTime(t) {
  const d = new Date(t);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
