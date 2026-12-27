// The app's three server actions. Photos pass through memory only: nothing here saves or logs them.
import { buildPrompt, LOOK_PROMPT, LOOK_SCHEMA, itemLine } from '../public/js/prompts.js';
import { RATIOS } from '../public/js/geometry.js';
import { takeTry, giveBack, triesLeft } from './limits.mjs';
import { makePicture, lookAtRoom, AiError } from './gemini.mjs';
import { createHash, randomUUID } from 'node:crypto';

const num = (v, d) => (Number.isFinite(+v) && +v > 0 ? Math.floor(+v) : d);
export const limitsFrom = (env) => ({ FREE_PER_DAY: num(env.FREE_PER_DAY, 5), IP_PER_DAY: num(env.IP_PER_DAY, 40), MAX_PER_DAY: num(env.MAX_PER_DAY, 60) });
const MESSAGES = {
  off: [503, 'The AI picture is not switched on yet.'], 'person-full': [429, 'You have used today\'s free pictures. They come back tomorrow.'],
  'site-full': [429, 'We have reached today\'s limit for free pictures. Please try again tomorrow.'], busy: [503, 'Lots of people are trying this right now. Please try again in a minute.'],
  'ai-busy': [503, 'The picture service is busy. Please try again in a minute. This try was not counted.'], timeout: [504, 'That took too long, so we stopped it. This try was not counted.'],
  network: [502, 'The picture service could not be reached. This try was not counted.'], 'ai-down': [502, 'The picture service had a problem. This try was not counted.'],
  refused: [422, 'The picture service would not make this one. Try a clearer photo without people in it. This try was not counted.'],
  'bad-key': [500, 'The owner needs to check the AI key for this site.'], 'bad-request': [500, 'The picture service did not accept this request. This try was not counted.'],
  'bad-input': [400, 'Something was missing from the photos. Please go back and try again.'], origin: [403, 'This request came from another site.'], 'too-big': [413, 'That photo is too large. Please try another one.'],
};
const reply = (status, body, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } });
const fail = (code, extra) => reply(MESSAGES[code]?.[0] || 500, { error: code, message: MESSAGES[code]?.[1] || 'Something went wrong. Please try again.' }, extra);

const isJpeg = (s) => typeof s === 'string' && s.length > 200 && s.length < 2_600_000 && s.startsWith('/9j/') && /^[A-Za-z0-9+/]+=*$/.test(s);
const between = (v, a, b) => typeof v === 'number' && v >= a && v <= b;

function who(req, ip, env) {
  const old = /(?:^|;\s*)rs_id=([\w-]{36})/.exec(req.headers.get('cookie') || '')?.[1];
  const person = old || randomUUID();
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return {
    person, ip: createHash('sha256').update(`${env.GEMINI_API_KEY || ''}|${ip || 'none'}`).digest('hex').slice(0, 24),
    cookie: old ? {} : { 'Set-Cookie': `rs_id=${person}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}` },
  };
}
const sameSite = (req) => { const o = req.headers.get('origin'); if (!o) return true; try { return new URL(o).host === (req.headers.get('x-forwarded-host') || req.headers.get('host') || new URL(req.url).host); } catch { return false; } };

export async function handle(action, req, { env, store, ip }) {
  const me = who(req, ip, env), limits = limitsFrom(env);
  if (action === 'status') return reply(200, { ai: !!env.GEMINI_API_KEY, left: env.GEMINI_API_KEY ? await triesLeft(store, me.person, limits) : 0, perDay: limits.FREE_PER_DAY }, me.cookie);
  if (req.method !== 'POST') return fail('bad-input');
  if (!sameSite(req)) return fail('origin');
  if (!env.GEMINI_API_KEY) return fail('off');
  if (+(req.headers.get('content-length') || 0) > 5_900_000) return fail('too-big');
  let b; try { b = await req.json(); } catch { return fail('bad-input'); }
  const item = b?.item || {};
  if (action === 'look') {
    if (!isJpeg(b.room) || !between(item.wCm, 5, 800) || !between(item.hCm, 5, 500)) return fail('bad-input');
    // Finding the door and good spots costs far less than a picture, so it has its own, looser limits.
    const seen = await takeTry(store, { ...me, scope: 'look-', limits: { FREE_PER_DAY: limits.FREE_PER_DAY * 6, IP_PER_DAY: limits.IP_PER_DAY * 6, MAX_PER_DAY: limits.MAX_PER_DAY * 10 }, newId: randomUUID });
    if (!seen.ok) return fail('busy');
    try { return reply(200, await lookAtRoom(env, { prompt: `${LOOK_PROMPT}\n${itemLine(item)}`, picture: b.room, schema: LOOK_SCHEMA }), me.cookie); } catch (e) { return logged(e); }
  }
  if (action !== 'render') return fail('bad-input');
  const move = b.mode === 'move';
  if (!isJpeg(b.room) || !isJpeg(b.guide) || (!move && !isJpeg(b.product)) || !RATIOS[b.ratio]) return fail('bad-input');
  if (!move && (!between(item.wCm, 5, 800) || !between(item.hCm, 5, 500))) return fail('bad-input');
  const t = await takeTry(store, { ...me, ticket: typeof b.ticket === 'string' ? b.ticket.slice(0, 40) : null, limits, newId: randomUUID });
  if (!t.ok) return fail(t.why, me.cookie);
  try {
    const out = await makePicture(env, { prompt: buildPrompt({ mode: b.mode, ...item }), pictures: move ? [b.room, b.guide] : [b.room, b.guide, b.product], ratio: b.ratio });
    return reply(200, { image: out.data, mime: out.mime, ticket: t.ticket, left: t.left }, me.cookie);
  } catch (e) {
    await giveBack(store, { ...me, repeat: t.repeat });
    return logged(e, me.cookie);
  }
}
function logged(e, extra) { const code = e instanceof AiError ? e.code : 'ai-down'; console.error('AI problem:', code, String(e.message).slice(0, 300)); return fail(code, extra); }
