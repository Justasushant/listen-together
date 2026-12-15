// The invite contains the room encryption key and host verification key.
// Only a digest is used in the public topic name.
const encode=x=>btoa(String.fromCharCode(...new Uint8Array(x))).replaceAll('/','_').replaceAll('+','-').replaceAll('=','')
const decode=x=>Uint8Array.from(atob(x.replaceAll('_','/').replaceAll('-','+')),c=>c.charCodeAt(0))
const ec={name:'ECDSA',namedCurve:'P-256'},sig={name:'ECDSA',hash:'SHA-256'},sub=crypto.subtle
class Relay{
 async connect(code){
  if(this.host){
   const keys=await sub.generateKey(ec,true,['sign','verify'])
   this.private=keys.privateKey
   code=encode(crypto.getRandomValues(new Uint8Array(32)))+'.'+encode(await sub.exportKey('raw',keys.publicKey))
  }
  if(!/^[\w-]{43}\.[\w-]{87}$/.test(code))throw Error('Paste the full v0.2 invite.')
  this.invite=code
  const [key,pub]=code.split('.').map(decode)
  this.key=await sub.importKey('raw',key,'AES-GCM',false,['encrypt','decrypt'])
  this.pub=await sub.importKey('raw',pub,ec,false,['verify'])
  const topic='lt02/'+encode(await sub.digest('SHA-256',new TextEncoder().encode(code)))
  this.out=topic+(this.host?'/room':'/actions')
  this.seen=new Set()
  if(room!==this)return
  this.timer=setInterval(()=>this.tick(),800)
  this.listen(topic)
 }
 listen(topic){
  if(room!==this||this.ending)return
  const client=this.client=mqtt.connect('wss://broker.emqx.io:8084/mqtt',{
   timerVariant:'native',keepalive:15,reconnectPeriod:0,connectTimeout:10000,resubscribe:false,queueQoSZero:false
  })
  client.on('error',()=>{this.status='Relay unavailable · retrying';render()})
  client.once('close',()=>{
   if(this.client!==client||room!==this||this.ending)return
   this.online=false;this.status='Reconnecting…';render()
   this.retry=Math.min(12000,(this.retry||1000)*2)
   setTimeout(()=>this.listen(topic),this.retry)
  })
  client.on('connect',()=>client.subscribe(topic+(this.host?'/actions':'/room'),err=>{
   if(room!==this||client!==this.client)return
   if(err)return client.end(true)
   this.retry=0
   this.online=true;this.status=this.host?'Connected':'Finding host…'
   this.pingAt=0;this.best=Infinity;this.last=Date.now();this.tick();render()
  }))
  let chain=Promise.resolve()
  client.on('message',(_,payload,packet)=>{
   if(packet.retain||payload.length>100000)return
   chain=chain.then(()=>this.open(payload)).catch(()=>{})
  })
 }
 async publish(data){
  if(!this.online||room!==this)return
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const bytes=new TextEncoder().encode(JSON.stringify({...data,sent:Date.now()}))
  const encrypted=await sub.encrypt({name:'AES-GCM',iv},this.key,bytes)
  const body=encode(iv)+'.'+encode(encrypted)
  const packet=this.host?body+'.'+encode(await sub.sign(sig,this.private,new TextEncoder().encode(body))):body
  if(!this.online)return
  return new Promise(resolve=>this.client.publish(this.out,packet,{qos:data.end?1:0},resolve))
 }
 async open(payload){
  const parts=new TextDecoder().decode(payload).split('.')
  if(parts.length!==(this.host?2:3)||this.seen.has(parts[0]))return
  if(!this.host&&!await sub.verify(sig,this.pub,decode(parts[2]),new TextEncoder().encode(parts.slice(0,2).join('.'))))return
  const plain=await sub.decrypt({name:'AES-GCM',iv:decode(parts[0])},this.key,decode(parts[1]))
  const m=JSON.parse(new TextDecoder().decode(plain))
  if(room!==this||Math.abs(Date.now()-m.sent)>120000)return
  this.seen.add(parts[0])
  if(this.seen.size>1024)this.seen.delete(this.seen.values().next().value)
  this.receive(m)
 }
}
