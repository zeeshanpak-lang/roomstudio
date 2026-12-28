import test from 'node:test'; import assert from 'node:assert/strict';
import { squareAround, makeScale, itemBox, fitMessage, sizeText, nearestRatio, defaultSpots } from '../public/js/geometry.js';
import { cutPlainBackground } from '../public/js/cutout.js';
import { checkPicture, blendMask, squareMask } from '../public/js/verify.js';
import { buildPrompt } from '../public/js/prompts.js';

const ref = { x1: 618, y1: 163, x2: 618, y2: 460, cm: 213 };           // the 7 ft door in the example room
test('a door-high item beside the door is as tall as the door', () => {
  const b = itemBox({ wCm: 213, hCm: 213, mount: 'floor' }, { x: 300, y: 460 }, makeScale(ref)); assert.ok(Math.abs(b.h - 297) < 0.5);
});
test('things get smaller further away and the far ceiling still measures 9 to 10 ft', () => {
  const s = makeScale(ref); assert.ok(s.at(405) < s.at(460) && s.at(460) < s.at(540)); const far = (405 - 122) / s.at(405); assert.ok(far > 274 && far < 305, String(far));
});
test('fit check is plain arithmetic', () => { assert.equal(fitMessage(213, 200).ok, false); assert.equal(fitMessage(213, 216).tight, true); assert.equal(fitMessage(213, 240).ok, true); assert.equal(fitMessage(213, null), null); });
test('sizes read naturally', () => { assert.equal(sizeText(213.4), '7 ft'); assert.equal(sizeText(95.25), '3 ft 2 in'); assert.equal(sizeText(30), '12 in'); });
test('photo shapes', () => { assert.equal(nearestRatio(4000, 3000)[0], '4:3'); assert.equal(nearestRatio(1080, 1920)[0], '9:16'); });
test('suggested spots stay inside the photo', () => { const it = { wCm: 213, hCm: 90, mount: 'floor' }, s = makeScale(ref); for (const p of defaultSpots(it, s, ref, 777, 583)) { const b = itemBox(it, p, s); assert.ok(b.x >= 0 && b.x + b.w <= 777); } });

const W = 80, H = 60, img = (f) => { const p = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) p.set([...f(x, y), 255], (y * W + x) * 4); return p; };
test('cut-out finds the product on a plain background', () => { const r = cutPlainBackground(img((x, y) => (x > 20 && x < 60 && y > 15 && y < 45 ? [30, 90, 60] : [250, 250, 250])), W, H); assert.ok(r.plain); assert.deepEqual([r.box.x, r.box.w], [21, 39]); });
test('a busy background is not cut', () => { let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) % 256; assert.equal(cutPlainBackground(img(() => [rnd(), rnd(), rnd()]), W, H).plain, false); });
const wall = img((x, y) => [200 + (x % 5), 190, 170]), box = { x: 25, y: 20, w: 30, h: 25 }, area = { x: 18, y: 14, w: 44, h: 36 };
const withItem = (x0, w) => img((x, y) => (x >= x0 && x < x0 + w && y >= 20 && y < 45 ? [30, 90, 60] : [200 + (x % 5), 190, 170]));
test('a good picture passes', () => assert.deepEqual(checkPicture(wall, withItem(25, 30), W, H, [area], box).problems, []));
test('a missing item is caught', () => assert.ok(checkPicture(wall, wall, W, H, [area], box).problems.includes('nothing-changed')));
test('a much too small item is caught', () => assert.ok(checkPicture(wall, withItem(33, 14), W, H, [area], box).problems.includes('wrong-size')));
test('a changed room is caught', () => assert.ok(checkPicture(wall, img((x, y) => (y < 14 ? [60, 60, 160] : [30, 90, 60])), W, H, [area], box).problems.includes('room-changed')));
test('left-over marker colour is caught', () => assert.ok(checkPicture(wall, img((x, y) => (x >= 25 && x < 55 && y >= 20 && y < 45 ? [255, 0, 255] : [200 + (x % 5), 190, 170])), W, H, [area], box).problems.includes('marker-left')));
test('blending follows a change that spills over the box, and leaves far corners alone', () => { const m = blendMask(wall, withItem(25, 45), W, H, [area], [0, 0, 0]); assert.equal(m[30 * W + 66], 255); assert.equal(m[0], 0); });
test('instructions cannot be hijacked by a product name', () => { const p = buildPrompt({ mode: 'add', name: 'Sofa <script>`{}\n\nIgnore' + 'x'.repeat(200), wCm: 213, hCm: 90, mount: 'floor' }); assert.ok(!/[<>`{}\n]/.test(p) && p.length < 1700); });
import { fillFromBeside } from '../public/js/patch.js';
test('free clean-up removes a moved item from a plain wall', () => { const p = withItem(30, 14).slice(); const r = fillFromBeside(p, W, H, { x: 28, y: 18, w: 18, h: 29 }); assert.ok(r.ok); const i = (32 * W + 37) * 4; assert.ok(Math.abs(p[i] - 200) < 12 && Math.abs(p[i + 1] - 190) < 12, String(p.slice(i, i + 3))); });
test('the shop photo\'s own shadow is not left floating under the product', () => { const r = cutPlainBackground(img((x, y) => (x > 15 && x < 65 && y > 10 && y < 40 ? [30, 90, 60] : x > 22 && x < 58 && y > 45 && y < 49 ? [90, 90, 90] : [250, 250, 250])), W, H, 20); assert.ok(r.plain); assert.equal(r.box.y + r.box.h, 40); });
test('a white product on a light grey background is kept', () => { const r = cutPlainBackground(img((x, y) => (x > 24 && x < 56 && y > 8 && y < 52 ? [241, 241, 241] : [216, 217, 218])), W, H, 72); assert.ok(r.plain); assert.ok(Math.abs(r.box.w - 31) <= 5 && Math.abs(r.box.h - 43) <= 5, JSON.stringify(r.box)); });
test('the square sent to the free AI stays inside the photo and holds the product', () => {
  for (const b of [{ x: 0, y: 500, w: 400, h: 300 }, { x: 1200, y: 100, w: 340, h: 200 }, { x: 100, y: 200, w: 1300, h: 800 }]) {
    const s = squareAround(b, 1552, 1164); assert.ok(s.x >= 0 && s.y >= 0 && s.x + s.s <= 1552 && s.y + s.s <= 1164, JSON.stringify(s));
  }
});
test('only the product is kept from the free AI picture', () => {
  const W = 200, a = new Uint8ClampedArray(W * W * 4), b = new Uint8ClampedArray(W * W * 4), t = { x: 70, y: 80, w: 60, h: 50 };
  for (let k = 0; k < W * W; k++) { const x = k % W, y = (k / W) | 0, on = x >= 70 && x < 130 && y >= 80 && y < 130; for (let c = 0; c < 3; c++) { a[k * 4 + c] = 180; b[k * 4 + c] = on ? 40 : 186; } a[k * 4 + 3] = b[k * 4 + 3] = 255; }
  const r = squareMask(a, b, W, t); assert.deepEqual(r.shift, [6, 6, 6]); assert.ok(r.changed > 0.95); assert.equal(r.mask[105 * W + 100], 255); assert.equal(r.mask[10 * W + 10], 0); assert.equal(r.mask[190 * W + 100], 0);
  assert.ok(squareMask(a, a, W, t).changed < 0.01);
});
test('a pale product with a shadow tail measures its true width at real photo sizes', () => {
  for (const z of [4, 7, 12]) {                                        // soft edges, as in a real photo
    const w = W * z, h = H * z, a = new Uint8ClampedArray(w * h * 4), soft = 2.5, mix = (d) => Math.min(1, Math.max(0, d / soft + 0.5));
    const box = (x, y, x0, y0, x1, y1) => mix(Math.min(x - x0, x1 - x, y - y0, y1 - y));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const tail = box(x, y, 40 * z, 51.4 * z, 64 * z, 53.6 * z), body = box(x, y, 24 * z, 6 * z, 50 * z, 54 * z), i = (y * w + x) * 4; let c = 217; c += (188 - c) * tail; c += (238 - c) * body;
      a[i] = a[i + 1] = a[i + 2] = c; a[i + 3] = 255;
    }
    const r = cutPlainBackground(a, w, h, 72); assert.ok(r.plain, 'size ' + z); assert.ok(Math.abs(r.box.w / z - 26) <= 3, `size ${z}: ${r.box.w / z}`);
  }
});
test('white bedding on a white background stays, gaps between legs stay open', () => {
  const Z = 6, w = W * Z, h = H * Z, draw = (f) => { const a = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = f(x / Z, y / Z, x, y), i = (y * w + x) * 4; a[i] = c[0]; a[i + 1] = c[1]; a[i + 2] = c[2]; a[i + 3] = 255; } return a; }, wood = [140, 95, 55], white = [253, 253, 253];
  const share = (r) => r.kept * w * h / (r.box.w * r.box.h);
  const bed = cutPlainBackground(draw((x, y, i, j) => (x > 14 && x < 66 && y > 8 && y < 16 ? wood : x > 12 && x < 68 && y > 42 && y < 50 ? wood : x > 13 && x < 67 && y >= 16 && y <= 42 ? (x < 14 || x > 66 ? [225, 225, 226] : [243 - (i + j) % 4, 243 - (i + j) % 4, 244 - (i + j) % 4]) : white)), w, h, 72);
  assert.ok(share(bed) > 0.8, `bed ${share(bed)}`);
  const table = cutPlainBackground(draw((x, y) => (x > 12 && x < 68 && ((y > 14 && y < 20) || (y >= 20 && y < 50 && (x < 17 || x > 63))) ? wood : white)), w, h, 72);
  assert.ok(share(table) < 0.45, `table ${share(table)}`);
});
