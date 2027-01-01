import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('shopping list starts with a green add button and no visible add-item form', async (t) => {
  // Bundle the TSX component while sharing React with the server renderer.
  const dir = await mkdtemp(join(process.cwd(), 'dist', 'shopping-ui-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const outfile = join(dir, 'shopping.mjs');
  await build({
    entryPoints: ['app/shopping.tsx'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    jsx: 'automatic',
    outfile,
  });
  const { default: Shopping } = await import(pathToFileURL(outfile).href);
  const html = renderToStaticMarkup(createElement(Shopping, {
    data: {
      shoplist: {
        shops: [{ id: 'general', name: 'General' }],
        items: [{ id: 'sample', name: 'Paint', shop: 'general', bought: false }],
        history: [],
      },
      tasks: [],
    },
    change: async () => true,
    busy: false,
    refresh: () => {},
  }));
  assert.match(html, /class="btn primary shopping-add-toggle"/);
  assert.match(html, /aria-label="Add shopping item"/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /id="shopping-add-item"/);
  assert.doesNotMatch(html, /Website URL \(optional\)/);
  assert.match(html, /Paint/);
  assert.match(html, /Bought and Arrived/);
});
