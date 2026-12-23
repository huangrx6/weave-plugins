import { useEffect, useState } from 'react';
import { Folder, FolderInput, History } from 'lucide-react';
import { Dialog, DialogActions } from '../shared/Dialog';
import { message, request, type Entry } from './bridge';

type MutationDialogProps = { busy: boolean; error: string; onClose: () => void };

/** Move one or more entries into another folder. Renames happen inline in the tree. */
export function MoveEntry({
  entries,
  folders,
  busy,
  error,
  onClose,
  onMove,
}: MutationDialogProps & {
  entries: Entry[];
  folders: Entry[];
  onMove: (parent: string) => void;
}) {
  const [parent, setParent] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState('');
  const excluded = new Set(entries.map((entry) => entry.path));
  const choices = folders.filter(
    (folder) =>
      !excluded.has(folder.path) &&
      !entries.some((entry) => folder.path.startsWith(entry.path + '/')) &&
      folder.path.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const available = parent === '' ? !query : choices.some((folder) => folder.path === parent);
  const unchanged = parent !== undefined && entries.every((entry) => entry.parent === parent);
  const disabled = busy || !available || unchanged;
  const title = entries.length > 1 ? `移动 ${entries.length} 项` : '移动到文件夹';
  return (
    <Dialog icon={FolderInput} title={title} onClose={onClose} busy={busy}>
      <div className="dialog-content">
        {entries.length === 1 && (
          <p>
            将<strong>「{entries[0].name}」</strong>移到
          </p>
        )}
        <label className="dialog-field">
          <input
            aria-label="目标文件夹"
            placeholder="搜索文件夹"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && !disabled) onMove(parent!);
            }}
          />
        </label>
        <div className="folder-choices" role="group" aria-label="目标目录">
          {!query && (
            <button type="button" aria-pressed={parent === ''} onClick={() => setParent('')}>
              <Folder size="var(--icon-sm)" />
              知识库根目录
            </button>
          )}
          {choices.map((folder) => (
            <button
              key={folder.path}
              type="button"
              aria-pressed={parent === folder.path}
              onClick={() => setParent(folder.path)}
            >
              <Folder size="var(--icon-sm)" />
              {folder.path.replaceAll('/', ' / ')}
            </button>
          ))}
          {!choices.length && query && <p>没有匹配的文件夹</p>}
        </div>
        {error && (
          <p className="dialog-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <DialogActions
        busy={busy}
        onClose={onClose}
        disabled={disabled}
        confirm="移动"
        onConfirm={() => onMove(parent!)}
      />
    </Dialog>
  );
}

type WriteEntry = {
  id: string;
  path: string;
  isNew: boolean;
  created: number;
  status: 'saved' | 'pending' | 'undone';
  undone: number | null;
};

export function WriteActivity({ library, revision, onClose, onUndo, busy, error }: MutationDialogProps & {
  library: string;
  revision: number;
  onUndo: (id: string, path: string) => void;
}) {
  const [items, setItems] = useState<WriteEntry[]>();
  const [failure, setFailure] = useState('');
  useEffect(() => {
    let live = true;
    void request<WriteEntry[]>('writeActivity', { library }).then(list => {
      if (live) { setItems(list); setFailure(''); }
    }).catch(reason => { if (live) setFailure(message(reason)); });
    return () => { live = false; };
  }, [library, revision]);
  return <Dialog title="AI 写入记录" icon={History} busy={busy} onClose={onClose} wide>
    <div className="dialog-content">
      <p>当前库保留最近 50 次写入。撤销修改会恢复原文，撤销新建会将笔记移到废纸篓。</p>
      {(error || failure) && <p role="alert">{error || failure}</p>}
      {!items && !failure && <p>正在读取记录…</p>}
      {items?.length === 0 && <p>还没有 AI 写入记录。</p>}
      {!!items?.length && <ol className="note-write-history">
        {items.map(item => <li key={item.id}>
          <div>
            <strong>{item.path}</strong>
            <small>{item.isNew ? '新建' : '修改'} · {new Date(item.created).toLocaleString('zh-CN')}</small>
          </div>
          {item.status === 'saved'
            ? <button className="secondary" type="button" disabled={busy} onClick={() => onUndo(item.id, item.path)}
              aria-label={'撤销' + (item.isNew ? '新建' : '修改') + ' ' + item.path}>撤销{item.isNew ? '新建' : '修改'}</button>
            : <small title={item.undone ? new Date(item.undone).toLocaleString('zh-CN') : undefined}>
              {item.status === 'undone' ? '已撤销' : '写入未确认'}
            </small>}
        </li>)}
      </ol>}
    </div>
  </Dialog>;
}
