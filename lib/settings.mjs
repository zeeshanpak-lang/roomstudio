// Decides whether AI pictures are on, and who pays for them.
//   GOOGLE_AI_KEY      your own Google key. Google bills you.
//   USE_NETLIFY_AI=yes  no key needed. Pictures use your Netlify credits (about 9 each).
// Netlify quietly gives every site a GEMINI_API_KEY of its own, so that name alone never switches AI on there.
export function aiFrom(env) {
  const onNetlify = !!(env.NETLIFY_AI_GATEWAY_KEY || env.GOOGLE_GEMINI_BASE_URL);
  const own = env.GOOGLE_AI_KEY || (onNetlify ? '' : env.GEMINI_API_KEY) || '';
  if (own) return { on: true, how: 'google', key: own, url: env.GEMINI_URL || 'https://generativelanguage.googleapis.com/v1beta/interactions' };
  if (onNetlify && /^(yes|on|true|1)$/i.test(env.USE_NETLIFY_AI || '') && env.GEMINI_API_KEY && env.GOOGLE_GEMINI_BASE_URL) return { on: true, how: 'netlify', key: env.GEMINI_API_KEY, url: env.GOOGLE_GEMINI_BASE_URL.replace(/\/+$/, '') };
  return { on: false, how: 'off', key: '' };
}
const num = (v, d) => (Number.isFinite(+v) && +v > 0 ? Math.floor(+v) : d);
// On Netlify credits the limits start much lower: running out of credits pauses every site you own.
export function limitsFrom(env, how = aiFrom(env).how) {
  const credits = how === 'netlify';
  return { FREE_PER_DAY: num(env.FREE_PER_DAY, credits ? 3 : 5), IP_PER_DAY: num(env.IP_PER_DAY, credits ? 10 : 40), MAX_PER_DAY: num(env.MAX_PER_DAY, credits ? 5 : 60), MAX_PER_MONTH: num(env.MAX_PER_MONTH, credits ? 10 : 1500) };
}
