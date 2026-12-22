import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ReactRenderer, useEditorState, type Editor } from '@tiptap/react';
import { Table, TableView } from '@tiptap/extension-table';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { cloneReadingContent } from './export-markdown';
import { Maximize2, Minimize2, Minus, Plus, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';

// A soft break after each path segment keeps identifiers intact. Widgets
// don't introduce invisible characters into selections or saved Markdown.
function pathBreaks(doc: ProseMirrorNode) {
  const breaks: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'table') return !node.isTextblock;
    node.descendants((child, offset) => {
      if (!child.text || !child.marks.some(mark => mark.type.name === 'code')) return;
      for (const slash of child.text.matchAll(/[^/\s]\/(?=[^/\s])/g)) {
        breaks.push(Decoration.widget(pos + 1 + offset + slash.index + 2, () => document.createElement('wbr'), {
          key: 'path-break', side: -1, ignoreSelection: true,
        }));
      }
    });
    return false;
  });
  return DecorationSet.create(doc, breaks);
}

function TablePreview({ table, close }: { table: HTMLTableElement; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(100);

  useLayoutEffect(() => {
    const modal = dialog.current!;
    // Keep text selectable without mounting a second editable document.
    const copy = cloneReadingContent(table);
    copy.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    content.current!.replaceChildren(copy);
    modal.showModal();
    return () => modal.close();
  }, [table]);

  return createPortal(
    <dialog ref={dialog} className="note-table-preview" aria-label="表格预览"
      onCancel={close} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <header>
        <strong>表格预览</strong>
        <button type="button" title="缩小" disabled={scale <= 50} onClick={() => setScale(scale - 25)}><ZoomOut size={16} /></button>
        <button type="button" title="重置缩放" onClick={() => setScale(100)}>{scale}%</button>
        <button type="button" title="放大" disabled={scale >= 250} onClick={() => setScale(scale + 25)}><ZoomIn size={16} /></button>
        <button type="button" title="关闭预览 (Esc)" aria-label="关闭预览" onClick={close}><X size={16} /></button>
      </header>
      <div className="note-table-stage">
        <div ref={content} className="markdown-note typora-prosemirror" style={{ zoom: scale / 100 }} />
      </div>
    </dialog>,
    table.closest('.knowledge-app') ?? document.body,
  );
}

function TableTools({ editor, view }: { editor: Editor; view: TableView }) {
  const [wide, setWide] = useState(false);
  const [preview, setPreview] = useState(false);
  useLayoutEffect(() => {
    view.dom.classList.toggle('is-wide', wide);
  }, [view, wide]);

  const editing = useEditorState({
    editor,
    selector: ({ editor }) => {
      if (!editor.isEditable || !editor.isFocused) return false;
      const { $from } = editor.state.selection;
      for (let depth = $from.depth; depth > 0; depth--) {
        const node = $from.node(depth);
        if (node.type.name === 'table') return node === view.node;
      }
      return false;
    },
  });

  return (
    <>
      <div className="typora-table-bar" role="toolbar" aria-label="表格操作"
        onMouseDown={event => event.preventDefault()}>
        {editing && <>
          <button type="button" title="下方插入行" onClick={() => editor.chain().focus().addRowAfter().run()}><Plus size={12} /><span>行</span></button>
          <button type="button" title="右侧插入列" onClick={() => editor.chain().focus().addColumnAfter().run()}><Plus size={12} /><span>列</span></button>
          <button type="button" title="删除当前行" onClick={() => editor.chain().focus().deleteRow().run()}><Minus size={12} /><span>行</span></button>
          <button type="button" title="删除当前列" onClick={() => editor.chain().focus().deleteColumn().run()}><Minus size={12} /><span>列</span></button>
          <button type="button" title="删除表格" className="is-danger" onClick={() => editor.chain().focus().deleteTable().run()}><Trash2 size={12} /></button>
          <span className="table-tool-divider" />
        </>}
        <button type="button" aria-label={wide ? '恢复正文宽度' : '文档内全宽'} title={wide ? '恢复正文宽度' : '在文档中全宽显示'} aria-pressed={wide}
          onClick={() => setWide(!wide)}>
          {wide ? <Minimize2 size={13} /> : <Maximize2 size={13} />}<span>{wide ? '还原' : '全宽'}</span>
        </button>
        <button type="button" title="放大查看表格" aria-label="放大查看表格" onClick={() => setPreview(true)}>
          <ZoomIn size={14} /><span>放大</span>
        </button>
      </div>
      {preview && <TablePreview table={view.table} close={() => setPreview(false)} />}
    </>
  );
}

// Retain TipTap's colgroup and editable tbody. Display controls live outside
// the scrolling area and the document model, so no presentation state is saved.
export const NoteTable = Table.extend({
  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin<DecorationSet>({
        state: {
          init: (_, state) => pathBreaks(state.doc),
          apply: (tr, previous) => tr.docChanged ? pathBreaks(tr.doc) : previous,
        },
        props: { decorations(state) { return this.getState(state); } },
      }),
    ];
  },

  addNodeView() {
    return ({ node, editor, view, HTMLAttributes }) => {
      const table = new TableView(node, this.options.cellMinWidth, view, HTMLAttributes);
      const tools = new ReactRenderer(TableTools, {
        editor, props: { editor, view: table }, className: 'typora-table-tools',
      });
      tools.element.contentEditable = 'false';
      const scroll = document.createElement('div');
      scroll.className = 'tableWrapper';
      scroll.append(table.table);
      table.dom.className = 'typora-table-block';
      table.dom.append(tools.element, scroll);
      return Object.assign(table, {
        stopEvent: (event: Event) => tools.element.contains(event.target as Node),
        destroy: () => tools.destroy(),
      });
    };
  },
});
