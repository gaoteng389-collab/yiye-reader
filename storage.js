const DB = 'yiye-reader-v1';
let opening;
function database() {
  return opening ||= new Promise((resolve,reject)=>{
    const req = indexedDB.open(DB,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('cache',{keyPath:'key'});
    req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
  });
}
export async function cacheGet(key) {
  const db=await database(); return new Promise((resolve,reject)=>{
    const r=db.transaction('cache').objectStore('cache').get(key);
    r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error);
  });
}
export async function cachePut(value) {
  const db=await database(); return new Promise((resolve,reject)=>{
    const tx=db.transaction('cache','readwrite');tx.objectStore('cache').put(value);
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
}
