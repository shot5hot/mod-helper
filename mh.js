// Mod Helper — распознавание окна оружия по скриншоту (перенос с Python 2.0.2 на JavaScript).
// Только прочность и шаги мода, без разбора слома. Всё считается в браузере.
// img = {w, h, d}: d — RGBA, как у ImageData.
(function (root) {
  "use strict";
  const NAMES = ["Кучность", "Темп огня", "Пробитие", "Прочность", "Отдача", "Качание", "Отказ от сост.", "Отказ от загрязн."];
  const SHORT = ["Кучн.", "Темп", "Проб.", "Прочн.", "Отдача", "Качание", "Отказ сост.", "Отказ загр."];
  const PARAMS = [0, 1, 2, 4, 5, 6, 7];
  const DCELLS = 140;

  // округление как в Python: половинки — к чётному
  function pyRound(x) {
    const f = Math.floor(x), d = x - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return f % 2 === 0 ? f : f + 1;
  }
  const px = (img, x, y) => { const i = (y * img.w + x) * 4; return [img.d[i], img.d[i + 1], img.d[i + 2]]; };

  // ---------- полоска прочности ----------
  const GREEN = [56, 90, 67], GREY = [103, 103, 103], TRACK = [53, 53, 53], WHITE = [255, 255, 255], GAP = [21, 21, 21];
  const TOL = 8, PX_FILL = 1.0, PX_MARK = 0.6;
  const near = (c, r, t) => Math.abs(c[0] - r[0]) <= t && Math.abs(c[1] - r[1]) <= t && Math.abs(c[2] - r[2]) <= t;
  const adjust = (ref, g) => g === 1 ? ref : ref.map(v => pyRound(255 * Math.pow(v / 255, g)));
  const palCache = new Map();
  function palette(g) {
    let p = palCache.get(g);
    if (!p) {
      p = [["G", adjust(GREEN, g), TOL], ["R", adjust(GREY, g), TOL], ["T", adjust(TRACK, g), 2],
           ["W", WHITE, TOL], ["K", adjust(GAP, g), 1]];
      palCache.set(g, p);
    }
    return p;
  }
  function classify(c, g) {
    for (const [n, r, t] of palette(g)) if (near(c, r, t)) return n;
    return null;
  }
  const spread = c => Math.max(...c) - Math.min(...c);
  function markerGamma(left, right, ...outer) {
    if (spread(left) > 3 || spread(right) > 3) return null;
    if (Math.abs(left[0] - right[0]) > 2) return null;
    const level = (left[0] + right[0]) / 2;
    if (!(level >= 5 && level <= 65)) return null;
    const gg = Math.log(level / 255) / Math.log(GAP[0] / 255);
    if (!(gg >= 0.55 && gg <= 1.65)) return null;
    const gs = [gg, gg];
    for (const c of outer) {
      if (spread(c) > 3 || !(c[0] >= 5 && c[0] <= 180)) continue;
      const cand = [TRACK, GREY].map(r => Math.log(c[0] / 255) / Math.log(r[0] / 255));
      const g = cand.reduce((a, b) => Math.abs(b - gg) < Math.abs(a - gg) ? b : a);
      if (g >= 0.55 && g <= 1.65 && Math.abs(g - gg) <= 0.12) gs.push(g);
    }
    return Math.round(gs.reduce((a, b) => a + b, 0) / gs.length * 1000) / 1000;
  }

  function analyzeRow(row, xw) {
    const n = row.length;
    if (!(xw > 0 && xw < n - 1 && row[xw] === "W" && row[xw - 1] === "K" && row[xw + 1] === "K")) return null;
    const ok = i => { const c = row[i]; return c === "G" || c === "R" || c === "T" || c === "W" || (c === "K" && Math.abs(i - xw) === 1); };
    let s = xw, e = xw;
    while (s - 1 >= 0 && ok(s - 1)) s--;
    while (e + 1 < n && ok(e + 1)) e++;
    if (row[e] === "K" && e - 1 === xw) e = xw;
    const width = e - s + 1;
    if (width < 100) return null;
    const seg = row.slice(s, e + 1);
    if (!["G", "T", "R"].includes(seg[0]) || seg.filter(c => c === "W").length !== 1) return null;
    const wOff = xw - s;
    const greenEnd = seg.lastIndexOf("G"), greyEnd = seg.lastIndexOf("R");
    const reaches = end => end === wOff - 2;
    const maxV = wOff === width - 1 ? 100 : (wOff + 0.5) / width * 100;
    const fill = end => end < 0 ? 0 : reaches(end) ? maxV : (end + 1) / width * 100;
    const cur = fill(greenEnd);
    let avail = cur, hasGrey = false;
    if (greyEnd >= 0) { avail = fill(greyEnd); hasGrey = !reaches(greenEnd); }
    return {
      x0: s, x1: e, width, x_max: xw, px_cur: cur, px_avail: avail, px_max: maxV,
      has_grey: hasGrey, avail_at_mark: avail === maxV,
      e_fill: PX_FILL / width * 100, e_mark: PX_MARK / width * 100,
    };
  }

  function findBars(img) {
    const { w: W, h: H } = img;
    const found = [];
    for (let y = 0; y < H; y++) {
      const rows = new Map();
      for (let x = 1; x < W - 1; x++) {
        const i = (y * W + x) * 4;
        if (Math.min(img.d[i], img.d[i + 1], img.d[i + 2]) < 255 - TOL) continue;
        if (!(x >= 2 && x < W - 2)) continue;
        const g = markerGamma(px(img, x - 1, y), px(img, x + 1, y), px(img, x - 2, y), px(img, x + 2, y));
        if (g === null) continue;
        if (!["G", "R", "T"].includes(classify(px(img, x - 2, y), g))) continue;
        if (!rows.has(g)) {
          const r = new Array(W);
          for (let k = 0; k < W; k++) r[k] = classify(px(img, k, y), g);
          rows.set(g, r);
        }
        const r = analyzeRow(rows.get(g), x);
        if (r) { r.y = y; r.gamma = g; found.push(r); }
      }
    }
    const bars = [];
    for (const r of found) {
      const b = bars.find(b => b.x0 === r.x0 && b.x_max === r.x_max && r.y - b.y1 <= 2);
      if (b) { b.y1 = r.y; b.rows.push(r); }
      else bars.push({ x0: r.x0, x_max: r.x_max, y0: r.y, y1: r.y, rows: [r] });
    }
    const out = bars.map(b => Object.assign({}, b.rows[Math.floor(b.rows.length / 2)], { y0: b.y0, y1: b.y1 }));
    out.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    return out;
  }

  // текущая / доступная / максимум прочности
  function compute(bar, repairs, loss, curText) {
    const r = {};
    if (curText != null) {
      const lo = curText - 0.05, hi = Math.min(100, curText + 0.05);
      r.cur = (lo + hi) / 2; r.e_cur = (hi - lo) / 2; r.cur_text = curText;
    } else { r.cur = bar.px_cur; r.e_cur = bar.e_fill; }
    let avail, eAvail;
    if (bar.has_grey) { avail = bar.px_avail; eAvail = bar.e_fill; } else { avail = r.cur; eAvail = r.e_cur; }
    if (bar.avail_at_mark) { avail = null; eAvail = null; }
    const est = [[bar.px_max, bar.e_mark]];
    if (loss && repairs > 0 && avail !== null) {
      est.push([avail + repairs * loss, Math.hypot(eAvail, repairs * 0.0005)]);
    } else if (bar.avail_at_mark && curText != null && !bar.has_grey) {
      est.push([r.cur, r.e_cur || 0.01]);
    }
    const wt = e => 1 / Math.max(e, 1e-3) ** 2;
    const ws = est.reduce((a, [, e]) => a + wt(e), 0);
    r.max = Math.min(est.reduce((a, [v, e]) => a + v * wt(e), 0) / ws, 100);
    r.e_max = Math.sqrt(1 / ws);
    if (avail === null) { r.avail = r.max; r.e_avail = r.e_max; } else { r.avail = avail; r.e_avail = eAvail; }
    r.mod_loss = Math.max(0, 100 - r.max);
    r.repair_loss = loss && repairs > 0 ? repairs * loss : Math.max(0, r.max - r.avail);
    r.wear = Math.max(0, r.avail - r.cur);
    return r;
  }

  // ---------- строки параметров ----------
  const C_BASE = [56, 90, 67], C_BONUS = [76, 177, 118], C_TRACK = [53, 53, 53], C_GREY = [103, 103, 103];
  function cls(c, g) {
    if (near(c, adjust(C_BASE, g), 8)) return "G";
    if (near(c, adjust(C_BONUS, g), 14)) return "B";
    if (near(c, adjust(C_TRACK, g), 2)) return "T";
    if (near(c, adjust(C_GREY, g), 6)) return "R";
    if (c[0] >= 240 && c[1] >= 240 && c[2] >= 240) return "W";
    if (c[0] > c[1] + 40 && c[0] > c[2] + 40) return "N";
    return null;
  }
  function readRows(img, bar) {
    const H = img.h, x0 = bar.x0, x1 = bar.x1, width = x1 - x0 + 1, g = bar.gamma ?? 1;
    const at = (x, y) => cls(px(img, x, y), g);
    const BAR = ["G", "B", "T", "N", "R", "W"];
    const out = [];
    let y = Math.max(0, bar.y0 - 160);
    const yend = Math.min(H - 1, bar.y1 + 260);
    while (y <= yend) {
      const c0 = at(x0, y);
      if (["G", "B", "T", "N"].includes(c0) && !["G", "B", "T"].includes(at(Math.max(0, x0 - 2), y))) {
        const ys = y;
        while (y + 1 <= yend && at(x0, y + 1) === c0) y++;
        if (y - ys >= 2 && !(ys <= bar.y1 && y >= bar.y0)) {
          const ym = Math.floor((ys + y) / 2);
          const seg = [];
          for (let x = x0; x <= x1; x++) { const c = at(x, ym); if (!BAR.includes(c)) break; seg.push(c); }
          if (seg.length >= width * 0.4 && (seg.includes("G") || seg.includes("B"))) {
            const cnt = k => seg.filter(c => c === k).length;
            const partial = seg.length < width * 0.97;
            if (!partial || seg[seg.length - 1] === "T")
              out.push({ y: ym, G: cnt("G"), B: cnt("B"), N: cnt("N"), T: cnt("T"), width, partial });
          }
        }
      }
      y++;
    }
    const above = out.filter(r => r.y < bar.y0).sort((a, b) => b.y - a.y).slice(0, 3);
    const below = out.filter(r => r.y > bar.y1).sort((a, b) => a.y - b.y).slice(0, 4);
    const res = {};
    above.forEach((r, i) => res[[2, 1, 0][i]] = r);
    below.forEach((r, i) => res[[4, 5, 6, 7][i]] = r);
    return res;
  }
  const cellsFor = (p, tc) => ({ 0: 60, 1: tc, 2: 40, 4: 40, 5: 40, 6: 40, 7: 40 })[p];
  function observe(rows) {
    const obs = {};
    for (const [p, r] of Object.entries(rows)) {
      let best = null;
      for (const tc of (+p === 1 ? [48, 120] : [48])) {
        const cells = cellsFor(+p, tc), cw = r.width / cells;
        const g = r.G / cw, b = r.B / cw, n = r.N / cw;
        const err = Math.abs(g - pyRound(g)) + Math.abs(b - pyRound(b)) + Math.abs(n - pyRound(n));
        if (!best || err < best.err) best = { err, base: pyRound(g), bonus: pyRound(b), neg: pyRound(n), cells };
      }
      obs[p] = best;
    }
    return obs;
  }
  function identify(obs) {
    const scored = [];
    for (const W of MH_DB) {
      let score = 0, bad = false;
      for (const [ps, o] of Object.entries(obs)) {
        const p = +ps, bc = W.basecells[p];
        if (p === 1 && o.cells !== W.cells[1]) { bad = true; break; }
        if (o.bonus > 0 || o.neg === 0) {
          if (o.base === bc) score += 2;
          else if (o.base < bc && o.bonus === 0) score += 1;
          else { bad = true; break; }
        }
        if (o.bonus > W.max[p]) { bad = true; break; }
      }
      if (!bad) scored.push([score, W.name]);
    }
    scored.sort((a, b) => b[0] - a[0]);   // устойчивая сортировка, как в Python
    return scored;
  }
  const stepPct = (W, p) => 100 / W.cells[p];
  function netLevels(W, obs, digits) {
    const T = new Array(8).fill(null), notes = [];
    for (const p of PARAMS) {
      const o = obs[p];
      if (!o) continue;
      if (o.bonus > 0) T[p] = o.bonus;
      else if (o.neg > 0) T[p] = -o.neg;
      else T[p] = o.base < W.basecells[p] ? o.base - W.basecells[p] : 0;
    }
    for (const [ps, v] of Object.entries(digits || {})) {   // уточнение по цифрам
      const p = +ps;
      if (v == null || !PARAMS.includes(p) || T[p] === null) continue;
      const lv = pyRound(v / stepPct(W, p));
      if (Math.abs(lv * stepPct(W, p) - v) <= 0.11 && lv !== T[p] && T[p] >= 0) {
        notes.push(`${SHORT[p]}: по полоске ${T[p]} ш., по цифре ${lv} ш. — взял цифру`);
        T[p] = lv;
      }
    }
    return { T, notes };
  }

  // ---------- цифры (шрифт игры) ----------
  const GW = 10;
  let TPL = null;
  function flat(bm, off) {
    const a = new Int8Array(bm.length * GW);
    bm.forEach((r, y) => r.forEach((v, x) => { if (x + off >= 0 && x + off < GW) a[y * GW + x + off] = v; }));
    return a;
  }
  function templates() {
    if (!TPL) {
      TPL = [];
      for (const [ch, lst] of Object.entries(MH_GLYPHS))
        for (const t of lst) TPL.push([ch, t.length, [flat(t, 0), flat(t, 1)]]);
    }
    return TPL;
  }
  const gray = (img, x, y) => {
    if (x < 0 || y < 0 || x >= img.w || y >= img.h) return 0;
    const i = (y * img.w + x) * 4;
    return (img.d[i] * 19595 + img.d[i + 1] * 38470 + img.d[i + 2] * 7471 + 0x8000) >> 16;
  };
  function cut(img, xr, yc, half = 8) {
    const xa = Math.max(0, xr - 70), w = xr - xa, h = 2 * half;
    if (w <= 0) return [];
    const g = (x, y) => gray(img, xa + x, yc - half + y);
    let mx = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mx = Math.max(mx, g(x, y));
    mx = mx || 1;
    const th = Math.max(60, mx * 0.45);
    const rows = [];
    for (let y = 0; y < h; y++) { let c = 0; for (let x = 0; x < w; x++) if (g(x, y) > th) c++; if (c < w * 0.6) rows.push(y); }
    const cols = [];
    for (let x = 0; x < w; x++) cols.push(rows.some(y => g(x, y) > th));
    cols.push(false);
    const segs = [];
    let s = null;
    cols.forEach((v, x) => { if (v && s === null) s = x; if (!v && s !== null) { segs.push([s, x]); s = null; } });
    const grp = [];
    for (let i = segs.length - 1; i >= 0; i--) {
      if (grp.length && grp[0][0] - segs[i][1] > 6) break;
      grp.unshift(segs[i]);
    }
    const ys = rows.filter(y => grp.some(([a, b]) => { for (let x = a; x < b; x++) if (g(x, y) > th) return true; return false; }));
    if (!ys.length) return [];
    const ya = Math.min(...ys), yb = Math.max(...ys) + 1;
    return grp.map(([a, b]) => {
      const bm = [];
      for (let y = ya; y < yb; y++) { const r = []; for (let x = a; x < b; x++) r.push(pyRound(g(x, y) / mx * 9)); bm.push(r); }
      return bm;
    });
  }
  function readValue(img, xr, yc, maxDist = 60) {
    let out = "";
    for (const bm of cut(img, xr, yc)) {
      const n = bm.length, va = [flat(bm, 0), flat(bm, 1)];
      let best = [1e9, null];
      for (const [ch, tn, vt] of templates()) {
        if (tn !== n) continue;
        for (const a of va) for (const b of vt) {
          let d = 0;
          for (let k = 0; k < a.length && d < best[0]; k++) d += Math.abs(a[k] - b[k]);
          if (d < best[0]) best = [d, ch];
        }
      }
      if (best[1] === null || best[0] > maxDist) return null;
      out += best[1];
    }
    if (!out.endsWith("%") || !/^\d+(\.\d+)?%$/.test(out)) return null;
    return parseFloat(out);
  }

  // ---------- всё вместе ----------
  function scan(img) {
    const bars = findBars(img);
    return bars.map(b => {
      let rows = {}, obs = null, dur = null, digits = {}, ids = [];
      try {
        rows = readRows(img, b);
        obs = observe(rows);
        dur = readValue(img, b.x0 - 3, Math.floor((b.y0 + b.y1) / 2));
        for (const [p, r] of Object.entries(rows)) digits[p] = readValue(img, b.x0 - 3, r.y);
        ids = identify(obs);
      } catch (e) { console.error(e); }
      return { bar: b, rows, obs, dur, digits, ids };
    });
  }
  const ABS_STEP = { 0: -0.6, 2: 5 };
  function absValue(W, p, lv) {
    if (p === 0) return Math.max(0, W.base[0] + ABS_STEP[0] * lv).toFixed(1) + " MOA";
    if (p === 1) return Math.round(W.base[1] + (W.tstep || 20) * lv) + " в/м";
    if (p === 2) return String(Math.round(W.base[2] + ABS_STEP[2] * lv));
    return "";
  }
  // разбор одного окна: прочность и шаги
  function result(win, name, repairs = 0, loss = null) {
    const W = MH_DB.find(w => w.name === name) || null;
    let cur = win.dur;
    if (cur != null && Math.abs(cur - win.bar.px_cur) > 1.5) cur = null;
    const d = compute(win.bar, repairs, loss, cur);
    // мод снимает прочность только целыми клетками (100/140 = 0.714%), как в программе (engine.measured_cells):
    // белая черта по пикселям врёт на ~0.2%, а округление до клетки даёт ровно то, что пишет станок
    const DC = (W && W.cells[3]) || DCELLS;
    const cells = pyRound(d.mod_loss * DC / 100);
    if (Math.abs(cells * 100 / DC - d.mod_loss) <= 0.36) {
      d.mod_cells = cells;
      d.mod_loss = cells * 100 / DC;
      d.max = 100 - d.mod_loss;
      if (win.bar.avail_at_mark) d.avail = d.max;
      d.avail = Math.min(d.avail, d.max);
      d.cur = Math.min(d.cur, d.avail);
      d.repair_loss = loss && repairs > 0 ? repairs * loss : Math.max(0, d.max - d.avail);
      d.wear = Math.max(0, d.avail - d.cur);
    }
    const out = { weapon: W ? W.name : null, durability: d, base: W ? W.base[3] : null, levels: null, notes: [] };
    if (W && win.obs) {
      const { T, notes } = netLevels(W, win.obs, win.digits);
      out.notes = notes;
      out.levels = PARAMS.map(p => ({
        p, name: NAMES[p], steps: T[p], max: W.max[p], cells: W.cells[p],
        pct: T[p] === null ? null : T[p] * stepPct(W, p),
        abs: T[p] === null ? "" : absValue(W, p, T[p]),
        absBase: absValue(W, p, 0),
      }));
    }
    return out;
  }

  root.MH = { scan, result, findBars, readRows, observe, identify, netLevels, readValue, compute, NAMES, SHORT, PARAMS, pyRound };
})(typeof window !== "undefined" ? window : globalThis);
