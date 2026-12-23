import { Blockquote } from '@tiptap/extension-blockquote';
import type { Node } from '@tiptap/pm/model';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const labels = {
  note: '笔记',
  info: '信息',
  tip: '提示',
  important: '重要',
  warning: '警告',
  caution: '注意',
};

// Only call this on the start of a quote. Obsidian allows a title without
// a space after the closing bracket, including when it starts with Chinese.
export function calloutPrefix(text: string) {
  const match = /^\[!([a-z]+)\](?!\()[ \t]*/i.exec(text);
  if (!match) return null;
  const type = match[1].toLowerCase();
  if (!Object.hasOwn(labels, type)) return null;
  return { type, label: labels[type as keyof typeof labels], length: match[0].length };
}

export function quotedCallout(line: string) {
  const quote = /^ {0,3}>[ \t]?(.*)$/.exec(line);
  if (!quote) return null;
  const marker = calloutPrefix(quote[1]);
  return marker && { ...marker, title: quote[1].slice(marker.length) };
}

function callouts(doc: Node) {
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
    decorations.push(
      Decoration.node(pos, pos + node.nodeSize, { 'data-callout': marker.type }),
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
          const end = at + 2 + marker.type.length;
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at + 2, end)));
        };
        return label;
      }, { key: 'callout-' + marker.type, side: -1, ignoreSelection: true }),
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
        state: {
          init: (_, state) => callouts(state.doc),
          apply: (tr, previous) => tr.docChanged ? callouts(tr.doc) : previous,
        },
        props: { decorations(state) { return this.getState(state); } },
      }),
    ];
  },
});
