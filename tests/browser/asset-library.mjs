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
      '--button-bg':'rgb(122, 67, 164)','--text-heading':'20px',
    }}));
    await panel.locator('html[data-theme=light]').waitFor();
    assert.equal(await panel.locator('body').evaluate(e => getComputedStyle(e).backgroundColor),'rgb(248, 244, 241)');
    assert.equal(await panel.locator('.art').first().evaluate(e => getComputedStyle(e).borderRadius),'18px');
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

    await panel.locator('.category .scope').filter({hasText:'图标'}).click();
    assert.equal(await title.innerText(),'图标');
    await panel.locator('.topics .scope').filter({hasText:'定时计划'}).click();
    assert.equal(await title.innerText(),'图标 / 定时计划');
    await tile.nth(5).waitFor();
    assert.equal(await tile.count(),6);
    await click('筛选');
    await click('透明');
    await click('查看 6 份素材');
    await click('列表');
    await input.fill('趋势');
    assert.equal(await tile.count(),1);
    await input.fill('找不到的关键字');
    await click('清除搜索和筛选');
    assert.equal(await tile.count(),6);
    await click('网格');
    await click('收起侧栏');
    await click('展开侧栏');
    await click('搜索分类');
    await panel.getByRole('searchbox',{name:'搜索分类或子类'}).fill('袖珍');
    await panel.locator('.topics .scope').filter({hasText:'袖珍世界'}).click();
    assert.equal(await title.innerText(),'插画 / 袖珍世界');
    await click('画廊');
    await page.locator('iframe').evaluate(e => { e.width='390'; e.height='610'; });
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
      await panel.getByLabel('子类',{exact:true}).fill('旅行');
      await click('导入');
    };
    await upload();
    await button('海报 · PNG').waitFor();
    const row = invoke('catalog').at(-1);
    assert.deepEqual([row.w,row.h,row.alpha,row.type,row.topic],[30,50,true,'海报','旅行']);
    assert.equal(invoke('image',{id:row.id}),png);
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
    await panel.getByText('还没有导入图片').waitFor();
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
