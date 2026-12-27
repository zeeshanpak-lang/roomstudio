// Checks an AI picture against the customer's own photo, on the customer's device.
// a = original, b = AI picture, both RGBA at the same small size W x H.
// boxes = where changes are allowed, target = the measured box the product should fill.
export function checkPicture(a, b, W, H, boxes, target, mustChange = []) {
  const inside = new Uint8Array(W * H);
  for (const r of boxes) for (let y = Math.max(0, r.y | 0); y < Math.min(H, r.y + r.h); y++) inside.fill(1, y * W + Math.max(0, r.x | 0), y * W + Math.min(W, Math.ceil(r.x + r.w)));
  const shift = [0, 1, 2].map((c) => {      // an even brightness or tint change is not a real change
    const v = []; for (let k = 0; k < W * H; k += 7) if (!inside[k]) v.push(b[k * 4 + c] - a[k * 4 + c]);
    v.sort((p, q) => p - q); return v.length ? v[v.length >> 1] : 0;
  });
  const diff = new Uint8Array(W * H);
  let outSum = 0, outN = 0, inBig = 0, inN = 0, magenta = 0;
  for (let k = 0; k < W * H; k++) {
    const i = k * 4;
    const d = Math.max(Math.abs(b[i] - a[i] - shift[0]), Math.abs(b[i + 1] - a[i + 1] - shift[1]), Math.abs(b[i + 2] - a[i + 2] - shift[2]));
    diff[k] = Math.min(255, d);
    if (inside[k]) { inN++; if (d > 30) inBig++; } else { outN++; if (d > 30) outSum++; }
    if (b[i] > 190 && b[i + 2] > 190 && b[i + 1] < 90 && !(a[i] > 190 && a[i + 2] > 190 && a[i + 1] < 90)) magenta++;
  }
  // How wide is the thing that appeared, compared with the measured box? Shadows and patterned
  // curtains blur the answer, so measure twice: `loose` counts shadows, `strict` counts only strong
  // changes. Only a clear mistake (too small even with shadows, too big even without) is reported.
  let loose = null, strict = null;
  if (target) {
    const y0 = Math.max(0, target.y | 0), y1 = Math.min(H, Math.ceil(target.y + target.h)), need = (y1 - y0) * 0.22;
    const near = target.w * 0.5, from = Math.max(0, (target.x - near) | 0), to = Math.min(W, target.x + target.w + near);
    const vals = []; for (let y = y0; y < y1; y++) for (let x = Math.max(0, target.x | 0); x < Math.min(W, target.x + target.w); x++) vals.push(diff[y * W + x]);
    vals.sort((p, q) => p - q);
    const span = (line) => {
      let l = W, r = -1;
      for (let x = from; x < to; x++) { let c = 0; for (let y = y0; y < y1; y++) if (diff[y * W + x] > line) c++; if (c > need) { if (x < l) l = x; r = x; } }
      return r > l ? (r - l + 1) / target.w : 0;
    };
    loose = span(30); strict = span(Math.max(30, (vals[(vals.length * 0.9) | 0] || 0) * 0.55));
  }
  const outside = outN ? outSum / outN : 0, changed = inN ? inBig / inN : 0, leftover = magenta / (W * H);
  const problems = [];
  // moving something: both the old place and the new place must look different
  for (const r of mustChange) {
    let c = 0, t = 0;
    for (let y = Math.max(0, r.y | 0); y < Math.min(H, r.y + r.h); y++) for (let x = Math.max(0, r.x | 0); x < Math.min(W, r.x + r.w); x++) { t++; if (diff[y * W + x] > 30) c++; }
    if (t && c / t < 0.12 && !problems.includes('nothing-changed')) problems.push('nothing-changed');
  }
  if (changed < 0.03 && !problems.length) problems.push('nothing-changed');
  if (outside > 0.1) problems.push('room-changed');
  if (leftover > 0.0015) problems.push('marker-left');
  if (loose !== null && (loose < 0.8 || strict > 1.25)) problems.push('wrong-size');
  return { outside, changed, leftover, loose, strict, shift, problems, ok: problems.length === 0 };
}

// Is the photo good enough to use? Returns a plain-language warning, or null.
export function photoWarning(px, W, H) {
  const g = new Float32Array(W * H); let sum = 0;
  for (let k = 0; k < W * H; k++) { g[k] = px[k * 4] * 0.3 + px[k * 4 + 1] * 0.59 + px[k * 4 + 2] * 0.11; sum += g[k]; }
  const mean = sum / (W * H); let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const k = y * W + x, v = 4 * g[k] - g[k - 1] - g[k + 1] - g[k - W] - g[k + W]; s += v; s2 += v * v; n++; }
  const sharp = s2 / n - (s / n) ** 2;
  if (mean < 48) return 'This photo is quite dark. Turn on the lights or open the curtains, then take it again.';
  if (sharp < 14) return 'This photo looks blurred. Hold the phone still and take it again for a better picture.';
  return null;
}

// Where to use the AI picture (255) and where to keep the customer's own photo (0).
// Starts from the allowed boxes, then follows shadows, cables and leftovers that spill over their edges.
export function blendMask(a, b, W, H, boxes, shift) {
  const n = W * H, on = new Uint8Array(n), changed = new Uint8Array(n), stack = [];
  for (let k = 0; k < n; k++) { const i = k * 4; if (Math.max(Math.abs(b[i] - a[i] - shift[0]), Math.abs(b[i + 1] - a[i + 1] - shift[1]), Math.abs(b[i + 2] - a[i + 2] - shift[2])) > 13) changed[k] = 1; }
  for (const r of boxes) for (let y = Math.max(0, r.y | 0); y < Math.min(H, r.y + r.h); y++) for (let x = Math.max(0, r.x | 0); x < Math.min(W, r.x + r.w); x++) { const k = y * W + x; if (!on[k]) { on[k] = 1; if (changed[k]) stack.push(k); } }
  while (stack.length) {
    const k = stack.pop(), x = k % W, y = (k / W) | 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy, m = Y * W + X; if (X < 0 || Y < 0 || X >= W || Y >= H || on[m] || !changed[m]) continue; on[m] = 1; stack.push(m); }
  }
  let m = Float32Array.from(on);
  const pass = (src, r, how) => {            // rows then columns; edges of the photo repeat themselves
    const mid = new Float32Array(n), out = new Float32Array(n);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0; for (let d = -r; d <= r; d++) { const q = src[y * W + Math.min(W - 1, Math.max(0, x + d))]; v = how ? Math.max(v, q) : v + q; } mid[y * W + x] = how ? v : v / (2 * r + 1); }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0; for (let d = -r; d <= r; d++) { const q = mid[Math.min(H - 1, Math.max(0, y + d)) * W + x]; v = how ? Math.max(v, q) : v + q; } out[y * W + x] = how ? v : v / (2 * r + 1); }
    return out;
  };
  m = pass(pass(pass(m, 6, true), 3, false), 2, false);
  return Uint8Array.from(m, (v) => Math.round(v * 255));
}

// Used with the free AI, which redraws one square part of the room and repaints small details everywhere in it.
// Keeps only the product and the shadows touching it. a and b are the square before and after, W x W.
// open says which sides of the square are also the edge of the whole photo.
export function squareMask(a, b, W, target, open = {}) {
  const n = W * W, area = { x: target.x - target.w * 0.07 - 8, y: target.y - target.h * 0.06 - 8, w: target.w * 1.14 + 16, h: target.h * 1.16 + 18 };
  const limit = { x: area.x - area.w * 0.12 - 14, y: area.y - 10, w: area.w * 1.24 + 28, h: area.h + 30 };
  const within = (q, x, y) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h;
  const shift = [0, 1, 2].map((c) => { const v = []; for (let k = 0; k < n; k += 5) if (!within(area, k % W, (k / W) | 0)) v.push(b[k * 4 + c] - a[k * 4 + c]); v.sort((p, q) => p - q); return v[v.length >> 1] || 0; });
  const diff = (k) => { const i = k * 4; return Math.max(Math.abs(b[i] - a[i] - shift[0]), Math.abs(b[i + 1] - a[i + 1] - shift[1]), Math.abs(b[i + 2] - a[i + 2] - shift[2])); };
  const on = new Float32Array(n), st = []; let changed = 0, all = 0;
  for (let k = 0; k < n; k++) { const x = k % W, y = (k / W) | 0; if (within(target, x, y)) { all++; if (diff(k) > 30) changed++; } if (within(area, x, y)) { on[k] = 1; st.push(k); } }
  while (st.length) { const k = st.pop(), x = k % W; for (const m of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) if (m >= 0 && m < n && !on[m] && within(limit, m % W, (m / W) | 0) && diff(m) > 42) { on[m] = 1; st.push(m); } }
  const blur = (s, R) => {
    const t = new Float32Array(n), o = new Float32Array(n), d = 2 * R + 1;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { let v = 0; for (let q = -R; q <= R; q++) v += s[y * W + Math.min(W - 1, Math.max(0, x + q))]; t[y * W + x] = v / d; }
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { let v = 0; for (let q = -R; q <= R; q++) v += t[Math.min(W - 1, Math.max(0, y + q)) * W + x]; o[y * W + x] = v / d; }
    return o;
  };
  const m = blur(blur(on, 5), 4), out = new Uint8Array(n), side = (free, d) => (free ? 1 : Math.min(1, d / 14));
  for (let k = 0; k < n; k++) { const x = k % W, y = (k / W) | 0; out[k] = 255 * m[k] * Math.min(side(open.left, x), side(open.right, W - 1 - x), side(open.top, y), side(open.bottom, W - 1 - y)); }
  return { mask: out, shift, changed: all ? changed / all : 0 };
}
