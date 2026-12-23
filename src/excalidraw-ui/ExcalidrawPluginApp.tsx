import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  FileDown,
  Image as ImageIcon,
  PenTool,
  Copy,
  Monitor,
  Sun,
  Moon,
  Pipette,
  Grid2X2,
  SlidersHorizontal,
  Eraser,
  Download,
  FileUp,
  Maximize,
  Network,
  PencilRuler,
  RefreshCw,
  MessageSquarePlus,
  History,
  Palette,
} from 'lucide-react';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type {
  AppState,
  BinaryFileData,
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';
import { Gallery } from './Gallery';
import type { PlaybackTiming } from './CanvasPlayback';
import { applyStudioTheme } from '../shared/view-theme.mjs';

const PROTOCOL = 'pi-studio:ext-view:v1';
const MAX_SCENE_BYTES = 8 * 1024 * 1024;
const UI_OPTIONS = {
  canvasActions: { loadScene: false, export: false, saveToActiveFile: false, toggleTheme: false },
} as const;

const panelNames: Record<string, string> = {
  chat: '引用画板',
  history: '版本历史',
  appearance: '画板外观',
  files: '导入与导出',
  import: '替换画板',
  clear: '清空画板',
};
const papers = [
  ['素纸', '#ffffff'],
  ['暖白', '#fff7e6'],
  ['雾蓝', '#eaf2fc'],
  ['鼠尾草', '#edf5ef'],
  ['浅灰', '#efefef'],
];

function navigatePanel(e: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) || e.target instanceof HTMLInputElement)
    return;
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')];
  if (!items.length) return;
  e.preventDefault();
  const index = items.indexOf(e.target as HTMLButtonElement);
  const to =
    e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? items.length - 1
        : e.key === 'ArrowUp'
          ? index < 1
            ? items.length - 1
            : index - 1
          : (index + 1) % items.length;
  items[to].focus();
}

type ThemeMode = 'app' | 'light' | 'dark';
type CanvasScene = {
  elements: readonly ExcalidrawElement[];
  files?: BinaryFiles;
  appState?: { viewBackgroundColor: string };
};
type CanvasBoard = {
  boardId: string;
  reference: string;
  revision: number;
  drawing: boolean;
  title: string;
  scene: CanvasScene;
  versions?: string[];
  appearance?: { theme: ThemeMode; grid: boolean };
  playback?: PlaybackTiming;
};

function stamp(elements: readonly ExcalidrawElement[], background: string) {
  return JSON.stringify([
    background,
    elements.map(({ id, version, versionNonce, isDeleted }) => [id, version, versionNonce, isDeleted]),
  ]);
}

function preserveLibraryToggle(event: KeyboardEvent<HTMLDivElement>) {
  if (
    event.key === ' ' &&
    event.target instanceof HTMLInputElement &&
    event.target.matches('.sidebar-trigger__label-element > input[type="checkbox"]')
  ) {
    event.stopPropagation();
  }
}

async function rasterizeImage(file: BinaryFileData, id: string): Promise<BinaryFileData> {
  if (typeof file.dataURL !== 'string') throw new Error('画布包含无效的嵌入图片');
  if (!file.dataURL.startsWith('data:image/svg+xml')) return file;
  if (file.dataURL.length > 1_000_000) throw new Error('画布中的矢量图片过大');
  const image = new Image();
  image.src = file.dataURL;
  await image.decode();
  const canvas = document.createElement('canvas');
  const scale = Math.min(4, 1024 / Math.max(1, image.width, image.height));
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('无法读取画布图片');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return {
    ...file,
    id: id as BinaryFileData['id'],
    mimeType: 'image/png',
    dataURL: canvas.toDataURL() as BinaryFileData['dataURL'],
  };
}

async function serializeScene(scene: CanvasScene): Promise<CanvasScene> {
  const elements = scene.elements.filter((element) => !element.isDeleted);
  const files: BinaryFiles = {};
  for (const element of elements) {
    if (element.type !== 'image' || !element.fileId) continue;
    const id = element.fileId;
    const file = scene.files?.[id];
    if (file && !Object.hasOwn(files, id)) {
      Object.defineProperty(files, id, { value: await rasterizeImage(file, id), enumerable: true });
    }
  }
  return { elements, files, ...(scene.appState ? { appState: scene.appState } : {}) };
}

type Editor = typeof import('./editor');

function downloadScene(serializeAsJSON: Editor['serializeAsJSON'], title: string, scene: CanvasScene) {
  const json = serializeAsJSON(scene.elements, scene.appState ?? {}, scene.files ?? {}, 'local');
  const uri = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = uri;
  link.download = `${(title || 'Excalidraw').replace(/[<>:"/\\|?*]/g, '-').slice(0, 120)}.excalidraw`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(uri), 1_000);
}

const pendingRpc = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function postHost(message: Record<string, unknown>) {
  window.parent.postMessage({ protocol: PROTOCOL, ...message }, '*');
}

function invokeHost<T = unknown>(method: string, params: unknown): Promise<T> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    pendingRpc.set(requestId, { resolve: resolve as (v: unknown) => void, reject });
    postHost({ type: 'view:invoke', requestId, method, params });
  });
}

export function ExcalidrawPluginApp() {
  const [board, setBoard] = useState<CanvasBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [hostError, setHostError] = useState('');
  const [writable, setWritable] = useState(false);
  const [appTheme, setAppTheme] = useState<'light' | 'dark'>('light');
  const [themePref, setThemePref] = useState<ThemeMode>('app');
  const [editor, setEditor] = useState<Editor>();
  const [editorApi, setEditorApi] = useState<ExcalidrawImperativeAPI>();
  const [readyApi, setReadyApi] = useState<ExcalidrawImperativeAPI>();
  const api = editorApi && readyApi === editorApi ? editorApi : undefined;

  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [boardBusy, setBoardBusy] = useState(false);
  const galleryPosition = useRef({ query: '', filter: '最近', rows: false, offset: 0, scroll: 0 });
  const [galleryRevision, refreshGallery] = useState(0);
  const [home, setHome] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const cancelRenameRef = useRef(false);
  const [grid, setGrid] = useState(false);
  const [panel, setPanel] = useState('');
  const show = (name: string) => setPanel(panel === name ? '' : name);
  const toggleName = ['import', 'clear'].includes(panel) ? 'files' : panel;
  const [error, setError] = useState('');
  const [hasElements, setHasElements] = useState(false);
  const [playbackElements, setPlaybackElements] = useState<readonly ExcalidrawElement[]>();
  const fileInput = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const editorStamp = useRef('');
  const lastBoard = useRef<CanvasBoard | undefined>(undefined);
  const activeBoardId = useRef('');
  const applyingBoard = useRef(false);
  const revision = useRef(0);
  const launchRef = useRef(new URLSearchParams(location.hash.slice(1)).get('weave-item'));
  useEffect(() => {
    if (!writable || !launchRef.current) return;
    const boardId = launchRef.current;
    launchRef.current = null;
    void openBoard('selectBoard', { boardId });
  }, [writable]);
  const lastLocalRevision = useRef(new Map<string, number>());
  const savingInFlight = useRef(false);
  const queued = useRef<{ boardId: string; scene: CanvasScene } | undefined>(undefined);
  const failedDraft = useRef<CanvasScene | undefined>(undefined);

  const theme = themePref === 'app' ? appTheme : themePref;
  useLayoutEffect(() => {
    document.documentElement.dataset.canvasTheme = themePref;
  }, [themePref]);
  const readOnly = !api || !writable || Boolean(board?.drawing) || importing;
  const locked = readOnly || saving || boardBusy || !!failedDraft.current;
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (event.source !== window.parent || msg?.protocol !== PROTOCOL) return;
      if (msg.type === 'host:context') {
        setAppTheme(applyStudioTheme(msg));
        setWritable(msg.invocable === true);
        return;
      }
      if (msg.type === 'host:snapshot') {
        setLoading(Boolean(msg.loading));
        setHostError(msg.error || '');
        if (msg.invocable !== undefined) setWritable(Boolean(msg.invocable));
        if (msg.data && typeof msg.data === 'object') {
          // Background drawing must never take over a different open board.
          if (msg.data.galleryChanged) {
            if (!lastBoard.current) refreshGallery(n => n + 1);
          } else if (msg.data.home) {
            if (!lastBoard.current) setHome(true);
          } else if (msg.data.boardId === lastBoard.current?.boardId) {
            if (!failedDraft.current && !savingInFlight.current) setBoard(msg.data as CanvasBoard);
          } else if (!msg.data.drawing) {
            refreshGallery((n) => n + 1);
          }
        }
        return;
      }
      if (msg.type === 'host:response') {
        const pending = pendingRpc.get(msg.requestId);
        if (!pending) return;
        pendingRpc.delete(msg.requestId);
        if (msg.ok) pending.resolve(msg.result);
        else pending.reject(new Error(msg.error || '操作失败'));
      }
    };
    window.addEventListener('message', onMessage);
    postHost({ type: 'view:ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useLayoutEffect(() => {
    setThemePref(board?.appearance?.theme ?? 'app');
    setGrid(board?.appearance?.grid ?? false);
  }, [board?.boardId]);

  function changeTheme(next: ThemeMode, nextGrid = grid) {
    setThemePref(next);
    setGrid(nextGrid);
    void invokeHost('appearance', { boardId: board?.boardId, theme: next, grid: nextGrid }).catch((e) =>
      setError(String(e)),
    );
  }

  useEffect(() => {
    if (!panel) return;
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setPanel('');
    };
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        menuRef.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus();
        setPanel('');
      }
    };
    const onFocus = (e: FocusEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setPanel('');
    };
    if (menuRef.current?.querySelector(':focus-visible')) {
      menuRef.current
        .querySelector<HTMLButtonElement>('.ex-flyout button:enabled')
        ?.focus({ preventScroll: true });
    }
    window.addEventListener('focusin', onFocus);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('focusin', onFocus);
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', escape);
    };
  }, [panel]);

  useLayoutEffect(() => {
    if (!editor || !api || !board || lastBoard.current === board) return;
    const previous = lastBoard.current;
    const boardSwitched = !previous || previous.boardId !== board.boardId;
    if (!boardSwitched && !previous.drawing && !board.drawing) {
      if (board.revision <= (lastLocalRevision.current.get(board.boardId) ?? -1) || savingInFlight.current)
        return;
    }
    lastBoard.current = board;
    activeBoardId.current = board.boardId;
    revision.current = board.revision;
    if (boardSwitched) {
      queued.current = undefined;
      failedDraft.current = undefined;
      setError('');
    }
    const elements = editor.restoreElements(board.scene.elements, null, {
      repairBindings: true,
      refreshDimensions: true,
    });
    const files = Object.values(board.scene.files ?? {});
    const visible = board.playback ? elements.slice(0, board.playback.firstElement) : elements;
    const viewBackgroundColor = board.scene.appState?.viewBackgroundColor ?? '#ffffff';
    applyingBoard.current = true;
    try {
      if (files.length) api.addFiles(files);
      api.updateScene({
        elements: visible,
        appState: { viewBackgroundColor, selectedElementIds: {} },
        captureUpdate: editor.CaptureUpdateAction.NEVER,
      });
    } finally {
      applyingBoard.current = false;
    }
    setPlaybackElements(board.playback ? elements : undefined);
    if (board.playback) {
      api.scrollToContent(elements.slice(board.playback.firstElement), {
        fitToViewport: true,
        viewportZoomFactor: 0.78,
      });
    }
    const currentEls = api.getSceneElementsIncludingDeleted();
    editorStamp.current = stamp(currentEls, viewBackgroundColor);
    setHasElements(currentEls.some((element) => !element.isDeleted));
    if (currentEls.length && !board.playback && (boardSwitched || (board.drawing && previous?.drawing))) {
      api.scrollToContent(currentEls, { fitToViewport: true, viewportZoomFactor: 0.8 });
    }
  }, [api, board, editor]);

  // Another edit may arrive while the previous save is awaiting the host.
  function pendingScene() {
    return queued.current?.scene;
  }

  function queueSave(targetBoardId: string, scene: CanvasScene) {
    queued.current = { boardId: targetBoardId, scene };
    if (savingInFlight.current) return;
    savingInFlight.current = true;
    setSaving(true);
    setError('');
    void (async () => {
      try {
        while (queued.current) {
          const { boardId: jobBoardId, scene: local } = queued.current;
          queued.current = undefined;
          if (jobBoardId !== activeBoardId.current) continue;
          try {
            const saved = await invokeHost<CanvasBoard>('save', {
              boardId: jobBoardId,
              revision: revision.current,
              scene: await serializeScene(local),
            });
            if (saved.boardId === activeBoardId.current) {
              revision.current = saved.revision;
              setBoard(saved);
            }
            lastLocalRevision.current.set(saved.boardId, saved.revision);
            failedDraft.current = undefined;
          } catch (reason) {
            failedDraft.current = pendingScene() ?? local;
            queued.current = undefined;
            setError(reason instanceof Error ? reason.message : String(reason));
          }
        }
      } finally {
        savingInFlight.current = false;
        setSaving(false);
      }
    })();
  }

  function onChange(elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) {
    if (appState.isLoading || applyingBoard.current) return;
    if (editorApi && readyApi !== editorApi) {
      setReadyApi(editorApi);
      return;
    }
    if (
      !api ||
      !board ||
      !lastBoard.current ||
      lastBoard.current.boardId !== board.boardId ||
      lastBoard.current.drawing !== board.drawing ||
      readOnly ||
      appState.newElement ||
      appState.pendingImageElementId ||
      appState.editingTextElement ||
      appState.resizingElement ||
      appState.selectedElementsAreBeingDragged ||
      appState.multiElement
    )
      return;
    const nextStamp = stamp(elements, appState.viewBackgroundColor);
    if (nextStamp === editorStamp.current) return;
    editorStamp.current = nextStamp;
    setHasElements(elements.some((element) => !element.isDeleted));
    queueSave(board.boardId, {
      elements: structuredClone(elements),
      files,
      appState: { viewBackgroundColor: appState.viewBackgroundColor },
    });
  }

  async function importScene(file: File) {
    if (!editor || !api || !board || readOnly || saving) return;
    const targetBoardId = board.boardId;
    const startingRevision = revision.current;
    setImporting(true);
    setError('');
    try {
      if (file.size > MAX_SCENE_BYTES) throw new Error('请选择 8 MB 以内的 Excalidraw 文件');
      const data = JSON.parse(await file.text());
      if (data?.type !== 'excalidraw' || !Array.isArray(data.elements))
        throw new Error('请选择可编辑的 .excalidraw 文件');
      const scene = await serializeScene({
        elements: data.elements,
        files: data.files,
        appState:
          typeof data.appState?.viewBackgroundColor === 'string'
            ? { viewBackgroundColor: data.appState.viewBackgroundColor }
            : undefined,
      });
      savingInFlight.current = true;
      try {
        const saved = await invokeHost<CanvasBoard>('save', {
          boardId: targetBoardId,
          revision: startingRevision,
          importing: true,
          scene,
        });
        setBoard(saved);
        revision.current = saved.revision;
        lastLocalRevision.current.set(saved.boardId, saved.revision);
        const restored = editor.restoreElements(saved.scene.elements, null, {
          repairBindings: true,
          refreshDimensions: true,
        });
        const viewBackgroundColor = saved.scene.appState?.viewBackgroundColor ?? '#ffffff';
        editorStamp.current = stamp(restored, viewBackgroundColor);
        api.addFiles(Object.values(saved.scene.files ?? {}));
        api.updateScene({
          elements: restored,
          appState: { viewBackgroundColor },
          captureUpdate: editor.CaptureUpdateAction.IMMEDIATELY,
        });
        api.scrollToContent(restored, { fitToViewport: true, viewportZoomFactor: 0.8 });
        setHasElements(restored.some((element) => !element.isDeleted));
        failedDraft.current = undefined;
      } finally {
        savingInFlight.current = false;
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setImporting(false);
    }
  }

  async function openBoard(method: string, params: object) {
    if (boardBusy || savingInFlight.current) return;
    setBoardBusy(true);
    setPanel('');
    setError('');
    try {
      // Load before creating a board so a missing chunk can't leave an empty board behind.
      if (!editor) setEditor(await import('./editor'));
      const next = await invokeHost<CanvasBoard>(method, params);
      setHome(false);
      setBoard(next);
    } catch (e) {
      setError(String(e));
    } finally {
      setBoardBusy(false);
    }
  }

  async function exportImage(kind: string) {
    if (!editor || !api || !board) return;
    setPanel('');
    try {
      const opts = {
        elements: api.getSceneElements(),
        files: api.getFiles(),
        appState: { ...api.getAppState(), exportBackground: true, exportWithDarkMode: theme === 'dark' },
      };
      const blob =
        kind === 'SVG'
          ? new Blob([(await editor.exportToSvg(opts)).outerHTML], { type: 'image/svg+xml' })
          : await editor.exportToBlob({ ...opts, mimeType: 'image/png' });
      if (kind === '复制图片') {
        const png = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        await invokeHost('copyImage', { png });
        postHost({ type: 'view:notify', message: '已复制图片', tone: 'success' });
        return;
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = (board.title || '画板') + '.' + kind.toLowerCase();
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 3000);
    } catch (e) {
      setError(kind === '复制图片' ? '当前窗口无法写入剪贴板，请导出 PNG' : String(e));
    }
  }

  async function shareBoard(boardId: string, action: 'copy' | 'temporary') {
    setPanel('');
    try {
      // The host's generic prompt action has no thread target and can replace another draft.
      if (action === 'copy') {
        await invokeHost('copyReference', { boardId });
        postHost({ type: 'view:notify', message: '已复制画板 ID，可粘贴到目标线程', tone: 'success' });
      } else {
        const prompt = await invokeHost<string>('reference', { boardId });
        postHost({ type: 'view:openTemporaryChat', autoSubmit: false, title: '画板协作', prompt });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function backToGallery() {
    setHome(true);
    setBoard(null);
    lastBoard.current = undefined;
    activeBoardId.current = '';
    failedDraft.current = undefined;
    setEditorApi(undefined);
    setReadyApi(undefined);
    setPanel('');
    setError('');
  }

  function download() {
    if (!editor || !api || !board) return;
    downloadScene(
      editor.serializeAsJSON,
      board.title,
      failedDraft.current ?? {
        elements: api.getSceneElements(),
        files: api.getFiles(),
        appState: { viewBackgroundColor: api.getAppState().viewBackgroundColor },
      },
    );
  }

  if (home && writable)
    return (
      <div className="ex-board" aria-busy={boardBusy}>
        {boardBusy && <div className="ex-feedback" role="status">正在打开画板…</div>}
        {(error || hostError) && (
          <div role="alert" className="ex-feedback">
            {error || hostError}
          </div>
        )}
        <Gallery
          revision={galleryRevision}
          position={galleryPosition.current}
          invoke={invokeHost}
          open={openBoard}
          share={shareBoard}
        />
      </div>
    );

  if (loading && !board) {
    return <div className="ex-loading">正在打开画布…</div>;
  }

  if (!editor || !board) {
    return (
      <div className="ex-loading">
        <span>{hostError || '画布暂时无法读取'}</span>
        <button
          type="button"
          className="ex-icon-btn"
          onClick={() => postHost({ type: 'view:retry' })}
          aria-label="重试"
        >
          <RefreshCw size="calc(var(--icon-sm) + 1px)" />
        </button>
      </div>
    );
  }

  const { CaptureUpdateAction, Excalidraw, MainMenu, TTDDialog, CanvasPlayback } = editor;
  const initialScene = board.playback
    ? { ...board.scene, elements: board.scene.elements.slice(0, board.playback.firstElement) }
    : board.scene;
  const activeBoardLabel = board.title || '未命名画板';
  const background = board.scene.appState?.viewBackgroundColor ?? '#ffffff';
  function setPaper(color: string) {
    api?.updateScene({
      appState: { viewBackgroundColor: color },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }

  const statusState = board.drawing || saving || importing
    ? 'busy'
    : failedDraft.current
      ? 'unsaved'
      : 'saved';
  const commitRename = (raw: string) => {
    const next = raw.trim();
    if (next && next !== board.title) {
      void openBoard('renameBoard', { boardId: board.boardId, title: next });
    }
    setRenaming(false);
  };

  return (
    <div className="ex-board" data-theme={theme} data-drawing={board.drawing}>
      <div className="ex-toolbar">
        <div className="ex-heading">
          <button
            className="ex-back"
            title="返回画板列表"
            aria-label="返回画板列表"
            disabled={locked}
            onClick={backToGallery}
          >
            <ArrowLeft size={14} />
            <span>画板</span>
          </button>
          <ChevronRight className="ex-crumb" size={12} aria-hidden />
          {renaming ? (
            <input
              className="ex-board-rename"
              aria-label="画板名称"
              autoFocus
              onFocus={(e) => {
                cancelRenameRef.current = false;
                e.currentTarget.select();
              }}
              maxLength={120}
              defaultValue={board.title}
              placeholder="未命名画板"
              onBlur={(e) => {
                if (cancelRenameRef.current) {
                  cancelRenameRef.current = false;
                  setRenaming(false);
                  return;
                }
                commitRename(e.currentTarget.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  cancelRenameRef.current = true;
                  setRenaming(false);
                  return;
                }
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  cancelRenameRef.current = true;
                  commitRename(e.currentTarget.value);
                }
              }}
            />
          ) : (
            <button
              className="ex-board-btn"
              title={`${activeBoardLabel} · 点击重命名`}
              disabled={locked}
              onClick={() => setRenaming(true)}
            >
              <span className="ex-board-label">{activeBoardLabel}</span>
            </button>
          )}
          <span className="ex-status" data-state={statusState} role="status">
            {board.drawing
              ? '正在绘制'
              : saving
                ? '正在保存'
                : importing
                  ? '正在导入'
                  : failedDraft.current
                    ? '未保存'
                    : '已保存'}
          </span>
        </div>
        <div className="ex-actions" ref={menuRef}>
          <button
            className="ex-icon-btn"
            aria-label="在聊天中引用画板"
            draggable={!locked}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'copy';
              event.dataTransfer.setData('text/plain', board.reference);
              setPanel('');
            }}
            disabled={locked}
            aria-expanded={toggleName === 'chat'}
            onClick={() => show('chat')}
          >
            <MessageSquarePlus size={16} />
          </button>
          <button
            className="ex-icon-btn"
            aria-label="版本历史"
            disabled={locked}
            aria-expanded={toggleName === 'history'}
            onClick={() => show('history')}
          >
            <History size={16} />
          </button>
          <i className="ex-divider" aria-hidden />
          <button
            className="ex-icon-btn"
            aria-label="画板外观"
            disabled={locked}
            aria-expanded={toggleName === 'appearance'}
            onClick={() => show('appearance')}
          >
            <Palette size={16} />
          </button>
          <button
            className="ex-icon-btn"
            aria-label="适应画布"
            disabled={!api || !hasElements || board.drawing}
            onClick={() => {
              setPanel('');
              api?.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.8 });
            }}
          >
            <Maximize size={16} />
          </button>
          <i className="ex-divider" aria-hidden />
          <button
            className="ex-icon-btn"
            aria-label="导入与导出"
            aria-expanded={toggleName === 'files'}
            onClick={() => show('files')}
          >
            <Download size={16} />
          </button>
          <input
            ref={fileInput}
            type="file"
            hidden
            accept=".excalidraw,application/json"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (file) void importScene(file);
            }}
          />
          {panel && (
            <div
              className="ex-flyout"
              data-panel={panel}
              role="group"
              aria-label={panelNames[panel]}
              onKeyDown={navigatePanel}
            >
              {panel === 'chat' && (
                <>
                  <h3>引用画板</h3>
                  <button disabled={locked} onClick={() => shareBoard(board.boardId, 'copy')}>
                    <Copy />
                    <span>
                      复制画板 ID<small>粘贴到指定线程或已有对话</small>
                    </span>
                  </button>
                  <button disabled={locked} onClick={() => shareBoard(board.boardId, 'temporary')}>
                    <MessageSquarePlus />
                    <span>
                      新建临时对话<small>预填引用，由你确认发送</small>
                    </span>
                  </button>
                  <p>也可以让 AI 按画板名称查找。</p>
                  {hasElements && (
                    <>
                      <hr />
                      <button disabled={!api || board.drawing} onClick={() => void exportImage('复制图片')}>
                        <ImageIcon />
                        <span>
                          复制图片<small>只分享画面，无需插件</small>
                        </span>
                      </button>
                    </>
                  )}
                </>
              )}
              {panel === 'files' && (
                <>
                  <h3>导出</h3>
                  <button
                    disabled={!api || board.drawing}
                    onClick={() => {
                      download();
                      setPanel('');
                    }}
                  >
                    <FileDown />
                    可编辑画板<small>.excalidraw</small>
                  </button>
                  {(['PNG', 'SVG', '复制图片'] as const).map((label, i) => (
                    <button
                      key={label}
                      disabled={!api || !hasElements || board.drawing}
                      onClick={() => void exportImage(label)}
                    >
                      {i === 0 ? <ImageIcon /> : i === 1 ? <PenTool /> : <Copy />}
                      {['位图', '矢量图', '复制图片'][i]}
                      {i < 2 && <small>{label}</small>}
                    </button>
                  ))}
                  <button
                    disabled={!api || !hasElements || board.drawing}
                    onClick={() => {
                      setPanel('');
                      api?.updateScene({ appState: { openDialog: { name: 'imageExport' } } });
                    }}
                  >
                    <SlidersHorizontal />
                    导出图片设置…
                  </button>
                  <hr />
                  <h3>导入</h3>
                  <button
                    disabled={locked}
                    onClick={() => {
                      if (hasElements) {
                        setPanel('import');
                        return;
                      }
                      setPanel('');
                      fileInput.current?.click();
                    }}
                  >
                    <FileUp />
                    导入 .excalidraw
                  </button>
                  <button
                    disabled={locked}
                    onClick={() => {
                      setPanel('');
                      api?.updateScene({ appState: { openDialog: { name: 'ttd', tab: 'mermaid' } } });
                    }}
                  >
                    <Network />从 Mermaid 导入
                  </button>
                  {hasElements && (
                    <>
                      <hr />
                      <button className="danger" disabled={locked} onClick={() => setPanel('clear')}>
                        <Eraser />
                        清空画板…
                      </button>
                    </>
                  )}
                </>
              )}
              {(panel === 'import' || panel === 'clear') && (
                <>
                  <h3>{panel === 'clear' ? '清空当前画板？' : '替换当前画板？'}</h3>
                  <p>
                    {panel === 'clear'
                      ? '移除全部画板元素，保留画板名称。可用撤销恢复。'
                      : '导入会替换当前内容，原画板会保留在版本历史中。'}
                  </p>
                  <button onClick={() => setPanel('files')}>取消</button>
                  <button
                    disabled={locked}
                    className="danger"
                    onClick={() => {
                      setPanel('');
                      if (panel === 'import') fileInput.current?.click();
                      else
                        api?.updateScene({
                          elements: [],
                          appState: { selectedElementIds: {} },
                          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
                        });
                    }}
                  >
                    {panel === 'import' ? '选择文件并替换' : '确认清空'}
                  </button>
                </>
              )}
              {panel === 'appearance' && (
                <>
                  <h3>画板外观</h3>
                  <div className="ex-modes">
                    {(['app', 'light', 'dark'] as const).map((mode, i) => {
                      const Icon = [Monitor, Sun, Moon][i];
                      return (
                        <button
                          key={mode}
                          aria-pressed={themePref === mode}
                          onClick={() => changeTheme(mode)}
                        >
                          <Icon />
                          {['跟随', '浅色', '深色'][i]}
                        </button>
                      );
                    })}
                  </div>
                  <h3>画布背景</h3>
                  <div className="ex-swatches">
                    {papers.map(([label, color]) => (
                      <button
                        key={label}
                        title={label}
                        aria-label={label}
                        aria-pressed={color === background}
                        onClick={() => setPaper(color)}
                      >
                        <i style={{ backgroundColor: color }} />
                      </button>
                    ))}
                    <label title="自定义背景色">
                      <input
                        type="color"
                        aria-label="自定义背景色"
                        value={background}
                        onChange={(e) => setPaper(e.currentTarget.value)}
                      />
                      <Pipette />
                    </label>
                  </div>
                  <hr />
                  <button role="switch" aria-checked={grid} onClick={() => changeTheme(themePref, !grid)}>
                    <Grid2X2 />
                    显示网格
                    <i className="ex-toggle" />
                  </button>
                </>
              )}
              {panel === 'history' && (
                <>
                  <h3>版本历史</h3>
                  <p>
                    {board.versions?.length
                      ? '选择时间以恢复画板，当前内容也会保留。'
                      : '还没有历史版本。AI 修改、导入和恢复前会自动保存，最多保留 8 版。'}
                  </p>
                  {board.versions?.map((version) => (
                    <button
                      key={version}
                      disabled={locked}
                      onClick={() =>
                        void openBoard('restore', {
                          boardId: board.boardId,
                          revision: revision.current,
                          version,
                        })
                      }
                    >
                      <History />
                      {new Date(Number(version.split('-')[0])).toLocaleString('zh-CN')}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      </div>
      {(error || hostError) && (
        <div className="ex-feedback" role="alert">
          <span>
            {error || hostError}
            {failedDraft.current && '。可导出未保存的图形。'}
          </span>
          {failedDraft.current && (
            <>
              <button disabled={saving || !writable} onClick={() => {
                if (failedDraft.current) queueSave(board.boardId, failedDraft.current);
              }}>重试保存</button>
              <button disabled={saving} onClick={() => {
                download();
                backToGallery();
              }}>导出草稿并返回列表</button>
            </>
          )}
        </div>
      )}
      <div
        className="ex-editor"
        data-theme={theme}
        onKeyDownCapture={preserveLibraryToggle}
        onKeyUpCapture={preserveLibraryToggle}
      >
        <Excalidraw
          key={board.boardId || 'default'}
          initialData={initialScene}
          excalidrawAPI={setEditorApi}
          onChange={onChange}
          langCode="zh-CN"
          theme={theme}
          gridModeEnabled={grid}
          UIOptions={UI_OPTIONS}
          name={activeBoardLabel}
          viewModeEnabled={readOnly}
          handleKeyboardGlobally={false}
          aiEnabled={false}
          validateEmbeddable={false}
          onLinkOpen={(_, event) => event.preventDefault()}
        >
          <MainMenu>
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.ChangeCanvasBackground />
            {!readOnly && !saving && hasElements && <MainMenu.DefaultItems.ClearCanvas />}
          </MainMenu>
          <TTDDialog __fallback />
        </Excalidraw>
        {api && board.playback && playbackElements && (
          <CanvasPlayback api={api} elements={playbackElements} timing={board.playback} />
        )}
        {!hasElements && !board.drawing && (
          <div className="ex-empty" aria-hidden="true">
            <PencilRuler />
            <strong>画布是空的</strong>
            <span>在聊天里描述要画的图，或在这里直接绘制。</span>
          </div>
        )}
      </div>
    </div>
  );
}
