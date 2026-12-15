// One locally held key per Chrome profile and platform.
class QueueStore {
 async request(body){
  const response=await fetch('https://listen-together-livid.vercel.app/api/queue',{
   method:'POST',headers:{'X-Queue-Key':this.token},body,
   credentials:'omit',redirect:'error',signal:AbortSignal.timeout(9000)
  })
  if(!response.ok)throw Error('Storage unavailable')
  return response.text()
 }
 async restore(room){
  const name='queue:'+room.platform
  const stored=await chrome.storage.local.get(name)
  let secret=stored[name]
  if(!secret){
   secret=encode(crypto.getRandomValues(new Uint8Array(32)))
   await chrome.storage.local.set({[name]:secret})
  }
  this.key=await sub.importKey('raw',decode(secret),'AES-GCM',false,['encrypt','decrypt'])
  this.token=Array.from(new Uint8Array(await sub.digest('SHA-256',decode(secret))),n=>n.toString(16).padStart(2,'0')).join('')
  const data=await this.request('read')
  if(data){
   const [iv,body]=data.split('.').map(decode)
   const saved=JSON.parse(new TextDecoder().decode(await sub.decrypt({name:'AES-GCM',iv},this.key,body)))
   room.queue=saved.urls.filter(url=>room.valid(url)).slice(0,30).map((url,order)=>({
    name:'Saved',url,id:crypto.randomUUID(),votes:[],order
   }))
   room.auto=saved.auto===true
  }
  this.last=this.value(room)
  this.pending=Promise.resolve()
  this.ready=true
 }
 value(room){return JSON.stringify({urls:room.queue.map(q=>q.url),auto:room.auto})}
 save(room){
  if(!this.ready)return
  const value=this.value(room)
  if(value===this.last||Date.now()<this.retryAfter)return
  this.last=value
  this.pending=this.pending.then(async()=>{
   const iv=crypto.getRandomValues(new Uint8Array(12))
   const bytes=await sub.encrypt({name:'AES-GCM',iv},this.key,new TextEncoder().encode(value))
   await this.request(encode(iv)+'.'+encode(bytes))
   this.failed=false
  }).catch(()=>{this.failed=true;this.last=null;this.retryAfter=Date.now()+10000})
 }
}

