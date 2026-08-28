// Production static server for the built client (Railway "client" service).
// Zero dependencies on purpose: `vite preview` is explicitly not a production
// server, and a runtime dep would have to survive devDependency pruning.
// Serves client/dist on $PORT with immutable caching for hashed/art assets.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../dist');
const PORT = Number(process.env.PORT ?? 4173);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

if (!fs.existsSync(ROOT)) {
  console.error(`[red-hollow] no build at ${ROOT} — run \`npm run build --workspace client\` first`);
  process.exit(1);
}

/** Resolve a URL path inside dist, or null if it escapes or does not exist. */
function resolveFile(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const full = path.join(ROOT, path.normalize(decoded));
  if (!full.startsWith(ROOT)) return null; // path traversal
  try {
    const stat = fs.statSync(full);
    if (stat.isDirectory()) return resolveFile(path.posix.join(decoded, 'index.html'));
    return full;
  } catch {
    return null;
  }
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  // Unknown paths fall back to the app shell (no server-side routes here).
  const file = resolveFile(req.url ?? '/') ?? path.join(ROOT, 'index.html');
  const ext = path.extname(file).toLowerCase();

  // /assets is content-hashed by Vite; /art is versioned by filename slug.
  const immutable = file.startsWith(path.join(ROOT, 'assets')) || file.startsWith(path.join(ROOT, 'art'));
  res.setHeader('Content-Type', TYPES[ext] ?? 'application/octet-stream');
  res.setHeader('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');

  if (req.method === 'HEAD') {
    res.writeHead(200, { 'Content-Length': fs.statSync(file).size }).end();
    return;
  }
  fs.createReadStream(file)
    .on('error', () => res.writeHead(500).end('read error'))
    .pipe(res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[red-hollow] client listening on :${PORT} (static, ${ROOT})`);
});
