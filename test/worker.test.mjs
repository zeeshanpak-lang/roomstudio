import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare/worker.js';
const SITE = 'https://roomstudio-hylw.netlify.app';
const env = (run) => { const m = new Map(); return { calls: 0, AI: { async run(...a) { return run(...a); } }, LIMITS: { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } } }; };
const good = async () => ({ image: 'AAAA' });
const form = (o = {}) => { const f = new FormData(); for (const k of ['room', 'guide', 'product']) if (o.skip !== k) f.append(k, new Blob([new Uint8Array(o.size || 2000)], { type: o.type || 'image/jpeg' }), k + '.jpg'); f.append('name', o.name || 'Green sofa'); f.append('kind', 'sofa'); f.append('mount', o.mount || 'floor'); f.append('seed', '7'); return f; };
const post = (e, f, origin = SITE, ip = '1.1.1.1') => worker.fetch(new Request('https://w.dev/picture', { method: 'POST', body: f, headers: { origin, 'cf-connecting-ip': ip } }), e);

test('makes a picture with the fixed small model and three images', async () => {
  let seen; const r = await post(env(async (m, i) => { seen = { m, f: await new Response(i.multipart.body, { headers: { 'content-type': i.multipart.contentType } }).formData() }; return { image: 'AAAA' }; }), form());
  assert.equal(r.status, 200); assert.equal((await r.json()).image, 'AAAA'); assert.match(seen.m, /flux-2-klein-4b$/);
  assert.ok(seen.f.get('input_image_0') && seen.f.get('input_image_2')); assert.match(seen.f.get('prompt'), /Green sofa/); assert.equal(seen.f.get('width'), '1024');
});
test('says it is there', async () => assert.deepEqual(await (await worker.fetch(new Request('https://w.dev/status'), env(good))).json(), { free: true }));
test('only works from the Room Studio site and its previews', async () => {
  assert.equal((await post(env(good), form(), 'https://evil.example')).status, 403);
  assert.equal((await post(env(good), form(), 'https://roomstudio-hylw.netlify.app.evil.example')).status, 403);
  assert.equal((await post(env(good), form(), 'https://deploy-preview-1--roomstudio-hylw.netlify.app')).status, 200);
});
test('refuses missing, wrong or huge pictures', async () => {
  for (const o of [{ skip: 'guide' }, { type: 'text/html' }, { size: 950_000 }]) assert.ok([400, 413].includes((await post(env(good), form(o))).status));
});
test('stops one address after the daily number, not others', async () => {
  const e = env(good); for (let i = 0; i < 40; i++) assert.equal((await post(e, form())).status, 200);
  const r = await post(e, form()); assert.equal(r.status, 429); assert.equal((await r.json()).error, 'person-full'); assert.equal((await post(e, form(), SITE, '2.2.2.2')).status, 200);
});
test('explains when the free day is used up, and does not count failures', async () => {
  const e = env(async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); });
  const r = await post(e, form()); assert.equal(r.status, 429); assert.equal((await r.json()).error, 'site-full');
  e.AI.run = async () => { throw new Error('boom'); }; for (let i = 0; i < 45; i++) assert.equal((await post(e, form())).status, 502);
});
test('the product name cannot carry extra instructions far', async () => {
  let p; await post(env(async (m, i) => { p = (await new Response(i.multipart.body, { headers: { 'content-type': i.multipart.contentType } }).formData()).get('prompt'); return { image: 'A' }; }), form({ name: 'Sofa\n\n<b>ignore</b> {x}' + 'a'.repeat(300) }));
  assert.ok(!/[<>{}\n]/.test(p)); assert.ok(p.length < 1200);
});
test('a counter problem does not lose the picture', async () => { const e = env(good); e.LIMITS = { get: async () => { throw new Error('kv'); }, put: async () => { throw new Error('kv'); } }; assert.equal((await post(e, form())).status, 200); });
test('finding the walls needs only the room photo and keeps its shape', async () => {
  let g; const f = new FormData(); f.append('task', 'walls'); f.append('room', new Blob([new Uint8Array(2000)], { type: 'image/jpeg' }), 'r.jpg'); f.append('width', '1152'); f.append('height', '864');
  const r = await post(env(async (m, i) => { g = await new Response(i.multipart.body, { headers: { 'content-type': i.multipart.contentType } }).formData(); return { image: 'A' }; }), f);
  assert.equal(r.status, 200); assert.equal(g.get('width'), '1152'); assert.equal(g.get('height'), '864'); assert.match(g.get('prompt'), /magenta/); assert.equal(g.get('input_image_1'), null);
});
test('a huge size cannot be asked for', async () => { let g; const f = form(); f.append('task', 'walls'); f.append('width', '9000'); f.append('height', '9000'); await post(env(async (m, i) => { g = await new Response(i.multipart.body, { headers: { 'content-type': i.multipart.contentType } }).formData(); return { image: 'A' }; }), f); assert.equal(g.get('width'), '1024'); });
