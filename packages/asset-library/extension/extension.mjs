import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { openLibrary } from './store.mjs';
import { withLocalMetrics } from './local-metrics.mjs';

const require = createRequire(import.meta.url);
function desktop() {
  const { BrowserWindow, dialog, clipboard, nativeImage } = require('electron');
  return {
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

function tools(store, save) {
  const output = value => ({ output: [{ type: 'text', text: JSON.stringify(value) }] });
  return [{
    name: 'asset_library_search',
    description: 'Search reusable Weave images by ID or keywords (e.g. 火箭, 背景图, 微缩工坊). Returns metadata, never file paths or image bytes. Use the ID for export.',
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
      const terms = query.trim().toLowerCase().split(/\s+/);
      const matches = store.catalog().filter(a => {
        const direction = a.w === a.h ? 'square' : a.w > a.h ? 'landscape' : 'portrait';
        const text = [a.id,a.name,a.type,a.topic,a.style,a.format,a.source,a.file,a.family].join(' ').toLowerCase();
        return (transparent === undefined || a.alpha === transparent) && (!orientation || direction === orientation)
          && terms.every(term => text.includes(term));
      });
      return output({ total: matches.length, nextOffset: matches.length > offset + 16 ? offset + 16 : null,
        items: matches.slice(offset, offset + 16).map(({ id,name,type,topic,style,format,w,h,alpha }) =>
          ({ id,name,type,topic,style,format,width:w,height:h,transparent:alpha })) });
    },
  }, {
    name: 'asset_library_export',
    description: 'Export one original by ID only at the user’s request. The user must select and confirm the destination in a native Save dialog. No destination path is accepted or returned.',
    parameters: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string', maxLength: 128 } } },
    async execute({ id }) { return output({ id, saved: await save(id) }); },
  }];
}

export function activate({ dataDirectory }, native = desktop) {
  const store = openLibrary(dataDirectory);
  const listeners = new Set();
  const save = id => {
    const item = store.requireAsset(id);
    return native().save(item, store.bytes(item));
  };
  function read(context) {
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
    switch (method) {
      case 'catalog': return store.catalog();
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
    for (const notify of listeners) notify();
    return { state: store.state(), ...result };
  }
  return withLocalMetrics(dataDirectory, {
    durableExtension: { name: 'studio.asset-library', tools: tools(store, save) },
    dataSources: { 'asset-data': {
      read, invoke,
      invokeTimeoutMs: method => method === 'save' ? 180_000 : undefined,
      subscribe(context, publish) {
        const refresh = () => { if (!context.signal?.aborted) publish(read(context)); };
        listeners.add(refresh);
        refresh();
        return () => listeners.delete(refresh);
      },
    } },
    cleanup() { listeners.clear(); store.close(); },
  });
}
