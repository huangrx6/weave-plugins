import { imageInfo } from '../../packages/asset-library/extension/image-info.mjs';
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
  return { file:file.name, ...await imageInfo(file), original:await dataURL(file) };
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
