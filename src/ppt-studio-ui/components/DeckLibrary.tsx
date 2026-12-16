import { Choice } from '../../shared/Choice';
import { SearchField } from '../../shared/SearchField';
import { TemplateGallery } from './TemplateGallery';
import { useState } from 'react';
import { ChevronRight, LayoutGrid, List, Presentation, Plus, Sparkles } from 'lucide-react';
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

export function useLibraryView() {
  const [grid, setGrid] = useState(true);
  const [sort, setSort] = useState('recent');
  const [visible, setVisible] = useState(true);
  return { grid, setGrid, sort, setSort, visible, setVisible };
}

export function DeckLibrary({
  snapshot,
  view,
}: {
  snapshot: PptSnapshot;
  view: ReturnType<typeof useLibraryView>;
}) {
  const { grid, setGrid, sort, setSort, visible, setVisible } = view;
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(20);
  const needle = query.trim().toLowerCase();
  const results = snapshot.decks.filter((d) =>
    [d.title, d.code, d.author].some((field) => field?.toLowerCase().includes(needle)),
  );
  results.sort((a, b) =>
    sort === 'title' ? a.title.localeCompare(b.title, 'zh-CN', { numeric: true }) : b.updatedAt - a.updatedAt,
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
          <div className="library-actions">
            <button disabled={busy} onClick={() => open(undefined, true)}>
              <Presentation />
              示例文稿
            </button>
            <button
              className="secondary"
              disabled={busy}
              title={snapshot.conversationId ? '在当前聊天中创建文稿' : '打开临时对话创建文稿'}
              onClick={() =>
                dispatchToAi(
                  snapshot.conversationId,
                  '请用 ppt-studio 新建一份演示文稿，先了解材料与受众，不修改已有文稿。',
                )
              }
            >
              <Sparkles />
              {snapshot.conversationId ? '从聊天创建' : 'AI 创建'}
            </button>
            <button className="primary" disabled={busy} onClick={() => open()}>
              <Plus />
              新建文稿
            </button>
          </div>
        </header>
        <TemplateGallery
          visible={visible}
          setVisible={setVisible}
          snapshot={snapshot}
          busy={busy}
          useTemplate={(id) => open(undefined, false, id)}
        />
        {snapshot.decks.length > 0 && (
          <>
            <div className="library-tools">
              <h2 aria-live="polite">
                {needle ? '搜索结果' : '全部文稿'} <span>{results.length}</span>
              </h2>
              <SearchField
                label="搜索文稿"
                placeholder="搜索名称、编号或作者"
                value={query}
                onChange={(value) => {
                  setQuery(value);
                  setLimit(20);
                }}
              />
              <Choice
                label="文稿排序"
                value={sort}
                onChange={setSort}
                options={[
                  { value: 'recent', label: '最近修改' },
                  { value: 'title', label: '按名称' },
                ]}
              />
              <div className="library-switch" role="group" aria-label="文稿视图">
                <button
                  aria-label="网格视图"
                  title="网格视图"
                  aria-pressed={grid}
                  onClick={() => setGrid(true)}
                >
                  <LayoutGrid />
                </button>
                <button
                  aria-label="列表视图"
                  title="列表视图"
                  aria-pressed={!grid}
                  onClick={() => setGrid(false)}
                >
                  <List />
                </button>
              </div>
            </div>
            <ul className="library-list" data-grid={grid}>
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
                        <div className="draft-cover">
                          <span>{d.code}</span>
                          <strong>{d.title}</strong>
                        </div>
                      )}
                    </div>
                    <span className="library-info">
                      <b title={d.title}>{d.title}</b>
                      <small>
                        <span className="deck-stage" data-ready={d.stage === 'ready'}>
                          {stages[d.stage]}
                        </span>
                        {[
                          d.code,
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
