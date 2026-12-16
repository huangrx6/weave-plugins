#!/usr/bin/env node
/**
 * Builds `src/notes-library-ui/` into fully offline static assets at
 * `packages/notes-library/extension/ui/`.
 */
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UI_SRC = path.join(ROOT, 'src/notes-library-ui');
const OUT_DIR = path.join(ROOT, 'packages/notes-library/extension/ui');

/** Bundle pdfjs-dist CJK CMaps & standard fonts offline inside ui/pdfjs/. */
function pdfjsOfflineAssets() {
  const pkgRoot = path.dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')));
  const subdirs = ['cmaps', 'standard_fonts'];
  return {
    name: 'notes-pdfjs-assets',
    generateBundle() {
      for (const subdir of subdirs) {
        const dir = path.join(pkgRoot, subdir);
        for (const entry of readdirSync(dir)) {
          const full = path.join(dir, entry);
          if (!statSync(full).isFile()) continue;
          this.emitFile({
            type: 'asset',
            fileName: `pdfjs/${subdir}/${entry}`,
            source: readFileSync(full),
          });
        }
      }
    },
  };
}

await build({
  configFile: false,
  base: './',
  root: UI_SRC,
  resolve: { dedupe: ['react', 'react-dom'] },
  plugins: [react(), pdfjsOfflineAssets()],
  build: { target: 'es2022', outDir: OUT_DIR, emptyOutDir: true, assetsInlineLimit: 0 },
});

console.log(`✓ Built standalone Notes Library plugin UI -> ${path.relative(ROOT, OUT_DIR)}`);
