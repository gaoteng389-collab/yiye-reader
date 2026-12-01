import {DEFAULT_SETTINGS,DEFAULT_PROMPT,extractScene,digest,splitBatches,translationMessages,parseTranslation,parseImport} from './core.js';
import {cacheGet,cachePut} from './storage.js';
import {completion,listModels} from './api.js';
const $=s=>document.querySelector(s), form=$('#settings-form');
const nonce=location.hash.slice(1), parentWindow=window.parent!==window?window.parent:window.opener;
let settings=structuredClone(DEFAULT_SETTINGS);
try{const saved=JSON.parse(localStorage.getItem('yiye-settings')||'null');if(saved)settings={...settings,...saved,prompts:{...settings.prompts,...saved.prompts}};}catch{}
let apiKey='', snapshot=null, selected=-1, variant=0, scene=null, record=null, cacheKey='', sourceHash='', raw='', revision=0, controller=null, busy=false, connected=false, lastPing=0, imported=false, formLanguage=settings.language, formPrompts={}, pendingHeaders=new Map(), lastAuto='';
function status(text,error=false){$('#status').textContent=text;$('#status').classList.toggle('error',error);$('#status').hidden=!text;}
function post(type,extra={}){if(parentWindow&&!parentWindow.closed)parentWindow.postMessage({app:'yiye',nonce,type,...extra},location.origin);}
function connection(text,online){$('#connection').textContent=text;$('#connection-dot').classList.toggle('online',online);}
function abort(){if(controller)controller.abort();controller=null;busy=false;updateButtons();}
function updateButtons(){ $('#translate').disabled=busy||!!snapshot?.generating||!scene?.paragraphs.length;$('#translate').textContent=busy?'正在翻译…':record?'重新翻译':'翻译本篇';$('#stop').hidden=!busy; }
async function headers(transport=settings.transport){
  if(transport==='direct')return undefined;
  if(!connected||!parentWindow||parentWindow.closed)throw new Error('酒馆未连接，请从酒馆扩展设置重新打开阅读器。');
  const id=crypto.randomUUID();
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pendingHeaders.delete(id);reject(new Error('酒馆连接无响应。'));},5000);pendingHeaders.set(id,{resolve,timer});post('headers',{id});});
}
window.addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==parentWindow||event.data?.app!=='yiye'||event.data?.nonce!==nonce)return;
  const msg=event.data;
  if(msg.type==='pong'){connected=true;lastPing=Date.now();connection(imported?'导入模式 · 酒馆已连接':'已连接酒馆',true);return;}
  if(msg.type==='headers'){
    const wait=pendingHeaders.get(msg.id);if(wait){clearTimeout(wait.timer);pendingHeaders.delete(msg.id);wait.resolve(msg.headers);}return;
  }
  if(msg.type==='snapshot'){
    connected=true;lastPing=Date.now();connection(imported?'导入模式 · 酒馆已连接':'已连接酒馆',true);
    if(!imported)receive(msg.data).catch(e=>status(e.message,true));
  }
});
function renderNav(){
  $('#chat-title').textContent=snapshot?.title||'还没有打开的故事';
  $('#messages').replaceChildren();
  for(const [i,m] of (snapshot?.messages||[]).entries()){
    const b=document.createElement('button');b.className=i===selected?'active':'';
    const title=document.createElement('span');title.textContent=`${String(m.index+1).padStart(2,'0')}  /  ${m.name}`;
    const preview=document.createElement('small');
    try{preview.textContent=extractScene(m.versions[m.active]).paragraphs[0]?.text.slice(0,90)||'暂无正文';}catch{preview.textContent='生成中…';}
    b.append(title,preview);b.onclick=()=>{select(i,m.active);$('.sidebar').classList.remove('open');};$('#messages').append(b);
  }
}
async function receive(next){
  const old=snapshot, oldMessage=old?.messages?.[selected];
  const changedChat=!old||old.chatId!==next.chatId;
  const followLatest=!old||selected===old.messages.length-1;
  snapshot=next;
  if(changedChat){abort();lastAuto='';selected=next.messages.length-1;variant=next.messages[selected]?.active||0;}
  else if(followLatest&&next.messages.length>old.messages.length){selected=next.messages.length-1;variant=next.messages[selected].active;}
  else if(oldMessage){
    selected=next.messages.findIndex(m=>m.index===oldMessage.index);
    if(selected<0)selected=next.messages.length-1;
    const m=next.messages[selected];
    if(m&&(m.active!==oldMessage.active||variant>=m.versions.length))variant=m.active;
  }
  const m=next.messages[selected], nextRaw=m?.versions[variant]||'';
  if(changedChat||nextRaw!==raw||!scene)await select(selected,variant);
  else {renderNav();updateButtons();}
  if(next.auto&&settings.auto&&!next.generating&&!imported&&selected===next.messages.length-1&&!record&&!busy&&cacheKey&&lastAuto!==cacheKey){
    lastAuto=cacheKey;
    if(!settings.endpoint||!settings.model){status('新回复已就绪；请先设置翻译 API。');return;}
    translate();
  }
}
async function select(index,v){
  abort();const rev=++revision;selected=index;variant=v;record=null;scene=null;cacheKey='';
  const m=snapshot?.messages[index];raw=m?.versions[v]||'';renderNav();
  $('#empty').hidden=!!m;$('#book').hidden=!m;if(!m)return;
  $('#chapter-number').textContent=`FLOOR ${String(m.index+1).padStart(2,'0')}  /  ${settings.language==='ja'?'JAPANESE':'ENGLISH'} → 中文`;
  $('#chapter-title').textContent=m.name;
  $('#versions').replaceChildren(...m.versions.map((_,i)=>{const o=document.createElement('option');o.value=i;o.textContent=`版本 ${i+1}${i===m.active?' · 酒馆当前':''}`;return o;}));$('#versions').value=v;
  $('#paragraphs').replaceChildren();$('#cache-info').textContent='';
  try{
    scene=extractScene(raw);$('#locator').textContent=scene.locator;
    $('#summary').textContent=`${scene.paragraphs.length} 段 · ${scene.paragraphs.reduce((n,p)=>n+p.text.length,0).toLocaleString()} 原文字符`;
    renderParagraphs();updateButtons();
    const hash=await digest(raw);const key=await digest(`${snapshot.chatId}\n${hash}`);const cached=await cacheGet(key);
    if(rev!==revision)return;sourceHash=hash;cacheKey=key;
    if(cached?.sourceHash===hash&&cached.translations?.length===scene.paragraphs.length)record=cached;
    renderParagraphs();updateButtons();
    if(!scene.usedTag)status('未发现 story_scene 标签，当前按普通正文读取，已排除已知功能模块。');
    else if(!busy)status('');
  }catch(e){scene=null;status(e.message,true);updateButtons();}
}
function renderParagraphs(){
  if(!scene)return;
  $('#paragraphs').replaceChildren();
  const translations=new Map(record?.translations?.map(x=>[x.id,x.text])||[]);
  for(const [i,p] of scene.paragraphs.entries()){
    const block=document.createElement('article');block.className=`paragraph${record?'':' original-only'}`;
    const number=document.createElement('span');number.className='number';number.textContent=String(i+1).padStart(2,'0');
    const source=document.createElement('p');source.className='source';source.textContent=p.text;source.hidden=!!record&&!settings.showOriginal;
    const target=document.createElement('p');target.className=`translation${record?'':' pending'}`;target.textContent=translations.get(p.id)||'';target.hidden=!record;
    block.append(number,source,target);$('#paragraphs').append(block);
  }
  $('#cache-info').textContent=record?`译文已保存于此浏览器 · ${record.model} · ${new Date(record.createdAt).toLocaleString()}${record.prompt!==settings.prompts[settings.language]?' · 使用的是先前的提示词，可按需重新翻译':''}`:'原文尚未翻译。一次请求处理连续段落，不逐句调用接口。';
}
async function translate(){
  if(busy||!scene?.paragraphs.length||snapshot?.generating)return;
  if(!settings.endpoint||!settings.model){openSettings();return;}
  const job={rev:revision,key:cacheKey,hash:sourceHash,scene:structuredClone(scene),raw,settings:structuredClone(settings),keySecret:apiKey};
  if(!job.key){status('正在载入原文，请稍后再试。');return;}
  const ac=new AbortController();controller=ac;busy=true;updateButtons();
  try{
    const requestHeaders=await headers();
    const batches=splitBatches(job.scene.paragraphs), translated=[];
    for(let i=0;i<batches.length;i++){
      if(ac.signal.aborted)throw new Error('翻译已停止。');
      status(`正在翻译 ${i+1}/${batches.length} 组，共 ${job.scene.paragraphs.length} 段…`);
      const before=job.scene.paragraphs.slice(0,job.scene.paragraphs.findIndex(p=>p.id===batches[i][0].id)).slice(-2);
      const content=await completion(job.settings,job.keySecret,translationMessages(job.settings.prompts[job.settings.language],job.settings.language,batches[i],before),{signal:ac.signal,headers:requestHeaders});
      translated.push(...parseTranslation(content,batches[i]));
    }
    if(ac.signal.aborted||job.rev!==revision)return;
    const next={key:job.key,sourceHash:job.hash,translations:translated,model:job.settings.model,prompt:job.settings.prompts[job.settings.language],createdAt:new Date().toISOString()};
    await cachePut(next);
    if(job.rev!==revision)return;
    record=next;renderParagraphs();status('翻译完成。原文与酒馆创作历史保持不变。');
  }catch(e){if(job.rev===revision)status(e.message,true);}
  finally{if(controller===ac){controller=null;busy=false;updateButtons();}}
}
let modelsController=null;
function resetModels(){
  modelsController?.abort();modelsController=null;
  $('#fetch-models').disabled=false;$('#fetch-models').textContent='获取模型';
  $('#model-list').replaceChildren();$('#model-list').hidden=true;$('#models-result').textContent='';
}
for(const field of ['endpoint','apiKey','transport'])form.elements[field].addEventListener('input',resetModels);
$('#model-list').onchange=()=>{if($('#model-list').value)form.elements.model.value=$('#model-list').value;};
$('#fetch-models').onclick=async()=>{
  if(!form.elements.endpoint.reportValidity())return;
  resetModels();const ac=new AbortController();modelsController=ac;
  $('#fetch-models').disabled=true;$('#fetch-models').textContent='获取中…';$('#models-result').textContent='正在读取模型列表…';
  try{
    const s=collectSettings(),h=await headers(s.transport);
    if(ac.signal.aborted)return;
    const models=await listModels(s,form.elements.apiKey.value.trim(),{headers:h,signal:ac.signal});
    if(ac.signal.aborted)return;
    const select=$('#model-list');select.replaceChildren(new Option('选择模型',''),...models.map(id=>new Option(id,id)));
    if(models.includes(form.elements.model.value.trim()))select.value=form.elements.model.value.trim();
    else if(!form.elements.model.value.trim()){select.value=models[0];form.elements.model.value=models[0];}
    select.hidden=false;$('#models-result').textContent=`已获取 ${models.length} 个模型，请选择使用的模型。`;
  }catch(error){if(!ac.signal.aborted)$('#models-result').textContent=error.message;}
  finally{if(modelsController===ac){modelsController=null;$('#fetch-models').disabled=false;$('#fetch-models').textContent='获取模型';}}
};
function openSettings(){
  resetModels();
  formPrompts={...settings.prompts};formLanguage=settings.language;
  for(const name of ['transport','endpoint','model','language','temperature','maxTokens','timeout','fontSize'])form.elements[name].value=settings[name];
  form.elements.apiKey.value=apiKey;form.elements.auto.checked=settings.auto;form.elements.prompt.value=formPrompts[formLanguage];$('#test-result').textContent='';$('#settings').showModal();
}
function collectSettings(){
  formPrompts[formLanguage]=form.elements.prompt.value.trim()||DEFAULT_PROMPT;
  const s={...settings,prompts:{...formPrompts},auto:form.elements.auto.checked};
  for(const name of ['transport','endpoint','model','language'])s[name]=form.elements[name].value.trim();
  for(const name of ['temperature','maxTokens','timeout','fontSize'])s[name]=Number(form.elements[name].value);
  return s;
}
function saveSettings(){localStorage.setItem('yiye-settings',JSON.stringify(settings));document.documentElement.style.setProperty('--font-size',`${settings.fontSize}px`);}
form.elements.language.onchange=()=>{formPrompts[formLanguage]=form.elements.prompt.value;formLanguage=form.elements.language.value;form.elements.prompt.value=formPrompts[formLanguage];};
form.onsubmit=e=>{e.preventDefault();try{settings=collectSettings();apiKey=form.elements.apiKey.value.trim();saveSettings();$('#settings').close();renderParagraphs();status('翻译设置已保存。已有译文不会自动重新生成。');}catch(err){$('#test-result').textContent=err.message;}};
$('#test').onclick=async()=>{
  if(!form.reportValidity())return;
  const b=$('#test');b.disabled=true;$('#test-result').textContent='正在发送小额测试请求…';
  try{
    const s=collectSettings();const h=await headers(s.transport);
    const p=[{id:'p1',text:s.language==='ja'?'こんばんは。':'Good evening.'}];
    const text=await completion({...s,maxTokens:512},form.elements.apiKey.value.trim(),translationMessages(s.prompts[s.language],s.language,p),{headers:h});
    const translated=parseTranslation(text,p);$('#test-result').textContent=`连接正常 · ${translated[0].text}`;
  }catch(e){$('#test-result').textContent=e.message;}finally{b.disabled=false;}
};
$('#settings').addEventListener('close',resetModels);
$('#settings-open').onclick=$('#empty-settings').onclick=openSettings;$('#settings-close').onclick=()=>$('#settings').close();
$('#original').checked=settings.showOriginal;$('#original').onchange=e=>{settings.showOriginal=e.target.checked;saveSettings();renderParagraphs();};
$('#versions').onchange=e=>select(selected,Number(e.target.value));$('#translate').onclick=translate;$('#stop').onclick=()=>{abort();status('翻译已停止，已有译文保留。');};
$('#refresh').onclick=()=>{imported=false;post('refresh');if(!parentWindow||parentWindow.closed)status('请从酒馆扩展设置打开阅读器，以连接当前聊天。');};
$('.brand').onclick=e=>{e.preventDefault();};
$('#sidebar-toggle').onclick=()=>$('.sidebar').classList.toggle('open');
$('#import').onclick=$('#empty-import').onclick=()=>$('#import-dialog').showModal();$('#import-close').onclick=()=>$('#import-dialog').close();
$('#import-form').onsubmit=async e=>{
  e.preventDefault();try{
    const file=$('#file').files[0];const text=file?await file.text():$('#paste').value; if(!text.trim())throw new Error('请选择文件或粘贴原文。');
    const messages=parseImport(text,file?.name||'粘贴的故事');if(!messages.length)throw new Error('没有可阅读的正文消息。');
    imported=true;connection('本地导入',false);$('#import-dialog').close();
    await receive({chatId:`import:${await digest(text)}`,title:file?.name||'粘贴的故事',messages,generating:false});status('原文已导入，仅在此页面读取。');
  }catch(e){status(e.message,true);}
};
$('#export').onclick=()=>{
  if(!scene){status('请先打开正文。');return;}
  const map=new Map(record?.translations.map(p=>[p.id,p.text])||[]);
  const content=[scene.locator,...scene.paragraphs.map(p=>`${p.text}${map.has(p.id)?'\n\n'+map.get(p.id):''}`)].filter(Boolean).join('\n\n---\n\n');
  const link=document.createElement('a');const url=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}));link.href=url;link.download=`译页-${selected+1}-版本${variant+1}.txt`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
document.documentElement.style.setProperty('--font-size',`${settings.fontSize}px`);
post('hello');setInterval(()=>{post('ping');if(connected&&(parentWindow?.closed||Date.now()-lastPing>16000)){connected=false;connection(imported?'本地导入':'酒馆连接已断开',false);}},5000);
if(!parentWindow||!nonce){connection('独立模式 · 可导入原文',false);}
