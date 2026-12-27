// Free clean-up of the place an item was moved from: borrows the wall and floor right beside it.
// Works well on plain walls. Busy walls need the AI picture.
export function fillFromBeside(px, W, H, box) {
  const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y)), x1 = Math.min(W, Math.ceil(box.x + box.w)), y1 = Math.min(H, Math.ceil(box.y + box.h)), w = x1 - x0;
  const src = px.slice(), at = (x, y, c) => src[(Math.min(H - 1, Math.max(0, y)) * W + x) * 4 + c];
  const reach = Math.round(H * 0.035);
  let best = null;
  for (const dir of [-1, 1]) {                       // -1 borrows from the left, 1 from the right
    if (dir < 0 ? x0 - w < 0 : x1 + w > W) continue;
    for (let s = -reach; s <= reach; s++) {          // slide up or down so the skirting line meets
      let bad = 0, n = 0;
      for (let y = y0; y < y1; y += 2) for (const [here, there] of [[x0 - 1, x0 - 1 + dir * w], [x1, x1 + dir * w]]) {
        if (here < 0 || here >= W || there < 0 || there >= W) continue;
        for (let c = 0; c < 3; c++) { bad += Math.min(60, Math.abs(at(here, y, c) - at(there, y + s, c))); n++; }
      }
      const score = bad / Math.max(1, n) + Math.abs(s) * 0.02;
      if (!best || score < best.score) best = { dir, s, score };
    }
  }
  if (!best) return { ok: false, score: 255 };
  const { dir, s } = best, edge = Math.max(3, Math.round(w * 0.12));
  for (let y = y0; y < y1; y++) {
    const off = [0, 1, 2].map((c) => {               // remove the brightness step at both sides
      const d = (x) => { let v = 0, n = 0; for (let k = -3; k <= 3; k++) { const X = x, T = x + dir * w; if (X >= 0 && X < W && T >= 0 && T < W) { v += Math.max(-25, Math.min(25, at(X, y + k, c) - at(T, y + k + s, c))); n++; } } return n ? v / n : 0; };
      return [d(Math.max(0, x0 - 1)), d(Math.min(W - 1, x1))];
    });
    for (let x = x0; x < x1; x++) {
      const t = (x - x0) / w, a = Math.min(1, (y - y0 + 1) / edge, (y1 - y) / edge, (x - x0 + 1) / 4, (x1 - x) / 4);
      for (let c = 0; c < 3; c++) { const i = (y * W + x) * 4 + c, v = at(x + dir * w, y + s, c) + off[c][0] * (1 - t) + off[c][1] * t; px[i] = src[i] * (1 - a) + v * a; }
    }
  }
  return { ok: best.score < 26, score: best.score, dir, s };
}
