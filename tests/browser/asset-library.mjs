import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withPanel } from './plugin-host.mjs';
import { activate } from '../../packages/asset-library/extension/extension.mjs';

test('packaged gallery uses only sidebar categories, follows theme and restores browsing context', async () => {
  const writes = [];
  const runtime = options => activate(options,() => ({
    copyImage: png => writes.push(png), copyText: id => writes.push(id),
    save: (item,bytes) => { writes.push([item.id,bytes.length]); return true; },
  }));
  await withPanel('asset-library','asset-data',runtime,async ({ page,panel,start,invoke }) => {
    await start();
    const button = name => panel.getByRole('button',{ name,exact:true });
    const click = name => button(name).first().click();
    const input = panel.getByRole('searchbox',{ name:'搜索素材' });
    const dialog = panel.locator('dialog.detail');
    const title = panel.getByRole('heading',{level:1});
    const tile = panel.locator('.tile');
    await tile.nth(9).waitFor();
    assert.equal(await title.innerText(),'全部素材');
    assert.equal(await tile.count(),10);
    assert.equal(await panel.locator('main .category,main h1 button,.toolbar .title button').count(),0);
    await page.evaluate(() => window.send({type:'host:context',theme:'light',tokens:{
      '--surface-canvas':'rgb(248, 244, 241)','--radius-card':'18px','--accent':'rgb(122, 67, 164)',
      '--button-bg':'rgb(122, 67, 164)','--text-heading':'20px','--radius-panel':'16px',
    }}));
    await panel.locator('html[data-theme=light]').waitFor();
    assert.equal(await panel.locator('body').evaluate(e => getComputedStyle(e).backgroundColor),'rgb(248, 244, 241)');
    assert.equal(await panel.locator('.art').first().evaluate(e => getComputedStyle(e).borderRadius),'18px');
    assert.deepEqual(await panel.locator('.library > .sidebar, .library > main').evaluateAll(nodes =>
      nodes.map(el => [el.offsetHeight, getComputedStyle(el).borderRadius])), [[672,'16px'],[672,'16px']]);
    await click('筛选');
    await panel.locator('.popover.filters').waitFor();
    assert.equal(await button('导入图片').count(),1);
    await page.keyboard.press('Escape');
    await panel.locator('.popover.filters').waitFor({ state:'hidden' });
    await button('导入图片').waitFor();
    await click('下一页');
    await tile.first().locator('.pick').click();
    await dialog.waitFor();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    assert.equal(await panel.getByLabel('选择页码').inputValue(),'1');
    await click('上一页');
    await click('火箭 · WEBP');
    await dialog.getByRole('button',{name:'收藏',exact:true}).click();
    await click('透明棋盘');
    await dialog.locator('.preview[data-paper=checker]').waitFor();
    await click('复制图片');
    await dialog.getByText('图片已复制').waitFor();
    assert.ok(writes[0].startsWith('data:image/png;base64,'));
    await click('导出原图');
    await dialog.getByText('已导出原图').waitFor();
    assert.deepEqual(writes[1],['rocket',20554]);
    await click('升空火箭 · 彩绘手记');
    assert.equal(await dialog.locator('h2').innerText(),'升空火箭');
    await click('复制素材编号');
    await dialog.getByText('已复制素材编号').waitFor();
    assert.equal(writes[2],'host-rocket');
    await page.evaluate(() => window.send({type:'host:context',theme:'dark',tokens:{'--dialog-surface':'rgb(38, 41, 50)'}}));
    await panel.locator('html[data-theme=dark]').waitFor();
    assert.equal(await dialog.evaluate(e => getComputedStyle(e).backgroundColor),'rgb(38, 41, 50)');
    await click('放大预览');
    await page.keyboard.press('Escape');
    await dialog.locator('.metadata').waitFor();
    await click('关闭详情');
    assert.equal(await panel.locator('.favorite[aria-pressed=true]').count(),1);

    const choose = label => panel.locator('.category .scope').filter({hasText:label}).first().click();
    assert.doesNotMatch(await panel.locator('.sidebar').innerText(),/最近浏览|本地导入|素材库/);
    await click('展开插画');
    await click('展开图标');
    assert.equal(await title.innerText(),'全部素材');
    assert.equal(await panel.locator('.chevron[aria-expanded=true]').count(),2);
    await click('收起插画');
    await choose('图标');
    assert.equal(await title.innerText(),'图标');
    await choose('彩绘手记');
    await choose('定时计划');
    assert.equal(await title.innerText(),'图标 / 彩绘手记 / 定时计划');
    await tile.nth(5).waitFor();
    assert.equal(await tile.count(),6);
    await click('筛选');
    await click('透明');
    await click('查看 6 份素材');
    await click('列表');
    await input.fill('趋势');
    await button('趋势分析 · WEBP').waitFor();
    await panel.locator('h1').getByText('搜索结果').waitFor();
    assert.equal(await tile.count(),1);
    await input.fill('找不到的关键字');
    await click('清除搜索和筛选');
    await tile.nth(5).waitFor();
    assert.equal(await tile.count(),6);
    await click('网格');
    const toggle = panel.locator('.library > .pane-toggle');
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    assert.ok(await toggle.evaluate(el => {
      const sidebar = document.querySelector('.sidebar').getBoundingClientRect();
      const main = document.querySelector('main').getBoundingClientRect();
      const handle = el.getBoundingClientRect();
      return Math.abs(handle.left + handle.right - sidebar.right - main.left) < 2 &&
        Math.abs(handle.top + handle.bottom - main.top - main.bottom) < 2;
    }), 'The sidebar handle should be centered between both panes');
    const grip = () => toggle.evaluate(async el => {
      const stroke = getComputedStyle(el, '::before');
      await Promise.allSettled(el.getAnimations({subtree:true}).map(a => a.finished));
      const rect = el.getBoundingClientRect();
      const edge = document.querySelector('main').getBoundingClientRect().left;
      return {
        target: rect.width >= 24 && rect.height >= 44,
        onEdge: parseFloat(stroke.width) <= 2 && rect.left + parseFloat(stroke.left) + parseFloat(stroke.width)/2 === edge,
        length: parseFloat(stroke.height) * new DOMMatrix(stroke.transform).d,
        opacity: Number(stroke.opacity),
      };
    });
    const rest = await grip();
    assert.ok(rest.target && rest.onEdge && rest.opacity < 1);
    await toggle.hover();
    const hover = await grip();
    assert.ok(hover.onEdge && hover.length > rest.length && hover.opacity > rest.opacity);
    await click('收起侧栏');
    await panel.locator('.toolbar input').waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    assert.equal(await toggle.evaluate(el => el.getBoundingClientRect().left),0);
    await page.emulateMedia({reducedMotion:'reduce'});
    await toggle.hover();
    assert.ok((await grip()).onEdge);
    assert.equal(await toggle.evaluate(el => getComputedStyle(el, '::before').transitionDuration), '0s');
    await page.mouse.move(0,0);
    await toggle.press('Space');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await button('收起彩绘手记').waitFor();
    await choose('数据与存储');
    await button('数据库 · WEBP').waitFor();
    await click('按用途');
    await choose('数据与存储');
    assert.equal(await title.innerText(),'图标 / 数据与存储');
    await button('数据库 · WEBP').waitFor();
    await click('全部收起');
    assert.equal(await panel.locator('.chevron[aria-expanded=true]').count(),0);
    await choose('背景图');
    await page.keyboard.press('Control+k');
    assert.ok(await input.evaluate(el => el === document.activeElement));
    await input.fill('数据库图标');
    await button('数据库 · WEBP').waitFor();
    assert.equal(await tile.count(),1);
    await input.press('Enter');
    await dialog.getByText('数据库',{exact:true}).waitFor();
    assert.match(await dialog.innerText(),/数据与存储/);
    await click('关闭详情');
    await input.press('Escape');
    await panel.locator('h1').getByText('背景图').waitFor();
    await click('画廊');
    for (const width of [760, 650, 390]) {
      await page.locator('iframe').evaluate((el, value) => { el.width = String(value); }, width);
      await click('筛选');
      assert.ok(await panel.locator('.popover.filters').evaluate(el => {
        const menu = el.getBoundingClientRect();
        const body = el.closest('main').getBoundingClientRect();
        return menu.left >= body.left && menu.right <= body.right && menu.bottom <= body.bottom;
      }), 'The gallery must not clip filters at width ' + width);
      await page.keyboard.press('Escape');
    }
    await page.locator('iframe').evaluate(e => { e.width='390'; e.height='610'; });
    await click('展开侧栏');
    await panel.locator('.drawer .pane-toggle').click();
    await click('展开侧栏');
    await panel.locator('.drawer .scope').filter({hasText:'我的收藏'}).click();
    await button('火箭 · WEBP').waitFor();
    assert.equal(await tile.count(),1);
    await click('火箭 · WEBP');
    await dialog.waitFor();
    assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth+1));
    await click('关闭详情');
    assert.ok(await panel.locator('main').evaluate(node => node.scrollWidth <= node.clientWidth+1));
    assert.equal(invoke('catalog').length,363);
  });
});

test('file import copies the original, detects transparency, skips duplicates, permits edit and confirmed removal', async () => {
  await withPanel('asset-library','asset-data',activate,async ({ page,panel,start,invoke }) => {
    await start();
    const button = name => panel.getByRole('button',{name,exact:true}).first();
    const click = name => button(name).click();
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width=30; c.height=50;
      const ctx=c.getContext('2d');
      ctx.fillRect(0,0,30,49);
      return c.toDataURL('image/png');
    });
    const upload = async () => {
      await click('导入图片');
      await panel.locator('input[type=file]').setInputFiles({
        name:'海报.png',mimeType:'image/png',buffer:Buffer.from(png.split(',')[1],'base64'),
      });
      await panel.getByLabel('分类',{exact:true}).fill('海报');
      await panel.getByLabel('系列',{exact:true}).fill('旅行');
      await panel.getByLabel('风格',{exact:true}).fill('摄影');
      await panel.getByLabel('用途',{exact:true}).fill('宣传、展览');
      await panel.getByLabel('关键词',{exact:true}).fill('旅游、风光');
      const confirmation = panel.getByRole('checkbox',{name:/确认新增/});
      if (await confirmation.count()) {
        assert.ok(await button('导入').isDisabled());
        await confirmation.check();
      }
      await click('导入');
    };
    await upload();
    await button('海报 · PNG').waitFor();
    const row = invoke('catalog').at(-1);
    assert.deepEqual([row.w,row.h,row.alpha,row.type,row.topic],[30,50,true,'海报','旅行']);
    assert.equal(invoke('image',{id:row.id}),png);
    assert.equal(row.purpose,'宣传、展览');
    assert.equal(row.keywords,'旅游、风光');
    await upload();
    await panel.getByText(/跳过 1 份重复图片/).waitFor();
    assert.equal(invoke('catalog').length,364);
    await click('海报 · PNG');
    await click('编辑素材');
    await panel.getByLabel('名称',{exact:true}).fill('冬季海报');
    await click('保存');
    await panel.locator('dialog.detail h2').getByText('冬季海报').waitFor();
    await click('移除素材');
    await click('取消');
    assert.equal(invoke('catalog').length,364);
    await click('移除素材');
    await click('移除');
    await panel.getByText('没有匹配的素材').waitFor();
    assert.equal(invoke('catalog').length,363);
  });
});

test('catalog geometry and transparency match the pixels shipped in the package', async () => {
  await withPanel('asset-library','asset-data',activate,async ({panel,start,invoke}) => {
    await start();
    const mismatches = await panel.locator('.library').evaluate(async (_,assets) => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d',{willReadFrequently:true});
      const errors = [];
      for (const asset of assets) {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.src = './media/'+asset.id+'.'+asset.format.toLowerCase();
        await image.decode();
        const w = canvas.width = image.naturalWidth;
        const h = canvas.height = image.naturalHeight;
        ctx.drawImage(image,0,0);
        const {data} = ctx.getImageData(0,0,w,h);
        let transparent = false;
        for (let i=3; i<data.length; i+=4) if (data[i] < 255) { transparent=true; break; }
        if (transparent !== asset.alpha || (asset.format !== 'SVG' && (asset.w !== w || asset.h !== h))) errors.push(asset.id);
      }
      return errors;
    },invoke('catalog'));
    assert.deepEqual(mismatches,[]);
  });
});

test('10,000 metadata entries use paged reads, bounded thumbnail concurrency and reuse across pages', async () => {
  let peak = 0, active = 0;
  let resume;
  const hold = new Promise(resolve => { resume = resolve; });
  const runtime = options => {
    const extension = activate(options, () => ({}));
    const data = extension.dataSources['asset-data'];
    const invoke = data.invoke.bind(data);
    const url = invoke({},'image',{id:'rocket'});
    const rows = Array.from({length:10000},(_,i) => ({
      id:'asset-'+i,name:'样本'+i,type:'图标',style:'微缩工坊',topic:'测试',source:'本地导入',
      local:true,alpha:true,w:318,h:299,file:i+'.webp',size:20554,format:'WEBP',
      keywords:i === 9999 ? '数据库 db' : '',
    }));
    data.invoke = async (context,method,params) => {
      if (method === 'catalogPage') {
        const offset = params.offset || 0;
        if (offset === 500) await hold;
        return {rows:rows.slice(offset,offset+500),revision:'sample',next:offset+500 < rows.length ? offset+500 : null};
      }
      if (method === 'image') {
        active++;
        peak = Math.max(peak,active);
        await new Promise(resolve => setTimeout(resolve,40));
        active--;
        return url;
      }
      return invoke(context,method,params);
    };
    return extension;
  };
  await withPanel('asset-library','asset-data',runtime,async ({panel,start,calls}) => {
    await start();
    const tile = panel.locator('.tile');
    const button = name => panel.getByRole('button',{name,exact:true}).first();
    const reads = () => calls.filter(c => c.method === 'image');
    await panel.getByText('正在载入更多素材…').waitFor();
    await panel.locator('.tile img[data-ready=true]').first().waitFor();
    resume();
    await panel.locator('.title small').getByText('10000',{exact:true}).waitFor();
    await panel.locator('.tile .loading').first().waitFor({state:'detached'});
    const count = await tile.count();
    assert.ok(count > 4 && count <= 96);
    assert.equal(calls.filter(c => c.method === 'catalogPage').length,20);
    assert.equal(reads().length,count);
    assert.equal(peak,4);
    await button('下一页').click();
    await panel.locator('.tile .loading').first().waitFor({state:'detached'});
    await button('上一页').click();
    await panel.locator('.tile .loading').first().waitFor({state:'detached'});
    assert.equal(reads().length,count*2);
    assert.ok(reads().every(c => c.params.thumb));
    await panel.getByRole('searchbox').fill('数据库图标');
    await button('样本9999 · WEBP').waitFor();
    assert.equal(await tile.count(),1);
  });
});

test('gallery reads a lightweight preview, then loads the original in the detail dialog', async () => {
  await withPanel('asset-library','asset-data',activate,async ({panel,start,page}) => {
    const paths = [];
    page.on('request',request => paths.push(new URL(request.url()).pathname));
    await start();
    const image = panel.locator('.tile [data-asset="bg-anime"] img[data-ready=true]');
    await image.waitFor();
    assert.equal(await image.evaluate(img => img.naturalWidth),480);
    assert.ok(paths.includes('/thumbs/bg-anime.webp'));
    assert.ok(!paths.includes('/media/bg-anime.jpg'));
    await image.click();
    const preview = panel.locator('.preview img[data-ready=true]');
    await preview.waitFor();
    assert.equal(await preview.evaluate(img => img.naturalWidth),1672);
    assert.ok(paths.includes('/media/bg-anime.jpg'));
  });
});

test('batch upload blocks machine names, supports per-file names, and checks new vocabulary once', async () => {
  await withPanel('asset-library','asset-data',activate,async ({page,panel,start,invoke}) => {
    await start();
    await panel.getByRole('button',{name:'导入图片'}).click();
    const dialog = panel.locator('dialog.intake,dialog:has(form.intake)');
    await dialog.locator('input[type=file]').setInputFiles(await images(page));
    assert.equal(await dialog.getByLabel('第1张名称').inputValue(),'');
    assert.equal(await dialog.getByLabel('第2张名称').inputValue(),'数据库');
    await dialog.getByLabel('风格',{exact:true}).fill('像素风');
    await dialog.getByLabel('用途',{exact:true}).fill('数据库、数据存储');
    const save = dialog.getByRole('button',{name:'导入',exact:true});
    assert.ok(await save.isDisabled());
    await dialog.getByLabel('第1张名称').fill('数据库备份');
    await dialog.getByLabel('系列',{exact:true}).fill('数据工具');
    await dialog.getByRole('checkbox',{name:/确认新增系列/}).check();
    await dialog.getByLabel('系列',{exact:true}).fill('数据库工具');
    assert.ok(await save.isDisabled());
    await dialog.getByRole('checkbox',{name:/确认新增系列/}).check();
    await save.click();
    await panel.getByText('已导入 2 份素材').waitFor();
    const imported=invoke('catalog').filter(a=>a.local);
    assert.deepEqual(imported.map(a=>a.name),['数据库','数据库备份']);
    assert.ok(imported.every(a=>a.style==='像素乐园' && a.purpose==='数据与存储'));
  });
});

async function images(page) {
  const pngs = await page.evaluate(() => [15,28].map(size => {
    const c=document.createElement('canvas');
    c.width=size; c.height=size;
    c.getContext('2d').fillRect(0,0,size,size-1);
    return c.toDataURL('image/png');
  }));
  return pngs.map((src,i) => ({
    name:i ? '数据库_v2.png':'IMG_20260202.png', mimeType:'image/png', buffer:Buffer.from(src.split(',')[1],'base64'),
  }));
}

test('agent may file authorized images, a new style requires a visible human confirmation', async () => {
  let ext;
  const runtime = options => (ext=activate(options,()=>({})));
  await withPanel('asset-library','asset-data',runtime,async ({page,panel,start,refresh,invoke}) => {
    await start();
    const click = name => panel.getByRole('button',{name,exact:true}).first().click();
    const agent = async (action,params) => JSON.parse((await ext.durableExtension.tools.find(t=>t.name==='asset_library_'+action)
      .execute(params)).output[0].text);
    await click('导入图片');
    await click('交给 AI');
    const view = panel.locator('form.intake');
    const checkbox = view.getByRole('checkbox');
    assert.ok(!await checkbox.isChecked());
    await view.locator('input[type=file]').setInputFiles(await images(page));
    await click('授权所选图片');
    await view.waitFor({state:'detached'});
    const {images:grants}=await agent('authorized');
    assert.equal(grants.length,2);
    const fields={name:'数据库',type:'图标',style:'彩绘手记',purpose:'数据与存储'};
    assert.equal((await agent('import',{...fields,ref:grants[0].ref})).status,'imported');
    assert.equal((await agent('import',{...fields,ref:grants[1].ref,style:'版画'})).status,'needs_confirmation');
    await refresh();
    await click('导入图片');
    await view.locator('.pending-picture img').waitFor();
    assert.equal(await view.getByLabel('风格',{exact:true}).inputValue(),'版画');
    const confirm = view.getByRole('button',{name:'确认入库'});
    assert.ok(await confirm.isDisabled());
    await view.getByRole('checkbox',{name:/确认新增风格「版画」/}).check();
    await confirm.click();
    await view.waitFor({state:'detached'});
    assert.equal((await agent('authorized')).images.length,0);
    assert.equal(invoke('catalog').filter(a=>a.local).length,2);
  });
});

test('generated images only need review of new vocabulary, with no file selection',async ()=>{
  let ext,thumb;
  const runtime=options=>(ext=activate(options,()=>({inspect:()=>({w:15,h:15,alpha:true,thumb})})));
  await withPanel('asset-library','asset-data',runtime,async ({page,panel,start,refresh,invoke})=>{
    await start();
    thumb=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/webp'));
    const [file]=await images(page);
    const message={role:'toolResult',toolName:'imagegen',isError:false,content:[
      {type:'image',mimeType:file.mimeType,data:file.buffer.toString('base64')},
    ]};
    const api={conversationId:6,commit:fn=>fn({scanEntries:()=>({items:[
      {conversationId:6,id:9,kind:'pi.tool-result',model:[message]},
    ]})})};
    const agent=async (name,params)=>JSON.parse((await ext.durableExtension.tools.find(t=>t.name==='asset_library_'+name)
      .execute(params,api)).output[0].text);
    const [{ref}]=(await agent('generated',{})).images;
    const input={name:'数据库',type:'图标',style:'木刻版画',purpose:'数据与存储',ref};
    const view=panel.locator('form.intake');
    for (const discard of [true,false]) {
      assert.equal((await agent('import',input)).status,'needs_confirmation');
      await refresh();
      await panel.getByRole('button',{name:'导入图片',exact:true}).first().click();
      await view.locator('.pending-picture img').waitFor();
      assert.match(await view.locator('.pending-picture').innerText(),/AI 生成/);
      assert.equal(await view.locator('input[type=file]').count(),0);
      assert.equal(await view.getByRole('button',{name:'撤销授权'}).count(),0);
      if (discard) {
        await view.getByRole('button',{name:'放弃入库'}).click();
        await view.getByText(/暂无待处理图片/).waitFor();
        await page.keyboard.press('Escape');
        await view.waitFor({state:'detached'});
        assert.equal(invoke('catalog').filter(a=>a.local).length,0);
      }
    }
    const confirm=view.getByRole('button',{name:'确认入库'});
    assert.ok(await confirm.isDisabled());
    await view.getByRole('checkbox',{name:/确认新增风格「木刻版画」/}).check();
    await confirm.click();
    await view.waitFor({state:'detached'});
    await panel.getByRole('button',{name:'数据库 · PNG',exact:true}).click();
    assert.match(await panel.locator('dialog.detail').innerText(),/AI 生成/);
    assert.equal(invoke('catalog').filter(a=>a.local).length,1);
  });
});
