import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, ExternalLink, FileSpreadsheet, FileText, FileType2, FolderSearch,
  Image as ImageIcon, Play, Presentation, Save,
} from 'lucide-react';
import type { Scheme } from './appearance';
import { message, request, type AttachmentData, type Entry } from './bridge';
import { primaryModifier, type PaperTone } from './viewState';
import { formatBytes } from './viewers/doc-utils';

const WORKSPACES = {
  pdf: lazy(() => import('./viewers/PdfWorkspace')),
  spreadsheet: lazy(() => import('./viewers/SpreadsheetWorkspace')),
  docx: lazy(() => import('./viewers/DocxWorkspace')),
  pptx: lazy(() => import('./viewers/PptxWorkspace')),
  image: lazy(() => import('./viewers/ImageWorkspace')),
};

const KIND_META: Record<AttachmentData['kind'], { label: string; icon: typeof FileText }> = {
  pdf: { label: 'PDF', icon: FileText },
  spreadsheet: { label: '表格', icon: FileSpreadsheet },
  docx: { label: 'Word', icon: FileType2 },
  pptx: { label: 'PPT', icon: Presentation },
  image: { label: '图片', icon: ImageIcon },
};

const PAPER_OPTIONS: Array<{ id: PaperTone; label: string }> = [
  { id: 'white', label: '纯白纸张' },
  { id: 'warm', label: '护眼暖纸' },
  { id: 'green', label: '护眼青绿' },
  { id: 'theme', label: '跟随主题' },
];

export default function DocumentViewer({
  entry,
  library,
  scheme,
  paper = 'white',
  onPaperChange,
  open,
  reveal,
  onNotice,
}: {
  entry: Entry;
  library: string;
  scheme: Scheme;
  paper?: PaperTone;
  onPaperChange?: (paper: PaperTone) => void;
  open: () => void;
  reveal?: () => void;
  onNotice?: (msg: string) => void;
}) {
  const [attachment, setAttachment] = useState<AttachmentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveRef = useRef<(() => Promise<void>) | null>(null);
  const [retry, setRetry] = useState(0);
  const [presentRequest, setPresentRequest] = useState<{ from: 'start' | 'current'; seq: number } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErr('');
    setAttachment(null);
    void request<AttachmentData>('readAttachment', { path: entry.path, library })
      .then(res => {
        if (!active) return;
        if (!res.tooLarge && !res.dataUrl && !(res.ext === '.csv' && typeof res.text === 'string')) {
          throw new Error('未读取到文件内容。');
        }
        setAttachment(res);
        setLoading(false);
      })
      .catch((cause) => { if (active) { setErr(message(cause)); setLoading(false); } });
    return () => { active = false; };
  }, [entry.path, library, retry]);

  const triggerSave = useCallback(() => {
    if (!dirty || saving || !saveRef.current) return;
    setSaving(true);
    void saveRef.current().finally(() => setSaving(false));
  }, [dirty, saving]);

  // Capture Cmd/Ctrl+S for editable binary/document workspaces, and F5/Shift+F5 for PPTX/PDF presentation
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        if (!dirty) return;
        event.preventDefault();
        event.stopPropagation();
        triggerSave();
        return;
      }
      if (event.key === 'F5' && attachment && !attachment.tooLarge && (attachment.kind === 'pptx' || attachment.kind === 'pdf')) {
        event.preventDefault();
        event.stopPropagation();
        setPresentRequest(cur => ({ from: event.shiftKey ? 'current' : 'start', seq: (cur?.seq ?? 0) + 1 }));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [attachment, dirty, triggerSave]);

  // The source attachment is the snapshot opened from disk. Each editor owns
  // its live content and revision until the keyed reader unmounts.
  const [savedSize, setSavedSize] = useState<number | null>(null);
  const handleSaved = useCallback((size: number) => {
    setDirty(false);
    setSavedSize(size);
  }, []);

  const meta = KIND_META[(attachment?.kind ?? (entry.kind as AttachmentData['kind']))] ?? KIND_META.pdf;
  const Icon = meta.icon;
  const canEdit = Boolean(attachment && !attachment.tooLarge && attachment.ext !== '.xls' && attachment.ext !== '.svg');
  const Workspace = attachment && WORKSPACES[attachment.kind];
  const mod = primaryModifier();

  return (
    <div className="doc-viewer">
      <div className="doc-viewer-bar">
        <span className="doc-viewer-kind"><Icon size={13} aria-hidden="true" />{meta.label}</span>
        {attachment && <span className="doc-viewer-size">{formatBytes(savedSize ?? attachment.size)}</span>}
        {dirty && <span className="doc-viewer-dirty" role="status">未保存</span>}
        <span className="doc-viewer-spacer" />
        <div className="doc-viewer-actions">
          {onPaperChange && (attachment?.kind === 'docx' || attachment?.kind === 'pdf' || attachment?.kind === 'spreadsheet') && !attachment.tooLarge && (
            <div className="doc-viewer-paper" role="group" aria-label="纸张颜色">
              <span className="doc-viewer-paper-label">纸张</span>
              {PAPER_OPTIONS.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  className={`doc-viewer-paper-dot${paper === opt.id ? ' is-active' : ''}`}
                  data-paper={opt.id}
                  title={opt.label}
                  aria-label={opt.label}
                  aria-pressed={paper === opt.id}
                  onClick={() => onPaperChange(opt.id)}
                />
              ))}
            </div>
          )}
          {(attachment?.kind === 'pptx' || attachment?.kind === 'pdf') && !attachment.tooLarge && (
            <>
              <button
                type="button"
                className="doc-viewer-present"
                title="从头开始全屏演示放映 (F5)"
                onClick={() => setPresentRequest(cur => ({ from: 'start', seq: (cur?.seq ?? 0) + 1 }))}
              >
                <Play size={12} aria-hidden="true" />
                <span>演示</span>
              </button>
              <button
                type="button"
                className="doc-viewer-open"
                title="从当前页开始演示 (Shift+F5)"
                onClick={() => setPresentRequest(cur => ({ from: 'current', seq: (cur?.seq ?? 0) + 1 }))}
              >
                当前页放映
              </button>
            </>
          )}
          {canEdit && (
            <button
              type="button"
              className={`doc-viewer-save${dirty ? ' is-dirty' : ''}`}
              disabled={!dirty || saving}
              title={`保存修改 (${mod}S)`}
              onClick={triggerSave}
            >
              <Save size={13} aria-hidden="true" />
              <span>{saving ? '保存中…' : `保存`}</span>
              {dirty && <kbd>{mod}S</kbd>}
            </button>
          )}
          {reveal && (
            <button type="button" className="doc-viewer-open" onClick={reveal} title="在文件管理器中显示">
              <FolderSearch size={13} aria-hidden="true" />定位
            </button>
          )}
          <button type="button" className="doc-viewer-open" onClick={open}>
            <ExternalLink size={13} aria-hidden="true" />外部打开
          </button>
        </div>
      </div>

      {loading && <div className="note-rendering">正在读取文件…</div>}
      {err && <div className="error-strip" role="alert"><AlertTriangle size={14} /><span>{err}</span>
        <button type="button" onClick={() => setRetry(n => n + 1)}>重试读取</button>
      </div>}
      {attachment?.tooLarge && (
        <div className="note-attachment">
          <span>文件体积 {formatBytes(attachment.size)}，超出知识库内置编辑上限（{formatBytes(attachment.limitBytes || 11 * 1024 * 1024)}）。</span>
          <button className="secondary" type="button" onClick={open}>用系统应用打开</button>
        </div>
      )}

      {attachment && !attachment.tooLarge && Workspace && (
        <Suspense fallback={<div className="note-rendering">正在启动文档引擎…</div>}>
          <Workspace
            attachment={attachment}
            library={library}
            scheme={scheme}
            paper={paper}
            presentRequest={presentRequest}
            onSaved={handleSaved}
            onDirtyChange={setDirty}
            onNotice={onNotice}
            saveRef={saveRef}
          />
        </Suspense>
      )}
    </div>
  );
}
