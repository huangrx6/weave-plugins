// Render the two marketplace slots from the same primitives. No plugin data is read.
import { chromium } from 'playwright-core';
import { readFile, writeFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Search } from 'lucide-react';

const catalog = JSON.parse(await readFile(new URL('../catalog.json', import.meta.url)));
const themes = {
  light: { bg: '#f8f8f7', paper: '#ffffff', ink: '#2b3033', line: '#d6d8d8', muted: '#717779', shade: '#eceeed', accent: '#32796e', tint: '#e0f0ea' },
  dark: { bg: '#202122', paper: '#2b2d2e', ink: '#e7eae9', line: '#474b4b', muted: '#abb2b0', shade: '#363a3a', accent: '#90d1bd', tint: '#304b46' },
};

const rect = (x,y,w,h,r=12,fill='paper',stroke='line') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="var(--${fill})" stroke="var(--${stroke})"/>`;
const dot = (cx,cy,r,fill='ink') => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--${fill})"/>`;
const line = (d,color='muted',width=2) => `<path d="${d}" fill="none" stroke="var(--${color})" stroke-width="${width}"/>`;
const text = (x,y,value,size=17,color='ink',weight=500,anchor='start') =>
  `<text x="${x}" y="${y}" fill="var(--${color})" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${value}</text>`;
const icon = (glyph,x,y,size,color='ink',strokeWidth=1.75) =>
  renderToStaticMarkup(createElement(glyph,{ x,y,size,color:'var(--'+color+')',strokeWidth }));
const lift = content => '<g filter="url(#shadow)">'+content+'</g>';
const at = (x,y,content,angle=0) => `<g transform="translate(${x} ${y}) rotate(${angle})">${content}</g>`;

const samples = new Map();
async function loadSamples() {
  for (const file of ['bg-anime.jpg','bg-forest-study.jpg','rocket.webp','arcade.webp','panda.webp']) {
    const image = await readFile(new URL('../packages/asset-library/extension/ui/media/' + file, import.meta.url));
    samples.set(file.split('.')[0], 'data:image/' + (file.endsWith('jpg') ? 'jpeg' : 'webp') + ';base64,' + image.toString('base64'));
  }
}
function assets(detail) {
  function picture(id,x,y,w,h) {
    const inset = id.startsWith('bg-') ? 0 : 13;
    return at(x,y,rect(0,0,w,h,9,inset?'tint':'shade','none') +
      '<clipPath id="clip-' + id + '"><rect width="' + w + '" height="' + h + '" rx="9"/></clipPath>' +
      '<image clip-path="url(#clip-' + id + ')" href="' + samples.get(id) + '" x="' + inset + '" y="' + inset +
      '" width="' + (w-2*inset) + '" height="' + (h-2*inset) + '" preserveAspectRatio="xMidYMid ' + (inset?'meet':'slice') + '"/>');
  }
  const gallery = picture('bg-anime',0,0,198,113)+picture('bg-forest-study',206,0,103,214)+
    picture('panda',0,121,95,93)+picture('arcade',103,121,95,93)+picture('rocket',317,0,104,214);
  if (!detail) return lift(at(110,73,'<g transform="rotate(-5 210 107)">'+rect(-12,-12,445,238,18)+gallery+'</g>'));
  return lift(rect(30,31,580,298,18))+line('M159 32V328','line',1)+icon(Search,49,52,16,'muted')+text(72,66,'搜索素材',14,'muted')+
    rect(40,85,109,32,6,'tint','none')+['全部素材','我的收藏','按风格   按用途','插画','图标','背景图'].map((name,i) =>
      text(52,107+i*37,name,15,i?'muted':'accent')).join('')+text(175,68,'全部素材',18,'ink',600)+
    text(500,67,'筛选',15,'muted')+text(552,67,'导入',15)+at(175,87,gallery);
}
const scenes = { 'asset-library': assets };
function artwork(key,detail,theme) {
  const colors = Object.entries(themes[theme]).map(([k,v])=>'--'+k+':'+v).join(';');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 640 360"
    style="${colors};--none:none;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif" stroke-linecap="round" stroke-linejoin="round">
    <defs>
      <filter id="shadow" x="-40%" y="-40%" width="180%" height="200%">
        <feDropShadow dx="0" dy="6" stdDeviation="7" flood-color="#0b191c" flood-opacity="${theme === 'dark' ? .22 : .07}"/>
      </filter>
      <pattern id="grid" width="16" height="16" patternUnits="userSpaceOnUse">${dot(8,8,.85,'line')}</pattern>
      <radialGradient id="fade"><stop offset="35%" stop-color="white"/><stop offset="100%" stop-color="black"/></radialGradient>
      <mask id="vignette"><rect width="640" height="360" fill="url(#fade)"/></mask>
    </defs>
    <rect width="640" height="360" fill="var(--bg)"/>
    <rect width="640" height="360" fill="url(#grid)" mask="url(#vignette)"/>
    ${scenes[key](detail)}
  </svg>`;
}

// Explicit authoring command only. Normal registry builds copy the checked-in WebPs.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ offline:true });
  for (const key of Object.keys(scenes)) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(key)) continue;
    if (key === 'asset-library') await loadSamples();
    const { media } = catalog.plugins['studio.' + key];
    for (const kind of ['cover','preview']) for (const theme of Object.keys(themes)) {
      const encoded = await page.evaluate(async svg => {
        const img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        canvas.getContext('2d').drawImage(img,0,0);
        return canvas.toDataURL('image/webp',.95).split(',')[1];
      }, artwork(key,kind==='preview',theme));
      const bytes = Buffer.from(encoded,'base64');
      if (bytes.toString('ascii',8,12)!=='WEBP') throw new Error('WebP export unavailable');
      await writeFile(new URL('../'+media[kind][theme],import.meta.url),bytes);
    }
  }
} finally {
  await browser.close();
}
