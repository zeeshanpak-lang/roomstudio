// Everything about getting pictures in and out of the app.
import { nearestRatio } from './geometry.js';

export const newCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const loadImage = (url) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('unreadable')); i.src = url; });

// a half-downloaded photo often opens as one flat colour
function blank(img) { const p = pixels(img, 24, 24); let lo = 255, hi = 0; for (let i = 0; i < p.length; i += 4) { lo = Math.min(lo, p[i], p[i + 1], p[i + 2]); hi = Math.max(hi, p[i], p[i + 1], p[i + 2]); } return hi - lo < 3; }

export async function readPhoto(file, { max = 1600, fitRatio = false } = {}) {
  if (!file || !file.size) throw new Error('That file is empty. Please choose a photo.');
  if (file.type && !file.type.startsWith('image/')) throw new Error('That is not a photo. Please choose a picture file.');
  if (file.size > 40e6) throw new Error('That photo is over 40 MB. Please choose a smaller one.');
  const url = URL.createObjectURL(file);
  try {
    let img;
    try { img = await loadImage(url); await img.decode(); if (blank(img)) throw new Error('blank'); } catch {
      const heic = /hei[cf]/i.test(file.type + file.name);
      throw new Error(heic ? 'This browser cannot open iPhone HEIC photos. Send it to yourself on WhatsApp, or take a screenshot of it, then use that.' : 'This photo could not be opened. It may be damaged. Please try another one.');
    }
    const w = img.naturalWidth, h = img.naturalHeight;
    if (Math.min(w, h) < 240) throw new Error('This picture is too small to use. Please choose a larger one.');
    // The AI only returns certain shapes, so trim to the nearest one. Then nothing shifts between before and after.
    let sx = 0, sy = 0, sw = w, sh = h, ratio = null;
    if (fitRatio) {
      const [name, r] = nearestRatio(w, h); ratio = name;
      if (w / h > r) { sw = h * r; sx = (w - sw) / 2; } else { sh = w / r; sy = (h - sh) / 2; }
    }
    const k = Math.min(1, max / Math.max(sw, sh)), c = newCanvas(sw * k, sh * k), x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high';
    x.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return { canvas: c, w: c.width, h: c.height, ratio };
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
export const pixels = (src, w, h) => { const c = newCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); return x.getImageData(0, 0, c.width, c.height).data; };
export const toBlob = (c, q = 0.92) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This phone ran out of memory for the photo. Close other tabs and try again.'))), 'image/jpeg', q));
export function toBase64(c, max = 1600, q = 0.9) {
  const k = Math.min(1, max / Math.max(c.width, c.height)); let d = c;
  if (k < 1) { d = newCanvas(c.width * k, c.height * k); d.getContext('2d').drawImage(c, 0, 0, d.width, d.height); }
  return d.toDataURL('image/jpeg', q).split(',')[1];
}

export async function saveFile(blob, filename) {
  if (window.claude?.use) {
    const d = await window.claude.use('downloads');
    if (!d) throw new Error('Saving is not available here. Press and hold the picture to save it.');
    await d.save({ filename, data: blob }); return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export const canShare = (blob) => { try { return !window.claude && !!navigator.canShare?.({ files: [new File([blob], 'room.jpg', { type: 'image/jpeg' })] }); } catch { return false; } };

// Keeps the last room on this device only, so a refresh does not lose it.
const db = () => new Promise((ok, no) => { const r = indexedDB.open('roomstudio2', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('kv', mode), q = fn(t.objectStore('kv')); t.oncomplete = () => { ok(q?.result); d.close(); }; t.onerror = t.onabort = () => { no(t.error); d.close(); }; }); };
export const keep = { put: (v) => tx('readwrite', (s) => s.put(v, 'now')), get: () => tx('readonly', (s) => s.get('now')), clear: () => tx('readwrite', (s) => s.delete('now')) };
