import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { review, suggestName, vocabulary, example } from '../packages/asset-library/extension/intake.mjs';
import { activate } from '../packages/asset-library/extension/extension.mjs';
import { needsPreview, describe } from '../packages/asset-library/extension/search.mjs';
import { categorize, families, filterAssets, within } from '../src/asset-library-ui/model.ts';
import { mosaic } from '../src/asset-library-ui/layout.ts';

const root = new URL('../packages/asset-library/extension/', import.meta.url);
const catalog = JSON.parse(readFileSync(new URL('catalog.json',root)));
const image = (path,format) => 'data:image/'+format+';base64,'+readFileSync(new URL(path,root)).toString('base64');
const local = {
  name:'打印机', type:'图标', topic:'工具', style:'微缩工坊',purpose:'设备与硬件',confirmTerms:['系列「工具」'], file:'printer.png',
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
      inspect(original) {
        assert.equal(original,local.original);
        return {w:local.w,h:local.h,alpha:local.alpha,thumb:local.thumb};
      },
    }));
    const data = runtime.dataSources['asset-data'];
    return {
      invoke: (method,params) => data.invoke({},method,params), state: () => data.read({}).viewData,
      center: () => data.read({viewParams:{surface:'control-center'}}).viewData,
      tool: async (name,params,api) => JSON.parse((await runtime.durableExtension.tools.find(t => t.name === 'asset_library_'+name)
        .execute(params,api)).output[0].text),
      data, writes, dataDirectory, runtime,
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

test('search matches roles, aliases and multiple paths without duplicating originals', async t => {
  const { tool } = setup(t)();
  const database = catalog.find(a => a.id === 'host-database');
  const types = categorize(catalog);
  for (const query of ['数据库','数据库图标','DB','SQL','mysql','database icon','图标 数据库','开发与运维 db']) {
    assert.deepEqual(filterAssets(catalog,query,{},'default'),[database]);
    const result = await tool('search',{query});
    assert.deepEqual(result.items.map(a => a.id),['host-database']);
    assert.deepEqual(result.items[0].types,['插画','图标']);
  }
  for (const type of ['插画','图标']) {
    assert.equal(types.get(type).items.filter(a => a.id === database.id).length,1);
    for (const purpose of ['数据与存储','开发与运维']) {
      const scope = {type,purpose,style:'彩绘手记'};
      assert.ok(within(types,scope).includes(database));
      assert.ok(within(categorize(catalog,true),scope,true).includes(database));
    }
  }
  assert.equal(filterAssets(catalog,'',{topic:'远程主机'},'default').length,15);
  assert.ok(filterAssets(catalog,'',{purpose:'数据与存储'},'default').includes(database));
  assert.ok(catalog.every(a => describe(a).purposes.length));
});

test('catalog updates include edits and deletions and only add new terms after confirmation', async t => {
  const {invoke,tool} = setup(t)();
  const original = invoke('catalogPage');
  assert.equal(original.rows.length,363);
  assert.equal(original.next,null);
  assert.throws(() => invoke('catalogPage',{offset:-1}),/目录位置/);
  const {id} = invoke('import',local);
  const patch = invoke('catalogPage',{since:original.revision});
  assert.equal(patch.changes.length,1);
  assert.deepEqual(describe(patch.changes[0].item).purposes,['设备与硬件']);
  const tagged = {...local,id,purpose:'打印、设备与硬件、打印',keywords:'墨盒,inkjet'};
  assert.throws(() => invoke('edit',tagged),/确认新增用途/);
  tagged.confirmTerms = ['用途「打印」'];
  invoke('edit',tagged);
  assert.deepEqual((await tool('search',{query:'inkjet'})).items[0].purposes,['打印','设备与硬件']);
  assert.throws(() => invoke('edit',{...tagged,keywords:'k'.repeat(161)}),/160/);
  invoke('remove',{id});
  const delta = invoke('catalogPage',{since:patch.revision});
  assert.equal(delta.changes[0].item.keywords,'墨盒、inkjet');
  assert.equal(delta.changes[1].id,id);
  assert.equal(delta.changes[1].item,null);
  assert.deepEqual(invoke('catalogPage',{since:delta.revision}).changes,[]);
});

test('large bundled previews are small WebP files and are separate from originals', () => {
  const selected = catalog.filter(needsPreview);
  let bytes = 0;
  for (const a of selected) {
    const file = readFileSync(new URL('ui/thumbs/'+a.id+'.webp',root));
    assert.equal(file.subarray(8,12).toString(),'WEBP');
    assert.ok(file.length < a.size);
    bytes += file.length;
  }
  assert.ok(selected.length >= 16);
  assert.ok(bytes < selected.reduce((n,a) => n+a.size,0)/10);
});

test('shared intake uses stable names and existing vocabulary, including aliases and multi-value deduplication', t => {
  const terms = vocabulary(catalog);
  assert.equal(suggestName('数据库_v3_512x512.PNG'),'数据库');
  assert.equal(suggestName('IMG_1290.png'),'');
  assert.deepEqual(review({...example,type:'Icon',purpose:'数据库，数据存储;开发',keywords:'database, Db、db，SQL'},terms),
    {fields:{...example,keywords:'database、Db、SQL'},additions:[]});
  for (const name of ['IMG_20260930','image-123','未命名','数据库-v3','数据库.png','../database']) {
    assert.throws(() => review({...example,name},terms));
  }
  assert.throws(() => review({...example,purpose:'一、二、三、四'},terms),/3/);
  assert.throws(() => review({...example,keywords:'a,b,c,d,e,f,g,h,i'},terms),/8/);
  const {invoke} = setup(t)();
  assert.throws(() => invoke('import',{...local,name:'image_21'}),/主体/);
  assert.throws(() => invoke('import',{...local,style:'新画法',confirmTerms:['风格「其他」']}),/新画法/);
  assert.throws(() => invoke('import',{...local,purpose:''}),/场景/);
  assert.equal(invoke('catalog').length,363);
});

test('authorized imports use one-shot byte grants, keep previews opt-in and work across activations', async t => {
  const ui = setup(t)();
  const agent = activate({dataDirectory:ui.dataDirectory},() => ({}));
  t.after(() => agent.cleanup());
  const call = async (name,params) => agent.durableExtension.tools.find(x => x.name === 'asset_library_'+name).execute(params);
  const json = async (name,params) => JSON.parse((await call(name,params)).output[0].text);
  assert.ok((await json('rules')).vocabulary.purpose.includes('数据与存储'));
  assert.deepEqual((await json('authorized')).images,[]);
  const {ref} = ui.invoke('authorize',local);
  assert.ok(ref);
  assert.ok(ui.invoke('authorize',local).duplicate);
  assert.equal(ui.invoke('catalog').length,363);
  assert.doesNotMatch(JSON.stringify(await json('authorized')),/base64|original|sha256|local-|dataDirectory/);
  await assert.rejects(call('authorized',{ref}),/没有查看/);
  const request = {...example,ref,variantOf:'host-database'};
  await assert.rejects(json('import',{...request,ref:'untrusted'}),/未授权/);
  for (const key of ['path','file','original','url','confirmTerms','allowPreview','id']) {
    await assert.rejects(json('import',{...request,[key]:'arbitrary'}),/仅接受/);
  }
  assert.equal((await json('import',{...request,dryRun:true})).status,'preview');
  assert.equal(ui.invoke('catalog').length,363);
  const result = await json('import',request);
  assert.equal(result.status,'imported');
  assert.equal(ui.state().pending.length,0);
  assert.equal(ui.invoke('image',{id:result.id}),local.original);
  assert.equal(ui.invoke('catalog').at(-1).intake,'AI 入库');
  assert.equal(families(ui.invoke('catalog')).get('host-database').length,2);
  await assert.rejects(json('import',request),/已处理/);
  assert.ok(ui.invoke('authorize',local).duplicate);
  assert.equal(ui.invoke('catalog').length,364);
});

test('new names in each taxonomy stay pending until reviewed, even after restart or a second agent call', async t => {
  const start = setup(t);
  const ui = start();
  const {ref} = ui.invoke('authorize',{...local,allowPreview:true});
  const preview = await ui.runtime.durableExtension.tools.find(x => x.name === 'asset_library_authorized').execute({ref});
  assert.equal(preview.output[1].type,'image');
  assert.equal(preview.output[1].data,local.thumb.split(',')[1]);
  const fields = {...example,type:'地图',purpose:'地理标注',style:'等高线',topic:'亚洲'};
  const staged = await ui.tool('import',{...fields,ref});
  assert.equal(staged.status,'needs_confirmation');
  assert.equal(staged.additions.length,4);
  assert.equal(ui.invoke('catalog').length,363);
  assert.ok(!(await ui.tool('rules')).vocabulary.type.includes(fields.type));
  assert.equal((await ui.tool('import',{...example,ref})).status,'needs_confirmation');
  assert.equal(ui.state().pending[0].proposal.type,fields.type);
  await assert.rejects(ui.tool('authorized',{ref}),/没有查看/);
  const reopen = start();
  assert.throws(() => reopen.invoke('confirmImport',{ref,...fields}),/确认新增/);
  assert.equal(reopen.state().pending.length,1);
  const result = reopen.invoke('confirmImport',{ref,...fields,confirmTerms:staged.additions});
  assert.equal(result.status,'imported');
  assert.equal(reopen.state().pending.length,0);
  assert.ok((await reopen.tool('rules')).vocabulary.type.includes(fields.type));
  assert.equal(reopen.invoke('catalog').length,364);
});

test('revoking, expiring or manually importing an image invalidates the authorization',async t => {
  const ui = setup(t)();
  const first = ui.invoke('authorize',local);
  ui.invoke('revoke',{ref:first.ref});
  await assert.rejects(ui.tool('import',{...example,ref:first.ref}),/未授权/);
  const second = ui.invoke('authorize',local);
  assert.notEqual(first.ref,second.ref);
  const db = new DatabaseSync(join(ui.dataDirectory,'assets.sqlite'));
  try { db.exec('UPDATE pending_images SET expires=0'); } finally { db.close(); }
  await assert.rejects(ui.tool('import',{...example,ref:second.ref}),/过期/);
  assert.equal(ui.state().pending.length,0);
  const third = ui.invoke('authorize',local);
  ui.invoke('import',local);
  assert.equal(ui.state().pending.length,0);
  await assert.rejects(ui.tool('import',{...example,ref:third.ref}),/已处理/);
});

test('version 1 databases preserve existing fields, bytes and favorites during the pending image migration',t => {
  const start = setup(t);
  const ui = start();
  const {id} = ui.invoke('import',local);
  ui.invoke('favorite',{id, active:true});
  const db = new DatabaseSync(join(ui.dataDirectory,'assets.sqlite'));
  try {
    db.exec("DROP TABLE pending_images; PRAGMA user_version=1; UPDATE imports SET metadata=json_remove(metadata,'$.purpose','$.keywords');");
  } finally { db.close(); }
  const next = start();
  assert.deepEqual(next.state().favorites,[id]);
  assert.deepEqual(next.state().pending,[]);
  assert.deepEqual(describe(next.invoke('catalog').at(-1)).purposes,['工具']);
  assert.equal(next.invoke('image',{id}),local.original);
});

const pngBlock = {type:'image',mimeType:'image/png',data:local.original.split(',')[1]};
function generation(id,overrides={}) {
  return {id,conversationId:7,kind:'pi.tool-result',model:[{
    role:'toolResult',toolName:'generate_image',timestamp:1000+id,content:[pngBlock],isError:false,...overrides,
  }]};
}

function conversation(entries,conversationId=7) {
  return {conversationId,commit:fn=>fn({
    async scanEntries(query,limit) {
      assert.equal(query.conversationId,conversationId);
      assert.equal(query.order,'descending');
      const matches=entries.filter(e=>e.id >= (query.minEntryId ?? 0) && e.id <= (query.maxEntryId ?? Infinity))
        .sort((a,b)=>b.id-a.id);
      return {items:matches.slice(0,limit),next:matches.length>limit ? {} : undefined};
    },
  })};
}

test('generated refs select the exact image, survive paging, and import without a grant or gallery',async t=>{
  const ui = setup(t)();
  const webp = {type:'image',mimeType:'image/webp',data:local.thumb.split(',')[1]};
  const api = conversation([generation(1),...Array.from({length:11},(_,i)=>generation(i+2,{toolName:'read'})),
    generation(13,{toolName:'mcp__draw__text_to_image',details:{tool:'text_to_image'},
      content:[{type:'text',text:'local file ignored'},webp,pngBlock]})]);
  const page = await ui.tool('generated',{},api);
  assert.deepEqual(page.images.map(i=>i.index),[1,2]);
  assert.doesNotMatch(JSON.stringify(page),/base64|data"|file ignored|png;base/);
  assert.equal((await ui.tool('generated',{before:page.nextBefore},api)).images.length,1);
  const save = ref => ui.tool('import',{...example,ref},api);
  assert.equal((await save(page.images[0].ref)).status,'duplicate');
  const ref = page.images[1].ref;
  assert.equal((await ui.tool('import',{...example,ref,dryRun:true},api)).status,'preview');
  assert.equal(ui.invoke('catalog').length,363);
  const results=await Promise.all([save(ref),save(ref)]);
  assert.deepEqual(results.map(r=>r.status).sort(),['duplicate','imported']);
  assert.equal(ui.state().pending.length,0);
  assert.equal(ui.invoke('image',{id:results[0].id}),local.original);
  const asset=ui.invoke('catalog').at(-1);
  assert.equal(asset.source,'AI 生成');
  assert.equal(asset.file,'数据库.png');
  assert.ok(ui.invoke('authorize',local).duplicate);
});

test('generated proposals require human review, never become grants and retain provenance after restart',async t=>{
  const open=setup(t);
  const ui=open();
  const api=conversation([generation(20,{toolName:'imagegen'})]);
  const [{ref}]=(await ui.tool('generated',{},api)).images;
  const input={...example,ref,style:'木刻蓝印',variantOf:'host-database'};
  assert.deepEqual((await ui.tool('import',{...input,dryRun:true},api)).additions,['风格「木刻蓝印」']);
  assert.equal(ui.state().pending.length,0);
  const proposal=await ui.tool('import',input,api);
  assert.equal(proposal.status,'needs_confirmation');
  assert.deepEqual((await ui.tool('authorized')).images,[]);
  assert.equal((await ui.tool('import',{...example,ref},api)).status,'needs_confirmation');
  const reopen=open();
  const [image]=reopen.state().pending;
  assert.equal(image.generated,true);
  assert.equal(image.proposal.style,input.style);
  assert.equal(reopen.invoke('pendingPreview',{ref:image.ref}),local.thumb);
  assert.equal(reopen.invoke('catalog').length,363);
  await assert.rejects(reopen.tool('authorized',{ref:image.ref}),/没有查看/);
  await assert.rejects(reopen.tool('import',{...example,ref:image.ref}),/确认新词/);
  const accept=confirmTerms=>reopen.invoke('confirmImport',{...image.proposal,ref:image.ref,confirmTerms});
  assert.throws(()=>accept([]),/确认新增/);
  assert.equal(accept(proposal.additions).status,'imported');
  const asset=reopen.invoke('catalog').at(-1);
  assert.equal(asset.source,'AI 生成');
  assert.equal(asset.intake,'AI 建议，人工确认');
  assert.equal(asset.style,input.style);
  assert.equal(asset.family,'host-database');
  assert.equal(reopen.state().pending.length,0);
});

test('generated import excludes uploads, previews, unsuccessful tools, links, and other conversations',async t=>{
  const ui=setup(t)();
  const entry=generation(35);
  const api=conversation([entry]);
  const [{ref}]=(await ui.tool('generated',{},api)).images;
  await assert.rejects(ui.tool('import',{...example,ref},conversation([entry],8)),/当前对话/);
  for (const key of ['generated','confirmTerms','original','file','url','path']) {
    await assert.rejects(ui.tool('import',{...example,ref,[key]:'fake'},api),/仅接受/);
  }
  for (const forged of [
    {...entry,conversationId:88},{...entry,kind:'pi.user'},generation(35,{role:'user'}),
    generation(35,{toolName:'read'}),generation(35,{toolName:'browser_screenshot'}),
    generation(35,{toolName:'asset_library_authorized'}),generation(35,{isError:true}),
    generation(35,{toolName:'mcp__client__imagegen',details:{tool:'read'}}),
    generation(35,{content:[{type:'text',text:local.original}]}),
    generation(35,{content:[{type:'image',mimeType:'image/png',url:'https://example.invalid'}]}),
  ]) {
    const other=conversation([forged]);
    assert.deepEqual((await ui.tool('generated',{},other)).images,[]);
    await assert.rejects(ui.tool('import',{...example,ref},other),/当前对话/);
  }
  const invalid=conversation([generation(35,{content:[{...pngBlock,mimeType:'image/jpeg'}]})]);
  await assert.rejects(ui.tool('import',{...example,ref},invalid),/格式/);
  assert.equal(ui.invoke('catalog').length,363);
  assert.deepEqual(ui.state().pending,[]);
});
