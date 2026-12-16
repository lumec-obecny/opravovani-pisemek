/* Generování PDF s odpovědními archy. Potřebuje jsPDF, qrcode-generator a Layout. */
(function (root) {
  'use strict';
  const L = root.Layout || (typeof require !== 'undefined' && require('./layout.js'));

  function drawQR(doc, qrgen, text, x, y, s) {
    const qr = qrgen(0, 'M');
    qr.addData(text, 'Alphanumeric');
    qr.make();
    const n = qr.getModuleCount();
    const m = s / n;
    for (let r = 0; r < n; r++) {
      let c = 0;
      while (c < n) {
        if (qr.isDark(r, c)) {
          let e = c; while (e + 1 < n && qr.isDark(r, e + 1)) e++;
          doc.rect(x + c * m, y + r * m, (e - c + 1) * m + 0.02, m + 0.02, 'F');
          c = e + 1;
        } else c++;
      }
    }
  }

  function fitText(doc, text, maxW, size, minSize) {
    let s = size;
    doc.setFontSize(s);
    while (s > minSize && doc.getTextWidth(text) > maxW) { s -= 0.5; doc.setFontSize(s); }
    if (doc.getTextWidth(text) > maxW) {
      while (text.length > 3 && doc.getTextWidth(text + '…') > maxW) text = text.slice(0, -1);
      text += '…';
    }
    return text;
  }

  // umístění obrázku do pruhu: zmenšit, aby se vešel, a zarovnat vlevo
  function imageRect(doc, data, box) {
    if (!data) return null;
    let p;
    try { p = doc.getImageProperties(data); } catch (e) { return null; }
    if (!p || !p.width || !p.height) return null;
    const k = Math.min(box.w / p.width, box.h / p.height);
    const w = p.width * k, h = p.height * k;
    return { x: box.x, y: box.y + (box.h - h) / 2, w, h, fmt: /^data:image\/png/i.test(data) ? 'PNG' : 'JPEG' };
  }

  function drawSheet(doc, qrgen, test, lay, page, sheet, ox, oy) {
    const P = (x, y) => [ox + x, oy + y];
    const font = (bold) => doc.setFont('Sans', bold ? 'bold' : 'normal');
    doc.setDrawColor(0); doc.setFillColor(0); doc.setTextColor(0);
    // značky
    for (const m of page.markers) {
      const [x, y] = P(m.x - page.mark / 2, m.y - page.mark / 2);
      doc.rect(x, y, page.mark, page.mark, 'F');
    }
    // QR
    drawQR(doc, qrgen, L.qrPayload(test, lay.ver, sheet.idx, page.index), ...P(page.qr.x, page.qr.y), page.qr.s);
    // záhlaví
    const hd = page.header;
    const maxW = hd.right - hd.x;
    font(false);
    doc.setFontSize(8.5);
    const title = fitText(doc, test.name || 'Písemka', maxW, 9, 6.5);
    doc.text(title, ...P(hd.x, hd.titleY));
    if (sheet.name) {
      font(true);
      const nm = fitText(doc, sheet.name, maxW, 15, 9);
      doc.text(nm, ...P(hd.x, hd.nameY));
    } else {
      font(false); doc.setFontSize(9);
      doc.text('Jméno:', ...P(hd.x, hd.nameY));
      doc.setLineWidth(0.25);
      doc.line(...P(hd.x + 12, hd.nameY + 1), ...P(hd.right, hd.nameY + 1));
    }
    font(false); doc.setFontSize(7.5); doc.setTextColor(90);
    const info = [test.className, test.date ? new Date(test.date).toLocaleDateString('cs-CZ') : '', page.count > 1 ? `strana ${page.index + 1} z ${page.count}` : ''].filter(Boolean).join('   ·   ');
    doc.text(fitText(doc, info, maxW, 7.5, 6), ...P(hd.x, hd.infoY));
    doc.setTextColor(0);
    if (page.groupBoxes.length) {
      font(true); doc.setFontSize(7.5);
      doc.text('Skupina', ...P(page.groupLabel.x, page.groupLabel.y), { align: 'center' });
      doc.setLineWidth(0.35);
      for (const g of page.groupBoxes) {
        doc.setFontSize(11);
        doc.text(g.g, ...P(g.x - 1.2, g.y + 4.4), { align: 'right' });
        doc.rect(...P(g.x, g.y), g.s, g.s, 'S');
      }
    } else if (page.index > 0 && (test.groups || ['A', 'B']).length > 1) {
      font(false); doc.setFontSize(7); doc.setTextColor(90);
      doc.text('skupina – viz 1. strana', ...P(page.qr.x - 3, 19), { align: 'right' });
      doc.setTextColor(0);
    }
    // instrukce
    font(false); doc.setFontSize(7); doc.setTextColor(60);
    const iy = page.instrY;
    let x = hd.x;
    const seg = (t) => { doc.text(t, ...P(x, iy)); x += doc.getTextWidth(t); };
    const exBox = (filled) => {
      const s = 3; const bx = x + 0.8, by = iy - 2.6;
      doc.setLineWidth(0.25); doc.setDrawColor(0);
      doc.rect(...P(bx, by), s, s, filled ? 'FD' : 'S');
      if (!filled) { doc.setLineWidth(0.35); doc.line(...P(bx + 0.5, by + 0.5), ...P(bx + s - 0.5, by + s - 0.5)); doc.line(...P(bx + s - 0.5, by + 0.5), ...P(bx + 0.5, by + s - 0.5)); }
      x += s + 1.6;
    };
    const long = doc.getTextWidth('Odpověď označte křížkem. Zrušení: políčko celé začerněte a označte jiné. Píšte jen do vyznačených míst.') + 10 < (page.instrRight || page.content.x1) - hd.x;
    if (long) {
      seg('Odpověď označte křížkem'); exBox(false);
      seg('. Zrušení: políčko celé začerněte'); exBox(true);
      seg(' a označte jiné. Píšte jen do vyznačených míst.');
    } else {
      seg('Označte křížkem'); exBox(false);
      seg('. Zrušení: začerněte'); exBox(true);
      seg(' a označte jiné.');
    }
    doc.setTextColor(0);
    doc.setLineWidth(0.2); doc.setDrawColor(150);
    doc.line(...P(page.content.x0, page.sepY), ...P(page.content.x1, page.sepY));
    // obsah
    doc.setDrawColor(0);
    for (const t of page.texts) {
      font(!!t.bold); doc.setFontSize(t.size);
      doc.setTextColor(t.gray ? 110 : 0);
      doc.text(t.t, ...P(t.x, t.y), { align: t.align || 'left' });
    }
    doc.setTextColor(0);
    doc.setLineWidth(0.3);
    for (const b of page.boxes) doc.rect(...P(b.x, b.y), b.s, b.s, 'S');
    doc.setLineWidth(0.25); doc.setDrawColor(170);
    for (const l of page.lines) {
      if (doc.setLineDashPattern) doc.setLineDashPattern([0.6, 0.6], 0);
      doc.rect(...P(l.x, l.y), l.w, l.h, 'S');
      if (doc.setLineDashPattern) doc.setLineDashPattern([], 0);
    }
    doc.setDrawColor(120); doc.setLineWidth(0.3);
    for (const w of page.writes) doc.roundedRect(...P(w.x, w.y), w.w, w.h, 1.2, 1.2, 'S');
    doc.setDrawColor(0);
    // obrázky k úlohám (vejdou se do vyhrazeného pruhu, poměr stran zachován)
    for (const im of page.images || []) {
      const t = test.tasks.find((x) => x.id === im.task);
      const r = imageRect(doc, t && t.img, im);
      if (r) doc.addImage(t.img, r.fmt, ...P(r.x, r.y), r.w, r.h, 'img-' + t.id + (t.variant != null ? '-v' + t.variant : ''), 'FAST');
    }
    // patička
    font(false); doc.setFontSize(6.5); doc.setTextColor(120);
    doc.text(`${test.id}  ·  ${sheet.name ? '' : 'náhradní arch ' + (sheet.idx - L.SPARE_BASE) + '  ·  '}nepřehýbejte, nepište mimo políčka`, ...P(page.w / 2, page.footerY), { align: 'center' });
    doc.setTextColor(0);
  }

  // sheets: [{idx, name}] ; mode: 'A4' | 'A5' | 'A5x2'
  function buildPdf(opts) {
    const { jsPDF, qrgen, fonts, test, sheets, mode } = opts;
    const lay = L.layoutTest(test);
    const twoUp = mode === 'A5x2' && lay.paper === 'A5';
    const pw = twoUp ? 297 : L.PAPER[lay.paper].w, ph = twoUp ? 210 : L.PAPER[lay.paper].h;
    const doc = new jsPDF({ unit: 'mm', format: [pw, ph], orientation: pw > ph ? 'landscape' : 'portrait', compress: true });
    doc.addFileToVFS('Sans-Regular.ttf', fonts.regular); doc.addFont('Sans-Regular.ttf', 'Sans', 'normal');
    doc.addFileToVFS('Sans-Bold.ttf', fonts.bold); doc.addFont('Sans-Bold.ttf', 'Sans', 'bold');
    doc.setProperties({ title: test.name || 'Odpovědní archy' });
    let first = true;
    if (twoUp) {
      // dva archy A5 vedle sebe na A4, oboustranně řazené po listech
      const pagesPer = lay.pages.length;
      for (let i = 0; i < sheets.length; i += 2) {
        for (let p = 0; p < pagesPer; p++) {
          if (!first) doc.addPage([pw, ph], 'landscape'); first = false;
          const pair = [sheets[i], sheets[i + 1]];
          // na rubové straně (sudé strany) prohodit pořadí kvůli oboustrannému tisku
          const order = p % 2 === 1 ? [1, 0] : [0, 1];
          order.forEach((k, slot) => { if (pair[k]) { const sl = L.layoutTest(test, pair[k].idx); drawSheet(doc, qrgen, sl.test, sl, sl.pages[p], pair[k], slot * 148.5 + 0.25, 0); } });
          doc.setDrawColor(170); doc.setLineWidth(0.2);
          if (doc.setLineDashPattern) doc.setLineDashPattern([2, 2], 0);
          doc.line(148.5, 0, 148.5, 210);
          if (doc.setLineDashPattern) doc.setLineDashPattern([], 0);
        }
      }
    } else {
      for (const s of sheets) {
        const sl = L.layoutTest(test, s.idx); // u míchaných písemek vlastní pořadí pro každý arch
        for (const p of sl.pages) {
          if (!first) doc.addPage([pw, ph], 'portrait'); first = false;
          drawSheet(doc, qrgen, sl.test, sl, p, s, 0, 0);
        }
      }
    }
    return { doc, lay };
  }

  const api = { buildPdf, imageRect };
  root.SheetPdf = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
