import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const source = new URL('src/', root);
const files = await readdir(source, { recursive: true });
for (const file of files.filter((name) => name.endsWith('.js'))) {
  const result = spawnSync(process.execPath, ['--check', fileURLToPath(source) + file], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status || 1);
}

const dist = new URL('dist/', root);
await mkdir(dist, { recursive: true });
for (const entry of ['index.html', 'src', 'assets']) {
  await cp(new URL(entry, root), new URL(entry, dist), { recursive: true });
}
// All module URLs in a deployment share one revision, including nested imports.
const revision = createHash('sha256');
const modules = files.filter(name => name.endsWith('.js')).sort();
for (const name of [...modules, 'styles/arena.css']) {
  revision.update(name).update(await readFile(new URL(name, source)));
}
const suffix = '?v=' + revision.digest('hex').slice(0, 12);
for (const name of modules) {
  const file = new URL('src/' + name, dist);
  const code = await readFile(file, 'utf8');
  await writeFile(file, code.replace(/(\bfrom\s+['"]\.\.?\/[^'"]+\.js)(['"])/g, '$1' + suffix + '$2'));
}
const index = new URL('index.html', dist);
const html = await readFile(index, 'utf8');
await writeFile(index, html.replace(/(\.\/src\/(?:main\.js|styles\/arena\.css))"/g, '$1' + suffix + '"'));
console.log('Built dist/ (HTML, JavaScript, CSS, local assets).');
