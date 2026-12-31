// Trying paint colours. The free AI marks the walls once for each photo. Everything after that runs on
// the customer's own device, so every colour is instant, exact and free.
//
// wallsFrom reads the AI's marked picture and lines it up with the real edges in the customer's photo.
// patchAt marks one even area around a tapped point, to add something or to leave it out.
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

// Grows from two sets of starting pixels at once: 1 = paint, 2 = leave alone. They meet on the strongest edge between them.
function grow(rough, W, H, start, may) {
  const n = W * H, cost = new Float32Array(n).fill(Infinity), owner = new Uint8Array(n), Q = 1024, buckets = Array.from({ length: Q }, () => []);
  let left = 0; const push = (k, c, o) => { cost[k] = c; owner[k] = o; buckets[Math.floor(c * 4) % Q].push(k, c); left++; };
  for (let k = 0; k < n; k++) if (start[k]) push(k, 0, start[k]);
  for (let b = 0; left > 0; b = (b + 1) % Q) {
    const list = buckets[b];
    for (let i = 0; i < list.length; i += 2) {
      const k = list[i], c = list[i + 1]; left--; if (c > cost[k]) continue;
      const x = k % W, o = owner[k];
      for (const m of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) {
        if (m < 0 || m >= n || (may && !may(m, o))) continue;
        const v = Math.fround(c + 0.02 + Math.min(200, rough[m] * rough[m] * 0.6)); // same precision as cost, or good steps get thrown away
        if (v < cost[m]) push(m, v, o);
      }
    }
    list.length = 0;
  }
  return owner;
}

// Shrinks a mark by r pixels. The edge of the photo does not count as an edge.
function shrink(m, W, H, r) {
  let a = m; for (let q = 0; q < r; q++) { const o = a.slice(); for (let k = 0; k < a.length; k++) { const x = k % W; if (a[k] && ((x && !a[k - 1]) || (x < W - 1 && !a[k + 1]) || (k >= W && !a[k - W]) || (k < a.length - W && !a[k + W]))) o[k] = 0; } a = o; }
  return a;
}

// ai is the picture in which the free AI painted every wall magenta. Both pictures are W x H here.
export function wallsFrom(ai, photo, col) {
  const { W, H, L, A, B } = col, n = W * H, rough = (col.rough ||= roughness(col));
  const pink = (p, i) => { const r = p[i], g = p[i + 1], b = p[i + 2]; return Math.min(r - g, (b - g) * 1.6) / Math.max(r, b, 30); };
  const seen = new Uint8Array(n); let c = 0; for (let k = 0; k < n; k++) if (pink(ai, k * 4) > 0.42) { seen[k] = 1; c++; }
  if (c < n * 0.02) return null;                            // no wall found
  const wall = lineUp(dropSpecks(seen, W, H, 0.003), rough, W, H);
  // Near the outline the AI can still be a few pixels off. There, "leave alone" only counts if the photo
  // really looks different from the wall beside it. The rest is settled by the strongest edge.
  const inner = shrink(wall, W, H, 4), other = wall.map((v) => 1 - v), near = shrink(other, W, H, 1), deep = shrink(other, W, H, 9);
  const part = (v) => { const t = new Float32Array(n); for (let k = 0; k < n; k++) if (inner[k]) t[k] = v ? v[k] : 1; return blur(blur(t, W, H, 9), W, H, 9); };
  const w = part(null), l = part(L), a = part(A), b = part(B), start = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    if (inner[k]) start[k] = 1;
    else if (deep[k]) start[k] = 2;
    else if (near[k] && w[k] > 0.004) { const dl = Math.abs(L[k] - l[k] / w[k]), dc = Math.hypot(A[k] - a[k] / w[k], B[k] - b[k] / w[k]); if (dl * 0.5 + dc * 1.3 > 10) start[k] = 2; }
  }
  const o = grow(rough, W, H, start);
  return straighten(fill(dropSpecks(o.map((v) => (v === 1 ? 1 : 0)), W, H, 0.0015), W, H, 0.00025), W, H);
}
const straighten = (m, W, H) => { const t = blur(blur(Float32Array.from(m), W, H, 2), W, H, 2); return m.map((_, k) => (t[k] > 0.5 ? 1 : 0)); };

// What a newly added item covers, so the wall behind it is not painted later. Its shadow on the wall does not count.
export function coveredBy(before, after) {
  const { W, H } = after, n = W * H, start = new Uint8Array(n);
  for (let k = 0; k < n; k++) { const dl = after.L[k] - before.L[k], dc = Math.hypot(after.A[k] - before.A[k], after.B[k] - before.B[k]); start[k] = dc > 8 || dl > 12 || dl < -30 ? 2 : dc < 3.5 && Math.abs(dl) < 6 ? 1 : 0; }
  const o = grow((after.rough ||= roughness(after)), W, H, start);
  return straighten(dropSpecks(o.map((v) => (v === 2 ? 1 : 0)), W, H, 0.0006), W, H);
}

// The AI returns the room very slightly moved and stretched. Find the small shift and stretch that puts
// the outline of its walls on real edges in the photo.
function lineUp(m, rough, W, H) {
  const pts = []; for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { const k = y * W + x; if (m[k] && (!m[k - 1] || !m[k + 1] || !m[k - W] || !m[k + W])) pts.push(x - W / 2, y - H / 2); }
  const step = Math.max(1, Math.floor(pts.length / 2 / 2500)) * 2, sharp = Float32Array.from(rough, (v) => Math.min(9, v)), t = { x: 0, y: 0, sx: 1, sy: 1 };
  for (const [R, move, size] of [[6, 6, 0.012], [6, 3, 0.006], [3, 2, 0.004], [1, 1, 0.002]]) {
    const map = blur(blur(sharp, W, H, R), W, H, R);
    const score = (q) => { let v = 0; for (let i = 0; i < pts.length; i += step) { const x = Math.round(pts[i] * q.sx + W / 2 + q.x), y = Math.round(pts[i + 1] * q.sy + H / 2 + q.y); if (x >= 0 && y >= 0 && x < W && y < H) v += map[y * W + x]; } return v; };
    let now = score(t);
    for (let again = 0; again < 12; again++) {
      let better = false;
      for (const [key, d] of [['x', move], ['y', move], ['sx', size], ['sy', size]]) for (const g of [d, -d]) {
        const q = { ...t, [key]: t[key] + g }; if (Math.abs(q.x) > W * 0.03 || Math.abs(q.y) > H * 0.03 || Math.abs(q.sx - 1) > 0.045 || Math.abs(q.sy - 1) > 0.045) continue;
        const v = score(q); if (v > now * 1.0005) { now = v; Object.assign(t, q); better = true; }
      }
      if (!better) break;
    }
  }
  const o = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = Math.round((x - W / 2 - t.x) / t.sx + W / 2), v = Math.round((y - H / 2 - t.y) / t.sy + H / 2); o[y * W + x] = m[Math.min(H - 1, Math.max(0, v)) * W + Math.min(W - 1, Math.max(0, u))]; }
  return o;
}

// Without the AI: walls from taps alone. Taps to paint and taps to leave out compete, and meet on the strongest edge.
export function wallsFromTaps(col, taps) {
  const { W, H, L, A, B } = col, rough = (col.rough ||= roughness(col)), start = new Uint8Array(W * H), at = (p) => [Math.min(W - 1, Math.max(0, Math.round(p.x))), Math.min(H - 1, Math.max(0, Math.round(p.y)))];
  const add = taps.filter((t) => t.add); if (!add.length) return start;
  const refs = add.map((t) => { const [cx, cy] = at(t), q = [0, 0, 0]; let c = 0; for (let y = Math.max(0, cy - 3); y <= Math.min(H - 1, cy + 3); y++) for (let x = Math.max(0, cx - 3); x <= Math.min(W - 1, cx + 3); x++) { const k = y * W + x; q[0] += L[k]; q[1] += A[k]; q[2] += B[k]; c++; } return q.map((v) => v / c); });
  if (add.every((t) => t.y < H * 0.86)) for (const f of [0.2, 0.35, 0.5, 0.65, 0.8]) start[Math.round(H * 0.97) * W + Math.round(W * f)] = 2; // the floor
  for (const t of taps) { const [x, y] = at(t); start[y * W + x] = t.add ? 1 : 2; }
  const o = grow(rough, W, H, start, (k, who) => who === 2 || (rough[k] < 7 && refs.some(([l, a, b]) => { const dl = L[k] - l; return dl > -40 && dl < 30 && Math.hypot(A[k] - a, B[k] - b) < 11; })));
  return straighten(widen(fill(dropSpecks(o.map((v) => (v === 1 ? 1 : 0)), W, H, 0.0015), W, H, 0.0012), W, H, 1), W, H);
}

// One even area around a tapped point, for adding a door or a ceiling, or for leaving something out.
export function patchAt(col, p) {
  const { W, H, L, A, B } = col, rough = (col.rough ||= roughness(col)), cx = Math.min(W - 1, Math.max(0, Math.round(p.x))), cy = Math.min(H - 1, Math.max(0, Math.round(p.y)));
  let l = 0, a = 0, b = 0, c = 0; for (let y = Math.max(0, cy - 3); y <= Math.min(H - 1, cy + 3); y++) for (let x = Math.max(0, cx - 3); x <= Math.min(W - 1, cx + 3); x++) { const k = y * W + x; l += L[k]; a += A[k]; b += B[k]; c++; }
  l /= c; a /= c; b /= c; const start = new Uint8Array(W * H); start[cy * W + cx] = 1;
  const o = grow(rough, W, H, start, (k) => { const dl = L[k] - l; return rough[k] < 7 && dl > -38 && dl < 24 && Math.hypot(A[k] - a, B[k] - b) < 10; });
  return widen(fill(o, W, H), W, H, 2);
}
function dropSpecks(m, W, H, share) { const inv = fill(m.map((v) => 1 - v), W, H, share, true); return inv.map((v) => 1 - v); }
// fill small marks inside an area: stains, nail holes, a door's carving
function fill(mask, W, H, share = 0.0012, atEdge = false) {
  const n = W * H, seen = new Uint8Array(n), out = mask.slice();
  for (let s = 0; s < n; s++) {
    if (seen[s] || mask[s]) continue;
    const st = [s], all = []; seen[s] = 1; let edge = false;
    while (st.length) { const k = st.pop(), x = k % W; all.push(k); if (x === 0 || x === W - 1 || k < W || k >= n - W) edge = true; for (const m of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) if (m >= 0 && m < n && !seen[m] && !mask[m]) { seen[m] = 1; st.push(m); } }
    if ((atEdge || !edge) && all.length < n * share) for (const k of all) out[k] = 1;
  }
  return out;
}
const widen = (m, W, H, r) => shrink(m.map((v) => 1 - v), W, H, r).map((v) => 1 - v);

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

// A size the picture service accepts, with almost exactly the shape of the photo.
export function askSize(w, h) {
  let best = null;
  for (let a = 704; a <= 1456; a += 16) { const b = Math.round(a * h / w / 16) * 16, area = a * b; if (b < 512 || area < 880000 || area > 1060000) continue; const e = Math.abs(Math.log(a / b * h / w)); if (!best || e < best.e + 1e-4) best = { w: a, h: b, e }; }
  return best || { w: 1024, h: 1024 };
}

export const COLOURS = [['White', '#f4f2ec'], ['Off white', '#ebe3d2'], ['Cream', '#efdfba'], ['Beige', '#d8c4a2'], ['Light grey', '#cdcfcc'], ['Grey', '#9a9d9b'], ['Mint', '#bddfcc'], ['Sage green', '#a5b597'], ['Olive', '#7c8156'], ['Sky blue', '#b9d5e5'], ['Blue grey', '#7d94a5'], ['Navy', '#2f4159'], ['Blush pink', '#edcdc8'], ['Peach', '#f1c1a2'], ['Terracotta', '#c26d4d'], ['Lavender', '#cbc3dd'], ['Mustard', '#d8a340'], ['Charcoal', '#4a4c4f']];
