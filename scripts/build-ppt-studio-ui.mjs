#!/usr/bin/env node
/**
 * Builds `src/ppt-studio-ui/` into fully offline static assets at
 * `packages/ppt-studio/extension/ui/`, and optionally bundles `pptxgenjs`
 * into a standalone zero-dependency CJS module at
 * `packages/ppt-studio/extension/vendor/pptxgen.cjs`.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UI_SRC = path.join(ROOT, 'src/ppt-studio-ui');
const OUT_DIR = path.join(ROOT, 'packages/ppt-studio/extension/ui');
const VENDOR_OUT = path.join(ROOT, 'packages/ppt-studio/extension/vendor/pptxgen.cjs');

// Ship just the layout primitives. The extension also runs in an offline Node host.
await createRequire(import.meta.resolve('vite'))('esbuild').build({
  stdin: { contents: "export { hierarchy, tree } from 'd3-hierarchy';", resolveDir: ROOT },
  bundle: true, format: 'esm', minify: true,
  outfile: path.join(path.dirname(VENDOR_OUT), 'd3-tree.mjs'),
});
fs.copyFileSync(path.join(ROOT, 'node_modules/d3-hierarchy/LICENSE'),
  path.join(OUT_DIR, '../notices/d3-hierarchy-ISC.txt'));

for (const [name, exports] of [
  ['culori', 'interpolate, formatHex, wcagContrast'],
  ['fflate', 'zipSync, unzipSync, strToU8, strFromU8'],
  ['smartcrop', ''],
]) {
  if (exports) await createRequire(import.meta.resolve('vite'))('esbuild').build({
    stdin: { contents: "export { " + exports + " } from '" + name + "';", resolveDir: ROOT },
    bundle: true, format: 'esm', minify: true,
    outfile: path.join(path.dirname(VENDOR_OUT), name + '.mjs'),
  });
  fs.copyFileSync(path.join(ROOT, 'node_modules', name, 'LICENSE'),
    path.join(OUT_DIR, '../notices', name + '-MIT.txt'));
}

async function bundlePptxGen() {
  const entry = path.join(ROOT, 'node_modules/pptxgenjs/dist/pptxgen.cjs.js');
  if (!fs.existsSync(entry)) {
    if (fs.existsSync(VENDOR_OUT)) {
      console.log(`• Kept existing standalone vendor bundle -> ${path.relative(ROOT, VENDOR_OUT)}`);
      return;
    }
    throw new Error('未找到 pptxgenjs，请安装或确保 vendor/pptxgen.cjs 存在');
  }
  const viteRequire = createRequire(import.meta.resolve('vite'));
  const esbuild = viteRequire('esbuild');
  fs.mkdirSync(path.dirname(VENDOR_OUT), { recursive: true });
  await esbuild.build({
    // Match PptxGenJS text/image shape ids. Its table id uses the slide number
    // and collides with other shapes on early slides, which breaks OOXML.
    stdin: {
      contents: fs.readFileSync(entry, 'utf8').replace(
        'intTableNum * slide._slideNum + 1', 'idx + 2',
      ),
      resolveDir: path.dirname(entry),
      sourcefile: path.basename(entry),
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    minify: true,
    outfile: VENDOR_OUT,
    external: ['node:*'],
  });
  console.log(`✓ Bundled standalone pptxgenjs -> ${path.relative(ROOT, VENDOR_OUT)}`);
}

if (process.argv.includes('--vendor-only')) {
  await bundlePptxGen();
  process.exit(0);
}

if (process.argv.includes('--with-vendor') || !fs.existsSync(VENDOR_OUT)) {
  await bundlePptxGen();
}

await build({
  configFile: false,
  base: './',
  root: UI_SRC,
  plugins: [react()],
  build: {
    target: 'es2022',
    outDir: OUT_DIR,
    emptyOutDir: true,
    assetsInlineLimit: 0,
  },
});

console.log(`✓ Built ppt-studio offline UI -> ${path.relative(ROOT, OUT_DIR)}`);
