// Offline maintenance only. The package includes these previews so installs
// and regular builds require neither an image codec nor a network connection.
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import catalog from '../packages/asset-library/extension/catalog.json' with { type:'json' };
import { needsPreview } from '../packages/asset-library/extension/search.mjs';

const ui = new URL('../packages/asset-library/extension/ui/',import.meta.url);
mkdirSync(new URL('thumbs/',ui),{recursive:true});
let bytes = 0, originals = 0;
for (const a of catalog.filter(needsPreview)) {
  const from = fileURLToPath(new URL('media/'+a.id+'.'+a.format.toLowerCase(),ui));
  const to = fileURLToPath(new URL('thumbs/'+a.id+'.webp',ui));
  execFileSync('cwebp',['-quiet','-q','82','-resize',...(a.w >= a.h ? ['480','0'] : ['0','480']),from,'-o',to]);
  bytes += statSync(to).size;
  originals += a.size;
}
console.log({originals,bytes});
