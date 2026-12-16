import { useState } from 'react';
import { Folder, FolderInput } from 'lucide-react';
import { Dialog, DialogActions } from '../shared/Dialog';
import type { Entry } from './bridge';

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
