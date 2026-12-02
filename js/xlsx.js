/* Minimální zapisovač .xlsx (vzorce, tučné záhlaví, procenta, šířky sloupců). Potřebuje fflate. */
(function (root) {
  'use strict';
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const col = (n) => { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const ref = (c, r) => col(c) + (r + 1);

  // styly: 0 normální, 1 tučné, 2 procenta, 3 tučné záhlaví s podbarvením, 4 číslo 0.##, 5 tučné procenta, 6 tučné číslo
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.##"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF6"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="7">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="9" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  // buňka: hodnota (číslo/text), nebo {f:'VZOREC', s:styl} / {v:..., s:styl}
  function sheetXml(sh) {
    const rows = sh.rows.map((row, r) => {
      const cells = row.map((cell, c) => {
        if (cell == null || cell === '') return '';
        let v = cell, s = 0, f = null;
        if (typeof cell === 'object') { v = cell.v; s = cell.s || 0; f = cell.f || null; }
        const sa = s ? ` s="${s}"` : '';
        if (f) return `<c r="${ref(c, r)}"${sa}><f>${esc(f)}</f></c>`;
        if (v == null || v === '') return s ? `<c r="${ref(c, r)}"${sa}/>` : '';
        if (typeof v === 'number' && isFinite(v)) return `<c r="${ref(c, r)}"${sa}><v>${v}</v></c>`;
        return `<c r="${ref(c, r)}"${sa} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      }).join('');
      return `<row r="${r + 1}">${cells}</row>`;
    }).join('');
    const cols = sh.widths ? `<cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const pane = sh.freeze ? `<sheetViews><sheetView workbookViewId="0"><pane xSplit="${sh.freeze[0]}" ySplit="${sh.freeze[1]}" topLeftCell="${ref(sh.freeze[0], sh.freeze[1])}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}${cols}<sheetData>${rows}</sheetData></worksheet>`;
  }

  function build(sheets) {
    const enc = (s) => (root.fflate.strToU8 ? root.fflate.strToU8(s) : new TextEncoder().encode(s));
    const files = {
      '[Content_Types].xml': enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
      '_rels/.rels': enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
      'xl/workbook.xml': enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`),
      'xl/_rels/workbook.xml.rels': enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
      'xl/styles.xml': enc(STYLES),
    };
    sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = enc(sheetXml(s)); });
    return root.fflate.zipSync(files, { level: 6 });
  }

  // Sestaví sešit výsledků písemky
  function resultsWorkbook(test, rows) {
    // rows: [{name, group, tasks:[points|null], answers:[text], absent:boolean}]
    const n = test.tasks.length;
    const grades = [...(test.grades || [])].sort((a, b) => a.min - b.min);
    const firstRow = 4; // 0-index řádek prvního žáka (řádek 5 v Excelu)
    const cTot = 2 + n, cPct = 3 + n, cGr = 4 + n;
    const maxRow = 2; // řádek "Max. bodů" (Excel řádek 3)
    const R = [];
    R.push([{ v: test.name || 'Písemka', s: 1 }, '', test.className || '', '', test.date ? new Date(test.date).toLocaleDateString('cs-CZ') : '']);
    R.push([{ v: 'Žák', s: 3 }, { v: 'Skupina', s: 3 }, ...test.tasks.map((t) => ({ v: 'Úloha ' + t.label, s: 3 })), { v: 'Celkem', s: 3 }, { v: '%', s: 3 }, { v: 'Známka', s: 3 }]);
    R.push([{ v: 'Max. bodů', s: 1 }, '', ...test.tasks.map((t) => ({ v: +t.points || 0, s: 6 })), { f: `SUM(${ref(2, maxRow)}:${ref(1 + n, maxRow)})`, s: 6 }, '', '']);
    R.push([]);
    const lastStudentRow = firstRow + rows.length - 1;
    const gl = grades.length + 1; // řádky stupnice
    rows.forEach((s, i) => {
      const r = firstRow + i;
      const rng = `${ref(2, r)}:${ref(1 + n, r)}`;
      R.push([
        s.name, s.group || '',
        ...s.tasks.map((p) => (p == null ? '' : { v: p, s: 4 })),
        { f: `IF(COUNT(${rng})=0,"",SUM(${rng}))`, s: 6 },
        { f: `IF(${ref(cTot, r)}="","",${ref(cTot, r)}/${ref(cTot, maxRow)})`, s: 2 },
        { f: `IF(${ref(cPct, r)}="","",LOOKUP(${ref(cPct, r)},Stupnice!$A$2:$A$${gl},Stupnice!$C$2:$C$${gl}))`, s: 1 },
      ]);
    });
    R.push([]);
    const avgRow = R.length;
    if (rows.length) {
      R.push([{ v: 'Průměr', s: 1 }, '',
        ...test.tasks.map((_, k) => ({ f: `IFERROR(AVERAGE(${ref(2 + k, firstRow)}:${ref(2 + k, lastStudentRow)}),"")`, s: 4 })),
        { f: `IFERROR(AVERAGE(${ref(cTot, firstRow)}:${ref(cTot, lastStudentRow)}),"")`, s: 6 },
        { f: `IFERROR(AVERAGE(${ref(cPct, firstRow)}:${ref(cPct, lastStudentRow)}),"")`, s: 5 }, '']);
      R.push([{ v: 'Úspěšnost úlohy', s: 1 }, '',
        ...test.tasks.map((_, k) => ({ f: `IFERROR(${ref(2 + k, avgRow)}/${ref(2 + k, maxRow)},"")`, s: 2 })), '', '', '']);
    }
    const sheet1 = { name: 'Výsledky', rows: R, widths: [28, 9, ...test.tasks.map(() => 8), 9, 8, 9], freeze: [1, 3] };

    const S = [[{ v: 'Od (podíl bodů)', s: 3 }, { v: 'Od (bodů)', s: 3 }, { v: 'Známka', s: 3 }]];
    grades.forEach((g, i) => {
      S.push([{ v: g.min, s: 2 }, { f: `A${i + 2}*'Výsledky'!${ref(cTot, maxRow).replace(/(\D+)(\d+)/, '$$$1$$$2')}`, s: 4 }, isNaN(+g.g) ? g.g : +g.g]);
    });
    S.push([]);
    S.push(['Hranice upravte ve sloupci A (seřazené od nejnižší). Známky na listu Výsledky se přepočítají samy.']);
    const sheet2 = { name: 'Stupnice', rows: S, widths: [16, 11, 9] };

    const A = [[{ v: 'Žák', s: 3 }, { v: 'Skupina', s: 3 }, ...test.tasks.map((t) => ({ v: 'Úloha ' + t.label, s: 3 }))]];
    for (const g of (test.groups || ['A', 'B'])) {
      A.push([{ v: 'Klíč ' + g, s: 1 }, g, ...test.tasks.map((t) => ((t.key || {})[g] || ''))]);
    }
    A.push([]);
    rows.forEach((s) => A.push([s.name, s.group || '', ...s.answers.map((a) => a == null ? '' : a)]));
    const sheet3 = { name: 'Odpovědi', rows: A, widths: [28, 9, ...test.tasks.map(() => 10)], freeze: [1, 1] };
    return build([sheet1, sheet2, sheet3]);
  }

  const api = { build, resultsWorkbook };
  root.Xlsx = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
