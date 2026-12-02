import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname);
const dist = resolve(root, 'dist');
mkdirSync(dist, { recursive: true });

await Promise.all([
  esbuild.build({
    entryPoints: [resolve(root, 'src/background.ts')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    outfile: resolve(dist, 'background.js'),
  }),
  esbuild.build({
    entryPoints: [resolve(root, 'src/content-script.ts')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    outfile: resolve(dist, 'content-script.js'),
  }),
  esbuild.build({
    entryPoints: [resolve(root, 'src/popup.ts')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    outfile: resolve(dist, 'popup.js'),
  }),
]);

for (const file of ['manifest.json', 'popup.html', 'popup.css']) {
  copyFileSync(resolve(root, file), resolve(dist, file));
}

console.log('Wbtoon browser-extension built into dist/');
