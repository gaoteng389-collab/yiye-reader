// Read-only adapter: never writes chat, swipe state, prompt, or creative API settings.
(() => {
  const ctx=()=>SillyTavern.getContext();
  const nonce=crypto.randomUUID();
  let reader, generating=false, stopped=false, received=false, timer;
  const url=new URL('./reader.html',import.meta.url);url.hash=nonce;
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
    if(reader&&!reader.closed){reader.focus();send();return;}
    reader=window.open(url.href,`yiye-${nonce}`);
    if(!reader)window.alert('浏览器阻止了阅读器窗口，请允许此站点打开新窗口。');
  }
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
