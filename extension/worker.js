// Chrome only allows capturing a tab's audio right after the user invokes the extension on
// that tab (toolbar icon, right-click menu or keyboard shortcut). So the icon opens the panel
// ourselves and, when you're hosting, starts audio sharing from that tab in the same click.
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:false})
chrome.action.onClicked.addListener(tab=>{
 chrome.sidePanel.open({windowId:tab.windowId}).catch(()=>{})
 shareFrom(tab)
})
chrome.commands.onCommand.addListener((cmd,tab)=>{if(cmd==='share-audio'&&tab)shareFrom(tab)})
chrome.runtime.onInstalled.addListener(()=>{
 chrome.contextMenus.create({id:'share-audio',title:'Share this tab’s audio in Listen Together',contexts:['page','audio','video'],
  documentUrlPatterns:['https://open.spotify.com/*','https://music.youtube.com/*','https://www.youtube.com/*','https://soundcloud.com/*']},()=>chrome.runtime.lastError)
})
chrome.contextMenus.onClicked.addListener((info,tab)=>{if(info.menuItemId==='share-audio'&&tab)shareFrom(tab)})
function shareFrom(tab){
 if(!room?.host||room.sharing||!tab?.id)return
 let host='';try{host=new URL(tab.url).hostname}catch{}
 if(tab.id!==room.tab){
  if(host!==room.platform)return
  room.tab=tab.id
 }
 room.status='Starting audio sharing…';render()
 room.startSharing().then(()=>{room.shareError='';room.status='Sharing audio with the room'},e=>{room.shareError=e.message}).finally(render)
}
importScripts('tracks.js','mqtt.min.js','relay.js','queue-store.js','search.js')
const ports=new Set()
// Relay (TURN) details for guests whose network blocks direct links; empty if the server has none.
async function relayServers(){
 try{
  const r=await fetch('https://listen-together-livid.vercel.app/api/ice',{method:'POST',signal:AbortSignal.timeout(4000)})
  const list=r.ok?(await r.json()).iceServers:[]
  return Array.isArray(list)?list:[]
 }catch{return []}
}
let room
function render(){
 const data=room?room.view():{closed:true}
 for(const p of ports)p.postMessage(data)
}
// The music tab asks to be muted while an audio ad plays (Spotify/SoundCloud ads can't be skipped).
const adMutedTabs=new Set()
// Audio sharing runs in an offscreen document (service workers have no WebRTC or audio).
async function audioDoc(){
 const has=(await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']})).length
 if(!has)await chrome.offscreen.createDocument({url:'audio.html',reasons:['USER_MEDIA','AUDIO_PLAYBACK'],justification:'Share the host tab audio with the room over WebRTC'})
}
async function audio(msg){
 await audioDoc()
 const r=await chrome.runtime.sendMessage({to:'audio',...msg})
 if(r?.error)throw Error(r.error)
 return r
}
async function closeAudio(){
 if((await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']})).length)await chrome.offscreen.closeDocument().catch(()=>{})
}
chrome.runtime.onMessage.addListener(m=>{
 if(m.from!=='audio'||!room)return
 if(Number.isFinite(m.delay)){room.audioDelay=Math.max(0,Math.min(3,m.delay));return}
 room.peerState(m.peer,m.state)
})
chrome.runtime.onMessage.addListener((m,sender)=>{
 const id=sender.tab?.id
 if(typeof m.adMute!=='boolean'||!id)return
 chrome.tabs.get(id).then(t=>{
  if(m.adMute&&!t.mutedInfo?.muted){adMutedTabs.add(id);chrome.tabs.update(id,{muted:true})}
  else if(!m.adMute&&adMutedTabs.delete(id))chrome.tabs.update(id,{muted:false})
 }).catch(()=>{})
})
chrome.runtime.onConnect.addListener(p=>{
 if(p.name!=='panel')return
 ports.add(p);p.onDisconnect.addListener(()=>ports.delete(p))
 p.onMessage.addListener(async m=>{
  if(typeof m.search==='string'){
   find(m.search).then(items=>p.postMessage({search:{seq:m.seq,items}}),e=>p.postMessage({search:{seq:m.seq,error:e.message}}))
   return
  }
  try{
   if(m.start&&!room){
    const saved=typeof m.resume==='string'?(await savedRooms()).find(x=>x.invite===m.resume&&x.host&&x.jwk):null
    if(m.resume&&!saved)throw Error('That room is no longer saved here.')
    const r=new Room(m,saved)
    room=r;render()
    if(r.host){
     r.store=new QueueStore()
     await r.store.restore(r).catch(()=>{r.store.failed=true})
     if(room!==r)return
    }
    try{await r.connect(m.invite);if(room===r&&r.host)r.remember()}catch(e){if(room===r)r.close(e.message)}
   }else if(m.leave&&room)await room.leave()
   else if(room)await room.act(m)
  }catch(e){p.postMessage({error:e.message})}
 })
 render()
})
// Closing the music tab no longer ends the room: the host moves to another music tab
// (or waits for one), and a guest simply gets a new tab opened on the next sync.
chrome.tabs.onRemoved.addListener(id=>{
 if(room?.tab!==id)return
 room.tab=null;room.target=null
 if(room.host){room.status='Music tab closed · open any music app to continue';room.state=null;room.snapshot(true)}
 else render()
})
// Song search on the room's platform: YouTube directly; Spotify/SoundCloud through an open tab
// of that site (it reuses the page's sign-in). Guests without such a tab ask the host.
async function find(q,viaHost=true){
 q=String(q).trim().slice(0,120)
 const platform=room?.platform
 if(!q||!platform)throw Error('Join a room to search.')
 if(/youtube\.com$/.test(platform))return ytSearch(q,platform)
 let tabId=room.host?room.tab:null
 if(!tabId)tabId=(await chrome.tabs.query({url:'https://'+platform+'/*'}))[0]?.id
 if(tabId){
  const r=await chrome.tabs.sendMessage(tabId,{search:q}).catch(()=>({error:'Refresh the '+platform.replace(/^open\./,'')+' tab and try again.'}))
  if(r?.error)throw Error(r.error)
  return r.items||[]
 }
 if(!room.host&&viaHost)return room.askHost(q)
 throw Error('Open '+platform.replace(/^open\./,'')+' in a tab to search.')
}
// Fill in a queued song's title, artist and cover from the platform's public oEmbed endpoint
// (used for pasted links and anything added without details).
const oembed={'open.spotify.com':'https://open.spotify.com/oembed?url=','www.youtube.com':'https://www.youtube.com/oembed?format=json&url=',
 'music.youtube.com':'https://www.youtube.com/oembed?format=json&url=','soundcloud.com':'https://soundcloud.com/oembed?format=json&url='}
async function details(url){
 const host=new URL(url).hostname
 const r=await fetch(oembed[host]+encodeURIComponent(url.replace('music.youtube.com','www.youtube.com')),{credentials:'omit',signal:AbortSignal.timeout(8000)})
 if(!r.ok)return {}
 const d=await r.json()
 let title=String(d.title||''),artist=String(d.author_name||'')
 if(host==='soundcloud.com'&&artist&&title.endsWith(' by '+artist))title=title.slice(0,-(' by '+artist).length)
 return meta({title,artist,thumb:d.thumbnail_url})
}
// Rooms you hosted or joined, so you can come back to them (newest first).
async function savedRooms(){
 const {rooms}=await chrome.storage.local.get('rooms')
 return Array.isArray(rooms)?rooms:[]
}
async function saveRoom(entry){
 const list=(await savedRooms()).filter(r=>r.invite!==entry.invite)
 const old=(await savedRooms()).find(r=>r.invite===entry.invite)
 await chrome.storage.local.set({rooms:[{...old,...entry,at:Date.now()},...list].slice(0,8)})
}
const roomTitle=t=>typeof t==='string'?t.replace(/\s+/g,' ').trim().slice(0,40):''
// Optional song details sent with a queue request (from search results).
function meta(m){
 if(!m||typeof m!=='object')return {}
 const out={}
 if(typeof m.title==='string')out.title=m.title.slice(0,150)
 if(typeof m.artist==='string')out.artist=m.artist.slice(0,100)
 if(typeof m.thumb==='string'&&/^https:\/\/(i\d?\.ytimg\.com|i\.scdn\.co|image-cdn-[\w-]+\.spotifycdn\.com|[\w-]+\.sndcdn\.com)\//.test(m.thumb))out.thumb=m.thumb.slice(0,300)
 if(typeof m.length==='string'&&/^[\d:]{1,9}$/.test(m.length))out.length=m.length
 return out
}
class Room extends Relay{
 constructor(m,saved){
  super()
  this.host=m.start==='host';this.tab=m.tab;this.platform=m.platform
  this.name=m.name;this.id=crypto.randomUUID();this.saved=saved
  this.title=roomTitle(saved?.title||m.title)||(this.host?this.name+'’s room':'')
  // Vote to skip: guest ids that want the current song skipped.
  this.skips=new Set();this.skipFor=null
  this.users=new Map([[this.id,{name:this.name,time:Date.now()}]])
  this.queue=[];this.chat=[];this.auto=true;this.offset=0
  // Host controls: what guests may do. banned holds removed guests for this room.
  // private: friends see the host (and guests) as offline; only people given the invite can join.
  this.rules={queue:true,chat:true,control:false,private:saved?saved.private===true:m.private===true};this.banned=new Set()
  // Guests listen through the host's shared audio unless they choose their own music app.
  this.ownPlayer=false;this.asks=new Map()
  this.status='Connecting…';this.last=Date.now()
 }
 remember(){
  if(!this.invite)return
  saveRoom({invite:this.invite,title:this.title,host:this.host,platform:this.platform,private:!!this.rules.private,...(this.host?{jwk:this.jwk}:{})}).catch(()=>{})
 }
 // Guest: true once the host's audio has failed to connect for a while.
 stuck(){return !this.host&&!!this.audio&&!this.ownPlayer&&!this.listening&&!!this.audioSince&&Date.now()-this.audioSince>25000}
 skipNeed(){return Math.floor(Math.max(1,this.users.size-1)/2)+1}
 skipView(){
  if(!this.host)return this.skip||null
  const url=this.state?.url
  if(!url||this.skipFor!==url)return {votes:[],need:this.skipNeed()}
  return {votes:[...this.skips].filter(id=>this.users.has(id)),need:this.skipNeed()}
 }
 members(){
  return [...this.users].map(([id,u])=>({id,name:u.name,playing:!!u.playing,host:this.host?id===this.id:u.host}))
 }
 async local(volume){
  if(!this.host&&this.audio)return
  if(!this.tab)return
  const info=await chrome.tabs.sendMessage(this.tab,{local:true,volume}).catch(()=>null)
  if(!this.sharing)this.volume=info?.volume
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
  const peersUp=this.host?[...(this.peers||new Map()).values()].filter(p=>p.state==='connected').length:0
  return {stuck:this.stuck(),blocked:this.host?[...(this.peers||new Map()).values()].filter(p=>p.fails>1&&p.state!=='connected').length:0,audioDelay:!this.host&&this.listening&&!this.ownPlayer?this.audioDelay||0:0,key:this.invite,title:this.title,skip:this.skipView(),ownPlayer:!!this.ownPlayer,shareError:this.sharing?'':this.shareError||'',rules:this.rules,sharing:!!this.sharing,audio:!!this.audio,listening:!!this.listening,peersUp,storage:this.store?.failed?"Session only":this.store?.ready?"Atlas queue":"",volume:this.volume,members:this.members(),host,invite:host?invite:null,platform,state,status,queue,chat,auto,reaction,id,offset,online,
   names:[...this.users.values()].map(u=>u.name)}
 }
 close(error){
  if(room!==this)return
  room=null;clearInterval(this.timer);this.endLinks();closeAudio()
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
  if(Number.isFinite(action.volume)&&!this.host&&this.audio){
   this.volume=Math.max(0,Math.min(100,action.volume));render()
   return audio({type:'volume',volume:this.volume/100}).catch(()=>{})
  }
  if(Number.isFinite(action.volume)&&this.host&&this.sharing){
   this.volume=Math.max(0,Math.min(100,action.volume));render()
   return audio({type:'volume',volume:this.volume/100}).catch(()=>{})
  }
  if(Number.isFinite(action.volume))return this.local(action.volume)
  if(action.retryAudio===true&&!this.host){
   this.audioSince=Date.now()
   this.publish({id:this.id,name:this.name,retry:true})
   return render()
  }
  if(typeof action.ownPlayer==='boolean'&&!this.host){
   this.ownPlayer=action.ownPlayer;this.target=null
   this.audioSince=Date.now()
   this.publish({id:this.id,name:this.name,own:this.ownPlayer,...(this.ownPlayer?{}:{retry:true})})
   if(this.ownPlayer){this.listening=false;closeAudio();if(this.state&&this.valid(this.state.url))this.follow()}
   else{this.playing=false;if(this.tab)chrome.tabs.sendMessage(this.tab,{transport:'pause'}).catch(()=>{})}
   return render()
  }
  if(typeof action.share==='boolean'){
   if(!this.host)throw Error('Only the host can share audio.')
   return action.share?this.startSharing():this.stopSharing()
  }
  if(['toggle','next','prev'].includes(action.transport)){
   if(this.host)return this.transport(action.transport)
   if(!this.rules.control)throw Error('Only the host controls playback.')
   if(!this.online)throw Error('Reconnecting. Try again shortly.')
   return this.publish({id:this.id,name:this.name,action:{transport:action.transport}})
  }
  if(action.rules&&typeof action.rules==='object'){
   if(!this.host)throw Error('Only the host can change room settings.')
   for(const k of ['queue','chat','control','private'])if(typeof action.rules[k]==='boolean')this.rules[k]=action.rules[k]
   this.remember()
   return this.snapshot(true)
  }
  if(action.resync===true){
   // Fresh position now: the host re-reads the player; a guest re-measures the clock offset.
   if(this.host){this.fullAt=0;if(!this.busy)this.tick()}
   else{this.pingAt=0;this.best=Infinity;this.tick()}
   return
  }
  if(typeof action.title==='string'){
   if(!this.host)throw Error('Only the host can rename the room.')
   this.title=roomTitle(action.title)||this.name+'’s room';this.remember()
   return this.snapshot(true)
  }
  if(typeof action.kick==='string'){
   if(!this.host)throw Error('Only the host can remove people.')
   if(action.kick===this.id)return
   this.banned.add(action.kick);this.users.delete(action.kick)
   if(this.peers?.has(action.kick)){this.peers.delete(action.kick);audio({type:'close',peer:action.kick}).catch(()=>{})}
   this.publish({kick:action.kick})
   return this.snapshot(true)
  }
  if(!this.online)throw Error('Reconnecting. Try again shortly.')
  if(this.host)this.receive({id:this.id,name:this.name,action},true)
  else this.publish({id:this.id,name:this.name,action})
 }
 snapshot(full=false){
  const {state,platform}=this
  const packet={state,platform,audio:!!this.sharing,now:Date.now(),skip:this.skipView()}
  if(full)Object.assign(packet,{title:this.title,rules:this.rules,members:this.members(),queue:this.queue,chat:this.chat,auto:this.auto,names:[...this.users.values()].map(u=>u.name),reaction:this.reaction})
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
   if(m.kick){if(m.kick===this.id)this.close('The host removed you from the room.');return}
   if(m.found){const a=this.asks.get(m.found.n);if(m.found.to===this.id&&a){this.asks.delete(m.found.n);m.found.error?a.no(Error(m.found.error)):a.ok(Array.isArray(m.found.items)?m.found.items.slice(0,8):[])};return}
   if(m.rtc){if(m.rtc.to===this.id&&!this.ownPlayer)this.acceptAudio(m.rtc);return}
   if(m.skip&&Array.isArray(m.skip.votes)&&Number.isInteger(m.skip.need))this.skip={votes:m.skip.votes.filter(v=>typeof v==='string').slice(0,12),need:m.skip.need}
   if(typeof m.title==='string'&&roomTitle(m.title)!==this.title||!this.remembered&&m.names){
    if(typeof m.title==='string')this.title=roomTitle(m.title)
    this.remembered=true;this.remember()
   }
   if(m.rules&&typeof m.rules==='object')this.rules={queue:m.rules.queue!==false,chat:m.rules.chat!==false,control:m.rules.control===true,private:m.rules.private===true}
   if(!sites.includes(m.platform))return
   if(this.platform&&m.platform!==this.platform)this.target=null
   this.platform=m.platform
   if(typeof m.audio==='boolean'&&m.audio!==this.audio){
    this.audio=m.audio;this.audioSince=Date.now()
    if(this.audio&&this.tab)chrome.tabs.sendMessage(this.tab,{transport:'pause'}).catch(()=>{})
    if(!this.audio){this.playing=false;closeAudio()}
   }
   if(m.names){
    this.users=m.members?new Map(m.members.map(u=>[u.id,u])):new Map(m.names.map((name,i)=>[i,{name}]))
    this.queue=m.queue;this.auto=m.auto;this.chat=m.chat;this.reaction=m.reaction
   }
   if(!this.ownPlayer&&!this.audio){
    this.state=m.state?.title?m.state:null
    this.status='Waiting for the host to share audio'
   }else if(!this.ownPlayer){
    this.volume??=100
    this.state=m.state?.title?m.state:null
    this.status=this.audioStatus()
   }else if(m.state&&this.valid(m.state.url)){
    this.state=m.state
    this.follow()
   }else{this.state=m.state?.title?m.state:null;this.status=this.state?'Matching host track…':'Waiting for the host to play music'}
   render();return
  }
  const {id,action:a}=m
  if(typeof id!=='string'||id.length>40||(!local&&id===this.id))return
  if(this.banned.has(id)){if(m.ping)this.publish({kick:id});return}
  if(m.leave){this.users.delete(id);this.snapshot(true);return}
  if(typeof m.name!=='string'||(!this.users.has(id)&&this.users.size>=12))return
  const name=m.name.slice(0,24)
  this.users.set(id,{name,time:Date.now(),playing:typeof m.playing==="boolean"?m.playing:this.users.get(id)?.playing,own:typeof m.own==='boolean'?m.own:this.users.get(id)?.own})
  if(m.ping)this.publish({pong:m.ping,to:id,now:Date.now()})
  if(m.search&&!local&&typeof m.search.q==='string'){
   const u=this.users.get(id);if(Date.now()-(u.searchAt||0)<1500)return;u.searchAt=Date.now()
   find(m.search.q,false).then(items=>this.publish({found:{to:id,n:m.search.n,items}}),e=>this.publish({found:{to:id,n:m.search.n,error:e.message}}))
   return
  }
  if(m.retry&&!local){const p=this.peers?.get(id);if(p&&Date.now()-p.started>4000)this.peers.delete(id);return}
  if(m.rtc&&!local&&typeof m.rtc.sdp==='string'&&this.sharing){audio({type:'answer',peer:id,sdp:m.rtc.sdp,n:m.rtc.n}).catch(()=>{});return}
  if(a){
   if(!local&&a.transport&&this.rules.control&&['toggle','next','prev'].includes(a.transport))this.transport(a.transport).catch(()=>{})
   if(typeof a.chat==='string'&&a.chat.trim()&&(local||this.rules.chat)){
    this.chat.push({name,text:a.chat.trim().slice(0,300)})
    this.chat=this.chat.slice(-30)
   }
   if(a.skip===true&&this.state?.url){
    if(local)this.transport('next').catch(()=>{})
    else{
     if(this.skipFor!==this.state.url){this.skipFor=this.state.url;this.skips=new Set()}
     this.skips.has(id)?this.skips.delete(id):this.skips.add(id)
     if([...this.skips].filter(v=>this.users.has(v)).length>=this.skipNeed()){
      this.skips=new Set();this.status='The room voted to skip'
      this.chat.push({name:'Listen Together',text:'Skipped by vote',system:true});this.chat=this.chat.slice(-30)
      this.transport('next').catch(()=>{})
     }
    }
   }
   if(Number.isInteger(a.react)&&a.react>=0&&a.react<12)this.reaction={name,index:a.react,at:Date.now()}
   if((local||this.rules.queue)&&this.valid(a.request)&&this.queue.length<30&&!this.queue.some(q=>q.url===a.request))
    this.queue.push({name,url:a.request,id:crypto.randomUUID(),votes:[],order:Date.now(),...meta(a.meta)})
   const q=this.queue.find(q=>q.id===a.item)
   if(q&&a.vote&&(local||this.rules.queue)){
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
 askHost(q){
  return new Promise((ok,no)=>{
   const n=Math.random().toString(36).slice(2,10)
   this.asks.set(n,{ok,no})
   this.publish({id:this.id,name:this.name,search:{q,n}})
   setTimeout(()=>{if(this.asks.delete(n))no(Error('The host didn’t answer. Try again.'))},12000)
  })
 }
 transport(kind){
  if(kind==='next'&&this.queue.length)return this.advance(this.queue[0])
  if(!this.tab)throw Error('Open a music tab first.')
  return chrome.tabs.sendMessage(this.tab,{transport:kind}).then(ok=>{if(!ok)throw Error('That control is not available on this player.')},e=>{throw Error(e.message.includes('control')?e.message:'Refresh the player tab and try again.')})
 }
 // Host: look up missing names/covers for queued songs, once each.
 enrich(){
  for(const q of this.queue){
   if((q.title&&q.thumb)||q.looked)continue
   q.looked=true
   details(q.url).then(d=>{
    if(!this.queue.includes(q))return
    if(!q.title&&d.title)q.title=d.title
    if(!q.artist&&d.artist)q.artist=d.artist
    if(!q.thumb&&d.thumb)q.thumb=d.thumb
    if(d.title||d.thumb)this.snapshot(true)
   }).catch(()=>{})
  }
 }
 valid(url){return typeof url==='string'&&track(url)===url&&new URL(url).hostname===this.platform}
 // --- Audio sharing (host streams its tab audio; guests just listen) ---
 async startSharing(){
  if(!this.tab)throw Error('Open a music tab first.')
  const streamId=await chrome.tabCapture.getMediaStreamId({targetTabId:this.tab}).catch(e=>{
   throw Error(/invoked|activeTab|permission/i.test(e.message)?'Go to your music tab and click the Listen Together icon in the toolbar — sharing starts automatically.':e.message)
  })
  const level=Number.isFinite(this.volume)?this.volume:100
  const relays=relayServers()
  await audio({type:'capture',streamId,volume:level/100})
  this.ice=await relays;this.iceAt=Date.now()
  this.sharing=true;this.peers=new Map();this.volume=level
  // The player itself goes to 100% so guests get the full signal; each guest has their own slider.
  chrome.tabs.sendMessage(this.tab,{local:true,volume:100}).catch(()=>{})
  this.snapshot(true)
 }
 async stopSharing(){
  const was=this.sharing
  this.sharing=false;this.peers=new Map()
  await closeAudio()
  if(was&&this.tab&&Number.isFinite(this.volume))chrome.tabs.sendMessage(this.tab,{local:true,volume:this.volume}).catch(()=>{})
  this.snapshot(true)
 }
 async offerAudio(){
  if(!this.sharing)return
  // Relay logins last 12 hours; renew well before that, or sooner if the server had none to give.
  if(Date.now()-this.iceAt>(this.ice?.length?6*3600000:10*60000)){this.iceAt=Date.now();relayServers().then(l=>{if(l.length)this.ice=l})}
  for(const id of this.users.keys()){
   if(id===this.id)continue
   const p=this.peers.get(id)
   // Playing in their own music app: nothing to send.
   if(this.users.get(id).own){if(p){this.peers.delete(id);audio({type:'close',peer:id}).catch(()=>{})}continue}
   // Long-distance links can take a while: give each attempt 30 s, but retry soon after a failure.
   if(p&&(p.state==='connected'||Date.now()-p.at<(p.state==='connecting'?30000:p.state==='disconnected'?8000:3000)))continue
   const n=crypto.randomUUID().slice(0,8),ice=this.ice||[]
   this.peers.set(id,{state:'connecting',at:Date.now(),started:Date.now(),fails:p?(p.fails||0)+1:0})
   audio({type:'offer',peer:id,n,ice}).then(r=>this.publish({rtc:{to:id,sdp:r.sdp,n,ice}})).catch(()=>this.peers.delete(id))
  }
  for(const id of this.peers.keys())if(!this.users.has(id)){this.peers.delete(id);audio({type:'close',peer:id}).catch(()=>{})}
 }
 audioStatus(){
  return this.listening?'Listening to the host’s audio':this.stuck()?'Can’t reach the host’s audio · still trying':'Connecting to the host’s audio…'
 }
 async acceptAudio({sdp,n,ice}){
  if(typeof sdp!=='string')return
  try{
   const r=await audio({type:'accept',sdp,ice,volume:(this.volume??100)/100})
   this.publish({id:this.id,name:this.name,rtc:{sdp:r.sdp,n}})
  }catch(e){this.status='Audio connection failed · '+e.message;render()}
 }
 peerState(peer,state){
  if(this.host){const p=this.peers?.get(peer);if(p){p.state=state;p.at=Date.now();if(state==='connected')p.fails=0};render();return}
  const was=this.listening
  this.listening=state==='connected';this.playing=this.listening
  if(was&&!this.listening)this.audioSince=Date.now()
  this.status=this.audioStatus();render()
 }
 // Host: if the music tab is gone or idle while another music tab is playing, move the room there.
 async findTab(){
  if(Date.now()-(this.lookedAt||0)<2500)return
  this.lookedAt=Date.now()
  const current=this.tab?await chrome.tabs.get(this.tab).catch(()=>null):null
  const okUrl=u=>{try{return sites.includes(new URL(u).hostname)}catch{return false}}
  if(current&&okUrl(current.url)&&current.audible)return
  const tabs=(await chrome.tabs.query({url:sites.map(h=>'https://'+h+'/*')})).filter(t=>okUrl(t.url)&&t.id!==this.tab)
  const next=tabs.find(t=>t.audible)||(!current||!okUrl(current.url)?tabs.sort((a,b)=>(b.lastAccessed||0)-(a.lastAccessed||0))[0]:null)
  if(!next)return
  const ready=await chrome.tabs.sendMessage(next.id,{read:true}).then(()=>true,()=>false)
  if(!ready)return
  const wasSharing=this.sharing
  if(wasSharing)await this.stopSharing().catch(()=>{})
  this.tab=next.id;this.shareTried=false
  const platform=new URL(next.url).hostname
  if(platform!==this.platform){this.platform=platform;this.queue=this.queue.filter(q=>this.valid(q.url));this.pending=null}
  this.state=null;this.status='Switched to '+platform.replace(/^(www|open)\./,'')
  if(wasSharing)this.status+=' · turn audio sharing on again'
  this.snapshot(true)
 }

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
   // A host who drops out (closed browser, lost Wi-Fi) can resume the same room: keep waiting.
   if(Date.now()-this.last>15*60000)return this.close('The host hasn’t come back. Rejoin from Your rooms later.')
   if(Date.now()-this.last>20000){this.status='Host is offline · waiting for them to come back';render()}
   else if(Date.now()-this.last>6000){this.status='Waiting for host…';render()}
   if(!this.pingAt||Date.now()-this.pingAt>9000){
    this.pingAt=Date.now()
    this.publish({id:this.id,name:this.name,playing:this.playing,own:this.ownPlayer,ping:this.pingAt})
   }
   return
  }
  if(this.busy)return
  this.enrich()
  await this.findTab().catch(()=>{})
  if(!this.sharing&&!this.shareTried&&this.tab){
   this.shareTried=true
   this.startSharing().then(()=>{this.shareError=''},e=>{this.shareError=e.message;render()})
  }
  if(this.sharing){
   const t=this.tab&&await chrome.tabs.get(this.tab).catch(()=>null)
   if(!t)await this.stopSharing().catch(()=>{})
   else this.offerAudio()
  }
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
     this.state={...s,url,at:Number.isFinite(s.at)&&Math.abs(Date.now()-s.at)<5000?s.at:Date.now()};this.snapshot(true)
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
    this.state={...s,url,at:Number.isFinite(s.at)&&Math.abs(Date.now()-s.at)<5000?s.at:Date.now()}
    if(this.platform==='open.spotify.com'&&this.canvasFor!==url){
     this.canvasFor=url;this.canvasUrl=''
     chrome.tabs.sendMessage(this.tab,{canvas:url}).then(u=>{if(this.canvasFor===url&&typeof u==='string'){this.canvasUrl=u;this.snapshot(true)}}).catch(()=>{})
    }
    if(this.canvasFor===url&&this.canvasUrl)this.state.canvas=this.canvasUrl
    this.status=(s.paused?'Paused':'Playing')+' · '+this.platform
    if(this.auto&&ended&&this.queue.length)this.advance(this.queue[0])
   }else if(s.title&&this.platform==='open.spotify.com'){
    this.state={...s,url:null,at:Date.now()}
    this.status='Matching Spotify track · guests will sync once matched'
   }else{this.status='Start a track in the original tab';this.state=null}
  }catch{this.status=this.tab?'Waiting for the music tab':'Open any music app to continue'}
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
   if(this.target&&current?.status==='complete'&&(!current.url||new URL(current.url).hostname!==this.platform)){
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
