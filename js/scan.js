/* Skenování: živá kamera, nahrané fotky, příjem zadání přes QR. */
'use strict';
const Reader = {
  worker: null, seq: 0, pending: new Map(),
  init() {
    if (this.worker) return;
    this.worker = new Worker('js/worker.js');
    this.worker.onmessage = (e) => { const p = this.pending.get(e.data.id); if (p) { this.pending.delete(e.data.id); p(e.data); } };
  },
  setTests(tests) {
    this.init();
    const out = {};
    for (const t of tests) {
      const lay = Layout.layoutTest(t);
      out[t.id] = { ver: lay.ver, pages: lay.pages };
      // míchané písemky: každý arch má jiné rozvržení, worker si ho dopočítá podle čísla archu
      if (t.shuffle && t.withQuestions) out[t.id].test = Object.assign({}, t, { students: [], tasks: t.tasks.map((x) => Object.assign({}, x, { img: x.img ? 'x' : '', variants: x.variants && x.variants.map((v) => Object.assign({}, v, v.img ? { img: 'x' } : {})) })) });
    }
    this.worker.postMessage({ type: 'tests', tests: out });
  },
  run(imageData, mode, skip) {
    this.init();
    const id = ++this.seq;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.worker.postMessage({ type: 'frame', id, buf: imageData.data.buffer, w: imageData.width, h: imageData.height, mode, skip }, [imageData.data.buffer]);
    });
  },
};

// Uložení přečteného archu
async function storeSheet(r, source) {
  const key = `${r.p.testId}|${r.p.sheet}|${r.p.page}`;
  const blob = await grayToJpeg(r.img, r.W, r.H);
  await DB.put('images', key, blob);
  ImgCache.delete(key);
  const rec = { key, testId: r.p.testId, sheet: r.p.sheet, page: r.p.page, ver: r.p.ver, fills: r.fills, groupFills: r.groupFills, at: Date.now(), source };
  await DB.put('scans', key, rec);
  if (window.Sync) Sync.schedule(8000);
  // ruční opravy políček na přeskenované straně už neplatí
  const st = await DB.get('sheets', `${r.p.testId}|${r.p.sheet}`);
  if (st && st.ov) {
    const lay = Layout.layoutTest(await Data.getTest(r.p.testId), r.p.sheet);
    const page = lay.pages[r.p.page];
    let changed = false;
    for (const b of page.boxes) { const k = `${b.task}:${b.r}:${b.c}`; if (k in st.ov) { delete st.ov[k]; changed = true; } }
    if (r.p.page === 0) for (const k of Object.keys(st.ov)) if (k.startsWith('g:')) { delete st.ov[k]; changed = true; }
    if (changed) await Data.saveSheetState(st);
  }
  return rec;
}

function sheetName(test, sheet, states) {
  if (sheet >= Layout.SPARE_BASE) {
    const st = states && states[sheet];
    const s = st && st.student && test.students.find((x) => x.idx === st.student);
    return s ? s.name + ' (náhradní arch)' : `Náhradní arch ${sheet - Layout.SPARE_BASE}`;
  }
  const s = test.students.find((x) => x.idx === sheet);
  return s ? s.name : `Žák č. ${sheet}`;
}

// Zpracování fotek (i více archů na jedné fotce)
async function processPhotos(test, files, overwrite, onProgress) {
  Reader.setTests([test]);
  const existing = new Set((await Data.scans(test.id)).map((s) => s.key));
  const report = { sheets: [], dup: [], other: 0, failed: [], photosWithout: [] };
  let i = 0;
  for (const f of files) {
    i++;
    onProgress && onProgress(`Zpracovávám fotku ${i} z ${files.length}…`);
    let bmp;
    try { bmp = await createImageBitmap(f); } catch (e) { report.photosWithout.push(f.name); continue; }
    const sc = Math.min(1, 4200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    const id = ctx.getImageData(0, 0, c.width, c.height);
    const res = await Reader.run(id, 'photo', overwrite ? [] : [...existing]);
    let any = false;
    for (const r of res.results) {
      if (r.type === 'sheet' && r.p.testId === test.id) {
        await storeSheet(r, 'photo'); any = true;
        existing.add(`${r.p.testId}|${r.p.sheet}|${r.p.page}`);
        report.sheets.push(r.p);
      } else if (r.type === 'dup') { report.dup.push(r.p); any = true; }
      else if (r.type === 'fail') { report.failed.push(r.p); any = true; }
      else if (r.type === 'unknown' || r.type === 'version' || (r.p && r.p.testId !== test.id)) { report.other++; any = true; }
    }
    if (!any) report.photosWithout.push(f.name);
  }
  return report;
}

// ---------- živá kamera ----------
const Camera = {
  async open(opts) {
    // opts: {mode:'sheets'|'transfer', test, onSheet, onTransfer, getStatus}
    unlockAudio();
    this.opts = opts;
    this.stopped = false;
    this.cand = new Map();
    this.lastMsg = 0;
    const el = document.createElement('div');
    el.className = 'cam';
    el.innerHTML = `
      <video playsinline muted autoplay></video>
      <canvas class="cam-ov"></canvas>
      <div class="cam-top">
        <button class="cam-close" data-c="close">Hotovo</button>
        <div class="cam-count"></div>
        <button class="cam-torch" data-c="torch" hidden>Světlo</button>
      </div>
      <div class="cam-frame"></div>
      <div class="cam-bottom">
        <div class="cam-last"></div>
        <div class="cam-hint">Namiřte kameru na arch tak, aby byly vidět všechny čtyři černé rohové čtverečky.</div>
        <button class="cam-missing" data-c="missing" ${opts.mode === 'transfer' ? 'hidden' : ''}>Kdo ještě chybí</button>
      </div>`;
    document.body.appendChild(el);
    this.el = el;
    this.video = $('video', el);
    this.ov = $('.cam-ov', el);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      if (b.dataset.c === 'close') this.close();
      if (b.dataset.c === 'torch') this.toggleTorch();
      if (b.dataset.c === 'missing') this.showMissing();
    });
    this.updateCount();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
    } catch (e) {
      this.close();
      const msg = !navigator.mediaDevices ? 'Kamera je dostupná jen na zabezpečené adrese (https).' :
        e.name === 'NotAllowedError' ? 'Přístup ke kameře byl zamítnut. Povolte ho v nastavení prohlížeče.' :
        e.name === 'NotFoundError' ? 'Zařízení nemá kameru.' : 'Kameru se nepodařilo spustit (' + e.name + ').';
      dialog(`<p>${esc(msg)}</p><p>Místo kamery můžete archy vyfotit a nahrát fotky.</p>`);
      return;
    }
    this.video.srcObject = this.stream;
    try { await this.video.play(); } catch (e) { /* iOS spustí po interakci */ }
    const track = this.stream.getVideoTracks()[0];
    this.track = track;
    try {
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps.torch) $('.cam-torch', el).hidden = false;
      if (caps.focusMode && caps.focusMode.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    } catch (e) { /* nevadí */ }
    try { this.wake = navigator.wakeLock ? await navigator.wakeLock.request('screen') : null; } catch (e) { this.wake = null; }
    if (opts.test) Reader.setTests([opts.test]);
    this.canvas = document.createElement('canvas');
    this.loop();
  },
  async toggleTorch() {
    this.torch = !this.torch;
    try { await this.track.applyConstraints({ advanced: [{ torch: this.torch }] }); } catch (e) { toast('Světlo nelze zapnout'); }
  },
  close() {
    this.stopped = true;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.wake) this.wake.release().catch(() => {});
    if (this.el) this.el.remove();
    this.el = null;
    if (this.opts && this.opts.onClose) this.opts.onClose();
  },
  async loop() {
    while (!this.stopped) {
      const v = this.video;
      if (v.readyState >= 2 && v.videoWidth) {
        const w = v.videoWidth, h = v.videoHeight;
        this.canvas.width = w; this.canvas.height = h;
        const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(v, 0, 0, w, h);
        const id = ctx.getImageData(0, 0, w, h);
        const skip = this.opts.mode === 'sheets' && !this.opts.overwrite ? this.opts.doneKeys() : [];
        const res = await Reader.run(id, 'live', skip);
        if (this.stopped) break;
        await this.handle(res.results, w, h);
      } else {
        await new Promise((r) => setTimeout(r, 120));
      }
      await new Promise((r) => setTimeout(r, 30));
    }
  },
  drawQuad(quad, color, w, h) {
    const ov = this.ov, r = ov.getBoundingClientRect();
    ov.width = r.width * devicePixelRatio; ov.height = r.height * devicePixelRatio;
    const ctx = ov.getContext('2d');
    ctx.clearRect(0, 0, ov.width, ov.height);
    if (!quad) return;
    // video je zobrazeno jako object-fit: cover
    const s = Math.max(ov.width / w, ov.height / h);
    const ox = (ov.width - w * s) / 2, oy = (ov.height - h * s) / 2;
    ctx.strokeStyle = color; ctx.lineWidth = 4 * devicePixelRatio; ctx.lineJoin = 'round';
    ctx.beginPath();
    quad.forEach(([x, y], i) => { const X = ox + x * s, Y = oy + y * s; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
    ctx.closePath(); ctx.stroke();
    ctx.fillStyle = color.replace('rgb', 'rgba').replace(')', ',0.12)');
    ctx.fill();
  },
  say(html, kind) {
    const last = $('.cam-last', this.el);
    if (!last) return;
    last.innerHTML = html; last.className = 'cam-last ' + (kind || '');
    this.lastMsg = Date.now();
  },
  flash() {
    const f = $('.cam-frame', this.el); if (!f) return;
    f.classList.remove('flash'); void f.offsetWidth; f.classList.add('flash');
  },
  updateCount() {
    if (!this.el || !this.opts.getStatus) return;
    const st = this.opts.getStatus();
    $('.cam-count', this.el).innerHTML = st.html;
  },
  async showMissing() {
    const st = this.opts.getStatus();
    const box = document.createElement('div');
    box.className = 'cam-list';
    box.innerHTML = `<h3>Chybí (${st.missing.length})</h3>${st.missing.length ? '<ul>' + st.missing.map((m) => `<li>${esc(m)}</li>`).join('') + '</ul>' : '<p>Všechny archy jsou naskenované.</p>'}<button>Zavřít</button>`;
    box.querySelector('button').onclick = () => box.remove();
    this.el.appendChild(box);
  },
  async handle(results, w, h) {
    if (this.opts.mode === 'transfer') {
      const tr = results.find((r) => r.type === 'transfer');
      if (tr) await this.opts.onTransfer(tr.data, this);
      if (!tr && Date.now() - this.lastMsg > 4000) this.say('Namiřte na QR kódy na obrazovce počítače.');
      return;
    }
    const test = this.opts.test;
    if (!results.length) {
      this.drawQuad(null);
      if (Date.now() - this.lastMsg > 5000) this.say('Hledám arch…', 'muted');
      return;
    }
    for (const r of results) {
      if (r.type === 'sheet') {
        const key = `${r.p.testId}|${r.p.sheet}|${r.p.page}`;
        const sig = r.fills.map(Scoring.boxState).join('') + '/' + r.groupFills.map(Scoring.boxState).join('');
        const c = this.cand.get(key);
        this.drawQuad(r.quad, 'rgb(255,196,0)', w, h);
        if (c && c.sig === sig && Date.now() - c.t < 3000) {
          this.cand.delete(key);
          this.drawQuad(r.quad, 'rgb(40,200,90)', w, h);
          const info = await this.opts.onSheet(r);
          this.lastSaved = key; this.lastSavedT = Date.now();
          sounds.ok(); this.flash();
          this.say(`<b>${esc(info.name)}</b>${info.pages > 1 ? ` <span>strana ${r.p.page + 1} z ${info.pages}</span>` : ''}<small>${esc(info.note || 'Uloženo, ukažte další arch.')}</small>`, 'ok');
          this.updateCount();
          const st = this.opts.getStatus();
          if (st.missing.length === 0 && !this.doneSaid) { this.doneSaid = true; setTimeout(() => { sounds.done(); this.say('<b>Hotovo!</b><small>Všechny archy jsou naskenované.</small>', 'ok'); }, 600); }
        } else {
          this.cand.set(key, { sig, t: Date.now() });
          if (Date.now() - this.lastMsg > 1500) this.say('Držte chvíli v klidu…', 'muted');
        }
      } else if (r.type === 'dup') {
        if (this.lastSaved === `${r.p.testId}|${r.p.sheet}|${r.p.page}` && Date.now() - this.lastSavedT < 5000) { this.drawQuad(r.quad, 'rgb(40,200,90)', w, h); continue; }
        this.drawQuad(r.quad, 'rgb(120,160,255)', w, h);
        const k = r.p.sheet + '|' + r.p.page;
        if (this.lastDup !== k || Date.now() - this.lastDupT > 4000) {
          this.lastDup = k; this.lastDupT = Date.now();
          sounds.dup();
          this.say(`<b>${esc(sheetName(test, r.p.sheet, this.opts.states && this.opts.states()))}</b><small>Tento arch už je naskenovaný.</small>`, 'dup');
        }
      } else if (r.type === 'fail') {
        this.drawQuad(r.quad, 'rgb(255,120,60)', w, h);
        if (Date.now() - this.lastMsg > 1500) this.say('Vidím QR kód, ale ne všechny rohové čtverečky. Oddalte telefon nebo arch narovnejte.', 'warn');
      } else if (r.type === 'unknown' || r.type === 'version') {
        if (Date.now() - this.lastMsg > 2500) {
          sounds.bad();
          this.say(r.type === 'unknown' ? '<b>Arch z jiné písemky</b><small>Otevřete správnou písemku a skenujte znovu.</small>'
            : '<b>Arch neodpovídá zadání</b><small>Úlohy písemky byly po vytištění archů změněny.</small>', 'warn');
        }
      }
    }
  },
};
