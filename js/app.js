/* Opravování písemek – hlavní aplikace (pohledy a jejich obsluha). */
'use strict';
const S = { view: 'home', testId: null, tab: 'edit', ctx: null, overwrite: false };
const app = () => $('#app');
const TYPE_KEYS = Object.keys(Layout.TYPES);
const KEY_HINT = {
  choice: 'např. B', yesno: 'např. ANNA', match: 'např. BADC', order: 'např. CABD',
  numeric: 'např. 12,5', word: 'správně', open: 'nepovinné',
};

// ---------- směrování ----------
function go(hash) { if (location.hash !== hash) location.hash = hash; else route(); }
async function route() {
  const h = location.hash.replace(/^#\/?/, '').split('/');
  if (h[0] === 'test' && h[1]) { S.view = 'test'; S.testId = h[1]; S.tab = h[2] || 'edit'; }
  else if (h[0] === 'classes') S.view = 'classes';
  else S.view = 'home';
  window.scrollTo(0, 0);
  await render();
}
async function render() {
  if (S.view === 'home') return renderHome();
  if (S.view === 'classes') return renderClasses();
  if (S.view === 'test') return renderTest();
}

// ---------- domů ----------
async function renderHome() {
  const tests = await Data.tests();
  const counts = {};
  for (const t of tests) {
    const scans = await DB.keys('scans', t.id + '|');
    const sheets = new Set(scans.map((k) => k.split('|')[1]));
    counts[t.id] = sheets.size;
  }
  app().innerHTML = `
  <header class="bar"><h1>Opravování písemek</h1></header>
  <main class="wrap">
    <div class="actions">
      <button class="primary big" data-act="newTest">Nová písemka</button>
      <button data-act="classes">Třídy a žáci</button>
      <button data-act="importFile">Načíst ze souboru</button>
      <button data-act="importQR">Načíst z QR kódu</button>
    </div>
    ${tests.length ? `<ul class="cards">${tests.map((t) => `
      <li><a class="card" href="#/test/${t.id}/${counts[t.id] ? 'results' : 'edit'}">
        <span class="card-title">${esc(t.name || 'Bez názvu')}</span>
        <span class="card-meta">${esc(t.className || '')}${t.className && t.date ? ' · ' : ''}${fmtDate(t.date)}</span>
        <span class="card-meta">${t.tasks.length} úloh · ${t.students.length} žáků · naskenováno ${counts[t.id]}</span>
      </a></li>`).join('')}</ul>`
    : `<div class="empty"><p><b>Zatím tu nejsou žádné písemky.</b></p><p>Založte novou písemku: zadáte žáky, úlohy a správné odpovědi a aplikace vytvoří odpovědní archy k vytištění.</p></div>`}
    <section class="panel syncp">
      <h2>Synchronizace telefonu a počítače</h2>
      ${Sync.enabled ? `<p>Data se ukládají i do skryté složky aplikace ve vašem Google Disku a ve všech zařízeních se slučují samy.</p><div class="row"><span id="syncState">${Sync.statusHtml()}</span><button class="small" data-act="syncSetup">Nastavení</button></div>`
        : `<p class="muted">Zapněte, pokud chcete mít stejné písemky, skeny a body v telefonu i v počítači bez přenášení souborů. Data se uloží do soukromé skryté složky ve vašem Google Disku.</p><button data-act="syncSetup">Zapnout synchronizaci s Google Diskem</button>`}
    </section>
    <footer class="foot">
      <p>${Sync.enabled ? 'Data jsou uložená v tomto zařízení a ve vašem Google Disku. Nikam jinam se neodesílají.' : 'Všechna data (jména žáků, skeny, body) jsou uložená jen v tomto zařízení a nikam se neodesílají.'}</p>
      <p><button class="link" data-act="backup">Zálohovat všechna data do souboru</button> · <button class="link" data-act="importFile">Obnovit ze zálohy</button> · <button class="link" data-act="help">Jak to funguje</button></p>
      ${DB.isMemory ? '<p class="warn">Prohlížeč nepovoluje ukládání dat – po zavření stránky se vše ztratí.</p>' : ''}
    </footer>
  </main>`;
}

async function newTest() {
  const classes = await Data.classes();
  const t = {
    id: uid(6), name: '', classId: '', className: '', date: new Date().toISOString().slice(0, 10),
    paper: 'A4', print: 'A4', groups: ['A', 'B'], minZero: true, spares: 2,
    tasks: [], students: [], grades: Scoring.DEFAULT_GRADES.map((g) => ({ ...g })), created: Date.now(),
  };
  if (classes.length === 1) { t.classId = classes[0].id; t.className = classes[0].name; t.students = classes[0].students.map((n, i) => ({ idx: i + 1, name: n })); }
  for (let i = 1; i <= 5; i++) t.tasks.push(newTask('choice', i));
  await Data.saveTest(t);
  go(`#/test/${t.id}/edit`);
}

// ---------- třídy ----------
async function renderClasses() {
  const classes = await Data.classes();
  app().innerHTML = `
  <header class="bar"><a class="back" href="#/">‹ Zpět</a><h1>Třídy a žáci</h1></header>
  <main class="wrap">
    <p class="muted">Seznam žáků zadáte jednou a pak ho jen vyberete u každé písemky. Jméno na každý řádek, můžete vložit sloupec z Excelu.</p>
    <div class="actions"><button class="primary" data-act="newClass">Nová třída</button></div>
    <div class="classes">${classes.map((c) => `
      <section class="panel" data-cid="${c.id}">
        <div class="row"><label class="grow">Název třídy <input data-cf="name" value="${esc(c.name)}"></label>
        <button class="danger small" data-act="delClass">Smazat</button></div>
        <label>Žáci (${c.students.length}) <textarea data-cf="students" rows="${Math.min(14, Math.max(4, c.students.length + 1))}">${esc(c.students.join('\n'))}</textarea></label>
      </section>`).join('') || '<p class="empty">Zatím žádná třída.</p>'}</div>
  </main>`;
}

// ---------- písemka ----------
async function loadCtx(test) {
  const lay = Layout.layoutTest(test);
  const scans = await Data.scans(test.id);
  const states = Object.fromEntries((await Data.sheetStates(test.id)).map((s) => [s.sheet, s]));
  const bySheet = new Map();
  for (const s of scans) {
    if (!bySheet.has(s.sheet)) bySheet.set(s.sheet, { sheet: s.sheet, pages: [] });
    bySheet.get(s.sheet).pages[s.page] = s;
  }
  for (const [sheet, o] of bySheet) {
    o.st = states[sheet] || { testId: test.id, sheet, ov: {}, manual: {} };
    o.st.ov = o.st.ov || {}; o.st.manual = o.st.manual || {};
    sheetLay(test, o);
    o.ev = Scoring.evaluate(o.test, o.lay, o.pages, o.st);
  }
  const studentSheet = new Map();
  for (const [sheet, o] of bySheet) if (sheet < Layout.SPARE_BASE) studentSheet.set(sheet, sheet);
  for (const [sheet, o] of bySheet) if (sheet >= Layout.SPARE_BASE && o.st.student) studentSheet.set(o.st.student, sheet);
  S.ctx = { test, lay, bySheet, states, studentSheet };
  return S.ctx;
}
// rozvržení a zadání konkrétního archu (u míchaných písemek má každý arch jiné)
function sheetLay(test, o) {
  o.lay = Layout.layoutTest(test, o.sheet);
  o.test = o.lay.test;
  return o.lay;
}
async function refreshSheet(sheet) {
  const c = S.ctx; const o = c.bySheet.get(sheet);
  sheetLay(c.test, o);
  o.ev = Scoring.evaluate(o.test, o.lay, o.pages, o.st);
  await Data.saveSheetState(o.st);
  c.states[sheet] = o.st;
  c.studentSheet.clear();
  for (const [sh] of c.bySheet) if (sh < Layout.SPARE_BASE) c.studentSheet.set(sh, sh);
  for (const [sh, x] of c.bySheet) if (sh >= Layout.SPARE_BASE && x.st.student) c.studentSheet.set(x.st.student, sh);
}

function reviewCount(ctx) {
  let n = 0;
  for (const o of ctx.bySheet.values()) {
    n += o.ev.reviewCount + o.ev.manualCount + (o.ev.group ? 0 : 1);
    if (o.sheet >= Layout.SPARE_BASE && !o.st.student) n++;
  }
  return n;
}

async function renderTest() {
  const test = await Data.getTest(S.testId);
  if (!test) { go('#/'); return; }
  const ctx = await loadCtx(test);
  const rc = reviewCount(ctx);
  const tabs = [['edit', 'Zadání'], ['print', 'Archy'], ['scan', 'Skenování'], ['review', 'Kontrola' + (rc ? ` <span class="badge">${rc}</span>` : '')], ['results', 'Výsledky']];
  app().innerHTML = `
  <header class="bar"><a class="back" href="#/">‹ Písemky</a><h1>${esc(test.name || 'Nová písemka')}</h1><span id="syncState">${Sync.statusHtml()}</span>
    <button class="bar-btn" data-act="testMenu" aria-label="Další volby">⋯</button></header>
  <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/test/${test.id}/${k}" class="${S.tab === k ? 'on' : ''}">${l}</a>`).join('')}</nav>
  <main class="wrap" id="tab"></main>`;
  const fn = { edit: tabEdit, print: tabPrint, scan: tabScan, review: tabReview, results: tabResults }[S.tab] || tabEdit;
  await fn(ctx);
}

// ----- záložka Zadání -----
function locked(test) { return !!test.printedVer && test.printedVer === Layout.structureHash(test) && !test.unlocked; }

function taskParams(t, dis) {
  const num = (f, label, min, max, step = 1) => `<label class="p">${label}<input type="number" inputmode="numeric" data-f="${f}" value="${esc(t[f])}" min="${min}" max="${max}" step="${step}" ${dis}></label>`;
  const chk = (f, label) => `<label class="p chk"><input type="checkbox" data-f="${f}" ${t[f] ? 'checked' : ''} ${dis}>${label}</label>`;
  switch (t.type) {
    case 'choice': return num('options', 'možností', 2, 10);
    case 'yesno': return num('rows', 'tvrzení', 1, 12);
    case 'match': return num('rows', 'řádků', 1, 12) + num('cols', 'možností', 2, 10);
    case 'order': return num('rows', 'položek', 2, 10);
    case 'numeric': return num('digits', 'číslic', 1, 8) + num('decimals', 'z toho desetinných', 0, 7) + chk('sign', 'znaménko −');
    case 'word': return chk('wide', 'přes celou šířku');
    case 'open': return num('height', 'výška pole (mm)', 15, 200, 5);
  }
  return '';
}
function taskRow(test, t, i) {
  const lk = locked(test);
  const dis = lk ? 'disabled' : '';
  const groups = test.groups || ['A', 'B'];
  const multi = ['yesno', 'match', 'order'].includes(t.type) || t.type === 'choice';
  const keyIn = (g) => {
    const err = Scoring.keyError(t, t.key[g]);
    return `<label class="p key">${groups.length > 1 ? 'klíč ' + g : 'správně'}<input data-f="key${g}" value="${esc(t.key[g] || '')}" placeholder="${KEY_HINT[t.type]}" autocomplete="off" autocapitalize="characters" spellcheck="false" class="${err ? 'bad' : ''}" title="${esc(err)}"></label>`;
  };
  return `<div class="task" data-tid="${t.id}">
    <div class="task-main">
      <span class="tnum">${esc(t.label)}.</span>
      <select data-f="type" ${dis} aria-label="Typ úlohy">${TYPE_KEYS.map((k) => `<option value="${k}" ${t.type === k ? 'selected' : ''}>${Layout.TYPES[k]}</option>`).join('')}</select>
      ${taskParams(t, dis)}
      <label class="p">body<input type="number" inputmode="decimal" data-f="points" value="${esc(t.points)}" min="0" step="0.5"></label>
      ${groups.map(keyIn).join('')}
      <button class="icon" data-act="taskMore" aria-label="Další nastavení úlohy">⋯</button>
    </div>
    ${test.withQuestions ? `<textarea class="qtext" data-f="text" rows="${Math.min(6, Math.max(2, String(t.text || '').split('\n').length))}" placeholder="Znění otázky${t.type === 'choice' ? ', možnosti napište na samostatné řádky, např. A) …' : ''}" ${dis}>${esc(t.text || '')}</textarea>
    <div class="qimg">${t.img ? `<img src="${esc(t.img)}" alt="Obrázek k úloze ${esc(t.label)}">
      <label class="p">výška obrázku (mm)<input type="number" inputmode="decimal" data-f="imgH" value="${esc(Layout.imageHeight(t))}" min="5" max="200" step="1" ${dis}></label>
      <button class="small danger" data-act="taskImgDel" ${dis}>Odebrat obrázek</button>` : `<button class="small" data-act="taskImg" ${dis}>Přidat obrázek (vzorec, schéma…)</button>`}</div>` : ''}
    <div class="task-err">${groups.map((g) => Scoring.keyError(t, t.key[g])).filter(Boolean).map(esc).join(' · ')}</div>
    ${Array.isArray(t.variants) && t.variants.length ? `<p class="note">Úloha má ${t.variants.length} variant (žáci dostanou různé vzorce${test.shuffle ? '' : ' – projeví se jen při zapnutém míchání'}). Zobrazená je předloha, varianty se upravují novým importem.</p>` : ''}
    <div class="task-more" hidden>
      <label class="p">označení<input data-f="label" value="${esc(t.label)}" ${dis} maxlength="4"></label>
      ${Layout.isManual(t) ? '' : `<label class="p">záporné body za chybu<input type="number" inputmode="decimal" data-f="penalty" value="${esc(t.penalty || 0)}" min="0" step="0.5"></label>`}
      ${test.withQuestions && t.type !== 'word' && t.type !== 'open' ? `<label class="p chk"><input type="checkbox" data-f="wide" ${t.wide ? 'checked' : ''} ${dis}>přes celou šířku archu</label>` : ''}
      ${test.shuffle && test.withQuestions ? `<label class="p chk"><input type="checkbox" data-f="pinned" ${t.pinned ? 'checked' : ''} ${dis}>pevné místo (nemíchat pořadí)</label>
      <label class="p chk"><input type="checkbox" data-f="noShuffle" ${t.noShuffle ? 'checked' : ''} ${dis}>nemíchat možnosti</label>` : ''}
      ${t.type === 'choice' ? `<label class="p chk"><input type="checkbox" data-f="perBox" ${t.perBox ? 'checked' : ''}>body za každé políčko (i správně nezaškrtnuté)</label>` : ''}
      ${multi && t.type !== 'numeric' ? `<label class="p chk"><input type="checkbox" data-f="partial" ${t.partial ? 'checked' : ''}>${t.type === 'choice' ? 'víc správných: částečné body' : 'body za každou správnou položku'}</label>` : ''}
      <span class="grow"></span>
      <button class="small" data-act="taskUp" ${dis || (i === 0 ? 'disabled' : '')}>↑</button>
      <button class="small" data-act="taskDown" ${dis || (i === test.tasks.length - 1 ? 'disabled' : '')}>↓</button>
      <button class="small" data-act="taskDup" ${dis}>Duplikovat</button>
      <button class="small danger" data-act="taskDel" ${dis}>Smazat</button>
    </div>
  </div>`;
}

async function tabEdit(ctx) {
  const test = ctx.test;
  const classes = await Data.classes();
  const lk = locked(test);
  const lay = ctx.lay;
  const maxPts = test.tasks.reduce((a, t) => a + (+t.points || 0), 0);
  $('#tab').innerHTML = `
  <section class="panel">
    <h2>Základní údaje</h2>
    <div class="grid2">
      <label>Název písemky <input data-tf="name" value="${esc(test.name)}" placeholder="např. Buňka – opakování"></label>
      <label>Datum <input type="date" data-tf="date" value="${esc(test.date || '')}"></label>
      <label>Skupiny
        <select data-tf="groups" ${lk ? 'disabled' : ''}><option value="AB" ${(test.groups || []).length > 1 ? 'selected' : ''}>A a B (žák zaškrtne na archu)</option><option value="A" ${(test.groups || []).length === 1 ? 'selected' : ''}>jen jedna</option></select></label>
      <label>Velikost archu
        <select data-tf="paper" ${lk ? 'disabled' : ''}><option value="A4" ${test.paper === 'A4' ? 'selected' : ''}>A4</option><option value="A5" ${test.paper === 'A5' ? 'selected' : ''}>A5</option></select></label>
    </div>
    <label class="chk"><input type="checkbox" data-tf="withQuestions" ${test.withQuestions ? 'checked' : ''} ${lk ? 'disabled' : ''}> Tisknout znění otázek přímo na arch (žáci pak nepotřebují zvláštní papír se zadáním)</label>
    ${test.withQuestions ? `<label class="chk"><input type="checkbox" data-tf="shuffle" ${test.shuffle ? 'checked' : ''} ${lk ? 'disabled' : ''}> Zamíchat pro každého žáka pořadí úloh a možností (míchají se řádky v otázce začínající A, B, C… / 1, 2, 3… / a), b)…; náhled níže je nezamíchaný)</label>` : ''}
    <label class="chk"><input type="checkbox" data-tf="minZero" ${test.minZero !== false ? 'checked' : ''}> Úloha nemůže mít méně než 0 bodů (při záporných bodech za chybu)</label>
  </section>

  <section class="panel">
    <h2>Žáci <span class="muted">(${test.students.length})</span></h2>
    <div class="row">
      <label class="grow">Načíst ze třídy
        <select data-act-change="pickClass"><option value="">– vyberte –</option>${classes.map((c) => `<option value="${c.id}" ${test.classId === c.id ? 'selected' : ''}>${esc(c.name)} (${c.students.length})</option>`).join('')}</select></label>
      <label class="grow">Označení třídy na archu <input data-tf="className" value="${esc(test.className || '')}" placeholder="např. 7.B"></label>
    </div>
    <details ${test.students.length ? '' : 'open'}><summary>Upravit seznam žáků této písemky</summary>
      <textarea data-act-change="students" rows="8" placeholder="Jméno na každý řádek">${esc(test.students.map((s) => s.name).join('\n'))}</textarea>
      <p class="muted">Změny se týkají jen této písemky. Trvalý seznam upravíte v části Třídy a žáci.</p>
    </details>
  </section>

  <section class="panel">
    <h2>Úlohy a správné odpovědi <span class="muted">(${test.tasks.length} úloh, ${fmt(maxPts)} bodů)</span></h2>
    ${lk ? `<div class="note">Archy už jsou vytištěné, proto nelze měnit rozložení úloh (typ, počet možností, pořadí). Klíč a body upravovat můžete. <button class="link" data-act="unlock">Přesto upravit rozložení</button></div>` : ''}
    ${test.printedVer && !lk && test.printedVer !== Layout.structureHash(test) ? `<div class="note warn">Rozložení se od tisku změnilo. Dříve vytištěné archy už aplikace nepřečte, vytiskněte nové.</div>` : ''}
    <p class="muted keyhelp">Klíč: písmeno správné možnosti (víc správných napište za sebou, např. AC). Ano/ne: A nebo N pro každé tvrzení. Přiřazování a seřazení: písmena po řádcích. Číslo: hodnota, víc přípustných oddělte středníkem.</p>
    <div class="tasks">${test.tasks.map((t, i) => taskRow(test, t, i)).join('')}</div>
    ${lk ? '' : `<div class="addrow">
      <select id="addType">${TYPE_KEYS.map((k) => `<option value="${k}">${Layout.TYPES[k]}</option>`).join('')}</select>
      <label class="p">počet<input id="addCount" type="number" value="1" min="1" max="50"></label>
      <button class="primary" data-act="addTasks">Přidat úlohy</button></div>`}
  </section>

  <section class="panel" id="previewPanel">
    <h2>Náhled archu <span class="muted">(${lay.pages.length} ${lay.pages.length === 1 ? 'strana' : 'strany'} ${test.paper})</span></h2>
    ${lay.pages.length > 1 ? `<p class="note">Arch má ${lay.pages.length} strany – tiskněte oboustranně. ${test.paper === 'A5' ? 'Nebo zvolte A4, kde se úlohy vejdou na méně stran.' : ''}</p>` : ''}
    <div class="previews">${lay.pages.map((p) => previewSvg(test, p)).join('')}</div>
    <div class="actions"><a class="button primary" href="#/test/${test.id}/print">Pokračovat k tisku archů ›</a></div>
  </section>`;
}

function updatePreview() {
  const test = S.ctx.test;
  S.ctx.lay = Layout.layoutTest(test);
  const lay = S.ctx.lay;
  const panel = $('#previewPanel'); if (!panel) return;
  $('h2 .muted', panel).textContent = `(${lay.pages.length} ${lay.pages.length === 1 ? 'strana' : 'strany'} ${test.paper})`;
  $('.previews', panel).innerHTML = lay.pages.map((p) => previewSvg(test, p)).join('');
}

function previewSvg(test, p, name) {
  const t = (x) => esc(x);
  let s = `<svg class="sheet" viewBox="0 0 ${p.w} ${p.h}" xmlns="http://www.w3.org/2000/svg" font-family="Arial, sans-serif"><rect width="${p.w}" height="${p.h}" fill="#fff"/>`;
  for (const m of p.markers) s += `<rect x="${m.x - p.mark / 2}" y="${m.y - p.mark / 2}" width="${p.mark}" height="${p.mark}"/>`;
  s += `<rect x="${p.qr.x}" y="${p.qr.y}" width="${p.qr.s}" height="${p.qr.s}" fill="#ddd"/><text x="${p.qr.x + p.qr.s / 2}" y="${p.qr.y + p.qr.s / 2 + 1.5}" font-size="4" text-anchor="middle" fill="#777">QR</text>`;
  s += `<text x="${p.header.x}" y="${p.header.titleY}" font-size="3.2">${t(test.name || 'Písemka')}</text>`;
  s += `<text x="${p.header.x}" y="${p.header.nameY}" font-size="5.3" font-weight="bold">${t(name || (test.students[0] && test.students[0].name) || 'Jméno žáka')}</text>`;
  for (const g of p.groupBoxes) s += `<rect x="${g.x}" y="${g.y}" width="${g.s}" height="${g.s}" fill="none" stroke="#000" stroke-width="0.35"/><text x="${g.x - 1.2}" y="${g.y + 4.4}" font-size="3.9" font-weight="bold" text-anchor="end">${g.g}</text>`;
  if (p.groupBoxes.length) s += `<text x="${p.groupLabel.x}" y="${p.groupLabel.y}" font-size="2.6" font-weight="bold" text-anchor="middle">Skupina</text>`;
  s += `<text x="${p.header.x}" y="${p.instrY}" font-size="2.5" fill="#555">Odpověď označte křížkem. Zrušení: políčko celé začerněte a označte jiné.</text>`;
  s += `<line x1="${p.content.x0}" x2="${p.content.x1}" y1="${p.sepY}" y2="${p.sepY}" stroke="#999" stroke-width="0.2"/>`;
  for (const x of p.texts) s += `<text x="${x.x}" y="${x.y}" font-size="${x.size * 0.3528}" ${x.bold ? 'font-weight="bold"' : ''} text-anchor="${x.align === 'center' ? 'middle' : x.align === 'right' ? 'end' : 'start'}" fill="${x.gray ? '#666' : '#000'}">${t(x.t)}</text>`;
  for (const b of p.boxes) s += `<rect x="${b.x}" y="${b.y}" width="${b.s}" height="${b.s}" fill="none" stroke="#000" stroke-width="0.3"/>`;
  for (const l of p.lines) s += `<rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" fill="none" stroke="#aaa" stroke-width="0.25" stroke-dasharray="0.6 0.6"/>`;
  for (const w of p.writes) s += `<rect x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" rx="1.2" fill="none" stroke="#777" stroke-width="0.3"/>`;
  for (const im of p.images || []) {
    const tk = test.tasks.find((x) => x.id === im.task);
    if (tk && tk.img) s += `<image href="${t(tk.img)}" x="${im.x}" y="${im.y}" width="${im.w}" height="${im.h}" preserveAspectRatio="xMinYMid meet"/>`;
  }
  return s + '</svg>';
}

async function onEditInput(e) {
  const test = S.ctx.test;
  const el = e.target;
  // základní pole
  if (el.dataset.tf) {
    const f = el.dataset.tf;
    if (f === 'groups') test.groups = el.value === 'A' ? ['A'] : ['A', 'B'];
    else if (f === 'minZero') test.minZero = el.checked;
    else if (f === 'withQuestions') test.withQuestions = el.checked;
    else if (f === 'shuffle') test.shuffle = el.checked;
    else test[f] = el.value;
    await Data.saveTest(test);
    if (f === 'name') $('.bar h1').textContent = test.name || 'Nová písemka';
    if (['groups', 'paper', 'withQuestions', 'shuffle'].includes(f) && e.type === 'change') { S.ctx.lay = Layout.layoutTest(test); await tabEdit(S.ctx); }
    return;
  }
  const row = el.closest('.task');
  if (!row || !el.dataset.f) return;
  const t = test.tasks.find((x) => x.id === row.dataset.tid);
  const f = el.dataset.f;
  let structural = false;
  if (f.startsWith('key')) {
    const g = f.slice(3);
    t.key[g] = el.value;
    const err = Scoring.keyError(t, el.value);
    el.classList.toggle('bad', !!err); el.title = err;
    $('.task-err', row).textContent = (test.groups || ['A', 'B']).map((gg) => Scoring.keyError(t, t.key[gg])).filter(Boolean).join(' · ');
  } else if (f === 'type') {
    const nt = newTask(el.value, 0);
    Object.assign(t, nt, { id: t.id, label: t.label, key: { A: '', B: '' } });
    structural = true;
  } else if (el.type === 'checkbox') { t[f] = el.checked; structural = ['sign', 'wide', 'pinned', 'noShuffle'].includes(f); }
  else if (el.type === 'number') {
    if (el.value === '') return;
    let v = +el.value;
    if (el.min !== '' && v < +el.min) v = +el.min;
    if (el.max !== '' && v > +el.max) v = +el.max;
    t[f] = v;
    if (f === 'decimals' && t.decimals >= t.digits) t.decimals = t.digits - 1;
    structural = !['points', 'penalty'].includes(f);
  } else if (f === 'text') {
    t.text = el.value;
    await Data.saveTest(test);
    clearTimeout(onEditInput._p); onEditInput._p = setTimeout(updatePreview, 600);
    return;
  } else { t[f] = el.value; structural = f === 'label'; }
  await Data.saveTest(test);
  if (structural && e.type === 'change') { S.ctx.lay = Layout.layoutTest(test); await tabEdit(S.ctx); }
  else if (structural) { clearTimeout(onEditInput._t); onEditInput._t = setTimeout(async () => { S.ctx.lay = Layout.layoutTest(test); const ae = document.activeElement; const sel = ae && ae.closest('.task') && [ae.closest('.task').dataset.tid, ae.dataset.f]; await tabEdit(S.ctx); if (sel) { const n = $(`.task[data-tid="${sel[0]}"] [data-f="${sel[1]}"]`); if (n) n.focus(); } }, 700); }
}

// Načte obrázek k úloze: zmenší na rozumnou velikost, podloží bílou a uloží jako PNG (data URL)
function loadTaskImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
      const w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h);
      resolve({ data: c.toDataURL('image/png'), w, h });
    };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
    im.src = url;
  });
}

function renumber(test) {
  test.tasks.forEach((t, i) => { if (/^\d+$/.test(String(t.label))) t.label = String(i + 1); });
}

// ----- záložka Archy -----
async function tabPrint(ctx) {
  const test = ctx.test, lay = ctx.lay;
  const pages = lay.pages.length;
  const problems = [];
  if (!test.students.length) problems.push('Písemka nemá žádné žáky (záložka Zadání).');
  if (!test.tasks.length) problems.push('Písemka nemá žádné úlohy.');
  const noKey = test.tasks.filter((t) => !Layout.isManual(t) && (test.groups || ['A', 'B']).some((g) => !(t.key[g] || '').trim())).map((t) => t.label);
  const badKey = test.tasks.filter((t) => (test.groups || ['A', 'B']).some((g) => Scoring.keyError(t, t.key[g]))).map((t) => t.label);
  const mode = test.print === 'A5x2' && test.paper === 'A5' ? 'A5x2' : test.paper;
  $('#tab').innerHTML = `
  <section class="panel">
    <h2>Tisk odpovědních archů</h2>
    ${problems.map((p) => `<p class="note warn">${esc(p)}</p>`).join('')}
    ${badKey.length ? `<p class="note warn">Chybně zadaný klíč u úloh ${badKey.join(', ')}.</p>` : ''}
    ${noKey.length ? `<p class="note">Klíč zatím chybí u úloh ${noKey.join(', ')}. Archy můžete vytisknout i tak a klíč doplnit později.</p>` : ''}
    <p>Každý žák dostane arch se svým jménem a kódem. Archy se dají vytisknout na běžné tiskárně, <b>v nastavení tisku zvolte skutečnou velikost (100 %)</b> nebo „přizpůsobit stránce“ – obojí funguje.</p>
    <div class="grid2">
      <label>Formát
        <select id="pmode">
          <option value="A4" ${test.paper === 'A4' ? 'selected' : ''} ${test.paper !== 'A4' ? 'disabled' : ''}>A4</option>
          <option value="A5" ${mode === 'A5' ? 'selected' : ''} ${test.paper !== 'A5' ? 'disabled' : ''}>A5 (papír A5)</option>
          <option value="A5x2" ${mode === 'A5x2' ? 'selected' : ''} ${test.paper !== 'A5' ? 'disabled' : ''}>A5, dva archy na listu A4 (rozstřihnout)</option>
        </select>
        <small class="muted">Velikost archu se mění v Zadání.</small></label>
      <label>Náhradní archy bez jména <input id="pspares" type="number" min="0" max="20" value="${test.spares ?? 2}"><small class="muted">pro nové žáky nebo zkažený arch</small></label>
    </div>
    ${pages > 1 ? `<p class="note">Arch má ${pages} strany. Tiskněte <b>oboustranně</b> (nebo jednostranně a listy sešijte).</p>` : ''}
    <details><summary>Tisknout jen pro vybrané žáky</summary>
      <div class="checks">${test.students.map((s) => `<label class="chk"><input type="checkbox" class="pst" value="${s.idx}" checked> ${esc(s.name)}</label>`).join('')}</div>
      <p><button class="small" data-act="pAll">Vybrat všechny</button> <button class="small" data-act="pNone">Zrušit výběr</button></p>
    </details>
    <div class="actions"><button class="primary big" data-act="makePdf" ${test.tasks.length ? '' : 'disabled'}>Vytvořit PDF s archy</button></div>
    <p class="muted">${test.withQuestions ? 'Na archu je i znění otázek.' : 'Úlohy (zadání) dostanou žáci na samostatném papíře, aplikace tiskne jen odpovědní archy. Znění otázek lze tisknout i na arch (volba v Zadání).'}</p>
  </section>
  <section class="panel">
    <h2>Jak poučit žáky</h2>
    <ul class="tips">
      <li>Odpověď označte <b>křížkem</b> přes celé políčko.</li>
      <li>Chcete-li odpověď zrušit, políčko <b>celé začerněte</b> a označte jiné. Zrušení nejde vzít zpět.</li>
      <li>${(test.groups || []).length > 1 ? 'V záhlaví zaškrtněte <b>skupinu A nebo B</b>.' : 'Pište tmavou propiskou nebo fixou.'}</li>
      <li>Nepište do rohových čtverečků a QR kódu, arch nepřehýbejte.</li>
      ${test.tasks.some((t) => t.type === 'numeric') ? '<li>Číselnou odpověď napište do horních okének a pod každou číslicí označte stejnou číslici křížkem.</li>' : ''}
    </ul>
  </section>`;
}

let fontCache = null;
async function loadFonts() {
  if (fontCache) return fontCache;
  const get = async (u) => u8ToB64(new Uint8Array(await (await fetch(u)).arrayBuffer()));
  fontCache = { regular: await get('fonts/Sans-Regular.ttf'), bold: await get('fonts/Sans-Bold.ttf') };
  return fontCache;
}
let jspdfLoading = null;
function loadJsPdf() {
  if (window.jspdf) return Promise.resolve();
  if (!jspdfLoading) jspdfLoading = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/jspdf.umd.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  return jspdfLoading;
}
async function makePdf() {
  const test = S.ctx.test;
  const mode = $('#pmode').value;
  const spares = Math.max(0, Math.min(20, +$('#pspares').value || 0));
  const chosen = new Set($$('.pst:checked').map((c) => +c.value));
  const sheets = test.students.filter((s) => chosen.has(s.idx)).map((s) => ({ idx: s.idx, name: s.name }));
  for (let i = 1; i <= spares; i++) sheets.push({ idx: Layout.SPARE_BASE + i, name: '' });
  if (!sheets.length) { toast('Není vybraný žádný arch.'); return; }
  const btn = $('[data-act="makePdf"]'); btn.disabled = true; btn.textContent = 'Vytvářím PDF…';
  try {
    await loadJsPdf();
    const fonts = await loadFonts();
    const { doc, lay } = SheetPdf.buildPdf({ jsPDF: window.jspdf.jsPDF, qrgen: qrcode, fonts, test, sheets, mode });
    const blob = doc.output('blob');
    test.print = mode; test.spares = spares; test.printedVer = lay.ver; test.unlocked = false;
    await Data.saveTest(test);
    await saveFile(blob, `archy-${safeName(test.name)}.pdf`);
    toast('PDF je připravené.');
  } catch (e) {
    console.error(e);
    dialog(`<p>PDF se nepodařilo vytvořit.</p><p class="muted">${esc(e.message)}</p>`);
  } finally { btn.disabled = false; btn.textContent = 'Vytvořit PDF s archy'; }
}

// ----- záložka Skenování -----
function scanStatus(ctx) {
  const test = ctx.test, pages = ctx.lay.pages.length;
  const missing = [];
  let done = 0;
  for (const s of test.students) {
    const sh = ctx.studentSheet.get(s.idx);
    const o = sh != null && ctx.bySheet.get(sh);
    const have = o ? o.pages.filter(Boolean).length : 0;
    if (have >= pages) done++;
    else missing.push(s.name + (have ? ` (chybí strana ${ctx.lay.pages.map((p) => p.index).filter((i) => !o.pages[i]).map((i) => i + 1).join(', ')})` : ''));
  }
  return { done, total: test.students.length, missing, html: `<b>${done}</b> / ${test.students.length}` };
}

async function tabScan(ctx) {
  const test = ctx.test;
  const st = scanStatus(ctx);
  const pages = ctx.lay.pages.length;
  const spares = [...ctx.bySheet.values()].filter((o) => o.sheet >= Layout.SPARE_BASE);
  const camOk = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && isSecureContext;
  $('#tab').innerHTML = `
  <section class="panel">
    <h2>Naskenováno ${st.done} z ${st.total} žáků</h2>
    <div class="progress"><span style="width:${st.total ? (100 * st.done / st.total) : 0}%"></span></div>
    <div class="actions">
      <button class="primary big" data-act="camera" ${camOk ? '' : 'disabled'}>Skenovat kamerou</button>
      <button class="big" data-act="photos">Nahrát fotky</button>
    </div>
    ${camOk ? '' : '<p class="note warn">Kamera v tomto prohlížeči není dostupná. Použijte nahrání fotek.</p>'}
    <label class="chk"><input type="checkbox" id="overwrite" ${S.overwrite ? 'checked' : ''}> Znovu načíst i již naskenované archy (přepíše předchozí sken)</label>
    <p class="muted">Kamera: přikládejte archy jeden po druhém, po přečtení se ozve pípnutí a zobrazí se jméno. Fotky: na jedné fotce může být víc archů vedle sebe, ať jsou vidět celé i s rohovými čtverečky.</p>
    <div id="photoReport"></div>
  </section>
  <section class="panel">
    <h2>Žáci</h2>
    <ul class="chips">${test.students.map((s) => {
      const sh = ctx.studentSheet.get(s.idx); const o = sh != null && ctx.bySheet.get(sh);
      const have = o ? o.pages.filter(Boolean).length : 0;
      const cls = have >= pages ? 'ok' : have ? 'part' : '';
      return `<li class="chip ${cls}" ${o ? `data-act="openSheet" data-sheet="${sh}"` : ''}>${esc(s.name)}${pages > 1 && have && have < pages ? ` <small>${have}/${pages}</small>` : ''}</li>`;
    }).join('')}</ul>
    ${spares.length ? `<h3>Náhradní archy</h3><ul class="chips">${spares.map((o) => `<li class="chip ${o.st.student ? 'ok' : 'part'}" data-act="openSheet" data-sheet="${o.sheet}">${esc(sheetName(test, o.sheet, ctx.states))}</li>`).join('')}</ul>` : ''}
  </section>`;
}

async function startCamera() {
  const ctx = S.ctx, test = ctx.test;
  const pagesN = ctx.lay.pages.length;
  let done = new Set([...ctx.bySheet.values()].flatMap((o) => o.pages.filter(Boolean).map((p) => p.key)));
  await Camera.open({
    mode: 'sheets', test, overwrite: S.overwrite,
    doneKeys: () => [...done],
    states: () => ctx.states,
    getStatus: () => scanStatus(ctx),
    onSheet: async (r) => {
      const rec = await storeSheet(r, 'camera');
      done.add(rec.key);
      if (!ctx.bySheet.has(rec.sheet)) ctx.bySheet.set(rec.sheet, { sheet: rec.sheet, pages: [], st: ctx.states[rec.sheet] || { testId: test.id, sheet: rec.sheet, ov: {}, manual: {} } });
      const o = ctx.bySheet.get(rec.sheet);
      o.st.ov = o.st.ov || {}; o.st.manual = o.st.manual || {};
      o.pages[rec.page] = rec;
      sheetLay(test, o);
      o.ev = Scoring.evaluate(o.test, o.lay, o.pages, o.st);
      if (rec.sheet < Layout.SPARE_BASE) ctx.studentSheet.set(rec.sheet, rec.sheet);
      const have = o.pages.filter(Boolean).length;
      let note = '';
      if (have < pagesN) note = `Ještě chybí ${pagesN - have === 1 ? 'druhá strana' : 'další strany'}.`;
      else if (o.ev.group == null && (test.groups || []).length > 1) note = 'Skupina není jasně označená – zkontrolujete později.';
      return { name: sheetName(test, rec.sheet, ctx.states), pages: pagesN, note };
    },
    onClose: () => { if (S.view === 'test') renderTest(); },
  });
}

async function uploadPhotos() {
  const files = await pickFiles('image/*', true);
  if (!files.length) return;
  const rep = $('#photoReport');
  rep.innerHTML = '<p class="note">Zpracovávám…</p>';
  const test = S.ctx.test;
  const r = await processPhotos(test, files, S.overwrite, (m) => { rep.innerHTML = `<p class="note">${esc(m)}</p>`; });
  const names = r.sheets.map((p) => sheetName(test, p.sheet, S.ctx.states) + (S.ctx.lay.pages.length > 1 ? ` (str. ${p.page + 1})` : ''));
  await loadCtx(test);
  await tabScan(S.ctx);
  $('#photoReport').innerHTML = `<div class="note ${r.failed.length || r.photosWithout.length ? 'warn' : ''}">
    <p><b>Načteno ${r.sheets.length} ${r.sheets.length === 1 ? 'arch' : r.sheets.length < 5 && r.sheets.length ? 'archy' : 'archů'}</b>${names.length ? ': ' + names.map(esc).join(', ') : ''}.</p>
    ${r.dup.length ? `<p>${r.dup.length}× již naskenovaný arch přeskočen.</p>` : ''}
    ${r.failed.length ? `<p>U ${r.failed.length} archů byl nalezen QR kód, ale ne všechny rohové čtverečky: ${r.failed.map((p) => esc(sheetName(test, p.sheet, S.ctx.states))).join(', ')}. Vyfoťte je znovu celé.</p>` : ''}
    ${r.other ? `<p>${r.other} archů patří k jiné písemce nebo jiné verzi zadání.</p>` : ''}
    ${r.photosWithout.length ? `<p>Na fotkách ${r.photosWithout.map(esc).join(', ')} nebyl nalezen žádný arch.</p>` : ''}</div>`;
}

// ----- záložka Kontrola -----
function taskRect(page, taskId) {
  const bs = page.boxes.filter((b) => b.task === taskId);
  const ws = page.writes.filter((w) => w.task === taskId);
  const ts = page.texts;
  const xs = [], ys = [];
  for (const b of bs) { xs.push(b.x, b.x + b.s); ys.push(b.y, b.y + b.s); }
  for (const w of ws) { xs.push(w.x, w.x + w.w); ys.push(w.y, w.y + w.h); }
  if (!xs.length) return null;
  const x0 = Math.min(...xs) - 12, x1 = Math.max(...xs) + 2, y0 = Math.min(...ys) - (ws.length ? 2 : 6), y1 = Math.max(...ys) + 2;
  return { x: Math.max(0, x0), y: Math.max(0, y0), w: Math.min(page.w, x1) - Math.max(0, x0), h: y1 - y0 };
}
function pageOfTask(lay, taskId) { return lay.pages.find((p) => p.taskIds.includes(taskId)); }
// číslo úlohy, jak je vytištěné na archu (u míchaných písemek se liší)
function sheetLabel(o, t) {
  const x = o && o.test && o.test.tasks.find((y) => y.id === t.id);
  return x && String(x.label) !== String(t.label) ? `${t.label} (na archu ${x.label})` : String(t.label);
}

function drawOverlay(canvas, page, o, test, onlyTask) {
  const RES = 5, rect = canvas._rect;
  const ctx2 = canvas.getContext('2d');
  const ev = o.ev, group = ev.group;
  page.boxes.forEach((b, i) => {
    if (onlyTask && b.task !== onlyTask) return;
    if (b.x + b.s < rect.x || b.x > rect.x + rect.w || b.y + b.s < rect.y || b.y > rect.y + rect.h) return;
    const key = `${b.task}:${b.r}:${b.c}`;
    const st = ev.states[key];
    const X = (b.x - rect.x) * RES, Y = (b.y - rect.y) * RES, W = b.s * RES;
    const t = test.tasks.find((x) => x.id === b.task);
    // správná odpověď
    if (group && t && isCorrectBox(t, b, group)) { ctx2.strokeStyle = 'rgba(20,150,70,.9)'; ctx2.lineWidth = 3; ctx2.strokeRect(X - 4, Y - 4, W + 8, W + 8); }
    if (st === 1) { ctx2.fillStyle = 'rgba(30,100,230,.22)'; ctx2.fillRect(X, Y, W, W); ctx2.strokeStyle = 'rgba(30,100,230,.95)'; ctx2.lineWidth = 3; ctx2.strokeRect(X - 1, Y - 1, W + 2, W + 2); }
    else if (st === 2) { ctx2.strokeStyle = 'rgba(90,90,90,.9)'; ctx2.lineWidth = 2; ctx2.setLineDash([4, 3]); ctx2.strokeRect(X - 1, Y - 1, W + 2, W + 2); ctx2.setLineDash([]); }
    else if (st === 3) { ctx2.strokeStyle = 'rgba(240,120,0,1)'; ctx2.lineWidth = 4; ctx2.strokeRect(X - 2, Y - 2, W + 4, W + 4); }
    if (o.st.ov[key] != null) { ctx2.fillStyle = 'rgba(160,0,160,.9)'; ctx2.beginPath(); ctx2.arc(X + W + 2, Y - 2, 4, 0, 7); ctx2.fill(); }
  });
}
function isCorrectBox(t, b, group) {
  const k = Scoring.normKey(t, (t.key || {})[group]);
  if (!k) return false;
  if (t.type === 'choice') return k.includes(Layout.letters(t.options || 4)[b.c]);
  if (t.type === 'yesno') return k[b.r] === (b.c === 0 ? 'A' : 'N');
  if (t.type === 'match' || t.type === 'order') return k[b.r] === Layout.letters(t.type === 'order' ? t.rows : t.cols)[b.c];
  if (t.type === 'numeric') {
    const v = k.split(/[;|]/)[0].trim().replace('.', ',');
    const neg = v.startsWith('-'); const digits = t.digits || 3, dec = t.decimals || 0;
    let [ip, dp = ''] = v.replace('-', '').split(',');
    dp = (dp + '0'.repeat(dec)).slice(0, dec);
    ip = ip.padStart(digits - dec, ' ');
    const all = (ip + dp).slice(-digits);
    if (b.c === -1) return neg;
    return all[b.c] === String(b.r);
  }
  return false;
}
function boxAt(page, rect, canvas, ev, onlyTask) {
  const r = canvas.getBoundingClientRect();
  const mx = rect.x + (ev.clientX - r.left) / r.width * rect.w, my = rect.y + (ev.clientY - r.top) / r.height * rect.h;
  let best = null, bd = 2.5;
  page.boxes.forEach((b) => {
    if (onlyTask && b.task !== onlyTask) return;
    const d = Math.hypot(mx - (b.x + b.s / 2), my - (b.y + b.s / 2));
    if (d < bd) { bd = d; best = b; }
  });
  return best;
}
async function cycleBox(o, b) {
  const key = `${b.task}:${b.r}:${b.c}`;
  const cur = o.ev.states[key];
  const next = cur === 1 ? 2 : cur === 2 ? 0 : 1;
  o.st.ov[key] = next;
  await refreshSheet(o.sheet);
}

async function tabReview(ctx) {
  const test = ctx.test, lay = ctx.lay;
  const all = [...ctx.bySheet.values()].sort((a, b) => sheetName(test, a.sheet, ctx.states).localeCompare(sheetName(test, b.sheet, ctx.states), 'cs'));
  const groupIssues = all.filter((o) => !o.ev.group && o.pages[0]);
  const spares = all.filter((o) => o.sheet >= Layout.SPARE_BASE && !o.st.student);
  const amb = [];
  for (const o of all) for (const r of o.ev.tasks) if (r.status === 'review') amb.push({ o, t: test.tasks.find((t) => t.id === r.id) });
  const manualTasks = test.tasks.filter(Layout.isManual);
  const pendingManual = manualTasks.map((t) => all.filter((o) => o.ev.tasks.find((r) => r.id === t.id).status === 'manual').length);
  const nothing = !groupIssues.length && !spares.length && !amb.length && !pendingManual.some(Boolean);
  const tab = $('#tab');
  if (!all.length) { tab.innerHTML = '<p class="empty">Zatím nejsou naskenované žádné archy.</p>'; return; }
  tab.innerHTML = `
    ${nothing ? '<section class="panel"><h2>Vše zkontrolováno</h2><p>Nic dalšího nečeká na vaše rozhodnutí. Výsledky najdete v záložce Výsledky.</p></section>' : ''}
    ${groupIssues.length ? `<section class="panel"><h2>Skupina není jasná (${groupIssues.length})</h2><div class="rev" id="revGroup"></div></section>` : ''}
    ${spares.length ? `<section class="panel"><h2>Náhradní archy – komu patří? (${spares.length})</h2><div class="rev" id="revSpare"></div></section>` : ''}
    ${amb.length ? `<section class="panel"><h2>Nejasné značky (${amb.length})</h2>
      <p class="muted">Modře = označeno, šedě čárkovaně = zrušeno, oranžově = nejasné, zelený rámeček = správná odpověď. Klepnutím na políčko měníte: označeno → zrušeno → prázdné.</p>
      <div class="rev" id="revAmb"></div></section>` : ''}
    ${manualTasks.length ? `<section class="panel"><h2>Ručně psané odpovědi</h2>
      <div class="mtabs">${manualTasks.map((t, i) => `<button class="${i === (S.manualIdx || 0) ? 'on' : ''}" data-act="mtab" data-i="${i}">Úloha ${esc(t.label)}${pendingManual[i] ? ` <span class="badge">${pendingManual[i]}</span>` : ' ✓'}</button>`).join('')}</div>
      <div id="revManual"></div></section>` : ''}`;
  // skupina
  for (const o of groupIssues) {
    const p0 = lay.pages[0];
    const item = document.createElement('div'); item.className = 'rev-item';
    item.innerHTML = `<div class="rev-name">${esc(sheetName(test, o.sheet, ctx.states))} <span class="muted">(${esc(o.ev.groupIssue)})</span></div><div class="rev-img"></div>
      <div class="row"><button data-act="setGroup" data-sheet="${o.sheet}" data-g="A">Skupina A</button><button data-act="setGroup" data-sheet="${o.sheet}" data-g="B">Skupina B</button></div>`;
    $('#revGroup').appendChild(item);
    const gx = p0.groupBoxes.length ? p0.groupBoxes[0].x - 30 : 10;
    cropCanvas(o.pages[0].key, { x: Math.max(0, p0.header.x - 2), y: 5, w: p0.w - p0.header.x - 2 - (p0.w - gx - 50 > 0 ? 0 : 0), h: 24 }, 0.7).then((c) => $('.rev-img', item).appendChild(c));
  }
  // náhradní archy
  const free = test.students.filter((s) => !ctx.studentSheet.has(s.idx));
  for (const o of spares) {
    const p0 = lay.pages[0];
    const item = document.createElement('div'); item.className = 'rev-item';
    item.innerHTML = `<div class="rev-name">${esc(sheetName(test, o.sheet, ctx.states))}</div><div class="rev-img"></div>
      <div class="row"><select data-act-change="assignSpare" data-sheet="${o.sheet}"><option value="">– vyberte žáka –</option>${free.map((s) => `<option value="${s.idx}">${esc(s.name)}</option>`).join('')}<option value="new">+ nový žák…</option></select></div>`;
    $('#revSpare').appendChild(item);
    if (o.pages[0]) cropCanvas(o.pages[0].key, { x: p0.header.x - 2, y: 5, w: p0.header.right - p0.header.x + 4, h: 22 }, 0.8).then((c) => $('.rev-img', item).appendChild(c));
  }
  // nejasné
  for (const { o, t } of amb) {
    const page = pageOfTask(o.lay, t.id);
    const rect = taskRect(page, t.id);
    const item = document.createElement('div'); item.className = 'rev-item';
    item.innerHTML = `<div class="rev-name">${esc(sheetName(test, o.sheet, ctx.states))} – úloha ${esc(sheetLabel(o, t))}</div><div class="rev-img"></div>
      <div class="row"><button class="primary" data-act="confirmAmb" data-sheet="${o.sheet}" data-task="${t.id}">Potvrdit takto</button></div>`;
    $('#revAmb').appendChild(item);
    const c = await cropCanvas(o.pages[page.index].key, rect, 1.1);
    // návrh: slabé → označené, téměř plné → zrušené
    drawOverlay(c, page, o, o.test, t.id);
    c.addEventListener('click', async (e) => {
      const b = boxAt(page, rect, c, e, t.id); if (!b) return;
      await cycleBox(o, b);
      const c2 = await cropCanvas(o.pages[page.index].key, rect, 1.1);
      drawOverlay(c2, page, o, o.test, t.id);
      c.getContext('2d').drawImage(c2, 0, 0);
    });
    $('.rev-img', item).appendChild(c);
  }
  if (manualTasks.length) await renderManual(ctx, manualTasks[Math.min(S.manualIdx || 0, manualTasks.length - 1)], all);
}

async function renderManual(ctx, t, all) {
  const test = ctx.test;
  const box = $('#revManual');
  const groups = test.groups || ['A', 'B'];
  const keyTxt = groups.map((g) => (t.key[g] || '').trim() ? `${groups.length > 1 ? g + ': ' : ''}${esc(t.key[g])}` : '').filter(Boolean).join(' · ');
  const steps = [];
  const stepSize = t.type === 'word' ? (+t.points || 1) : ((+t.points || 1) > 4 ? 1 : 0.5);
  for (let v = 0; v <= (+t.points || 0) + 1e-9; v += stepSize) steps.push(Math.round(v * 100) / 100);
  if (steps[steps.length - 1] !== +t.points) steps.push(+t.points);
  box.innerHTML = `<p>${t.type === 'word' ? 'Jednoslovná' : 'Volná'} odpověď za ${fmt(t.points)} b.${keyTxt ? ` Správně: <b>${keyTxt}</b>` : ''}</p>
    <p class="muted">${isTouch ? '' : 'Tip: klávesami 0–9 zadáte body (½ = klávesa ,) a přejdete na dalšího žáka. '}Body se ukládají hned.</p>
    <div class="mlist"></div>`;
  const list = $('.mlist', box);
  const items = all.filter((o) => o.pages[pageOfTask(o.lay, t.id).index]);
  for (const o of items) {
    const page = pageOfTask(o.lay, t.id);
    const w = page.writes.find((x) => x.task === t.id);
    const cur = o.st.manual[t.id];
    const item = document.createElement('div');
    item.className = 'm-item' + (cur != null && cur !== '' ? ' done' : '');
    item.tabIndex = 0;
    item.dataset.sheet = o.sheet; item.dataset.task = t.id;
    const g = o.ev.group;
    item.innerHTML = `<div class="rev-name">${esc(sheetName(test, o.sheet, ctx.states))}${groups.length > 1 && g ? ` <span class="muted">sk. ${g}${(t.key[g] || '').trim() ? ': ' + esc(t.key[g]) : ''}</span>` : ''}</div>
      <div class="rev-img"></div>
      <div class="pts">${steps.map((v) => `<button data-act="setManual" data-v="${v}" class="${cur != null && cur !== '' && +cur === v ? 'on' : ''}">${t.type === 'word' && steps.length === 2 ? (v ? '✓ správně' : '✗ špatně') : fmt(v)}</button>`).join('')}</div>`;
    list.appendChild(item);
    cropCanvas(o.pages[page.index].key, { x: w.x - 1, y: w.y - 1, w: w.w + 2, h: w.h + 2 }, 1).then((c) => $('.rev-img', item).appendChild(c));
  }
  if (!items.length) list.innerHTML = '<p class="muted">Strana s touto úlohou zatím není naskenovaná.</p>';
}

async function setManual(btn) {
  const item = btn.closest('.m-item');
  const o = S.ctx.bySheet.get(+item.dataset.sheet);
  o.st.manual[item.dataset.task] = +btn.dataset.v;
  await refreshSheet(o.sheet);
  $$('button', item).forEach((b) => b.classList.toggle('on', b === btn));
  item.classList.add('done');
  updateBadges();
  const next = item.nextElementSibling;
  if (next) { next.focus({ preventScroll: true }); next.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}
function updateBadges() {
  const rc = reviewCount(S.ctx);
  const a = $(`.tabs a[href$="/review"]`);
  if (a) a.innerHTML = 'Kontrola' + (rc ? ` <span class="badge">${rc}</span>` : '');
}

// ----- záložka Výsledky -----
function studentRows(ctx) {
  const test = ctx.test;
  const rows = test.students.map((s) => {
    const sh = ctx.studentSheet.get(s.idx);
    const o = sh != null ? ctx.bySheet.get(sh) : null;
    return { name: s.name, idx: s.idx, o };
  });
  for (const o of ctx.bySheet.values()) if (o.sheet >= Layout.SPARE_BASE && !o.st.student) rows.push({ name: sheetName(test, o.sheet, ctx.states), o, spare: true });
  return rows;
}
async function tabResults(ctx) {
  const test = ctx.test;
  const rows = studentRows(ctx);
  const scanned = rows.filter((r) => r.o);
  const avg = scanned.length ? scanned.reduce((a, r) => a + r.o.ev.total, 0) / scanned.length : 0;
  const max = test.tasks.reduce((a, t) => a + (+t.points || 0), 0);
  const rc = reviewCount(ctx);
  const dist = {};
  for (const r of scanned) dist[r.o.ev.grade] = (dist[r.o.ev.grade] || 0) + 1;
  const grades = [...(test.grades || Scoring.DEFAULT_GRADES)].sort((a, b) => b.min - a.min);
  const cell = (r, t) => {
    if (!r.o) return '<td></td>';
    const x = r.o.ev.tasks.find((y) => y.id === t.id);
    const cls = { review: 'c-rev', manual: 'c-man', missing: 'c-miss', nogroup: 'c-rev', nokey: 'c-miss' }[x.status] || (x.points >= x.max && x.max > 0 ? 'c-full' : x.points > 0 ? 'c-part' : 'c-zero');
    const txt = x.status === 'manual' ? '?' : x.status === 'missing' ? '–' : x.status === 'nogroup' ? '?' : fmt(x.points);
    return `<td class="${cls}" title="${esc(x.answer || '')}">${txt}</td>`;
  };
  $('#tab').innerHTML = `
  <section class="panel">
    <div class="stats">
      <div><b>${rows.filter((r) => r.o && !r.spare).length}</b><span>z ${test.students.length} žáků naskenováno</span></div>
      <div><b>${fmt(avg)}</b><span>průměr z ${fmt(max)} b.</span></div>
      <div><div class="dist">${grades.map((g) => `<span><b>${dist[g.g] || 0}×</b>${esc(g.g)}</span>`).join('')}</div><span>rozložení známek</span></div>
    </div>
    ${rc ? `<p class="note warn">${rc} položek čeká na kontrolu. <a href="#/test/${test.id}/review">Přejít na kontrolu ›</a></p>` : ''}
    <div class="actions"><button class="primary" data-act="excel">Stáhnout Excel</button><button data-act="grades">Hranice známek</button></div>
  </section>
  <section class="panel scroll">
    <table class="res">
      <thead><tr><th class="nm">Žák</th>${(test.groups || []).length > 1 ? '<th>Sk.</th>' : ''}${test.tasks.map((t) => `<th>${esc(t.label)}</th>`).join('')}<th>Σ</th><th>%</th><th>Zn.</th></tr></thead>
      <tbody>${rows.map((r) => `<tr ${r.o ? `data-act="openSheet" data-sheet="${r.o.sheet}" class="click"` : 'class="absent"'}>
        <td class="nm">${esc(r.name)}${r.o && r.o.sheet >= Layout.SPARE_BASE && !r.spare ? ' <small class="muted">(náhr.)</small>' : ''}</td>
        ${(test.groups || []).length > 1 ? `<td>${r.o ? (r.o.ev.group || '<span class="c-rev">?</span>') : ''}</td>` : ''}
        ${test.tasks.map((t) => cell(r, t)).join('')}
        <td class="tot">${r.o ? fmt(r.o.ev.total) : ''}</td><td>${r.o ? Math.round(r.o.ev.pct * 100) : ''}</td><td class="gr">${r.o ? esc(r.o.ev.grade) : ''}</td></tr>`).join('')}</tbody>
    </table>
    <p class="muted legend"><span class="c-full">plný počet</span> <span class="c-part">část</span> <span class="c-zero">0</span> <span class="c-rev">ke kontrole</span> <span class="c-man">čeká na ruční body</span> · Klepnutím na žáka zobrazíte jeho arch.</p>
  </section>`;
}

async function editGrades() {
  const test = S.ctx.test;
  const grades = [...(test.grades || Scoring.DEFAULT_GRADES)].sort((a, b) => b.min - a.min);
  const max = test.tasks.reduce((a, t) => a + (+t.points || 0), 0);
  const res = await dialog(`<h3>Hranice známek</h3><p class="muted">Minimální podíl bodů pro známku (celkem ${fmt(max)} b.). V Excelu je stupnice na listu „Stupnice“ a dá se upravit i tam.</p>
    <table class="gr-ed">${grades.map((g, i) => `<tr><td><input class="g-g" value="${esc(g.g)}" maxlength="3"></td><td>od <input class="g-m" type="number" min="0" max="100" value="${Math.round(g.min * 1000) / 10}"> %</td><td class="muted g-p">${fmt(g.min * max)} b.</td></tr>`).join('')}</table>`,
  [{ label: 'Zrušit', value: null }, { label: 'Uložit', primary: true, value: (w) => $$('.gr-ed tr', w).map((tr) => ({ g: $('.g-g', tr).value.trim(), min: (+$('.g-m', tr).value || 0) / 100 })) }],
  { onOpen: (w) => w.addEventListener('input', () => $$('.gr-ed tr', w).forEach((tr) => { $('.g-p', tr).textContent = fmt((+$('.g-m', tr).value || 0) / 100 * max) + ' b.'; })) });
  if (!res) return;
  test.grades = res.filter((g) => g.g);
  await Data.saveTest(test);
  await renderTest();
}

async function exportExcel() {
  const ctx = S.ctx, test = ctx.test;
  const rows = studentRows(ctx).map((r) => ({
    name: r.name,
    group: r.o ? r.o.ev.group : '',
    tasks: test.tasks.map((t) => { if (!r.o) return null; const x = r.o.ev.tasks.find((y) => y.id === t.id); return ['missing', 'manual', 'nogroup'].includes(x.status) ? null : x.points; }),
    answers: test.tasks.map((t) => { if (!r.o) return null; const x = r.o.ev.tasks.find((y) => y.id === t.id); return x.status === 'missing' ? '' : x.answer; }),
  }));
  const t2 = Object.assign({}, test, { grades: test.grades || Scoring.DEFAULT_GRADES });
  const u8 = Xlsx.resultsWorkbook(t2, rows);
  await saveFile(new Blob([u8], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `vysledky-${safeName(test.name)}.xlsx`);
}

// ----- detail archu -----
async function openSheet(sheet) {
  const ctx = S.ctx, test = ctx.test;
  const o = ctx.bySheet.get(sheet);
  if (!o) return;
  const groups = test.groups || ['A', 'B'];
  const free = test.students.filter((s) => !ctx.studentSheet.has(s.idx) || s.idx === o.st.student);
  const manual = test.tasks.filter(Layout.isManual);
  const html = `<h3>${esc(sheetName(test, sheet, ctx.states))}</h3>
    <div class="sd-head">
      <div><b>${fmt(o.ev.total)}</b> z ${fmt(o.ev.max)} b. · ${Math.round(o.ev.pct * 100)} % · známka <b>${esc(o.ev.grade)}</b></div>
      ${groups.length > 1 ? `<label>Skupina <select id="sdGroup"><option value="">podle archu (${o.ev.group && !o.st.group ? o.ev.group : esc(o.ev.groupIssue || '–')})</option>${groups.map((g) => `<option ${o.st.group === g ? 'selected' : ''}>${g}</option>`).join('')}</select></label>` : ''}
      ${sheet >= Layout.SPARE_BASE ? `<label>Žák <select id="sdStudent"><option value="">– nepřiřazeno –</option>${free.map((s) => `<option value="${s.idx}" ${o.st.student === s.idx ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>` : ''}
    </div>
    ${manual.length ? `<div class="sd-man">${manual.map((t) => `<label>Úloha ${esc(sheetLabel(o, t))} (max ${fmt(t.points)}) <input type="number" class="sdM" data-task="${t.id}" min="0" max="${t.points}" step="0.5" value="${esc(o.st.manual[t.id] ?? '')}"></label>`).join('')}</div>` : ''}
    <p class="muted">Klepnutím na políčko opravíte, jak bylo přečteno (označeno → zrušeno → prázdné). Fialová tečka = ručně změněno.</p>
    <div class="sd-pages"></div>
    <p class="row"><button class="danger small" data-sd="delScan">Smazat sken tohoto archu</button> <button class="small" data-sd="resetOv">Zrušit ruční změny políček</button></p>`;
  let dirty = false;
  await dialog(html, [{ label: 'Zavřít', value: null, primary: true }], {
    wide: true,
    onOpen: async (w, close) => {
      const draw = async () => {
        const box = $('.sd-pages', w); box.innerHTML = '';
        for (const p of o.lay.pages) {
          const scan = o.pages[p.index];
          if (!scan) { box.insertAdjacentHTML('beforeend', `<p class="note warn">Strana ${p.index + 1} není naskenovaná.</p>`); continue; }
          const rect = { x: 0, y: 0, w: p.w, h: p.h };
          const c = await cropCanvas(scan.key, rect, 1);
          c.style.width = '100%';
          drawOverlay(c, p, o, o.test);
          c.addEventListener('click', async (e) => {
            const b = boxAt(p, rect, c, e); if (!b) return;
            await cycleBox(o, b); dirty = true; await draw(); head();
          });
          box.appendChild(c);
        }
      };
      const head = () => { $('.sd-head div', w).innerHTML = `<b>${fmt(o.ev.total)}</b> z ${fmt(o.ev.max)} b. · ${Math.round(o.ev.pct * 100)} % · známka <b>${esc(o.ev.grade)}</b>`; };
      await draw();
      w.addEventListener('change', async (e) => {
        if (e.target.id === 'sdGroup') { o.st.group = e.target.value || null; }
        else if (e.target.id === 'sdStudent') { o.st.student = e.target.value ? +e.target.value : null; }
        else if (e.target.classList.contains('sdM')) { const v = e.target.value; o.st.manual[e.target.dataset.task] = v === '' ? null : Math.max(0, Math.min(+e.target.max, +v)); }
        else return;
        dirty = true; await refreshSheet(sheet); await draw(); head();
      });
      w.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-sd]'); if (!b) return;
        if (b.dataset.sd === 'resetOv') { o.st.ov = {}; dirty = true; await refreshSheet(sheet); await draw(); head(); }
        if (b.dataset.sd === 'delScan') {
          if (!(await confirmDlg('Opravdu smazat sken tohoto archu? Body zadané ručně zůstanou zachované.', 'Smazat', true))) return;
          for (const p of o.pages.filter(Boolean)) { await DB.del('scans', p.key); await DB.del('images', p.key); ImgCache.delete(p.key); await Sync.addTomb('scans', p.key); }
          Sync.schedule(500);
          dirty = true; close(null);
        }
      });
    },
  });
  if (dirty) await renderTest();
}

// ---------- menu písemky ----------
async function testMenu() {
  const test = S.ctx.test;
  const v = await dialog(`<h3>${esc(test.name || 'Písemka')}</h3>`, [
    { label: 'Přenést zadání do telefonu (QR)', value: 'qr' },
    { label: 'Uložit zadání do souboru', value: 'file' },
    { label: 'Uložit vše včetně skenů', value: 'fileAll' },
    { label: 'Vytvořit kopii písemky', value: 'copy' },
    { label: 'Smazat písemku', value: 'del', danger: true },
    { label: 'Zavřít', value: null },
  ]);
  if (v === 'qr') return showTransferQR(test);
  if (v === 'file') return saveFile(await exportBundle([test.id], false), `zadani-${safeName(test.name)}.zip`);
  if (v === 'fileAll') return saveFile(await exportBundle([test.id], true), `pisemka-${safeName(test.name)}-vse.zip`);
  if (v === 'copy') {
    const t = JSON.parse(JSON.stringify(test));
    t.id = uid(6); t.name = (t.name || 'Písemka') + ' (kopie)'; t.created = Date.now(); delete t.printedVer; delete t.unlocked;
    await Data.saveTest(t); toast('Kopie vytvořena.'); go(`#/test/${t.id}/edit`);
  }
  if (v === 'del') {
    if (await confirmDlg(`Smazat písemku „${esc(test.name || 'bez názvu')}“ včetně všech skenů a bodů? Tuto akci nelze vrátit.`, 'Smazat', true)) {
      await Data.deleteTest(test.id); if (Sync.enabled) { await Sync.addTomb('tests', test.id); Sync.schedule(500); } go('#/');
    }
  }
}

async function showTransferQR(test) {
  const chunks = transferChunks(test);
  let i = 0, timer = null;
  await dialog(`<h3>Přenos zadání do telefonu</h3>
    <p>V telefonu otevřete tuto aplikaci, zvolte <b>Načíst z QR kódu</b> a namiřte kameru na obrazovku. ${chunks.length > 1 ? `Kódy se střídají (${chunks.length}), telefon si je poskládá sám.` : ''}</p>
    <div class="qrbox"><img alt="QR kód se zadáním"><div class="muted qrn"></div></div>
    <p class="muted">Přenáší se zadání, klíč a seznam žáků. Skeny a body zůstávají v zařízení, kde vznikly – přenesete je souborem „Uložit vše včetně skenů“.</p>`,
  [{ label: 'Hotovo', value: null, primary: true }], {
    onOpen: (w) => {
      const show = () => { $('img', w).src = qrDataUrl(chunks[i], 5); $('.qrn', w).textContent = chunks.length > 1 ? `${i + 1} / ${chunks.length}` : ''; i = (i + 1) % chunks.length; };
      show();
      if (chunks.length > 1) timer = setInterval(show, 900);
      const obs = new MutationObserver(() => { if (!document.body.contains(w)) { clearInterval(timer); obs.disconnect(); } });
      obs.observe(document.body, { childList: true });
    },
  });
}

async function importQR() {
  const parts = new Map();
  let total = 0, tid = null, finished = false;
  await Camera.open({
    mode: 'transfer',
    onTransfer: async (data, cam) => {
      const m = /^OPT:(\w+):(\d+):(\d+):(.*)$/s.exec(data);
      if (!m || finished) return;
      if (tid && tid !== m[1]) { parts.clear(); }
      tid = m[1]; total = +m[3];
      if (!parts.has(+m[2])) { parts.set(+m[2], m[4]); beep(1200, 0.05, 0.2); }
      cam.say(`<b>Načítám zadání: ${parts.size} / ${total}</b>`, 'ok');
      if (parts.size === total) {
        finished = true;
        try {
          const b64 = [...Array(total)].map((_, k) => parts.get(k + 1)).join('');
          const json = fflate.strFromU8(fflate.inflateSync(b64ToU8(b64)));
          const r = await importBundleData(JSON.parse(json), null);
          sounds.done();
          cam.close();
          toast(`Zadání načteno (${r.tests} písemka).`);
          const t = JSON.parse(json).tests[0];
          go(`#/test/${t.id}/scan`);
        } catch (e) { cam.say('Přenos se nepovedl, zkuste to znovu.', 'warn'); finished = false; parts.clear(); }
      }
    },
  });
}

async function importFromFile() {
  const files = await pickFiles('.zip,.json,application/zip,application/json', false);
  if (!files.length) return;
  try {
    const r = await importFile(files[0]);
    toast(`Načteno: ${r.tests} písemek, ${r.scans} skenů.`);
    render();
  } catch (e) { dialog(`<p>Soubor se nepodařilo načíst.</p><p class="muted">${esc(e.message)}</p>`); }
}

function helpDialog() {
  dialog(`<h3>Jak to funguje</h3>
  <ol class="help">
    <li><b>Zadání:</b> založte písemku, vyberte třídu, přidejte úlohy a doplňte správné odpovědi pro skupiny A a B.</li>
    <li><b>Archy:</b> vytvořte PDF a vytiskněte. Každý žák má arch se svým jménem a QR kódem. Otázky dostanou zvlášť.</li>
    <li><b>Skenování:</b> v telefonu spusťte kameru a přikládejte vyplněné archy. Po přečtení zapípá. Nebo nahrajte fotky (i víc archů na jedné fotce).</li>
    <li><b>Kontrola:</b> projděte nejasné značky a obodujte ručně psané odpovědi.</li>
    <li><b>Výsledky:</b> stáhněte Excel s body a známkami.</li>
  </ol>
  <p><b>Počítač a telefon:</b> data se nikam neposílají. Zadání připravené na počítači přenesete do telefonu přes QR kód (menu ⋯ u písemky). Výsledky z telefonu přenesete zpět souborem „Uložit vše včetně skenů“.</p>
  <p><b>Do telefonu jako aplikace:</b> v prohlížeči zvolte „Přidat na plochu“.</p>`);
}

// ---------- synchronizace ----------
async function syncNow() {
  try {
    if (!Sync.valid()) await Sync.signIn(false);
    await Sync.run();
  } catch (e) { toast(e.message); }
}
async function syncSetup() {
  const custom = (() => { try { return localStorage.getItem('gClientId') || ''; } catch (e) { return ''; } })();
  const v = await dialog(`<h3>Synchronizace s Google Diskem</h3>
    <p>Aplikace ukládá data do skryté složky ve vašem Google Disku, kterou vidí jen ona (ne vaše ostatní soubory). Ve všech zařízeních, kde se přihlásíte stejným účtem Google, se data sloučí. Přihlášení platí hodinu, pak stačí klepnout na „Synchronizovat“.</p>
    <details${custom ? ' open' : ''}><summary class="muted">Pokročilé: vlastní Client ID</summary>
    <label>Client ID z Google Cloud (prázdné = výchozí) <input id="gcid" value="${esc(custom)}" placeholder="${esc(GOOGLE_CLIENT_ID_DEFAULT || '….apps.googleusercontent.com')}" autocomplete="off" spellcheck="false"></label></details>`,
  [{ label: 'Zrušit', value: null }, ...(Sync.enabled ? [{ label: 'Vypnout', value: 'off', danger: true }] : []), { label: Sync.enabled ? 'Uložit a synchronizovat' : 'Přihlásit a zapnout', primary: true, value: (w) => ({ id: $('#gcid', w).value.trim() }) }]);
  if (!v) return;
  if (v === 'off') { Sync.signOut(); toast('Synchronizace vypnuta. Data v tomto zařízení zůstávají.'); return render(); }
  if (v.id && !/\.apps\.googleusercontent\.com$/.test(v.id)) { toast('Zadejte Client ID končící na .apps.googleusercontent.com'); return; }
  if (!v.id && !GOOGLE_CLIENT_ID_DEFAULT) { toast('Zadejte Client ID z Google Cloud.'); return; }
  try { if (v.id) localStorage.setItem('gClientId', v.id); else localStorage.removeItem('gClientId'); } catch (e) { /* nic */ }
  try {
    await Sync.signIn(true);
    toast('Přihlášeno, synchronizuji…');
    await render();
    await Sync.run();
  } catch (e) {
    dialog(`<p>Přihlášení k Google se nepovedlo.</p><p class="muted">${esc(e.message)}</p>
      <p class="muted">Pokud Google hlásí chybu <i>origin_mismatch</i> nebo <i>redirect_uri_mismatch</i>, je potřeba v Google Cloud Console u Client ID přidat do „Authorized JavaScript origins“ adresu <b>${esc(location.origin)}</b>. Pokud hlásí <i>access_denied</i> a aplikace je v režimu testování, přidejte svůj účet mezi testovací uživatele.</p>`);
  }
}

// ---------- obsluha událostí ----------
document.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-act]');
  if (!a || a.closest('.modal-wrap') && !['setManual'].includes(a.dataset.act)) return;
  const act = a.dataset.act;
  const test = S.ctx && S.ctx.test;
  switch (act) {
    case 'newTest': return newTest();
    case 'classes': return go('#/classes');
    case 'importFile': return importFromFile();
    case 'importQR': return importQR();
    case 'help': return helpDialog();
    case 'backup': {
      const ids = (await Data.tests()).map((t) => t.id);
      return saveFile(await exportBundle(ids, 'all'), `zaloha-opravovani-${new Date().toISOString().slice(0, 10)}.zip`);
    }
    case 'newClass': {
      const c = { id: uid(6), name: 'Nová třída', students: [] };
      await Data.saveClass(c); await renderClasses();
      const inp = $(`[data-cid="${c.id}"] [data-cf="name"]`); if (inp) { inp.focus(); inp.select(); }
      return;
    }
    case 'delClass': {
      const id = a.closest('[data-cid]').dataset.cid;
      if (await confirmDlg('Smazat třídu? Písemky, které ji použily, zůstanou beze změny.', 'Smazat', true)) { await DB.del('classes', id); renderClasses(); }
      return;
    }
    case 'testMenu': return testMenu();
    case 'syncNow': return syncNow();
    case 'syncSetup': return syncSetup();
    case 'unlock': test.unlocked = true; await Data.saveTest(test); return tabEdit(S.ctx);
    case 'addTasks': {
      const type = $('#addType').value, n = Math.max(1, Math.min(50, +$('#addCount').value || 1));
      for (let i = 0; i < n; i++) test.tasks.push(newTask(type, test.tasks.length + 1));
      await Data.saveTest(test); S.ctx.lay = Layout.layoutTest(test); await tabEdit(S.ctx);
      const rows = $$('.task'); if (rows.length) rows[rows.length - n].scrollIntoView({ block: 'center' });
      return;
    }
    case 'taskImg': {
      const id = a.closest('.task').dataset.tid; const t = test.tasks.find((x) => x.id === id);
      const [f] = await pickFiles('image/*', false);
      if (!f) return;
      let img;
      try { img = await loadTaskImage(f); } catch (e) { return toast('Obrázek se nepodařilo načíst.'); }
      t.img = img.data;
      // výchozí výška podle poměru stran a šířky sloupce, nejvýš 60 mm
      const colW = (S.ctx.lay.colW || 80) - 8;
      t.imgH = Math.max(8, Math.min(60, Math.round(colW * img.h / img.w)));
      await Data.saveTest(test); S.ctx.lay = Layout.layoutTest(test); await tabEdit(S.ctx);
      return;
    }
    case 'taskImgDel': {
      const id = a.closest('.task').dataset.tid; const t = test.tasks.find((x) => x.id === id);
      delete t.img; delete t.imgH;
      await Data.saveTest(test); S.ctx.lay = Layout.layoutTest(test); await tabEdit(S.ctx);
      return;
    }
    case 'taskMore': { const m = $('.task-more', a.closest('.task')); m.hidden = !m.hidden; return; }
    case 'taskUp': case 'taskDown': case 'taskDup': case 'taskDel': {
      const id = a.closest('.task').dataset.tid; const i = test.tasks.findIndex((t) => t.id === id);
      if (act === 'taskUp' && i > 0) [test.tasks[i - 1], test.tasks[i]] = [test.tasks[i], test.tasks[i - 1]];
      if (act === 'taskDown' && i < test.tasks.length - 1) [test.tasks[i + 1], test.tasks[i]] = [test.tasks[i], test.tasks[i + 1]];
      if (act === 'taskDup') { const c = JSON.parse(JSON.stringify(test.tasks[i])); c.id = uid(4); test.tasks.splice(i + 1, 0, c); }
      if (act === 'taskDel') test.tasks.splice(i, 1);
      renumber(test);
      await Data.saveTest(test); S.ctx.lay = Layout.layoutTest(test); await tabEdit(S.ctx);
      const row = $(`.task[data-tid="${id}"]`); if (row && act !== 'taskDel') { $('.task-more', row).hidden = false; row.scrollIntoView({ block: 'center' }); }
      return;
    }
    case 'makePdf': return makePdf();
    case 'pAll': $$('.pst').forEach((c) => { c.checked = true; }); return;
    case 'pNone': $$('.pst').forEach((c) => { c.checked = false; }); return;
    case 'camera': return startCamera();
    case 'photos': return uploadPhotos();
    case 'openSheet': return openSheet(+a.dataset.sheet);
    case 'setGroup': {
      const o = S.ctx.bySheet.get(+a.dataset.sheet); o.st.group = a.dataset.g;
      await refreshSheet(o.sheet); a.closest('.rev-item').classList.add('resolved'); a.closest('.rev-item').querySelector('.row').innerHTML = `<b>Skupina ${a.dataset.g}</b>`; updateBadges(); return;
    }
    case 'confirmAmb': {
      const o = S.ctx.bySheet.get(+a.dataset.sheet); const tid = a.dataset.task;
      const scanFills = {};
      o.lay.pages.forEach((p) => { const sc = o.pages[p.index]; if (sc) p.boxes.forEach((b, i) => { scanFills[`${b.task}:${b.r}:${b.c}`] = sc.fills[i]; }); });
      for (const [k, st] of Object.entries(o.ev.states)) if (k.startsWith(tid + ':') && st === 3) o.st.ov[k] = scanFills[k] >= 0.5 ? 2 : 1;
      await refreshSheet(o.sheet);
      a.closest('.rev-item').classList.add('resolved'); a.closest('.row').innerHTML = '<b>Potvrzeno</b>'; updateBadges(); return;
    }
    case 'mtab': S.manualIdx = +a.dataset.i; return tabReview(S.ctx);
    case 'setManual': return setManual(a);
    case 'excel': return exportExcel();
    case 'grades': return editGrades();
  }
});

document.addEventListener('input', async (e) => {
  if (S.view === 'test' && S.tab === 'edit' && (e.target.dataset.f || e.target.dataset.tf) && e.target.type !== 'checkbox' && e.target.tagName !== 'SELECT') return onEditInput(e);
  const cl = e.target.closest('[data-cid]');
  if (cl && e.target.dataset.cf) {
    const classes = await Data.classes();
    const c = classes.find((x) => x.id === cl.dataset.cid);
    if (e.target.dataset.cf === 'name') c.name = e.target.value;
    else c.students = parseNames(e.target.value);
    await Data.saveClass(c);
  }
});
document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.id === 'overwrite') { S.overwrite = el.checked; return; }
  if (S.view === 'test' && S.tab === 'edit' && (el.dataset.f || el.dataset.tf)) return onEditInput(e);
  const act = el.dataset.actChange;
  if (!act) return;
  const test = S.ctx && S.ctx.test;
  if (act === 'pickClass' && el.value) {
    const c = (await Data.classes()).find((x) => x.id === el.value);
    if (test.students.length && !(await confirmDlg(`Nahradit seznam žáků písemky třídou ${esc(c.name)} (${c.students.length} žáků)?`, 'Nahradit'))) { el.value = test.classId || ''; return; }
    test.classId = c.id; test.className = c.name;
    test.students = c.students.map((n, i) => ({ idx: i + 1, name: n }));
    await Data.saveTest(test); return renderTest();
  }
  if (act === 'students') {
    const names = parseNames(el.value);
    const old = test.students.slice();
    let next = old.reduce((a, s) => Math.max(a, s.idx), 0) + 1;
    const used = new Set();
    test.students = names.map((n) => {
      const ex = old.find((s) => s.name === n && !used.has(s.idx));
      if (ex) { used.add(ex.idx); return ex; }
      return { idx: next++, name: n };
    });
    await Data.saveTest(test); return renderTest();
  }
  if (act === 'assignSpare') {
    const o = S.ctx.bySheet.get(+el.dataset.sheet);
    let idx = el.value;
    if (idx === 'new') {
      const name = await dialog('<label>Jméno nového žáka <input id="nn"></label>', [{ label: 'Zrušit', value: null }, { label: 'Přidat', primary: true, value: (w) => $('#nn', w).value.trim() }]);
      if (!name) { el.value = ''; return; }
      const nidx = test.students.reduce((a, s) => Math.max(a, s.idx), 0) + 1;
      test.students.push({ idx: nidx, name }); await Data.saveTest(test); idx = nidx;
    }
    o.st.student = idx ? +idx : null;
    await refreshSheet(o.sheet);
    return tabReview(S.ctx).then(updateBadges);
  }
});
document.addEventListener('keydown', (e) => {
  const item = document.activeElement && document.activeElement.closest && document.activeElement.closest('.m-item');
  if (!item || e.target.tagName === 'INPUT') return;
  let v = null;
  if (/^[0-9]$/.test(e.key)) v = +e.key;
  if (e.key === ',' || e.key === '.') v = 0.5;
  if (v == null) {
    if (e.key === 'ArrowDown' || e.key === 'j') { const n = item.nextElementSibling; if (n) { n.focus(); e.preventDefault(); } }
    if (e.key === 'ArrowUp' || e.key === 'k') { const n = item.previousElementSibling; if (n) { n.focus(); e.preventDefault(); } }
    return;
  }
  const btn = $$('.pts button', item).find((b) => +b.dataset.v === v);
  if (btn) { e.preventDefault(); setManual(btn); }
});

window.addEventListener('hashchange', route);
(async () => {
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* nevadí */ }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  Sync.init();
  if (Sync.enabled) Sync.loadGis().catch(() => {});
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Sync.enabled && Sync.valid() && Date.now() - Sync.last > 60000) Sync.schedule(300); });
  await route();
})();
