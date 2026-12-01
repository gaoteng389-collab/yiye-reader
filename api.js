import {normalizeEndpoint} from './core.js';
export async function listModels(settings,key,{signal,headers,fetcher=fetch}={}) {
  const base=normalizeEndpoint(settings.endpoint),tavern=settings.transport==='tavern';
  if(tavern&&!headers)throw new Error('酒馆未连接，无法获取模型。');
  const timeout=AbortSignal.timeout(Math.max(10,Number(settings.timeout)||30)*1000);
  const combined=signal?AbortSignal.any([signal,timeout]):timeout;
  let response;
  try {
    response=await fetcher(tavern?'/api/backends/chat-completions/status':`${base}/models`,{
      method:tavern?'POST':'GET',credentials:tavern?'same-origin':'omit',redirect:'error',signal:combined,
      headers:tavern?{...headers,'Content-Type':'application/json'}:{...(key?{Authorization:`Bearer ${key}`}:{})},
      ...(tavern?{body:JSON.stringify({chat_completion_source:'openai',reverse_proxy:base,proxy_password:key})}:{}),
    });
  }catch(error){
    if(signal?.aborted)throw new Error('获取已取消。');
    if(timeout.aborted)throw new Error('获取模型超时，请稍后重试。');
    throw new Error(tavern?'无法连接酒馆的模型查询接口。':'无法获取模型，请检查地址、网络与接口的跨域支持。');
  }
  if(!response.ok)throw new Error(`获取模型失败：HTTP ${response.status}。${[401,403].includes(response.status)?'请检查密钥与权限。':response.status===404?'接口可能不支持模型列表，可手动填写模型 ID。':''}`);
  let data;try{data=await response.json();}catch{throw new Error('模型接口未返回 JSON，请检查 API 地址。');}
  if(data?.error)throw new Error('模型列表查询失败，请检查地址、密钥以及接口是否支持 /models。');
  const rows=Array.isArray(data)?data:data?.data;
  if(!Array.isArray(rows))throw new Error('接口未返回兼容的模型列表，可手动填写模型 ID。');
  const models=[...new Set(rows.map(row=>typeof row==='string'?row:row?.id).filter(id=>typeof id==='string'&&id.trim()).map(id=>id.trim()))].sort((a,b)=>a.localeCompare(b));
  if(!models.length)throw new Error('接口返回的模型列表为空，可手动填写模型 ID。');
  return models;
}
export async function completion(settings, key, messages, {signal, headers, fetcher=fetch}={}) {
  const base=normalizeEndpoint(settings.endpoint);
  if (!settings.model.trim()) throw new Error('请先填写翻译模型名称。');
  const body={model:settings.model.trim(),messages,stream:false,temperature:Number(settings.temperature),max_tokens:Number(settings.maxTokens)};
  const tavern=settings.transport==='tavern';
  if(tavern && !headers) throw new Error('酒馆连接已断开。请从酒馆重新打开阅读器，或切换为浏览器直连。');
  const payload=tavern ? {...body,chat_completion_source:'openai',reverse_proxy:base,proxy_password:key} : body;
  const timeout=AbortSignal.timeout(Math.max(10,Number(settings.timeout)||180)*1000);
  const combined=signal?AbortSignal.any([signal,timeout]):timeout;
  let response;
  try {
    response=await fetcher(tavern?'/api/backends/chat-completions/generate':`${base}/chat/completions`,{
      method:'POST',credentials:tavern?'same-origin':'omit',redirect:'error',
      headers:tavern?{...headers,'Content-Type':'application/json'}:{'Content-Type':'application/json',...(key?{Authorization:`Bearer ${key}`}:{})},
      body:JSON.stringify(payload),signal:combined,
    });
  } catch(error) {
    if(signal?.aborted) throw new Error('翻译已停止。');
    if(timeout.aborted) throw new Error('接口响应超时，可提高等待时间后重试。');
    throw new Error(tavern?'无法连接酒馆转发接口。请确认酒馆在线。':'无法直连接口。请确认地址与网络；接口需允许浏览器跨域访问，也可改用酒馆转发。');
  }
  if(!response.ok) throw new Error(`接口返回 HTTP ${response.status}。${response.status===401||response.status===403?'请检查密钥或接口权限。':response.status===429?'请求过于频繁或额度不足。':''}`);
  let data;
  try{data=await response.json();}catch{throw new Error('接口未返回 JSON，请检查 API 地址。');}
  if(data.error) throw new Error('接口报告生成失败，请在服务商后台检查模型与额度。');
  const choice=data.choices?.[0];
  if(choice?.finish_reason==='length') throw new Error('译文达到输出上限而截断。请提高最大输出 token 数后重试。');
  const content=choice?.message?.content;
  if(typeof content!=='string'||!content.trim()) throw new Error('接口没有返回文本。请使用支持 Chat Completions 的模型。');
  return content;
}
