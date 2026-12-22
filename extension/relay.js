// The invite contains the room encryption key and host verification key.
// Only a digest is used in the public topic name.
const encode=x=>btoa(String.fromCharCode(...new Uint8Array(x))).replaceAll('/','_').replaceAll('+','-').replaceAll('=','')
const decode=x=>Uint8Array.from(atob(x.replaceAll('_','/').replaceAll('-','+')),c=>c.charCodeAt(0))
// Three independent public relays: every message goes through all of them, so the room stays up when
// one drops. The last uses port 443, which works on networks that only allow normal web traffic. Copies are recognised by their random IV and handled once.
const brokers=[{url:'wss://broker.emqx.io:8084/mqtt'},{url:'wss://broker.hivemq.com:8884/mqtt'},
 {url:'wss://public.cloud.shiftr.io:443/mqtt',username:'public',password:'public'}] // shiftr.io's published guest login
const ec={name:'ECDSA',namedCurve:'P-256'},sig={name:'ECDSA',hash:'SHA-256'},sub=crypto.subtle
class Relay{
 async connect(code){
  if(this.host&&this.saved?.jwk){
   // Resuming a saved room: same signing key, so the old invite keeps working.
   this.private=await sub.importKey('jwk',this.saved.jwk,ec,false,['sign'])
   this.jwk=this.saved.jwk;code=this.saved.invite
  }else if(this.host){
   const keys=await sub.generateKey(ec,true,['sign','verify'])
   this.private=keys.privateKey;this.jwk=await sub.exportKey('jwk',keys.privateKey)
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
  this.links=new Map();this.chain=Promise.resolve()
  for(const b of brokers)this.link(b,topic,1000)
 }
 link(broker,topic,delay){
  if(room!==this||this.ending)return
  const {url,...login}=broker
  const client=mqtt.connect(url,{...login,timerVariant:'native',keepalive:15,reconnectPeriod:0,connectTimeout:10000,resubscribe:false,queueQoSZero:false})
  const link={client,ready:false}
  this.links.set(url,link)
  client.on('error',()=>{})
  client.once('close',()=>{
   const was=link.ready;link.ready=false
   if(this.links.get(url)!==link||room!==this||this.ending)return
   this.linkState()
   setTimeout(()=>this.link(broker,topic,was?1000:Math.min(15000,delay*2)),was?500:delay)
  })
  client.on('connect',()=>client.subscribe(topic+(this.host?'/actions':'/room'),err=>{
   if(room!==this||this.links.get(url)!==link)return
   if(err)return client.end(true)
   link.ready=true;this.linkState()
  }))
  client.on('message',(_,payload,packet)=>{
   if(packet.retain||payload.length>100000)return
   this.chain=this.chain.then(()=>this.open(payload)).catch(()=>{})
  })
 }
 linkState(){
  const was=this.online
  this.online=[...this.links.values()].some(l=>l.ready)
  if(this.online&&!was){
   this.status=this.host?'Connected':'Finding host…'
   this.pingAt=0;this.best=Infinity;this.last=Date.now();this.tick()
  }else if(!this.online&&was)this.status='Reconnecting…'
  render()
 }
 endLinks(){for(const l of this.links?.values()||[])l.client.end(true)}
 async publish(data){
  if(!this.online||room!==this)return
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const bytes=new TextEncoder().encode(JSON.stringify({...data,sent:Date.now()+(this.skew||0)}))
  const encrypted=await sub.encrypt({name:'AES-GCM',iv},this.key,bytes)
  const body=encode(iv)+'.'+encode(encrypted)
  const packet=this.host?body+'.'+encode(await sub.sign(sig,this.private,new TextEncoder().encode(body))):body
  const ready=[...this.links.values()].filter(l=>l.ready)
  return Promise.all(ready.map(l=>new Promise(resolve=>l.client.publish(this.out,packet,{qos:data.end?1:0},resolve))))
 }
 async open(payload){
  const parts=new TextDecoder().decode(payload).split('.')
  if(parts.length!==(this.host?2:3)||this.seen.has(parts[0]))return
  if(!this.host&&!await sub.verify(sig,this.pub,decode(parts[2]),new TextEncoder().encode(parts.slice(0,2).join('.'))))return
  const plain=await sub.decrypt({name:'AES-GCM',iv:decode(parts[0])},this.key,decode(parts[1]))
  const m=JSON.parse(new TextDecoder().decode(plain))
  if(room!==this||!Number.isFinite(m.sent))return
  if(this.host){if(Math.abs(Date.now()-m.sent)>120000)return}
  else{
   // A guest's computer clock may be wrong: follow the host's signed clock (newest seen) instead.
   const ahead=m.sent-Date.now()
   if(this.skew===undefined||ahead>this.skew)this.skew=ahead
   else if(ahead<this.skew-120000)return
  }
  this.seen.add(parts[0])
  if(this.seen.size>1024)this.seen.delete(this.seen.values().next().value)
  this.receive(m)
 }
}
