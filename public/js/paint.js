// Trying paint colours. Runs on the customer's own device: no AI, no limit, exact colours.
//
// findArea marks everything that belongs with the tapped points (a wall, a ceiling, a door).
// softEdge lines the mark up with the real edges in the photo.
// paintOver changes the colour and keeps the photo's own light, shadows and texture.

const lin = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const toSrgb = (() => { const t = new Uint8ClampedArray(4097); for (let i = 0; i <= 4096; i++) { const v = i / 4096; t[i] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); } return (v) => t[v <= 0 ? 0 : v >= 1 ? 4096 : (v * 4096 + 0.5) | 0]; })();
export const hexToRgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h).trim()); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };

// Lightness and two colour channels for each pixel, lightly smoothed so camera noise does not matter.
export function readColours(px, W, H) {
  const n = W * H, L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n), f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 0.13793);
  for (let k = 0; k < n; k++) {
    const r = lin[px[k * 4]], g = lin[px[k * 4 + 1]], b = lin[px[k * 4 + 2]];
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
    L[k] = 116 * y - 16; A[k] = 500 * (x - y); B[k] = 200 * (y - z);
  }
  return { W, H, L: blur(L, W, H, 1), A: blur(A, W, H, 2), B: blur(B, W, H, 2) };
}

function blur(s, W, H, R) {
  const t = new Float32Array(s.length), o = new Float32Array(s.length), d = 2 * R + 1;
  for (let y = 0; y < H; y++) { let v = 0; for (let q = -R; q <= R; q++) v += s[y * W + Math.min(W - 1, Math.max(0, q))]; for (let x = 0; x < W; x++) { t[y * W + x] = v / d; v += s[y * W + Math.min(W - 1, x + R + 1)] - s[y * W + Math.max(0, x - R)]; } }
  for (let x = 0; x < W; x++) { let v = 0; for (let q = -R; q <= R; q++) v += t[Math.min(H - 1, Math.max(0, q)) * W + x]; for (let y = 0; y < H; y++) { o[y * W + x] = v / d; v += t[Math.min(H - 1, y + R + 1) * W + x] - t[Math.max(0, y - R) * W + x]; } }
  return o;
}

// How hard it is to cross each pixel. Flat wall is easy, a corner or a door frame is hard.
function roughness({ W, H, L, A, B }) {
  const e = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const l = y * W + Math.max(0, x - 1), r = y * W + Math.min(W - 1, x + 1), u = Math.max(0, y - 1) * W + x, d = Math.min(H - 1, y + 1) * W + x;
    e[y * W + x] = Math.hypot(L[r] - L[l], L[d] - L[u]) + 1.6 * Math.hypot(A[r] - A[l], A[d] - A[u], B[r] - B[l], B[d] - B[u]);
  }
  return e;
}

// add and skip are lists of points { x, y }. spread is how far the colour may drift from the tapped point.
export function findArea(col, add, skip = [], { spread = 1, edge = 7 } = {}) {
  const { W, H, L, A, B } = col, n = W * H, rough = (col.rough ||= roughness(col));
  const mask = new Uint8Array(n); if (!add.length) return mask;
  const at = (p) => Math.min(H - 1, Math.max(0, Math.round(p.y))) * W + Math.min(W - 1, Math.max(0, Math.round(p.x)));
  const mean = (p) => { let l = 0, a = 0, b = 0, c = 0; const cx = Math.round(p.x), cy = Math.round(p.y); for (let y = cy - 3; y <= cy + 3; y++) for (let x = cx - 3; x <= cx + 3; x++) if (x >= 0 && y >= 0 && x < W && y < H) { const k = y * W + x; l += L[k]; a += A[k]; b += B[k]; c++; } return [l / c, a / c, b / c]; };
  const refs = add.map(mean);
  const near = (k) => refs.some(([l, a, b]) => { const dl = L[k] - l, dc = Math.hypot(A[k] - a, B[k] - b); return dc < 11 * spread && dl > -42 * spread && dl < 26 * spread; });
  // cost from the nearest "paint" tap against cost from the nearest "leave out" tap
  const cost = new Float32Array(n).fill(Infinity), owner = new Uint8Array(n), Q = 1024, buckets = Array.from({ length: Q }, () => []);
  let left = 0; const push = (k, c, o) => { cost[k] = c; owner[k] = o; buckets[Math.floor(c * 4) % Q].push(k, c); left++; };
  add.forEach((p) => push(at(p), 0, 1)); skip.forEach((p) => push(at(p), 0, 2));
  for (let b = 0; left > 0; b = (b + 1) % Q) {
    const list = buckets[b];
    for (let i = 0; i < list.length; i += 2) {
      const k = list[i], c = list[i + 1]; left--; if (c > cost[k]) continue;
      const x = k % W, o = owner[k];
      for (const m of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) {
        if (m < 0 || m >= n) continue;
        if (o === 1 && (rough[m] > edge || !near(m))) continue;
        const v = Math.fround(c + 0.02 + Math.min(200, rough[m] * rough[m] * 0.6)); // same precision as cost, or good steps get thrown away
        if (v < cost[m]) push(m, v, o);
      }
    }
    list.length = 0;
  }
  for (let k = 0; k < n; k++) mask[k] = owner[k] === 1 ? 1 : 0;
  return tidy(mask, W, H, skip.map(at));
}

// Fill small marks inside the wall (stains, nail holes) and drop specks. Switches and pictures stay unpainted.
function tidy(mask, W, H, keepOut) {
  const n = W * H, seen = new Uint8Array(n), small = n * 0.0006, out = mask.slice();
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    const v = mask[s], st = [s], all = []; seen[s] = 1; let edge = false;
    while (st.length) {
      const k = st.pop(), x = k % W; all.push(k); if (x === 0 || x === W - 1 || k < W || k >= n - W) edge = true;
      for (const m of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) if (m >= 0 && m < n && !seen[m] && mask[m] === v) { seen[m] = 1; st.push(m); }
    }
    if (all.length < small && (v || !edge) && !keepOut.some((k) => all.includes(k))) for (const k of all) out[k] = v ? 0 : 1;
  }
  return grow1(out, W, H);
}
// the search stops just before an edge, so bring the mark back out to it
function grow1(m, W, H) {
  let a = m; for (let r = 0; r < 2; r++) { const o = a.slice(); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (!a[k] && ((x && a[k - 1]) || (x < W - 1 && a[k + 1]) || (y && a[k - W]) || (y < H - 1 && a[k + W]))) o[k] = 1; } a = o; }
  return a;
}

// A guess at the walls, so most people do not have to tap at all: the biggest even areas above the floor.
export function guessWalls(col, floorY) {
  const { W, H } = col, top = H * 0.12, end = Math.max(H * 0.35, Math.min(floorY, H * 0.8)), pts = [];
  for (let j = 0; j < 6; j++) for (let i = 0; i < 10; i++) pts.push({ x: (i + 0.5) / 10 * W, y: top + (j + 0.5) / 6 * (end - top) });
  const rough = (col.rough ||= roughness(col)), calm = pts.filter((p) => { const k = Math.round(p.y) * W + Math.round(p.x); return rough[k] < 3; });
  const found = [], taken = new Uint8Array(W * H);
  for (const p of calm) {
    const k = Math.round(p.y) * W + Math.round(p.x); if (taken[k]) continue;
    const m = findArea(col, [p]); let c = 0; for (let i = 0; i < m.length; i++) if (m[i]) { c++; taken[i] = 1; }
    found.push({ p, c, l: col.L[k], a: col.A[k], b: col.B[k] });
  }
  found.sort((x, y) => y.c - x.c); if (!found.length || found[0].c < W * H * 0.03) return [];
  const main = found[0];
  const add = found.filter((f) => f.c > W * H * 0.012 && Math.hypot(f.a - main.a, f.b - main.b) < 9 && Math.abs(f.l - main.l) < 30).slice(0, 5).map((f) => f.p);
  return add;
}

// Where the wall meets the ceiling: the best chain of straight lines across the photo. It can follow an edge
// that is almost invisible, because it looks at the whole width at once. Returns null if no ceiling shows.
export function guessCeiling(col, floorY) {
  const { W, H, L, A, B } = col, end = Math.round(Math.min(H * 0.6, floorY * 0.75)), S = 20, N = Math.floor((W - 1) / S), D = 15, G = 2 * D + 1, bend = 6, tilt = 0.8;
  const step = new Float32Array(W * end);
  const sums = [L, A, B].map((c) => { const t = new Float32Array(W * (H + 1)); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) t[(y + 1) * W + x] = t[y * W + x] + c[y * W + x]; return t; });
  const mean = (t, x, y0, y1) => { y0 = Math.max(0, y0); y1 = Math.min(H, y1); return (t[y1 * W + x] - t[y0 * W + x]) / (y1 - y0); };
  for (let y = 9; y < end; y++) for (let x = 0; x < W; x++) {
    // the change must also hold further away, or it is only a fan blade, a cable or a curtain rod
    const gap = (u, d) => { const [l, a, b] = sums.map((t) => mean(t, x, y - 1 - u - 7, y - 1 - u) - mean(t, x, y + 2 + d, y + 9 + d)); return Math.hypot(l * 0.8, a * 1.5, b * 1.5); };
    step[y * W + x] = Math.sqrt(Math.min(16, gap(0, 0), y > 26 ? gap(14, 0) : 99, gap(0, 14))) - 0.9;
  }
  // best[y][tilt]: highest score of a chain that ends at height y with this tilt
  let best = new Float32Array(end * G).fill(-1e9); const back = [];
  for (let y = 4; y < end; y++) for (let g = 0; g < G; g++) best[y * G + g] = 0;
  for (let i = 0; i < N; i++) {
    const next = new Float32Array(end * G).fill(-1e9), from = new Int16Array(end * G), any = new Float32Array(end).fill(-1e9), who = new Int16Array(end);
    for (let y = 4; y < end; y++) for (let g = 0; g < G; g++) if (best[y * G + g] > any[y]) { any[y] = best[y * G + g]; who[y] = g; }
    for (let y = 4; y < end; y++) for (let g = 0; g < G; g++) {
      const y1 = y + g - D; if (y1 < 4 || y1 >= end) continue;
      let v = best[y * G + g], f = g; const near = Math.max(g ? best[y * G + g - 1] : -1e9, g < G - 1 ? best[y * G + g + 1] : -1e9) - tilt;
      if (near > v) { v = near; f = g && best[y * G + g - 1] - tilt === near ? g - 1 : g + 1; }
      if (any[y] - bend > v) { v = any[y] - bend; f = who[y]; }
      let c = 0; for (let s = 0; s < S; s += 2) c += step[Math.round(y + (g - D) * s / S) * W + i * S + s];
      v += c / 10; if (v > next[y1 * G + g]) { next[y1 * G + g] = v; from[y1 * G + g] = f; }
    }
    back.push(from); best = next;
  }
  let at = 0; for (let k = 1; k < best.length; k++) if (best[k] > best[at]) at = k;
  if (best[at] / N < 0.4) return null;
  const ys = []; let y = Math.floor(at / G), g = at % G;
  for (let i = N - 1; i >= 0; i--) { ys[i + 1] = y; const f = back[i][y * G + g]; y -= g - D; g = f; } ys[0] = y;
  const pts = ys.map((v, i) => ({ x: i === N ? W : i * S, y: v })), keep = [0, pts.length - 1];
  // reduce to the corners that matter, four at most
  while (keep.length < 4) {
    let far = 5, who = -1;
    for (let q = 0; q + 1 < keep.length; q++) { const p = pts[keep[q]], r = pts[keep[q + 1]]; for (let i = keep[q] + 1; i < keep[q + 1]; i++) { const d = Math.abs(p.y + (r.y - p.y) * (pts[i].x - p.x) / (r.x - p.x) - pts[i].y); if (d > far) { far = d; who = i; } } }
    if (who < 0) break; keep.push(who); keep.sort((m, n) => m - n);
  }
  const line = keep.map((i) => ({ ...pts[i] })); line.score = best[at] / N;
  // second pass: slide each corner until the line sits on the sharpest part of the edge
  const thin = (x, y) => { y = Math.round(y); if (y < 6 || y > H - 8) return 0; const [l, a, b] = sums.map((t) => mean(t, x, y - 5, y) - mean(t, x, y + 1, y + 6)); return Math.min(3.5, Math.hypot(l * 0.8, a * 1.5, b * 1.5)); };
  const total = () => { let v = 0; for (let x = 2; x < W; x += 3) v += thin(x, lineAt(line, x)); return v; };
  for (let r = 16, now = total(); r >= 1; r = r > 1 ? r >> 1 : 0) for (let again = 0; again < 6; again++) {
    let better = false;
    line.forEach((p, i) => { for (const [dx, dy] of [[0, r], [0, -r], [r, 0], [-r, 0], [r, r], [-r, -r], [r, -r], [-r, r]]) {
      if (dx && (i === 0 || i === line.length - 1 || p.x + dx < line[i - 1].x + 20 || p.x + dx > line[i + 1].x - 20)) continue;
      const ox = p.x, oy = p.y; p.x += dx; p.y += dy; const v = p.y < 3 || p.y > end ? -1 : total(); if (v > now + 0.01) { now = v; better = true; } else { p.x = ox; p.y = oy; }
    } });
    if (!better) break;
  }
  return line;
}
export const lineAt = (line, x) => { let i = 0; while (i < line.length - 2 && x > line[i + 1].x) i++; const p = line[i], q = line[i + 1]; return p.y + (q.y - p.y) * (x - p.x) / Math.max(1e-6, q.x - p.x); };
// line points are fractions of the photo, so they fit any size of mask
export function cutAbove(soft, W, H, line) {
  const l = line.map((p) => ({ x: p.x * W, y: p.y * H }));
  for (let x = 0; x < W; x++) { const y0 = lineAt(l, x + 0.5); for (let y = 0; y < Math.min(H, y0 + 2); y++) soft[y * W + x] *= Math.min(1, Math.max(0, y + 1 - y0)); }
  return soft;
}

// Guided filter: a soft mask, 0 to 1, whose edges follow the edges in the photo.
export function softEdge(mask, L, W, H, R = 4, eps = 6) {
  const n = W * H, m = Float32Array.from(mask), mul = (a, b) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] * b[i]; return o; };
  const mi = blur(L, W, H, R), mp = blur(m, W, H, R), ip = blur(mul(L, m), W, H, R), ii = blur(mul(L, L), W, H, R), a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = ii[i] - mi[i] * mi[i]; a[i] = (ip[i] - mi[i] * mp[i]) / (v + eps); b[i] = mp[i] - a[i] * mi[i]; }
  const ma = blur(a, W, H, R), mb = blur(b, W, H, R), o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = Math.min(1, Math.max(0, ((ma[i] * L[i] + mb[i]) - 0.12) / 0.76));
  return o;
}

// The colour the area has now, in good light. Everything is painted relative to this.
export function presentColour(px, soft, n) {
  const list = []; for (let k = 0; k < n; k += 3) if (soft[k] > 0.95) { const i = k * 4; list.push([0.2126 * lin[px[i]] + 0.7152 * lin[px[i + 1]] + 0.0722 * lin[px[i + 2]], i]); }
  if (list.length < 20) return null;
  list.sort((a, b) => a[0] - b[0]); const part = list.slice(Math.floor(list.length * 0.55), Math.floor(list.length * 0.85)), s = [0, 0, 0];
  for (const [, i] of part) for (let c = 0; c < 3; c++) s[c] += lin[px[i + c]];
  return s.map((v) => Math.max(0.004, v / part.length));
}

// soft is mw x mh and is stretched over the photo.
export function paintOver(px, W, H, soft, mw, mh, now, rgb) {
  const to = rgb.map((v) => lin[v]), Y = [0.2126, 0.7152, 0.0722], nowY = Y.reduce((s, v, c) => s + v * now[c], 0), q = [0, 0, 0];
  for (let y = 0; y < H; y++) {
    const v = Math.min(mh - 1, Math.max(0, (y + 0.5) * mh / H - 0.5)), y0 = v | 0, y1 = Math.min(mh - 1, y0 + 1), g = v - y0;
    for (let x = 0; x < W; x++) {
      const u = Math.min(mw - 1, Math.max(0, (x + 0.5) * mw / W - 0.5)), x0 = u | 0, x1 = Math.min(mw - 1, x0 + 1), f = u - x0;
      const a = (soft[y0 * mw + x0] * (1 - f) + soft[y0 * mw + x1] * f) * (1 - g) + (soft[y1 * mw + x0] * (1 - f) + soft[y1 * mw + x1] * f) * g;
      if (a < 0.004) continue;
      const i = (y * W + x) * 4;
      const r = lin[px[i]], gr = lin[px[i + 1]], b = lin[px[i + 2]], light = (Y[0] * r + Y[1] * gr + Y[2] * b) / nowY; let top = 0;
      // mostly the brightness of the old wall, with a little of its colour, so shaded corners do not turn yellow
      for (let c = 0; c < 3; c++) { q[c] = to[c] * (light + 0.3 * ((c === 0 ? r : c === 1 ? gr : b) / now[c] - light)); if (q[c] > top) top = q[c]; }
      const s = top > 0.7 ? (0.7 + 0.28 * (1 - Math.exp((0.7 - top) / 0.28))) / top : 1; // bright paint near a window must not burn out
      for (let c = 0; c < 3; c++) { const o = px[i + c]; px[i + c] = o + (toSrgb(q[c] * s) - o) * a; }
    }
  }
  return px;
}
