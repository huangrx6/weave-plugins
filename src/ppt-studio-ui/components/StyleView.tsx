import { useState } from 'react';
import { Check, LayoutGrid, PanelBottom, Sparkles } from 'lucide-react';
import { dispatchToAi, invoke, notifyHost } from '../bridge';
import { buildDefaultStyle, DESIGNS, direction, report, type EditorDeck } from '../model';
import type { SlideEntry, PptSnapshot, StyleSpec } from '../types';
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

const STYLE_TAGLINES: Record<string, string> = {
  business: 'McKinsey 商务 · 深色侧栏封面 · 左侧色条矩阵',
  minimal: 'Swiss 瑞士网格 · 顶底细线封面 · 无框四宫网格',
  'dark-tech': 'Obsidian 暗夜发布 · 发光标线 · 非对称焦点 Bento',
  'warm-editorial': 'Kinfolk 杂志画册 · 左图右文封面 · 无框大数字分栏',
  'bold-contrast': 'Neo-Brutalist 路演 · 零圆角撞色块 · 首卡反白高亮',
  'oriental-minimal': '东方禅意留白 · 朱砂印章 · 宣纸细线目录',
  'fresh-nature': 'Apple Soft Bento · 柔白圆角卡片 · 胶囊色标',
};

export function StyleView({
  deck,
  snapshot,
  next,
}: {
  deck: EditorDeck;
  snapshot: PptSnapshot;
  next: () => void;
}) {
  const [selected, set] = useState(deck.style);
  const [index, pick] = useState(0);
  const [previewMode, setPreviewMode] = useState<'single' | 'grid'>('grid');
  const [busy, setBusy] = useState(false);

  const families = snapshot.styleFamilies;
  const orderedIds = ['business', 'minimal', 'dark-tech', 'warm-editorial', 'bold-contrast', 'oriental-minimal', 'fresh-nature']
    .filter((id) => families.some((f) => f.id === id));
  const font = snapshot.env.recommendedFont;
  const family = families.find((f) => f.id === selected.familyId);
  const isDirty = JSON.stringify(selected) !== JSON.stringify(deck.style);

  const samples: SlideEntry[] = deck.slides.length
    ? deck.slides.map((s) =>
        s.slots?.variant && s.slots.variant !== 'plain' && s.slots.variant !== 'auto'
          ? { ...s, slots: { ...s.slots, variant: 'auto' } }
          : s,
      )
    : deck.outline.length
      ? deck.outline.map((o, i) => {
          const title = o.title;
          const sub = o.coreMessage;
          if (i === 0 || o.prototype === 'cover')
            return {
              id: o.id,
              prototype: 'cover',
              slots: { title, subtitle: sub, meta: deck.author || '演示团队', eyebrow: deck.brief.occasion || 'PROPOSAL · v1.0' },
            };
          const items = deck.outline.slice(1, 4).map((v) => ({ heading: v.title, body: v.coreMessage }));
          if (o.prototype === 'split') return { id: o.id, prototype: 'split', slots: { title, body: sub } };
          if (o.prototype === 'points' || (i === 1 && items.length > 1))
            return { id: o.id, prototype: 'points', slots: { title, items } };
          return {
            id: o.id,
            prototype: 'statement',
            slots: { title, statement: sub || title, supporting: o.dataNote },
          };
        })
      : [
          {
            id: 'demo-cover',
            prototype: 'cover',
            slots: { eyebrow: 'PROPOSAL · v1.0', title: deck.title || '演示文稿标题', subtitle: deck.brief.coreMessage || '用清晰的结构与视觉层次传达核心判断', meta: deck.author || '汇报团队' },
          },
          {
            id: 'demo-points',
            prototype: 'points',
            slots: {
              title: '三项核心策略',
              items: [
                { heading: '聚焦高频场景', body: '先跑通核心业务闭环，再逐步横向扩展。' },
                { heading: '统一底层能力', body: '沉淀可复用的标准模块与权限体系。' },
                { heading: '量化阶段交付', body: '以可验收指标驱动每阶段推进节奏。' },
              ],
            },
          },
          {
            id: 'demo-stats',
            prototype: 'stats',
            slots: {
              title: '关键阶段目标',
              metrics: [
                { value: '99.9%', label: '服务可用性', detail: '核心链路稳定达标' },
                { value: '-45%', label: '平均响应耗时', detail: '端到端链路优化' },
                { value: '90天', label: '试点交付周期', detail: '快速上线验证价值' },
              ],
            },
          },
          {
            id: 'demo-statement',
            prototype: 'statement',
            slots: { title: '核心判断', statement: '好风格不是换颜色，而是构图、留白与信息层级的统一。', supporting: '预览与导出 .pptx 完全同构。' },
          },
        ];

  const coverSlide = samples[0];
  const sample = samples[Math.min(index, samples.length - 1)];
  const matrixSlides = samples.slice(0, 4);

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
        {/* Left Gallery Rail: Real 16:9 miniature style cards + palettes + accordion */}
        <aside className="style-rail" aria-label="设计风格目录">
          <div className="style-rail-head">
            <b>设计风格</b>
            <small>{orderedIds.length} 套独立构图</small>
          </div>
          <div className="style-rail-body">
            {deck.styleCandidates.length > 0 && (
              <div className="style-section">
                <span className="style-section-label">AI 推荐方案</span>
                <div className="palette-row">
                  {deck.styleCandidates.map((c) => (
                    <button key={c.id} className="secondary" onClick={() => set(c.style)}>
                      <Sparkles />
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="style-gallery-grid">
              {orderedIds.map((id) => {
                const preset = buildDefaultStyle(font, id) as StyleSpec;
                const fam = families.find((f) => f.id === id);
                const active = selected.familyId === id;
                return (
                  <button
                    key={id}
                    className="style-thumb-card"
                    aria-pressed={active}
                    onClick={() => set(preset)}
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

            {family && family.palettes.length > 0 && (
              <div className="style-section">
                <span className="style-section-label">当前风格色板</span>
                <div className="palette-row">
                  {family.palettes.map((p) => (
                    <button
                      key={p.id}
                      aria-pressed={selected.paletteId === p.id}
                      onClick={() => set(buildDefaultStyle(font, family.id, p.id) as StyleSpec)}
                    >
                      <span className="swatches">
                        {[p.colors.primary, p.colors.accent, p.colors.surface].map((color, k) => (
                          <i key={k} style={{ background: '#' + color }} />
                        ))}
                      </span>
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <details className="accordion-card">
              <summary>
                <span>微调色彩与字体</span>
                <small>{selected.fonts.title} · {selected.rules.bodySize}pt</small>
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
                      onChange={(e) => set({ ...selected, fonts: { ...selected.fonts, title: e.target.value } })}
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

        {/* Right Live Preview Stage: 4-slide matrix OR single-slide zoom */}
        <div className="style-stage">
          <div className="style-stage-bar">
            <div className="style-stage-title">
              <b>{family?.name || DESIGNS[direction(selected) as keyof typeof DESIGNS].name}</b>
              <small>{STYLE_TAGLINES[selected.familyId || ''] || DESIGNS[direction(selected) as keyof typeof DESIGNS].summary}</small>
            </div>
            <div className="modes">
              <button aria-pressed={previewMode === 'grid'} onClick={() => setPreviewMode('grid')}>
                <LayoutGrid />
                多页对照
              </button>
              <button aria-pressed={previewMode === 'single'} onClick={() => setPreviewMode('single')}>
                <PanelBottom />
                单页精看
              </button>
            </div>
          </div>

          <div className="style-stage-canvas">
            {previewMode === 'grid' ? (
              <div className="style-matrix">
                {matrixSlides.map((s, i) => (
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
                      <span>{String(i + 1).padStart(2, '0')} · {snapshot.prototypeMeta[s.prototype]?.short || s.prototype}</span>
                      <small>{s.slots.title || ''}</small>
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
                    <small>{deck.slides.length ? '当前文稿实时预览' : '大纲样页实时预览'}</small>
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
              ? '已切换新风格，应用后将即时重排全部幻灯片（保留文字内容）'
              : `✓ 风格已锁定 · ${family?.name || selected.name}`
            : `当前预览：${family?.name || selected.name}`}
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
