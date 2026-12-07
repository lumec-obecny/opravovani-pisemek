/* Synchronizace přes Google Disk (skrytá složka aplikace appDataFolder, vidí ji jen tato aplikace). */
'use strict';
// Client ID aplikace v Google Cloud (není tajné). V Google Cloud Console musí mít povolený původ (Authorized JavaScript origin) adresy, kde aplikace běží.
const GOOGLE_CLIENT_ID_DEFAULT = '110951547071-k6bnf5giabni01ir7fn2e03hcq0lmcfa.apps.googleusercontent.com';
const Sync = {
  token: null, exp: 0, busy: false, last: 0, timer: null, status: '',
  get clientId() { try { return localStorage.getItem('gClientId') || GOOGLE_CLIENT_ID_DEFAULT; } catch (e) { return GOOGLE_CLIENT_ID_DEFAULT; } },
  get enabled() { try { return localStorage.getItem('syncOn') === '1' && !!this.clientId; } catch (e) { return false; } },
  init() {
    try {
      const t = JSON.parse(localStorage.getItem('gTok') || 'null');
      if (t && t.exp > Date.now() + 60000) { this.token = t.token; this.exp = t.exp; }
      this.last = +localStorage.getItem('syncLast') || 0;
    } catch (e) { /* nic */ }
    if (this.enabled && this.valid()) this.schedule(1500);
  },
  valid() { return this.token && this.exp > Date.now() + 60000; },
  loadGis() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (!this._gis) this._gis = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = res; s.onerror = () => rej(new Error('Nepodařilo se načíst přihlášení Google (jste online?).')); document.head.appendChild(s); });
    return this._gis;
  },
  // musí se volat z klepnutí (otevírá okno Google)
  async signIn(consent) {
    await this.loadGis();
    return new Promise((resolve, reject) => {
      const tc = google.accounts.oauth2.initTokenClient({
        client_id: this.clientId,
        scope: 'https://www.googleapis.com/auth/drive.appdata',
        callback: (r) => {
          if (r.error) return reject(new Error(r.error_description || r.error));
          this.token = r.access_token; this.exp = Date.now() + (r.expires_in || 3600) * 1000;
          try { localStorage.setItem('gTok', JSON.stringify({ token: this.token, exp: this.exp })); localStorage.setItem('syncOn', '1'); } catch (e) { /* nic */ }
          resolve();
        },
        error_callback: (e) => reject(new Error(e && e.type === 'popup_closed' ? 'Přihlášení bylo zavřeno.' : (e && e.message) || 'Přihlášení se nepovedlo.')),
      });
      tc.requestAccessToken({ prompt: consent ? 'consent' : '' });
    });
  },
  signOut() {
    try { if (this.token && window.google) google.accounts.oauth2.revoke(this.token, () => {}); } catch (e) { /* nic */ }
    this.token = null; this.exp = 0;
    try { localStorage.removeItem('gTok'); localStorage.setItem('syncOn', '0'); } catch (e) { /* nic */ }
    this.setStatus('');
  },
  // naplánovat synchronizaci po změně (jen pokud je platné přihlášení)
  schedule(ms = 4000) {
    if (!this.enabled || !this.valid()) { this.setStatus(this.enabled ? 'need' : ''); return; }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run().catch(() => {}), ms);
  },
  setStatus(s, extra) {
    this.status = s;
    const el = document.getElementById('syncState');
    if (el) el.innerHTML = this.statusHtml();
    if (extra) toast(extra);
  },
  statusHtml() {
    if (!this.enabled) return '';
    if (this.busy) return '<span class="sync busy">Synchronizuji…</span>';
    if (this.status === 'error') return '<button class="sync err" data-act="syncNow">Synchronizace selhala – zkusit znovu</button>';
    if (!this.valid()) return '<button class="sync need" data-act="syncNow">Synchronizovat s Google Diskem</button>';
    return `<button class="sync ok" data-act="syncNow" title="Synchronizovat teď">Synchronizováno ${this.last ? new Date(this.last).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) : ''}</button>`;
  },

  // ---------- Drive API ----------
  async api(url, opt = {}) {
    const r = await fetch(url, Object.assign({}, opt, { headers: Object.assign({ Authorization: 'Bearer ' + this.token }, opt.headers || {}) }));
    if (r.status === 401) { this.token = null; this.exp = 0; try { localStorage.removeItem('gTok'); } catch (e) { /* nic */ } throw new Error('auth'); }
    if (!r.ok) throw new Error('Google Disk: ' + r.status + ' ' + (await r.text()).slice(0, 200));
    return r;
  },
  async list() {
    const files = new Map();
    let page = '';
    do {
      const r = await (await this.api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&pageSize=1000&fields=nextPageToken,files(id,name,modifiedTime)${page ? '&pageToken=' + page : ''}`)).json();
      for (const f of r.files || []) files.set(f.name, f);
      page = r.nextPageToken;
    } while (page);
    return files;
  },
  async download(f, asBlob) {
    const r = await this.api(`https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`);
    return asBlob ? r.blob() : r.json();
  },
  async upload(files, name, data, type) {
    const body = data instanceof Blob ? data : new Blob([JSON.stringify(data)], { type: 'application/json' });
    const ex = files.get(name);
    let r;
    if (ex) {
      r = await (await this.api(`https://www.googleapis.com/upload/drive/v3/files/${ex.id}?uploadType=media&fields=id,name,modifiedTime`, { method: 'PATCH', body, headers: { 'Content-Type': type || body.type || 'application/octet-stream' } })).json();
    } else {
      const fd = new FormData();
      fd.append('metadata', new Blob([JSON.stringify({ name, parents: ['appDataFolder'] })], { type: 'application/json' }));
      fd.append('file', body);
      r = await (await this.api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime', { method: 'POST', body: fd })).json();
    }
    files.set(name, r);
    return r;
  },
  async remove(files, name) {
    const ex = files.get(name); if (!ex) return;
    await fetch(`https://www.googleapis.com/drive/v3/files/${ex.id}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + this.token } });
    files.delete(name);
  },

  // ---------- slučování ----------
  async tombs() { return (await DB.get('kv', 'tombs')) || { tests: {}, scans: {} }; },
  async addTomb(kind, key) { const t = await this.tombs(); t[kind][key] = Date.now(); await DB.put('kv', 'tombs', t); },
  // remote JSON soubor: stáhnout jen při změně (podle modifiedTime)
  async remoteJson(files, name) {
    const f = files.get(name); if (!f) return null;
    const cacheKey = 'rc:' + name;
    const c = await DB.get('kv', cacheKey);
    if (c && c.mt === f.modifiedTime) return c.data;
    const data = await this.download(f);
    await DB.put('kv', cacheKey, { mt: f.modifiedTime, data });
    return data;
  },
  async remember(files, name, data) { const f = files.get(name); if (f) await DB.put('kv', 'rc:' + name, { mt: f.modifiedTime, data }); },

  async run() {
    if (this.busy) return;
    if (!this.valid()) { this.setStatus('need'); return; }
    this.busy = true; this.setStatus('busy');
    let changedLocal = false;
    try {
      const files = await this.list();
      // náhrobky (smazané písemky a skeny)
      const rt = (await this.remoteJson(files, 'tombs.json')) || { tests: {}, scans: {} };
      const lt = await this.tombs();
      const tombs = { tests: Object.assign({}, rt.tests, lt.tests), scans: Object.assign({}, rt.scans, lt.scans) };
      if (JSON.stringify(tombs) !== JSON.stringify(rt)) { await this.upload(files, 'tombs.json', tombs); await this.remember(files, 'tombs.json', tombs); }
      await DB.put('kv', 'tombs', tombs);
      // třídy
      const rc = (await this.remoteJson(files, 'classes.json')) || [];
      const lc = await DB.all('classes');
      const cm = new Map(rc.map((c) => [c.id, c]));
      let upC = false;
      for (const c of lc) { const r = cm.get(c.id); if (!r || (c.updated || 0) > (r.updated || 0)) { cm.set(c.id, c); upC = true; } }
      for (const r of rc) { const l = lc.find((c) => c.id === r.id); if (!l || (r.updated || 0) > (l.updated || 0)) { await DB.put('classes', r.id, r); changedLocal = true; } }
      if (upC || !files.has('classes.json')) { const arr = [...cm.values()]; await this.upload(files, 'classes.json', arr); await this.remember(files, 'classes.json', arr); }
      // písemky
      const localTests = await DB.all('tests');
      const ids = new Set(localTests.map((t) => t.id));
      for (const n of files.keys()) { const m = /^test-(\w+)\.json$/.exec(n); if (m) ids.add(m[1]); }
      for (const id of ids) {
        if (tombs.tests[id]) {
          if (await DB.get('tests', id)) { await Data.deleteTest(id); changedLocal = true; }
          for (const n of [...files.keys()]) if (n === `test-${id}.json` || n === `sheets-${id}.json` || n === `scans-${id}.json` || n.startsWith(`img-${id}_`)) await this.remove(files, n);
          continue;
        }
        changedLocal = (await this.syncTest(files, id, tombs)) || changedLocal;
      }
      this.last = Date.now();
      try { localStorage.setItem('syncLast', String(this.last)); } catch (e) { /* nic */ }
      this.busy = false; this.setStatus('ok');
    } catch (e) {
      this.busy = false;
      if (e.message === 'auth') this.setStatus('need', 'Přihlášení ke Google Disku vypršelo, klepněte na Synchronizovat.');
      else { console.error(e); this.setStatus('error', 'Synchronizace selhala: ' + e.message); }
    }
    if (changedLocal && typeof render === 'function') render();
  },

  async syncTest(files, id, tombs) {
    let changed = false;
    // definice písemky
    const rt = await this.remoteJson(files, `test-${id}.json`);
    const lt = await DB.get('tests', id);
    if (rt && (!lt || (rt.updated || 0) > (lt.updated || 0))) { await DB.put('tests', id, rt); changed = true; }
    else if (lt && (!rt || (lt.updated || 0) > (rt.updated || 0))) { await this.upload(files, `test-${id}.json`, lt); await this.remember(files, `test-${id}.json`, lt); }
    // ruční body a opravy
    const rs = (await this.remoteJson(files, `sheets-${id}.json`)) || [];
    const ls = await Data.sheetStates(id);
    const sm = new Map(rs.map((s) => [s.sheet, s]));
    let upS = false;
    for (const s of ls) { const r = sm.get(s.sheet); if (!r || (s.updated || 0) > (r.updated || 0)) { sm.set(s.sheet, s); upS = true; } }
    for (const r of rs) { const l = ls.find((s) => s.sheet === r.sheet); if (!l || (r.updated || 0) > (l.updated || 0)) { await DB.put('sheets', `${id}|${r.sheet}`, r); changed = true; } }
    if (upS) { const arr = [...sm.values()]; await this.upload(files, `sheets-${id}.json`, arr); await this.remember(files, `sheets-${id}.json`, arr); }
    // skeny + obrázky
    const rsc = (await this.remoteJson(files, `scans-${id}.json`)) || [];
    const lsc = await Data.scans(id);
    const mm = new Map(rsc.map((s) => [s.key, s]));
    let upSc = false;
    const imgName = (k) => `img-${k.replace(/\|/g, '_')}.jpg`;
    for (const s of lsc) {
      if (tombs.scans[s.key] && tombs.scans[s.key] >= (s.at || 0)) { await DB.del('scans', s.key); await DB.del('images', s.key); changed = true; continue; }
      const r = mm.get(s.key);
      if (!r || (s.at || 0) > (r.at || 0)) {
        const blob = await DB.get('images', s.key);
        if (blob) await this.upload(files, imgName(s.key), blob, 'image/jpeg');
        mm.set(s.key, s); upSc = true;
      }
    }
    for (const r of rsc) {
      if (tombs.scans[r.key] && tombs.scans[r.key] >= (r.at || 0)) { mm.delete(r.key); upSc = true; await this.remove(files, imgName(r.key)); continue; }
      const l = lsc.find((s) => s.key === r.key);
      if (!l || (r.at || 0) > (l.at || 0)) {
        const f = files.get(imgName(r.key));
        if (f) { await DB.put('images', r.key, await this.download(f, true)); if (typeof ImgCache !== 'undefined') ImgCache.delete(r.key); }
        await DB.put('scans', r.key, r); changed = true;
      }
    }
    if (upSc) { const arr = [...mm.values()]; await this.upload(files, `scans-${id}.json`, arr); await this.remember(files, `scans-${id}.json`, arr); }
    return changed;
  },
};
