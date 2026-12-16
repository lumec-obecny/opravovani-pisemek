/* Worker: hledání QR kódů a čtení archů mimo hlavní vlákno. */
importScripts('../vendor/jsQR.js', 'fontw.js', 'layout.js', 'vision.js');
let tests = {};

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'tests') { tests = m.tests || {}; return; }
  if (m.type !== 'frame') return;
  const t0 = performance.now();
  const results = [], transfer = [];
  try {
    const rgba = new Uint8ClampedArray(m.buf);
    const w = m.w, h = m.h;
    const opt = m.mode === 'photo' ? { levels: [1, 3, 5], maxDim: 1100 } : { levels: [1], maxDim: m.maxDim || 1920 };
    let qrs = Vision.findQRs(rgba, w, h, opt);
    // malý nebo neostrý kód: zkusit dlaždice se zvětšením
    if (!qrs.length) qrs = Vision.findQRs(rgba, w, h, m.mode === 'photo' ? { levels: [2, 3], maxDim: 1600, upscale: 2 } : { levels: [2], maxDim: 1400, upscale: 2 });
    let gray = null;
    for (const q of qrs) {
      if (q.data && q.data.startsWith('OPT:')) { results.push({ type: 'transfer', data: q.data }); continue; }
      const p = Layout.parsePayload(q.data);
      if (!p) continue;
      const qquad = q.quad.map((pt) => [pt.x, pt.y]);
      const t = tests[p.testId];
      if (!t) { results.push({ type: 'unknown', p, quad: qquad }); continue; }
      const page = (t.test ? Layout.layoutTest(t.test, p.sheet) : t).pages[p.page];
      if (t.ver !== p.ver || !page) { results.push({ type: 'version', p, quad: qquad }); continue; }
      const key = `${p.testId}|${p.sheet}|${p.page}`;
      if (m.skip && m.skip.includes(key)) { results.push({ type: 'dup', p, quad: qquad }); continue; }
      if (!gray) gray = Vision.toGray(rgba, w, h);
      const r = Vision.analyzeSheet(gray, w, h, q, page);
      if (!r.ok) { results.push({ type: 'fail', p, error: r.error, found: r.found, quad: qquad }); continue; }
      results.push({ type: 'sheet', p, fills: r.fills, groupFills: r.groupFills, quad: r.quad, img: r.img.buffer, W: r.W, H: r.H });
      transfer.push(r.img.buffer);
    }
  } catch (err) {
    results.push({ type: 'error', message: String(err && err.message || err) });
  }
  self.postMessage({ id: m.id, results, ms: Math.round(performance.now() - t0) }, transfer);
};
