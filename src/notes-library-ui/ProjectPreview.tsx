import { useEffect, useRef, useState, type ReactNode } from 'react';
import { marked, type Token, type Tokens } from 'marked';
import {
  ArrowLeft, BookOpen, Check, ChevronDown, FileCode2, FileText,
  FolderGit2, FolderOpen, ListChecks, LockKeyhole, RefreshCw,
} from 'lucide-react';
import { label } from './bridge';
import { Breadcrumb, IconButton } from './Toolbar';
import { relative, type PreviewRow } from './projectTypes';

type Props = {
  rows: PreviewRow[]; folder: string; busy: boolean; error: string;
  excluded: string[]; onExclude: (files: string[]) => void;
  back: () => void; refresh: () => void; apply: () => void;
};

// Only links between files in this proposal can be followed. Never load HTML,
// images, or remote resources from a goal, filename or repository metadata.
function targetPath(from: string, href: string) {
  const parts = from.split('/').slice(0, -1);
  try {
    for (const part of decodeURIComponent(href).split('/')) {
      if (!part || part === '.' || part.includes(':')) return;
      if (part === '..') { if (!parts.pop()) return; }
      else parts.push(part);
    }
    return parts.join('/');
  } catch { return; }
}

function Document({ row, rows, select }: { row: PreviewRow; rows: PreviewRow[]; select: (index: number) => void }) {
  function render(tokens: Token[]): ReactNode {
    return tokens.map((token, i) => {
      const content = () => 'tokens' in token && token.tokens ? render(token.tokens) : 'text' in token ? token.text : token.raw;
      switch (token.type) {
        case 'space': return null;
        case 'heading': {
          const Heading = token.depth === 1 ? 'h1' : token.depth === 2 ? 'h2' : 'h3';
          return <Heading key={i}>{content()}</Heading>;
        }
        case 'paragraph': return <p key={i}>{content()}</p>;
        case 'list': {
          const List = token.ordered ? 'ol' : 'ul';
          return <List key={i}>{token.items.map((item: Tokens.ListItem, j: number) => <li key={j}>{render(item.tokens ?? [])}</li>)}</List>;
        }
        case 'codespan': return <code key={i} translate="no">{token.text}</code>;
        case 'strong': return <strong key={i}>{content()}</strong>;
        case 'text': case 'escape': return <span key={i}>{content()}</span>;
        case 'link': {
          const path = targetPath(row.path, token.href);
          const index = rows.findIndex(file => file.kind !== 'agents' && file.path === path);
          if (index < 0 || row.kind === 'agents') return <span key={i}>{token.text}</span>;
          return <button key={i} title={path} onClick={() => select(index)}>{content()}</button>;
        }
        default: return token.raw;
      }
    });
  }
  return <div className="ps-paper">{render(marked.lexer(row.text))}</div>;
}

export function ProjectPreview({ rows, folder, busy, error, excluded, onExclude, back, refresh, apply }: Props) {
  const [active, setActive] = useState(() => {
    const warning = rows.findIndex(row => row.warning);
    if (warning >= 0) return warning;
    return Math.max(0, rows.findIndex(row => row.text));
  });
  const [source, setSource] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const article = useRef<HTMLDivElement>(null);
  const current = rows[active];
  useEffect(() => { article.current?.scrollTo(0, 0); }, [active, source]);
  const notes = rows.filter(row => row.kind !== 'agents');
  const rules = rows.filter(row => row.kind === 'agents');
  const selected = notes.filter(row => row.action === '新建' && !excluded.includes(row.path)).length;
  const writes = rules.filter(row => row.action !== '保留原文').length;
  const summary = [
    selected && '新建 ' + selected + ' 篇笔记',
    notes.some(row => row.kind === 'index') && '自动维护索引',
    writes && '写入 ' + writes + ' 份仓库规则',
    rules.some(row => row.warning) && '手改规则需合并',
  ].filter(Boolean).join(' · ') || '仅保存关联和设置';
  const skipped = (row: PreviewRow) => row.kind === 'topic' && excluded.includes(row.path);
  const groups = new Map<string, PreviewRow[]>();
  for (const row of notes) {
    const parent = relative(row.path, folder).split('/').slice(0, -1).join('/');
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent)!.push(row);
  }
  function file(row: PreviewRow) {
    const index = rows.indexOf(row);
    const optional = row.kind === 'topic' && row.action === '新建';
    const Icon = row.kind === 'agents' ? FileCode2 : row.kind === 'home' ? BookOpen : row.kind === 'index' ? RefreshCw : FileText;
    const title = row.kind === 'agents' ? row.path : label(row.path.split('/').at(-1)!);
    return <div key={index} className="ps-file pane-row" data-current={index === active || undefined} data-skipped={skipped(row)}>
      {optional && <label className="ps-include" title={skipped(row) ? '纳入专题' : '跳过专题'}>
        <input type="checkbox" disabled={busy} aria-label={'纳入 ' + row.path} checked={!skipped(row)}
          onChange={e => onExclude(e.target.checked ? excluded.filter(path => path !== row.path) : [...excluded, row.path])} />
        <Check aria-hidden />
      </label>}
      <button aria-label={'预览 ' + row.path} title={row.path} aria-pressed={index === active}
        onClick={() => { setActive(index); setExpanded(false); }}>
        {!optional && <Icon aria-hidden />}<span>{title}</span>
        <small data-action={row.action}>{row.warning ? '需合并' : skipped(row) ? '跳过' : row.action === '仅更新托管段' ? '更新' : row.action}</small>
      </button>
    </div>;
  }
  return <>
    <aside className="ps-nav ps-review-nav" aria-label="改动清单" data-expanded={expanded}>
      <div className="tree-tools"><span className="tree-heading">改动清单</span><span className="tree-summary">{rows.length} 项</span></div>
      <button className="ps-mobile-list" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <ListChecks aria-hidden />改动清单 · {rows.length}<ChevronDown aria-hidden />
      </button>
      <nav aria-label="预览文件">
        {!!rules.length && <section><h2><FolderGit2 aria-hidden />仓库规则</h2>{rules.map(file)}</section>}
        <section>
          <h2 title={folder}><FolderOpen aria-hidden /><span>{folder || '知识库根目录'}</span></h2>
          {[...groups].map(([parent, files]) => <div key={parent}>
            {parent && <div className="ps-parent" title={parent}>{parent}</div>}
            {files.map(file)}
          </div>)}
        </section>
      </nav>
    </aside>
    <div className="ps-body ps-review notes-content">
      <header className="ps-review-bar notes-toolbar">
        <IconButton label="返回调整" onClick={back} disabled={busy}><ArrowLeft aria-hidden /></IconButton>
        <strong>确认改动</strong>
        <small role="status">{excluded.length ? '已跳过 ' + excluded.length + ' 篇，重新预览后再应用' : summary}</small>
        {excluded.length ? <button className="primary" onClick={refresh} disabled={busy}><RefreshCw aria-hidden />{busy ? '正在生成…' : '重新预览'}</button> :
          <button className="primary" disabled={busy} onClick={apply}><Check aria-hidden />{busy ? '正在处理…' : '确认应用'}</button>}
      </header>
      {error && <div className="error-strip" role="alert">{error}</div>}
      <div className="notes-location">
        <div className="notes-breadcrumb-bar"><Breadcrumb path={current.path} /></div>
        {!!current.text && <div className="html-mode-switch" role="group" aria-label="显示方式">
          <button aria-pressed={!source} onClick={() => setSource(false)}>阅读</button>
          <button aria-pressed={source} onClick={() => setSource(true)}>源码</button>
        </div>}
      </div>
      <div className="ps-scroller note-reading" ref={article}>
        <article className="ps-preview markdown-note typora-note">
          {skipped(current) && <p className="ps-notice">已跳过本篇，重新预览后将移除它的主页链接。</p>}
          {current.kind === 'agents' && <p className="ps-notice"><LockKeyhole aria-hidden />{current.warning ||
            (current.action === '保留原文' ? '仓库中的规则已是最新版本。' : '下方为 AGENTS.md 托管段。保留其他约定，写入前会再次确认。')}</p>}
          {current.text ? source ? <pre>{current.text}</pre> : <Document rows={rows} row={current} select={setActive} /> :
            <p className="ps-notice"><LockKeyhole aria-hidden />已有笔记只建立关联，本次不会改动正文。
              {current.kind === 'home' && selected > 0 && '请在原主页补上新专题的链接。'}</p>}
        </article>
      </div>
    </div>
  </>;
}
