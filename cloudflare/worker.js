// Free AI pictures for Room Studio. Runs in your Cloudflare account as "roomstudio-ai".
// Needs two bindings: AI (Workers AI) and LIMITS (a KV namespace, used only to count tries).
// Photos pass through memory. Nothing here saves or logs them.
const MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const SITE = /^https:\/\/([a-z0-9-]+--)?roomstudio-hylw\.netlify\.app$/;
const PER_ADDRESS = 40; // pictures a day from one internet address (mobile networks share addresses)

const say = (status, error, message) => Response.json(message ? { error, message } : error, { status, headers: { 'Cache-Control': 'no-store' } });
const clean = (s) => String(s || '').replace(/[^\p{L}\p{N} .,'"&/()+-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

function prompt({ name, kind, mount }) {
  const what = clean(name) || 'item', tv = kind === 'tv';
  const place = mount === 'wall'
    ? `really mounted on the wall: same left edge, right edge, top and bottom as in image 1, ${tv ? 'screen switched off with a faint soft reflection, ' : ''}only a thin, faint, soft shadow on the wall, no cables`
    : 'really standing there: same left edge, same right edge and same height as in image 1, turned slightly so it follows the back wall, standing on the floor, soft contact shadows under it and on the wall';
  return `Edit image 0, a real photo of a room. Image 1 shows the same room with a product (${what}) pasted on flat at its correct position and size. Image 2 is the shop photo of that product. Produce image 0 with this exact product ${place}. Copy the design from image 2 exactly: the same number of doors, cushions, handles, legs and other parts, the same shape, colour and material. Do not add parts, logos or text. Keep the same soft, even, flat indoor light as image 0, with no sunbeams and no new light patches. Everything else stays exactly as in image 0. Photorealistic phone photo.`;
}

// The app only uses this picture to learn which parts are wall. The customer never sees it.
const WALLS = 'Edit image 0, a real photo of a room. Paint every wall in flat, solid, pure magenta, colour #FF00FF, right up to the edges: the full height of each wall from the floor skirting to the ceiling, and every wall that is visible. Do not paint anything else. The ceiling, ceiling cornice, beams of the ceiling, floor, skirting, doors, door frames, windows, curtains, furniture, pictures, clocks, switchboards, lights, fans and air conditioners stay exactly as in image 0, with their own colours. Same camera, same layout, nothing moved, nothing added, nothing removed.';

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (path.endsWith('/status')) return say(200, { free: true });
    if (req.method !== 'POST' || !path.endsWith('/picture')) return say(404, 'not-found', 'Nothing here.');
    if (!SITE.test(req.headers.get('origin') || '')) return say(403, 'origin', 'This request came from another site.');
    if (+(req.headers.get('content-length') || 0) > 2_500_000) return say(413, 'too-big', 'That photo is too large. Please try another one.');
    let f; try { f = await req.formData(); } catch { return say(400, 'bad-input', 'Something was missing. Please go back and try again.'); }
    const walls = f.get('task') === 'walls', pics = (walls ? ['room'] : ['room', 'guide', 'product']).map((k) => f.get(k));
    if (pics.some((p) => !p || typeof p === 'string' || !/^image\/(jpeg|png)$/.test(p.type) || p.size < 500 || p.size > 900_000)) return say(400, 'bad-input', 'Something was missing. Please go back and try again.');

    const ip = req.headers.get('x-nf-client-connection-ip') || req.headers.get('cf-connecting-ip') || 'none';
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`roomstudio|${ip}`)))].slice(0, 10).map((b) => b.toString(16).padStart(2, '0')).join('');
    const key = `${new Date().toISOString().slice(0, 10)}/${hash}`, used = +(await env.LIMITS.get(key).catch(() => 0)) || 0;
    if (used >= PER_ADDRESS) return say(429, 'person-full', 'You have used today\'s free pictures. They come back tomorrow.');

    const form = new FormData();
    const size = (k) => { const v = Math.round((+f.get(k) || 1024) / 16) * 16; return String(walls && v >= 512 && v <= 1536 ? v : 1024); };
    form.append('prompt', walls ? WALLS : prompt({ name: f.get('name'), kind: f.get('kind'), mount: f.get('mount') }));
    form.append('width', size('width')); form.append('height', size('height'));
    form.append('seed', String((parseInt(f.get('seed'), 10) || 2) % 1000));
    pics.forEach((p, i) => form.append(`input_image_${i}`, p, `${i}.jpg`));
    const body = new Response(form);
    try {
      const out = await env.AI.run(MODEL, { multipart: { body: body.body, contentType: body.headers.get('content-type') } });
      if (!out?.image) return say(502, 'ai-down', 'The picture service had a problem. This try was not counted.');
      await env.LIMITS.put(key, String(used + 1), { expirationTtl: 172800 }).catch(() => {}); // a finished picture is never lost because of the counter
      return say(200, { image: out.image });
    } catch (e) {
      const t = String(e?.message || e); console.error('AI problem:', t.slice(0, 300));
      if (/neuron|allocation|4006|quota/i.test(t)) return say(429, 'site-full', 'Today\'s free AI pictures are finished. They come back tomorrow at 5 in the morning, Pakistan time.');
      if (/nsfw|flagged|3030|safety/i.test(t)) return say(422, 'refused', 'The picture service would not make this one. Try a clearer photo without people in it.');
      return say(502, 'ai-down', 'The picture service had a problem. This try was not counted.');
    }
  },
};
