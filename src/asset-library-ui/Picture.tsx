import { useEffect, useState, type ReactNode } from 'react';
import { ImageOff, Star } from 'lucide-react';
import { needsPreview } from '../../packages/asset-library/extension/search.mjs';
import { thumbnail } from './thumbnails';
import type { Asset } from './model';
import { invoke } from './bridge';

export function Picture({ asset, original = false }: { asset: Asset; original?: boolean }) {
  return <Image key={asset.id + (original ? '-full' : '-thumb')} asset={asset} original={original} />;
}

function Image({ asset, original }: { asset:Asset; original:boolean }) {
  const [local,setLocal] = useState('');
  const [loaded,setLoaded] = useState(false);
  const [broken,setBroken] = useState(false);
  const [preview,setPreview] = useState(!original && needsPreview(asset));
  useEffect(() => {
    if (!asset.local) return;
    if (!original) return thumbnail(asset.id,url => url ? setLocal(url) : setBroken(true));
    let live = true;
    void invoke<string>('image',{id:asset.id}).then(url => { if (live) setLocal(url); },
      () => { if (live) setBroken(true); });
    return () => { live = false; };
  },[asset.local,asset.id,original]);
  const src = asset.local ? local : preview ? './thumbs/'+asset.id+'.webp'
    : './media/'+asset.id+'.'+asset.format.toLowerCase();
  if (broken) return <span className="broken" role="img" aria-label="图片加载失败"><ImageOff /></span>;
  const cutout = asset.alpha && asset.type !== '界面截图' && asset.type !== '背景图';
  return <>
    {!loaded && <span className="loading" aria-hidden />}
    {src && <img src={src} alt="" draggable={false} decoding="async" data-cutout={cutout}
      data-ready={loaded} onLoad={() => setLoaded(true)}
      onError={() => preview ? setPreview(false) : setBroken(true)} />}
  </>;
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
