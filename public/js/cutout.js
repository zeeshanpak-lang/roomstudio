// Removes a plain background (white, grey, one colour) inside the browser. Free, no AI.
// It spreads inwards from the edges of the picture and stops at the product.
export function cutPlainBackground(px, W, H, strength = 50) {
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
  const seed = (k) => { if (!seen[k] && ok(k)) { seen[k] = 1; stack.push(k); } };
  for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1); }
  while (stack.length) {
    const k = stack.pop(), x = k % W;
    for (const m of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) {
      if (m < 0 || m >= n || seen[m] || !ok(m)) continue;
      if (far(m) >= 12 && jump(k, m) > step) continue;
      seen[m] = 1; stack.push(m);
    }
  }
  // keep only sizeable pieces so specks do not stretch the outline
  const box = biggestPiece(seen, W, H);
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
