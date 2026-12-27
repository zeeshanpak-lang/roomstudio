// Runs the whole app on your own computer: npm start, then open http://localhost:5180
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { existsSync, readFileSync } from 'node:fs'; import { extname, join, normalize } from 'node:path'; import { fileURLToPath } from 'node:url';
import { handle } from '../lib/api.mjs'; import { aiFrom } from '../lib/settings.mjs'; import { memoryStore } from '../lib/limits.mjs';
const root = join(fileURLToPath(new URL('.', import.meta.url)), '..'), pub = join(root, 'public');
if (existsSync(join(root, '.env'))) for (const l of readFileSync(join(root, '.env'), 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(l); if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2]; }
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };
const store = memoryStore();
export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`), api = /^\/api\/(status|look|render)$/.exec(url.pathname);
    if (api) {
      const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > 6e6) { res.writeHead(413).end('{}'); return; } parts.push(c); }
      const r = await handle(api[1], new Request(url, { method: req.method, headers: req.headers, body: parts.length ? Buffer.concat(parts) : undefined }), { env: process.env, store, ip: req.socket.remoteAddress });
      res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer())); return;
    }
    if (url.pathname.startsWith('/ai/') && process.env.FREE_AI_URL) {      // for trying the free AI on your computer
      const parts = []; for await (const c of req) parts.push(c);
      const r = await fetch(process.env.FREE_AI_URL + url.pathname.slice(3), { method: req.method, headers: { ...(req.headers['content-type'] ? { 'content-type': req.headers['content-type'] } : {}), origin: process.env.FREE_AI_ORIGIN || req.headers.origin || '' }, body: parts.length ? Buffer.concat(parts) : undefined });
      res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(Buffer.from(await r.arrayBuffer())); return;
    }
    const f = normalize(join(pub, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname))); if (!f.startsWith(pub)) { res.writeHead(403).end(); return; }
    const data = await readFile(f); res.writeHead(200, { 'Content-Type': types[extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(data);
  } catch (e) { res.writeHead(e.code === 'ENOENT' ? 404 : 500).end('Not found'); }
});
const port = +(process.env.PORT || 5180);
server.listen(port, '127.0.0.1', () => console.log(`Room Studio is running. Open http://localhost:${port}\nAI pictures: ${aiFrom(process.env).on ? 'ON' : 'OFF (add GOOGLE_AI_KEY to the .env file)'}\nPress Ctrl+C to stop.`));
