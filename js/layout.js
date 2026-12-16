/* Rozvržení odpovědního archu (vše v milimetrech).
   Sdílí generátor PDF, čtečka archů i náhled. Funguje v prohlížeči, ve workeru i v Node. */
(function (root) {
  'use strict';
  const FontW = root.FontW || (typeof require !== 'undefined' && require('./fontw.js'));
  const LAYOUT_VER = 2; // zvýšit při každé změně rozmístění prvků archu
  const QSIZE = 9;      // velikost písma otázek (pt)
  const QLINE = 3.9;    // řádkování otázek (mm)
  const IMGGAP = 2.5;   // mezera pod obrázkem úlohy (mm)

  const PAPER = { A4: { w: 210, h: 297 }, A5: { w: 148, h: 210 } };
  const B = 5;          // velikost zaškrtávacího políčka
  const ROW = 7;        // rozteč řádků
  const COLP = 7.5;     // rozteč sloupců
  const HDR = 4.5;      // výška záhlaví s písmeny
  const NUMW = 8;       // sloupec s číslem úlohy
  const SUBW = 6;       // sloupec s popiskem řádku
  const GAPV = 4.5;     // mezera mezi úlohami
  const MARK = 8;       // velikost rohové značky
  const MARK_C = 11;    // vzdálenost středu značky od okraje
  const SIDE = 19;      // okraj obsahu vlevo/vpravo
    const GBOX = 6;       // políčko skupiny
  const ROWN = 6;       // rozteč řádků u číselné odpovědi
  const SPARE_BASE = 1000; // čísla náhradních archů začínají od 1001

  const LETTERS = 'ABCDEFGHIJKLMNOP';
  const letters = (n) => LETTERS.slice(0, n).split('');
  const subLabel = (i) => 'abcdefghijklmnopqrstuvwxyz'[i] + ')';

  const TYPES = {
    choice: 'Výběr z možností',
    yesno: 'Ano / ne',
    match: 'Přiřazování',
    order: 'Seřazení',
    numeric: 'Číselná odpověď',
    word: 'Jednoslovná odpověď',
    open: 'Volná odpověď',
  };

  function isManual(t) { return t.type === 'word' || t.type === 'open'; }

  // Mřížka políček: sloupce a řádky pro daný typ úlohy
  function gridSpec(t) {
    switch (t.type) {
      case 'choice': return { rows: 1, cols: t.options || 4, colLabels: letters(t.options || 4), rowLabels: null };
      case 'yesno': {
        const n = t.rows || 1;
        return { rows: n, cols: 2, colLabels: ['ANO', 'NE'], rowLabels: n > 1 ? Array.from({ length: n }, (_, i) => subLabel(i)) : null };
      }
      case 'match': {
        const n = t.rows || 4, m = t.cols || 4;
        return { rows: n, cols: m, colLabels: letters(m), rowLabels: Array.from({ length: n }, (_, i) => String(i + 1)) };
      }
      case 'order': {
        const n = t.rows || 4;
        return { rows: n, cols: n, colLabels: letters(n), rowLabels: Array.from({ length: n }, (_, i) => (i + 1) + '.'), note: 'pořadí' };
      }
    }
    return null;
  }

  // zalomení textu na danou šířku (mm)
  function wrap(text, maxW, size) {
    const out = [];
    for (const para of String(text || '').replace(/\r/g, '').split('\n')) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { out.push(''); continue; }
      let line = '';
      for (let w of words) {
        while (FontW.width(w, size) > maxW) {
          let k = w.length; while (k > 1 && FontW.width(w.slice(0, k), size) > maxW) k--;
          if (line) { out.push(line); line = ''; }
          out.push(w.slice(0, k)); w = w.slice(k);
        }
        const tryL = line ? line + ' ' + w : w;
        if (FontW.width(tryL, size) <= maxW) line = tryL; else { out.push(line); line = w; }
      }
      if (line) out.push(line);
    }
    while (out.length && out[out.length - 1] === '') out.pop();
    return out;
  }

  // Blok úlohy včetně případného znění otázky a obrázku nad políčky
  function block(t, colW, fullW, withText) {
    const b = blockCore(t, colW, fullW);
    const txt = withText ? String(t.text || '').trim() : '';
    const imgH = withText ? imageHeight(t) : 0;
    if (!txt && !imgH) return b;
    const full = b.full || !!t.wide;
    const w = full ? fullW : colW;
    const lines = txt ? wrap(txt, w - NUMW, QSIZE) : [];
    const th = lines.length ? lines.length * QLINE + 1.2 : 0;
    // obrázek: vlastní pruh pod textem, od políček odsazený, aby nemátl čtečku
    const ih = imgH ? imgH + IMGGAP : 0;
    const el = { boxes: [], texts: [], writes: [], lines: [], images: [] };
    // číslo úlohy patří k prvnímu řádku otázky
    for (const k of Object.keys(b.el)) for (const e of b.el[k]) {
      if (k === 'texts' && e.isNum) continue;
      el[k].push(Object.assign({}, e, { y: e.y + th + ih }));
    }
    el.texts.push({ x: 0, y: 3.2, t: String(t.label) + '.', size: 10, bold: true, isNum: true });
    lines.forEach((l, i) => el.texts.push({ x: NUMW, y: 3.1 + i * QLINE, t: l, size: QSIZE }));
    if (imgH) el.images.push({ x: NUMW, y: th, w: w - NUMW, h: imgH, task: t.id });
    return { w: Math.max(b.w, w), h: b.h + th + ih, full, el };
  }

  // výška vyhrazená pro obrázek (mm); 0 = bez obrázku
  function imageHeight(t) {
    if (!t.img) return 0;
    return Math.max(5, Math.min(200, +t.imgH || 20));
  }

  function blockCore(t, colW, fullW) {
    const el = { boxes: [], texts: [], writes: [], lines: [], images: [] };
    const label = String(t.label);
    if (t.type === 'word' || t.type === 'open') {
      const full = t.type === 'open' || !!t.wide;
      const w = full ? fullW : colW;
      const h = t.type === 'open' ? Math.max(15, +t.height || 30) : 10;
      el.texts.push({ x: 0, y: 5.6, t: label + '.', size: 10, bold: true, isNum: true });
      el.writes.push({ x: NUMW, y: 0, w: w - NUMW, h, task: t.id });
      return { w, h, full, el };
    }
    if (t.type === 'numeric') {
      const digits = Math.max(1, Math.min(8, t.digits || 3));
      const dec = Math.max(0, Math.min(digits - 1, t.decimals || 0));
      const sign = !!t.sign;
      const cols = digits + (sign ? 1 : 0);
      const commaGap = dec ? 2.5 : 0;
      const x0 = NUMW + SUBW;
      const colX = [];
      for (let c = 0; c < cols; c++) {
        let x = x0 + c * COLP;
        const digitIdx = sign ? c - 1 : c;
        if (dec && digitIdx >= digits - dec) x += commaGap;
        colX.push(x);
      }
      const wTop = 7;   // řádek pro ručně psané číslice
      el.texts.push({ x: 0, y: 4.5, t: label + '.', size: 10, bold: true, isNum: true });
      for (let c = 0; c < cols; c++) {
        const isSign = sign && c === 0;
        if (!isSign) el.lines.push({ x: colX[c] + 0.5, y: 0.5, w: COLP - 1, h: 6, dash: true });
        else el.texts.push({ x: colX[c] + COLP / 2, y: 4.4, t: '±', size: 8, align: 'center' });
      }
      if (dec) {
        const cx = colX[cols - dec] - commaGap / 2;
        el.texts.push({ x: cx, y: 6.3, t: ',', size: 12, bold: true, align: 'center' });
      }
      for (let r = 0; r < 10; r++) {
        const y = wTop + 1 + r * ROWN;
        el.texts.push({ x: NUMW + SUBW - 1.2, y: y + ROWN / 2 + 1.1, t: String(r), size: 7, align: 'right', gray: true });
        for (let c = 0; c < cols; c++) {
          const isSign = sign && c === 0;
          if (isSign && r > 0) continue;
          if (isSign) el.texts.push({ x: colX[c] - 0.3, y: y + ROWN / 2 + 1.1, t: '−', size: 8, align: 'right' });
          el.boxes.push({ x: colX[c] + (COLP - B) / 2, y: y + (ROWN - B) / 2, s: B, task: t.id, r, c: isSign ? -1 : (sign ? c - 1 : c) });
        }
      }
      const w = colX[cols - 1] + COLP;
      const h = wTop + 1 + 10 * ROWN;
      return { w, h, full: w > colW + 0.01, el };
    }
    const g = gridSpec(t);
    const sub = g.rowLabels ? SUBW : 0;
    const x0 = NUMW + sub;
    el.texts.push({ x: 0, y: HDR + ROW / 2 + 1.4, t: label + '.', size: 10, bold: true, isNum: true });
    if (g.note) el.texts.push({ x: x0 - 1, y: 3.2, t: g.note, size: 6, align: 'right', gray: true });
    g.colLabels.forEach((l, c) => el.texts.push({ x: x0 + c * COLP + COLP / 2, y: 3.4, t: l, size: l.length > 1 ? 6.5 : 8, align: 'center' }));
    for (let r = 0; r < g.rows; r++) {
      if (g.rowLabels) el.texts.push({ x: NUMW + sub - 1, y: HDR + r * ROW + ROW / 2 + 1.1, t: g.rowLabels[r], size: 7.5, align: 'right' });
      for (let c = 0; c < g.cols; c++) {
        el.boxes.push({ x: x0 + c * COLP + (COLP - B) / 2, y: HDR + r * ROW + (ROW - B) / 2, s: B, task: t.id, r, c });
      }
    }
    const w = x0 + g.cols * COLP;
    const h = HDR + g.rows * ROW;
    return { w, h, full: w > colW + 0.01, el };
  }

  // Jednoduchý hash struktury – mění se, když se změní rozmístění políček
  function structureHash(test) {
    const q = !!test.withQuestions;
    const s = JSON.stringify({
      v: LAYOUT_VER, p: test.paper, ...(test.shuffle ? { s: 1 } : {}), g: (test.groups || ['A', 'B']).length, q,
      t: test.tasks.map((t) => {
        const a = [t.id, t.type, t.label, t.options, t.rows, t.cols, t.digits, t.decimals, t.sign, t.height, t.wide, q ? String(t.text || '').trim() : ''];
        if (test.shuffle && (t.pinned || t.noShuffle)) a.push(t.pinned ? 'p' : '', t.noShuffle ? 'n' : '');
        if (test.shuffle && Array.isArray(t.variants) && t.variants.length) a.push('v' + t.variants.length, JSON.stringify(t.variants.map((v) => [v.text || '', v.imgH || 0])));
        // obrázek jen pokud je – starší písemky si ponechají stejný otisk (už vytištěné archy jdou dál číst)
        const ih = q ? imageHeight(t) : 0;
        if (ih) a.push(ih);
        return a;
      }),
    });
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return (h % 1296).toString(36).toUpperCase().padStart(2, '0');
  }

  function pageFrame(paper, pageIdx, hasGroups) {
    const { w, h } = PAPER[paper];
    const markers = [
      { id: 'TL', x: MARK_C, y: MARK_C }, { id: 'TR', x: w - MARK_C, y: MARK_C },
      { id: 'ML', x: MARK_C, y: h / 2 }, { id: 'MR', x: w - MARK_C, y: h / 2 },
      { id: 'BL', x: MARK_C, y: h - MARK_C }, { id: 'BR', x: w - MARK_C, y: h - MARK_C },
    ];
    const QR = paper === 'A4' ? 22 : 20;
    const qr = { x: w - SIDE - QR, y: 6, s: QR };
    const groupBoxes = [];
    let groupLabel = null;
    if (hasGroups && pageIdx === 0) {
      const gx = qr.x - 6 - 2 * GBOX - 7;
      groupBoxes.push({ x: gx, y: 12, s: GBOX, g: 'A' }, { x: gx + GBOX + 7, y: 12, s: GBOX, g: 'B' });
      groupLabel = { x: (gx - 4 + gx + 2 * GBOX + 7) / 2, y: 9.5 };
    }
    const textRight = (groupBoxes.length ? groupBoxes[0].x - 7 : qr.x - 4);
    return {
      w, h, markers, qr, groupBoxes, groupLabel, mark: MARK,
      header: { x: SIDE, right: textRight, nameY: 16, titleY: 9.2, infoY: 21.3 },
      instrY: 26, instrRight: qr.x - 3, sepY: 29.5,
      content: { x0: SIDE, x1: w - SIDE, y0: 32.5, y1: h - 18 },
      footerY: h - 9.5,
      nameRect: { x: SIDE + 13, y: 11.5, w: textRight - SIDE - 13, h: 7 },
    };
  }

  // ---------- míchání úloh a možností pro jednotlivé archy ----------
  function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function permutation(n, rnd) {
    const p = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    return p;
  }

  // Řádky znění otázky označené A, B, C… (kind 'letter'), 1, 2, 3… ('num') nebo a), b)… ('sub').
  // Vrací indexy řádků jen tehdy, když jich je přesně n a jdou popořadě od prvního označení.
  const LABEL_RE = {
    letter: /^([A-P])(\)|\.|:)?(\s+)(\S.*)$/,
    num: /^(\d{1,2})(\)|\.|:)?(\s+)(\S.*)$/,
    sub: /^([a-z])(\))(\s+)(\S.*)$/,
  };
  const labelAt = (kind, i) => kind === 'letter' ? LETTERS[i] : kind === 'num' ? String(i + 1) : 'abcdefghijklmnopqrstuvwxyz'[i];
  function labeledLines(lines, kind, n) {
    if (!n || n < 2) return null;
    const re = LABEL_RE[kind];
    const idx = [];
    lines.forEach((l, i) => {
      const m = re.exec(l);
      if (m && m[1] === labelAt(kind, idx.length)) idx.push(i);
    });
    return idx.length === n ? idx : null;
  }
  // přeskládá označené řádky: na pozici k přijde původní položka perm[k] s novým označením
  function permuteLines(lines, idx, kind, perm) {
    const re = LABEL_RE[kind];
    const parts = idx.map((i) => re.exec(lines[i]));
    const out = lines.slice();
    idx.forEach((li, k) => {
      const src = parts[perm[k]], fmt = parts[k];
      out[li] = labelAt(kind, k) + (fmt[2] || '') + fmt[3] + src[4];
    });
    return out;
  }
  // písmena klíče (sloupce) → nové pozice; inv[původní] = nová
  const remapLetters = (key, inv) => [...key].map((ch) => { const i = LETTERS.indexOf(ch); return i >= 0 && i < inv.length ? LETTERS[inv[i]] : ch; }).join('');
  const invert = (perm) => { const inv = []; perm.forEach((src, k) => { inv[src] = k; }); return inv; };
  const mapKeys = (key, fn) => { const o = {}; for (const g of Object.keys(key || {})) o[g] = key[g] ? fn(String(key[g]).toUpperCase().replace(/[\s,;]/g, '')) : key[g]; return o; };

  // Zamíchá možnosti jedné úlohy (jen pokud jsou vypsané v textu otázky)
  function shuffleTask(t, rnd) {
    if (t.noShuffle || !t.text) return t;
    let lines = String(t.text).replace(/\r/g, '').split('\n');
    let key = t.key;
    const nt = Object.assign({}, t);
    if (t.type === 'choice') {
      const idx = labeledLines(lines, 'letter', t.options || 4);
      if (idx) {
        const perm = permutation(idx.length, rnd), inv = invert(perm);
        lines = permuteLines(lines, idx, 'letter', perm);
        key = mapKeys(key, (k) => [...remapLetters(k, inv)].sort().join(''));
      }
    } else if (t.type === 'yesno' || t.type === 'match') {
      const n = t.rows || (t.type === 'yesno' ? 1 : 4);
      const kind = t.type === 'yesno' ? 'sub' : 'num';
      const ridx = labeledLines(lines, kind, n);
      if (ridx) {
        const perm = permutation(n, rnd);
        lines = permuteLines(lines, ridx, kind, perm);
        key = mapKeys(key, (k) => perm.map((src) => k[src] || '').join(''));
      }
      if (t.type === 'match') {
        const cidx = labeledLines(lines, 'letter', t.cols || 4);
        if (cidx) {
          const perm = permutation(cidx.length, rnd), inv = invert(perm);
          lines = permuteLines(lines, cidx, 'letter', perm);
          key = mapKeys(key, (k) => remapLetters(k, inv));
        }
      }
    } else if (t.type === 'order') {
      const idx = labeledLines(lines, 'letter', t.rows || 4);
      if (idx) {
        const perm = permutation(idx.length, rnd), inv = invert(perm);
        lines = permuteLines(lines, idx, 'letter', perm);
        key = mapKeys(key, (k) => remapLetters(k, inv));
      }
    }
    nt.text = lines.join('\n');
    nt.key = key;
    return nt;
  }

  // Zadání pro konkrétní arch: při zapnutém míchání má každý arch vlastní pořadí úloh
  // i možností a tomu odpovídající klíč. Id úloh zůstávají, mění se jen popisky a pořadí.
  const attemptCache = new Map();
  // Varianta úlohy pro arch: t.variants = [{ img, text, key }, …] (chybějící pole se berou z úlohy).
  // Žáci po sobě jdoucí dostanou různé varianty, náhradní archy náhodnou.
  function pickVariant(test, t, sheet) {
    const vs = t.variants;
    if (!Array.isArray(vs) || !vs.length) return t;
    const n = vs.length;
    const off = hashStr(test.id + '/' + t.id) % n;
    const i = sheet < SPARE_BASE ? (sheet - 1 + off) % n : hashStr(test.id + '/' + t.id + '/' + sheet) % n;
    const v = vs[i] || {};
    const nt = Object.assign({}, t, { variant: i });
    for (const k of ['img', 'imgH', 'text', 'key']) if (v[k] != null) nt[k] = v[k];
    delete nt.variants;
    return nt;
  }
  function buildVariant(test, sheet, attempt) {
    const rnd = rng(hashStr(test.id + '/' + sheet + '/' + attempt));
    const numbered = test.tasks.every((t, i) => String(t.label) === String(i + 1));
    // úlohy s volbou „pevné místo“ zůstávají, ostatní se zamíchají mezi sebou
    const free = test.tasks.map((t, i) => i).filter((i) => !test.tasks[i].pinned);
    const perm = attempt >= MAX_ATTEMPTS ? free.slice() : permutation(free.length, rnd).map((k) => free[k]);
    let f = 0;
    const order = test.tasks.map((t, i) => t.pinned ? i : perm[f++]);
    const tasks = order.map((i, pos) => {
      const nt = shuffleTask(pickVariant(test, test.tasks[i], sheet), rnd);
      return numbered ? Object.assign({}, nt, { label: String(pos + 1) }) : nt;
    });
    return Object.assign({}, test, { tasks, sheetOf: sheet });
  }
  const MAX_ATTEMPTS = 12;
  function forSheet(test, sheet) {
    if (!test.shuffle || !test.withQuestions || sheet == null || !test.tasks.length) return test;
    // pořadí závisí jen na struktuře zadání, ne na klíči či bodech → stačí si pamatovat číslo pokusu
    const sig = test.id + '|' + structureHash(test) + '|' + sheet;
    let attempt = attemptCache.get(sig);
    if (attempt == null) {
      const base = layoutCore(test).pages.length;
      attempt = MAX_ATTEMPTS;
      // počet stran musí zůstat stejný jako u nezamíchaného zadání
      for (let a = 0; a < MAX_ATTEMPTS; a++) if (layoutCore(buildVariant(test, sheet, a)).pages.length === base) { attempt = a; break; }
      if (attemptCache.size > 2000) attemptCache.clear();
      attemptCache.set(sig, attempt);
    }
    return buildVariant(test, sheet, attempt);
  }

  // Rozvržení archu; u míchaných písemek je potřeba číslo archu (bez něj nezamíchaná předloha)
  function layoutTest(test, sheet) {
    const st = forSheet(test, sheet);
    const lay = layoutCore(st);
    lay.ver = structureHash(test);
    lay.test = st;
    return lay;
  }

  // Rozvržení celé písemky → seznam stran se souřadnicemi všech prvků
  function layoutCore(test) {
    const paper = test.paper === 'A5' ? 'A5' : 'A4';
    const hasGroups = (test.groups || ['A', 'B']).length > 1;
    const f0 = pageFrame(paper, 0, hasGroups);
    const W = f0.content.x1 - f0.content.x0;
    const gap = 7;
    const cols = 2;
    const colW = (W - gap * (cols - 1)) / cols;
    const blocks = test.tasks.map((t) => Object.assign(block(t, colW, W, !!test.withQuestions), { task: t }));

    const pages = [];
    let page, y;
    const newPage = () => {
      const fr = pageFrame(paper, pages.length, hasGroups);
      page = Object.assign(fr, { index: pages.length, boxes: [], texts: [], writes: [], lines: [], images: [], taskIds: [] });
      pages.push(page);
      y = fr.content.y0;
    };
    const place = (b, x, yy) => {
      for (const e of b.el.boxes) page.boxes.push(Object.assign({}, e, { x: e.x + x, y: e.y + yy }));
      for (const e of b.el.texts) page.texts.push(Object.assign({}, e, { x: e.x + x, y: e.y + yy }));
      for (const e of b.el.writes) page.writes.push(Object.assign({}, e, { x: e.x + x, y: e.y + yy }));
      for (const e of b.el.lines) page.lines.push(Object.assign({}, e, { x: e.x + x, y: e.y + yy }));
      for (const e of b.el.images || []) page.images.push(Object.assign({}, e, { x: e.x + x, y: e.y + yy }));
      page.taskIds.push(b.task.id);
    };
    newPage();
    let i = 0;
    while (i < blocks.length) {
      const b = blocks[i];
      const y1 = page.content.y1;
      if (b.full) {
        if (y + b.h > y1 && y > page.content.y0) newPage();
        place(b, page.content.x0, y);
        y += b.h + GAPV;
        i++;
        continue;
      }
      // úsek úzkých bloků → sloupce plněné shora dolů, vyvážené
      let j = i;
      while (j < blocks.length && !blocks[j].full) j++;
      let seg = blocks.slice(i, j);
      while (seg.length) {
        const avail = page.content.y1 - y;
        const fit = (limit) => {
          const res = []; let k = 0;
          for (let c = 0; c < cols && k < seg.length; c++) {
            let cy = 0;
            while (k < seg.length && (cy + seg[k].h <= limit + 0.01 || cy === 0 && seg[k].h <= avail + 0.01)) {
              res.push({ b: seg[k], c, dy: cy }); cy += seg[k].h + GAPV; k++;
            }
          }
          return { res, k };
        };
        const maxH = Math.max(...seg.map((s) => s.h));
        if (maxH > avail + 0.01 && y > page.content.y0) { newPage(); continue; }
        let lo = Math.min(maxH, avail), hi = avail, best = fit(hi);
        if (best.k === seg.length) {
          for (let it = 0; it < 30; it++) {
            const mid = (lo + hi) / 2; const r = fit(mid);
            if (r.k === seg.length) { hi = mid; best = r; } else lo = mid;
          }
        }
        if (best.k === 0) { newPage(); continue; }
        let used = 0;
        for (const p of best.res) {
          place(p.b, page.content.x0 + p.c * (colW + gap), y + p.dy);
          used = Math.max(used, p.dy + p.b.h);
        }
        seg = seg.slice(best.k);
        y += used + GAPV;
        if (seg.length) newPage();
      }
      i = j;
    }
    const ver = structureHash(test);
    pages.forEach((p) => { p.count = pages.length; });
    return { paper, pages, ver, colW };
  }

  function qrPayload(test, ver, sheet, page) {
    return ['P1', test.id, ver, sheet, page + 1].join('/');
  }
  function parsePayload(s) {
    const m = /^P1\/([0-9A-Z]{4,10})\/([0-9A-Z]{2})\/(\d+)\/(\d+)$/.exec(s || '');
    if (!m) return null;
    return { testId: m[1], ver: m[2], sheet: +m[3], page: +m[4] - 1 };
  }

  const api = { PAPER, TYPES, B, wrap, imageHeight, LAYOUT_VER, letters, gridSpec, layoutTest, forSheet, structureHash, qrPayload, parsePayload, isManual, SPARE_BASE };
  root.Layout = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
