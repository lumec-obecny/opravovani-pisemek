/* Pomocné funkce rozhraní a práce s daty. */
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const uid = (n = 6) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ID_CHARS[b % ID_CHARS.length]).join('');
const fmt = (x) => (x == null || x === '' || isNaN(x)) ? '' : (Math.round(x * 100) / 100).toLocaleString('cs-CZ');
const fmtDate = (d) => d ? new Date(d).toLocaleDateString('cs-CZ') : '';
const isTouch = matchMedia('(pointer: coarse)').matches;

function toast(msg, kind) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show ' + (kind || '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.className = ''; }, 3200);
}

// Jednoduchý dialog. buttons: [{label, value, primary, danger}]
function dialog(html, buttons, opts = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<div class="modal ${opts.wide ? 'wide' : ''}" role="dialog" aria-modal="true">
      <div class="modal-body">${html}</div>
      <div class="modal-actions">${(buttons || [{ label: 'Zavřít', value: null }]).map((b, i) =>
        `<button data-i="${i}" class="${b.primary ? 'primary' : ''} ${b.danger ? 'danger' : ''}">${esc(b.label)}</button>`).join('')}</div></div>`;
    document.body.appendChild(wrap);
    const close = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap && !opts.sticky) return close(null);
      const b = e.target.closest('.modal-actions button');
      if (b) {
        const btn = buttons[+b.dataset.i];
        close(typeof btn.value === 'function' ? btn.value(wrap) : btn.value);
      }
    });
    if (opts.onOpen) opts.onOpen(wrap, close);
    const f = $('input,textarea,select', wrap); if (f && !isTouch) f.focus();
  });
}
const confirmDlg = (text, yes = 'Ano', danger = false) =>
  dialog(`<p>${text}</p>`, [{ label: 'Zrušit', value: false }, { label: yes, value: true, primary: !danger, danger }]);

async function saveFile(blob, name) {
  if (isTouch && navigator.canShare) {
    try {
      const file = new File([blob], name, { type: blob.type });
      if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const safeName = (s) => (s || 'pisemka').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'pisemka';

function pickFiles(accept, multiple) {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept; i.multiple = !!multiple;
    i.style.display = 'none';
    document.body.appendChild(i);
    i.onchange = () => { resolve([...i.files]); i.remove(); };
    i.click();
  });
}

// ---------- zvuk ----------
let actx = null;
function unlockAudio() {
  try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { /* bez zvuku */ }
}
function beep(freq = 1046, dur = 0.13, vol = 0.35, delay = 0) {
  if (!actx) return;
  const t0 = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  o.connect(g); g.connect(actx.destination);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
const sounds = {
  ok: () => { beep(988, 0.09); beep(1319, 0.14, 0.35, 0.09); if (navigator.vibrate) navigator.vibrate(60); },
  dup: () => { beep(660, 0.08, 0.2); },
  bad: () => { beep(300, 0.2, 0.3); if (navigator.vibrate) navigator.vibrate([40, 60, 40]); },
  done: () => { [784, 988, 1175, 1568].forEach((f, i) => beep(f, 0.14, 0.3, i * 0.11)); },
};

// ---------- base64 / komprese ----------
function u8ToB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function b64ToU8(b) { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }

// ---------- data ----------
const Data = {
  async classes() { return (await DB.all('classes')).sort((a, b) => a.name.localeCompare(b.name, 'cs')); },
  async tests() { return (await DB.all('tests')).sort((a, b) => (b.date || b.created || '').localeCompare(a.date || a.created || '')); },
  async saveClass(c) { c.updated = Date.now(); await DB.put('classes', c.id, c); if (window.Sync) Sync.schedule(); },
  async saveTest(t) { t.updated = Date.now(); await DB.put('tests', t.id, t); if (window.Sync) Sync.schedule(); },
  getTest: (id) => DB.get('tests', id),
  async scans(testId) { return DB.all('scans', testId + '|'); },
  async sheetStates(testId) { return DB.all('sheets', testId + '|'); },
  async saveSheetState(st) { st.updated = Date.now(); await DB.put('sheets', `${st.testId}|${st.sheet}`, st); if (window.Sync) Sync.schedule(); },
  async deleteTest(id) {
    await DB.del('tests', id);
    await DB.delPrefix('scans', id + '|');
    await DB.delPrefix('images', id + '|');
    await DB.delPrefix('sheets', id + '|');
  },
};

function newTask(type, n) {
  const t = { id: uid(4), type, label: String(n), points: 1, penalty: 0, key: { A: '', B: '' } };
  if (type === 'choice') { t.options = 4; t.partial = false; }
  if (type === 'yesno') { t.rows = 1; t.partial = true; }
  if (type === 'match') { t.rows = 4; t.cols = 4; t.partial = true; t.points = 2; }
  if (type === 'order') { t.rows = 4; t.partial = false; t.points = 2; }
  if (type === 'numeric') { t.digits = 3; t.decimals = 0; t.sign = false; t.points = 2; }
  if (type === 'word') { t.wide = false; }
  if (type === 'open') { t.height = 30; t.points = 3; }
  return t;
}

function parseNames(text) {
  return text.split(/\r?\n/).map((s) => s.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// ---------- obrázky skenů ----------
const ImgCache = new Map();
async function pageImage(key) {
  if (ImgCache.has(key)) return ImgCache.get(key);
  const p = (async () => {
    const blob = await DB.get('images', key);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {});
    return img;
  })();
  ImgCache.set(key, p);
  return p;
}
function grayToJpeg(buf, W, H) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const id = ctx.createImageData(W, H);
  const g = new Uint8Array(buf);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) { id.data[j] = id.data[j + 1] = id.data[j + 2] = g[i]; id.data[j + 3] = 255; }
  ctx.putImageData(id, 0, 0);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.78));
}

// výřez stránky (v mm) do canvasu
async function cropCanvas(imgKey, rect, cssScale = 1) {
  const RES = 5;
  const c = document.createElement('canvas');
  c.width = Math.round(rect.w * RES); c.height = Math.round(rect.h * RES);
  c.style.width = (rect.w * RES * cssScale) + 'px';
  c.className = 'crop';
  const img = await pageImage(imgKey);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  if (img) ctx.drawImage(img, rect.x * RES, rect.y * RES, rect.w * RES, rect.h * RES, 0, 0, c.width, c.height);
  else { ctx.fillStyle = '#999'; ctx.font = '14px sans-serif'; ctx.fillText('obrázek chybí', 8, 20); }
  c._rect = rect;
  return c;
}

// ---------- export / import ----------
async function exportBundle(testIds, withScans) {
  const tests = [], scans = [], sheets = [], files = {};
  for (const id of testIds) {
    const t = await Data.getTest(id);
    if (!t) continue;
    tests.push(t);
    if (withScans) {
      for (const s of await Data.scans(id)) {
        scans.push(s);
        const blob = await DB.get('images', s.key);
        if (blob) files['img/' + s.key.replace(/\|/g, '_') + '.jpg'] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
      }
      sheets.push(...await Data.sheetStates(id));
    }
  }
  const classes = withScans === 'all' ? await Data.classes() : [];
  files['opravovani.json'] = fflate.strToU8(JSON.stringify({ format: 'opravovani', version: 1, exported: Date.now(), tests, scans, sheets, classes }));
  return new Blob([fflate.zipSync(files)], { type: 'application/zip' });
}

async function importBundleData(data, files) {
  if (!data || data.format !== 'opravovani') throw new Error('Soubor nepochází z této aplikace.');
  let nt = 0, ns = 0;
  for (const t of data.tests || []) {
    const cur = await Data.getTest(t.id);
    if (!cur || (t.updated || 0) >= (cur.updated || 0)) { await DB.put('tests', t.id, t); nt++; }
  }
  for (const s of data.scans || []) {
    const cur = await DB.get('scans', s.key);
    if (cur && (cur.at || 0) >= (s.at || 0)) continue;
    const f = files && files['img/' + s.key.replace(/\|/g, '_') + '.jpg'];
    if (f) { await DB.put('images', s.key, new Blob([f], { type: 'image/jpeg' })); ImgCache.delete(s.key); }
    await DB.put('scans', s.key, s); ns++;
  }
  for (const st of data.sheets || []) {
    const k = `${st.testId}|${st.sheet}`;
    const cur = await DB.get('sheets', k);
    if (!cur || (st.updated || 0) >= (cur.updated || 0)) await DB.put('sheets', k, st);
  }
  for (const c of data.classes || []) if (!(await DB.get('classes', c.id))) await DB.put('classes', c.id, c);
  return { tests: nt, scans: ns };
}
async function importFile(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const files = fflate.unzipSync(buf);
    const data = JSON.parse(fflate.strFromU8(files['opravovani.json']));
    return importBundleData(data, files);
  }
  return importBundleData(JSON.parse(new TextDecoder().decode(buf)), null);
}

// QR přenos zadání: OPT:<id>:<i>:<n>:<base64>
// 1×1 bílý PNG – při přenosu přes QR nahrazuje obrázky úloh (rozvržení archu zůstane stejné)
const IMG_STUB = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg==';
function transferChunks(test) {
  const lite = Object.assign({}, test, { tasks: test.tasks.map((t) => t.img ? Object.assign({}, t, { img: IMG_STUB }) : t) });
  const json = JSON.stringify({ format: 'opravovani', version: 1, tests: [lite] });
  const b64 = u8ToB64(fflate.deflateSync(fflate.strToU8(json), { level: 9 }));
  const size = 700, n = Math.ceil(b64.length / size), tid = uid(3);
  return Array.from({ length: n }, (_, i) => `OPT:${tid}:${i + 1}:${n}:${b64.slice(i * size, (i + 1) * size)}`);
}
function qrDataUrl(text, cell = 4) {
  const q = qrcode(0, 'L');
  q.addData(text, 'Byte');
  q.make();
  return q.createDataURL(cell, 4);
}
