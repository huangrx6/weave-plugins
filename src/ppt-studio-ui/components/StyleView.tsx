import { upload } from './VisualEditor';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, LayoutGrid, PanelBottom, Sparkles } from 'lucide-react';
import { dispatchToAi, invoke, notifyHost } from '../bridge';
import { buildDefaultStyle, titleOf, report, type EditorDeck } from '../model';
import type { SlideEntry, PptSnapshot, StyleSpec, PrototypeId } from '../types';
import { SlideCanvas } from './SlideCanvas';

export function requestPages(deck: EditorDeck, snapshot: PptSnapshot) {
  const trial = deck.outline.length > 6 && !deck.trialConfirmed;
  dispatchToAi(
    snapshot.conversationId,
    '使用 ppt-studio 读取 ' +
      deck.code +
      ' 的大纲和现有页面。' +
      (trial ? '先做 4–6 页试做，包含封面、最难页和结尾。' : '补齐所有缺少的页面。') +
      '按大纲原 id 用 ppt_upsert_slides 的 merge 保留已有页。配图填写 visuals 主体和场景，勿画 SVG。运行 ppt_build_and_qa 后停下供我审阅。',
  );
}

// A finished slide keeps the user's explicit layout. Before authoring, use
// labelled examples instead of inventing values or recycling outline titles.
function styleSamples(deck: EditorDeck, snapshot: PptSnapshot): SlideEntry[] {
  if (deck.slides.length) return deck.slides;
  const cover = deck.outline.find((o) => o.prototype === 'cover');
  const types = new Set<PrototypeId>(deck.outline.map((o) => o.prototype));
  types.delete('cover');
  for (const type of ['stats', 'process', 'chart'] as const) if (types.size < 3) types.add(type);
  return [
    {
      id: 'cover',
      prototype: 'cover',
      slots: {
        title: cover?.title || deck.title,
        subtitle: cover?.coreMessage || deck.brief.coreMessage,
        meta: deck.author,
        eyebrow: deck.brief.occasion,
      },
    },
    ...Array.from(types, (prototype) => ({
      id: prototype,
      prototype,
      slots: snapshot.prototypeMeta[prototype].defaultSlots,
    })),
  ];
}

export function StyleView({
  deck,
  snapshot,
  next,
  onChanged,
}: {
  deck: EditorDeck;
  snapshot: PptSnapshot;
  next: () => void;
  onChanged: (changed: boolean) => void;
}) {
  const [selected, set] = useState(deck.style);
  const [index, pick] = useState(0);
  const [previewMode, setPreviewMode] = useState<'single' | 'grid'>('grid');
  const [busy, setBusy] = useState(false);

  const logoInput = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = gallery.current;
    if (!list) return;
    const reveal = () =>
      list.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [selected.familyId]);

  const families = snapshot.styleFamilies;
  const orderedIds = [
    'enterprise',
    'anime',
    'sketch',
    'business',
    'minimal',
    'dark-tech',
    'warm-editorial',
    'bold-contrast',
    'oriental-minimal',
    'fresh-nature',
  ].filter((id) => families.some((f) => f.id === id));
  const font = snapshot.env.recommendedFont;
  const family = families.find((f) => f.id === selected.familyId);
  const isDirty = JSON.stringify(selected) !== JSON.stringify(deck.style);
  useEffect(() => {
    onChanged(isDirty);
    return () => onChanged(false);
  }, [isDirty, onChanged]);

  const samples = styleSamples(deck, snapshot);
  const sample = samples[Math.min(index, samples.length - 1)];
  // The catalogue always shows each template. The stage retains user photos
  // and manual placement, even in an older deck with a plain cover.
  const original = samples.find((s) => s.prototype === 'cover')?.slots;
  const coverSlide: SlideEntry = {
    id: 'catalogue',
    prototype: 'cover',
    slots: {
      title: original?.title || deck.title,
      eyebrow: original?.eyebrow,
      subtitle: original?.subtitle,
      meta: original?.meta,
    },
  };
  const customCover =
    original &&
    (original.image ||
      original.visuals?.some((v: any) => v.image) ||
      (original.variant && original.variant !== 'auto'));

  async function lock(send: boolean) {
    setBusy(true);
    try {
      const result = await invoke<EditorDeck>('confirmGate', {
        deckId: deck.id,
        gate: 'style',
        style: selected,
      });
      if (deck.styleLocked && !send) {
        notifyHost('已应用新风格', 'success');
      }
      next();
      if (send) requestPages(result, snapshot);
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="style-shell">
      <div className="style-workspace">
        <aside className="style-rail" aria-label="设计风格目录">
          <div className="style-rail-head">
            <b>设计风格</b>
            <small>{orderedIds.length} 种风格</small>
          </div>
          <div className="style-rail-body">
            {deck.styleCandidates.length > 0 && (
              <div className="style-section">
                <div className="palette-row">
                  {deck.styleCandidates.map((c) => (
                    <button
                      key={c.id}
                      className="secondary"
                      onClick={() => set({ ...c.style, brand: c.style.brand || selected.brand })}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="style-browser">
              <button
                className="style-scroll"
                aria-label="查看前面的风格"
                onClick={() => gallery.current?.scrollBy({ left: -240, behavior: 'smooth' })}
              >
                <ChevronLeft />
              </button>
              <div className="style-gallery-grid" ref={gallery}>
                {orderedIds.map((id) => {
                  const preset =
                    selected.familyId === id ? selected : (buildDefaultStyle(font, id) as StyleSpec);
                  const fam = families.find((f) => f.id === id);
                  const active = selected.familyId === id;
                  return (
                    <button
                      key={id}
                      className="style-thumb-card"
                      aria-pressed={active}
                      onClick={() => set({ ...preset, brand: selected.brand })}
                    >
                      <div className="style-thumb-preview">
                        {coverSlide && (
                          <SlideCanvas
                            slide={coverSlide}
                            deckId={deck.id}
                            style={preset}
                            pageNum={1}
                            totalPages={samples.length}
                          />
                        )}
                        {active && (
                          <span className="style-thumb-check" aria-hidden="true">
                            <Check />
                          </span>
                        )}
                      </div>
                      <div className="style-thumb-meta">
                        <b>{fam?.name || id}</b>
                      </div>
                    </button>
                  );
                })}
              </div>

              <button
                className="style-scroll"
                aria-label="查看更多风格"
                onClick={() => gallery.current?.scrollBy({ left: 240, behavior: 'smooth' })}
              >
                <ChevronRight />
              </button>
            </div>
            {family && family.palettes.length > 0 && (
              <div className="style-section">
                <div className="palette-row palette-options">
                  {family.palettes.map((p) => (
                    <button
                      key={p.id}
                      title={p.label}
                      aria-label={p.label}
                      aria-pressed={selected.paletteId === p.id}
                      onClick={() =>
                        set({
                          ...selected,
                          paletteId: p.id,
                          name: family.name + ' · ' + p.label,
                          colors: { ...selected.colors, ...p.colors },
                        })
                      }
                    >
                      <span className="swatches">
                        {[p.colors.primary, p.colors.accent, p.colors.surface].map((color, k) => (
                          <i key={k} style={{ background: '#' + color }} />
                        ))}
                      </span>
                      <span className="palette-label">
                        {p.label.split(' ')[0]}
                        <span className="palette-rest">{p.label.slice(p.label.split(' ')[0].length)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selected.familyId === 'enterprise' && (
              <details
                className="accordion-card brand-fields"
                onToggle={(e) => {
                  if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' });
                }}
              >
                <summary>企业名称、标志与页脚</summary>
                <div className="accordion-body">
                  <label>
                    企业或部门名称
                    <input
                      maxLength={32}
                      placeholder="可留空"
                      value={selected.brand?.name || ''}
                      onChange={(e) =>
                        set({ ...selected, brand: { ...selected.brand, name: e.target.value } })
                      }
                    />
                  </label>
                  <label>
                    页脚
                    <input
                      maxLength={72}
                      placeholder="如  内部培训资料"
                      value={selected.brand?.footer || ''}
                      onChange={(e) =>
                        set({ ...selected, brand: { ...selected.brand, footer: e.target.value } })
                      }
                    />
                  </label>
                  <div className="palette-row">
                    <button className="secondary" disabled={busy} onClick={() => logoInput.current?.click()}>
                      {selected.brand?.logo ? '更换标志' : '上传标志'}
                    </button>
                    {selected.brand?.logo && (
                      <button
                        className="secondary"
                        onClick={() => set({ ...selected, brand: { ...selected.brand, logo: undefined } })}
                      >
                        移除
                      </button>
                    )}
                    <input
                      style={{ display: 'none' }}
                      type="file"
                      ref={logoInput}
                      accept="image/png,image/jpeg"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        e.target.value = '';
                        setBusy(true);
                        try {
                          if (!/\.(png|jpe?g)$/i.test(file.name)) throw Error('请使用 PNG 或 JPG 标志');
                          const logo = await upload(deck, file);
                          set((current) => ({ ...current, brand: { ...current.brand, logo } }));
                        } catch (err) {
                          report(err);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    />
                  </div>
                </div>
              </details>
            )}
            <details
              className="accordion-card"
              onToggle={(e) => {
                if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' });
              }}
            >
              <summary>
                <span>自定义颜色与字体</span>
              </summary>
              <div className="accordion-body">
                <div className="form-grid">
                  {(['primary', 'accent', 'bg', 'text'] as const).map((k, i) => (
                    <label key={k}>
                      <span>{['主色', '强调色', '背景', '文字'][i]}</span>
                      <input
                        type="color"
                        value={'#' + selected.colors[k]}
                        onChange={(e) =>
                          set({
                            ...selected,
                            paletteId: undefined,
                            colors: { ...selected.colors, [k]: e.target.value.slice(1).toUpperCase() },
                          })
                        }
                      />
                    </label>
                  ))}
                  <label>
                    <span>标题字体</span>
                    <input
                      value={selected.fonts.title}
                      onChange={(e) =>
                        set({ ...selected, fonts: { ...selected.fonts, title: e.target.value } })
                      }
                    />
                  </label>
                  <label>
                    <span>正文字号</span>
                    <input
                      type="number"
                      min={14}
                      max={32}
                      value={selected.rules.bodySize}
                      onChange={(e) =>
                        set({ ...selected, rules: { ...selected.rules, bodySize: Number(e.target.value) } })
                      }
                    />
                  </label>
                </div>
              </div>
            </details>
          </div>
        </aside>

        <div className="style-stage">
          <div className="style-stage-bar">
            <div className="style-stage-title">
              <b>{family?.name || selected.name}</b>
              <small>
                {deck.slides.length
                  ? customCover
                    ? '保留当前封面设置，可在版式中选择「跟随主题」'
                    : family?.tagline
                  : '内页使用示例内容，未写入文稿'}
              </small>
            </div>
            <div className="modes">
              <button aria-pressed={previewMode === 'grid'} onClick={() => setPreviewMode('grid')}>
                <LayoutGrid />
                总览
              </button>
              <button aria-pressed={previewMode === 'single'} onClick={() => setPreviewMode('single')}>
                <PanelBottom />
                单页
              </button>
            </div>
          </div>

          <div className="style-stage-canvas" key={previewMode}>
            {previewMode === 'grid' ? (
              <div className="style-matrix">
                {samples.map((s, i) => (
                  <button
                    key={s.id}
                    className="style-matrix-item"
                    onClick={() => {
                      pick(i);
                      setPreviewMode('single');
                    }}
                  >
                    <div className="preview">
                      <SlideCanvas
                        slide={s}
                        deckId={deck.id}
                        style={selected}
                        pageNum={i + 1}
                        totalPages={samples.length}
                      />
                    </div>
                    <div className="style-matrix-caption">
                      <span>
                        {!deck.slides.length && i > 0 ? '示例' : String(i + 1).padStart(2, '0')} ·{' '}
                        {snapshot.prototypeMeta[s.prototype]?.short || s.prototype}
                      </span>
                      <small>{titleOf(s)}</small>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              sample && (
                <div className="style-single-wrap">
                  <div className="preview">
                    <SlideCanvas
                      slide={sample}
                      deckId={deck.id}
                      style={selected}
                      pageNum={index + 1}
                      totalPages={samples.length}
                    />
                  </div>
                  <div className="row spread preview-bar">
                    <div className="row">
                      {samples.map((s, i) => (
                        <button
                          key={s.id}
                          className="page-pill"
                          aria-pressed={index === i}
                          onClick={() => pick(i)}
                        >
                          {String(i + 1).padStart(2, '0')}
                        </button>
                      ))}
                    </div>
                    <small>{deck.slides.length ? '当前文稿实时预览' : '示例预览'}</small>
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      </div>

      {/* State-aware fixed footer */}
      <footer className="outline-footer">
        <small className="actionbar-meta">
          {deck.styleLocked
            ? isDirty
              ? '将应用到整份文稿'
              : `当前风格 · ${family?.name || selected.name}`
            : `预览 · ${family?.name || selected.name}`}
        </small>
        <div className="row">
          {!deck.styleLocked ? (
            <>
              <button className="secondary" disabled={busy} onClick={() => lock(false)}>
                <Check />
                仅锁定风格
              </button>
              {!deck.slides.length && (
                <button disabled={busy} className="primary" onClick={() => lock(true)}>
                  <Sparkles />
                  锁定并{deck.outline.length > 6 ? '试做' : '开始制作'}
                </button>
              )}
            </>
          ) : isDirty ? (
            <>
              <button className="secondary" disabled={busy} onClick={() => set(deck.style)}>
                还原
              </button>
              <button className="primary" disabled={busy} onClick={() => lock(false)}>
                <Check />
                应用新风格
              </button>
            </>
          ) : !deck.slides.length ? (
            <button disabled={busy} className="primary" onClick={() => requestPages(deck, snapshot)}>
              <Sparkles />
              开始{deck.outline.length > 6 ? '试做' : '制作'}幻灯片
            </button>
          ) : (
            <button className="secondary" onClick={next}>
              返回幻灯片
            </button>
          )}
        </div>
      </footer>
    </section>
  );
}
