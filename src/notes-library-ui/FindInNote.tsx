import { useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { IconButton } from './Toolbar';
import { revealCallout } from './NoteBlockquote';

const limit = 1000;
const block = 'p,h1,h2,h3,h4,h5,h6,pre,td,th';
const ignore = '.callout-marker,.callout-label,.typora-syntax-marker,.typora-code-header,button,svg,.katex';

// Find literal text across inline marks without mutating ProseMirror's DOM,
// creating history entries or leaking highlight wrappers into HTML exports.
function findRanges(root: HTMLElement, pattern: RegExp) {
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let parent: Element | null = null;
  let nodes: Text[] = [];
  function flush() {
    const text = nodes.map(node => node.data).join('');
    let i = 0, offset = 0;
    function locate(position: number) {
      while (i + 1 < nodes.length && position >= offset + nodes[i].length) offset += nodes[i++].length;
      return nodes[i];
    }
    for (const match of text.matchAll(pattern)) {
      const range = new Range();
      const start = match.index!;
      const first = locate(start);
      range.setStart(first, start - offset);
      const end = start + match[0].length;
      const last = locate(end - 1);
      range.setEnd(last, end - offset);
      ranges.push(range);
      if (ranges.length >= limit) break;
    }
    nodes = [];
  }
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!el || el.closest(ignore)) continue;
    const container = el.closest(block);
    if (!container) continue;
    if (container !== parent) {
      if (nodes.length) flush();
      if (ranges.length >= limit) return ranges;
      parent = container;
    }
    nodes.push(node as Text);
  }
  if (nodes.length) flush();
  return ranges;
}

export function FindInNote({ initial, text, reader, source, onSource, onClose }: {
  initial: string;
  text: string;
  reader: RefObject<HTMLDivElement | null>;
  source: RefObject<HTMLTextAreaElement | null>;
  onSource?: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState(initial);
  const [result, setResult] = useState({ index: 0, total: 0, sourceOnly: false });
  const jump = useRef<(step: number) => void>(() => {});
  const input = useRef<HTMLInputElement>(null);
  const previousQuery = useRef('');

  useEffect(() => {
    input.current?.select();
  }, []);
  useEffect(() => {
    const needle = query.trim();
    if (!needle) {
      previousQuery.current = '';
      setResult({ index: 0, total: 0, sourceOnly: false });
      return;
    }
    const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
    let index = 0;
    const timer = window.setTimeout(() => {
      const textarea = source.current;
      const root = reader.current?.querySelector<HTMLElement>('.typora-prosemirror');
      const offsets: number[] = [];
      if (textarea) {
        for (const match of textarea.value.matchAll(pattern)) {
          offsets.push(match.index!);
          if (offsets.length >= limit) break;
        }
      }
      let ranges = root ? findRanges(root, pattern) : [];
      const total = ranges.length || offsets.length;
      const paint = () => {
        if (root && CSS.highlights) {
          CSS.highlights.set('note-hits', new Highlight(...ranges));
          if (ranges[index]) CSS.highlights.set('note-current', new Highlight(ranges[index]));
        }
        setResult({ index, total, sourceOnly: !total && Boolean(root) && pattern.test(text) });
      };
      jump.current = step => {
        if (!total) return;
        index = (index + step + total) % total;
        if (textarea) {
          const start = offsets[index];
          textarea.setSelectionRange(start, start + needle.length);
          if (step) textarea.focus({ preventScroll: true });
          // Measure wrapped source lines in an off-screen mirror.
          const mirror = document.createElement('div');
          const style = getComputedStyle(textarea);
          Object.assign(mirror.style, {
            position: 'fixed', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word',
            width: textarea.clientWidth + 'px', boxSizing: 'border-box', padding: style.padding,
            font: style.font, tabSize: style.tabSize,
          });
          mirror.textContent = textarea.value.slice(0, start) + '·';
          document.body.append(mirror);
          textarea.scrollTop = mirror.offsetHeight - parseFloat(style.paddingBottom) - textarea.clientHeight / 2;
          mirror.remove();
        } else if (root && reader.current && ranges[index]) {
          const el = ranges[index].startContainer.parentElement;
          if (el?.closest('[data-folded]')) {
            revealCallout(el);
            ranges = findRanges(root, pattern);
          }
          const scroller = reader.current;
          const top = ranges[index]?.getBoundingClientRect().top;
          if (top != null) scroller.scrollTop += top - scroller.getBoundingClientRect().top - scroller.clientHeight / 3;
        }
        paint();
      };
      if (total && previousQuery.current !== needle) jump.current(0);
      else paint();
      previousQuery.current = needle;
    }, 90);
    return () => {
      clearTimeout(timer);
      jump.current = () => {};
      CSS.highlights?.delete('note-hits');
      CSS.highlights?.delete('note-current');
    };
  }, [query, text, reader, source]);

  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
      if (event.target instanceof Element && !event.target.closest('.notes-document, .note-find')) return;
      if ((event.key === 'Enter' && event.target === input.current) ||
        ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'g')) {
        event.preventDefault();
        jump.current(event.shiftKey ? -1 : 1);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [onClose]);

  return <div className="note-find" role="search" aria-label="当前笔记">
    <Search size={14} aria-hidden />
    <input ref={input} autoFocus aria-label="在笔记中查找" placeholder="在笔记中查找" spellCheck={false}
      value={query} maxLength={160} onChange={event => setQuery(event.target.value)} />
    {result.sourceOnly && onSource && <button type="button" className="find-source" onClick={onSource}>在源码中查看</button>}
    <span role="status">{!result.sourceOnly && query.trim() && (result.total ? (result.index + 1) + ' / ' + result.total + (result.total === limit ? '+' : '') : '无匹配')}</span>
    <IconButton label="上一处" disabled={!result.total} onClick={() => jump.current(-1)}><ChevronUp size={15} /></IconButton>
    <IconButton label="下一处" disabled={!result.total} onClick={() => jump.current(1)}><ChevronDown size={15} /></IconButton>
    <IconButton label="关闭查找" onClick={onClose}><X size={14} /></IconButton>
  </div>;
}
