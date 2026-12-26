import { useEffect, useState, type ReactNode } from 'react';
import { ImageOff, Star } from 'lucide-react';
import type { Asset } from './model';
import { invoke } from './bridge';

export function Picture({ asset, original = false }: { asset: Asset; original?: boolean }) {
  const [local,setLocal] = useState<{ key: string; url: string }>();
  const [broken,setBroken] = useState('');
  const key = asset.id + (original ? '-full' : '-thumb');
  useEffect(() => {
    if (!asset.local) return;
    let live = true;
    invoke<string>('image',{ id: asset.id, thumb: !original })
      .then(url => { if (live) setLocal({ key, url }); })
      .catch(() => { if (live) setBroken(key); });
    return () => { live = false; };
  }, [asset.local,asset.id,key,original]);
  const src = asset.local ? (local?.key === key ? local.url : undefined)
    : './media/' + asset.id + '.' + asset.format.toLowerCase();
  if (broken === key) return <span className="broken" role="img" aria-label="图片加载失败"><ImageOff /></span>;
  const cutout = asset.alpha && asset.type !== '界面截图' && asset.type !== '背景图';
  return src ? <img key={key} src={src} alt="" draggable={false} decoding="async" data-cutout={cutout}
    onError={() => setBroken(key)} /> : <span className="loading" />;
}

export function IconButton({ label, onClick, children, active, disabled, className = '' }: {
  label: string; onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean; className?: string;
}) {
  return <button className={'icon ' + className} type="button" aria-label={label} title={label}
    disabled={disabled} aria-pressed={active} onClick={onClick}>{children}</button>;
}

export function Favorite({ active, toggle }: { active: boolean; toggle: () => void }) {
  return <IconButton className="favorite" label={active ? '取消收藏' : '收藏'} active={active} onClick={toggle}>
    <Star fill={active ? 'currentColor' : 'none'} />
  </IconButton>;
}
