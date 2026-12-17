import { invoke, notifyHost } from './bridge';
import type { DeckRecord, SlideEntry, StyleSpec } from './types';
export { compileSlide, layoutChoices } from '../../packages/ppt-studio/extension/layout.mjs';
export {
  remainingPages,
  paginate,
  visualPlan,
  variants,
  promptSheet,
  direction,
  DESIGNS,
  canIllustrate,
} from '../../packages/ppt-studio/extension/design.mjs';
export { buildDefaultStyle, validateSlideEntry } from '../../packages/ppt-studio/extension/presets.mjs';
export type EditorDeck = DeckRecord & { style: StyleSpec };
export const titleOf = (s: SlideEntry) => s.slots.title || s.slots.quote || s.slots.statement || '未命名页面';
export const pageNumber = (i: number) => String(i + 1).padStart(2, '0');
export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const report = (e: unknown) => notifyHost(errorMessage(e), 'error');
export async function build(deck: DeckRecord) {
  return invoke<DeckRecord>('buildAndQa', { deckId: deck.id, renderVisual: true }, 240000);
}
export function saveSlides(deck: DeckRecord, slides: SlideEntry[]) {
  return invoke<DeckRecord>('upsertSlides', {
    deckId: deck.id,
    expectedRevision: deck.revision,
    mode: 'replace',
    slides,
  });
}
