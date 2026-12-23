import { Blockquote } from '@tiptap/extension-blockquote';
import type { Node } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// Group aliases by appearance, but keep the user's identifier in the document.
export const calloutTypes = {
  note: { note: '笔记' },
  abstract: { abstract: '摘要', summary: '总结', tldr: '摘要' },
  info: { info: '信息' },
  todo: { todo: '待办' },
  tip: { tip: '提示', hint: '提示', important: '重要' },
  success: { success: '成功', check: '检查', done: '完成' },
  question: { question: '问题', help: '帮助', faq: '常见问题' },
  warning: { warning: '警告', caution: '注意', attention: '注意' },
  failure: { failure: '失败', fail: '失败', missing: '缺失' },
  danger: { danger: '危险', error: '错误' },
  bug: { bug: '缺陷' },
  example: { example: '示例' },
  quote: { quote: '引用', cite: '引文' },
};
const identifiers = new Map(Object.entries(calloutTypes).flatMap(([type, names]) =>
  Object.entries(names).map(([id, label]) => [id, { type, label }] as const)));

// Only call this on the start of a quote. Obsidian allows a title without
// a space after the closing bracket, including when it starts with Chinese.
export function calloutPrefix(text: string) {
  const match = /^\[!([a-z]+)\](?!\()([+-]?)[ \t]*/i.exec(text);
  if (!match) return null;
  const id = match[1].toLowerCase();
  const kind = identifiers.get(id);
  return kind ? { ...kind, id, fold: match[2], length: match[0].length } : null;
}

export function quotedCallout(line: string) {
  const quote = /^ {0,3}>[ \t]?(.*)$/.exec(line);
  if (!quote) return null;
  const marker = calloutPrefix(quote[1]);
  return marker && { ...marker, title: quote[1].slice(marker.length) };
}

// Reveal hidden results for search and outline navigation without editing Markdown.
export function revealCallout(element: Element) {
  const ancestors: HTMLElement[] = [];
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (node.hasAttribute('data-folded')) ancestors.push(node);
  }
  for (const quote of ancestors.reverse()) quote.querySelector<HTMLButtonElement>(':scope > p:first-child > .callout-toggle')?.click();
}

const calloutKey = new PluginKey<DecorationSet>('noteCallouts');

function foldButton(start: number, label: string, markerLength: number, folded: boolean) {
  return Decoration.widget(start, (view, getPos) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'callout-toggle';
    button.title = (folded ? '展开' : '折叠') + label;
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-expanded', String(!folded));
    button.onmousedown = event => event.preventDefault();
    button.onclick = () => {
      const at = getPos();
      if (at === undefined) return;
      const tr = view.state.tr;
      const pos = at - 2;
      const quote = tr.doc.nodeAt(pos);
      if (!quote) return;
      if (!folded && tr.selection.from >= at && tr.selection.from < pos + quote.nodeSize) {
        tr.setSelection(TextSelection.create(tr.doc, at + markerLength));
      }
      view.dispatch(tr.setMeta(calloutKey, pos));
    };
    return button;
  }, { key: 'fold-' + label + markerLength + folded, side: -2, ignoreSelection: true, stopEvent: () => true });
}

function callouts(doc: Node, previous?: DecorationSet, toggle?: number) {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'blockquote') return !node.isTextblock;
    const paragraph = node.firstChild;
    const first = paragraph?.firstChild;
    if (paragraph?.type.name !== 'paragraph' || !first?.text || first.marks.length) return;
    const marker = calloutPrefix(first.text);
    if (!marker) return;

    const start = pos + 2;
    const titleStart = start + marker.length;
    // Soft breaks are literal newlines, hard breaks are single inline nodes.
    let titleEnd = start;
    for (let i = 0; i < paragraph.childCount; i++) {
      const child = paragraph.child(i);
      if (child.type.name === 'hardBreak') break;
      const newline = child.text?.indexOf('\n') ?? -1;
      titleEnd += newline < 0 ? child.nodeSize : newline;
      if (newline >= 0) break;
    }
    const paragraphEnd = start + paragraph.content.size;
    const attrs: Record<string, string> = { 'data-callout': marker.type };
    if (marker.fold && (titleEnd < paragraphEnd || node.childCount > 1)) {
      // Fold state belongs to the view. Mapping decorations keeps it attached
      // to the right quote when text is inserted above it.
      const saved = previous?.find(pos, pos + 1).find(d => d.from === pos && d.spec.fold === marker.fold);
      const current = saved ? saved.spec.folded : marker.fold === '-';
      const folded = toggle === pos ? !current : current;
      if (folded) attrs['data-folded'] = 'true';
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, attrs, { fold: marker.fold, folded }),
        foldButton(start, marker.label, marker.length, folded),
      );
      if (folded && titleEnd < paragraphEnd) {
        decorations.push(Decoration.inline(titleEnd, paragraphEnd, { class: 'callout-body' }));
      }
    } else {
      decorations.push(Decoration.node(pos, pos + node.nodeSize, attrs));
    }
    decorations.push(
      Decoration.widget(start, (view, getPos) => {
        const label = document.createElement('span');
        label.className = 'callout-label';
        label.textContent = marker.label;
        label.onmousedown = event => {
          const at = getPos();
          if (!view.editable || event.button !== 0 || at === undefined) return;
          event.preventDefault();
          view.focus();
          // Select the type inside [!…] so it can be changed in place.
          const end = at + 2 + marker.id.length;
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at + 2, end)));
        };
        return label;
      }, { key: 'callout-' + marker.id, side: -1, ignoreSelection: true }),
      Decoration.inline(start, titleStart, { class: 'callout-marker' }),
    );
    if (titleEnd > titleStart) {
      decorations.push(Decoration.inline(titleStart, titleEnd, { class: 'callout-title' }));
    }
  });
  return DecorationSet.create(doc, decorations);
}

export const NoteBlockquote = Blockquote.extend({
  renderMarkdown(node, helpers, context) {
    const markdown = this.parent!(node, helpers, context);
    // Tiptap escapes literal brackets. Restore only the opening marker of
    // this quote, leaving links, code, normal brackets and nested blocks alone.
    return markdown.replace(/^> \\\[!([a-z]+)\\\]/i, (raw, type) => {
      const marker = '[!' + type + ']';
      return calloutPrefix(marker) ? '> ' + marker : raw;
    });
  },

  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin<DecorationSet>({
        key: calloutKey,
        state: {
          init: (_, state) => callouts(state.doc),
          apply(tr, previous) {
            const toggle = tr.getMeta(calloutKey);
            if (!tr.docChanged && toggle === undefined) return previous;
            return callouts(tr.doc, previous.map(tr.mapping, tr.doc), toggle);
          },
        },
        props: { decorations(state) { return this.getState(state); } },
      }),
    ];
  },
});
