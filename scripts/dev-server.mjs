// Local static server for public/ that applies the same headers as Netlify.
// In development the CSP is relaxed only to reach the local Firebase emulators.
// Usage: node scripts/dev-server.mjs [port]   (default 5173, or PORT env)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHeadersFile, headersFor } from './lib/netlify-headers.mjs';

const ROOT = resolve(fileURLToPath(new URL('../public', import.meta.url)));
const EMULATOR_ORIGINS = 'http://127.0.0.1:9099 http://localhost:9099 http://127.0.0.1:8080 http://localhost:8080';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

function devCsp(csp) {
  return csp
    .replace(/;\s*upgrade-insecure-requests/, '')
    .replace(/connect-src ([^;]*)/, (_, v) => `connect-src ${v} ${EMULATOR_ORIGINS}`);
}

async function resolveFile(urlPath) {
  const p = decodeURIComponent(urlPath.split('?')[0]);
  const full = normalize(join(ROOT, p));
  if (full !== ROOT && !full.startsWith(ROOT + sep)) return null; // path traversal
  try {
    const s = await stat(full);
    if (s.isDirectory()) return resolveFile(p.replace(/\/?$/, '/') + 'index.html');
    return { full, path: p };
  } catch {
    return null;
  }
}

export async function startServer(port = Number(process.env.PORT) || 5173, host = '127.0.0.1') {
  const rules = parseHeadersFile(await readFile(join(ROOT, '_headers'), 'utf8'));
  // Exact-path redirects from _redirects ("from to status"), as Netlify applies them.
  const redirects = new Map((await readFile(join(ROOT, '_redirects'), 'utf8')).split(/\r?\n/)
    .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split(/\s+/)).map(([from, to, status = '301']) => [from, { to, status: Number(status) }]));
  return new Promise((resolveStart) => {
    const server = createServer(async (req, res) => {
      const urlPath = new URL(req.url, 'http://x').pathname;
      const redirect = redirects.get(urlPath);
      if (redirect && [301, 302].includes(redirect.status)) { res.writeHead(redirect.status, { Location: redirect.to }).end(); return; }
      let file = await resolveFile(urlPath);
      let status = 200;
      if (!file || /\/_(headers|redirects)$/.test(urlPath)) {
        file = await resolveFile('/404.html');
        status = 404;
      }
      const headers = headersFor(rules, urlPath);
      if (headers.has('Content-Security-Policy')) headers.set('Content-Security-Policy', devCsp(headers.get('Content-Security-Policy')));
      // Netlify's default for anything without its own rule: cache, but revalidate every time.
      if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
      for (const [k, v] of headers) res.setHeader(k, v);
      if (!file) { res.writeHead(404).end('Not found'); return; }
      res.setHeader('Content-Type', TYPES[extname(file.full).toLowerCase()] || 'application/octet-stream');
      res.writeHead(status).end(await readFile(file.full));
    });
    server.listen(port, host, () => resolveStart(server));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2]) || undefined;
  const server = await startServer(port);
  const { port: p } = server.address();
  console.log(`BSEMS dev server: http://127.0.0.1:${p}/  (serving ${ROOT})`);
}
