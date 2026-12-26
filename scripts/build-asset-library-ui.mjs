import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

await build({
  configFile: false,
  base: './',
  root: fileURLToPath(new URL('../src/asset-library-ui', import.meta.url)),
  plugins: [react()],
  build: {
    target: 'es2022',
    outDir: fileURLToPath(new URL('../packages/asset-library/extension/ui', import.meta.url)),
    // media/ holds the canonical originals, independently of this UI bundle.
    emptyOutDir: false,
    rollupOptions: { output: { entryFileNames: 'gallery.js', assetFileNames: 'gallery.[ext]' } },
  },
});
