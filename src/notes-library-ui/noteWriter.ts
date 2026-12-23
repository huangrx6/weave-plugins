import type { Note, Save } from './bridge';

export type Draft = { note: Note; text: string; external?: Note | null };

// A workspace has one active editor. Blur, auto-save and tab navigation can all
// request the same write. Keep the editor mounted until the last edit is safe.
export function createNoteWriter({
  current, update, write, clear, report, setSaving,
}: {
  current: () => Draft | null;
  update: (draft: Draft) => void;
  write: (snapshot: Draft, revision: string | null) => Promise<Save>;
  clear: (path: string) => void;
  report: (error: unknown) => void;
  setSaving: (saving: boolean) => void;
}) {
  let pending: Promise<boolean> | undefined;
  let navigation = 0;
  let epoch = 0;

  async function drain(expected?: string | null) {
    let snapshot = current();
    while (snapshot && (snapshot.text !== snapshot.note.text || expected !== undefined)) {
      if (snapshot.external !== undefined && expected === undefined) return false;
      const result = await write(snapshot, expected === undefined ? snapshot.note.revision : expected);
      expected = undefined;
      epoch++;
      const latest = current();
      if (!latest || latest.note.path !== snapshot.note.path) return false;
      if (result.status === 'conflict' || result.note.text !== snapshot.text) {
        // Another application may have replaced the file between write and readback.
        update({ ...latest, external: result.status === 'conflict' ? result.current : result.note });
        return false;
      }
      // A keystroke (even undo back to the original text) can arrive during I/O.
      // Rebase it on the acknowledged revision before sending the next write.
      snapshot = { note: result.note, text: latest.text };
      update(snapshot);
      if (snapshot.text === result.note.text) clear(result.note.path);
    }
    return true;
  }

  function save(expected?: string | null): Promise<boolean> {
    if (pending) return pending;
    const draft = current();
    if (!draft || (expected === undefined && draft.text === draft.note.text)) return Promise.resolve(true);
    setSaving(true);
    pending = drain(expected).catch(error => {
      report(error);
      return false;
    }).finally(() => {
      pending = undefined;
      setSaving(false);
    });
    return pending;
  }

  function leave(action: () => void) {
    const ticket = ++navigation;
    const draft = current();
    if (!pending && (!draft || (draft.text === draft.note.text && draft.external === undefined))) {
      action();
      return;
    }
    if (draft?.external !== undefined) {
      report(new Error('请先处理当前笔记的版本冲突，再切换文档。'));
      return;
    }
    void save().then(ok => {
      if (ok && ticket === navigation) action();
    });
  }

  return {
    save, leave,
    cancelNavigation: () => { navigation++; },
    get epoch() { return epoch; },
    get saving() { return Boolean(pending); },
  };
}
