import { reviewCopy } from '../../../packages/ppt-studio/extension/copy-review.mjs';
import type { EditorDeck } from '../model';
import type { SlideEntry } from '../types';

export function CopyReview({ deck, index, slide }: { deck: EditorDeck; index: number; slide: SlideEntry }) {
  const saved =
    slide === deck.slides[index] && deck.qa?.deckRevision === deck.revision && deck.qa?.copyReview?.[index];
  const changes = deck.slides.map((page, i) => (i === index ? slide : page));
  const check = saved || reviewCopy(changes, deck.outline)[index];
  const facts = deck.outline.find((o) => o.id === slide.id)?.keyFacts || [];
  if (!check.issues.length && !facts.length) return null;
  return (
    <section className="page-guide">
      <header>
        <strong>正文核对</strong>
        <span>{saved ? '导出版面' : '当前草稿'}</span>
      </header>
      {check.issues.map((issue, i) => (
        <p className="guide-warning" key={i}>
          {issue}
        </p>
      ))}
      {facts.length > 0 && (
        <details>
          <summary>
            大纲要求保留的原文 · {check.checked - check.missing.length}/{check.checked}
          </summary>
          {facts.map((fact) => (
            <p key={fact}>{fact}</p>
          ))}
        </details>
      )}
    </section>
  );
}
