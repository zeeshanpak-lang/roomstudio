// Counts tries. Three limits protect your money:
//  FREE_PER_DAY     pictures one person can make in a day
//  IP_PER_DAY       pictures from one internet address in a day (mobile networks share addresses, so keep it higher)
//  MAX_PER_DAY      pictures for the whole site in a day
//  MAX_PER_MONTH    pictures for the whole site in a month. With MAX_PER_DAY this is your spending ceiling.
export const day = (now = new Date()) => new Date(now.getTime() + 5 * 3600e3).toISOString().slice(0, 10); // Pakistan day

async function bump(store, key, by, max) {
  for (let i = 0; i < 6; i++) {
    const cur = await store.get(key);              // { value, tag } or null
    const n = (cur?.value ?? 0) + by;
    if (by > 0 && max !== undefined && n > max) return { ok: false, n: cur?.value ?? 0 };
    if (await store.put(key, Math.max(0, n), cur?.tag)) return { ok: true, n: Math.max(0, n) };
  }
  return { ok: false, n: max ?? 0, busy: true };
}

export async function takeTry(store, { person, ip, ticket, limits, newId, scope = '' }) {
  const d = scope + day();
  const month = await bump(store, `month/${d.slice(0, -3)}`, 1, limits.MAX_PER_MONTH);
  if (!month.ok) return { ok: false, why: month.busy ? 'busy' : 'site-full' };
  const undoMonth = () => bump(store, `month/${d.slice(0, -3)}`, -1);
  const site = await bump(store, `site/${d}`, 1, limits.MAX_PER_DAY);
  if (!site.ok) { await undoMonth(); return { ok: false, why: site.busy ? 'busy' : 'site-full' }; }
  // one automatic repeat of a failed picture is free for the customer
  if (ticket) {
    const t = await store.get(`ticket/${d}/${ticket}`);
    if (t && t.value?.person === person && !t.value.used && await store.put(`ticket/${d}/${ticket}`, { ...t.value, used: true }, t.tag)) {
      const mine = await store.get(`person/${d}/${person}`);
      return { ok: true, ticket, repeat: true, left: Math.max(0, limits.FREE_PER_DAY - (mine?.value ?? 0)) };
    }
  }
  const a = await bump(store, `ip/${d}/${ip}`, 1, limits.IP_PER_DAY);
  if (!a.ok) { await undoMonth(); await bump(store, `site/${d}`, -1); return { ok: false, why: 'person-full' }; }
  const me = await bump(store, `person/${d}/${person}`, 1, limits.FREE_PER_DAY);
  if (!me.ok) { await undoMonth(); await bump(store, `ip/${d}/${ip}`, -1); await bump(store, `site/${d}`, -1); return { ok: false, why: me.busy ? 'busy' : 'person-full' }; }
  const id = newId();
  await store.put(`ticket/${d}/${id}`, { person, used: false });
  return { ok: true, ticket: id, left: Math.max(0, limits.FREE_PER_DAY - me.n) };
}

// Google failed before making a picture, so nobody should pay for it.
export async function giveBack(store, { person, ip, repeat }) {
  const d = day();
  await bump(store, `month/${d.slice(0, -3)}`, -1);
  await bump(store, `site/${d}`, -1);
  if (!repeat) { await bump(store, `ip/${d}/${ip}`, -1); await bump(store, `person/${d}/${person}`, -1); }
}
export async function triesLeft(store, person, limits) {
  const mine = await store.get(`person/${day()}/${person}`), site = await store.get(`site/${day()}`), month = await store.get(`month/${day().slice(0, -3)}`);
  return Math.max(0, Math.min(limits.FREE_PER_DAY - (mine?.value ?? 0), limits.MAX_PER_DAY - (site?.value ?? 0), limits.MAX_PER_MONTH - (month?.value ?? 0)));
}

export function memoryStore() {
  const m = new Map(); let v = 0;
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async put(k, value, tag) { if (tag !== undefined && m.get(k)?.tag !== tag) return false; if (tag === undefined && typeof value === 'number' && m.has(k)) return false; m.set(k, { value, tag: String(++v) }); return true; },
  };
}
export async function netlifyStore() {
  const { getStore } = await import('@netlify/blobs');
  const s = getStore({ name: 'tries', consistency: 'strong' });
  return {
    async get(k) { const r = await s.getWithMetadata(k, { type: 'json' }); return r ? { value: r.data, tag: r.etag } : null; },
    async put(k, value, tag) {
      const rule = tag !== undefined ? { onlyIfMatch: tag } : typeof value === 'number' ? { onlyIfNew: true } : {};
      const r = await s.setJSON(k, value, rule);
      return r?.modified !== false;
    },
  };
}
