// Works out how many pixels one centimetre covers at any spot on the floor.
//
// The customer marks one upright thing of known height that stands on the floor
// (a door, usually). A phone is held about 140 cm above the floor, so that height
// measured up from the foot of the door gives the horizon line. For a level camera,
// anything standing on the floor is scaled by (its foot - horizon) / phone height.
export const PHONE_HEIGHT_CM = 140;

export function makeScale(ref, phoneHeight = PHONE_HEIGHT_CM) {
  const pxPerCm = Math.hypot(ref.x2 - ref.x1, ref.y2 - ref.y1) / ref.cm;
  const horizon = ref.y2 - phoneHeight * pxPerCm;
  const smallest = pxPerCm * 0.3;
  return {
    pxPerCm,
    horizon,
    at: (footY) => Math.max(smallest, (footY - horizon) / phoneHeight),
  };
}

// Pixel box of an item. Floor items hang up from their foot. Wall items are centred
// on (x, y) and take their scale from the floor line underneath them (floorY).
export function itemBox(item, place, scale) {
  const s = scale.at(item.mount === 'wall' ? place.floorY : place.y);
  const w = item.wCm * s, h = item.hCm * s;
  const y = item.mount === 'wall' ? place.y - h / 2 : place.y - h;
  return { x: place.x - w / 2, y, w, h, s };
}

// Where a moved object's box lands, resized for its new distance from the camera.
export function movedBox(from, foot, scale) {
  const k = scale.at(foot.y) / scale.at(from.y + from.h);
  const w = from.w * k, h = from.h * k;
  return { x: foot.x - w / 2, y: foot.y - h, w, h, s: k };
}

export function grow(box, W, H, { side = 0.2, top = 0.14, bottom = 0.22 } = {}) {
  const pad = Math.min(W, H) * 0.02;
  const x0 = Math.max(0, box.x - box.w * side - pad), y0 = Math.max(0, box.y - box.h * top - pad);
  const x1 = Math.min(W, box.x + box.w * (1 + side) + pad), y1 = Math.min(H, box.y + box.h * (1 + bottom) + pad);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export const overlapShare = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / (a.w * a.h) : 0;
};

// Three starting spots when no AI is there to look at the room.
export function defaultSpots(item, scale, ref, W, H) {
  const wall = item.mount === 'wall';
  const foot = Math.min(H * 0.96, ref.y2 + (wall ? 0 : scale.pxPerCm * 12));
  const s = scale.at(foot), half = (item.wCm * s) / 2, edge = W * 0.03;
  const y = wall ? foot - s * wallCentre(item) : foot;
  const fit = (x) => Math.min(Math.max(x, half + edge), W - half - edge);
  const names = ['Left side', 'Middle', 'Right side'];
  const xs = half * 2 + edge * 2 > W ? [W / 2] : [fit(W * 0.24), fit(W * 0.5), fit(W * 0.76)];
  return xs.map((x, i) => ({ label: xs.length === 1 ? 'Middle' : names[i], x, y: Math.max(item.hCm * s * 0.5, y), floorY: foot }));
}
export const wallCentre = (item) => ({ ac: 225, tv: 120, picture: 155, mirror: 145 }[item.kind] || 150);

// Plain arithmetic on tape-measure numbers. The AI never decides this.
export function fitMessage(needCm, haveCm) {
  if (!needCm || !haveCm) return null;
  const spare = haveCm - needCm;
  return { ok: spare >= 0, tight: spare >= 0 && spare < 5, spare };
}

export const inch = (cm) => cm / 2.54;
export function sizeText(cm) {
  const total = Math.round(inch(cm)), ft = Math.floor(total / 12), rest = total % 12;
  return total < 24 ? `${total} in` : rest ? `${ft} ft ${rest} in` : `${ft} ft`;
}

export const RATIOS = { '1:1': 1, '5:4': 5 / 4, '4:3': 4 / 3, '3:2': 3 / 2, '16:9': 16 / 9, '21:9': 21 / 9, '4:5': 4 / 5, '3:4': 3 / 4, '2:3': 2 / 3, '9:16': 9 / 16 };
export function nearestRatio(w, h) {
  const r = w / h;
  return Object.entries(RATIOS).sort((a, b) => Math.abs(Math.log(a[1] / r)) - Math.abs(Math.log(b[1] / r)))[0];
}

// The square part of the room sent to the free AI: the product with enough room around it for shadows.
export function squareAround(box, W, H) {
  const s = Math.round(Math.min(W, H, Math.max(Math.max(W, H) * 0.36, box.w * 1.42, box.h * 1.75)));
  const at = (c, max) => Math.round(Math.min(Math.max(0, c - s / 2), max - s));
  return { x: at(box.x + box.w / 2, W), y: at(box.y + box.h / 2, H), s };
}
