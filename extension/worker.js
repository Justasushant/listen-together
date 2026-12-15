chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true})
importScripts('tracks.js','mqtt.min.js','relay.js','queue-store.js')
const ports=new Set()
let room
function render(){
 const data=room?room.view():{closed:true}
 for(const p of ports)p.postMessage(data)
}
chrome.runtime.onConnect.addListener(p=>{
 if(p.name!=='panel')return
 ports.add(p);p.onDisconnect.addListener(()=>ports.delete(p))
 p.onMessage.addListener(async m=>{
  try{
   if(m.start&&!room){
    const r=new Room(m)
    room=r;render()
    if(r.host){
     r.store=new QueueStore()
     await r.store.restore(r).catch(()=>{r.store.failed=true})
     if(room!==r)return
    }
    try{await r.connect(m.invite)}catch(e){if(room===r)r.close(e.message)}
   }else if(m.leave&&room)await room.leave()
   else if(room)room.act(m)
  }catch(e){p.postMessage({error:e.message})}
 })
 render()
})
chrome.tabs.onRemoved.addListener(id=>{
 if(room?.tab===id)room.leave()
})
class Room extends Relay{
 constructor(m){
  super()
  this.host=m.start==='host';this.tab=m.tab;this.platform=m.platform
  this.name=m.name;this.id=crypto.randomUUID()
  this.users=new Map([[this.id,{name:this.name,time:Date.now()}]])
  this.queue=[];this.chat=[];this.auto=true;this.offset=0
  this.status='Connecting…';this.last=Date.now()
 }
 members(){
  return [...this.users].map(([id,u])=>({id,name:u.name,playing:!!u.playing,host:this.host?id===this.id:u.host}))
 }
 async local(volume){
  if(!this.tab)return
  const info=await chrome.tabs.sendMessage(this.tab,{local:true,volume}).catch(()=>null)
  this.volume=info?.volume
  const playing=!!info?.playing&&(this.host||track(info.url)===this.state?.url)
  if(this.host){
   const me=this.users.get(this.id)
   if(me.playing!==playing){me.playing=playing;this.snapshot(true)}
  }else if(this.playing!==playing){
   this.playing=playing;this.publish({id:this.id,name:this.name,playing})
  }
  render()
 }
 view(){
  const {host,invite,platform,state,status,queue,chat,auto,reaction,id,offset,online}=this
  return {storage:this.store?.failed?"Session only":this.store?.ready?"Atlas queue":"",volume:this.volume,members:this.members(),host,invite:host?invite:null,platform,state,status,queue,chat,auto,reaction,id,offset,online,
   names:[...this.users.values()].map(u=>u.name)}
 }
 close(error){
  if(room!==this)return
  room=null;clearInterval(this.timer);this.client?.end(true)
  render()
  if(error)for(const p of ports)p.postMessage({error})
 }
 async leave(){
  if(this.ending)return
  this.ending=true
  await Promise.race([this.publish(this.host?{end:true}:{id:this.id,leave:true}),new Promise(r=>setTimeout(r,800))]).catch(()=>{})
  this.close()
 }
 act(action){
  if(Number.isFinite(action.volume))return this.local(action.volume)
  if(!this.online)throw Error('Reconnecting. Try again shortly.')
  if(this.host)this.receive({id:this.id,name:this.name,action},true)
  else this.publish({id:this.id,name:this.name,action})
 }
 snapshot(full=false){
  const {state,platform}=this
  const packet={state,platform,now:Date.now()}
  if(full)Object.assign(packet,{members:this.members(),queue:this.queue,chat:this.chat,auto:this.auto,names:[...this.users.values()].map(u=>u.name),reaction:this.reaction})
  this.store?.save(this);this.publish(packet);render()
 }
 receive(m,local=false){
  if(!this.host){
   this.last=Date.now()
   if(m.end)return this.close('Host ended the room.')
   if(m.pong){
    if(m.to===this.id){
     const latency=Date.now()-m.pong
     if(latency<(this.best||Infinity)){this.best=latency;this.offset=m.now+latency/2-Date.now()}
    }
    return
   }
   if(!sites.includes(m.platform)||this.platform&&m.platform!==this.platform)return
   this.platform=m.platform
   if(m.names){
    this.users=m.members?new Map(m.members.map(u=>[u.id,u])):new Map(m.names.map((name,i)=>[i,{name}]))
    this.queue=m.queue;this.auto=m.auto;this.chat=m.chat;this.reaction=m.reaction
   }
   if(m.state&&this.valid(m.state.url)){
    this.state=m.state
    this.follow()
   }else{this.state=m.state?.title?m.state:null;this.status=this.state?'Matching host track…':'Waiting for the host to play music'}
   render();return
  }
  const {id,action:a}=m
  if(typeof id!=='string'||id.length>40||(!local&&id===this.id))return
  if(m.leave){this.users.delete(id);this.snapshot(true);return}
  if(typeof m.name!=='string'||(!this.users.has(id)&&this.users.size>=12))return
  const name=m.name.slice(0,24)
  this.users.set(id,{name,time:Date.now(),playing:typeof m.playing==="boolean"?m.playing:this.users.get(id)?.playing})
  if(m.ping)this.publish({pong:m.ping,to:id,now:Date.now()})
  if(a){
   if(typeof a.chat==='string'&&a.chat.trim()){
    this.chat.push({name,text:a.chat.trim().slice(0,300)})
    this.chat=this.chat.slice(-30)
   }
   if(Number.isInteger(a.react)&&a.react>=0&&a.react<5)this.reaction={name,index:a.react,at:Date.now()}
   if(this.valid(a.request)&&this.queue.length<30&&!this.queue.some(q=>q.url===a.request))
    this.queue.push({name,url:a.request,id:crypto.randomUUID(),votes:[],order:Date.now()})
   const q=this.queue.find(q=>q.id===a.item)
   if(q&&a.vote){
    q.votes=q.votes.includes(id)?q.votes.filter(v=>v!==id):[...q.votes,id]
    this.queue.sort((x,y)=>y.votes.length-x.votes.length||x.order-y.order)
   }
   if(local){
    if(typeof a.auto==='boolean')this.auto=a.auto
    if(q&&a.remove)this.queue=this.queue.filter(x=>x!==q)
    if(q&&a.play)this.advance(q)
   }
  }
  this.snapshot(true)
 }
 valid(url){return typeof url==='string'&&track(url)===url&&new URL(url).hostname===this.platform}
 async advance(q){
  if(this.pending||!q)return
  this.pending={q,since:Date.now()};this.status='Opening the next track…';if(this.state)this.state.paused=true;render()
  try{
   const t=await chrome.tabs.get(this.tab)
   if(!t.url||new URL(t.url).hostname!==this.platform)throw Error()
   await chrome.tabs.update(this.tab,{url:q.url})
  }catch{this.pending=null;this.status='Return to your original music tab';render()}
 }
 async tick(){
  if(this.online&&!this.ending&&room===this)this.local()
  if(!this.online||this.ending||room!==this)return
  if(!this.host){
   if(Date.now()-this.last>60000)return this.close('Host unavailable. Check your invite.')
   if(Date.now()-this.last>6000){this.status='Waiting for host…';render()}
   if(!this.pingAt||Date.now()-this.pingAt>9000){
    this.pingAt=Date.now()
    this.publish({id:this.id,name:this.name,playing:this.playing,ping:this.pingAt})
   }
   return
  }
  if(this.busy)return
  this.busy=true
  try{
   for(const [id,u] of this.users)if(id!==this.id&&Date.now()-u.time>30000)this.users.delete(id)
   const s=await chrome.tabs.sendMessage(this.tab,{read:true})
   const url=track(s.url)
   if(s.ad){
    this.status='Ad break · room paused'
    if(this.pending)this.pending.since=Date.now()
    if(this.state)this.state={...this.state,paused:true,ad:true}
   }else if(this.pending){
    const {q,since}=this.pending
    if(url===q.url&&!s.paused){
     this.queue=this.queue.filter(x=>x!==q);this.pending=null
     this.state={...s,url,at:Date.now()};this.snapshot(true)
    }else if(Date.now()-since>45000){
     this.pending=null;this.state=null;this.auto=false;this.status='Press play or retry the queued song';this.snapshot(true)
    }else{
     this.status='Starting request · click Play if needed'
     await chrome.tabs.sendMessage(this.tab,{start:q.url})
    }
   }else if(this.valid(url)){
    const prev=this.state
    const nearEnd=prev&&!prev.paused&&prev.duration-prev.pos<2.5
    const ended=s.ended||s.pos>=s.duration||nearEnd&&(prev.url!==url||s.pos<1||s.paused&&s.duration-s.pos<=1)
    this.state={...s,url,at:Date.now()}
    this.status=(s.paused?'Paused':'Playing')+' · '+this.platform
    if(this.auto&&ended&&this.queue.length)this.advance(this.queue[0])
   }else if(s.title&&this.platform==='open.spotify.com'){
    this.state={...s,url:null,at:Date.now()}
    this.status='Matching Spotify track · guests will sync once matched'
   }else{this.status='Start a track in the original tab';this.state=null}
  }catch{this.status='Waiting for the original tab'}
  finally{
   this.busy=false
   if(this.pending&&this.state)this.state.paused=true
   if(this.pending&&Date.now()-this.pending.since>50000){
    this.pending=null;this.auto=false;this.status='Player unavailable · retry the request'
   }
   this.snapshot(!this.fullAt||Date.now()-this.fullAt>10000)
   if(!this.fullAt||Date.now()-this.fullAt>10000)this.fullAt=Date.now()
  }
 }
 async follow(){
  if(this.busy)return
  this.busy=true
  try{
   const s=this.state
   const current=this.tab?await chrome.tabs.get(this.tab):null
   if(current?.status==='complete'&&(!current.url||new URL(current.url).hostname!==this.platform)){
    this.status='Return to the music tab';return
   }
   if(this.target!==s.url||current?.status==='complete'&&track(current.url)&&track(current.url)!==s.url){
    const t=this.tab?await chrome.tabs.update(this.tab,{url:s.url}):await chrome.tabs.create({url:s.url})
    this.tab=t.id;this.target=s.url;this.status='Opening '+this.platform;return
   }
   const pos=s.pos+(s.paused?0:Math.max(0,Date.now()+this.offset-s.at)*s.rate/1000)
   const result=await chrome.tabs.sendMessage(this.tab,{sync:{...s,pos:Math.min(pos,s.duration)}})
   this.status=s.ad?'Host ad break · waiting':result
  }catch{this.status='Loading · sign in and press play if needed'}
  finally{this.busy=false;render()}
 }
}
