/* Čtení odpovědních archů z fotografie: QR kódy, rohové značky, narovnání, měření políček.
   Čistý JavaScript bez DOM – běží ve workeru i v Node (testy). */
(function (root) {
  'use strict';
  const jsQR = root.jsQR || (typeof require !== 'undefined' ? (function () { const q = require('../vendor/jsQR.js'); return q.default || q; })() : null);
  const RES = 5; // px na mm v narovnaném obrazu

  // ---------- pomocné ----------
  function toGray(rgba, w, h) {
    const g = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
    return g;
  }

  function resizeRGBA(src, w, h, nw, nh) {
    if (nw === w && nh === h) return new Uint8ClampedArray(src);
    if (nw > w) { // zvětšení (bilineárně) – pomáhá jsQR u malých kódů
      const out = new Uint8ClampedArray(nw * nh * 4);
      const fx = w / nw, fy = h / nh;
      for (let y = 0; y < nh; y++) {
        const sy = Math.max(0, (y + 0.5) * fy - 0.5), y0 = Math.min(h - 2, Math.floor(sy)), ay = sy - y0;
        for (let x = 0; x < nw; x++) {
          const sx = Math.max(0, (x + 0.5) * fx - 0.5), x0 = Math.min(w - 2, Math.floor(sx)), ax = sx - x0;
          const k = (y0 * w + x0) * 4, o = (y * nw + x) * 4;
          for (let c = 0; c < 3; c++) {
            const a = src[k + c] + (src[k + 4 + c] - src[k + c]) * ax;
            const b = src[k + w * 4 + c] + (src[k + w * 4 + 4 + c] - src[k + w * 4 + c]) * ax;
            out[o + c] = a + (b - a) * ay;
          }
          out[o + 3] = 255;
        }
      }
      return out;
    }
    const out = new Uint8ClampedArray(nw * nh * 4);
    const fx = w / nw, fy = h / nh;
    for (let y = 0; y < nh; y++) {
      const y0 = Math.floor(y * fy), y1 = Math.max(y0 + 1, Math.min(h, Math.floor((y + 1) * fy)));
      for (let x = 0; x < nw; x++) {
        const x0 = Math.floor(x * fx), x1 = Math.max(x0 + 1, Math.min(w, Math.floor((x + 1) * fx)));
        let r = 0, g = 0, b = 0, n = 0;
        for (let yy = y0; yy < y1; yy += 1) {
          let k = (yy * w + x0) * 4;
          for (let xx = x0; xx < x1; xx += 1, k += 4) { r += src[k]; g += src[k + 1]; b += src[k + 2]; n++; }
        }
        const o = (y * nw + x) * 4;
        out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
      }
    }
    return out;
  }

  function whiteoutQuad(buf, w, h, pts, grow) {
    const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    const q = pts.map((p) => ({ x: cx + (p.x - cx) * grow, y: cy + (p.y - cy) * grow }));
    const minx = Math.max(0, Math.floor(Math.min(...q.map((p) => p.x)))), maxx = Math.min(w - 1, Math.ceil(Math.max(...q.map((p) => p.x))));
    const miny = Math.max(0, Math.floor(Math.min(...q.map((p) => p.y)))), maxy = Math.min(h - 1, Math.ceil(Math.max(...q.map((p) => p.y))));
    // konvexní čtyřúhelník v pořadí TL, TR, BR, BL
    const inside = (x, y) => {
      let sign = 0;
      for (let i = 0; i < 4; i++) {
        const a = q[i], b = q[(i + 1) % 4];
        const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
        if (c !== 0) { const s = c > 0 ? 1 : -1; if (sign && s !== sign) return false; sign = s; }
      }
      return true;
    };
    for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
      if (inside(x, y)) { const k = (y * w + x) * 4; buf[k] = buf[k + 1] = buf[k + 2] = 255; }
    }
  }

  // Najde všechny QR kódy. Fotka se prochází po dlaždicích (jsQR umí v jednom obrázku jen jeden kód),
  // v každé dlaždici se nalezený kód zabělí a hledá se znovu.
  function findQRs(rgba, w, h, opt) {
    opt = opt || {};
    const levels = opt.levels || [1];
    const maxDim = opt.maxDim || 1000;
    const found = [];
    const known = (data, cx, cy) => found.some((f) => f.data === data);
    for (const n of levels) {
      const tw = n === 1 ? w : Math.round(2 * w / (n + 1)), th = n === 1 ? h : Math.round(2 * h / (n + 1));
      for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) {
        const ox = n === 1 ? 0 : Math.round(tx * (w - tw) / (n - 1)), oy = n === 1 ? 0 : Math.round(ty * (h - th) / (n - 1));
        const sc = Math.min(opt.upscale || 1, maxDim / Math.max(tw, th));
        const sw = Math.round(tw * sc), sh = Math.round(th * sc);
        const buf = cropResize(rgba, w, h, ox, oy, tw, th, sw, sh);
        const toTile = (p) => ({ x: (p.x - ox) * sc, y: (p.y - oy) * sc });
        for (const f of found) whiteoutQuad(buf, sw, sh, f.quad.map(toTile), 1.4);
        for (let k = 0; k < 6; k++) {
          let code = null;
          try { code = jsQR(buf, sw, sh, { inversionAttempts: 'dontInvert' }); } catch (e) { code = null; }
          if (!code) break;
          const L = code.location;
          const S = (p) => ({ x: p.x / sc + ox, y: p.y / sc + oy });
          const quad = [L.topLeftCorner, L.topRightCorner, L.bottomRightCorner, L.bottomLeftCorner].map(S);
          if (!known(code.data)) {
            found.push({
              data: code.data, bytes: code.binaryData, quad, version: code.version,
              finders: [L.topLeftFinderPattern, L.topRightFinderPattern, L.bottomLeftFinderPattern].map(S),
            });
          }
          whiteoutQuad(buf, sw, sh, [L.topLeftCorner, L.topRightCorner, L.bottomRightCorner, L.bottomLeftCorner], 1.4);
        }
      }
      if (opt.expect && found.length >= opt.expect) break;
    }
    return found;
  }

  function cropResize(src, w, h, ox, oy, tw, th, nw, nh) {
    if (ox === 0 && oy === 0 && tw === w && th === h) return resizeRGBA(src, w, h, nw, nh);
    const c = new Uint8ClampedArray(tw * th * 4);
    for (let y = 0; y < th; y++) c.set(src.subarray(((y + oy) * w + ox) * 4, ((y + oy) * w + ox + tw) * 4), y * tw * 4);
    return resizeRGBA(c, tw, th, nw, nh);
  }

  // ---------- geometrie ----------
  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      if (Math.abs(A[i][i]) < 1e-12) return null;
      for (let r = i + 1; r < n; r++) {
        const f = A[r][i] / A[i][i];
        for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    const x = new Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let s = b[i];
      for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c];
      x[i] = s / A[i][i];
    }
    return x;
  }
  function normT(pts) {
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const d = pts.reduce((a, p) => a + Math.hypot(p[0] - cx, p[1] - cy), 0) / pts.length || 1;
    const s = Math.SQRT2 / d;
    return [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1];
  }
  const mul = (A, B) => {
    const C = new Array(9).fill(0);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j];
    return C;
  };
  const inv3 = (m) => {
    const [a, b, c, d, e, f, g, h, i] = m;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
  };
  const apply = (H, x, y) => { const z = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / z, (H[3] * x + H[4] * y + H[5]) / z]; };
  const applyPts = (T, pts) => pts.map((p) => apply(T, p[0], p[1]));

  function fitHomography(src, dst) {
    if (src.length < 4) return null;
    const Ts = normT(src), Td = normT(dst);
    const s = applyPts(Ts, src), d = applyPts(Td, dst);
    const A = Array.from({ length: 8 }, () => new Array(8).fill(0)), b = new Array(8).fill(0);
    const addRow = (row, v) => { for (let i = 0; i < 8; i++) { b[i] += row[i] * v; for (let j = 0; j < 8; j++) A[i][j] += row[i] * row[j]; } };
    for (let i = 0; i < s.length; i++) {
      const [x, y] = s[i], [u, v] = d[i];
      addRow([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
      addRow([0, 0, 0, x, y, 1, -v * x, -v * y], v);
    }
    const h = solve(A, b);
    if (!h) return null;
    const Hn = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
    return mul(inv3(Td), mul(Hn, Ts));
  }
  function fitAffine(src, dst) {
    const A = Array.from({ length: 3 }, () => new Array(3).fill(0));
    const bx = [0, 0, 0], by = [0, 0, 0];
    for (let i = 0; i < src.length; i++) {
      const r = [src[i][0], src[i][1], 1];
      for (let a = 0; a < 3; a++) { bx[a] += r[a] * dst[i][0]; by[a] += r[a] * dst[i][1]; for (let c = 0; c < 3; c++) A[a][c] += r[a] * r[c]; }
    }
    const px = solve(A.map((r) => r.slice()), bx.slice()), py = solve(A.map((r) => r.slice()), by.slice());
    if (!px || !py) return null;
    return [px[0], px[1], px[2], py[0], py[1], py[2], 0, 0, 1];
  }
  function localScale(H, x, y) {
    const [a, b] = apply(H, x, y), [c, d] = apply(H, x + 1, y), [e, f] = apply(H, x, y + 1);
    return Math.sqrt(Math.abs((c - a) * (f - b) - (d - b) * (e - a)));
  }

  // ---------- rohové značky ----------
  function findMarker(gray, w, h, px, py, s, R, markMM) {
    const x0 = Math.max(0, Math.floor(px - R)), x1 = Math.min(w - 1, Math.ceil(px + R));
    const y0 = Math.max(0, Math.floor(py - R)), y1 = Math.min(h - 1, Math.ceil(py + R));
    const ww = x1 - x0 + 1, hh = y1 - y0 + 1;
    if (ww < 8 || hh < 8) return null;
    const hist = new Uint32Array(256);
    for (let y = y0; y <= y1; y++) { let k = y * w + x0; for (let x = x0; x <= x1; x++, k++) hist[gray[k]]++; }
    const N = ww * hh;
    const pct = (p) => { let acc = 0; const t = N * p; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= t) return i; } return 255; };
    const dark = pct(0.01), paper = pct(0.85);
    if (paper - dark < 35) return null;
    const thr = (dark + paper) / 2;
    const bin = new Uint8Array(N);
    for (let y = 0; y < hh; y++) { let k = (y + y0) * w + x0, o = y * ww; for (let x = 0; x < ww; x++, k++, o++) bin[o] = gray[k] < thr ? 1 : 0; }
    // spojité oblasti (union-find)
    const lab = new Int32Array(N); const parent = [0];
    const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) {
      const o = y * ww + x; if (!bin[o]) continue;
      const l = x > 0 ? lab[o - 1] : 0, u = y > 0 ? lab[o - ww] : 0;
      if (!l && !u) { parent.push(parent.length); lab[o] = parent.length - 1; }
      else if (l && u) { const a = find(l), b = find(u); lab[o] = Math.min(a, b); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); }
      else lab[o] = l || u;
    }
    const st = new Map();
    for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) {
      const o = y * ww + x; if (!lab[o]) continue;
      const r = find(lab[o]);
      let c = st.get(r);
      if (!c) { c = { n: 0, sx: 0, sy: 0, minx: x, maxx: x, miny: y, maxy: y }; st.set(r, c); }
      c.n++; c.sx += x; c.sy += y;
      if (x < c.minx) c.minx = x; if (x > c.maxx) c.maxx = x; if (y < c.miny) c.miny = y; if (y > c.maxy) c.maxy = y;
    }
    const side = markMM * s, exp = side * side;
    let best = null;
    for (const c of st.values()) {
      const bw = c.maxx - c.minx + 1, bh = c.maxy - c.miny + 1;
      if (c.n < exp * 0.35 || c.n > exp * 2.6) continue;
      if (bw < side * 0.55 || bw > side * 1.7 || bh < side * 0.55 || bh > side * 1.7) continue;
      if (c.n / (bw * bh) < 0.62) continue;
      if (bw / bh < 0.55 || bw / bh > 1.8) continue;
      if (c.minx === 0 || c.miny === 0 || c.maxx === ww - 1 || c.maxy === hh - 1) continue;
      // okolí musí být převážně bílé
      const m = Math.round(Math.max(bw, bh) * 0.45);
      let ring = 0, rn = 0;
      for (let y = Math.max(0, c.miny - m); y <= Math.min(hh - 1, c.maxy + m); y++) {
        for (let x = Math.max(0, c.minx - m); x <= Math.min(ww - 1, c.maxx + m); x++) {
          if (x >= c.minx && x <= c.maxx && y >= c.miny && y <= c.maxy) continue;
          rn++; if (bin[y * ww + x]) ring++;
        }
      }
      if (rn && ring / rn > 0.12) continue;
      const cx = x0 + c.sx / c.n, cy = y0 + c.sy / c.n;
      const d = Math.hypot(cx - px, cy - py);
      if (!best || d < best.d) best = { x: cx, y: cy, d, size: Math.sqrt(c.n) };
    }
    return best;
  }

  // ---------- analýza jednoho archu ----------
  function locatePage(gray, w, h, qr, page) {
    const n = 4 * (qr.version || 1) + 17;
    const m = page.qr.s / n;
    const qx = page.qr.x, qy = page.qr.y, Q = page.qr.s;
    const src = [[qx, qy], [qx + Q, qy], [qx, qy + Q], [qx + 3.5 * m, qy + 3.5 * m], [qx + Q - 3.5 * m, qy + 3.5 * m], [qx + 3.5 * m, qy + Q - 3.5 * m]];
    const dst = [qr.quad[0], qr.quad[1], qr.quad[3], qr.finders[0], qr.finders[1], qr.finders[2]].map((p) => [p.x, p.y]);
    let H = fitAffine(src, dst);
    if (!H) return { error: 'qr' };
    const qc = [qx + Q / 2, qy + Q / 2];
    const byId = Object.fromEntries(page.markers.map((mk) => [mk.id, mk]));
    const order = ['TR', 'TL', 'MR', 'ML', 'BR', 'BL'];
    const found = {};
    const mSrc = [], mDst = [];
    const refit = () => {
      const allS = src.concat(mSrc), allD = dst.concat(mDst);
      const spread = mSrc.some((p) => p[1] > page.h * 0.35);
      if (mSrc.length >= 4 && spread) H = fitHomography(mSrc, mDst) || H;
      else if (mSrc.length >= 3 && spread) H = fitHomography(allS, allD) || fitAffine(allS, allD) || H;
      else H = fitAffine(allS, allD) || H;
    };
    for (let pass = 0; pass < 2; pass++) {
      for (const id of order) {
        if (found[id]) continue;
        const mk = byId[id];
        const [px, py] = apply(H, mk.x, mk.y);
        const s = localScale(H, mk.x, mk.y);
        if (!(s > 0.3)) continue;
        const dmm = Math.hypot(mk.x - qc[0], mk.y - qc[1]);
        const good = mSrc.length >= 4 && mSrc.some((p) => p[1] > page.h * 0.35);
        const R = s * (good ? 8 : 6 + 0.16 * dmm);
        const r = findMarker(gray, w, h, px, py, s, R, page.mark);
        if (root.VDEBUG) console.log('marker', id, 'pred', px.toFixed(0), py.toFixed(0), 's', s.toFixed(2), 'R', R.toFixed(0), '->', r && r.x.toFixed(0), r && r.y.toFixed(0));
        if (r) { found[id] = r; mSrc.push([mk.x, mk.y]); mDst.push([r.x, r.y]); refit(); }
      }
      if (Object.keys(found).length === 6) break;
    }
    const ids = Object.keys(found);
    const hasTop = ids.some((i) => i[0] === 'T'), hasBot = ids.some((i) => i[0] === 'B');
    if (ids.length < 4 || !hasTop || !hasBot || !(ids.includes('TL') || ids.includes('BL') || ids.includes('ML')) || !(ids.includes('TR') || ids.includes('BR') || ids.includes('MR'))) {
      return { error: 'markers', found: ids };
    }
    const Hall = fitHomography(mSrc, mDst);
    if (!Hall) return { error: 'markers', found: ids };
    // kontrola: zbytkové chyby
    let maxErr = 0;
    for (let i = 0; i < mSrc.length; i++) {
      const [u, v] = apply(Hall, mSrc[i][0], mSrc[i][1]);
      maxErr = Math.max(maxErr, Math.hypot(u - mDst[i][0], v - mDst[i][1]) / localScale(Hall, mSrc[i][0], mSrc[i][1]));
    }
    let Htop = Hall, Hbot = Hall;
    const P = (id) => [byId[id].x, byId[id].y], D = (id) => [found[id].x, found[id].y];
    if (ids.length === 6) {
      Htop = fitHomography(['TL', 'TR', 'ML', 'MR'].map(P), ['TL', 'TR', 'ML', 'MR'].map(D)) || Hall;
      Hbot = fitHomography(['ML', 'MR', 'BL', 'BR'].map(P), ['ML', 'MR', 'BL', 'BR'].map(D)) || Hall;
    } else if (maxErr > 2.5) {
      return { error: 'geometry', found: ids };
    }
    // QR musí sedět s geometrií
    const [qu, qv] = apply(Htop, qx, qy);
    const qerr = Math.hypot(qu - qr.quad[0].x, qv - qr.quad[0].y) / localScale(Htop, qx, qy);
    if (qerr > 4) return { error: 'geometry', found: ids };
    const quad = [[0, 0], [page.w, 0], [page.w, page.h], [0, page.h]].map(([x, y]) => apply(y > page.h / 2 ? Hbot : Htop, x, y));
    return { Htop, Hbot, found: ids, maxErr, quad, scale: localScale(Hall, page.w / 2, page.h / 2) };
  }

  function rectify(gray, w, h, geo, page) {
    const W = Math.round(page.w * RES), Hh = Math.round(page.h * RES);
    const out = new Uint8Array(W * Hh);
    const mask = new Uint8Array(W * Hh); // 1 = mimo fotku
    const mid = Hh / 2;
    for (let v = 0; v < Hh; v++) {
      const H = v < mid ? geo.Htop : geo.Hbot;
      const ym = (v + 0.5) / RES;
      const x0m = 0.5 / RES, dxm = 1 / RES;
      let X = H[0] * x0m + H[1] * ym + H[2], Y = H[3] * x0m + H[4] * ym + H[5], Z = H[6] * x0m + H[7] * ym + H[8];
      const dX = H[0] * dxm, dY = H[3] * dxm, dZ = H[6] * dxm;
      let o = v * W;
      for (let u = 0; u < W; u++, o++) {
        const sx = X / Z - 0.5, sy = Y / Z - 0.5;
        X += dX; Y += dY; Z += dZ;
        const ix = Math.floor(sx), iy = Math.floor(sy);
        if (ix < 0 || iy < 0 || ix >= w - 1 || iy >= h - 1) { out[o] = 255; mask[o] = 1; continue; }
        const fx = sx - ix, fy = sy - iy, k = iy * w + ix;
        const a = gray[k] + (gray[k + 1] - gray[k]) * fx;
        const b = gray[k + w] + (gray[k + w + 1] - gray[k + w]) * fx;
        out[o] = a + (b - a) * fy;
      }
    }
    return { img: out, mask, W, H: Hh };
  }

  // vyrovnání osvětlení: odhad barvy papíru po blocích
  function normalize(img, W, H, mask) {
    const bs = 40, nbx = Math.ceil(W / bs), nby = Math.ceil(H / bs);
    const bg = new Float32Array(nbx * nby);
    const hist = new Uint32Array(256);
    for (let by = 0; by < nby; by++) for (let bx = 0; bx < nbx; bx++) {
      hist.fill(0); let n = 0;
      for (let y = by * bs; y < Math.min(H, (by + 1) * bs); y += 2) for (let x = bx * bs; x < Math.min(W, (bx + 1) * bs); x += 2) { if (mask && mask[y * W + x]) continue; hist[img[y * W + x]]++; n++; }
      let acc = 0, t = n * 0.9, v = 255;
      for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= t) { v = i; break; } }
      bg[by * nbx + bx] = n ? v : 0;
    }
    const dil = new Float32Array(bg.length), sm = new Float32Array(bg.length);
    for (let by = 0; by < nby; by++) for (let bx = 0; bx < nbx; bx++) {
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = by + dy, xx = bx + dx; if (yy < 0 || xx < 0 || yy >= nby || xx >= nbx) continue;
        m = Math.max(m, bg[yy * nbx + xx]);
      }
      dil[by * nbx + bx] = m;
    }
    for (let by = 0; by < nby; by++) for (let bx = 0; bx < nbx; bx++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = by + dy, xx = bx + dx; if (yy < 0 || xx < 0 || yy >= nby || xx >= nbx) continue;
        s += dil[yy * nbx + xx]; n++;
      }
      sm[by * nbx + bx] = Math.max(30, s / n);
    }
    const out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      const gy = Math.min(nby - 1.001, Math.max(0, (y + 0.5) / bs - 0.5)), iy = Math.floor(gy), fy = gy - iy, iy2 = Math.min(nby - 1, iy + 1);
      for (let x = 0; x < W; x++) {
        const gx = Math.min(nbx - 1.001, Math.max(0, (x + 0.5) / bs - 0.5)), ix = Math.floor(gx), fx = gx - ix, ix2 = Math.min(nbx - 1, ix + 1);
        const a = sm[iy * nbx + ix] + (sm[iy * nbx + ix2] - sm[iy * nbx + ix]) * fx;
        const b = sm[iy2 * nbx + ix] + (sm[iy2 * nbx + ix2] - sm[iy2 * nbx + ix]) * fx;
        const v = img[y * W + x] * 255 / (a + (b - a) * fy);
        out[y * W + x] = v > 255 ? 255 : v;
      }
    }
    return out;
  }

  function inkLevel(img, W, page) {
    const vals = [];
    for (const m of page.markers) {
      const r = page.mark * 0.3 * RES;
      for (let y = Math.round(m.y * RES - r); y < m.y * RES + r; y += 2) for (let x = Math.round(m.x * RES - r); x < m.x * RES + r; x += 2) vals.push(img[y * W + x]);
    }
    vals.sort((a, b) => a - b);
    return Math.min(140, vals[vals.length >> 1] || 40);
  }

  function measureBoxes(img, W, H, boxes, ink) {
    const span = 255 - ink;
    const dk = new Float32Array(256);
    for (let i = 0; i < 256; i++) dk[i] = Math.max(0, Math.min(1, (255 - i) / span));
    const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? 0 : dk[img[y * W + x]];
    const geo = boxes.map((b) => {
      const half = b.s / 2 * RES, cx = (b.x + b.s / 2) * RES, cy = (b.y + b.s / 2) * RES;
      const per = [];
      const n = Math.round(2 * half);
      for (let i = 0; i <= n; i++) { const t = -half + i; per.push([t, -half], [t, half], [-half, t], [half, t]); }
      const score = (dx, dy) => { let s = 0; for (const [px, py] of per) s += at(Math.round(cx + dx + px - 0.5), Math.round(cy + dy + py - 0.5)); return s; };
      return { half, cx, cy, score };
    });
    // 1) hrubé doladění každého políčka
    const lim = Math.round(1.4 * RES);
    const coarse = geo.map((g) => {
      let best = -1, bdx = 0, bdy = 0;
      for (let dy = -lim; dy <= lim; dy++) for (let dx = -lim; dx <= lim; dx++) {
        const s = g.score(dx, dy) - 0.02 * (dx * dx + dy * dy); if (s > best) { best = s; bdx = dx; bdy = dy; }
      }
      return [bdx, bdy];
    });
    // 2) políčka jedné úlohy mají téměř stejný posun → medián, pak jen malá korekce
    const groups = new Map();
    boxes.forEach((b, i) => { const k = b.task || 'g'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
    const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
    const out = new Array(boxes.length);
    for (const idx of groups.values()) {
      const gm = idx.length >= 3 ? [med(idx.map((i) => coarse[i][0])), med(idx.map((i) => coarse[i][1]))] : null;
      for (const i of idx) {
        const [mdx, mdy] = gm || coarse[i];
        const g = geo[i];
        let best = -1, bdx = mdx, bdy = mdy;
        for (let dy = mdy - 2; dy <= mdy + 2; dy++) for (let dx = mdx - 2; dx <= mdx + 2; dx++) {
          const s = g.score(dx, dy) - 0.15 * ((dx - mdx) ** 2 + (dy - mdy) ** 2); if (s > best) { best = s; bdx = dx; bdy = dy; }
        }
        const inset = 1.0 * RES;
        const xa = Math.round(g.cx + bdx - g.half + inset), xb = Math.round(g.cx + bdx + g.half - inset);
        const ya = Math.round(g.cy + bdy - g.half + inset), yb = Math.round(g.cy + bdy + g.half - inset);
        let dark = 0, tot = 0;
        for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) {
          tot++;
          if (x >= 0 && y >= 0 && x < W && y < H) { const d = dk[img[y * W + x]]; if (d > 0.12) dark += Math.min(1, d * 1.25); }
        }
        out[i] = Math.round(1000 * dark / Math.max(1, tot)) / 1000;
      }
    }
    return out;
  }

  function analyzeSheet(gray, w, h, qr, page) {
    const geo = locatePage(gray, w, h, qr, page);
    if (geo.error) return geo;
    const rect = rectify(gray, w, h, geo, page);
    for (const b of page.boxes.concat(page.groupBoxes || [])) {
      const k = Math.round((b.y + b.s / 2) * RES) * rect.W + Math.round((b.x + b.s / 2) * RES);
      if (rect.mask[k]) return { error: 'cut', found: geo.found };
    }
    const img = normalize(rect.img, rect.W, rect.H, rect.mask);
    const ink = inkLevel(img, rect.W, page);
    const fills = measureBoxes(img, rect.W, rect.H, page.boxes, ink);
    const groupFills = measureBoxes(img, rect.W, rect.H, page.groupBoxes || [], ink);
    return { ok: true, fills, groupFills, img, W: rect.W, H: rect.H, quad: geo.quad, found: geo.found, scale: geo.scale, ink };
  }

  const api = { RES, toGray, findQRs, analyzeSheet, locatePage, fitHomography, apply, resizeRGBA };
  root.Vision = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
