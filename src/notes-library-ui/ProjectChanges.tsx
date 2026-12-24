import { useState } from 'react';
import type { Call, ChangePage, Project } from './projectTypes';

type Props = {
  project: Project; token: string; call: Call; busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  review: () => void;
};

export function ProjectChanges({ project, token, call, busy, run, review }: Props) {
  const [pages, setPages] = useState<Record<string, ChangePage>>({});
  const [seen, setSeen] = useState<string[]>([]);
  const status = project.status!;
  const pending = status.changes.some(item => item.nextOffset != null && !seen.includes(item.id));
  const incomplete = status.warnings.length > 0 || project.repos.some(repo => repo.partial);
  return <>
    {status.changes.map(item => {
      const page = pages[item.id] ?? item;
      const offset = (page.nextOffset ?? page.count) - page.files.length;
      function show(start: number) {
        void run(async () => {
          const next = await call<ChangePage>('projectChanges', { token, repo: item.id, offset: start });
          setPages(old => ({ ...old, [item.id]: next }));
          if (next.nextOffset == null) setSeen(old => [...new Set([...old, item.id])]);
        });
      }
      return <details key={item.id} open>
        <summary>{item.name} · {item.count ?? item.files.length} 个文件</summary>
        {item.nextOffset != null && token && <div className="ps-line">
          <button className="ps-action" disabled={busy || !offset} onClick={() => show(offset - item.files.length)}>上一页</button>
          <small>{offset + 1}–{offset + page.files.length} / {page.count}</small>
          <button className="ps-action" disabled={busy || page.nextOffset == null} onClick={() => show(page.nextOffset!)}>下一页</button>
        </div>}
        <pre className="ps-change-list">{page.files.join('\n')}</pre>
      </details>;
    })}
    {!token ? <small>请先点击「立即检查」获取最新变更。</small> :
      pending && <small>查看各仓库的剩余页后，即可标记已核对。</small>}
    <button className="secondary" disabled={busy || !token || pending || incomplete} onClick={review}>标记已核对</button>
  </>;
}
