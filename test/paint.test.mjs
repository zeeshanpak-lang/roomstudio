import test from 'node:test';
import assert from 'node:assert/strict';
import { readColours, wallsFrom, coveredBy, wallsFromTaps, patchAt, softEdge, presentColour, paintOver, askSize, hexToRgb, COLOURS } from '../public/js/paint.js';
const W = 240, H = 180, paint = (f) => { const p = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = f(x, y), i = (y * W + x) * 4; p[i] = c[0]; p[i + 1] = c[1]; p[i + 2] = c[2]; p[i + 3] = 255; } return p; };
const noise = (x, y) => ((x * 7 + y * 13) % 5) - 2;
// ceiling to y 40, wall to y 130, floor below, a door at x 150 to 185
const what = (x, y) => (y < 40 ? 'ceiling' : y >= 130 ? 'floor' : x >= 150 && x < 185 && y > 60 ? 'door' : 'wall');
const room = (x, y) => { const n = noise(x, y), s = 0.8 + 0.2 * x / W; return { ceiling: [205 + n, 205 + n, 208 + n], floor: [150 + n * 3, 145 + n * 3, 140 + n * 3], door: [90 + n, 50 + n, 30 + n], wall: [(215 + n) * s, (200 + n) * s, (165 + n) * s] }[what(x, y)]; };
// what the AI sends back: walls in magenta, everything moved a little
const marked = (dx, dy) => (x, y) => { const u = Math.min(W - 1, Math.max(0, x - dx)), v = Math.min(H - 1, Math.max(0, y - dy)); return what(u, v) === 'wall' ? [190, 20, 170] : room(u, v); };
const share = (m) => { let right = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((what(x, y) === 'wall') === !!m[y * W + x]) right++; return right / (W * H); };

test('walls are found even when the AI picture has moved', () => { for (const [dx, dy] of [[0, 0], [4, -3], [-5, 4]]) { const px = paint(room), m = wallsFrom(paint(marked(dx, dy)), px, readColours(px, W, H)); assert.ok(share(m) > 0.97, `${dx},${dy}: ${share(m)}`); } });
test('a photo with no wall in it says so', () => { const px = paint(room); assert.equal(wallsFrom(px, px, readColours(px, W, H)), null); });
test('the wall gets the chosen colour and keeps its light, the rest stays', () => {
  const px = paint(room), col = readColours(px, W, H), m = wallsFrom(paint(marked(0, 0)), px, col), soft = softEdge(m, col.L, W, H), out = paintOver(px.slice(), W, H, soft, W, H, presentColour(px, soft, W * H), hexToRgb('#2f4159')), at = (p, x, y) => [...p.slice((y * W + x) * 4, (y * W + x) * 4 + 3)];
  const mid = at(out, 170, 50); assert.ok(Math.abs(mid[0] - 47) < 14 && Math.abs(mid[1] - 65) < 16 && Math.abs(mid[2] - 89) < 20, String(mid)); assert.ok(at(out, 230, 90)[2] > at(out, 10, 90)[2], 'shading kept');
  for (const [x, y] of [[100, 15], [100, 160], [167, 100]]) assert.deepEqual(at(out, x, y), at(px, x, y));
});
test('bright paint in bright light does not burn out', () => { const px = paint((x) => { const v = 150 + 100 * x / W; return [v, v, v - 10]; }), soft = new Float32Array(W * H).fill(1), out = paintOver(px.slice(), W, H, soft, W, H, presentColour(px, soft, W * H), hexToRgb('#f4f2ec')); assert.ok(out[(90 * W + 235) * 4] < 255); });
test('what an added item covers is known, its shadow is not counted', () => {
  const add = (x, y) => (x > 60 && x < 100 && y > 80 && y < 130 ? [20, 90, 60] : what(x, y) === 'wall' && x >= 100 && x < 108 && y > 80 ? room(x, y).map((v) => v * 0.8) : room(x, y)), m = coveredBy(readColours(paint(room), W, H), readColours(paint(add), W, H));
  assert.ok(m[105 * W + 80]); assert.ok(!m[60 * W + 80]); assert.ok(!m[105 * W + 125]);
});
test('tapping marks one even area', () => { const m = patchAt(readColours(paint(room), W, H), { x: 167, y: 100 }); assert.ok(m[100 * W + 167]); assert.ok(!m[100 * W + 60]); assert.ok(!m[20 * W + 60]); });
test('the AI is asked for the shape of the photo', () => { for (const [a, b] of [[1552, 1164], [1200, 1600], [1600, 900], [1600, 1067], [900, 1600], [1600, 686]]) { const s = askSize(a, b); assert.ok(s.w % 16 === 0 && s.h % 16 === 0 && s.w * s.h <= 1060000, JSON.stringify(s)); assert.ok(Math.abs(s.w / s.h / (a / b) - 1) < 0.02, `${a}x${b} ${JSON.stringify(s)}`); } });
test('every ready colour is a real code', () => { assert.ok(COLOURS.every(([n, h]) => n && hexToRgb(h))); assert.equal(hexToRgb('red'), null); });
test('without the AI, a tap on the wall and one on the ceiling are enough', () => { const m = wallsFromTaps(readColours(paint(room), W, H), [{ x: 60, y: 90, add: true }, { x: 60, y: 15, add: false }]); assert.ok(share(m) > 0.95, String(share(m))); assert.equal(wallsFromTaps(readColours(paint(room), W, H), []).reduce((a, b) => a + b, 0), 0); });
