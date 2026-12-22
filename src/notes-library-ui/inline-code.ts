import { Extension, InputRule, markInputRule, markPasteRule, type Editor } from '@tiptap/core';

// StarterKit already handles single ASCII backticks typed from left to right.
// Accept full-width backticks from Chinese keyboards and two-backtick spans too.
const extraSpan = /(?<![\\`｀])(``|｀)([^`｀\n]+)\1(?![`｀])/g;

// Repair literal delimiters only on explicit selection, never on document load.
export function toggleInlineCode(editor: Editor) {
  const { $from, $to, from, to } = editor.state.selection;
  const chain = editor.chain().focus();
  if (from !== to && $from.sameParent($to) && !$from.parent.type.spec.code && !editor.isActive('code')) {
    const text = editor.state.doc.textBetween(from, to, '\n', '\n');
    const pair = /^(`{1,2}|｀)([^`｀\n]+)\1$/.exec(text);
    if (pair) {
      const size = pair[1].length;
      return chain.deleteRange({ from: to - size, to })
        .deleteRange({ from, to: from + size })
        .setTextSelection({ from, to: to - 2 * size })
        .setCode().run();
    }
  }
  return chain.toggleCode().run();
}

export const inlineCodeShortcuts = Extension.create({
  name: 'inlineCodeShortcuts',

  addKeyboardShortcuts() {
    return { 'Mod-e': () => toggleInlineCode(this.editor) };
  },

  addInputRules() {
    const type = this.editor.schema.marks.code;
    return [
      markInputRule({ type, find: new RegExp(extraSpan.source + '$') }),
      // If the caret is between pre-typed delimiters, the closing one isn't
      // part of the input-rule match. Keep typing inside the resulting mark.
      new InputRule({
        find: /(?<![\\`｀])([`｀])([^`｀\n]+)$/,
        handler({ state, range, match }) {
          const after = state.doc.resolve(range.to).nodeAfter;
          if (!after?.isText || after.marks.length || after.text?.[0] !== match[1]
            || after.text[1] === match[1] || state.doc.rangeHasMark(range.from, range.to, type)) return null;

          const mark = type.create();
          state.tr.delete(range.to, range.to + 1)
            .delete(range.from, range.from + 1)
            .addMark(range.from, range.to - 1, mark)
            .addStoredMark(mark);
        },
      }),
    ];
  },

  addPasteRules() {
    return [markPasteRule({ type: this.editor.schema.marks.code, find: extraSpan })];
  },
});
