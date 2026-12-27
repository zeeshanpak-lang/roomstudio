// Talks to Google's picture model, either directly with your own key or through Netlify's AI service.
export class AiError extends Error { constructor(code, detail) { super(detail || code); this.code = code; } }

async function post(url, key, body, ms) {
  let res;
  try { res = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(ms), headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) }); } catch (e) { throw new AiError(e.name === 'TimeoutError' ? 'timeout' : 'network', e.message); }
  const text = await res.text().catch(() => '');
  if (!res.ok) {
    const detail = `${res.status} ${text.slice(0, 500)}`;
    if (res.status === 429) throw new AiError('ai-busy', detail);
    if (res.status === 400 || res.status === 404) throw new AiError(/api.?key/i.test(detail) ? 'bad-key' : 'bad-request', detail);
    if (res.status === 401 || res.status === 403) throw new AiError('bad-key', detail);
    throw new AiError('ai-down', detail);
  }
  try { return JSON.parse(text); } catch { throw new AiError('ai-down', 'not JSON'); }
}

// Returns a simple list: { text } and { data, mime } parts.
async function ask(ai, { model, pictures, prompt, image, schema }, ms) {
  if (ai.how === 'netlify') {                 // Netlify passes on Google's generateContent format
    const json = await post(`${ai.url}/v1beta/models/${model}:generateContent`, ai.key, {
      contents: [{ role: 'user', parts: [...pictures.map((data) => ({ inlineData: { mimeType: 'image/jpeg', data } })), { text: prompt }] }],
      generationConfig: image ? { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: image.ratio, imageSize: image.size } } : { responseMimeType: 'application/json', responseJsonSchema: schema },
    }, ms);
    return (json.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => ({ text: p.text, data: p.inlineData?.data, mime: p.inlineData?.mimeType }));
  }
  const json = await post(ai.url, ai.key, {
    store: false, model,
    input: [...pictures.map((data) => ({ type: 'image', mime_type: 'image/jpeg', data })), { type: 'text', text: prompt }],
    response_format: image ? { type: 'image', mime_type: 'image/jpeg', aspect_ratio: image.ratio, image_size: image.size } : { type: 'text', mime_type: 'application/json', schema },
  }, ms);
  return (json.steps || []).filter((s) => s.type === 'model_output').flatMap((s) => s.content || []).map((p) => ({ text: p.text, data: p.type === 'image' ? p.data : undefined, mime: p.mime_type }));
}

export async function makePicture(env, ai, { prompt, pictures, ratio }) {
  const parts = await ask(ai, { model: env.IMAGE_MODEL || 'gemini-nano-banana-3', pictures, prompt, image: { ratio, size: env.IMAGE_SIZE || '2K' } }, 55000);
  const img = parts.filter((p) => p.data).pop();
  if (!img) throw new AiError('refused', parts.map((p) => p.text || '').join(' ').slice(0, 300));
  return { data: img.data, mime: img.mime || 'image/jpeg' };
}

export async function lookAtRoom(env, ai, { prompt, picture, schema }) {
  const parts = await ask(ai, { model: env.LOOK_MODEL || 'gemini-3.5-flash-lite', pictures: [picture], prompt, schema }, 20000);
  try { return JSON.parse(parts.map((p) => p.text || '').join('')); } catch { throw new AiError('ai-down', 'answer was not JSON'); }
}
