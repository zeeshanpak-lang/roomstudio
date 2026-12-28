import { makeScale, itemBox, grow, squareAround, defaultSpots, fitMessage, sizeText, inch } from './geometry.js';
import { cutPlainBackground } from './cutout.js';
import { checkPicture, blendMask, squareMask, photoWarning } from './verify.js';
import { buildPrompt } from './prompts.js';
import { fillFromBeside } from './patch.js';
import { readColours, wallsFrom, coveredBy, wallsFromTaps, patchAt, softEdge, presentColour, paintOver, askSize, hexToRgb, COLOURS } from './paint.js';
import { newCanvas, loadImage, readPhoto, pixels, toBlob, toBase64, saveFile, canShare, keep } from './photo.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const app = $('#app'), pick = $('#pick'), snap = $('#snap'), dlg = $('#dlg'), stepsNav = $('#steps');
const touch = matchMedia('(pointer:coarse)').matches;
const ICON = {
  cam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.6"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 16v4h16v-4"/></svg>',
};

const KINDS = {
  sofa: { t: 'Sofa', w: 84, h: 36, m: 'floor' }, bed: { t: 'Bed', w: 66, h: 45, m: 'floor' }, dining: { t: 'Dining table', w: 78, h: 36, m: 'floor' }, table: { t: 'Table', w: 48, h: 30, m: 'floor' },
  chair: { t: 'Chair', w: 28, h: 36, m: 'floor' }, wardrobe: { t: 'Wardrobe', w: 48, h: 78, m: 'floor' }, picture: { t: 'Wall picture (scenery)', w: 36, h: 24, m: 'wall' }, mirror: { t: 'Mirror', w: 24, h: 36, m: 'wall' },
  tv: { t: 'LED TV', w: 37.5, h: 22, m: 'wall' }, ac: { t: 'Split AC', w: 36, h: 12, m: 'wall' }, fridge: { t: 'Fridge', w: 26, h: 66, m: 'floor' }, washer: { t: 'Washing machine', w: 24, h: 36, m: 'floor' },
  dispenser: { t: 'Water dispenser', w: 12, h: 38, m: 'floor' }, inverter: { t: 'Inverter', w: 12, h: 8, m: 'wall' }, plant: { t: 'Plant or lamp', w: 18, h: 48, m: 'floor' }, other: { t: 'Something else', w: 36, h: 36, m: 'floor' },
};
const REFS = { door: { t: 'Door, 7 ft', cm: 213.4 }, ceiling: { t: 'Floor to ceiling, 10 ft', cm: 304.8 }, switch: { t: 'Floor to switchboard, 4 ft', cm: 121.9 }, own: { t: 'I will type it', cm: 200 } };
// The owner can still make AI pictures by hand: add ?hand to the address. Customers never see it.
const HAND = !!window.claude || new URLSearchParams(location.search).has('hand');
const STEPS = [['room', 'Room'], ['item', 'Item'], ['place', 'Place'], ['result', 'Picture']];

const S = { step: 'home', mode: 'add', room: null, ref: null, item: null, place: null, spots: [], spot: 0, results: [], show: 0, ai: { on: false, left: 0 }, unit: 'in', sample: false, busy: null, haveCm: null, paint: null, hex: null, shop: null, run: 0, last: null, warn: null };
let products = [];

/* ---------- small helpers ---------- */
let toastTimer;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), Math.max(3200, t.length * 60)); }
const scale = () => makeScale(S.ref);
const boxNow = () => itemBox(S.item, S.place, scale());
const unitText = (cm) => (S.unit === 'in' ? String(+inch(cm).toFixed(1)) : String(Math.round(cm)));
const toCm = (v) => (S.unit === 'in' ? v * 2.54 : v);
const go = (step, push = true) => { S.step = step; if (push) try { history.pushState({ step }, ''); } catch { /* not allowed here */ } draw(); if (step !== 'home') remember(); };
addEventListener('popstate', (e) => { const s = e.state?.step || 'home'; closeDlg(); if (s === 'home' || ready(s)) { S.step = s; draw(); } });
const ready = (s) => ({ room: !!S.room, item: !!S.room && !!S.ref, place: !!S.room && !!S.item?.cut && !!S.place, result: S.results.length > 0 }[s]);
const closeDlg = () => { if (dlg.open) dlg.close(); };
dlg.addEventListener('close', () => { dlg.stream?.getTracks().forEach((t) => t.stop()); dlg.stream = null; dlg.innerHTML = ''; });
dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) closeDlg(); });

let keepTimer;
function remember() {
  clearTimeout(keepTimer);
  keepTimer = setTimeout(async () => {
    if (!S.room || S.sample) return;
    try { S.room.blob ||= await toBlob(S.room.first, 0.93); await keep.put({ room: S.room.blob, ratio: S.room.ratio, ref: S.ref, walls: S.room.walls || null, results: S.results.slice(0, 8).map(({ blob, label, note, at, quick, ai, slug, paint, parts, cover }) => ({ blob, label, note, at, quick, ai, slug, paint, parts, cover })) }); } catch { /* private window or full: the app still works */ }
  }, 500);
}

/* ---------- getting photos ---------- */
let want = 'room';
function choose(kind) { want = kind; pick.value = ''; pick.click(); }
function camera(kind) { want = kind; if (touch) { snap.value = ''; snap.click(); } else webcam(); }
pick.onchange = () => pick.files[0] && take(pick.files[0]);
snap.onchange = () => snap.files[0] && take(snap.files[0]);
async function webcam() {
  dlg.innerHTML = `<div class="in"><h2>Take a photo</h2><video playsinline muted></video><p class="note" id="camnote" hidden></p><div class="row"><button class="btn main" id="shoot" disabled>${ICON.cam}Take it</button><button class="btn" data-close>Cancel</button></div></div>`;
  dlg.showModal();
  const sorry = (t) => { const n = $('#camnote'); if (!n) return; n.hidden = false; n.innerHTML = `${esc(t)} <button class="link" id="camup">Upload a photo instead</button>`; $('#camup').onclick = () => { closeDlg(); choose(want); }; };
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('none');
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1440 } } });
    if (!dlg.open) return stream.getTracks().forEach((t) => t.stop());
    dlg.stream = stream; const v = $('video', dlg); v.srcObject = stream; await v.play();
    const b = $('#shoot'); b.disabled = false;
    b.onclick = async () => { const c = newCanvas(v.videoWidth, v.videoHeight); c.getContext('2d').drawImage(v, 0, 0); const f = await toBlob(c, 0.95); closeDlg(); take(f); };
  } catch (e) { sorry(e.name === 'NotFoundError' ? 'No camera was found on this computer.' : e.name === 'NotAllowedError' ? 'The camera is blocked. If you have just allowed it, close this and press the camera button once more.' : 'The camera is not available here.'); }
}
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (!f) return; want = S.step === 'item' && S.mode === 'add' ? 'item' : 'room'; take(f); });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (!f) return; want = S.step === 'item' && S.mode === 'add' ? 'item' : 'room'; take(f); });

async function take(file) {
  try {
    if (want === 'result') return await bringBack(file);
    if (want === 'item') return await setProductPhoto(await readPhoto(file, { max: 1000 }));
    const p = await readPhoto(file, { fitRatio: true });
    S.sample = false; useRoom(p); go('room'); findDoor();
  } catch (e) { toast(e.message || 'That photo could not be used. Please try another one.'); }
}
function useRoom(p) {
  S.run++; S.room = p; p.first = p.canvas; p.parts = []; p.cover = null; S.paint = null; S.busy = null; S.results = []; S.spots = []; S.place = null; if (S.mode !== 'add') { S.mode = 'add'; S.item = null; }
  S.warn = photoWarning(pixels(p.canvas, 320, 320 * p.h / p.w), 320, Math.round(320 * p.h / p.w));
  const { w, h } = p; S.ref = { kind: 'door', cm: REFS.door.cm, x1: w * 0.6, y1: h * 0.3, x2: w * 0.6, y2: h * 0.76, touched: false };
}
async function example() {
  try {
    const img = await loadImage('img/room.jpg'), c = newCanvas(img.naturalWidth, img.naturalHeight); c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
    S.mode = 'add'; S.item = null; S.sample = true; useRoom({ canvas: c, w: c.width, h: c.height, ratio: '4:3' }); S.warn = null;
    const k = c.width / 777; Object.assign(S.ref, { x1: 618 * k, y1: 163 * k, x2: 618 * k, y2: 460 * k, touched: true });
    go('room');
  } catch { toast('The example could not be loaded. Please check your connection.'); }
}

/* ---------- talking to the server ---------- */
async function api(path, body) {
  let r;
  try { r = await fetch(`api/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); } catch { throw Object.assign(new Error('You seem to be offline. Please check your connection and try again.'), { code: 'offline' }); }
  let j; try { j = await r.json(); } catch { throw Object.assign(new Error('The picture service did not answer properly. Please try again.'), { code: 'bad' }); }
  if (!r.ok) throw Object.assign(new Error(j.message || 'Something went wrong. Please try again.'), { code: j.error });
  return j;
}
const FREE_A_DAY = 10;                       // free AI pictures one person can make in a day
const tries = {
  day: () => new Date().toISOString().slice(0, 10),
  used() { try { const v = JSON.parse(localStorage.getItem('rs-tries')); return v?.d === this.day() ? v.n : 0; } catch { return this.n || 0; } },
  add(by) { this.n = Math.max(0, this.used() + by); try { localStorage.setItem('rs-tries', JSON.stringify({ d: this.day(), n: this.n })); } catch { /* private window */ } },
  left() { return Math.max(0, FREE_A_DAY - this.used()); },
};
async function status() {
  S.ai = { on: false, left: 0, how: 'off' };
  try { const s = await api('status'); if (s.ai === true) { S.ai = { on: true, left: s.left ?? 0, how: 'google' }; return; } } catch { /* no server here */ }
  try { const r = await fetch('ai/status'); if (r.ok && (await r.json()).free === true) S.ai = { on: true, left: tries.left(), how: 'free' }; } catch { /* no free AI here */ }
}
// The free AI is good at adding things but not at moving them, so moving uses the simple way.
const aiReady = () => S.ai.on && !(S.ai.how === 'free' && S.mode === 'move');
const looks = () => S.ai.on && S.ai.how === 'google';   // finding doors and places is only in the Google version

async function findDoor() {
  if (!looks() || S.sample) return;
  const run = S.run, room = S.room;
  try {
    const a = await api('look', { room: toBase64(room.canvas, 1024, 0.8), item: { name: 'sofa', wCm: 213, hCm: 90, mount: 'floor' } });
    const d = a.door;
    if (run !== S.run || S.ref.touched || !d?.found || !(d.bottom_y - d.top_y > 120) || d.bottom_y > 1000) return;
    Object.assign(S.ref, { x1: d.x / 1000 * room.w, x2: d.x / 1000 * room.w, y1: d.top_y / 1000 * room.h, y2: d.bottom_y / 1000 * room.h, found: true });
    if (S.step === 'room') { draw(); toast('I found your door. Check that the line runs from its top to the floor.'); }
  } catch { /* the customer can mark it by hand */ }
}
async function findSpots() {
  S.spots = defaultSpots(S.item, scale(), S.ref, S.room.w, S.room.h); useSpot(0);
  if (S.sample && S.mode === 'add') { const k = S.room.w / 777, s = S.item.mount === 'wall' ? { x: 354.5 * k, y: 250 * k, floorY: 420 * k } : { x: 318 * k, y: 459 * k, floorY: 459 * k }; S.spots = [{ label: 'By the window', ...s }, ...S.spots.slice(1)]; if (S.item.mount === 'wall') S.spots[0].label = 'Middle of the wall'; useSpot(0); }
  if (S.sample && S.mode === 'move') { const k = S.room.w / 777; S.spots = [{ label: 'Corner by the window', x: 274 * k, y: 418 * k, floorY: 418 * k }, ...S.spots.slice(1)]; useSpot(0); }
  if (!looks() || S.sample || S.mode === 'move') return;
  const run = S.run, item = S.item;
  try {
    const a = await api('look', { room: toBase64(S.room.canvas, 1024, 0.8), item: plainItem() });
    if (run !== S.run || item !== S.item || !Array.isArray(a.spots)) return;
    const good = a.spots.filter((s) => [s.x, s.y, s.floor_y].every((v) => v >= 0 && v <= 1000)).slice(0, 3)
      .map((s) => ({ label: String(s.label || 'Good place').slice(0, 28), x: s.x / 1000 * S.room.w, y: s.y / 1000 * S.room.h, floorY: (item.mount === 'wall' ? s.floor_y : s.y) / 1000 * S.room.h }))
      .filter((s) => { const b = itemBox(item, s, scale()); return b.x > -b.w * 0.15 && b.x + b.w < S.room.w + b.w * 0.15 && b.y > -b.h * 0.1; });
    if (!good.length) return;
    S.spots = good; if (!S.moved) useSpot(0);
    if (S.step === 'place') draw();
  } catch { /* the three simple spots stay */ }
}
function useSpot(i) { const s = S.spots[i]; S.spot = i; S.place = { x: s.x, y: s.y, floorY: s.floorY }; }
const plainItem = () => ({ name: S.item.name || KINDS[S.item.kind]?.t, wCm: S.item.wCm, hCm: S.item.hCm, mount: S.item.mount });

/* ---------- the product ---------- */
function newItem(kind = 'sofa') { const k = KINDS[kind]; return { kind, name: '', mount: k.m, wCm: k.w * 2.54, hCm: k.h * 2.54, typedW: false, typedH: false, photo: null, cut: null, strength: 72 }; }
async function setProductPhoto(p, extra) {
  S.item ||= newItem(); Object.assign(S.item, { photo: p.canvas, crop: { x: 0, y: 0, w: p.w, h: p.h }, cut: null }, extra);
  cutProduct(true); S.results = S.results || []; if (S.step !== 'item') go('item'); else draw();
}
function cutProduct(first) {
  const it = S.item, { x, y, w, h } = it.crop, c = newCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(it.photo, x, y, w, h, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height), whole = new Uint8ClampedArray(d.data);
  const r = cutPlainBackground(d.data, c.width, c.height, it.strength);
  it.plain = r.plain;
  if (r.plain) {
    g.putImageData(d, 0, 0); const o = newCanvas(r.box.w, r.box.h); o.getContext('2d', { willReadFrequently: true }).drawImage(c, -r.box.x, -r.box.y); it.cut = o;
    it.inner = { x: x + r.box.x, y: y + r.box.y, w: r.box.w, h: r.box.h };
  } else { d.data.set(whole); g.putImageData(d, 0, 0); it.cut = c; it.inner = { x, y, w, h }; }
  if (!it.typedH) it.hCm = clamp(it.wCm * it.cut.height / it.cut.width, 5, 500);
  it.url = it.cut.toDataURL('image/png');
  if (first && it.plain) {                  // bring the crop box in close, so its corners are easy to grab
    const pw = it.photo.width, ph = it.photo.height, m = Math.max(it.inner.w, it.inner.h) * 0.05, x0 = Math.max(0, it.inner.x - m), y0 = Math.max(0, it.inner.y - m);
    it.crop = { x: x0, y: y0, w: Math.min(pw, it.inner.x + it.inner.w + m) - x0, h: Math.min(ph, it.inner.y + it.inner.h + m) - y0 };
  }
  if (first && !it.plain) S.cropHint = true; else if (it.plain) S.cropHint = false;
}
async function useProduct(p) {
  try {
    const img = await loadImage(p.image), c = newCanvas(img.naturalWidth, img.naturalHeight); c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
    S.mode = 'add'; S.item = newItem(KINDS[p.kind] ? p.kind : 'other');
    await setProductPhoto({ canvas: c, w: c.width, h: c.height }, { name: p.name, mount: p.mount === 'wall' ? 'wall' : 'floor', wCm: p.widthIn * 2.54, hCm: p.heightIn * 2.54, typedW: true, typedH: true, slug: p.slug });
  } catch { toast('That product photo could not be loaded.'); }
}
function startMove() {
  S.mode = 'move'; S.place = null; const { w, h } = S.room, k = w / 777;
  S.item = { kind: 'other', name: S.sample ? 'white wall inverter with its cable and the battery on the floor below it' : '', mount: 'floor', from: S.sample ? { x: 434 * k, y: 252 * k, w: 60 * k, h: 206 * k } : { x: w * 0.38, y: h * 0.4, w: w * 0.24, h: h * 0.32 } };
  draw();
}
function finishMove() {
  const it = S.item, f = it.from, foot = it.mount === 'wall' ? Math.max(f.y + f.h, S.ref.y2) : f.y + f.h, s = scale().at(foot);
  it.wCm = f.w / s; it.hCm = f.h / s;
  const c = newCanvas(f.w, f.h); c.getContext('2d').drawImage(S.room.canvas, -f.x, -f.y); it.cut = c; it.url = c.toDataURL('image/jpeg', 0.9);
}

/* ---------- making the real picture ---------- */
function guide() {
  const { canvas, w, h } = S.room, c = newCanvas(w, h), g = c.getContext('2d'), b = boxNow(); g.drawImage(canvas, 0, 0); g.lineWidth = Math.max(4, w / 260);
  if (S.mode === 'move') { const f = S.item.from; g.strokeStyle = '#00a2ff'; g.strokeRect(f.x, f.y, f.w, f.h); }
  g.fillStyle = 'rgba(255,0,255,.55)'; g.strokeStyle = '#ff00ff'; g.fillRect(b.x, b.y, b.w, b.h); g.strokeRect(b.x, b.y, b.w, b.h);
  return c;
}
function productForAi() { const { photo, crop } = S.item, c = newCanvas(crop.w, crop.h); c.getContext('2d').drawImage(photo, -crop.x, -crop.y); return c; }

// Check the AI picture, then keep the customer's own photo everywhere outside the changed area.
function finish(img) {
  const { canvas, w, h } = S.room, target = boxNow(), move = S.mode === 'move', raw = move ? [S.item.from, target] : [target];
  const areas = raw.map((b) => grow(b, w, h));
  const W = 480, H = Math.round(480 * h / w), k = W / w, small = (b) => ({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k });
  const check = checkPicture(pixels(canvas, W, H), pixels(img, W, H), W, H, areas.map(small), move ? null : small(target), move ? raw.map(small) : []);
  const out = newCanvas(w, h), g = out.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h);
  if (!check.problems.includes('room-changed')) {
    if (check.shift.some((v) => Math.abs(v) > 1)) { const d = g.getImageData(0, 0, w, h), p = d.data, [r, gg, b] = check.shift; for (let i = 0; i < p.length; i += 4) { p[i] -= r; p[i + 1] -= gg; p[i + 2] -= b; } g.putImageData(d, 0, 0); }
    const mw = 320, mh = Math.round(320 * h / w), q = mw / w, m = newCanvas(mw, mh), mg = m.getContext('2d'), md = mg.createImageData(mw, mh);
    const alpha = blendMask(pixels(canvas, mw, mh), pixels(img, mw, mh), mw, mh, areas.map((r) => ({ x: r.x * q, y: r.y * q, w: r.w * q, h: r.h * q })), check.shift);
    for (let i = 0; i < alpha.length; i++) md.data[i * 4 + 3] = alpha[i];
    mg.putImageData(md, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0, w, h);
    g.globalCompositeOperation = 'destination-over'; g.drawImage(canvas, 0, 0); g.globalCompositeOperation = 'source-over';
  }
  return { canvas: out, check, at: Math.round(clamp(Math.min(...areas.map((a) => a.x)) / w * 100 - 1, 4, 60)) };
}
const SAY = { 'nothing-changed': 'the item may be missing or barely visible', 'room-changed': 'other parts of the room may have changed', 'marker-left': 'some of the marking colour may still show', 'wrong-size': 'the size may be off' };
async function addResult({ canvas, check, at }, extra = {}) {
  const [mw, mh] = smallSize(S.room.w, S.room.h, MASK), hides = coveredBy(readColours(pixels(S.room.canvas, mw, mh), mw, mh), readColours(pixels(canvas, mw, mh), mw, mh)), cover = S.room.cover ? hides.map((v, k) => (v || S.room.cover[k] ? 1 : 0)) : hides;
  const blob = await toBlob(canvas), it = S.item, spot = S.moved ? 'your own spot' : (S.spots[S.spot]?.label || 'your own spot');
  const note = check.ok ? '' : `Look closely at this one: ${check.problems.map((p) => SAY[p]).join(', and ')}.`;
  S.results.unshift({ blob, at, url: URL.createObjectURL(blob), label: `${S.mode === 'move' ? 'Moved' : it.name || KINDS[it.kind].t}, ${spot[0].toLowerCase()}${spot.slice(1)}`, note, slug: it.slug, cover, parts: [...S.room.parts, S.mode === 'move' ? 'one item moved' : it.name || KINDS[it.kind].t], ...extra }); S.show = 0;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function makeReal() {
  if (S.busy) return;
  if (!looks() && samplePicture()) return showSample();
  if (!aiReady()) return HAND ? byHand() : quickResult();
  if (S.ai.how === 'free') return makeFree();
  const run = S.run; S.busy = { t: 'Making your picture', p: 8 }; draw();
  const tick = setInterval(() => { if (!S.busy) return; S.busy.p = Math.min(94, S.busy.p + (94 - S.busy.p) * 0.07); const r = $('.rule'); if (r) r.style.setProperty('--w', S.busy.p + '%'); }, 1000);
  try {
    const body = { mode: S.mode, ratio: S.room.ratio, room: toBase64(S.room.canvas, 1600, 0.9), guide: toBase64(guide(), 1600, 0.88), item: plainItem() };
    if (S.mode === 'add') body.product = toBase64(productForAi(), 1000, 0.9);
    let best = null, ticket;
    for (let i = 0; i < 2; i++) {
      let a;
      try { a = await api('render', { ...body, ticket }); } catch (e) { if (best) break; throw e; }
      if (run !== S.run) return;
      S.ai.left = a.left; ticket = a.ticket;
      const done = finish(await loadImage(`data:${a.mime};base64,${a.image}`));
      if (!best || done.check.problems.length < best.check.problems.length) best = done;
      if (best.check.ok) break;
      if (i === 0) { S.busy.t = 'That one had a mistake, so I am making it again for free'; S.busy.p = 12; draw(); }
    }
    if (run !== S.run) return;
    await addResult(best); S.busy = null; go('result');
  } catch (e) {
    if (run !== S.run) return;
    S.busy = null; if (e.code === 'off') S.ai.on = false; if (e.code === 'person-full') S.ai.left = 0; draw(); toast(e.message);
  } finally { clearInterval(tick); }
}
// The free AI: send one square part of the room, then put only the product back into the customer's photo.
async function makeFree() {
  const run = S.run, it = S.item, { canvas, w, h } = S.room, target = boxNow(), sq = squareAround(target, w, h);
  S.busy = { t: 'Making your picture', p: 12 }; draw();
  const tick = setInterval(() => { if (!S.busy) return; S.busy.p = Math.min(94, S.busy.p + (94 - S.busy.p) * 0.2); $('.rule')?.style.setProperty('--w', S.busy.p + '%'); }, 1000);
  const part = (paint) => { const c = newCanvas(500, 500), g = c.getContext('2d'), k = 500 / sq.s; g.imageSmoothingQuality = 'high'; g.drawImage(canvas, sq.x, sq.y, sq.s, sq.s, 0, 0, 500, 500); if (paint) g.drawImage(it.cut, (target.x - sq.x) * k, (target.y - sq.y) * k, target.w * k, target.h * k); return c; };
  const shop = (() => { const { photo, crop } = it, k = 500 / Math.max(crop.w, crop.h), c = newCanvas(Math.max(64, crop.w * k), Math.max(64, crop.h * k)), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(photo, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w * k, crop.h * k); return c; })();
  try {
    const files = await Promise.all([part(), part(true), shop].map((c) => toBlob(c, 0.95)));
    let best = null;
    for (let i = 0; i < 2; i++) {
      const f = new FormData(); ['room', 'guide', 'product'].forEach((k, n) => f.append(k, files[n], k + '.jpg'));
      f.append('name', it.name || KINDS[it.kind].t); f.append('kind', it.kind); f.append('mount', it.mount); f.append('seed', String(1 + Math.floor(Math.random() * 900)));
      let a;
      try { a = await sendPicture(f); } catch (e) { if (best) break; throw e; }
      if (run !== S.run) return;
      const done = finishFree(await loadImage(`data:image/jpeg;base64,${a.image}`), target, sq);
      if (!best || done.check.problems.length < best.check.problems.length) best = done;
      if (best.check.ok) break;
    }
    if (run !== S.run) return;
    tries.add(1); S.ai.left = tries.left();
    await addResult(best, { ai: 'free' }); S.busy = null; go('result');
  } catch (e) {
    if (run !== S.run) return;
    S.busy = null; if (e.code === 'site-full' || e.code === 'person-full') S.ai = { on: false, left: 0, how: 'off' };
    draw(); toast(e.code === 'site-full' || e.code === 'person-full' ? `${e.message} You can still see a simple before and after.` : e.message);
  } finally { clearInterval(tick); }
}
async function sendPicture(form) {             // mobile connections drop now and then, so try up to three times
  for (let i = 0; ; i++) {
    let r = null;
    try { r = await fetch('ai/picture', { method: 'POST', body: form, signal: AbortSignal.timeout?.(60000) }); } catch { if (i === 2) throw Object.assign(new Error('The connection dropped. Please check your internet and try again.'), { code: 'offline' }); await wait(1200); continue; }
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.image) return j;
    // Cloudflare counts its free units over about the last 24 hours, so no exact time is promised here
    throw Object.assign(new Error(j.error === 'site-full' ? 'The free AI pictures are used up for now. Please try again in a few hours.' : j.message || 'The picture service did not answer. Please try again.'), { code: j.error });
  }
}
function finishFree(img, target, sq) {
  const { canvas, w, h } = S.room, W = 400, k = W / sq.s, t = { x: (target.x - sq.x) * k, y: (target.y - sq.y) * k, w: target.w * k, h: target.h * k };
  const before = newCanvas(sq.s, sq.s); before.getContext('2d').drawImage(canvas, -sq.x, -sq.y);
  const { mask, shift, changed } = squareMask(pixels(before, W, W), pixels(img, W, W), W, t, { left: sq.x <= 0, top: sq.y <= 0, right: sq.x + sq.s >= w, bottom: sq.y + sq.s >= h });
  const c = newCanvas(sq.s, sq.s), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, sq.s, sq.s);
  const d = g.getImageData(0, 0, sq.s, sq.s), p = d.data; for (let i = 0; i < p.length; i += 4) { p[i] -= shift[0]; p[i + 1] -= shift[1]; p[i + 2] -= shift[2]; } g.putImageData(d, 0, 0);
  const m = newCanvas(W, W), mg = m.getContext('2d'), md = mg.createImageData(W, W); for (let i = 0; i < mask.length; i++) md.data[i * 4 + 3] = mask[i]; mg.putImageData(md, 0, 0);
  g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0, sq.s, sq.s);
  const out = newCanvas(w, h), o = out.getContext('2d'); o.drawImage(canvas, 0, 0); o.drawImage(c, sq.x, sq.y);
  const problems = changed < 0.12 ? ['nothing-changed'] : [];
  return { canvas: out, check: { problems, ok: !problems.length }, at: Math.round(clamp(target.x / w * 100 - 5, 4, 60)) };
}
// Free before and after, made on the customer's own device. No AI.
function quickCanvas() {
  const { canvas, w, h } = S.room, c = newCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(canvas, 0, 0);
  if (S.mode === 'move') { const d = g.getImageData(0, 0, w, h); fillFromBeside(d.data, w, h, S.item.from); g.putImageData(d, 0, 0); }
  paintInto(g, 1); return c;
}
async function quickResult() {
  const b = boxNow();
  try { await addResult({ canvas: quickCanvas(), check: { ok: true, problems: [] }, at: Math.round(clamp(Math.min(b.x, S.item.from?.x ?? b.x) / S.room.w * 100 - 4, 4, 60)) }, { quick: true }); go('result'); } catch (e) { toast(e.message); }
}
const samplePicture = () => (!S.sample || S.room.parts.length ? null : S.mode === 'move' ? 'room-move' : { 'led-43': 'room-tv', 'green-sofa': 'room-sofa' }[S.item?.slug] || null);
async function showSample() {
  const file = samplePicture();
  S.moved = false; useSpot(0); S.busy = { t: 'Opening the picture', p: 60 }; draw(); await wait(500);
  try { const d = finish(await loadImage(`img/${file}.jpg`)); await addResult(d, { sample: true }); S.busy = null; go('result'); } catch { S.busy = null; draw(); toast('The example picture could not be loaded.'); }
}

/* ---------- trying paint colours ---------- */
const MASK = 640;                            // walls are worked out at this size, then fitted to the photo's edges
const smallSize = (w, h, max) => { const k = Math.min(1, max / Math.max(w, h)); return [Math.round(w * k), Math.round(h * k)]; };
async function startPaint() {
  S.mode = 'paint'; S.item = null; S.place = null; S.hex ||= COLOURS[7][1];
  if (S.paint?.of === S.room.canvas) return draw();
  S.paint = null; const run = ++S.run, room = S.room, [w, h] = smallSize(room.w, room.h, MASK), photo = (c) => pixels(c, w, h);
  let mask = null, how = 'ai';
  try {
    if (room.walls?.w === w && room.walls.h === h) mask = room.walls.mask;
    else if (S.sample) { const p = pixels(await loadImage('img/room-walls.png'), w, h); mask = new Uint8Array(w * h); for (let k = 0; k < mask.length; k++) mask[k] = p[k * 4] > 127 ? 1 : 0; }
    else if (S.ai.on && S.ai.how === 'free' && S.ai.left > 0) mask = await askForWalls(room, w, h, run);
    if (run !== S.run) return;
  } catch (e) {
    if (run !== S.run) return;
    toast(e.code === 'site-full' || e.code === 'person-full' ? `${e.message} You can still tap the walls yourself.` : `${e.message} Or tap the walls yourself.`);
  }
  S.busy = null;
  if (mask) room.walls = { w, h, mask }; else { how = 'tap'; mask = new Uint8Array(w * h); }
  const col = readColours(photo(room.canvas), w, h);
  if (how === 'ai' && room.cover) mask = mask.map((v, k) => (v && !room.cover[k] ? 1 : 0));
  const [W, H] = smallSize(room.w, room.h, 960), px = pixels(room.canvas, W, H);
  S.paint = { of: room.canvas, how, w, h, col, base: mask, taps: [], W, H, px, L: readColours(px, W, H).L };
  markWalls(); draw(); remember();
}
async function askForWalls(room, w, h, run) {
  S.busy = { t: 'Finding your walls', p: 14, note: 'This is needed once for each photo. After that, every colour is instant.' }; draw();
  const tick = setInterval(() => { if (!S.busy) return; S.busy.p = Math.min(94, S.busy.p + (94 - S.busy.p) * 0.22); $('.rule')?.style.setProperty('--w', S.busy.p + '%'); }, 1000);
  try {
    const [a, b] = smallSize(room.w, room.h, 500), c = newCanvas(a, b), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(room.first, 0, 0, a, b);
    const f = new FormData(), size = askSize(room.w, room.h); f.append('task', 'walls'); f.append('room', await toBlob(c, 0.95), 'room.jpg'); f.append('width', size.w); f.append('height', size.h); f.append('seed', String(1 + Math.floor(Math.random() * 900)));
    const r = await sendPicture(f); if (run !== S.run) return null;
    tries.add(1); S.ai.left = tries.left();
    const px = pixels(room.first, w, h), mask = wallsFrom(pixels(await loadImage(`data:image/jpeg;base64,${r.image}`), w, h), px, readColours(px, w, h));
    if (!mask) toast('I could not find the walls in this photo. Tap them yourself.');
    return mask;
  } finally { clearInterval(tick); if (run === S.run) S.busy = null; }
}
function markWalls() {                        // the walls, plus and minus whatever was tapped, with soft edges
  const p = S.paint, byTap = p.how === 'tap', m = byTap ? wallsFromTaps(p.col, p.taps) : p.base.slice();
  if (!byTap) for (const t of p.taps) { t.patch ||= patchAt(p.col, t); for (let k = 0; k < m.length; k++) if (t.patch[k]) m[k] = t.add ? 1 : 0; }
  const up = new Uint8Array(p.W * p.H); for (let y = 0; y < p.H; y++) { const v = Math.min(p.h - 1, Math.floor(y * p.h / p.H)) * p.w; for (let x = 0; x < p.W; x++) up[y * p.W + x] = m[v + Math.min(p.w - 1, Math.floor(x * p.w / p.W))]; }
  p.mask = m; p.soft = softEdge(up, p.L, p.W, p.H); p.now = presentColour(p.px, p.soft, p.W * p.H);
}
function showPaint(canvas) {
  const p = S.paint; if (!p || !canvas) return;
  const c = newCanvas(p.W, p.H), g = c.getContext('2d'), d = g.createImageData(p.W, p.H); d.data.set(p.px);
  if (p.now) paintOver(d.data, p.W, p.H, p.soft, p.W, p.H, p.now, hexToRgb(S.hex));
  g.putImageData(d, 0, 0); const o = canvas.getContext('2d'); o.imageSmoothingQuality = 'high'; o.drawImage(c, 0, 0, canvas.width, canvas.height);
}
const colourName = () => COLOURS.find(([, h]) => h === S.hex)?.[0] || S.hex.toUpperCase();
async function usePaint() {
  const p = S.paint; if (!p?.now) return toast('Tap the wall you want to paint first.');
  const { canvas, w, h } = S.room, c = newCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(canvas, 0, 0);
  const d = g.getImageData(0, 0, w, h); paintOver(d.data, w, h, p.soft, p.W, p.H, p.now, hexToRgb(S.hex)); g.putImageData(d, 0, 0);
  const name = colourName(), blob = await toBlob(c);
  S.results.unshift({ blob, at: 50, url: URL.createObjectURL(blob), label: `Walls in ${name}`, note: '', paint: S.hex, cover: S.room.cover, parts: [...S.room.parts.filter((t) => !t.endsWith(' walls')), `${name} walls`] }); S.show = 0; go('result');
}
function drawPaint(tabs) {
  const { room, paint: p } = S, on = !!p?.now;
  layout({
    stage: S.busy ? `<div class="busy"><b>${esc(S.busy.t)}</b><div class="rule" style="--w:${S.busy.p}%"></div><span>${esc(S.busy.note)}</span></div>` : '', tools: S.busy ? '' : icons.retake,
    side: `${tabs}<h2>${on || !p ? 'Pick a wall colour' : 'Tap your wall'}</h2><p>${on || !p ? 'Tap a colour and see it on your wall. Tap the photo to leave something out, or to add a door or ceiling.' : 'Tap each wall in the photo. If the paint runs onto the ceiling or the floor, tap there once to leave it out.'}</p>
      <div class="paints" role="group" aria-label="Wall colours">${COLOURS.map(([n, h]) => `<button data-hex="${h}" aria-pressed="${S.hex === h}"><i style="background:${h}"></i><span>${n}</span></button>`).join('')}</div>
      <div class="one"><label for="code">Any other colour</label><div class="anyc"><input type="color" id="anyhex" value="${esc(S.hex)}" aria-label="Choose any colour"><input type="text" id="code" maxlength="7" autocapitalize="characters" spellcheck="false" value="${esc(S.hex.toUpperCase())}" aria-label="Colour code"></div></div>
      ${p?.taps.length ? '<button class="link" data-a="untap" style="text-align:left">Undo my last tap</button>' : ''}
      <p class="note small">Every screen shows colours a little differently. Try a small tester pot on the wall before you buy the paint.</p>`,
    go: `<button class="btn main" data-a="usepaint" ${S.busy || !on ? 'disabled' : ''}>Use this colour</button>`,
  });
  const c = putCanvas(room.canvas, room.w, room.h); if (S.busy || !p) return;
  showPaint(c); c.style.cursor = 'crosshair';
  c.onclick = (e) => { const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * p.w, y = (e.clientY - r.top) / r.height * p.h, k = Math.min(p.h - 1, Math.floor(y)) * p.w + Math.min(p.w - 1, Math.floor(x)); p.taps.push({ x, y, add: !p.mask[k] }); markWalls(); draw(); };
}
function setHex(h) { S.hex = h.toLowerCase(); document.querySelectorAll('[data-hex]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.hex === S.hex)); if (document.activeElement?.id !== 'code') $('#code').value = S.hex.toUpperCase(); $('#anyhex').value = S.hex; showPaint($('.frame canvas')); }

/* ---------- no AI key yet: make it by hand in Gemini ---------- */
function byHand() {
  const add = S.mode === 'add';
  dlg.innerHTML = `<div class="in"><h2>Make the real picture by hand</h2><p>The automatic AI picture is not switched on here. You can still make it free with the Gemini app, in about a minute.</p>
  <ol><li><p>Save these ${add ? 'three' : 'two'} pictures.</p><div class="row" style="margin-top:8px"><button class="btn" data-s="1">1. Room</button><button class="btn" data-s="2">2. Marked room</button>${add ? '<button class="btn" data-s="3">3. Product</button>' : ''}</div></li>
  <li><p>Open <a href="https://gemini.google.com/app" target="_blank" rel="noopener">gemini.google.com</a>, add them <b>in that order</b>, and paste the instructions.</p><button class="btn" id="copy" style="margin-top:8px">Copy the instructions</button></li>
  <li><p>Save the picture Gemini makes and bring it back here. The app checks it and puts it beside your photo.</p><button class="btn main" id="back" style="margin-top:8px">${ICON.up}Bring the picture back</button></li></ol>
  <button class="link" data-close>Close</button></div>`;
  dlg.showModal();
  dlg.querySelectorAll('[data-s]').forEach((b) => b.onclick = async () => { const n = b.dataset.s; try { await saveFile(await toBlob(n === '1' ? S.room.canvas : n === '2' ? guide() : productForAi(), 0.93), `${n}-${['room', 'marked-room', 'product'][n - 1]}.jpg`); } catch (e) { toast(e?.message?.length > 12 ? e.message : 'The picture was not saved.'); } });
  $('#copy').onclick = async (e) => { const t = buildPrompt({ mode: S.mode, ...plainItem() }); try { await navigator.clipboard.writeText(t); e.target.textContent = 'Copied'; } catch { const a = document.createElement('textarea'); a.value = t; a.rows = 5; a.style.cssText = 'width:100%;margin-top:8px;font-size:14px'; e.target.after(a); a.select(); } };
  $('#back').onclick = () => { closeDlg(); choose('result'); };
}
async function bringBack(file) {
  const url = URL.createObjectURL(file); let img;
  try { img = await loadImage(url); } catch { throw new Error('That picture could not be opened. Please try another one.'); }
  const a = img.naturalWidth / img.naturalHeight, b = S.room.w / S.room.h;
  if (Math.abs(a / b - 1) > 0.04) throw new Error('That picture has a different shape from your room photo. Ask Gemini to keep the same framing, then bring that one back.');
  const d = finish(img); await addResult(d); go('result');
}
/* ---------- drawing the screens ---------- */
let drawn = null;
function draw() {
  const same = drawn === S.step, side = $('.side')?.scrollTop, a = document.activeElement, d = a?.dataset || {}, key = Object.keys(d)[0];
  const find = same && app.contains(a) ? (a.id ? `#${a.id}` : key ? `[data-${key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}="${CSS.escape(d[key])}"]` : null) : null;
  drawScreen();
  if (same) { if (side) $('.side')?.scrollTo(0, side); if (find) $(find, app)?.focus({ preventScroll: true }); } else scrollTo(0, 0);
  drawn = S.step;
}
function drawScreen() {
  document.body.classList.toggle('app', S.step !== 'home');
  stepsNav.hidden = S.step === 'home';
  stepsNav.innerHTML = STEPS.map(([k, t]) => `<button data-go="${k}" ${S.step === k ? 'aria-current="step"' : ''} ${ready(k) && !S.busy ? '' : 'disabled'}>${t}</button>`).join('');
  ({ home: drawHome, room: drawRoom, item: drawItem, place: drawPlace, result: drawResult })[S.step]();
}
stepsNav.onclick = (e) => { const b = e.target.closest('[data-go]'); if (b && !b.disabled) go(b.dataset.go); };
$('#home').onclick = () => { if (S.busy) return toast('Your picture is still being made. One moment.'); go('home'); };

const compare = (before, after, alt, l = 'Before', r = 'After', at = 50) => `<div class="cmp" style="--p:${at}%"><img src="${before}" alt="${esc(alt)}, before"><img class="b" src="${after}" alt="${esc(alt)}, after"><div class="bar"></div><span class="l">${l}</span><span class="r">${r}</span><input type="range" min="0" max="100" value="${at}" step="0.5" aria-label="Slide between before and after"></div>`;
function wireCompare(el) { const i = $('.cmp input', el), c = $('.cmp', el); if (i) i.oninput = () => c.style.setProperty('--p', i.value + '%'); }

function drawHome() {
  const has = S.room && !S.sample;
  app.innerHTML = `<section class="hero"><div class="pitch"><h1>See it in your room before you buy it</h1><p>Take a photo of your room. Then try a new sofa, bed, dining table, TV or wall colour in it.</p>
  ${S.shop ? `<div class="shop" style="background:#fff;color:#171a1c"><img src="${esc(S.shop.image)}" alt=""><div><b>${esc(S.shop.name)}</b><br>${esc(S.shop.shop || '')}${S.shop.price ? `, ${esc(S.shop.price)}` : ''}</div></div>` : ''}
  <div class="row"><button class="btn main" data-a="cam">${ICON.cam}Take a photo of my room</button><button class="btn" data-a="up">${ICON.up}Upload a photo</button></div>
  <div class="row" style="gap:4px 22px">${has ? '<button class="link" data-a="cont">Continue with my last room</button>' : ''}<button class="link" data-a="ex">Try it with an example room</button></div></div>
  <div class="demo">${compare('img/room.jpg', 'img/room-sofa.jpg', 'A drawing room with a green sofa added by the app', 'Your room', 'With the sofa', 20)}<p class="cap">Example room. The sofa was added by AI.</p></div></section>
  <section class="under"><div><b>At its real size</b><p class="soft">Mark one thing you know, like a 7 ft door. The app works out how big the product should look in every part of the room.</p></div>
  <div><b>Your room stays yours</b><p class="soft">Only the area around the product changes. Every other part of the picture is your own photo.</p></div>
  <div><b>New wall colours in a tap</b><p class="soft">See your own walls in any paint colour, with your own light and shadows.</p></div>
  <div><b>Fill the room step by step</b><p class="soft">Paint the walls, then add the bed, the wardrobe and the wall picture. Everything stays in the same room.</p></div>
  <div><b>Move what you already own</b><p class="soft">Draw a box around the inverter, the TV or the fridge and see it on the other side of the room.</p></div></section>
  <footer class="foot"><span>Your photos are kept on this device${S.ai.on ? `, and sent to ${S.ai.how === 'free' ? 'Cloudflare' : 'Google'}\'s AI only when you ask for a picture` : ''}. We do not store them.</span>${has ? '<button class="link" data-a="wipe">Delete my photos from this device</button>' : ''}</footer>`;
  wireCompare(app);
}

const icons = { retake: `<button class="btn" data-a="cam" aria-label="Take the photo again">${ICON.cam}Retake</button><button class="btn" data-a="up" aria-label="Replace the photo">${ICON.up}Replace</button>` };
function layout({ stage, tools = '', side, go: goHtml = '' }) {
  app.innerHTML = `<div class="work"><section class="stage" aria-label="Picture">${tools ? `<div class="tools">${tools}</div>` : ''}<div class="frame">${stage}</div></section><section class="side">${side}<div class="go">${goHtml}</div></section></div>`;
}
let fitted = { w: 1, h: 1 };
function fitFrame(w, h) {
  const st = $('.stage'), f = $('.frame'); if (!st || !f) return;
  const small = innerWidth <= 860, aw = st.clientWidth - (small ? 0 : 36), ah = small ? Math.min(innerHeight * 0.52, aw * h / w) : st.clientHeight - 36;
  const k = Math.min(aw / w, ah / h); f.style.width = Math.round(w * k) + 'px'; f.style.height = Math.round(h * k) + 'px'; fitted = { w, h };
  const c = f.firstElementChild; if (c) { c.style.width = '100%'; c.style.height = '100%'; }
}
addEventListener('resize', () => { if (S.step !== 'home') { fitFrame(fitted.w, fitted.h); over?.paint(); } });
function putCanvas(src, w, h) { const c = newCanvas(w, h); c.getContext('2d').drawImage(src, 0, 0); c.setAttribute('role', 'img'); c.setAttribute('aria-label', S.step === 'item' && S.mode === 'add' ? 'Product photo' : 'Your room'); $('.frame').prepend(c); fitFrame(w, h); return c; }

/* The layer on top of the photo that people drag. paint(u) returns SVG, where u is one screen pixel in photo pixels. */
let over = null;
function overlay(w, h, paint, drag, nudge, label) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.classList.add('over'); svg.tabIndex = 0; svg.setAttribute('role', 'application'); svg.setAttribute('aria-label', label);
  $('.frame').append(svg);
  const u = () => w / (svg.clientWidth || w), at = (e) => { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * w, y: (e.clientY - r.top) / r.height * h }; };
  over = { paint: () => { svg.innerHTML = paint(u()); } }; over.paint();
  let held = null;
  svg.onpointerdown = (e) => { const t = e.target.closest('[data-h]'); if (S.busy || (e.button ?? 0) > 0) return; const p = at(e); held = drag.start(t?.dataset.h || null, p, u()); if (held) { e.preventDefault(); svg.focus({ preventScroll: true }); try { svg.setPointerCapture(e.pointerId); } catch { /* old browser */ } } };
  svg.onpointermove = (e) => { if (!held) return; drag.move(held, at(e)); over.paint(); };
  svg.onpointerup = svg.onpointercancel = () => { if (!held) return; held = null; drag.end?.(); };
  svg.onkeydown = (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d || S.busy) return; e.preventDefault(); const s = w * (e.shiftKey ? 0.002 : 0.01); nudge(d[0] * s, d[1] * s); over.paint(); drag.end?.(); };
}
const T = '#ffd21f', K = '#171a1c';
const pill = (x, y, text, u, w) => { const fs = 15 * u, bw = (text.length * 8.3 + 18) * u, bx = clamp(x - bw / 2, 4 * u, w - bw - 4 * u); return `<g pointer-events="none"><rect x="${bx}" y="${y - 14 * u}" width="${bw}" height="${28 * u}" rx="${6 * u}" fill="${K}"/><text x="${bx + bw / 2}" y="${y + 5.3 * u}" font-size="${fs}" font-weight="650" fill="#fff" text-anchor="middle" font-family="Archivo,sans-serif">${esc(text)}</text></g>`; };
const knob = (x, y, name, u) => `<g data-h="${name}" style="cursor:grab"><circle cx="${x}" cy="${y}" r="${26 * u}" fill="transparent"/><circle cx="${x}" cy="${y}" r="${12 * u}" fill="${T}" stroke="${K}" stroke-width="${3 * u}"/></g>`;
// a strip of measuring tape with a mark every 6 real inches
function tape(x, y, len, s, u) { const th = 11 * u, gap = 15.24 * s; let m = ''; if (gap > 4 * u) for (let i = gap, n = 1; i < len - 1; i += gap, n++) m += `<path d="M${x + i} ${y - th}v${n % 2 ? th * 0.45 : th * 0.75}" stroke="${n % 8 ? K : '#c8261a'}" stroke-width="${1.6 * u}"/>`; return `<g pointer-events="none"><rect x="${x}" y="${y - th}" width="${len}" height="${th}" fill="${T}"/>${m}</g>`; }

function drawRoom() {
  const { room, ref } = S, W = room.w, H = room.h;
  layout({
    stage: '', tools: icons.retake,
    side: `${S.warn ? `<p class="note warn">${S.warn}</p>` : ''}<h2>Mark one thing you know the height of</h2><p>Drag the line so it runs from the <b>top of the door</b> to <b>where it touches the floor</b>. This is how the app gets sizes right.</p>
    <fieldset><legend>What are you marking?</legend><div class="chips">${Object.entries(REFS).map(([k, r]) => `<button data-ref="${k}" aria-pressed="${ref.kind === k}">${r.t}</button>`).join('')}</div></fieldset>
    ${ref.kind === 'own' ? `<div class="one"><label for="refcm">Its height, in ${S.unit === 'in' ? 'inches' : 'centimetres'}</label><input type="number" id="refcm" inputmode="decimal" min="1" value="${unitText(ref.cm)}"></div>` : ''}
    <div><button class="link" data-a="noref" style="text-align:left">I cannot see any of these in my photo</button><br><button class="link" data-a="topaint" style="text-align:left">I only want to try wall colours</button></div>`,
    go: '<button class="btn main" data-a="refok">The line is right</button>',
  });
  putCanvas(room.canvas, W, H);
  overlay(W, H, (u) => {
    const len = Math.hypot(ref.x2 - ref.x1, ref.y2 - ref.y1), a = Math.atan2(ref.y2 - ref.y1, ref.x2 - ref.x1) * 180 / Math.PI;
    return `<g transform="translate(${ref.x1} ${ref.y1}) rotate(${a})">${tape(0, 5.5 * u, len, len / ref.cm, u)}</g>${knob(ref.x1, ref.y1, 'a', u)}${knob(ref.x2, ref.y2, 'b', u)}${pill((ref.x1 + ref.x2) / 2 + 56 * u, (ref.y1 + ref.y2) / 2, sizeText(ref.cm), u, W)}`;
  }, {
    start: (h, p) => { ref.touched = true; const d = (x, y) => Math.hypot(p.x - x, p.y - y); const n = h || (d(ref.x1, ref.y1) < d(ref.x2, ref.y2) ? 'a' : 'b'); const i = n === 'a' ? 1 : 2; return h ? { i, dx: ref['x' + i] - p.x, dy: ref['y' + i] - p.y } : null; },
    move: (o, p) => { ref['x' + o.i] = clamp(p.x + o.dx, 0, W); ref['y' + o.i] = clamp(p.y + o.dy, 0, H); if (ref.y2 - ref.y1 < H * 0.06) { if (o.i === 1) ref.y1 = ref.y2 - H * 0.06; else ref.y2 = ref.y1 + H * 0.06; } },
    end: remember,
  }, (dx, dy) => { ref.x2 = clamp(ref.x2 + dx, 0, W); ref.y2 = clamp(ref.y2 + dy, ref.y1 + H * 0.06, H); ref.touched = true; }, 'Measuring line. Arrow keys move the bottom end.');
}

function drawItem() {
  const move = S.mode === 'move', it = S.item, parts = S.room.parts;
  const tab = (m, t) => `<button data-mode="${m}" aria-pressed="${S.mode === m}" style="flex:1" ${S.busy ? 'disabled' : ''}>${t}</button>`;
  const tabs = `<div class="seg three" role="group" aria-label="What do you want to do?">${tab('add', 'Add an item')}${tab('paint', 'Paint walls')}${tab('move', 'Move an item')}</div>${parts.length ? `<p class="note small">Already in this room: ${esc(parts.join(', '))}. <button class="link" data-a="fresh" style="min-height:0;padding:0">Start again from my own photo</button></p>` : ''}`;
  if (S.mode === 'paint') return drawPaint(tabs);
  if (move) {
    const f = it.from, W = S.room.w, H = S.room.h;
    layout({ stage: '', tools: icons.retake, side: `${tabs}<h2>Draw the box around it</h2><p>Drag the corners so the box holds the whole thing you want to move, with its cables and anything below it.</p>
      <div class="one"><label for="mname">What is it?</label><input type="text" id="mname" maxlength="80" placeholder="For example: inverter with its battery" value="${esc(it.name)}"></div>
      <fieldset><legend>Does it touch the floor?</legend><div class="seg"><button data-mount="floor" aria-pressed="${it.mount === 'floor'}" style="flex:1">Yes, it does</button><button data-mount="wall" aria-pressed="${it.mount === 'wall'}" style="flex:1">Only on the wall</button></div></fieldset>`,
    go: '<button class="btn main" data-a="moveok">Choose the new place</button>' });
    putCanvas(S.room.canvas, W, H);
    boxOverlay(f, W, H, '#2aa7ff', null, 'Box around the item. Arrow keys move it.');
    return;
  }
  const u = S.unit, pr = products.map((p) => `<button data-prod="${esc(p.slug)}">${esc(p.name)}</button>`).join('');
  const have = it?.photo, fit = have && fitMessage(it.wCm, S.haveCm);
  const fitHtml = fit ? `<p class="note ${fit.ok && !fit.tight ? 'good' : 'warn'}" role="status">${fit.ok ? (fit.tight ? `Very tight: only ${sizeSmall(fit.spare)} to spare. Measure again before you buy.` : `It fits, with ${sizeSmall(fit.spare)} to spare.`) : `Too wide by ${sizeSmall(-fit.spare)}.`}</p>` : '';
  layout({
    stage: have ? '' : `<div style="line-height:1.5;padding:28px;text-align:center;display:grid;gap:16px;justify-items:center"><h2>Add a photo of the product</h2><p class="soft" style="max-width:36ch">A shop photo or a screenshot from WhatsApp, Daraz or Instagram works. A plain background is best.</p><div class="row" style="justify-content:center"><button class="btn main" data-a="pup">${ICON.up}Upload photo</button><button class="btn" data-a="pcam">${ICON.cam}Take photo</button></div>${pr ? `<div class="chips" style="justify-content:center">${pr}</div>` : ''}</div>`,
    tools: have ? `<button class="btn" data-a="pcam" aria-label="Take the product photo again">${ICON.cam}Retake</button><button class="btn" data-a="pup" aria-label="Replace the product photo">${ICON.up}Replace</button>` : '',
    side: `${tabs}${have ? `<h2>How big is it?</h2>
      <fieldset><legend>What is it?</legend><div class="chips">${Object.entries(KINDS).map(([k, v]) => `<button data-kind="${k}" aria-pressed="${it.kind === k}">${v.t}</button>`).join('')}</div></fieldset>
      <div class="size"><div><label for="wv">Width</label><input type="number" id="wv" inputmode="decimal" min="1" step="any" value="${unitText(it.wCm)}"></div><div><label for="hv">Height</label><input type="number" id="hv" inputmode="decimal" min="1" step="any" value="${unitText(it.hCm)}"></div><div class="seg" role="group" aria-label="Unit"><button data-unit="in" aria-pressed="${u === 'in'}">in</button><button data-unit="cm" aria-pressed="${u === 'cm'}">cm</button></div></div>
      <p class="small soft" id="sizehint">${it.typedW ? `${sizeText(it.wCm)} wide.` : 'This is only a usual size. Type the real one from the shop.'}</p>
      <fieldset><legend>Where does it go?</legend><div class="seg"><button data-mount="floor" aria-pressed="${it.mount === 'floor'}" style="flex:1">On the floor</button><button data-mount="wall" aria-pressed="${it.mount === 'wall'}" style="flex:1">On the wall</button></div></fieldset>
      <div class="one"><label for="have">Will it fit? Type the width of your space (optional)</label><input type="number" id="have" inputmode="decimal" min="1" step="any" placeholder="Measured with a tape, in ${u === 'in' ? 'inches' : 'cm'}" value="${S.haveCm ? unitText(S.haveCm) : ''}"></div><div id="fit">${fitHtml}</div>
      ${it.plain ? `<div class="one"><label for="tune">Tidy the edges</label><input class="tune" type="range" id="tune" min="0" max="100" value="${it.strength}"></div>` : ''}` : '<h2>What would you like to see?</h2><p>Anything you have a photo of: a sofa, bed, dining table, wardrobe, wall picture, TV, AC or fridge. Add its photo, then type its width, so it appears at its real size.</p>'}`,
    go: have ? '<button class="btn main" data-a="itemok">Put it in my room</button>' : '',
  });
  if (!have) { const f = $('.frame'); f.style.maxWidth = '620px'; return; }
  const W = it.photo.width, H = it.photo.height; putCanvas(it.photo, W, H);
  boxOverlay(it.crop, W, H, T, () => { cutProduct(); drawItem(); }, 'Crop box. Arrow keys move it.', S.cropHint ? 'Drag the corners tight around the product' : '');
}
const sizeSmall = (cm) => (S.unit === 'in' ? `${+inch(cm).toFixed(1)} in` : `${Math.round(cm)} cm`);
function boxOverlay(b, W, H, colour, done, label, hint) {
  const min = W * 0.04;
  overlay(W, H, (u) => `<path d="M0 0H${W}V${H}H0zM${b.x} ${b.y}v${b.h}h${b.w}v${-b.h}z" fill="#000" fill-opacity=".45" fill-rule="evenodd" pointer-events="none"/><rect data-h="m" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="transparent" stroke="${colour}" stroke-width="${3 * u}" style="cursor:move"/>${knob(b.x, b.y, 'nw', u)}${knob(b.x + b.w, b.y, 'ne', u)}${knob(b.x, b.y + b.h, 'sw', u)}${knob(b.x + b.w, b.y + b.h, 'se', u)}${hint ? pill(W / 2, H - 26 * u, hint, u, W) : ''}`, {
    start: (h, p) => (h ? { h, p, o: { ...b } } : null),
    move: ({ h, p, o }, q) => { const dx = q.x - p.x, dy = q.y - p.y; if (h === 'm') { b.x = clamp(o.x + dx, 0, W - o.w); b.y = clamp(o.y + dy, 0, H - o.h); return; }
      let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h; if (h.includes('w')) x0 = clamp(x0 + dx, 0, x1 - min); else x1 = clamp(x1 + dx, x0 + min, W); if (h.includes('n')) y0 = clamp(y0 + dy, 0, y1 - min); else y1 = clamp(y1 + dy, y0 + min, H); Object.assign(b, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); },
    end: () => done?.(),
  }, (dx, dy) => { b.x = clamp(b.x + dx, 0, W - b.w); b.y = clamp(b.y + dy, 0, H - b.h); }, label);
}

function paintInto(g, k) {                    // the free quick view, used for spots and for saving
  const b = boxNow(), it = S.item, move = S.mode === 'move'; g.save(); g.scale(k, k);
  if (it.mount === 'floor' && !move) { g.save(); g.translate(b.x + b.w / 2, b.y + b.h); g.scale(b.w / 2, b.w * 0.05); const r = g.createRadialGradient(0, 0, 0, 0, 0, 1.05); r.addColorStop(0, 'rgba(0,0,0,.5)'); r.addColorStop(0.7, 'rgba(0,0,0,.28)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.beginPath(); g.arc(0, 0, 1.05, 0, 7); g.fill(); g.restore(); }
  if (move && it.soft !== it.cut) { it.softCut = softEdges(it.cut); it.soft = it.cut; }
  g.drawImage(move ? it.softCut : it.cut, b.x, b.y, b.w, b.h); g.restore();
}
function softEdges(src) {
  const { width: w, height: h } = src, c = newCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0);
  const d = g.getImageData(0, 0, w, h), e = Math.max(3, Math.min(w, h) * 0.09);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.data[(y * w + x) * 4 + 3] = 255 * Math.min(1, (x + 1) / e, (w - x) / e, (y + 1) / e, (h - y) / e);
  g.putImageData(d, 0, 0); return c;
}
function drawPlace() {
  const { room, item: it } = S, W = room.w, H = room.h, move = S.mode === 'move';
  const ai = aiReady(), pre = !looks() && samplePicture(), canMake = !ai || pre || S.ai.left > 0;
  layout({
    stage: S.busy ? `<div class="busy"><b>${esc(S.busy.t)}</b><div class="rule" style="--w:${S.busy.p}%"></div><span>This usually takes under a minute. Keep this page open.</span></div>` : '',
    tools: S.busy ? '' : icons.retake,
    side: `<h2>${move ? 'Choose the new place' : 'Choose a place'}</h2><p>Tap a suggestion, or drag the ${move ? 'item' : 'product'} yourself. ${it.mount === 'floor' ? 'It gets bigger as it comes closer to you, as in real life.' : 'Put the round handle where that wall meets the floor.'}</p>
      <div class="spots">${S.spots.map((s, i) => `<button data-spot="${i}" aria-pressed="${!S.moved && i === S.spot}" ${S.busy ? 'disabled' : ''}><canvas></canvas><span>${esc(s.label)}</span></button>`).join('')}</div>
      <p class="note small">${S.ref.guess ? 'You did not mark a door, so this size is a guess.' : 'Sizes come from your marked line and are a close guide, not a measurement.'} Check with a tape before you buy.</p>
      ${pre ? '<p class="small soft">This is the example room. The real picture was made earlier by AI.</p>' : ''}`,
    go: `<button class="btn main" data-a="real" ${S.busy || !canMake ? 'disabled' : ''}>${S.busy ? 'Making it…' : !canMake ? 'No free pictures left today' : ai || pre || HAND ? 'Make it look real' : 'See before and after'}</button>${ai && !pre && canMake && !S.busy ? `<p class="small soft" style="text-align:center">${S.ai.left} free ${S.ai.left === 1 ? 'picture' : 'pictures'} left today</p>` : ''}${S.busy || (!ai && !HAND) ? '' : '<button class="link" data-a="quick" style="padding:0">Save this quick view</button>'}`,
  });
  putCanvas(room.canvas, W, H);
  const nowPlace = S.place, was = S.spot;
  S.spots.forEach((s, i) => { const c = $(`[data-spot="${i}"] canvas`); if (!c) return; c.width = 240; c.height = 180; const g = c.getContext('2d'); S.place = s; const b = boxNow(), zoom = Math.min(1, Math.max(0.42, b.w * 1.9 / W)), vw = W * zoom, vh = vw * 0.75, vx = clamp(b.x + b.w / 2 - vw / 2, 0, W - vw), vy = clamp(b.y + b.h / 2 - vh / 2, 0, Math.max(0, H - vh)), k = 240 / vw; g.translate(-vx * k, -vy * k); g.drawImage(room.canvas, 0, 0, W * k, H * k); paintInto(g, k); });
  S.place = nowPlace; S.spot = was;
  if (S.busy) { over = null; return; }
  overlay(W, H, (u) => {
    const b = boxNow(), p = S.place, wall = it.mount === 'wall', f = move && it.from;
    const label = move ? 'New place' : `${sizeText(it.wCm)} wide`;
    return `${f ? `<rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" fill="#2aa7ff" fill-opacity=".18" stroke="#2aa7ff" stroke-width="${3 * u}" stroke-dasharray="${8 * u} ${6 * u}" pointer-events="none"/>` : ''}
    ${wall ? `<path d="M${p.x} ${b.y + b.h}V${p.floorY}M${p.x - 40 * u} ${p.floorY}h${80 * u}" stroke="${T}" stroke-width="${2.5 * u}" stroke-dasharray="${7 * u} ${6 * u}" fill="none" pointer-events="none"/>` : move ? '' : `<defs><radialGradient id="sh"><stop offset="0" stop-opacity=".5"/><stop offset=".7" stop-opacity=".28"/><stop offset="1" stop-opacity="0"/></radialGradient></defs><ellipse cx="${p.x}" cy="${p.y}" rx="${b.w * 0.52}" ry="${b.w * 0.052}" fill="url(#sh)" pointer-events="none"/>`}
    <image href="${it.url}" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" preserveAspectRatio="none" pointer-events="none"/>
    <rect data-h="m" x="${b.x - 10 * u}" y="${b.y - 10 * u}" width="${b.w + 20 * u}" height="${b.h + 20 * u}" fill="transparent" style="cursor:grab"/>
    ${tape(b.x, b.y - 4 * u, b.w, b.s, u)}${pill(b.x + b.w / 2, Math.max(16 * u, b.y - 34 * u), label, u, W)}${wall ? knob(p.x, p.floorY, 'f', u) : ''}`;
  }, {
    start: (h, p) => (h ? { h, dx: S.place.x - p.x, dy: (h === 'f' ? S.place.floorY : S.place.y) - p.y } : null),
    move: (o, p) => { S.moved = true; if (o.h === 'f') { S.place.floorY = clamp(p.y + o.dy, S.place.y + 5, H * 1.15); return; } S.place.x = clamp(p.x + o.dx, 0, W); const y = p.y + o.dy; S.place.y = it.mount === 'wall' ? clamp(y, 0, S.place.floorY - 5) : clamp(y, scale().horizon + H * 0.03, H * 1.1); if (it.mount !== 'wall') S.place.floorY = S.place.y; },
    end: () => document.querySelectorAll('[data-spot]').forEach((b, i) => b.setAttribute('aria-pressed', !S.moved && i === S.spot)),
  }, (dx, dy) => { S.moved = true; S.place.x = clamp(S.place.x + dx, 0, W); S.place.y = clamp(S.place.y + dy, scale().horizon + H * 0.03, H * 1.1); if (it.mount !== 'wall') S.place.floorY = S.place.y; }, 'The item in your room. Arrow keys move it.');
}

async function drawResult() {
  const r = S.results[S.show], { w, h } = S.room; over = null;
  S.room.url ||= URL.createObjectURL(S.room.blob ||= await toBlob(S.room.first, 0.93));
  if (S.step !== 'result') return;
  const s = S.shop && r.slug === S.shop.slug ? S.shop : null, more = ready('place') || products.some((x) => x.slug === r.slug), num = (s?.whatsapp || '').replace(/\D/g, '');
  layout({
    stage: compare(S.room.url, r.url, r.label, 'Before', 'After', r.at ?? 50),
    side: `<h2>${esc(r.label)}</h2>${r.note ? `<p class="note warn">${esc(r.note)}</p>` : `<p>Drag across the picture to compare. ${r.paint ? 'The light and shadows are from your own photo.' : 'Everything away from the item is still your own photo.'}</p>`}
      ${r.sample ? '<p class="small soft">Example picture, made earlier by AI.</p>' : ''}
      ${S.results.length > 1 ? `<div><b>Your pictures</b><div class="strip" style="margin-top:8px">${S.results.map((x, i) => `<button data-show="${i}" aria-pressed="${i === S.show}" aria-label="${esc(x.label)}"><img src="${x.url}" alt=""></button>`).join('')}</div></div>` : ''}
      <div class="row"><button class="btn" data-a="save">Save picture</button>${canShare(r.blob) ? '<button class="btn" data-a="share">Share</button>' : ''}</div>
      ${r.parts?.length > 1 ? `<p class="small soft">In this picture: ${esc(r.parts.join(', '))}.</p>` : ''}
      <p class="note small">${r.paint ? 'This is your own photo with only the wall colour changed. Every screen shows colours a little differently, so try a small tester pot before you buy the paint.' : r.quick ? 'This is a quick view to help you imagine it. Light and angle are simple, and size is close, not exact.' : 'This is an AI picture to help you imagine it. Small details may differ, so check the shop\'s photo. Colour and size are close, not exact.'}${r.paint ? '' : ' Measure with a tape before you buy.'}</p>`,
    go: `${num ? `<a class="btn main" target="_blank" rel="noopener" href="https://wa.me/${num}?text=${encodeURIComponent(`Hi, I saw the ${s.name} in my room with Room Studio and I am interested.`)}">Ask the shop on WhatsApp</a>` : ''}<button class="btn ${num ? '' : 'main'}" data-a="stay">${r.paint ? 'Put something in this room' : 'Add something else to this room'}</button>
      <div class="pair">${r.paint ? '<button class="btn" data-a="recolour">Try another colour</button>' : `${more ? '<button class="btn" data-a="again">Another place</button>' : ''}<button class="btn" data-a="another">Another product</button>`}</div>`,
  });
  fitFrame(w, h); wireCompare(app);
}

/* ---------- buttons ---------- */
const act = {
  cam: () => camera('room'), up: () => choose('room'), ex: example, pcam: () => camera('item'), pup: () => choose('item'),
  // a shop's link always leads to that shop's product, even for someone who used the app before
  cont: () => (S.shop && !S.item ? (S.ref?.touched ? afterRoom() : go('room')) : go(S.results.length ? 'result' : 'room')),
  again: () => { const p = products.find((x) => x.slug === S.results[S.show]?.slug); if (ready('place')) go('place'); else if (p) useProduct(p).then(() => go('item')); else act.another(); },
  wipe: async () => { S.run++; Object.assign(S, { room: null, ref: null, results: [], item: null, place: null }); clearTimeout(keepTimer); try { await keep.clear(); } catch { /* nothing kept */ } draw(); toast('Your photos were deleted from this device.'); },
  noref: () => { const { w, h } = S.room, s = h * 0.29 / 140; Object.assign(S.ref, { kind: 'door', cm: 213.4, x1: w / 2, x2: w / 2, y2: h * 0.75, y1: h * 0.75 - 213.4 * s, guess: true, touched: true }); afterRoom(); toast('I will guess the size. For a true size, use a photo that shows a whole door.'); },
  refok: () => { S.ref.guess = false; S.ref.touched = true; afterRoom(); },
  itemok: () => { if (!(S.item.wCm >= 5 && S.item.wCm <= 800 && S.item.hCm >= 5 && S.item.hCm <= 500)) return toast('Please check the width and height. One of them does not look right.'); S.moved = false; S.run++; findSpots(); go('place'); },
  moveok: () => { finishMove(); S.moved = false; findSpots(); go('place'); },
  topaint: () => { go('item'); startPaint(); },
  usepaint: usePaint, untap: () => { S.paint.taps.pop(); markWalls(); draw(); },
  recolour: () => { S.step = 'item'; go('item'); startPaint(); },
  stay: async () => {                          // carry on from the picture on screen, so a room can be filled step by step
    try {
      const r = S.results[S.show], c = newCanvas(S.room.w, S.room.h); c.getContext('2d', { willReadFrequently: true }).drawImage(await loadImage(r.url), 0, 0, S.room.w, S.room.h);
      S.room.canvas = c; S.room.parts = r.parts || [r.label]; S.room.cover = r.cover || null; Object.assign(S, { mode: 'add', item: null, place: null, haveCm: null }); toItem();
    } catch { toast('That picture could not be opened again.'); }
  },
  fresh: () => { S.room.canvas = S.room.first; S.room.parts = []; S.room.cover = null; if (S.mode === 'paint') startPaint(); else if (S.mode === 'move') startMove(); else draw(); },
  real: makeReal,
  quick: async () => { try { await saveFile(await toBlob(quickCanvas()), 'room-quick-view.jpg'); } catch (e) { sorrySave(e); } },
  save: async () => { try { await saveFile(S.results[S.show].blob, 'my-room.jpg'); } catch (e) { sorrySave(e); } },
  share: async () => { try { await navigator.share({ files: [new File([S.results[S.show].blob], 'my-room.jpg', { type: 'image/jpeg' })], text: 'What do you think?' }); } catch (e) { if (e.name !== 'AbortError') toast('Sharing did not work. Save the picture and send it yourself.'); } },
  another: () => { S.mode = 'add'; S.item = null; S.haveCm = null; toItem(); },
};
// sizes need the measuring line, which someone who came only for paint has not set yet
function toItem() { if (S.ref?.touched) return go('item'); go('room'); toast('First mark one thing you know the height of, so sizes come out right.'); }
const sorrySave = (e) => toast(e?.message?.startsWith('Saving') ? e.message : 'The picture was not saved.');
function afterRoom() { if (S.shop && !S.item) return useProduct(S.shop).then(() => { S.step = 'room'; go('item'); }); go('item'); }
app.addEventListener('click', (e) => {
  const b = e.target.closest('button,a'); if (!b || b.disabled) return; const d = b.dataset;
  if (d.a) return act[d.a]?.();
  if (d.go2) { if (ready(d.go2)) go(d.go2); else act.another(); return; }
  if (d.ref) { S.ref.kind = d.ref; S.ref.cm = REFS[d.ref].cm; draw(); }
  if (d.spot) { S.moved = false; useSpot(+d.spot); draw(); }
  if (d.show) { S.show = +d.show; draw(); }
  if (d.prod) useProduct(products.find((p) => p.slug === d.prod));
  if (d.mode && d.mode !== S.mode) { S.run++; if (d.mode === 'paint') startPaint(); else if (d.mode === 'move') startMove(); else { S.mode = 'add'; S.item = null; S.place = null; if (S.ref?.touched) draw(); else toItem(); } }
  if (d.hex) setHex(d.hex);
  if (d.mount) { S.item.mount = d.mount; draw(); }
  if (d.unit) { S.unit = d.unit; draw(); }
  if (d.kind) { const it = S.item, k = KINDS[d.kind]; it.kind = d.kind; it.mount = k.m; if (!it.typedW) { it.wCm = k.w * 2.54; if (!it.typedH) it.hCm = clamp(it.wCm * it.cut.height / it.cut.width, 5, 500); } draw(); }
});
let tuneTimer;
app.addEventListener('input', (e) => {
  const { id, value } = e.target, v = parseFloat(value), it = S.item;
  if (id === 'anyhex') setHex(value);
  if (id === 'code' && hexToRgb(value)) setHex(value.startsWith('#') ? value : `#${value}`);
  if (id === 'refcm' && v > 0) { S.ref.cm = toCm(v); over?.paint(); }
  if (id === 'mname') it.name = value;
  if (id === 'wv' && v > 0) { it.wCm = toCm(v); it.typedW = true; if (!it.typedH) { it.hCm = clamp(it.wCm * it.cut.height / it.cut.width, 5, 500); $('#hv').value = unitText(it.hCm); } $('#sizehint').textContent = `${sizeText(it.wCm)} wide.`; refit(); }
  if (id === 'hv' && v > 0) { it.hCm = toCm(v); it.typedH = true; }
  if (id === 'have') { S.haveCm = v > 0 ? toCm(v) : null; refit(); }
  if (id === 'tune') { clearTimeout(tuneTimer); tuneTimer = setTimeout(() => { it.strength = v; cutProduct(); toast('Edges updated. You will see them in the next step.'); }, 300); }
});
function refit() { const f = fitMessage(S.item?.wCm, S.haveCm), el = $('#fit'); if (!el) return; el.innerHTML = f ? `<p class="note ${f.ok && !f.tight ? 'good' : 'warn'}">${f.ok ? (f.tight ? `Very tight: only ${sizeSmall(f.spare)} to spare. Measure again before you buy.` : `It fits, with ${sizeSmall(f.spare)} to spare.`) : `Too wide by ${sizeSmall(-f.spare)}.`}</p>` : ''; }

/* ---------- start ---------- */
const badge = () => document.body.classList.toggle('badge', !!document.getElementById('nl-badge-frame'));
new MutationObserver(badge).observe(document.documentElement, { childList: true, subtree: true }); badge();
(async () => {
  try { history.replaceState({ step: 'home' }, ''); } catch { /* not allowed here */ }
  draw();
  try { products = await (await fetch('products.json')).json(); } catch { products = []; }
  const slug = new URLSearchParams(location.search).get('p'); S.shop = products.find((p) => p.slug === slug) || null;
  await status();
  try {
    const old = await keep.get();
    if (old?.room && !S.room) {
      const p = await readPhoto(new File([old.room], 'room.jpg', { type: 'image/jpeg' }), { fitRatio: true });
      if (!S.room) { useRoom(p); S.ref = old.ref; S.room.walls = old.walls || null; S.results = (old.results || []).map((r) => ({ ...r, url: URL.createObjectURL(r.blob) })); }
    }
  } catch { /* nothing saved */ }
  if (S.step === 'home') draw();
})();
if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') window.__S = S;
