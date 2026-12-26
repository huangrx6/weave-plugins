// Shared with the detached Electron decoder. Keep this function self-contained.
/** @param {Blob} file */
export async function imageInfo(file) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('无法识别这张图片。'); });
  const { width:w,height:h } = bitmap;
  try {
    if (w*h > 32_000_000 || Math.max(w,h) > 16384) throw new Error('图片尺寸过大，请选择 3200 万像素以内的图片。');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d',{ willReadFrequently:true });
    if (!ctx) throw Error('无法创建图片预览。');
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
    return { w,h,alpha, thumb:canvas.toDataURL('image/webp',.86) };
  } finally { bitmap.close(); }
}
