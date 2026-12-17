// PptxGenJS emits only solid backgrounds. Upgrade the targeted fill in the
// generated file, leaving notes, body text, relationships and images intact.
import fs from 'node:fs';
import { zipSync, unzipSync, strFromU8, strToU8 } from './vendor/fflate.mjs';

function gradient(stops) {
  const colors = stops
    .map(({ at, color, opacity }) => {
      if (!/^[a-f0-9]{6}$/i.test(color)) throw Error('背景颜色无效');
      return (
        '<a:gs pos="' +
        at * 1000 +
        '"><a:srgbClr val="' +
        color +
        '"><a:alpha val="' +
        opacity * 1000 +
        '"/></a:srgbClr></a:gs>'
      );
    })
    .join('');
  return '<a:gradFill><a:gsLst>' + colors + '</a:gsLst><a:lin ang="0" scaled="0"/></a:gradFill>';
}
export function writeGradients(file, plans) {
  if (!plans.some((p) => p.background.stops)) return;
  const parts = unzipSync(fs.readFileSync(file));
  plans.forEach(({ background: bg }, i) => {
    if (!bg.stops) return;
    const key = 'ppt/slides/slide' + (i + 1) + '.xml';
    const input = strFromU8(parts[key]);
    const fill = gradient(bg.stops);
    const xml = bg.photo
      ? input.replace(/<p:sp>[\s\S]*?<\/p:sp>/g, (sp) =>
          sp.includes('name="photo-scrim"') ? sp.replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/, fill) : sp,
        )
      : input.replace(/<p:bg>[\s\S]*?<\/p:bg>/, '<p:bg><p:bgPr>' + fill + '<a:effectLst/></p:bgPr></p:bg>');
    if (xml === input) throw Error('第 ' + (i + 1) + ' 页背景写入失败');
    parts[key] = strToU8(xml);
  });
  fs.writeFileSync(file, zipSync(parts, { level: 1 }));
}
