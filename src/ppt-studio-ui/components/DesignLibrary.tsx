import { useState } from 'react';
import type { SlideEntry, StyleSpec } from '../types';
import { SlideCanvas } from './SlideCanvas';
import {
  library,
  examplePage,
  signatureOf,
  applyRecipe,
} from '../../../packages/ppt-studio/extension/asset-library.mjs';
import { compileSlide } from '../model';
import { blocks } from '../../../packages/ppt-studio/extension/composition.mjs';

type Recipe = { id: string; group: string; label: string; when: string; signature: string };
const recipes = library as unknown as Recipe[];
const groups = [...new Set(recipes.map((r) => r.group))];
export function DesignLibrary({
  slide,
  style,
  add,
  apply,
}: {
  slide: SlideEntry;
  style: StyleSpec;
  add: (s: SlideEntry) => void;
  apply: (s: SlideEntry) => void;
}) {
  const match = signatureOf(slide.slots);
  const [id, select] = useState(() => recipes.find((a) => a.signature === match)?.id || recipes[0].id);
  const active = recipes.find((a) => a.id === id)!;
  const example = (a: Recipe) => examplePage(a) as SlideEntry;
  const result = applyRecipe(slide, active) as SlideEntry;
  const compatible = slide !== result && !('layoutError' in compileSlide(result, style, 1, 1, true));
  return (
    <section className="design-library">
      <b>设计资产库</b>
      <div className="row">
        {groups.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={g === active.group}
            onClick={() => select(recipes.find((a) => a.group === g)!.id)}
          >
            {g}
          </button>
        ))}
      </div>
      <div className="variant-grid">
        {recipes
          .filter((a) => a.group === active.group)
          .map((a) => (
            <button key={a.id} aria-pressed={a.id === id} onClick={() => select(a.id)}>
              <SlideCanvas slide={example(a)} style={style} pageNum={1} totalPages={1} />
              <span>{a.label}</span>
            </button>
          ))}
      </div>
      <strong>{active.label}</strong>
      <span>{active.when}</span>
      <small>
        {active.signature
          .split('+')
          .map((k) => (blocks as Record<string, string[]>)[k][1])
          .join(' · ')}
      </small>
      {compatible && (
        <button className="primary" onClick={() => apply(result)}>
          本页套用排法 · 保留内容
        </button>
      )}
      <button className="secondary" onClick={() => add(example(active))}>
        在后面插入示例页
      </button>
    </section>
  );
}
