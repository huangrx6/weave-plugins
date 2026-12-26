import { useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, Download, Hash, Maximize2, Minimize2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { describe } from '../../packages/asset-library/extension/search.mjs';
import { invoke } from './bridge';
import { copyImage } from './imports';
import type { Draft } from './ImportDialog';
import { background, bytes, dims, keys, orientation, papers, ratio, tint, type Asset, type Preferences } from './model';
import { Favorite, IconButton, Picture } from './Picture';

export function Detail({ asset, group, saved, toggle, index, length, move, select, paper, setPaper, close, edit, remove, status }: {
  asset: Asset; group: Asset[]; saved: boolean; toggle: () => void;
  index: number; length: number; move: (step:number) => void; select: (asset:Asset) => void;
  paper: Preferences['paper']; setPaper: (paper: Preferences['paper']) => void; close: () => void;
  edit: (draft:Draft) => void; remove: () => void; status: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [full,expand] = useState(false);
  const [busy,setBusy] = useState(false);
  const [notice,notify] = useState('');
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  },[]);
  useLayoutEffect(() => { notify(''); },[asset.id]);
  async function action(method: 'copy' | 'save' | 'reference') {
    setBusy(true);
    notify('');
    try {
      if (method === 'copy') { await copyImage(asset); notify('图片已复制'); }
      else if (await invoke(method,{ id:asset.id })) notify(method === 'save' ? '已导出原图' : '已复制素材编号');
    } catch (reason) { notify((reason as Error).message); }
    finally { setBusy(false); }
  }
  const { types,purposes } = describe(asset);
  const metrics = [
    ['用途',purposes.join('、')], ...(asset.keywords ? [['关键词',asset.keywords]] : []),
    ['尺寸',dims(asset)], ['比例', [orientation(asset),ratio(asset)].filter(v => v !== '其他比例').join(' · ')],
    ['格式',asset.format+' · '+bytes(asset)], ['背景',background(asset)], ['风格',asset.style], ['来源',asset.source], ...(asset.intake ? [['入库方式',asset.intake]] : []),
  ];
  return <dialog className="detail" ref={dialog} aria-labelledby="asset-name" data-full={full}
    onClick={event => { if (event.target === event.currentTarget) close(); }}
    onCancel={event => { event.preventDefault(); if (full) expand(false); else close(); }}
    onKeyDown={event => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault(); move(event.key === 'ArrowLeft' ? -1 : 1);
      }
    }}>
    <div className="detail-content">
      <header>
        <IconButton label="上一张" disabled={index <= 0} onClick={() => move(-1)}><ChevronLeft /></IconButton>
        <small>{index+1} / {length}</small>
        <IconButton label="下一张" disabled={index >= length-1} onClick={() => move(1)}><ChevronRight /></IconButton>
        <span className="detail-filename" title={asset.file}>{asset.file}</span>
        <Favorite active={saved} toggle={toggle} />
        <IconButton label={full ? '退出大图' : '放大预览'} onClick={() => expand(!full)}>{full ? <Minimize2 /> : <Maximize2 />}</IconButton>
        <IconButton label="关闭详情" onClick={close}><X /></IconButton>
      </header>
      <div className="detail-body">
        <div className="preview" data-paper={asset.alpha ? paper : 'plain'} data-tint={tint(asset)}>
          <button className="enlarge" onClick={() => expand(!full)} aria-label={full ? '恢复预览' : '查看大图'}>
            <Picture asset={asset} original />
          </button>
          {asset.alpha && <div className="papers" aria-label="预览背景" role="group">
            {keys(papers).map(value => <button key={value} aria-label={papers[value]} title={papers[value]}
              aria-pressed={paper === value} onClick={() => setPaper(value)}><i data-paper={value} /></button>)}
          </div>}
        </div>
        <section className="info">
          <div className="metadata">
            <div className="asset-title"><h2 id="asset-name">{asset.name}</h2>
              {asset.local && <>
                <IconButton label="编辑素材" onClick={() => edit({edit:asset})}><Pencil /></IconButton>
                <IconButton label="移除素材" onClick={remove}><Trash2 /></IconButton>
              </>}
            </div>
            <p>{types.join('、')} <span>/</span> {asset.topic}</p>
            <dl>{metrics.map(([k,v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            <div className="asset-title">
              <strong>{group.length > 1 ? '同款变体 · '+group.length : '同款变体'}</strong>
              {group.length > 1 && <IconButton label="添加同款变体" onClick={() => edit({parent:asset})}><Plus /></IconButton>}
            </div>
            {group.length > 1 ? <div className="siblings">
              {group.map(other => <button key={other.id} aria-pressed={other.id === asset.id} data-tint={tint(other)}
                aria-label={other.name+' · '+other.style} title={other.name+' · '+other.style} onClick={() => select(other)}>
                <Picture asset={other} />
              </button>)}
            </div> : <button className="add-variant" onClick={() => edit({parent:asset})}>添加另一种画法</button>}
          </div>
          <footer>
            {(notice || status) && <span className="notice" role="status">{notice || status}</span>}
            <button className="reference" title={asset.id} disabled={busy} onClick={() => action('reference')}><Hash />复制素材编号</button>
            <div className="actions">
              <button className="secondary" onClick={() => action('save')} disabled={busy}><Download />导出原图</button>
              <button className="primary" onClick={() => action('copy')} disabled={busy}>{notice === '图片已复制' ? <Check /> : <Copy />}复制图片</button>
            </div>
          </footer>
        </section>
      </div>
    </div>
  </dialog>;
}
