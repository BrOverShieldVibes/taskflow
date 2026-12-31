import { build } from 'esbuild';
import { mkdir, copyFile, rm } from 'node:fs/promises';
await rm('dist', { recursive: true, force: true });
await mkdir('dist/public', { recursive: true });
await Promise.all([
  build({entryPoints:['app/main.tsx'], bundle:true, minify:true, platform:'browser', jsx:'automatic', outfile:'dist/public/app.js', define:{'process.env.NODE_ENV':'"production"'}}),
  build({entryPoints:['server/index.ts'], bundle:true, platform:'node', target:'node24', format:'esm', outfile:'dist/server.mjs'}),
  copyFile('app/globals.css','dist/public/app.css'),
  copyFile('public/index.html','dist/public/index.html'),
  copyFile('public/favicon.svg','dist/public/favicon.svg')
]);
