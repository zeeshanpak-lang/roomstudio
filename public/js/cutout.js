// Removes a plain background (white, grey, one colour) inside the browser. Free, no AI.
// It spreads inwards from the edges of the picture and stops at the product.
export function cutPlainBackground(px, W, H, strength = 50) {
  const whole = px.slice();
  const first = cut(px, W, H, strength, false);
  const solid = (r) => r.plain && (r.kept * W * H) / (r.box.w * r.box.h) > 0.3;
  if (solid(first)) return (first.kept * W * H) / (first.box.w * first.box.h) < 0.6 && fuller(whole, px, W, H, strength, first, solid) || first;
  // A pale product on a pale background gets eaten by the first way. Try again on a small copy, where faint
  // edges have no gaps, stopping at every edge. Then scale that outline back up.
  for (const size of [300, 220]) {
    const r = carefulCut(whole, px, W, H, size, Math.min(strength, 45), solid);
    if (r) return r;
  }
  return { ...first, plain: false };
}

// White bedding on a white background can vanish and leave only the frame. If the careful way keeps much more,
// and the extra part has folds and shade in it (not the flat gap between chair legs), use that instead.
function fuller(whole, px, W, H, strength, first, solid) {
  for (const size of [300, 220]) {
    const q = whole.slice(), r = carefulCut(whole, q, W, H, size, Math.min(strength, 45), solid);
    if (!r || r.kept < first.kept * 1.3 || r.box.w > first.box.w * 1.15 || r.box.h > first.box.h * 1.15) continue;
    const bg = [0, 1, 2].map((c) => { const v = []; for (let x = 0; x < W; x += 3) v.push(whole[x * 4 + c], whole[((H - 1) * W + x) * 4 + c]); v.sort((m, n) => m - n); return v[v.length >> 1]; });
    let n = 0, shade = 0; for (let k = 0; k < W * H; k++) { const i = k * 4; if (q[i + 3] > 200 && px[i + 3] < 50) { n++; if (Math.max(Math.abs(whole[i] - bg[0]), Math.abs(whole[i + 1] - bg[1]), Math.abs(whole[i + 2] - bg[2])) > 5) shade++; } }
    if (n && shade / n > 0.6) { px.set(q); return r; }
  }
  return null;
}

function carefulCut(whole, px, W, H, size, strength, solid) {
  const z = Math.min(1, size / Math.max(W, H)), w = Math.max(8, Math.round(W * z)), h = Math.max(8, Math.round(H * z)), sm = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x * W / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * W / w)), y0 = Math.floor(y * H / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * H / h)), t = [0, 0, 0]; let c = 0;
    for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) { const i = (v * W + u) * 4; t[0] += whole[i]; t[1] += whole[i + 1]; t[2] += whole[i + 2]; c++; }
    const o = (y * w + x) * 4; sm[o] = t[0] / c; sm[o + 1] = t[1] / c; sm[o + 2] = t[2] / c; sm[o + 3] = 255;
  }
  const r = cut(sm, w, h, strength, true);
  if (!solid({ ...r, box: { w: r.box.w * W / w, h: r.box.h * H / h } })) return null;
  const at = (x, y) => sm[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4 + 3];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x + 0.5) * w / W - 0.5, v = (y + 0.5) * h / H - 0.5, a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b, i = (y * W + x) * 4;
    const m = (at(a, b) * (1 - f) + at(a + 1, b) * f) * (1 - g) + (at(a, b + 1) * (1 - f) + at(a + 1, b + 1) * f) * g;
    px[i] = whole[i]; px[i + 1] = whole[i + 1]; px[i + 2] = whole[i + 2]; px[i + 3] = z === 1 ? sm[i + 3] : Math.min(255, Math.max(0, (m - 128) * 3 + 128)); // sharpen the scaled outline
  }
  const x = Math.floor(r.box.x * W / w), y = Math.floor(r.box.y * H / h);
  return { ...r, box: { x, y, w: Math.min(W, Math.ceil((r.box.x + r.box.w) * W / w)) - x, h: Math.min(H, Math.ceil((r.box.y + r.box.h) * H / h)) - y } };
}

function cut(px, W, H, strength, careful) {
  const n = W * H, seen = new Uint8Array(n), stack = [];
  const edge = [];
  for (let x = 0; x < W; x += 3) edge.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y += 3) edge.push(y * W, y * W + W - 1);
  const med = [0, 1, 2].map((c) => { const v = edge.map((k) => px[k * 4 + c]).sort((a, b) => a - b); return v[v.length >> 1]; });
  const far = (k) => Math.max(Math.abs(px[k * 4] - med[0]), Math.abs(px[k * 4 + 1] - med[1]), Math.abs(px[k * 4 + 2] - med[2]));
  const plainShare = edge.filter((k) => far(k) < 26).length / edge.length;

  const reach = 14 + strength * 1.7;        // how far from the background colour still counts (soft shadows)
  const step = 3 + strength * 0.09;         // biggest jump between neighbours while spreading
  const tint = (k) => {                     // colour cast compared with the background
    const r = px[k * 4] - med[0], g = px[k * 4 + 1] - med[1], b = px[k * 4 + 2] - med[2];
    return Math.max(r, g, b) - Math.min(r, g, b);
  };
  const jump = (a, b) => Math.max(Math.abs(px[a * 4] - px[b * 4]), Math.abs(px[a * 4 + 1] - px[b * 4 + 1]), Math.abs(px[a * 4 + 2] - px[b * 4 + 2]));
  const ok = (k) => far(k) < 12 || (far(k) < reach && tint(k) < 16);
  // how fast the picture changes around this pixel; used to stop at faint edges
  const span = Math.max(2, Math.round(Math.max(W, H) / 150));
  const slope = (k) => {
    const x = k % W, y = (k / W) | 0, a = y * W + Math.max(0, x - span), b = y * W + Math.min(W - 1, x + span), c = Math.max(0, y - span) * W + x, d = Math.min(H - 1, y + span) * W + x;
    return Math.max(jump(a, b), jump(c, d));
  };
  const seed = (k) => { if (!seen[k] && ok(k)) { seen[k] = 1; stack.push(k); } };
  for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1); }
  while (stack.length) {
    const k = stack.pop(), x = k % W;
    for (const m of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) {
      if (m < 0 || m >= n || seen[m] || !ok(m)) continue;
      if (far(m) >= 12 && jump(k, m) > step) continue;
      if (careful && far(m) >= 5 && slope(m) > 9) continue;
      seen[m] = 1; stack.push(m);
    }
  }
  dropShadows(px, seen, W, H);
  // keep only sizeable pieces so specks do not stretch the outline
  const box = biggestPiece(seen, W, H);
  if (careful) trimTails(seen, W, H, box);
  let kept = 0;
  for (let k = 0; k < n; k++) {
    if (seen[k]) { px[k * 4 + 3] = 0; continue; }
    const x = k % W, y = (k / W) | 0;
    if (x < box.x || x >= box.x + box.w || y < box.y || y >= box.y + box.h) { px[k * 4 + 3] = 0; continue; }
    kept++;
    let open = 0;                            // soften the outline by one pixel
    if (x > 0 && seen[k - 1]) open++; if (x < W - 1 && seen[k + 1]) open++; if (y > 0 && seen[k - W]) open++; if (y < H - 1 && seen[k + W]) open++;
    if (open) px[k * 4 + 3] = 255 - open * 45;
  }
  return { box, plain: plainShare > 0.8 && kept / n > 0.02 && kept / n < 0.93, kept: kept / n };
}

function biggestPiece(bg, W, H) {
  const mark = new Int32Array(W * H), pieces = [];
  for (let s = 0; s < W * H; s++) {
    if (bg[s] || mark[s]) continue;
    const id = pieces.length + 1, st = [s]; mark[s] = id;
    let c = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
    while (st.length) {
      const k = st.pop(), x = k % W, y = (k / W) | 0; c++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && !bg[k - 1] && !mark[k - 1]) { mark[k - 1] = id; st.push(k - 1); }
      if (x < W - 1 && !bg[k + 1] && !mark[k + 1]) { mark[k + 1] = id; st.push(k + 1); }
      if (y > 0 && !bg[k - W] && !mark[k - W]) { mark[k - W] = id; st.push(k - W); }
      if (y < H - 1 && !bg[k + W] && !mark[k + W]) { mark[k + W] = id; st.push(k + W); }
    }
    pieces.push({ c, x0, y0, x1, y1 });
  }
  if (!pieces.length) return { x: 0, y: 0, w: W, h: H };
  const top = Math.max(...pieces.map((p) => p.c));
  const big = pieces.filter((p) => p.c > top * 0.02);
  const x0 = Math.min(...big.map((p) => p.x0)), y0 = Math.min(...big.map((p) => p.y0));
  return { x: x0, y: y0, w: Math.max(...big.map((p) => p.x1)) - x0 + 1, h: Math.max(...big.map((p) => p.y1)) - y0 + 1 };
}

// The shop photo's own floor shadow can be left floating under the product. Remove grey pieces low down.
function dropShadows(px, bg, W, H) {
  const mark = new Uint8Array(W * H), pieces = []; let top = H, bottom = 0;
  for (let s = 0; s < W * H; s++) {
    if (bg[s] || mark[s]) continue;
    const st = [s], all = []; mark[s] = 1; let tint = 0, ys = 0;
    while (st.length) {
      const k = st.pop(), x = k % W, i = k * 4; all.push(k); ys += (k / W) | 0;
      tint += Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]);
      for (const m of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) if (m >= 0 && m < W * H && !bg[m] && !mark[m]) { mark[m] = 1; st.push(m); }
    }
    pieces.push({ all, tint: tint / all.length, y: ys / all.length });
  }
  if (pieces.length < 2) return;
  const main = pieces.reduce((a, b) => (b.all.length > a.all.length ? b : a));
  for (const k of main.all) { const y = (k / W) | 0; if (y < top) top = y; if (y > bottom) bottom = y; }
  const low = top + (bottom - top) * 0.66;
  for (const p of pieces) if (p !== main && p.all.length < main.all.length * 0.15 && p.tint < 16 && p.y > low) for (const k of p.all) bg[k] = 1;
}

// A floor shadow can stick out sideways at the foot of a pale product and make it measure too wide.
// Remove columns at either side that hold nothing but a thin line near the bottom.
function trimTails(bg, W, H, box) {
  const thin = (x) => {
    let c = 0, top = H;
    for (let y = box.y; y < box.y + box.h; y++) if (!bg[y * W + x]) { c++; if (y < top) top = y; }
    return c < box.h * 0.12 && top > box.y + box.h * 0.85;
  };
  const most = Math.floor(box.w * 0.35), drop = (x) => { for (let y = box.y; y < box.y + box.h; y++) bg[y * W + x] = 1; };
  let n = 0;
  while (n < most && thin(box.x)) { drop(box.x); box.x++; box.w--; n++; }
  n = 0;
  while (n < most && thin(box.x + box.w - 1)) { drop(box.x + box.w - 1); box.w--; n++; }
}
