import { useState } from 'react';
import { Sparkles, Check } from 'lucide-react';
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
    [busy, setBusy] = useState(false);
  const families = snapshot.styleFamilies;
  const presets = ['business', 'warm-editorial', 'dark-tech', ...families.map((f) => f.id)].filter(
    (f, i, a) => a.indexOf(f) === i,
  );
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
        <h1>选择设计方向</h1>
        <div className="choices">
          {presets.map((id, i) => {
            const style = buildDefaultStyle(font, id) as StyleSpec,
              dir = DESIGNS[direction(style) as keyof typeof DESIGNS];
            return (
              <button key={id} aria-pressed={selected.familyId === id} onClick={() => set(style)}>
                <span className="swatches">
                  {[style.colors.primary, style.colors.accent, style.colors.surface].map((color, k) => (
                    <i key={k} style={{ background: '#' + color }} />
                  ))}
                </span>
                {i < 3 ? dir.name : families.find((f) => f.id === id)?.name}
              </button>
            );
          })}
        </div>
        {deck.styleCandidates.length > 0 && (
          <div className="row">
            <small>推荐</small>
            {deck.styleCandidates.map((c) => (
              <button key={c.id} onClick={() => set(c.style)}>
                {c.label}
              </button>
            ))}
          </div>
        )}
        <p>
          {family?.name ? `${family.name} · ` : ''}
          {DESIGNS[direction(selected) as keyof typeof DESIGNS].summary}
        </p>
        {family && family.palettes.length > 0 && (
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
        )}
        {sample && (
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
        )}
        <div className="row">
          {samples.map((s, i) => (
            <button key={s.id} aria-pressed={index === i} onClick={() => pick(i)}>
              {i + 1}
            </button>
          ))}
          <small>{deck.slides.length ? '当前文稿' : '大纲样页'}</small>
        </div>
        <details>
          <summary>微调色彩与字体</summary>
          <div className="form-grid">
            {(['primary', 'accent', 'bg', 'text'] as const).map((k, i) => (
              <label key={k}>
                {['主色', '强调色', '背景', '文字'][i]}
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
              标题字体
              <input
                value={selected.fonts.title}
                onChange={(e) => set({ ...selected, fonts: { ...selected.fonts, title: e.target.value } })}
              />
            </label>
            <label>
              正文字号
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
        </details>
        <div className="actionbar">
          <button disabled={busy} onClick={() => lock(false)}>
            <Check />
            锁定风格
          </button>
          {!deck.slides.length && (
            <button disabled={busy} className="primary" onClick={() => lock(true)}>
              <Sparkles />
              锁定并{deck.outline.length > 6 ? '试做' : '制作'}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
