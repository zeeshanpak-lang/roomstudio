// Talks to Google's Gemini "interactions" API. The key stays on the server.
export class AiError extends Error { constructor(code, detail) { super(detail || code); this.code = code; } }

async function call(env, body, ms) {
  const stop = AbortSignal.timeout(ms);
  let res;
  try {
    res = await fetch(env.GEMINI_URL || 'https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST', signal: stop, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }, body: JSON.stringify({ store: false, ...body }),
    });
  } catch (e) { throw new AiError(e.name === 'TimeoutError' ? 'timeout' : 'network', e.message); }
  const text = await res.text().catch(() => '');
  if (!res.ok) {
    const detail = text.slice(0, 500);
    if (res.status === 429) throw new AiError('ai-busy', detail);
    if (res.status === 400 || res.status === 404) throw new AiError(/key/i.test(detail) ? 'bad-key' : 'bad-request', detail);
    if (res.status === 401 || res.status === 403) throw new AiError('bad-key', detail);
    throw new AiError('ai-down', detail);
  }
  let json; try { json = JSON.parse(text); } catch { throw new AiError('ai-down', 'not JSON'); }
  return (json.steps || []).filter((s) => s.type === 'model_output').flatMap((s) => s.content || []);
}
const jpg = (data) => ({ type: 'image', mime_type: 'image/jpeg', data });

export async function makePicture(env, { prompt, pictures, ratio }) {
  const parts = await call(env, {
    model: env.IMAGE_MODEL || 'gemini-nano-banana-3',
    input: [...pictures.map(jpg), { type: 'text', text: prompt }],
    response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: ratio, image_size: env.IMAGE_SIZE || '2K' },
  }, 55000);
  const img = parts.filter((p) => p.type === 'image' && p.data).pop();
  if (!img) throw new AiError('refused', parts.map((p) => p.text || '').join(' ').slice(0, 300));
  return { data: img.data, mime: img.mime_type || 'image/jpeg' };
}

export async function lookAtRoom(env, { prompt, picture, schema }) {
  const parts = await call(env, {
    model: env.LOOK_MODEL || 'gemini-3.5-flash-lite',
    input: [jpg(picture), { type: 'text', text: prompt }],
    response_format: { type: 'text', mime_type: 'application/json', schema },
  }, 20000);
  try { return JSON.parse(parts.map((p) => p.text || '').join('')); } catch { throw new AiError('ai-down', 'answer was not JSON'); }
}
