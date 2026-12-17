import { useEffect, useRef, useState } from 'react';
import { Copy, Download, Upload, Plus } from 'lucide-react';
import { invoke, notifyHost } from '../bridge';
import { canIllustrate, visualPlan, promptSheet, report, type EditorDeck } from '../model';
import type { SlideEntry } from '../types';

export async function upload(deck: EditorDeck, file: File) {
  if (file.size > 12 * 1024 * 1024) throw Error('单张图片不能超过 12 MB');
  const dataUrl = await new Promise<string>((res, rej) => {
    const reader = new FileReader();
    reader.onload = () => res(String(reader.result));
    reader.onerror = () => rej(reader.error);
    reader.readAsDataURL(file);
  });
  return (await invoke<{ relPath: string }>('uploadAsset', { deckId: deck.id, filename: file.name, dataUrl }))
    .relPath;
}
function download(text: string, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function VisualEditor({
  deck,
  index,
  save,
  go,
}: {
  deck: EditorDeck;
  index: number;
  save: (pages: SlideEntry[]) => Promise<boolean>;
  go: (i: number) => void;
}) {
  const [en, setEn] = useState(false),
    [copyText, setCopy] = useState(''),
    [busy, setBusy] = useState(false);
  const plans = deck.slides.map((s, i) => visualPlan(s, deck.style, i)),
    all = plans.flat().filter((p) => !p.optional),
    sheet = promptSheet(deck.slides, deck.style, en);
  const slide = deck.slides[index],
    slots = slide.slots,
    locked = !!slots.locked;
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notifyHost('提示词已复制', 'success');
    } catch {
      setCopy(text);
    }
  }
  function change(overrides: Record<string, any>) {
    return save(deck.slides.map((s, i) => (i === index ? { ...s, slots: { ...slots, ...overrides } } : s)));
  }
  function visualsOf(i: number) {
    return plans[i].map((p, j) => ({
      ...deck.slides[i].slots.visuals?.[j],
      id: p.id,
      image: p.path || undefined,
    }));
  }
  function field(j: number, key: string, label: string, placeholder = '') {
    const initial = slots.visuals?.[j]?.[key] || '';
    return (
      <label key={key}>
        {label}
        <input
          key={JSON.stringify([slide.id, key, initial])}
          disabled={locked}
          defaultValue={initial}
          placeholder={placeholder}
          onBlur={(e) => {
            if (e.target.value === initial) return;
            const vs = visualsOf(index);
            vs[j][key] = e.target.value.trim();
            void change({ visuals: vs });
          }}
        />
      </label>
    );
  }
  async function importFiles(files: File[], pos?: number) {
    if (!files.length) return;
    setBusy(true);
    try {
      const updates = deck.slides.slice(),
        seen = new Set<string>();
      const matches = files.map((file) => {
        const name = file.name.replace(/\.[^.]+$/, '').toLowerCase();
        const i =
          pos === undefined
            ? plans.findIndex((ps) => ps.some((p) => p.file.toLowerCase() === name + '.png'))
            : index;
        const j = pos ?? plans[i]?.findIndex((p) => p.file.toLowerCase() === name + '.png');
        if (i < 0 || j < 0 || seen.has(name))
          throw Error('文件名重复或找不到图框：' + file.name + '，请使用清单中的文件名');
        if (updates[i].slots.locked) throw Error('第 ' + (i + 1) + ' 页已锁定');
        seen.add(name);
        return { file, i, j };
      });
      for (const { i, j, file } of matches) {
        const s = updates[i],
          visuals = s === deck.slides[i] ? visualsOf(i) : [...s.slots.visuals];
        visuals[j] = { ...visuals[j], original: undefined, image: await upload(deck, file) };
        updates[i] = {
          ...s,
          slots: {
            ...s.slots,
            visuals,
            image: visuals[0].image || '',
            imageSvg: '',
            variant: s.slots.variant === 'plain' ? 'auto' : s.slots.variant,
          },
        };
      }
      await save(updates);
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  function picker(pos?: number) {
    return (
      <label className="file">
        <Upload />
        {pos === undefined ? '按文件名批量导入' : '导入图片'}
        <input
          disabled={busy}
          type="file"
          multiple={pos === undefined}
          accept="image/png,image/jpeg"
          onChange={(e) => {
            void importFiles(Array.from(e.target.files || []), pos);
            e.target.value = '';
          }}
        />
      </label>
    );
  }
  return (
    <>
      <div className="row spread">
        <span className="inspector-section-label">提示词语言</span>
        <div className="modes">
          <button aria-pressed={!en} onClick={() => setEn(false)}>
            中文
          </button>
          <button aria-pressed={en} onClick={() => setEn(true)}>
            English
          </button>
        </div>
      </div>
      {plans[index].length === 0 && (
        <div className="inspector-empty-note">
           {canIllustrate(slide) ? (
            <button className="secondary" disabled={locked}
              onClick={() => change({ visuals: [{id: 'image-1'}], variant: 'auto' })}>
              <Plus />为本页添加配图说明
            </button>
          ) : <p>需要把配图与业务图放在同一页时，可用组合页。</p>}
        </div>
      )}
      {plans[index].map((p, j) => (
        <div key={p.id} className="group-item">
          <div className="row spread group-item-head">
            <b>
              {p.file} · {p.ratio}
            </b>
            <span className={`qa-badge ${p.disabled || p.optional ? '' : p.path ? 'is-ok' : 'is-warn'}`}>
              {p.disabled ? '当前无图' : p.path ? '已导入' : p.optional ? '可选' : '待导入'}
            </span>
          </div>
          <small>建议尺寸 {p.pixels}</small>
          <label className="row">
            <input type="checkbox" style={{width:'auto'}} checked={p.sourceOnly} disabled={locked||slots.backdrop==='photo'} onChange={e=>{
              const visuals=visualsOf(index);
              visuals[j].sourceOnly=e.target.checked;
              void change({visuals});
            }}/>
            仅用原图（截图、凭证等）
          </label>
          {field(
            j,
            en ? 'subjectEn' : 'subject',
            en ? '英文主体描述' : '主体与画面要求',
            slots.visuals?.[j]?.subject || slots.title,
          )}
          {!p.sourceOnly && <details>
            <summary>画面细节与光影</summary>
            <div className="accordion-body">
              {!en && (
                <>
                  {field(j, 'focus', '视觉焦点', '例如，杯口的细小水珠')}
                  {field(j, 'scene', '环境与背景', '例如，窗外虚化的写字楼')}
                </>
              )}
              {field(j, en ? 'detailsEn' : 'details', en ? '英文画面细节' : '材质与动作')}
              {field(j, en ? 'cameraEn' : 'camera', en ? '英文镜头描述' : '镜头与视角')}
              {field(j, en ? 'lightingEn' : 'lighting', en ? '英文光影描述' : '补充光影要求')}
            </div>
          </details>}
          <textarea
            readOnly
            rows={6}
            aria-label="配图提示词"
            value={en ? p.english : p.prompt}
            onFocus={(e) => e.target.select()}
          />
          <div className="row">
            <button className="secondary" onClick={() => copy(en ? p.english : p.prompt)}>
              <Copy />
              {p.sourceOnly?'复制采集要求':'复制提示词'}
            </button>
            {!locked && picker(j)}
            {!locked && p.path && (
              <button
                className="secondary danger"
                onClick={() => {
                  const vs = visualsOf(index);
                  delete vs[j].image;
                  delete vs[j].original;
                  void change({ visuals: vs, ...(!j ? { image: '', imageSvg: '' } : {}) });
                }}
              >
                移除图片
              </button>
            )}
          </div>
          {!locked && p.path && (
            <Crop
              key={p.path}
              deckId={deck.id}
              path={slots.visuals?.[j]?.original || p.path}
              aspect={p.box.w / p.box.h}
              apply={async (ref) => {
                const vs = visualsOf(index);
                vs[j].original = vs[j].original || p.path;
                vs[j].image = ref;
                await change({ visuals: vs, ...(!j ? { image: ref, imageSvg: '' } : {}) });
              }}
            />
          )}
        </div>
      ))}
      {!locked && plans[index].length > 0 && (
        <div className="row">
          <button className="secondary" onClick={() => change({ variant: slots.variant === 'plain' ? 'auto' : 'plain' })}>
            {slots.variant === 'plain' ? '恢复图框' : '切换无图版'}
          </button>
          {plans[index].length === 1 ? (
            <button
              className="secondary"
              onClick={() =>
                change({ backdrop:slots.backdrop==='photo'?'auto':slots.backdrop,imageUse:'auto',visuals: [...visualsOf(index), { id: 'image-2', subject: slots.title }] })
              }
            >
              <Plus />
              添加第二图框
            </button>
          ) : (
            <button className="secondary" onClick={() => change({ visuals: visualsOf(index).slice(0, 1) })}>
              移除第二图框
            </button>
          )}
        </div>
      )}
      <div className="group-item">
        <div className="row spread group-item-head">
          <b>全稿配图清单</b>
          <small>{all.filter((p) => !p.disabled).length} 张</small>
        </div>
        <div className="visual-chip-list">
          {all.map((p) => {
            const targetIdx = plans.findIndex((ps) => ps.includes(p));
            const statusClass = p.disabled || p.optional ? '' : p.path ? 'is-ok' : 'is-warn';
            return (
              <button
                key={p.file}
                className={`secondary visual-chip ${targetIdx === index ? 'is-active' : ''}`}
                onClick={() => go(targetIdx)}
              >
                <span className={`tool-dot ${statusClass}`} />
                <span>{p.file}</span>
                <small>{p.disabled ? '无图' : p.path ? '已导入' : p.optional ? '可选' : '待补'}</small>
              </button>
            );
          })}
        </div>
        <div className="row">
          <button className="secondary" disabled={!sheet} onClick={() => copy(sheet)}>
            <Copy />
            复制全部
          </button>
          <button className="secondary" disabled={!sheet} onClick={() => download(sheet, deck.code + '-images.md')}>
            <Download />
            导出清单
          </button>
          {picker()}
        </div>
      </div>
      {copyText && (
        <textarea readOnly aria-label="手动复制" onFocus={(e) => e.target.select()} value={copyText} />
      )}
    </>
  );
}

// Keep the imported original immutable. The derived file is shared by preview
// and export, so neither renderer needs to approximate a user crop.
function Crop({
  deckId,
  path,
  aspect,
  apply,
}: {
  deckId: string;
  path: string;
  aspect: number;
  apply: (ref: string) => Promise<void>;
}) {
  const [src, set] = useState<HTMLImageElement | null>(null);
  const [x, horizontal] = useState(50),
    [y, vertical] = useState(50),
    [zoom, magnify] = useState(1);
  const canvas = useRef<HTMLCanvasElement>(null);
  async function load() {
    try {
      const { dataUrl } = await invoke<{ dataUrl: string }>('getAssetDataUrl', { deckId, assetPath: path });
      if (!dataUrl) throw Error('原图不可用');
      const img = new Image();
      img.src = dataUrl;
      await img.decode();
      set(img);
    } catch (e) {
      report(e);
    }
  }
  useEffect(() => {
    if (!src || !canvas.current) return;
    const c = canvas.current,
      w = Math.min(src.width, src.height * aspect) / zoom,
      h = w / aspect;
    c.width = Math.max(1, Math.round(Math.min(w, 2160)));
    c.height = Math.max(1, Math.round(c.width / aspect));
    c.getContext('2d')?.drawImage(
      src,
      ((src.width - w) * x) / 100,
      ((src.height - h) * y) / 100,
      w,
      h,
      0,
      0,
      c.width,
      c.height,
    );
  }, [src, x, y, zoom, aspect]);
  const [finding, setFinding] = useState(false);
  async function suggest() {
    if (!src || finding) return;
    setFinding(true);
    try {
      const { default: smartcrop } = await import('smartcrop');
      const { topCrop: rect } = await smartcrop.crop(src, {
        width: Math.round(400 * aspect), height: 400, minScale: 0.85,
      });
      const bound = (n: number) => Math.min(100, Math.max(0, Math.round(n)));
      const scale = Math.min(3, Math.max(1, Math.min(src.width, src.height * aspect) / rect.width));
      const w = Math.min(src.width, src.height * aspect) / scale;
      const h = w / aspect;
      horizontal(src.width - w < 1 ? 50 : bound(100 * (rect.x + (rect.width - w) / 2) / (src.width - w)));
      vertical(src.height - h < 1 ? 50 : bound(100 * (rect.y + (rect.height - h) / 2) / (src.height - h)));
      magnify(scale);
    } catch (e) {
      report(e);
    } finally {
      setFinding(false);
    }
  }
  async function commit() {
    if (!canvas.current) return;
    try {
      const { relPath } = await invoke<{ relPath: string }>('uploadAsset', {
        deckId,
        filename: 'crop.png',
        dataUrl: canvas.current.toDataURL('image/png'),
      });
      await apply(relPath);
      set(null);
    } catch (e) {
      report(e);
    }
  }
  if (!src) return <button className="secondary" onClick={load}>裁切与焦点</button>;
  return (
    <>
      <canvas className="crop-preview" ref={canvas} />
      <button className="secondary" disabled={finding} onClick={suggest}>
        {finding?'正在分析构图…':'建议裁切位置'}
      </button>
      <label>
        缩放
        <input
          type="range"
          value={zoom}
          min="1"
          max="3"
          step=".05"
          onChange={(e) => magnify(+e.target.value)}
        />
      </label>
      <label>
        水平焦点
        <input type="range" value={x} onChange={(e) => horizontal(+e.target.value)} />
      </label>
      <label>
        垂直焦点
        <input type="range" value={y} onChange={(e) => vertical(+e.target.value)} />
      </label>
      <div className="row">
        <button className="secondary" onClick={() => set(null)}>取消</button>
        <button className="primary" disabled={finding} onClick={commit}>
          应用裁切
        </button>
      </div>
    </>
  );
}
