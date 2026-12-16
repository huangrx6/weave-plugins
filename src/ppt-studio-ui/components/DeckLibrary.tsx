import { TemplateGallery } from './TemplateGallery';
import { useState } from 'react';
import { ChevronRight, FileText, MessageSquarePlus, Plus, Search, X } from 'lucide-react';
import { dispatchToAi, invoke } from '../bridge';
import { report } from '../model';
import type { DeckStage, PptSnapshot } from '../types';
import { SlideCanvas } from './SlideCanvas';

const stages: Record<DeckStage, string> = {
  clarify: '草稿',
  outline: '大纲',
  style: '选风格',
  trial: '试做',
  full: '全稿',
  ready: '已完成',
};

function modified(timestamp: number) {
  const now = new Date();
  const date = new Date(timestamp);
  if (now.toDateString() === date.toDateString())
    return '今天 ' + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  return date.toLocaleDateString('zh-CN', {
    year: now.getFullYear() === date.getFullYear() ? undefined : 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function DeckLibrary({ snapshot }: { snapshot: PptSnapshot }) {
  const [templates, showTemplates] = useState(!snapshot.decks.length);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(20);
  const needle = query.trim().toLowerCase();
  const results = snapshot.decks.filter((d) =>
    [d.title, d.code, d.author].some((field) => field?.toLowerCase().includes(needle)),
  );

  async function open(id?: string, sample = false, familyId?: string) {
    if (busy) return;
    setBusy(true);
    try {
      if (id) await invoke('selectDeck', { deckId: id });
      else await invoke('createDeck', { sample, familyId });
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="library" aria-label="文稿首页" aria-busy={busy}>
      <div className="library-inner">
        <header className="library-head">
          <h1>我的文稿</h1>
          <button className="primary" disabled={busy} onClick={() => open()}>
            <Plus />
            新建文稿
          </button>
        </header>
        <div className="library-tools">
          {snapshot.decks.length > 0 && (
            <div className="library-search">
              <Search aria-hidden="true" />
              <input
                aria-label="搜索文稿"
                placeholder="搜索名称、编号或作者"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setLimit(20);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setQuery('');
                }}
              />
              {query && (
                <button className="icon-btn" aria-label="清空搜索" onClick={() => setQuery('')}>
                  <X />
                </button>
              )}
            </div>
          )}
          {snapshot.decks.length > 0 && (
            <button aria-pressed={templates} onClick={() => showTemplates(!templates)}>
              模板
            </button>
          )}
          <button
            disabled={busy}
            onClick={() =>
              dispatchToAi(
                snapshot.conversationId,
                '请用 ppt-studio 新建一份演示文稿，先了解材料与受众，不修改已有文稿。',
              )
            }
          >
            <MessageSquarePlus />
            {snapshot.conversationId ? '从当前聊天开始' : '从临时对话开始'}
          </button>
          <button disabled={busy} onClick={() => open(undefined, true)}>
            示例文稿
          </button>
        </div>
        {templates && (
          <TemplateGallery snapshot={snapshot} busy={busy} useTemplate={(id) => open(undefined, false, id)} />
        )}
        {snapshot.decks.length > 0 && (
          <>
            <div className="library-label" aria-live="polite">
              <span>
                {needle ? '搜索结果' : '最近修改'} · {results.length}
              </span>
              <span>修改时间</span>
            </div>
            <ul className="library-list">
              {results.slice(0, limit).map((d) => (
                <li key={d.id}>
                  <button className="library-item" disabled={busy} onClick={() => open(d.id)}>
                    <div className="library-cover" aria-hidden="true">
                      {d.preview ? (
                        <SlideCanvas
                          deckId={d.id}
                          slide={d.preview.slide}
                          style={d.preview.style}
                          pageNum={1}
                          totalPages={d.slideCount}
                        />
                      ) : (
                        <FileText />
                      )}
                    </div>
                    <span className="library-info">
                      <b title={d.title}>{d.title}</b>
                      <small>
                        {[
                          d.code,
                          stages[d.stage],
                          d.slideCount
                            ? d.slideCount + ' 页'
                            : d.outlineCount
                              ? d.outlineCount + ' 页大纲'
                              : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </span>
                    <time title={new Date(d.updatedAt).toLocaleString('zh-CN')}>{modified(d.updatedAt)}</time>
                    <ChevronRight aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            {results.length === 0 && (
              <div className="library-none">
                没有找到匹配的文稿
                <button onClick={() => setQuery('')}>查看全部</button>
              </div>
            )}
            {results.length > limit && (
              <button className="library-more" onClick={() => setLimit(limit + 20)}>
                显示更多
              </button>
            )}
          </>
        )}
      </div>
    </main>
  );
}
