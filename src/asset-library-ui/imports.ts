import { invoke } from './bridge';
import type { Asset } from './model';

function dataURL(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('图片读取失败。'));
    reader.readAsDataURL(file);
  });
}

export async function prepare(file: File) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('请选择 PNG、JPEG 或 WebP 图片。');
  if (file.size > 10*1024*1024) throw new Error('单张图片不能超过 10 MB。');
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('无法识别这张图片。'); });
  const { width:w,height:h } = bitmap;
  try {
    if (w*h > 32_000_000 || Math.max(w,h) > 16384) throw new Error('图片尺寸过大，请选择 3200 万像素以内的图片。');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d',{ willReadFrequently:true })!;
    let alpha = false;
    // Check actual pixel coverage, including single-pixel cutouts, in bounded strips.
    if (file.type !== 'image/jpeg') {
      canvas.width = w;
      canvas.height = Math.min(256,h);
      for (let y=0; y<h && !alpha; y+=canvas.height) {
        ctx.clearRect(0,0,w,canvas.height);
        ctx.drawImage(bitmap,0,-y);
        const data = ctx.getImageData(0,0,w,Math.min(h-y,canvas.height)).data;
        for (let i=3; i<data.length; i+=4) if (data[i] < 255) { alpha=true; break; }
      }
    }
    const scale = Math.min(1,480/Math.max(w,h));
    canvas.width = Math.max(1,Math.round(w*scale));
    canvas.height = Math.max(1,Math.round(h*scale));
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return { file:file.name, w,h,alpha, thumb:canvas.toDataURL('image/webp',.86), original:await dataURL(file) };
  } finally { bitmap.close(); }
}

export async function copyImage(asset: Asset) {
  // The iframe has an opaque origin. Decode a bounded data URL instead of
  // reading cross-origin pixels from the display element.
  const img = new Image();
  img.src = await invoke<string>('image',{id:asset.id});
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = asset.format === 'SVG' ? 1024 : asset.w;
  canvas.height = asset.format === 'SVG' ? 1024 : asset.h;
  canvas.getContext('2d')!.drawImage(img,0,0,canvas.width,canvas.height);
  const png = canvas.toDataURL('image/png');
  if (png.length > 15*1024*1024) throw new Error('复制数据过大，请导出原图。');
  await invoke('copy',{id:asset.id,png});
}
