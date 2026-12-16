/* Vyhodnocení archu: stav políček, odpovědi, body, známky. */
(function (root) {
  'use strict';
  const L = root.Layout || (typeof require !== 'undefined' && require('./layout.js'));

  // prahy pro podíl začernění vnitřku políčka
  const TH = { empty: 0.07, mark: 0.11, markMax: 0.65, cancel: 0.8 };
  // 0 prázdné, 1 označené, 2 zrušené (začerněné), 3 nejasné
  function boxState(f) {
    if (f == null) return 0;
    if (f < TH.empty) return 0;
    if (f < TH.mark) return 3;
    if (f <= TH.markMax) return 1;
    if (f < TH.cancel) return 3;
    return 2;
  }

  const r2 = (x) => Math.round(x * 100) / 100;
  const numParse = (s) => {
    const t = String(s).trim().replace(/\s/g, '').replace('−', '-').replace(',', '.');
    if (!/^[-+]?\d*\.?\d+$/.test(t)) return NaN;
    return parseFloat(t);
  };

  function rowLetters(t) {
    if (t.type === 'yesno') return ['A', 'N'];
    const g = L.gridSpec(t);
    return g ? g.colLabels : [];
  }

  // Ověření klíče; vrací chybovou hlášku nebo ''
  function keyError(t, k) {
    k = (k || '').trim();
    if (!k) return '';
    const up = k.toUpperCase().replace(/[\s,;]/g, '');
    switch (t.type) {
      case 'choice': {
        const allowed = L.letters(t.options || 4);
        if ([...up].some((c) => !allowed.includes(c))) return `Jen písmena ${allowed[0]}–${allowed[allowed.length - 1]}`;
        if (new Set(up).size !== up.length) return 'Písmeno se opakuje';
        return '';
      }
      case 'yesno': {
        const n = t.rows || 1;
        if (!/^[AN]*$/.test(up)) return 'Použijte A (ano) a N (ne)';
        if (up.length !== n) return `Zadejte ${n}× A/N`;
        return '';
      }
      case 'match': case 'order': {
        const n = t.rows || 4;
        const allowed = L.letters(t.type === 'order' ? n : (t.cols || 4));
        if ([...up].some((c) => !allowed.includes(c))) return `Jen písmena ${allowed[0]}–${allowed[allowed.length - 1]}`;
        if (up.length !== n) return `Zadejte ${n} písmen`;
        if (t.type === 'order' && new Set(up).size !== n) return 'Každé písmeno jen jednou';
        return '';
      }
      case 'numeric': {
        const vals = k.split(/[;|]/).map((s) => s.trim()).filter(Boolean);
        if (vals.some((v) => isNaN(numParse(v)))) return 'Zadejte číslo, více možností oddělte středníkem';
        return '';
      }
    }
    return '';
  }
  function normKey(t, k) {
    k = (k || '').trim();
    if (['choice', 'yesno', 'match', 'order'].includes(t.type)) return k.toUpperCase().replace(/[\s,;]/g, '');
    return k;
  }

  function numericRead(t, states) {
    const digits = Math.max(1, Math.min(8, t.digits || 3));
    const dec = Math.max(0, Math.min(digits - 1, t.decimals || 0));
    let invalid = false, any = false;
    const col = [];
    for (let c = 0; c < digits; c++) {
      const m = [];
      for (let r = 0; r < 10; r++) if (states[`${t.id}:${r}:${c}`] === 1) m.push(r);
      if (m.length > 1) invalid = true;
      if (m.length) any = true;
      col.push(m.length === 1 ? String(m[0]) : (m.length ? '*' : ''));
    }
    const neg = t.sign && states[`${t.id}:0:-1`] === 1;
    if (neg) any = true;
    // mezera uprostřed čísla = neplatné
    const filled = col.map((c) => c !== '');
    const first = filled.indexOf(true), last = filled.lastIndexOf(true);
    if (first >= 0) for (let c = first; c <= last; c++) if (!filled[c]) invalid = true;
    let ip = col.slice(0, digits - dec).join(''), dp = col.slice(digits - dec).join('');
    let s = (neg ? '-' : '') + (ip || (dp ? '0' : '')) + (dp ? ',' + dp : '');
    if (!any) s = '';
    return { text: invalid ? (s || '?') + ' (neplatné)' : s, value: invalid || !any ? NaN : numParse(s), invalid, any };
  }

  // pages: pole záznamů skenů podle indexu strany; st: ruční zásahy k archu
  function evaluate(test, lay, pages, st) {
    st = st || {};
    const ov = st.ov || {};
    const states = {}, taskPage = {};
    const missingPages = [];
    lay.pages.forEach((p) => {
      const scan = pages[p.index];
      p.taskIds.forEach((id) => { taskPage[id] = p.index; });
      if (!scan) { missingPages.push(p.index); return; }
      p.boxes.forEach((b, i) => {
        const key = `${b.task}:${b.r}:${b.c}`;
        states[key] = ov[key] != null ? ov[key] : boxState(scan.fills[i]);
      });
    });
    // skupina
    const groups = test.groups && test.groups.length ? test.groups : ['A', 'B'];
    let group = null, groupIssue = '';
    if (groups.length === 1) group = groups[0];
    else if (st.group) group = st.group;
    else if (pages[0]) {
      const gs = (pages[0].groupFills || []).map((f, i) => ov[`g:${i}`] != null ? ov[`g:${i}`] : boxState(f));
      const marked = gs.map((s, i) => s === 1 ? 'AB'[i] : null).filter(Boolean);
      if (gs.includes(3)) groupIssue = 'nejasné';
      else if (marked.length === 1) group = marked[0];
      else groupIssue = marked.length ? 'obě' : 'neoznačeno';
    } else groupIssue = 'chybí 1. strana';

    const res = [];
    let total = 0, max = 0, reviewCount = 0, manualCount = 0;
    for (const t of test.tasks) {
      const pts = +t.points || 0;
      max += pts;
      const r = { id: t.id, max: pts, points: 0, status: 'ok', answer: '', correct: null };
      res.push(r);
      if (missingPages.includes(taskPage[t.id])) { r.status = 'missing'; continue; }
      if (L.isManual(t)) {
        const m = st.manual && st.manual[t.id];
        if (m == null || m === '') { r.status = 'manual'; manualCount++; }
        else { r.points = r2(Math.max(0, Math.min(pts, +m))); total += r.points; r.correct = r.points >= pts ? true : r.points > 0 ? null : false; r.answer = String(r.points); }
        continue;
      }
      // nejasná políčka v úloze
      const keys = Object.keys(states).filter((k) => k.startsWith(t.id + ':'));
      if (keys.some((k) => states[k] === 3)) { r.status = 'review'; reviewCount++; }
      if (!group) { if (r.status === 'ok') r.status = 'nogroup'; continue; }
      const key = normKey(t, (t.key || {})[group]);
      const pen = +t.penalty || 0;
      let p = 0;
      if (t.type === 'numeric') {
        const n = numericRead(t, states);
        r.answer = n.text;
        const acc = (key || '').split(/[;|]/).map(numParse).filter((v) => !isNaN(v));
        if (!n.any) p = 0;
        else if (!n.invalid && acc.some((v) => Math.abs(v - n.value) < 1e-9)) { p = pts; r.correct = true; }
        else { p = -pen; r.correct = false; }
      } else {
        const g = L.gridSpec(t);
        const lets = rowLetters(t);
        const rows = [];
        for (let ri = 0; ri < g.rows; ri++) {
          const m = [];
          for (let c = 0; c < g.cols; c++) if (states[`${t.id}:${ri}:${c}`] === 1) m.push(lets[c]);
          rows.push(m);
        }
        if (t.type === 'choice') {
          const S = rows[0];
          r.answer = S.join('');
          const K = [...(key || '')];
          if (!S.length) p = 0;
          else if (t.perBox) {
            // body za každé políčko: správně zaškrtnuté i správně nezaškrtnuté
            const opts = L.letters(t.options || 4);
            const good = opts.filter((x) => S.includes(x) === K.includes(x)).length;
            p = pts * good / opts.length - pen * (opts.length - good);
            r.correct = good === opts.length ? true : (good ? null : false);
          } else if (K.length <= 1 || !t.partial) {
            const ok = S.length === K.length && S.every((x) => K.includes(x));
            p = ok ? pts : -pen; r.correct = ok;
          } else {
            const good = S.filter((x) => K.includes(x)).length, bad = S.length - good;
            p = pts * Math.max(0, good - bad) / K.length;
            r.correct = good === K.length && !bad ? true : (p > 0 ? null : false);
          }
        } else {
          const vals = rows.map((m) => m.length === 1 ? m[0] : m.length ? '*' : '-');
          r.answer = vals.join('');
          const K = [...(key || '')];
          let good = 0, bad = 0;
          vals.forEach((v, i) => { if (v === '-') return; if (v === K[i]) good++; else bad++; });
          const n = g.rows;
          if (t.partial !== false && t.type !== 'order' || t.type === 'order' && t.partial) {
            p = pts * good / n - pen * bad;
          } else {
            p = good === n ? pts : (bad ? -pen : 0);
          }
          r.correct = good === n ? true : (good ? null : (bad ? false : null));
        }
      }
      if (!key) { r.status = r.status === 'ok' ? 'nokey' : r.status; p = 0; r.correct = null; }
      if (test.minZero !== false) p = Math.max(0, p);
      r.points = r2(p);
      total += r.points;
    }
    const pct = max ? total / max : 0;
    const complete = !missingPages.length && res.every((r) => r.status === 'ok' || r.status === 'nokey');
    return { tasks: res, total: r2(total), max: r2(max), pct, grade: gradeFor(test, pct), group, groupIssue, missingPages, reviewCount, manualCount, complete, states };
  }

  const DEFAULT_GRADES = [{ min: 0.85, g: '1' }, { min: 0.7, g: '2' }, { min: 0.5, g: '3' }, { min: 0.3, g: '4' }, { min: 0, g: '5' }];
  function gradeFor(test, pct) {
    const gr = [...(test.grades || DEFAULT_GRADES)].sort((a, b) => b.min - a.min);
    for (const x of gr) if (pct >= x.min - 1e-9) return x.g;
    return gr.length ? gr[gr.length - 1].g : '';
  }

  const api = { TH, boxState, evaluate, keyError, normKey, gradeFor, DEFAULT_GRADES, numParse, numericRead };
  root.Scoring = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
