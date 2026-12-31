import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { compile } from './template.mjs';
import config from '../app.config.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = p => path.join(root, 'src/renderer', p);

const parts = {};
for (const f of await fs.readdir(src('parts'))) parts[f.replace('.html', '')] = await fs.readFile(src(`parts/${f}`), 'utf8');
// <!-- part:verification k --> puts a shared piece in, reading its values from `k`.
const fill = html => html.replace(/<!--\s*part:(\w+)\s+([\w.]+)\s*-->/g, (_, name, at) => {
  if (!parts[name]) throw new Error(`There is no part called ${name}.`);
  return parts[name].replaceAll('@', at);
});

const templates = {
  name: 'templates',
  setup(b) { b.onLoad({ filter: /\.tpl\.html$/ }, async a => ({ contents: compile(fill(await fs.readFile(a.path, 'utf8'))), loader: 'js', resolveDir: path.join(root, 'src/renderer') })); },
};
await fs.rm(path.join(root, 'dist'), { recursive: true, force: true });
await fs.mkdir(path.join(root, 'dist'), { recursive: true });
await esbuild.build({ entryPoints: [src('app.js'), src('menu.js')], outdir: path.join(root, 'dist'), bundle: true, format: 'esm', target: 'chrome140', plugins: [templates], logLevel: 'warning', sourcemap: true });
const title = config.name.replace(/&/g, '&amp;').replace(/</g, '&lt;');
for (const f of ['index.html', 'menu.html']) await fs.writeFile(path.join(root, 'dist', f), (await fs.readFile(src(f), 'utf8')).replaceAll('__APP_NAME__', () => title));
await fs.copyFile(src('style.css'), path.join(root, 'dist/style.css'));
console.log('Built dist/');
