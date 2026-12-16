import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  Check,
  Download,
  FileUp,
  Maximize,
  Network,
  Pencil,
  PencilRuler,
  RefreshCw,
  LayoutGrid,
  MessageSquarePlus,
  History,
  Palette,
} from 'lucide-react';
import {
  CaptureUpdateAction,
  exportToBlob,
  exportToSvg,
  Excalidraw,
  MainMenu,
  TTDDialog,
  restoreElements,
  serializeAsJSON,
} from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type {
  AppState,
  BinaryFileData,
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';
import { Gallery } from './Gallery';
import { CanvasPlayback, type PlaybackTiming } from './CanvasPlayback';
import { applyStudioTheme } from '../shared/view-theme.mjs';

const PROTOCOL = 'pi-studio:ext-view:v1';
const MAX_SCENE_BYTES = 8 * 1024 * 1024;
const UI_OPTIONS = {
  canvasActions: { loadScene: false, export: false, saveToActiveFile: false, toggleTheme: false },
} as const;

type ThemeMode = 'app' | 'light' | 'dark';
type CanvasScene = {
  elements: readonly ExcalidrawElement[];
  files?: BinaryFiles;
  appState?: { viewBackgroundColor: string };
};
type BoardSummary = {
  id: string;
  title: string;
  revision: number;
  elementCount: number;
  updatedAt: number;
  drawing: boolean;
};
type CanvasBoard = {
  boardId: string;
  activeBoardId: string;
  boards: BoardSummary[];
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

function downloadScene(title: string, scene: CanvasScene) {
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
  const [editorApi, setEditorApi] = useState<ExcalidrawImperativeAPI>();
  const [readyApi, setReadyApi] = useState<ExcalidrawImperativeAPI>();
  const api = editorApi && readyApi === editorApi ? editorApi : undefined;

  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [boardBusy, setBoardBusy] = useState(false);
  const galleryPosition = useRef({ query: '', filter: '最近', rows: false, offset: 0, scroll: 0 });
  const [home, setHome] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [grid, setGrid] = useState(false);
  const [panel, setPanel] = useState('');
  const show = (name: string) => setPanel(panel === name ? '' : name);
  const [error, setError] = useState('');
  const [hasElements, setHasElements] = useState(false);
  const [playbackElements, setPlaybackElements] = useState<readonly ExcalidrawElement[]>();
  const fileInput = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const editorStamp = useRef('');
  const lastBoard = useRef<CanvasBoard>();
  const activeBoardId = useRef('');
  const applyingBoard = useRef(false);
  const revision = useRef(0);
  const lastLocalRevision = useRef(new Map<string, number>());
  const savingInFlight = useRef(false);
  const queued = useRef<{ boardId: string; scene: CanvasScene }>();
  const failedDraft = useRef<CanvasScene>();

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
          if (msg.data.home) {
            if (!lastBoard.current) setHome(true);
          } else if (!failedDraft.current && !savingInFlight.current) {
            setHome(false);
            setBoard(msg.data as CanvasBoard);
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
      if (e.key === 'Escape') setPanel('');
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', escape);
    };
  }, [panel]);

  useLayoutEffect(() => {
    if (!api || !board || lastBoard.current === board) return;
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
    const elements = restoreElements(board.scene.elements, null, {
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
        captureUpdate: CaptureUpdateAction.NEVER,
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
  }, [api, board]);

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
            failedDraft.current = queued.current?.scene ?? local;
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
    if (!api || !board || readOnly || saving) return;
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
        const restored = restoreElements(saved.scene.elements, null, {
          repairBindings: true,
          refreshDimensions: true,
        });
        const viewBackgroundColor = saved.scene.appState?.viewBackgroundColor ?? '#ffffff';
        editorStamp.current = stamp(restored, viewBackgroundColor);
        api.addFiles(Object.values(saved.scene.files ?? {}));
        api.updateScene({
          elements: restored,
          appState: { viewBackgroundColor },
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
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
    if (!api || !board) return;
    setPanel('');
    try {
      const opts = {
        elements: api.getSceneElements(),
        files: api.getFiles(),
        appState: { ...api.getAppState(), exportBackground: true, exportWithDarkMode: theme === 'dark' },
      };
      const blob =
        kind === 'SVG'
          ? new Blob([(await exportToSvg(opts)).outerHTML], { type: 'image/svg+xml' })
          : await exportToBlob({ ...opts, mimeType: 'image/png' });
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

  function shareBoard(temporary: boolean) {
    if (!board) return;
    const prompt =
      '$[plugin:studio.excalidraw|Excalidraw] 请用 excalidraw_read 读取 boardRef="' +
      board.boardId +
      '"。编辑时请沿用该 boardRef 并传入最新 revision。我的要求是：';
    postHost(
      temporary
        ? { type: 'view:openTemporaryChat', autoSubmit: false, title: '画板协作', prompt }
        : { type: 'view:sendPrompt', submit: false, prompt },
    );
    setPanel('');
  }

  function download() {
    if (!api || !board) return;
    downloadScene(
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
      <div className="ex-board">
        {(error || hostError) && (
          <div role="alert" className="ex-feedback">
            {error || hostError}
          </div>
        )}
        <Gallery position={galleryPosition.current} invoke={invokeHost} open={openBoard} />
      </div>
    );

  if (loading && !board) {
    return <div className="ex-loading">正在打开画布…</div>;
  }

  if (!board) {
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

  const initialScene = board.playback
    ? { ...board.scene, elements: board.scene.elements.slice(0, board.playback.firstElement) }
    : board.scene;
  const activeBoardLabel = board.title || '未命名画板';

  return (
    <div className="ex-board" data-theme={theme} data-drawing={board.drawing}>
      <div className="ex-toolbar">
        <div className="ex-heading">
          <button
            className="ex-icon-btn"
            title="我的画板"
            aria-label="我的画板"
            disabled={locked}
            onClick={() => {
              setHome(true);
              setBoard(null);
              lastBoard.current = undefined;
              setEditorApi(undefined);
              setReadyApi(undefined);
              setPanel('');
              setError('');
            }}
          >
            <LayoutGrid size={16} />
          </button>
          {renaming ? (
            <input
              className="ex-board-rename"
              aria-label="画板名称"
              autoFocus
              maxLength={120}
              defaultValue={board.title}
              onBlur={() => setRenaming(false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setRenaming(false);
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget.value.trim()) {
                  void openBoard('renameBoard', {
                    boardId: board.boardId,
                    title: e.currentTarget.value.trim(),
                  });
                  setRenaming(false);
                }
              }}
            />
          ) : (
            <button
              className="ex-board-btn"
              title="重命名画板"
              disabled={locked}
              onClick={() => setRenaming(true)}
            >
              <span className="ex-board-label">{activeBoardLabel}</span>
              <Pencil size={12} />
            </button>
          )}
          <span className="ex-status" role="status">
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
            title="在聊天中引用画板"
            disabled={locked}
            onClick={() => show('chat')}
          >
            <MessageSquarePlus size={16} />
          </button>
          <button
            className="ex-icon-btn"
            aria-label="版本历史"
            title="版本历史"
            disabled={locked}
            onClick={() => show('history')}
          >
            <History size={16} />
          </button>
          <button
            className="ex-icon-btn"
            aria-label="画板外观"
            title="画板外观"
            disabled={locked}
            onClick={() => show('appearance')}
          >
            <Palette size={16} />
          </button>
          <button
            className="ex-icon-btn"
            aria-label="适应画布"
            title="适应画布"
            disabled={!api || !hasElements || board.drawing}
            onClick={() => api?.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.8 })}
          >
            <Maximize size={16} />
          </button>
          <button
            className="ex-icon-btn"
            aria-label="导入与导出"
            title="导入与导出"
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
            <div className="ex-flyout">
              {panel === 'chat' && (
                <>
                  <span>仅引用这块画板，确认发送后 AI 可读写。</span>
                  <button disabled={locked} onClick={() => shareBoard(false)}>
                    填入当前聊天（替换草稿）
                  </button>
                  <button disabled={locked} onClick={() => shareBoard(true)}>
                    新建临时聊天
                  </button>
                </>
              )}
              {panel === 'files' && (
                <>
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
                  <button
                    disabled={!api || board.drawing}
                    onClick={() => {
                      download();
                      setPanel('');
                    }}
                  >
                    导出 .excalidraw
                  </button>
                  {['PNG', 'SVG', '复制图片'].map((label) => (
                    <button
                      key={label}
                      disabled={!api || !hasElements || board.drawing}
                      onClick={() => void exportImage(label)}
                    >
                      {label}
                    </button>
                  ))}
                </>
              )}
              {panel === 'import' && (
                <>
                  <span>导入会替换当前内容，原画板会保留在版本历史中。</span>
                  <button
                    disabled={locked}
                    onClick={() => {
                      setPanel('');
                      fileInput.current?.click();
                    }}
                  >
                    选择文件并替换
                  </button>
                  <button onClick={() => setPanel('')}>取消</button>
                </>
              )}
              {panel === 'appearance' && (
                <>
                  {(['app', 'light', 'dark'] as const).map((mode, i) => (
                    <button key={mode} onClick={() => changeTheme(mode)}>
                      {['跟随应用', '浅色', '深色'][i]}
                      {mode === themePref && <Check />}
                    </button>
                  ))}
                  {['纯白', '暖纸', '石墨', '深空'].map((label, i) => (
                    <button
                      key={label}
                      onClick={() => {
                        changeTheme(i < 2 ? 'light' : 'dark');
                        api?.updateScene({
                          appState: { viewBackgroundColor: ['#ffffff', '#fff7e6', '#efefef', '#fff3df'][i] },
                        });
                      }}
                    >
                      <i style={{ background: ['white', '#fff7e6', '#222', '#10192a'][i] }} />
                      {label}
                    </button>
                  ))}
                  <button onClick={() => changeTheme(themePref, !grid)}>显示网格 {grid && <Check />}</button>
                </>
              )}
              {panel === 'history' && (
                <>
                  <span>AI 修改、导入或恢复前 · 最近 8 版</span>
                  {!board.versions?.length && <span>还没有历史版本</span>}
                  {board.versions?.map((version) => (
                    <button
                      key={version}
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
            <button
              disabled={saving}
              onClick={() => {
                download();
                failedDraft.current = undefined;
                setError('');
                setHome(true);
                setBoard(null);
                lastBoard.current = undefined;
                setEditorApi(undefined);
                setReadyApi(undefined);
                setPanel('');
              }}
            >
              导出草稿并返回列表
            </button>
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
