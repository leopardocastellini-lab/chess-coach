// Small local server for Chess Coach (no dependencies). Only this PC can reach it.
//   node server.js               → http://127.0.0.1:8766
//   node server.js --auto-exit   → stops by itself once no window has been open for a few minutes (used by the launcher)
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT || process.argv.find((a) => a.startsWith('--port='))?.slice(7)) || 8766;
const AUTO_EXIT = process.argv.includes('--auto-exit');
const IDLE_MS = 5 * 60_000, MAX_PGN = 4 * 1024 * 1024;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.bin': 'application/octet-stream',
};
const PUBLIC = /^\/(index\.html|manifest\.webmanifest|(css|data|js|vendor|icons)\/[\w./-]+)$/;
const inbox = new Map(); // games handed over by the launcher, waiting for their window
let lastSeen = Date.now();

const server = http.createServer(async (req, res) => {
  const send = (code, body = '', type = 'text/plain; charset=utf-8') => res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(body);
  // Refuse other host names, so a website can't reach this server through a DNS trick
  if (!new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]).has(req.headers.host)) return send(403, 'Forbidden');
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  lastSeen = Date.now();
  try {
    if (path === '/api/ping') return send(200, 'chess-coach');
    if (path === '/api/inbox' && req.method === 'POST') {
      // Browsers can't add this header from another website without asking first, and this server never says yes
      if (req.headers['x-chess-coach'] !== '1') return send(403, 'Forbidden');
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > MAX_PGN) return send(413, 'Too big'); chunks.push(c); }
      const id = randomBytes(12).toString('hex');
      inbox.set(id, Buffer.concat(chunks));
      if (inbox.size > 20) inbox.delete(inbox.keys().next().value);
      return send(200, id);
    }
    if (path.startsWith('/api/inbox/')) { const g = inbox.get(path.slice(11)); return g ? send(200, g) : send(404, 'Not found'); }
    const file = path === '/' ? '/index.html' : path;
    if (!PUBLIC.test(file) || file.includes('..')) return send(404, 'Not found');
    const full = normalize(join(ROOT, file));
    if (!full.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) return send(403, 'Forbidden');
    send(200, await readFile(full), TYPES[extname(full)] || 'application/octet-stream');
  } catch { if (!res.headersSent) send(404, 'Not found'); }
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.log(`Port ${PORT} is in use: Chess Coach is probably already running at http://127.0.0.1:${PORT}`); process.exit(0); }
  throw e;
});
server.listen(PORT, '127.0.0.1', () => console.log(`Chess Coach is running → http://127.0.0.1:${PORT}`));
if (AUTO_EXIT) setInterval(() => { if (Date.now() - lastSeen > IDLE_MS) process.exit(0); }, 30_000);
