import test from 'node:test';
import assert from 'node:assert/strict';
import {extractScene,normalizeEndpoint,parseTranslation,splitBatches,translationMessages,versionsOf,parseImport,digest} from '../core.js';
import {completion,listModels} from '../api.js';
test('only scene enters translation, locator and auxiliary blocks stay outside',()=>{
 const result=extractScene('<story_driver>secret</story_driver><story_scene><locator>Jan · Base</locator>First.\n\nSecond.</story_scene><horae>secret2</horae>');
 assert.deepEqual(result.paragraphs,[{id:'p1',text:'First.'},{id:'p2',text:'Second.'}]);assert.equal(result.locator,'Jan · Base');
});
test('unclosed scene is not sent, unclosed auxiliary is removed',()=>{
 assert.throws(()=>extractScene('<story_scene>partial'),/闭合/);assert.equal(extractScene('Body\n\n<think>private').paragraphs.length,1);
});
test('plain sources remove comments and known complete blocks',()=>{assert.equal(extractScene('<!--hidden--><horae>x</horae>Hi').paragraphs[0].text,'Hi');});
test('paragraph boundaries and IDs survive JSON round trip',()=>{
 const ps=[{id:'p1',text:'one'},{id:'p2',text:'two'}];
 assert.deepEqual(parseTranslation('{"translations":[{"id":"p2","text":"二"},{"id":"p1","text":"一"}]}',ps),[{id:'p1',text:'一'},{id:'p2',text:'二'}]);
 for(const rows of [[{id:'p1',text:'一'}],[{id:'p1',text:'一'},{id:'p1',text:'二'}],[{id:'p1',text:''},{id:'p2',text:'二'}],[{id:'p1',text:'一'},{id:'p3',text:'二'}]])assert.throws(()=>parseTranslation(JSON.stringify({translations:rows}),ps));
});
test('chunks never split a paragraph',()=>{const ps=[{id:'p1',text:'12345'},{id:'p2',text:'12345'},{id:'p3',text:'12345678901'}];assert.deepEqual(splitBatches(ps,10).map(x=>x.length),[2,1]);});
test('context is separate from requested translation',()=>{const m=translationMessages('要求','ja',[{id:'p2',text:'原文'}],[{id:'p1',text:'context'}]);assert.equal(JSON.parse(m[1].content).paragraphs.length,1);assert.match(m[0].content,/日语/);});
test('edited current swipe uses actual message; source unchanged',()=>{const m={mes:'edited',swipes:['old','two'],swipe_id:0};assert.deepEqual(versionsOf(m),{versions:['edited','two'],active:0});assert.equal(m.swipes[0],'old');});
test('JSONL import ignores metadata/user/system',()=>{const ms=parseImport('{"user_name":"u"}\n{"mes":"user","is_user":true}\n{"mes":"story","name":"n"}', 'a.jsonl');assert.equal(ms.length,1);assert.equal(ms[0].versions[0],'story');});
test('endpoint normalization accepts base and full endpoint, rejects credential-bearing URLs',()=>{assert.equal(normalizeEndpoint('https://example.com/v1/chat/completions'),'https://example.com/v1');for(const url of ['file:///a','https://user:key@host/v1','https://host/v1?key=a'])assert.throws(()=>normalizeEndpoint(url));});
test('hash identifies exact source; edits cannot reuse translation',async()=>{assert.notEqual(await digest('old'),await digest('new'));assert.equal(await digest('same'),await digest('same'));});
test('independent ST relay carries explicit API settings, never creative defaults',async()=>{
 let captured;const settings={endpoint:'https://example.com/v1',model:'translator',transport:'tavern',timeout:30,maxTokens:8000,temperature:.2};
 const content=await completion(settings,'test-key',[{role:'user',content:'hello'}],{headers:{'X-CSRF-Token':'token'},fetcher:async(url,opts)=>{captured={url,opts};return new Response(JSON.stringify({choices:[{message:{content:'ok'}}]}));}});
 assert.equal(content,'ok');const body=JSON.parse(captured.opts.body);assert.equal(captured.url,'/api/backends/chat-completions/generate');assert.equal(body.model,'translator');assert.equal(body.proxy_password,'test-key');assert.equal(body.reverse_proxy,'https://example.com/v1');assert.equal(body.stream,false);
});
test('direct mode omits cookies and uses supplied key',async()=>{
 await completion({endpoint:'https://example.com/v1',model:'m',transport:'direct'},'k',[],{fetcher:async(url,opts)=>{assert.equal(opts.credentials,'omit');assert.equal(opts.headers.Authorization,'Bearer k');assert.equal(url,'https://example.com/v1/chat/completions');return new Response('{"choices":[{"message":{"content":"ok"}}]}');}});
});
test('truncated/error responses are not accepted as successful translations',async()=>{
 const settings={endpoint:'https://example.com/v1',model:'m',transport:'direct'};
 await assert.rejects(completion(settings,'',[],{fetcher:async()=>new Response('{"choices":[{"finish_reason":"length","message":{"content":"partial"}}]}')}),/截断/);
 await assert.rejects(completion(settings,'',[],{fetcher:async()=>new Response('',{status:401})}),/401/);
});
test('model discovery uses independent relay credentials without requiring a selected model',async()=>{
 const models=await listModels({endpoint:'https://example.com/v1/chat/completions',transport:'tavern'},'translation-key',{headers:{'X-CSRF-Token':'csrf'},fetcher:async(url,opts)=>{
  assert.equal(url,'/api/backends/chat-completions/status');assert.equal(opts.credentials,'same-origin');
  assert.equal(opts.headers['X-CSRF-Token'],'csrf');
  assert.deepEqual(JSON.parse(opts.body),{chat_completion_source:'openai',reverse_proxy:'https://example.com/v1',proxy_password:'translation-key'});
  return Response.json({data:[{id:'b'},{id:'a'},{id:'b'},{id:null}]});
 }});assert.deepEqual(models,['a','b']);
});
test('direct model discovery omits cookies and reports invalid lists and authorization failures',async()=>{
 const s={endpoint:'https://example.com/v1',transport:'direct'};
 assert.deepEqual(await listModels(s,'k',{fetcher:async(url,opts)=>{
  assert.equal(url,'https://example.com/v1/models');assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.headers.Authorization,'Bearer k');assert.equal(opts.body,undefined);
  return Response.json({data:[{id:'m'}]});
 }}),['m']);
 for(const data of [{error:true},{data:[]},{data:{data:[]}}])await assert.rejects(listModels(s,'',{fetcher:async()=>Response.json(data)}));
 await assert.rejects(listModels(s,'',{fetcher:async()=>new Response('',{status:401})}),/401/);
});
