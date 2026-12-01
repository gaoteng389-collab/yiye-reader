// Read-only adapter: never writes chat, swipe state, prompt, or creative API settings.
(() => {
  const ctx=()=>SillyTavern.getContext();
  const nonce=crypto.randomUUID();
  let reader, frame, generating=false, stopped=false, received=false, timer;
  const url=new URL('./reader.html',import.meta.url);url.hash=nonce;
  const style=document.createElement('link');style.rel='stylesheet';style.href=new URL('./host.css',import.meta.url).href;document.head.append(style);
  const launcher=document.createElement('button');launcher.id='yiye_reader_fab';launcher.type='button';
  launcher.textContent='译';launcher.title='打开译页（可拖动）';launcher.setAttribute('aria-label','打开译页悬浮窗');launcher.setAttribute('aria-expanded','false');launcher.setAttribute('aria-controls','yiye_reader_overlay');
  const overlay=document.createElement('dialog');overlay.id='yiye_reader_overlay';overlay.setAttribute('aria-label','译页阅读与翻译');
  const bar=document.createElement('div');bar.className='yiye-window-bar';
  const title=document.createElement('strong');title.textContent='译页';
  const controls=document.createElement('div');
  const expand=document.createElement('button');expand.type='button';expand.textContent='⛶';expand.setAttribute('aria-label','切换译页全屏');expand.onclick=()=>overlay.classList.toggle('yiye-expanded');
  const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','收起译页');
  controls.append(expand,close);bar.append(title,controls);overlay.append(bar);
  function hide(){overlay.close();launcher.setAttribute('aria-expanded','false');launcher.focus();}
  close.onclick=hide;overlay.addEventListener('cancel',event=>{event.preventDefault();hide();});
  function snapshot(auto=false){
    const c=ctx();
    const identity=[c.groupId||'',c.characterId == null?'':c.characters?.[c.characterId]?.avatar||c.characterId,c.chatId||''];
    return {chatId:JSON.stringify(identity),title:c.chatId||'尚未选择聊天',generating,auto,
      messages:(c.chat||[]).flatMap((m,index)=>{
        if(m.is_user||m.is_system||typeof m.mes!=='string')return [];
        const versions=Array.isArray(m.swipes)&&m.swipes.length?[...m.swipes]:[m.mes];
        const active=Math.max(0,Math.min(Number(m.swipe_id)||0,versions.length-1));versions[active]=m.mes;
        return [{index,name:m.name||'正文',versions,active}];
      })};
  }
  function send(auto=false){if(reader&&!reader.closed)reader.postMessage({app:'yiye',nonce,type:'snapshot',data:snapshot(auto)},location.origin);}
  function schedule(auto=false){clearTimeout(timer);timer=setTimeout(()=>send(auto),500);}
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin||event.source!==reader||event.data?.app!=='yiye'||event.data?.nonce!==nonce)return;
    const {type,id}=event.data;
    if(type==='hello'||type==='refresh')send();
    if(type==='ping')reader.postMessage({app:'yiye',nonce,type:'pong'},location.origin);
    if(type==='headers')reader.postMessage({app:'yiye',nonce,type:'headers',id,headers:ctx().getRequestHeaders()},location.origin);
  });
  function open(){
    if(!overlay.open)overlay.show();
    launcher.setAttribute('aria-expanded','true');
    if(!frame){
      frame=document.createElement('iframe');frame.id='yiye_reader_frame';frame.title='译页阅读器';frame.src=url.href;
      frame.addEventListener('load',()=>send());overlay.append(frame);reader=frame.contentWindow;
    }else send();
    frame.focus();
  }
  let drag=null, suppressClick=false;
  function place(x,y){
    const left=Math.max(8,Math.min(x,innerWidth-64)),top=Math.max(8,Math.min(y,innerHeight-64));
    launcher.style.left=`${left}px`;launcher.style.top=`${top}px`;launcher.style.right='auto';launcher.style.bottom='auto';
  }
  launcher.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;
    const rect=launcher.getBoundingClientRect();drag={x:event.clientX,y:event.clientY,left:rect.left,top:rect.top,moved:false};suppressClick=false;launcher.setPointerCapture(event.pointerId);
  });
  launcher.addEventListener('pointermove',event=>{
    if(!drag)return;const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(Math.hypot(dx,dy)>6)drag.moved=true;
    if(drag.moved)place(drag.left+dx,drag.top+dy);
  });
  function finishDrag(){
    if(!drag)return;suppressClick=drag.moved;
    if(drag.moved){const rect=launcher.getBoundingClientRect();try{localStorage.setItem('yiye-launcher-position',JSON.stringify({x:rect.left,y:rect.top}));}catch{}}
    drag=null;
  }
  launcher.addEventListener('pointerup',finishDrag);launcher.addEventListener('pointercancel',finishDrag);
  launcher.onclick=()=>{if(suppressClick){suppressClick=false;return;}if(overlay.open)hide();else open();};
  window.addEventListener('resize',()=>{if(launcher.style.left){const rect=launcher.getBoundingClientRect();place(rect.left,rect.top);}});
  const button=document.createElement('button');button.type='button';button.textContent='译页 · 打开阅读器';
  button.id='yiye_reader_open';button.className='menu_button';button.addEventListener('click',open);
  // Use the same settings drawer structure as native extensions. Menu managers
  // discover drawer headers and relocate their content; a loose button is skipped.
  const panel=document.createElement('div');panel.id='yiye_reader_settings';panel.className='extension_container';
  panel.innerHTML=`<div class="inline-drawer">
    <div class="inline-drawer-toggle inline-drawer-header">
      <b>译页 · 独立翻译阅读器</b>
      <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
    </div>
    <div class="inline-drawer-content" style="display: none;"></div>
  </div>`;
  panel.querySelector('.inline-drawer-content').append(button);
  const mount=()=>{
    if(!document.body)return;
    if(!launcher.isConnected){document.body.append(launcher);try{const pos=JSON.parse(localStorage.getItem('yiye-launcher-position'));if(Number.isFinite(pos?.x)&&Number.isFinite(pos?.y))place(pos.x,pos.y);}catch{}}
    if(!overlay.isConnected)document.body.append(overlay);
    // A menu manager may move the button into its own panel. Keep that live
    // node and its click handler instead of inserting a duplicate entry.
    if(panel.isConnected||button.isConnected)return;
    const host=document.querySelector('#extensions_settings2')||document.querySelector('#extensions_settings');
    if(host)host.append(panel);
  };
  mount();
  const {eventSource,event_types:t}=ctx();
  for(const name of ['APP_READY','APP_INITIALIZED'])if(t[name])eventSource.on(t[name],mount);
  for(const name of ['CHAT_CHANGED','CHAT_LOADED','MESSAGE_EDITED','MESSAGE_DELETED','MESSAGE_UPDATED','MESSAGE_SWIPED','MESSAGE_SWIPE_DELETED'])if(t[name])eventSource.on(t[name],()=>schedule());
  if(t.GENERATION_STARTED)eventSource.on(t.GENERATION_STARTED,()=>{generating=true;stopped=false;received=false;send();});
  if(t.GENERATION_STOPPED)eventSource.on(t.GENERATION_STOPPED,()=>{stopped=true;generating=false;schedule();});
  if(t.GENERATION_ENDED)eventSource.on(t.GENERATION_ENDED,()=>{generating=false;schedule(received&&!stopped);});
  if(t.MESSAGE_RECEIVED)eventSource.on(t.MESSAGE_RECEIVED,()=>{received=true;});
  if(t.CHARACTER_MESSAGE_RENDERED)eventSource.on(t.CHARACTER_MESSAGE_RENDERED,()=>schedule(!generating&&!stopped));
})();
