import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { describe, matchesTerm, termsFor } from './search.mjs';
import { imageInfo } from './image-info.mjs';
import { importTools } from './import-tools.mjs';
import { openLibrary } from './store.mjs';
import { withLocalMetrics } from './local-metrics.mjs';

const require = createRequire(import.meta.url);
function desktop() {
  const { BrowserWindow, dialog, clipboard, nativeImage, WebContentsView } = require('electron');
  return {
    async inspect(original) {
      // A detached, sandboxed decoder works even when the gallery is closed.
      // Only the validated, re-encoded data URL and our own function enter it.
      const view = new WebContentsView({webPreferences:{
        sandbox:true, contextIsolation:true, nodeIntegration:false, partition:'asset-library-decoder',
      }});
      const wc = view.webContents;
      const timer = setTimeout(() => { if (!wc.isDestroyed()) wc.close(); },20_000);
      try {
        const page = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; connect-src data:">';
        await wc.loadURL('data:text/html,'+encodeURIComponent(page));
        return await wc.executeJavaScript('fetch('+JSON.stringify(original)+').then(r=>r.blob()).then('+imageInfo.toString()+')');
      } catch {
        throw Error('无法生成预览，请检查图片格式和尺寸（最多 3200 万像素，最长边 16384）。');
      } finally {
        clearTimeout(timer);
        if (!wc.isDestroyed()) wc.close();
      }
    },
    async save(item, bytes) {
      const parent = BrowserWindow.getFocusedWindow();
      const extension = item.format.toLowerCase();
      const extensions = extension === 'jpg' ? ['jpg', 'jpeg'] : [extension];
      const options = {
        title: '导出原图', defaultPath: item.name + '.' + extension,
        filters: [{ name: item.format, extensions }],
      };
      const result = await (parent ? dialog.showSaveDialog(parent, options) : dialog.showSaveDialog(options));
      if (result.canceled || !result.filePath) return false;
      if (!extensions.includes(extname(result.filePath).slice(1).toLowerCase())) throw new Error('请保留原图的文件扩展名。');
      try { await writeFile(result.filePath, bytes); }
      catch { throw new Error('无法写入图片，请检查目标文件夹的写入权限。'); }
      return true;
    },
    copyImage(png) {
      const image = nativeImage.createFromDataURL(png);
      if (image.isEmpty()) throw new Error('无法复制，请导出原图。');
      clipboard.writeImage(image);
    },
    copyText(text) { clipboard.writeText(text); },
  };
}

function tools(store, save, notify, native) {
  const output = value => ({ output: [{ type: 'text', text: JSON.stringify(value) }] });
  return [{
    name: 'asset_library_search',
    description: 'Search reusable Weave images by ID or keywords (e.g. 数据库图标, SQL, 火箭, 背景图, 微缩工坊). Returns metadata, never file paths or image bytes. Use the ID for export.',
    replay: 'safe',
    parameters: {
      type: 'object', additionalProperties: false, required: [],
      properties: {
        query: { type: 'string', maxLength: 180 }, transparent: { type: 'boolean' },
        orientation: { type: 'string', enum: ['landscape','portrait','square'] },
        offset: { type: 'integer', minimum: 0 },
      },
    },
    async execute({ query = '', transparent, orientation, offset = 0 } = {}) {
      store.refreshExternal();
      const terms = termsFor(query);
      const matches = store.catalog().filter(a => {
        const direction = a.w === a.h ? 'square' : a.w > a.h ? 'landscape' : 'portrait';
        return (transparent === undefined || a.alpha === transparent) && (!orientation || direction === orientation)
          && terms.every(term => matchesTerm(a,term));
      });
      return output({ total: matches.length, nextOffset: matches.length > offset + 16 ? offset + 16 : null,
        items: matches.slice(offset, offset + 16).map(a => ({
          id:a.id,name:a.name,type:a.type,types:describe(a).types,purposes:describe(a).purposes,
          topic:a.topic,style:a.style,format:a.format,width:a.w,height:a.h,transparent:a.alpha,
        })) });
    },
  }, {
    name: 'asset_library_export',
    description: 'Export one original by ID only at the user’s request. The user must select and confirm the destination in a native Save dialog. No destination path is accepted or returned.',
    parameters: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string', maxLength: 128 } } },
    async execute({ id }) { return output({ id, saved: await save(id) }); },
  }, ...importTools(store,notify,original => native().inspect(original))];
}

export function activate({ dataDirectory }, native = desktop) {
  const store = openLibrary(dataDirectory);
  const listeners = new Set();
  let timer;
  function notify() {
    for (const refresh of listeners) {
      try { refresh(); } catch { /* The committed change survives a closed view. */ }
    }
  }
  const save = id => {
    store.refreshExternal();
    const item = store.requireAsset(id);
    return native().save(item, store.bytes(item));
  };
  function read(context) {
    store.refreshExternal();
    const state = store.state();
    if (context?.viewParams?.surface === 'control-center') {
      return { viewData: { heading: '最近浏览', items: state.recent.slice(0, 8).map(id => {
        const asset = store.requireAsset(id);
        return { id, title: asset.name, detail: asset.type + ' · ' + asset.format };
      }) } };
    }
    return { viewData: state };
  }
  function invoke(_context, method, params = {}) {
    if (store.refreshExternal()) notify();
    switch (method) {
      case 'pendingPreview': return 'data:image/webp;base64,'+store.preview(params.ref,false);
      case 'catalog': return store.catalog();
      case 'catalogPage': return store.catalogPage(params);
      case 'image': return store.image(params.id, params.thumb === true);
      case 'save': return save(params.id);
      case 'copy': {
        store.requireAsset(params.id);
        if (typeof params.png !== 'string' || !params.png.startsWith('data:image/png;base64,iVBORw0KGgo')) {
          throw new Error('无法复制图片。');
        }
        native().copyImage(params.png);
        return true;
      }
      case 'reference':
        native().copyText(store.requireAsset(params.id).id);
        return true;
    }
    const result = method === 'import' ? store.importImage(params) : store.change(method, params);
    notify();
    return { state: store.state(), ...result };
  }
  return withLocalMetrics(dataDirectory, {
    durableExtension: { name: 'studio.asset-library', tools: tools(store, save, notify, native) },
    dataSources: { 'asset-data': {
      read, invoke,
      invokeTimeoutMs: method => method === 'save' ? 180_000 : undefined,
      subscribe(context, publish) {
        const refresh = () => { if (!context.signal?.aborted) publish(read(context)); };
        listeners.add(refresh);
        refresh();
        if (!timer) {
          timer = setInterval(() => {
            try { if (store.refreshExternal() || store.expire()) notify(); } catch { /* Retry a transient lock. */ }
          },1500);
          timer.unref?.();
        }
        return () => {
          listeners.delete(refresh);
          if (!listeners.size) { clearInterval(timer); timer = undefined; }
        };
      },
    } },
    cleanup() { clearInterval(timer); listeners.clear(); store.close(); },
  });
}
