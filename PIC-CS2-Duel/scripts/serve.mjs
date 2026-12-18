import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL(process.argv.includes('--dist') ? '../dist/' : '../', import.meta.url));
const portOption = process.argv.indexOf('--port');
const port = portOption === -1 ? 5173 : Number(process.argv[portOption + 1]);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.svg': 'image/svg+xml',
};

createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    const route = relative(root, file).replaceAll('\\', '/');
    if (!(route === 'index.html' || route.startsWith('src/') || route.startsWith('assets/'))) {
      response.writeHead(404).end();
      return;
    }
    const info = await stat(file);
    const type = types[extname(file)];
    if (!info.isFile() || !type) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control': 'no-store' });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
}).on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? 'Port in use. Try npm run dev -- --port 5174.' : error.message);
  process.exitCode = 1;
}).listen(port, '127.0.0.1', () => console.log(`PIC-CS2-Duel  http://localhost:${port}/`));
