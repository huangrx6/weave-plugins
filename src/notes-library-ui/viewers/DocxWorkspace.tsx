import { useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { DocxEditor } from '@docx-editor.dev/react';
import '@docx-editor.dev/react/styles.css';
import { AlertTriangle } from 'lucide-react';
import { message } from '../bridge';
import { dataUrlToUint8Array, saveAttachmentBytes, type EditorWorkspaceProps } from './doc-utils';

const EMPTY_FONTS = [] as const;

export default function DocxWorkspace({
  attachment,
  library,
  scheme,
  paper = 'white',
  onSaved,
  onDirtyChange,
  onNotice,
  saveRef,
}: EditorWorkspaceProps) {
  const bytes = useMemo(() => dataUrlToUint8Array(attachment.dataUrl || ''), [attachment.dataUrl]);
  const editorRef = useRef<{ save: () => Promise<ArrayBuffer> } | null>(null);
  const dirtyRef = useRef(false);
  const readyRef = useRef(false);
  const revisionRef = useRef(attachment.revision || '');
  const [err, setErr] = useState('');

  const performSave = useCallback(async () => {
    const ed = editorRef.current;
    if (!ed) return;
    try {
      const buf = await ed.save();
      const outBytes = new Uint8Array(buf);
      const res = await saveAttachmentBytes({
        path: attachment.path,
        bytes: outBytes,
        revision: revisionRef.current,
        library,
      });
      if (res.status === 'conflict') {
        setErr('磁盘上的 Word 文档已被外部修改，请重新打开后再保存。');
        return;
      }
      revisionRef.current = res.attachment.revision || '';
      dirtyRef.current = false;
      onDirtyChange(false);
      onSaved(res.attachment.size);
      onNotice?.('Word 文档已保存');
    } catch (cause) {
      setErr(message(cause));
    }
  }, [attachment.path, library, onDirtyChange, onNotice, onSaved]);

  useImperativeHandle(saveRef, () => performSave, [performSave]);

  return (
    <div className="doc-viewer-body is-docx notes-office-surface">
      {err && <div className="error-strip" role="alert"><AlertTriangle size={14} /><span>{err}</span></div>}
      <div className="notes-office-stage">
        <DocxEditor.Root
          key={attachment.path}
          document={bytes}
          mode="edit"
          fonts={EMPTY_FONTS}
          colorMode={scheme}
          onReady={(ed) => {
            editorRef.current = ed as unknown as { save: () => Promise<ArrayBuffer> };
            window.setTimeout(() => { readyRef.current = true; }, 300);
          }}
          onChange={(change) => {
            if (!readyRef.current) return;
            if ((change as { source?: string } | undefined)?.source) return;
            if (!dirtyRef.current) {
              dirtyRef.current = true;
              onDirtyChange(true);
            }
          }}
        >
          <div className={`docx-editor notes-docx-composed${scheme === 'dark' ? ' dark' : ''}`} data-paper={paper}>
            <div className="notes-docx-toolbar-wrap">
              <DocxEditor.Toolbar />
            </div>
            <div className="notes-docx-ruler-wrap">
              <DocxEditor.HorizontalRuler />
            </div>
            <DocxEditor.Viewport className="notes-docx-viewport">
              <DocxEditor.Loading />
              <DocxEditor.Content />
            </DocxEditor.Viewport>
          </div>
        </DocxEditor.Root>
      </div>
    </div>
  );
}
