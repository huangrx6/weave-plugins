import { fileURLToPath } from 'node:url';

// The view only receives the bundled artwork, never arbitrary extension files.
const names = new Set([
  'enterprise',
  'anime',
  'anime-scene',
  'sketch',
  'sketch-paper',
  'sketch-journey',
  'forest-study',
  'editorial-study',
  'ink-study',
  'night-study',
]);
export function themeAsset(id) {
  return names.has(id) ? fileURLToPath(new URL('./themes/' + id + '.jpg', import.meta.url)) : null;
}
