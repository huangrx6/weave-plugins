import { useState } from 'react';
import { ChevronDown, ChevronRight, Sparkles, Check } from 'lucide-react';
import { dispatchToAi, invoke } from '../bridge';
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
export function StyleView({
  deck,
  snapshot,
  next,
}: {
  deck: EditorDeck;
  snapshot: PptSnapshot;
  next: () => void;
}) {
  const [selected, set] = useState(deck.style),
    [index, pick] = useState(0),
    [tuneOpen, setTuneOpen] = useState(false),
    [busy, setBusy] = useState(false);
  const families = snapshot.styleFamilies;
  const primaryIds = ['business', 'warm-editorial', 'dark-tech'];
  const extraIds = families.map((f) => f.id).filter((id) => !primaryIds.includes(id));
  const font = snapshot.env.recommendedFont;
  const family = families.find((f) => f.id === selected.familyId);
  const samples: SlideEntry[] = deck.slides.length
    ? deck.slides
    : deck.outline.map((o, i) => {
        const title = o.title,
          sub = o.coreMessage;
        if (i === 0 || o.prototype === 'cover')
          return {
            id: o.id,
            prototype: 'cover',
            slots: { title, subtitle: sub, meta: deck.author, eyebrow: deck.brief.occasion },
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
      });
  const sample = samples[Math.min(index, samples.length - 1)];
  async function lock(send: boolean) {
    setBusy(true);
    try {
      const result = await invoke<EditorDeck>('confirmGate', {
        deckId: deck.id,
        gate: 'style',
        style: selected,
      });
      next();
      if (send) requestPages(result, snapshot);
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="scroll">
      <div className="flow">
        <div className="page-head">
          <div className="page-head-copy">
            <h1>选择设计方向</h1>
            <p>三大方向拥有独立的版式构图、图文比例与留白节奏，可再搭配色板微调。</p>
          </div>
        </div>

        <div className="direction-grid">
          {primaryIds.map((id) => {
            const style = buildDefaultStyle(font, id) as StyleSpec;
            const dirKey = direction(style) as keyof typeof DESIGNS;
            const dir = DESIGNS[dirKey];
            const active = selected.familyId === id;
            return (
              <button
                key={id}
                className="direction-card"
                aria-pressed={active}
                onClick={() => set(style)}
              >
                <div className="direction-card-head">
                  <b>{dir.name}</b>
                  <span className="swatches">
                    {[style.colors.primary, style.colors.accent, style.colors.surface].map((color, k) => (
                      <i key={k} style={{ background: '#' + color }} />
                    ))}
                  </span>
                </div>
                <small>{dir.summary}</small>
              </button>
            );
          })}
        </div>

        {extraIds.length > 0 && (
          <div className="palette-row">
            <small className="strip-label">更多预设</small>
            {extraIds.map((id) => {
              const style = buildDefaultStyle(font, id) as StyleSpec;
              return (
                <button key={id} aria-pressed={selected.familyId === id} onClick={() => set(style)}>
                  <span className="swatches">
                    {[style.colors.primary, style.colors.accent, style.colors.surface].map((color, k) => (
                      <i key={k} style={{ background: '#' + color }} />
                    ))}
                  </span>
                  {families.find((f) => f.id === id)?.name}
                </button>
              );
            })}
          </div>
        )}

        {deck.styleCandidates.length > 0 && (
          <div className="palette-row">
            <small className="strip-label">AI 推荐</small>
            {deck.styleCandidates.map((c) => (
              <button key={c.id} className="secondary" onClick={() => set(c.style)}>
                {c.label}
              </button>
            ))}
          </div>
        )}

        {family && family.palettes.length > 0 && (
          <div className="palette-row">
            <small className="strip-label">色板</small>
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
        )}

        {sample && (
          <div className="preview-block">
            <div className="preview">
              <SlideCanvas
                previewFrames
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
              <small>
                {family?.name ? `${family.name} · ` : ''}
                {deck.slides.length ? '当前文稿实时预览' : '大纲样页实时预览'}
              </small>
            </div>
          </div>
        )}

        <section className="section-card">
          <button
            type="button"
            className="section-card-head"
            aria-expanded={tuneOpen}
            onClick={() => setTuneOpen((open) => !open)}
          >
            {tuneOpen ? <ChevronDown /> : <ChevronRight />}
            <span className="section-card-title">微调色彩与字体</span>
            <small>{selected.fonts.title} · 正文 {selected.rules.bodySize}pt</small>
          </button>
          {tuneOpen && (
            <div className="section-card-body">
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
          )}
        </section>

        <div className="actionbar spread">
          <small className="actionbar-meta">
            当前选择：{DESIGNS[direction(selected) as keyof typeof DESIGNS].name}
            {family?.name ? ` · ${family.name}` : ''}
          </small>
          <div className="row">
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
          </div>
        </div>
      </div>
    </section>
  );
}
