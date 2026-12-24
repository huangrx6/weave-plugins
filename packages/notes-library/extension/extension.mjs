import { projectSpaces } from './project-spaces.mjs';
import { withLocalMetrics } from './local-metrics.mjs';
import { randomUUID, createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { reviewWrite } from './write-history.mjs';
import { noteError, NotesError, openNotesStore, SECTIONS } from './notes-store.mjs';

const require = createRequire(import.meta.url);
const sections = SECTIONS.map(section => ({ id: section.id, name: section.name }));
const sectionFilter = { type: 'string', enum: sections.map(section => section.id) };
const relativePath = { type: 'string', description: 'File path relative to the selected Notes Library root.' };

// Reserve space for section and attachment metadata in the host's 16 MiB RPC.
// Clip only the navigation payload, never the underlying list used by search.
export function treeForView(tree) {
  let remaining = 15 * 1024 * 1024;
  for (const [index, entry] of tree.entries.entries()) {
    remaining -= Buffer.byteLength(JSON.stringify(entry)) + 1;
    if (remaining < 0) return { ...tree, entries: tree.entries.slice(0, index), partial: true };
  }
  return tree;
}

function desktop() {
  const { BrowserWindow, clipboard, dialog, shell } = require('electron');
  return {
    reviewWrite(change) {
      const parent = BrowserWindow.getFocusedWindow();
      return reviewWrite(options => parent && !parent.isDestroyed()
        ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options), change);
    },
    async reviewProjects(roots) {
      const parent = BrowserWindow.getFocusedWindow();
      const options = {
        type: 'question', message: '确认修改以下项目中的 AGENTS.md？',
        detail: roots.map(root => path.join(root, 'AGENTS.md')).join('\n'),
        buttons: ['确认写入', '取消'], defaultId: 1, cancelId: 1,
      };
      const result = await (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options));
      return result.response === 0;
    },
    async chooseDirectory(title = '选择笔记目录', defaultPath) {
      const parent = BrowserWindow.getFocusedWindow();
      const options = { title, defaultPath, properties: ['openDirectory', 'createDirectory'] };
      const result = await (parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options));
      return result.canceled ? null : result.filePaths[0];
    },
    trashItem: file => shell.trashItem(file),
    openPath: file => shell.openPath(file),
    showItemInFolder: file => shell.showItemInFolder(file),
    writeClipboard: text => clipboard.writeText(String(text ?? '')),
    openExternal: url => shell.openExternal(url),
    async saveFile({ title, defaultPath, filters }) {
      const parent = BrowserWindow.getFocusedWindow();
      const options = { title, defaultPath, filters };
      const res = await (parent ? dialog.showSaveDialog(parent, options) : dialog.showSaveDialog(options));
      return res.canceled ? null : res.filePath;
    },
    async printHtmlToPdf(html, { pageSize = 'A4', landscape = false } = {}) {
      const tmpFile = path.join(os.tmpdir(), `pi-notes-export-${randomUUID()}.html`);
      await fs.writeFile(tmpFile, html, 'utf8');
      const win = new BrowserWindow({
        show: false,
        width: 1024,
        height: 1400,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          javascript: false,
        },
      });
      try {
        await win.loadFile(tmpFile);
        const pdfBytes = await win.webContents.printToPDF({
          printBackground: true,
          pageSize,
          landscape: Boolean(landscape),
          margins: { top: 0.55, bottom: 0.55, left: 0.55, right: 0.55 },
        });
        return pdfBytes;
      } finally {
        if (!win.isDestroyed()) win.destroy();
        await fs.rm(tmpFile, { force: true }).catch(() => {});
      }
    },
  };
}

function result(value) {
  return { output: [{ type: 'text', text: JSON.stringify(value) }] };
}

function notesTools(store, announce, native, projects) {
  function tool(name, description, properties, required, run, replay) {
    return {
      name, description, ...(replay && { replay }),
      parameters: { type: 'object', additionalProperties: false, properties, required },
      async execute(args, _context, options) {
        try { return result(await run(args, options?.abortSignal)); }
        catch (error) { throw noteError(error); }
      },
    };
  }
  const cursor = { type: 'integer', minimum: 0, description: 'Use the previous nextOffset for the same request.' };
  return [
    tool('notes_library_projects', 'List linked projects in the selected Notes Library. Pass one project id for its homepage, source entries and last local maintenance check. For paged changes, pass id, repo (change id), checked (status.checked) and offset (nextOffset). No source contents are read.',
      { id: { type: 'string', minLength: 1, maxLength: 64 }, repo: { type: 'string', maxLength: 64 },
        checked: { type: 'integer', minimum: 0 }, offset: cursor }, [], (args = {}) => projects.catalog(args.id, args), 'safe'),
    tool('notes_library_list', 'List the configured Notes Library and the actual names of its PARA sections. Follow nextOffset until null. A partial final page means some entries could not be scanned.',
      { offset: cursor }, [], async ({ offset = 0 } = {}) => {
        if (!Number.isSafeInteger(offset) || offset < 0) throw new NotesError('目录读取范围无效。');
        const { sections, entries, partial } = await store.tree();
        const root = entries.filter(entry => !entry.parent);
        const nextOffset = offset + 100 < root.length ? offset + 100 : null;
        return { ...store.state(), sections, rootEntries: root.slice(offset, offset + 100), nextOffset,
          partial: partial || nextOffset !== null, incomplete: partial };
      }, 'safe'),
    tool('notes_library_search', 'Search titles and full text in the single configured Notes Library. Optionally scope to a library-relative folder or PARA section. Follow nextOffset until null, keeping query and section unchanged. Check incomplete on every page.',
      { query: { type: 'string', minLength: 1, maxLength: 160 }, section: sectionFilter, folder: relativePath, offset: cursor }, ['query'],
      ({ query, section, folder, offset }, signal) => store.search(query, { section, folder, offset, signal }), 'safe'),
    tool('notes_library_read', 'Read a Markdown or HTML file and the revision required to update it. Only paths relative to the selected Notes Library are accepted.',
      { path: relativePath, offset: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 80_000 } },
      ['path'], async ({ path, offset = 0, limit = 80_000 }) => {
        if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 80_000) {
          throw new NotesError('笔记读取范围无效。');
        }
        const note = await store.read(path);
        const end = offset + limit;
        return { ...note, text: note.text.slice(offset, end), nextOffset: end < note.text.length ? end : null };
      }, 'safe'),
    tool('notes_library_write', 'Create or replace a Markdown or HTML note in the selected Notes Library when the user authorizes the write. Use null revision only for a new file. For an existing file, read its current complete content and pass the returned revision. The user reviews changes before writing. Never retry a cancellation. A conflict preserves the current file and requires a fresh read.',
      { path: relativePath, text: { type: 'string', maxLength: 2_097_152 }, revision: { type: ['string', 'null'] } },
      ['path', 'text', 'revision'], async (args, signal) => {
        const saved = await store.writeWithReview(args, change => native().reviewWrite(change), signal);
        if (!saved.unchanged) announce();
        return saved;
      }),
  ];
}

export async function activate({ dataDirectory }, native = desktop) {
  const store = await openNotesStore(dataDirectory);
  const projects = projectSpaces(store, dataDirectory, native, announce);
  const spec = await readFile(new URL('./notes-spec.md', import.meta.url), 'utf8');
  const subscribers = new Set();
  let revision = 0;
  let watcher;
  let debounce;
  let poll;
  let choosing = false;
  let maintenance;
  const checkProjects = () => projects.tick().catch(() => { /* Retry on demand in the project panel. */ });
  function read(context) {
    const { library } = store.state();
    const view = store.readView();
    const recent = [...new Set([view.lastPath, ...view.tabs].filter(Boolean))];
    const idFor = file => createHash('sha256').update(JSON.stringify([library?.id, file])).digest('hex');
    if (context?.viewParams?.surface === 'control-center') {
      return { viewData: { heading: '已打开的笔记', summary: library?.name || '打开知识库，选择笔记文件夹',
        items: library ? recent.slice(0, 8).map(file => ({ id: idFor(file), title: path.basename(file) })) : [] } };
    }
    return { viewData: { library, appearance: store.viewAppearance(),
      view: { ...view, launchPaths: Object.fromEntries(recent.map(file => [idFor(file), file])) }, sections, revision } };
  }

  function publish() {
    for (const refresh of subscribers) {
      try { refresh(); } catch { /* The visible view can reconnect independently. */ }
    }
  }
  function announce() {
    revision++;
    publish();
  }
  function stopWatch() {
    watcher?.close();
    clearTimeout(debounce);
    clearInterval(poll);
    watcher = debounce = poll = undefined;
  }
  function startWatch() {
    stopWatch();
    if (!subscribers.size || !store.state().library) return;
    const fallback = () => {
      stopWatch();
      poll = setInterval(() => { store.invalidate(); announce(); }, 3_500);
      poll.unref?.();
    };
    try {
      watcher = store.watchLibrary(() => {
        clearTimeout(debounce);
        debounce = setTimeout(announce, 150);
      }, fallback);
    } catch {
      fallback();
    }
  }

  async function invoke(context, method, params = {}) {
    try {
      context.signal?.throwIfAborted();
      const { library, path, query, section } = params || {};
      if (method.startsWith('project')) return await projects.invoke(context, method, params);
      let changed;
      switch (method) {
        case 'chooseDirectory': {
          if (choosing) return null;
          choosing = true;
          try {
            const directory = await native().chooseDirectory();
            if (!directory) return null;
            context.signal?.throwIfAborted();
            changed = await store.bind(directory);
            projects.clear();
            startWatch();
          } finally { choosing = false; }
          break;
        }
        case 'writeActivity': return store.writeActivity(library);
        case 'undoWrite': changed = await store.undoWrite(params, target => native().trashItem(target)); break;
        case 'tree': return treeForView(await store.tree(library));
        case 'setAppearance': {
          const settings = await store.setAppearance(params ?? {});
          publish();
          return settings;
        }
        case 'setView': {
          const result = await store.setView(params);
          publish();
          return result;
        }
        case 'read': return await store.read(path, library);
        case 'readAttachment': return await store.readAttachment({ path, library });
        case 'saveAttachment': changed = await store.saveAttachment(params); break;
        case 'readDraft': return await store.readDraft(params);
        case 'writeDraft': return await store.writeDraft(params);
        case 'search': return await store.search(query, { library, section, folder: params.folder, offset: params.offset, signal: context.signal });
        case 'backlinks': return await store.backlinks(path, { library, signal: context.signal });
        case 'asset': return await store.asset(params);
        case 'assetInfo': return await store.assetInfo(params);
        case 'exportPdf': {
          const html = typeof params.html === 'string' ? params.html : '';
          if (!html || Buffer.byteLength(html, 'utf8') > 15 * 1024 * 1024) throw new NotesError('导出内容为空或过大。');
          const stem = String(params.title || 'note').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'note';
          const target = await native().saveFile({
            title: '导出为 PDF',
            defaultPath: `${stem}.pdf`,
            filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
          });
          if (!target) return { saved: false, canceled: true };
          const pdfBytes = await native().printHtmlToPdf(html, {
            pageSize: params.pageSize === 'Letter' ? 'Letter' : 'A4',
            landscape: Boolean(params.landscape),
          });
          await fs.writeFile(target, pdfBytes);
          return { saved: true, filePath: target };
        }
        case 'exportHtml': {
          const html = typeof params.html === 'string' ? params.html : '';
          if (!html || Buffer.byteLength(html, 'utf8') > 15 * 1024 * 1024) throw new NotesError('导出内容为空或过大。');
          const stem = String(params.title || 'note').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'note';
          const target = await native().saveFile({
            title: '导出为 HTML',
            defaultPath: `${stem}.html`,
            filters: [{ name: 'HTML 网页', extensions: ['html'] }],
          });
          if (!target) return { saved: false, canceled: true };
          await fs.writeFile(target, html, 'utf8');
          return { saved: true, filePath: target };
        }
        case 'openFile': return await store.openFile(params, target => native().openPath(target));
        case 'revealFile': return await store.revealFile(params, target => native().showItemInFolder(target));
        case 'copyFullPath': return await store.copyFullPath(params, text => native().writeClipboard(text));
        case 'writeClipboard': {
          if (typeof params?.text !== 'string' || Buffer.byteLength(params.text, 'utf8') > 4 * 1024 * 1024) {
            throw new NotesError('剪贴板内容无效或过大。');
          }
          native().writeClipboard(params.text);
          return { copied: true };
        }
        case 'openLink': {
          let url;
          try { url = new URL(params.url); } catch { throw new NotesError('链接无效。'); }
          if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
            throw new NotesError('请选择普通的网页链接。');
          }
          await native().openExternal(url.href);
          return true;
        }
        case 'save': changed = await store.save(params); break;
        case 'create': changed = await store.create(params); break;
        case 'move': changed = await store.move(params); break;
        case 'moveMany': changed = await store.moveMany(params); break;
        case 'duplicate': changed = await store.duplicate(params); break;
        case 'uploadAsset': changed = await store.uploadAsset(params); break;
        case 'trash': changed = await store.trash(params, target => native().trashItem(target)); break;
        case 'initialize': changed = await store.initialize(params, spec); break;
        default: throw new NotesError('知识库操作无效。');
      }
      if (method === 'move' || method === 'moveMany') {
        await projects.moved(library || store.state().library.id, changed.moved ?? [{ source: path, destination: changed.path }]);
      }
      if (changed?.status !== 'conflict') announce();
      return changed;
    } catch (error) {
      throw noteError(error);
    }
  }

  return withLocalMetrics(dataDirectory, {
    durableExtension: { name: 'studio.notes-library', tools: notesTools(store, announce, native, projects) },
    dataSources: {
      'library-data': {
        read,
        invokeTimeoutMs: method => ['projectChoose', 'projectApply', 'chooseDirectory'].includes(method) ? 180_000 : undefined,
        subscribe(context, publish) {
          const refresh = () => { if (!context.signal?.aborted) publish(read(context)); };
          subscribers.add(refresh);
          if (subscribers.size === 1) {
            startWatch();
            void checkProjects();
            maintenance = setInterval(checkProjects, 300_000);
            maintenance.unref?.();
          }
          refresh();
          return () => {
            subscribers.delete(refresh);
            if (!subscribers.size) { stopWatch(); clearInterval(maintenance); }
          };
        },
        invoke,
      },
    },
    cleanup() {
      subscribers.clear();
      clearInterval(maintenance);
      projects.clear();
      stopWatch();
      store.close();
    },
  });
}
