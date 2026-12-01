import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
try {
  const context=await browser.newContext();
  const host=await context.newPage();
  const errors=[];host.on('pageerror',e=>errors.push(e.message));
  await host.goto('http://127.0.0.1:8765/bilingual-reader/tests/host.html');
  await host.waitForSelector('#yiye_reader_settings');
  const initial=await host.evaluate(()=>JSON.stringify(mockContext.chat));
  // Verify ordinary native drawer discovery and opening.
  assert.equal(await host.locator('#yiye_reader_settings > .inline-drawer > .inline-drawer-header b').textContent(),'译页 · 独立翻译阅读器');
  assert.equal(await host.locator('#yiye_reader_open').isVisible(),false);
  await host.locator('#yiye_reader_settings .inline-drawer-header').click();
  assert.equal(await host.locator('#yiye_reader_open').isVisible(),true);
  // Model a menu manager: discover standard drawers, hide the original host,
  // and move the drawer's settings into its replacement menu.
  await host.evaluate(()=>{
    const original=document.querySelector('#extensions_settings2');
    const replacement=document.createElement('div');replacement.id='compact-menu';
    document.body.append(replacement);
    for(const drawer of original.querySelectorAll('.extension_container .inline-drawer')){
      const header=drawer.querySelector('.inline-drawer-header');
      const content=drawer.querySelector('.inline-drawer-content');
      const item=document.createElement('section');
      item.setAttribute('aria-label',header.querySelector('b').textContent);
      content.style.display='block';item.append(content);replacement.append(item);
    }
    original.hidden=true;
    emit('APP_READY');emit('APP_INITIALIZED');
  });
  assert.equal(await host.locator('#compact-menu #yiye_reader_open').count(),1);
  assert.equal(await host.locator('#yiye_reader_settings').count(),1);
  await host.getByRole('button',{name:'译页 · 打开阅读器'}).click();
  const reader=await (await host.waitForSelector('#yiye_reader_frame')).contentFrame();
  await reader.waitForSelector('#book:not([hidden])');
  assert.equal(await reader.locator('.source').count(),3);
  assert.equal(context.pages().length,1);
  assert.equal(await host.evaluate(()=>JSON.stringify(mockContext.chat)),initial);
  await host.evaluate(()=>{mockContext.chat[0].mes='<story_scene>☆‹Hello.›\n你好。</story_scene>';emit('MESSAGE_EDITED');});
  await reader.waitForFunction(()=>document.querySelector('.source')?.textContent.includes('Hello.'));
  assert.ok(!(await reader.locator('#status').textContent()).includes('已有双语'));
  // Dragging the launcher changes its position without toggling the panel.
  await host.getByRole('button',{name:'收起译页',exact:true}).click();
  const box=await host.locator('#yiye_reader_fab').boundingBox();
  await host.mouse.move(box.x+20,box.y+20);await host.mouse.down();await host.mouse.move(box.x-100,box.y-70,{steps:8});await host.mouse.up();
  assert.equal(await host.locator('#yiye_reader_overlay').isVisible(),false);
  assert.ok((await host.locator('#yiye_reader_fab').boundingBox()).x<box.x-50);
  assert.deepEqual(errors,[]);
  await context.close();
  // Older hosts using only extensions_settings can mount the same drawer.
  const fallback=await browser.newPage();
  await fallback.goto('http://127.0.0.1:8765/bilingual-reader/tests/host.html');
  await fallback.waitForSelector('#yiye_reader_settings');
  await fallback.evaluate(()=>{
    document.querySelector('#yiye_reader_settings').remove();
    document.querySelector('#extensions_settings2').id='extensions_settings';
    emit('APP_READY');emit('APP_INITIALIZED');
  });
  assert.equal(await fallback.locator('#extensions_settings > #yiye_reader_settings').count(),1);
  console.log('PASS settings compatibility: native drawer, standard-drawer menu discovery, relocated button opens reader with chat, repeated init, legacy host, no chat mutation.');
} finally {await browser.close();}
