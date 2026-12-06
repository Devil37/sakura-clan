import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const port = Number(process.env.SAKURA_PORT || 3000);

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    if (pathname === '/api/clan' || pathname === '/api/rpo-profile') {
      try {
        const { default: handler } = await (pathname === '/api/clan' ? import('../api/clan.js') : import('../api/rpo-profile.js'));
        await handler(request, {
          setHeader: (key, value) => response.setHeader(key, value),
          status: (code) => ({ json: (value) => response.writeHead(code, { 'Content-Type': types['.json'] }).end(JSON.stringify(value)) }),
        });
      } catch {
        response.writeHead(503, { 'Content-Type': types['.json'] }).end(JSON.stringify({ error: 'Чтобы получать статистику RPO, установите зависимости с npm install.' }));
      }
      return;
    }
    if (!['/', '/index.html', '/manifest.webmanifest'].includes(pathname) && !/^\/(?:assets|data)\//.test(pathname)) {
      response.writeHead(404).end();
      return;
    }
    const file = resolve(root, pathname === '/' ? 'index.html' : '.' + pathname);
    const directories = ['assets', 'data'].map((dir) => resolve(root, dir) + sep);
    if (![resolve(root, 'index.html'), resolve(root, 'manifest.webmanifest')].includes(file) && !directories.some((dir) => file.startsWith(dir))) {
      response.writeHead(404).end();
      return;
    }
    const info = await stat(file);
    if (!info.isFile()) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Content-Length': info.size, 'Cache-Control': 'no-cache' });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).pipe(response);
  } catch {
    if (response.headersSent) response.destroy();
    else response.writeHead(404).end();
  }
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Порт ${port} занят. Задайте другой через SAKURA_PORT.` : error.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => console.log(`Сакура v10 — http://127.0.0.1:${server.address().port}/`));
