import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activate } from '../packages/asset-library/extension/extension.mjs';
import { families, filterAssets } from '../src/asset-library-ui/model.ts';
import { mosaic } from '../src/asset-library-ui/layout.ts';

const root = new URL('../packages/asset-library/extension/', import.meta.url);
const catalog = JSON.parse(readFileSync(new URL('catalog.json',root)));
const image = (path,format) => 'data:image/'+format+';base64,'+readFileSync(new URL(path,root)).toString('base64');
const local = {
  name:'打印机', type:'图标', topic:'工具', style:'微缩工坊', file:'printer.png',
  w:128, h:129, alpha:true, original:image('../assets/icon.png','png'), thumb:image('../assets/artwork.webp','webp'),
};

function setup(t) {
  const dataDirectory = mkdtempSync(join(tmpdir(),'weave-gallery-'));
  const writes = [];
  let runtime;
  const start = () => {
    runtime?.cleanup();
    runtime = activate({dataDirectory}, () => ({
      save(item,bytes) { writes.push({id:item.id,bytes}); return true; },
      copyText(text) { writes.push(text); },
    }));
    const data = runtime.dataSources['asset-data'];
    return {
      invoke: (method,params) => data.invoke({},method,params), state: () => data.read({}).viewData,
      center: () => data.read({viewParams:{surface:'control-center'}}).viewData,
      tool: async (name,params) => JSON.parse((await runtime.durableExtension.tools.find(t => t.name === 'asset_library_'+name)
        .execute(params)).output[0].text),
      data, writes,
    };
  };
  t.after(() => { runtime?.cleanup(); rmSync(dataDirectory,{recursive:true,force:true}); });
  return start;
}

test('every bundled original is unique, indexed and intact', () => {
  assert.equal(catalog.length,363);
  assert.equal(new Set(catalog.map(a => a.id)).size,catalog.length);
  assert.equal(new Set(catalog.map(a => a.sha256)).size,catalog.length);
  for (const a of catalog) {
    assert.match(a.id,/^[a-z0-9-]+$/i);
    const data = readFileSync(new URL('ui/media/'+a.id+'.'+a.format.toLowerCase(),root));
    assert.equal(data.length,a.size);
    assert.equal(createHash('sha256').update(data).digest('hex'),a.sha256);
  }
  const portraits = filterAssets(catalog,'',{ratio:'竖向',alpha:'不透明',format:'JPG'},'default');
  assert.ok(portraits.length && portraits.every(a => a.h > a.w && !a.alpha));
  assert.equal(filterAssets(catalog,'火箭 彩绘',{alpha:'透明'},'default')[0].id,'host-rocket');
  assert.ok(filterAssets(catalog,'透明',{},'default').every(item => item.alpha));
  const groups = families([...catalog,{...local,id:'first'},{...local,id:'second'}]);
  assert.deepEqual(groups.get('rocket').map(a => a.id),['rocket','host-rocket']);
  assert.equal(groups.get('first').length,2);
  assert.equal(groups.get('first'),groups.get('second'));
});

test('justified layouts keep every image in bounds without collisions', () => {
  for (const [w,h,n] of [[320,480,6],[840,420,10],[1170,550,30],[800,500,3],[300,228,1],[1650,900,70]]) {
    for (const intro of n === 10 ? [true,false] : [false]) {
      const boxes = mosaic(catalog.slice(0,n),w,h,n,intro);
      assert.equal(boxes.length,n);
      for (const [i,a] of boxes.entries()) {
        assert.ok(a.left >= 0 && a.top >= 0 && a.width > 0 && a.height > 0 && a.left+a.width <= w+.01 && a.top+a.height <= h+.01);
        for (const b of boxes.slice(i+1)) assert.ok(a.left+a.width <= b.left || b.left+b.width <= a.left ||
          a.top+a.height <= b.top || b.top+b.height <= a.top);
      }
    }
  }
});

test('imports, linked variants, favorites and display choices survive restart and removal is scoped', t => {
  const start = setup(t);
  const first = start();
  const events = [];
  const unsubscribe = first.data.subscribe({},value => events.push(value.viewData));
  const {id} = first.invoke('import',{...local,variantOf:'rocket'});
  assert.ok(first.invoke('import',local).duplicate);
  assert.ok(first.invoke('import',{...local,original:image('ui/media/rocket.webp','webp')}).duplicate);
  first.invoke('favorite',{id,active:true});
  first.invoke('visit',{id});
  first.invoke('visit',{id});
  first.invoke('edit',{...local,id,name:'星际打印机'});
  const prefs = {view:'grid',zoom:3,collapsed:true,paper:'checker',sort:'size'};
  first.invoke('preferences',prefs);
  assert.ok(events.length > 4);
  unsubscribe();
  assert.deepEqual(first.center().items,[{id,title:'星际打印机',detail:'图标 · PNG'}]);
  const second = start();
  assert.deepEqual(second.state().favorites,[id]);
  assert.deepEqual(second.state().recent,[id]);
  assert.deepEqual(second.state().prefs,prefs);
  assert.equal(second.invoke('image',{id}),local.original);
  assert.equal(second.invoke('image',{id,thumb:true}),local.thumb);
  assert.equal(families(second.invoke('catalog')).get('rocket').length,3);
  second.invoke('remove',{id});
  assert.deepEqual(second.state().favorites,[]);
  assert.deepEqual(second.center().items,[]);
  assert.throws(() => second.invoke('image',{id}),/不存在/);
  assert.throws(() => second.invoke('remove',{id:'rocket'}),/只读/);
  assert.throws(() => second.invoke('import',{...local,file:'../outside.png'}),/路径/);
  assert.throws(() => second.invoke('import',{...local,original:'data:image/png;base64,YWJj'}),/格式/);
  assert.throws(() => second.invoke('save',{id:'../../outside'}),/不存在/);
  assert.throws(() => second.invoke('copy',{id:'rocket',png:'not-an-image'}),/无法复制/);
});

test('agent searches return bounded metadata, export only sends the selected original to the native dialog', async t => {
  const { tool,writes,invoke } = setup(t)();
  const page = await tool('search',{});
  assert.equal(page.items.length,16);
  assert.equal(page.nextOffset,16);
  assert.equal(page.total,catalog.length);
  assert.doesNotMatch(JSON.stringify(page),/base64|sha256|media\/|source|file/);
  const {items} = await tool('search',{query:'火箭',transparent:true});
  assert.equal(items[0].id,'rocket');
  assert.deepEqual(await tool('export',{id:'rocket'}),{id:'rocket',saved:true});
  assert.deepEqual(writes[0].bytes,readFileSync(new URL('ui/media/rocket.webp',root)));
  invoke('reference',{id:'rocket'});
  assert.equal(writes[1],'rocket');
  await assert.rejects(tool('export',{id:'unknown'}),/不存在/);
});
