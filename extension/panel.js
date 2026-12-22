const el=id=>document.getElementById(id),error=t=>el('error').textContent=t
const symbols=['❤️','🔥','✨','👍','😂','🎉','👏','😮','🥹','💃','🎶','🙌'],emoteNames=['Love','Fire','Sparkle','Like','Laugh','Party','Clap','Wow','Touched','Dance','Vibes','Raise hands']
let roomKey=null,roomName='',nowKey='',asked={},answered=new Set()
let rules={queue:true,chat:true,control:false},account=null,lastMe=null,roomInvite=null,roomTitle=''
let unread=0,prevChat=null,snackTimer,searchTimer,searchSeq=0
let audioDelay=0
let host,invite,platform,state,offset,auto,liveTimer,lastReaction,queueKey,chatKey,current='player',lastQueue=[],volumeUntil=0

function theme(dark){
 document.documentElement.classList.toggle('dark',dark)
 el('theme').textContent=dark?'☾':'☼'
 localStorage.dark=String(dark)
}
theme(localStorage.dark==='true')
el('theme').onclick=()=>theme(localStorage.dark!=='true')

const NS='http://www.w3.org/2000/svg'
function icon(id){
 const s=document.createElementNS(NS,'svg'),u=document.createElementNS(NS,'use')
 s.setAttribute('class','ic');u.setAttribute('href','#'+id);s.append(u);return s
}
function setIcon(button,id){button.querySelector('use').setAttribute('href','#'+id)}
const hue=t=>[...String(t)].reduce((h,c)=>(h*31+c.charCodeAt(0))%360,7)
const paint=(node,t)=>{const h=hue(t);node.style.background=`linear-gradient(145deg,hsl(${h} 65% 58%),hsl(${(h+40)%360} 70% 38%))`}
function avatar(name){const a=document.createElement('div');a.className='avatar';a.textContent=(name||'?').trim()[0]?.toUpperCase()||'?';paint(a,name);return a}

function tab(name){
 current=name
 document.querySelectorAll('.page').forEach(p=>p.hidden=p.dataset.page!==name)
 document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab===name))
 document.querySelectorAll('#tabs [data-tab]').forEach(b=>setIcon(b,'t-'+b.dataset.tab+(b.dataset.tab===name?'-f':'')))
 el('hero').hidden=name!=='player';el('chat').hidden=name!=='chat'
 el('miniWrap').classList.toggle('overlay',name==='player')
 document.querySelector('.scroll').scrollTop=0
 collapse()
 if(name==='chat'){scrollChat();unread=0;badge();el('snack').hidden=true}
}
// On the Player tab the cover stays put and the sheet slides over it; once it has covered
// most of the cover, the compact now-playing bar appears on top like on the other tabs.
function collapse(){
 const sc=document.querySelector('.scroll'),wrap=el('miniWrap')
 if(current!=='player'){wrap.hidden=false;wrap.classList.remove('show');return}
 const show=sc.scrollTop>el('hero').offsetHeight-150
 wrap.hidden=false;wrap.classList.toggle('show',show)
 el('hero').style.setProperty('--fade',Math.min(1,sc.scrollTop/Math.max(1,el('hero').offsetHeight-150)))
}
document.querySelector('.scroll').addEventListener('scroll',collapse,{passive:true})
const scrollChat=()=>{const s=document.querySelector('.scroll');s.scrollTop=s.scrollHeight}
document.querySelectorAll('[data-tab],[data-go]').forEach(b=>b.onclick=()=>tab(b.dataset.tab||b.dataset.go))

el('name').value=localStorage.user||''
chrome.declarativeNetRequest.getEnabledRulesets().then(ids=>el('ads').checked=ids.includes('ads'))
el('ads').onchange=()=>{
 const on=el('ads').checked
 chrome.declarativeNetRequest.updateEnabledRulesets(on?{enableRulesetIds:['ads']}:{disableRulesetIds:['ads']})
 chrome.storage.local.set({adblock:on})
}

async function copyInvite(){
 const label=el('invite2').querySelector('span')
 try{await navigator.clipboard.writeText(invite);label.textContent='Invite copied';setTimeout(()=>label.textContent='Invite people',1600)}
 catch{prompt('Copy invite',invite)}
}
el('copy').onclick=el('invite2').onclick=copyInvite

symbols.forEach((s,react)=>{
 const b=document.createElement('button');b.className='emote';b.setAttribute('aria-label',emoteNames[react]);b.title=emoteNames[react]
 b.textContent=s;b.onclick=()=>{send({react});b.classList.remove('pop');void b.offsetWidth;b.classList.add('pop')}
 el('emotes').append(b)
})

el('volBtn').onclick=e=>{
 e.stopPropagation()
 const open=el('volPop').hidden
 el('volPop').hidden=!open;el('volBtn').setAttribute('aria-expanded',open);el('volBtn').classList.toggle('active',open)
}
document.addEventListener('click',e=>{
 if(!el('volPop').hidden&&!el('volPop').contains(e.target)){el('volPop').hidden=true;el('volBtn').classList.remove('active');el('volBtn').setAttribute('aria-expanded','false')}
})
// Meet / YouTube style: each reaction floats up from the bottom with the sender's name.
function floatReaction(emoji,name){
 const box=el('floaters'),f=document.createElement('div');f.className='floater'
 const e=document.createElement('span');e.className='fe';e.textContent=emoji
 const n=document.createElement('span');n.className='fn';n.textContent=name
 f.append(e,n)
 f.style.left=(8+Math.random()*58)+'%'
 f.style.setProperty('--drift',(Math.random()*60-30)+'px')
 f.style.setProperty('--dur',(2.6+Math.random()*.8)+'s')
 f.onanimationend=()=>f.remove()
 box.append(f)
 while(box.children.length>14)box.firstChild.remove()
}
// Drag (or scroll the wheel) to slide the emoji dock sideways; a real drag doesn't send a reaction.
;(()=>{
 const d=el('emotes');let down=null,moved=false
 d.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse')return;down={x:e.clientX,left:d.scrollLeft};moved=false})
 window.addEventListener('pointermove',e=>{
  if(!down)return
  const dx=e.clientX-down.x
  if(Math.abs(dx)>4){moved=true;d.classList.add('dragging')}
  d.scrollLeft=down.left-dx
 })
 window.addEventListener('pointerup',()=>{down=null;setTimeout(()=>d.classList.remove('dragging'),0)})
 d.addEventListener('click',e=>{if(moved){e.stopPropagation();e.preventDefault();moved=false}},true)
 d.addEventListener('wheel',e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)&&d.scrollWidth>d.clientWidth){d.scrollLeft+=e.deltaY;e.preventDefault()}},{passive:false})
})()
el('toggle').onclick=el('mini-toggle').onclick=()=>send({transport:'toggle'})
el('next').onclick=()=>send(host||rules.control?{transport:'next'}:{skip:true})
el('skipVote').onclick=()=>send({skip:true})
el('prev').onclick=()=>send({transport:'prev'})

// Turn share links (youtu.be, m.youtube.com, shorts, music/www YouTube) into the room's full track link.
function normalizeLink(raw){
 let u;try{u=new URL(raw.trim().replace(/^(?!https?:)/,'https://'))}catch{return raw}
 const h=u.hostname.replace(/^(www\.|m\.)/,'')
 let id
 if(h==='youtu.be')id=u.pathname.split('/')[1]
 else if(h==='youtube.com'||h==='music.youtube.com')id=u.searchParams.get('v')||(u.pathname.match(/^\/(shorts|live|embed)\/([\w-]{11})/)||[])[2]
 if(id&&/^[\w-]{11}$/.test(id))return 'https://'+(platform==='music.youtube.com'?'music.youtube.com':'www.youtube.com')+'/watch?v='+id
 if(h==='soundcloud.com')return 'https://soundcloud.com'+u.pathname
 return u.href
}
function linkHelp(raw){
 let u;try{u=new URL(raw.trim())}catch{return 'That is not a link. Paste a song link that starts with https://'}
 const where=(platform||'').replace(/^(www|open)\./,'')
 if(u.hostname==='spotify.link'||u.hostname==='on.soundcloud.com')return 'Short share links can’t be opened here. Open the song in the browser and copy the link from the address bar.'
 const fam=x=>/youtu/.test(x)?'yt':x
 if(fam(u.hostname)!==fam(platform))return 'This room plays on '+where+'. Paste a song link from '+where+'.'
 if(/\/(album|playlist|artist|show|episode|sets)\//.test(u.pathname)||u.searchParams.get('list')&&!u.searchParams.get('v'))return 'That is an album or playlist link. Open one song, then use Share → Copy song link.'
 return 'Paste a link to a single song.'
}
el('form').onsubmit=e=>{
 e.preventDefault()
 if(!isLink(el('request').value)){
  const first=el('results').querySelector('.result')
  if(first)return first.click()
  return error('Type a song name and pick a result, or paste a song link.')
 }
 const url=track(normalizeLink(el('request').value))
 if(!url||new URL(url).hostname!==platform)return error(linkHelp(el('request').value))
 send({request:url});el('request').value='';error('')
}
el('autoSwitch').onchange=()=>send({auto:el('autoSwitch').checked})

el('share').onchange=()=>send({share:el('share').checked})

function badge(){el('badge').hidden=!unread;el('badge').textContent=unread>9?'9+':unread}
function snack(msg){
 const b=el('snack');b.replaceChildren()
 const t=document.createElement('span');t.className='snack-text'
 const n=document.createElement('b');n.textContent=msg.name
 const x=document.createElement('span');x.textContent=msg.text
 t.append(n,x);b.append(avatar(msg.name),t)
 b.hidden=false;b.classList.remove('in');void b.offsetWidth;b.classList.add('in')
 clearTimeout(snackTimer);snackTimer=setTimeout(()=>b.hidden=true,4500)
}
el('snack').onclick=()=>tab('chat')

// --- Song search (YouTube / YouTube Music rooms) ---
const isLink=v=>/^(https?:\/\/|www\.|youtu\.be\/|[\w-]+\.(com|be|link)\/)/i.test(v.trim())
function results(list,note){
 const box=el('results')
 box.hidden=!list&&!note
 box.replaceChildren()
 if(note){box.append(empty(note));return}
 for(const r of list||[]){
  const row=document.createElement('div');row.className='song result'
  const th=document.createElement('div');th.className='thumb';th.style.backgroundImage=`url("${r.thumb}")`
  const meta=document.createElement('div');meta.className='meta'
  const t=document.createElement('b'),sub=document.createElement('span')
  t.textContent=r.title;sub.textContent=[r.artist,r.length].filter(Boolean).join(' · ')
  meta.append(t,sub)
  const add=document.createElement('button');add.className='tiny add';add.setAttribute('aria-label','Add to queue');add.append(icon('i-plus'))
  row.onclick=()=>{
   send({request:r.url,meta:{title:r.title,artist:r.artist,thumb:r.thumb,length:r.length}})
   el('request').value='';results(null)
  }
  row.append(th,meta,add);box.append(row)
 }
}
el('request').addEventListener('input',()=>{
 const q=el('request').value.trim()
 clearTimeout(searchTimer)
 if(!q||isLink(q))return results(null)
 results(null,'Searching '+(platform||'').replace(/^(www|open)\./,'')+'…')
 const seq=++searchSeq
 searchTimer=setTimeout(()=>{try{port.postMessage({search:q,seq})}catch{}},350)
})

let port
function connect(){
 port=chrome.runtime.connect({name:'panel'})
 port.onMessage.addListener(onMessage)
 port.onDisconnect.addListener(()=>{port=null;setTimeout(connect,300)})
}
function send(m){
 error('')
 try{if(!port)connect();port.postMessage(m)}
 catch{port=null;connect();try{port.postMessage(m)}catch{error('Lost connection. Close and reopen the panel.')}}
}
// Wait until the music site's content script answers (a freshly opened or reloaded tab needs a moment).
async function ready(id,ms=25000){
 const end=Date.now()+ms
 while(Date.now()<end){
  try{await chrome.tabs.sendMessage(id,{read:true});return true}catch{}
  await new Promise(r=>setTimeout(r,700))
 }
 return false
}
// Use the active tab if it is a music site, otherwise any open music tab (playing ones first).
async function findMusicTab(){
 const [active]=await chrome.tabs.query({active:true,currentWindow:true})
 const ok=t=>{try{return sites.includes(new URL(t.url).hostname)}catch{return false}}
 if(active&&ok(active))return active
 const all=(await chrome.tabs.query({url:sites.map(h=>'https://'+h+'/*')})).filter(ok)
 all.sort((a,b)=>(b.audible-a.audible)||((b.lastAccessed||0)-(a.lastAccessed||0)))
 return all[0]
}
let resumeInvite=null
async function hostWith(t,name){
 if(!await ready(t.id,1500)){
  error('Connecting to '+new URL(t.url).hostname+'…')
  await chrome.tabs.reload(t.id)
  if(!await ready(t.id))return error('The music tab did not load. Refresh it and try again.')
 }
 error('')
 const resume=resumeInvite;resumeInvite=null
 send({name,start:'host',tab:t.id,platform:new URL(t.url).hostname,title:el('roomName').value.trim(),private:el('privateRoom').checked,...(resume?{resume}:{})})
}
async function start(create){
 const name=el('name').value.trim()
 if(!name)return error('Enter your name.')
 localStorage.user=name
 if(!create)return send({name,start:'guest',invite:el('invite').value.trim()})
 const t=await findMusicTab()
 if(t){el('pick').hidden=true;return hostWith(t,name)}
 el('pick').hidden=false
}
document.querySelectorAll('[data-site]').forEach(b=>b.onclick=async()=>{
 const name=el('name').value.trim()
 if(!name)return error('Enter your name.')
 localStorage.user=name
 el('pick').hidden=true
 const t=await chrome.tabs.create({url:b.dataset.site,active:true})
 error('Opening '+b.textContent.trim()+'… start a song there.')
 if(!await ready(t.id))return error('The music tab did not load. Try again.')
 const fresh=await chrome.tabs.get(t.id)
 if(b.dataset.resume)resumeInvite=b.dataset.resume
 hostWith({id:t.id,url:fresh.url||b.dataset.site},name)
})
el('create').onclick=()=>{resumeInvite=null;start(true)}
el('join').onclick=()=>start(false)
el('leave').onclick=()=>send({leave:true})
el('chat').onsubmit=e=>{
 e.preventDefault()
 send({chat:el('text').value});el('text').value=''
}

function trackName(url){
 try{
  const u=new URL(url),v=u.searchParams.get('v')
  if(v)return 'Video '+v
  const last=u.pathname.split('/').filter(Boolean).pop()||'Track'
  return decodeURIComponent(last).replace(/[-_]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase())
 }catch{return 'Track'}
}
function songRow(q,id,full){
 const row=document.createElement('div');row.className='song'
 const th=document.createElement('div');th.className='thumb'
 if(q.thumb&&/^https:\/\/(i\d?\.ytimg\.com|i\.scdn\.co|image-cdn-[\w-]+\.spotifycdn\.com|[\w-]+\.sndcdn\.com)\//.test(q.thumb))th.style.backgroundImage=`url("${q.thumb}")`
 else{th.append(icon('i-note'));paint(th,q.url)}
 const meta=document.createElement('div');meta.className='meta'
 const t=document.createElement('b'),sub=document.createElement('span')
 t.textContent=q.title||trackName(q.url);sub.textContent=[q.artist,'Requested by '+q.name].filter(Boolean).join(' · ')
 meta.append(t,sub);meta.title=q.url;row.append(th,meta)
 const acts=document.createElement('div');acts.className='acts'
 const item=q.id
 const v=document.createElement('button');v.className='vote'+(q.votes.includes(id)?' mine':'');v.setAttribute('aria-label','Upvote')
 const n=document.createElement('span');n.textContent=q.votes.length
 v.append(icon('i-up'),n);v.onclick=()=>send({item,vote:true});acts.append(v)
 if(full&&host){
  const p=document.createElement('button');p.className='tiny';p.setAttribute('aria-label','Play now');p.append(icon('i-play'));p.onclick=()=>send({item,play:true})
  const x=document.createElement('button');x.className='tiny';x.setAttribute('aria-label','Remove');x.append(icon('i-plus'));x.classList.add('remove');x.onclick=()=>send({item,remove:true})
  acts.append(p,x)
 }
 row.append(acts);return row
}
function empty(text){const d=document.createElement('div');d.className='empty';d.textContent=text;return d}
function queue(list,id){
 lastQueue=list
 el('queue').replaceChildren(...(list.length?list.map(q=>songRow(q,id,true)):[empty('Paste a song link to start the queue.')]))
 el('next-up').replaceChildren(list.length?songRow(list[0],id,false):empty('Nothing queued yet.'))
}

function onMessage(m){
 if(m.search){
  if(m.search.seq!==searchSeq)return
  if(m.search.error)return results(null,m.search.error)
  return m.search.items.length?results(m.search.items):results(null,'No songs found.')
 }
 if(m.error)return error(m.error)
 el('home').hidden=!m.closed;el('room').hidden=!!m.closed
 if(!m.closed&&waitFor)hideWait()
 if(m.closed&&roomKey){roomKey=null;refreshMe()}
 if(m.closed){tab('player');unread=0;badge();prevChat=null;state=null;queueKey=chatKey=null;el('live').textContent='';return}
 ;({host,invite,platform,state,offset,auto}=m);audioDelay=m.audioDelay||0
 roomInvite=invite;roomTitle=state?.title||''
 const nk=[m.key,m.title,state?.title].join('|')
 roomKey=m.key||null;roomName=m.title||''
 if(nk!==nowKey){nowKey=nk;clearTimeout(window.nowT);window.nowT=setTimeout(refreshMe,1500)}
 el('copy').hidden=el('invite2').hidden=!host;el('copy').disabled=el('invite2').disabled=!m.online
 el('role').textContent=host?['Hosting',m.storage].filter(Boolean).join(' · '):'Listening · the host controls playback'
 el('leave').textContent=host?'End room':'Leave room'
 const members=m.members
 el('online').textContent=members.length+' online'
 el('people').textContent=el('people2').textContent=members.length+' joined · '+members.filter(u=>u.playing).length+' listening'
 el('members').replaceChildren(...members.map(u=>{
  const row=document.createElement('div');row.className='person'
  const info=document.createElement('div'),label=document.createElement('b'),sub=document.createElement('span')
  label.textContent=u.name+(u.id===m.id?' (You)':'')
  sub.textContent=[u.host&&'Host',u.playing?'Listening':'Paused'].filter(Boolean).join(' • ')
  info.append(label,sub);row.append(avatar(u.name),info)
  if(host&&u.id!==m.id){
   const x=document.createElement('button');x.className='mini-pill';x.textContent='Remove'
   x.onclick=()=>{if(confirm('Remove '+u.name+' from the room?'))send({kick:u.id})}
   info.style.flex='1';row.append(x)
  }
  return row
 }))
 if(Date.now()>volumeUntil){
  el('volume').disabled=!Number.isFinite(m.volume)
  el('volume').value=m.volume??0;el('volume').style.setProperty('--v',(m.volume??0)+'%')
  el('percent').textContent=el('volume').disabled?'Use player':m.volume+'%'
 }
 showCover(state?.cover)
 showCanvas(state?.canvas,!!state&&!state.paused)
 requestAnimationFrame(collapse)
 el('song').textContent=el('mini-song').textContent=state?.title||'Waiting for music'
 el('artist').textContent=el('mini-artist').textContent=state?.artist||(platform||'').replace(/^(www|open)\./,'')
 const playing=!!state&&!state.paused
 for(const b of [el('toggle'),el('mini-toggle')]){setIcon(b,playing?'i-pause':'i-play');b.setAttribute('aria-label',playing?'Pause':'Play')}
 const canControl=host||(m.rules?.control)
 for(const b of [el('toggle'),el('mini-toggle'),el('prev'),el('next')]){b.disabled=!canControl||!m.online;b.title=canControl?'':'The host controls playback'}
 // Guests can always vote to skip, with the next button or the pill under the reactions.
 const skip=m.skip||{votes:[],need:1},voted=skip.votes.includes(m.id),hasSong=!!state?.title
 if(!canControl){el('next').disabled=!m.online||!hasSong;el('next').title=voted?'Take back your skip vote':'Vote to skip'}
 el('skipVote').hidden=!hasSong||(host?!skip.votes.length:false)
 el('skipVote').classList.toggle('mine',voted)
 el('skipText').textContent=host?skip.votes.length+' of '+skip.need+' voted to skip · Skip now'
  :(voted?'You voted to skip · ':'Vote to skip · ')+skip.votes.length+' of '+skip.need
 const title=m.title||'Listen Together'
 el('roomTitle').textContent=title
 if(document.activeElement!==el('renameInput'))el('renameInput').value=m.title||''
 lyricsFor(state)
 el('status').textContent=m.status||''
 rules=m.rules||rules
 el('hostControls').hidden=!host
 document.querySelectorAll('[data-rule]').forEach(i=>i.checked=!!rules[i.dataset.rule])
 const canChat=host||rules.chat,canQueue=host||rules.queue
 el('text').disabled=el('chat').querySelector('button').disabled=!canChat
 el('text').placeholder=canChat?'Message the room':'The host turned chat off'
 el('request').disabled=el('form').querySelector('button').disabled=!canQueue
 el('request').placeholder=canQueue?'Search songs or paste a link':'The host turned requests off'
 el('inviteFriends').hidden=!host||!account
 if(host&&account)renderFriendInvites()
 el('shareRow').hidden=!host
 el('share').checked=!!m.sharing
 el('shareSub').textContent=m.shareError&&!m.sharing?m.shareError:m.sharing&&m.blocked?m.blocked+' listener'+(m.blocked>1?'s':'')+' can’t connect directly. They can tap “Use my app”.':m.sharing?'Streaming to '+m.peersUp+' of '+Math.max(0,members.length-1)+' listener'+(members.length===2?'':'s'):'Guests hear your music without opening any app'
 el('audioInfo').hidden=host
 if(!host){
  const [t,sub]=m.ownPlayer?['Playing in your own music app','Synced to the host’s song and position']
   :m.audio?(m.listening?['Listening here','The host’s audio plays in this extension — no app needed']:m.stuck?['Can’t reach the host’s audio','One of your networks blocks it. Tap “Use my app” to play in sync in your own music app.']:['Connecting to the host’s audio…','This can take up to 20 seconds'])
   :['Waiting for the host’s audio','Music plays right here once the host shares it']
  el('audioTitle').textContent=t;el('audioSub').textContent=sub
  el('ownBtn').textContent=m.ownPlayer?'Listen here':'Use my app'
  el('audioInfo').classList.toggle('stuck',!!m.stuck);el('retryBtn').hidden=!m.stuck
  el('ownBtn').title=m.ownPlayer?'Hear the host’s audio in the extension':'Open the song in your own Spotify/YouTube instead'
 }
 el('autoSwitch').disabled=!host;el('autoSwitch').checked=!!auto
 if(queueKey!==JSON.stringify(m.queue)){queueKey=JSON.stringify(m.queue);queue(m.queue,m.id)}
 if(chatKey!==JSON.stringify(m.chat)){
  chatKey=JSON.stringify(m.chat)
  const mine=m.members.find(u=>u.id===m.id)?.name
  if(prevChat){
   const last=JSON.stringify(prevChat.at(-1))
   let k=m.chat.length;for(let i=m.chat.length-1;i>=0;i--)if(JSON.stringify(m.chat[i])===last){k=i+1;break}
   const fresh=(prevChat.length?m.chat.slice(k):m.chat).filter(x=>x.name!==mine&&!x.system)
   if(fresh.length&&current!=='chat'){unread+=fresh.length;badge();snack(fresh.at(-1))}
  }
  prevChat=m.chat
  const box=el('messages')
  box.replaceChildren()
  if(!m.chat.length)box.append(empty('No messages yet. Say hi to the room.'))
  const me=m.members.find(u=>u.id===m.id)?.name
  for(const msg of m.chat){
   if(msg.system){box.append(Object.assign(document.createElement('div'),{className:'sys',textContent:msg.text}));continue}
   const mine=msg.name===me,line=document.createElement('div');line.className='msg'+(mine?' me':'')
   const col=document.createElement('div'),bub=document.createElement('div');bub.className='bubble';bub.textContent=msg.text
   if(!mine){const w=document.createElement('div');w.className='who';w.textContent=msg.name;col.append(w);line.append(avatar(msg.name))}
   col.append(bub);line.append(col);box.append(line)
  }
  if(current==='chat')scrollChat()
 }
 if(m.reaction&&m.reaction.at!==lastReaction&&Date.now()+offset-m.reaction.at<4000){
  lastReaction=m.reaction.at
  const emoji=symbols[m.reaction.index]
  if(emoji){
   el('live').textContent=m.reaction.name+' reacted '+emoteNames[m.reaction.index]
   floatReaction(emoji,m.reaction.name)
  }
 }
}

const stamp=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0')
setInterval(()=>{
 const pos=state?Math.min(state.duration,state.pos+(state.paused?0:Math.max(0,Date.now()+offset-state.at)/1000*state.rate)):0
 el('progress').value=state?pos/state.duration:0
 el('bar').style.width=(state?.duration?pos/state.duration*100:0)+'%'
 el('time').textContent=stamp(pos);el('duration').textContent=stamp(state?.duration||0)
},250)

let coverUrl
// Players often expose a small thumbnail; ask the same CDN for its large version.
function largeCover(url){
 return url
  .replace(/(\/image\/ab67616d)(00004851|00001e02|00004a52)/,'$10000b273')
  .replace(/(i\.ytimg\.com\/vi\/[^/]+\/)(default|mqdefault|hqdefault|sddefault)(\.jpg)/,'$1hqdefault$3')
  .replace(/=w\d+-h\d+([^/]*)$/,'=w1000-h1000$1')
  .replace(/=s\d+([^/]*)$/,'=s1000$1')
  .replace(/-(t\d+x\d+|large|small|badge|t67x67|crop)\.(jpg|png)$/,'-t500x500.$2')
}
function showCover(raw){
 let src=''
 try{
  const u=new URL(raw)
  if(u.protocol==='https:'&&/(^|\.)(scdn\.co|spotifycdn\.com|ytimg\.com|googleusercontent\.com|sndcdn\.com|ggpht\.com)$/.test(u.hostname))src=u.href
 }catch{}
 if(coverUrl===src)return
 coverUrl=src
 coverTone(src)
 const set=v=>{el('art').style.backgroundImage=el('mini-art').style.backgroundImage=v;el('room').classList.toggle('has-art',!!v)}
 if(!src)return set('')
 const load=(url,fallback)=>{
  const img=new Image();img.referrerPolicy='no-referrer'
  img.onload=()=>{if(coverUrl===src)set(`url("${url.replace(/["\\]/g,'')}")`)}
  img.onerror=()=>{if(coverUrl!==src)return;fallback?load(fallback):set('')}
  img.src=url
 }
 const big=largeCover(src)
 load(big,big!==src&&src)
}

el('volume').oninput=e=>{
 volumeUntil=Date.now()+1400
 const volume=Number(e.target.value)
 el('percent').textContent=volume+'%';e.target.style.setProperty('--v',volume+'%')
 send({volume})
}
tab('player')
connect()

// ---------- Host controls ----------
document.querySelectorAll('[data-rule]').forEach(i=>i.onchange=()=>send({rules:{[i.dataset.rule]:i.checked}}))

// ---------- Accounts & friends (Atlas via the Vercel API) ----------
const API='https://listen-together-livid.vercel.app/api/account'
async function api(action,data={}){
 const {session}=await chrome.storage.local.get('session')
 const r=await fetch(API,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json',...(session?{Authorization:'Bearer '+session}:{})},body:JSON.stringify({action,...data}),signal:AbortSignal.timeout(12000)})
 const body=await r.json().catch(()=>({}))
 if(r.status===401&&action!=='login'){await chrome.storage.local.remove('session');account=null;renderAccount()}
 if(!r.ok)throw Error(body.error||'Something went wrong. Try again.')
 return body
}
let authMode='login'
function setMode(mode){
 authMode=mode
 document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('on',b.dataset.mode===mode))
 el('authNameField').hidden=mode!=='signup'
 el('authTitle').textContent=el('authSubmit').textContent=mode==='signup'?'Create account':'Sign in'
 el('authPassword').autocomplete=mode==='signup'?'new-password':'current-password'
 el('authError').textContent=''
}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>setMode(b.dataset.mode))
el('openAuth').onclick=()=>{setMode('login');el('authName').value=el('name').value;el('auth').hidden=false;el('authEmail').focus()}
el('closeAuth').onclick=()=>el('auth').hidden=true
el('auth').onclick=e=>{if(e.target===el('auth'))el('auth').hidden=true}
el('authForm').onsubmit=async e=>{
 e.preventDefault()
 const b=el('authSubmit');b.disabled=true;el('authError').textContent=''
 try{
  const data={email:el('authEmail').value,password:el('authPassword').value}
  if(authMode==='signup')data.name=el('authName').value
  const r=await api(authMode,data)
  await chrome.storage.local.set({session:r.token})
  account=r.user;el('authPassword').value='';el('auth').hidden=true
  if(!el('name').value.trim())el('name').value=account.name
  refreshMe()
 }catch(err){el('authError').textContent=err.message}
 finally{b.disabled=false}
}
// Account menu (top right of the home screen)
function meMenu(open){el('meMenu').hidden=!open;el('meBtn').setAttribute('aria-expanded',String(open))}
el('meBtn').onclick=e=>{e.stopPropagation();meMenu(el('meMenu').hidden)}
document.addEventListener('click',e=>{if(!el('meMenu').hidden&&!el('meMenu').contains(e.target))meMenu(false)})
document.addEventListener('keydown',e=>{if(e.key==='Escape')meMenu(false)})
el('logout').onclick=async()=>{
 meMenu(false)
 try{await api('logout')}catch{}
 await chrome.storage.local.remove('session');account=null;lastMe=null;renderAccount()
}
el('addFriend').onsubmit=async e=>{
 e.preventDefault()
 try{
  const r=await api('add',{email:el('friendEmail').value})
  el('friendEmail').value=''
  error(r.status==='friends'?'You’re now friends.':'Friend request sent.')
  setTimeout(()=>error(''),2500);refreshMe()
 }catch(err){error(err.message)}
}
function personRow(p,extra){
 const row=document.createElement('div');row.className='friend'
 const a=avatar(p.name);if(p.online)a.classList.add('online')
 const info=document.createElement('div');info.className='friend-text'
 const n=document.createElement('b');n.textContent=p.name
 const sub=document.createElement('small');sub.className='muted'
 sub.textContent=extra??(p.online?(p.listening?'Listening to '+p.listening:'Online'):'Offline')
 info.append(n,sub);row.append(a,info);return row
}
function pill(text,cls,fn){const b=document.createElement('button');b.className='mini-pill '+(cls||'');b.textContent=text;b.onclick=fn;return b}
function renderAccount(){
 el('signedOut').hidden=!!account;el('signedIn').hidden=!account
 if(!account){el('meBtn').hidden=true;meMenu(false);return}
 el('meBtn').hidden=false
 el('meName').textContent=account.name;el('meEmail').textContent=account.email
 el('meAvatar').replaceChildren(avatar(account.name))
 const me=lastMe||{friends:[],requests:[],invites:[]}
 el('invites').replaceChildren(...me.invites.map(i=>{
  const row=document.createElement('div');row.className='invite-card'
  const t=document.createElement('div');t.className='friend-text'
  const b=document.createElement('b');b.textContent=i.from+' invited you'
  const s=document.createElement('small');s.textContent=i.title?'Listening to '+i.title:'Join their room'
  t.append(b,s)
  row.append(t,pill('Join','solid',async()=>{
   el('invite').value=i.invite;api('dismiss',{id:i.id}).catch(()=>{})
   if(!el('name').value.trim())el('name').value=account.name
   start(false)
  }),pill('✕','',async()=>{await api('dismiss',{id:i.id}).catch(()=>{});refreshMe()}))
  return row
 }))
 el('requests').replaceChildren(...me.requests.map(p=>{
  const row=personRow(p,'Wants to be friends · '+p.email)
  row.append(pill('Accept','solid',async()=>{await api('respond',{id:p.id,accept:true}).catch(e=>error(e.message));refreshMe()}),
   pill('Decline','',async()=>{await api('respond',{id:p.id,accept:false}).catch(e=>error(e.message));refreshMe()}))
  return row
 }))
 renderNow(me.friends)
 el('friendCount').textContent=me.friends.length?me.friends.filter(f=>f.online).length+' online':''
 el('friends').replaceChildren(...(me.friends.length?me.friends.map(p=>{
  const row=personRow(p)
  row.append(pill('Remove','',async()=>{if(!confirm('Remove '+p.name+' from friends?'))return;await api('remove',{id:p.id}).catch(e=>error(e.message));refreshMe()}))
  return row
 }):[empty('No friends yet. Add someone by the email they signed up with.')]))
}
const invited=new Map()
function renderFriendInvites(){
 const friends=lastMe?.friends||[]
 const key=JSON.stringify([friends,roomInvite,[...invited]])
 if(el('friendInvites').dataset.key===key)return
 el('friendInvites').dataset.key=key
 el('friendInvites').replaceChildren(...(friends.length?friends.map(p=>{
  const row=personRow(p)
  const sent=invited.get(p.id)===roomInvite
  row.append(pill(sent?'Invited':'Invite',sent?'':'solid',async e=>{
   const b=e.currentTarget;b.disabled=true
   try{await api('invite',{id:p.id,invite:roomInvite,title:roomTitle,platform});invited.set(p.id,roomInvite);b.textContent='Invited';b.className='mini-pill'}
   catch(err){error(err.message);b.disabled=false}
  }))
  return row
 }):[empty('Add friends on the home screen to invite them here.')]))
}
async function refreshMe(){
 const {session}=await chrome.storage.local.get('session')
 if(!session){account=null;renderAccount();return}
 try{
  const hidden=!!roomKey&&!!rules.private
  lastMe=await api('me',{hidden,listening:hidden?'':roomTitle,now:!hidden&&presenceOn()&&roomKey?{room:roomName,song:state?.title||'',artist:state?.artist||'',cover:state?.cover||'',platform,host:!!host}:null})
  handleAsks(lastMe)
  account=lastMe.user;renderAccount()
  if(!el('room').hidden&&host)renderFriendInvites()
 }catch{renderAccount()}
}
// Poll faster while a join request is in play (hosting an open room, or waiting for an answer).
;(function poll(){
 const fast=account&&(host&&roomKey&&!rules.private||Object.keys(asked).length)
 refreshMe().finally(()=>setTimeout(poll,fast?6000:20000))
})()

el('retryBtn').onclick=()=>send({retryAudio:true})
el('ownBtn').onclick=()=>send({ownPlayer:el('ownBtn').textContent==='Use my app'})

// Spotify Canvas: play the song's looping video behind the player (falls back to the cover image).
let canvasSrc='',canvasPlaying=false
// Top-right button: switch between the looping video and the still cover (remembered).
let motion=localStorage.motion!=='off'
function motionUi(){
 const b=el('motionBtn')
 b.hidden=!canvasSrc
 b.setAttribute('aria-pressed',String(motion))
 const label=motion?'Show the still cover':'Play the video cover'
 b.title=label;b.setAttribute('aria-label',label)
 setIcon(b,motion?'i-still':'i-motion')
 for(const v of [el('canvas'),el('mini-canvas')]){
  v.classList.toggle('off',!motion)
  if(!motion)v.pause();else if(canvasPlaying&&v.src)v.play().catch(()=>{})
 }
}
el('motionBtn').onclick=e=>{e.stopPropagation();motion=!motion;localStorage.motion=motion?'on':'off';motionUi()}
function showCanvas(raw,playing){
 canvasPlaying=playing
 let src=''
 try{const u=new URL(raw);if(u.protocol==='https:'&&/(^|\.)(scdn\.co|spotifycdn\.com)$/.test(u.hostname)&&/\.mp4$/.test(u.pathname))src=u.href}catch{}
 for(const v of [el('canvas'),el('mini-canvas')]){
  if(canvasSrc!==src){
   v.hidden=true
   if(src){v.src=src;v.oncanplay=()=>{v.hidden=false;if(motion&&canvasPlaying)v.play().catch(()=>{})};v.onerror=()=>v.hidden=true}
   else v.removeAttribute('src')
  }else if(src&&!v.hidden){motion&&playing?v.play().catch(()=>{}):v.pause()}
 }
 const changed=canvasSrc!==src
 canvasSrc=src
 if(changed)motionUi()
}

// --- Your rooms: rooms you hosted or joined, resumable with the same invite ---
const siteName=p=>({'open.spotify.com':'Spotify','music.youtube.com':'YouTube Music','www.youtube.com':'YouTube','soundcloud.com':'SoundCloud'})[p]||''
function ago(t){
 const m=Math.round((Date.now()-t)/60000)
 return m<1?'just now':m<60?m+' min ago':m<1440?Math.round(m/60)+' h ago':Math.round(m/1440)+' d ago'
}
async function renderRooms(){
 const {rooms}=await chrome.storage.local.get('rooms')
 const list=Array.isArray(rooms)?rooms:[]
 el('myRooms').hidden=!list.length
 el('roomList').replaceChildren(...list.map(r=>{
  const row=document.createElement('div');row.className='room-row'
  const art=avatar(r.title||'Room');art.classList.add('square')
  const info=document.createElement('div'),b=document.createElement('b'),sub=document.createElement('small')
  b.textContent=r.title||'Untitled room'
  sub.textContent=[r.host?'You host':'Joined',siteName(r.platform),ago(r.at||Date.now())].filter(Boolean).join(' · ')
  info.append(b,sub)
  const go=document.createElement('button');go.className='pill-btn';go.textContent=r.host?'Resume':'Rejoin'
  go.onclick=()=>resumeRoom(r)
  const x=document.createElement('button');x.className='icon-btn forget';x.textContent='✕';x.setAttribute('aria-label','Forget '+(r.title||'room'));x.title='Forget this room'
  x.onclick=async()=>{const {rooms=[]}=await chrome.storage.local.get('rooms');chrome.storage.local.set({rooms:rooms.filter(y=>y.invite!==r.invite)})}
  row.append(art,info,go,x);return row
 }))
}
async function resumeRoom(r){
 const name=el('name').value.trim()
 if(!name)return error('Enter your name.')
 localStorage.user=name
 if(!r.host)return send({name,start:'guest',invite:r.invite})
 resumeInvite=r.invite
 const t=await findMusicTab()
 if(t){el('pick').hidden=true;return hostWith(t,name)}
 document.querySelectorAll('[data-site]').forEach(b=>b.dataset.resume=r.invite)
 el('pick').hidden=false;error('Pick where to play, then the room reopens with the same invite.')
}
renderRooms()
chrome.storage.onChanged.addListener(c=>{if(c.rooms)renderRooms()})
el('renameForm').onsubmit=e=>{e.preventDefault();send({title:el('renameInput').value});el('renameInput').blur()}

// --- Synced lyrics (LRCLIB, free and open) ---
let lyricKey=null,lyricLines=[],lyricSynced=false,lyricOn=-1,lyricHold=0
const lyricCache=new Map()
// Slowed / sped-up edits: look up the original song and stretch its timing to this version.
const variantRe=/\s*(?:[-–]\s*|[\(\[]\s*)?(?:super\s+)?(?:slowed|sped\s*up|speed\s*up|nightcore|daycore)(?:\s*(?:\+|&|and|n)\s*reverb(?:ed)?)?(?:\s*version)?\s*[\)\]]?/gi
function songParts(st){
 let title=String(st.title||''),artist=String(st.artist||'')
 // YouTube-style "Artist - Song (Official Video)"
 const m=platform!=='open.spotify.com'&&title.match(/^(.+?)\s+[-–—]\s+(.+)$/)
 if(m){artist=m[1];title=m[2]}
 title=title.replace(/\s*[\(\[][^\)\]]*\b(lyrics?|official|video|audio|visuali[sz]er|hd|4k|mv|music video|full song)\b[^\)\]]*[\)\]]/gi,'')
  .replace(/\s*[|｜].*$/,'').replace(/\s+(ft\.?|feat\.?|featuring)\s.*$/i,'').replace(/\s+-\s+(remaster(ed)?|live|radio edit).*$/i,'').trim()
 title=title.replace(variantRe,'').replace(/\s*[-–]\s*$/,'').trim()
 artist=artist.replace(/\s*-\s*Topic$/i,'').replace(/VEVO$/i,'').split(/,|&|\s+x\s+|\s+feat/i)[0].trim()
 return {title,artist}
}
function parseLrc(text){
 const out=[]
 for(const line of String(text).split('\n')){
  const tags=[...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)]
  const words=line.replace(/\[[^\]]*\]/g,'').trim()
  for(const t of tags)out.push({at:+t[1]*60+ +t[2],text:words||'♪'})
 }
 return out.sort((a,b)=>a.at-b.at)
}
async function fetchLyrics(st){
 const {title,artist}=songParts(st)
 if(!title)return null
 const ask=async q=>{
  const r=await fetch('https://lrclib.net/api/search?'+new URLSearchParams(q),{credentials:'omit',signal:AbortSignal.timeout(9000)})
  return r.ok?r.json():[]
 }
 let list=artist?await ask({track_name:title,artist_name:artist}):[]
 if(!list.length)list=await ask({q:[title,artist].filter(Boolean).join(' ')})
 if(!Array.isArray(list)||!list.length)return null
 const d=st.duration||0
 const variant=new RegExp(variantRe.source,'i').test(String(st.title||''))
 const score=x=>(x.syncedLyrics?0:1000)+(variant?0:d&&x.duration?Math.abs(x.duration-d):30)
 const best=list.filter(x=>x.syncedLyrics||x.plainLyrics).sort((a,b)=>score(a)-score(b))[0]
 if(!best||best.instrumental)return null
 const stretch=variant&&d&&best.duration?d/best.duration:1
 const fits=!d||!best.duration||Math.abs(best.duration*stretch-d)<=8&&stretch>.55&&stretch<1.8
 if(!fits&&!best.plainLyrics)return null
 return best.syncedLyrics&&fits
  ?{synced:true,lines:parseLrc(best.syncedLyrics).map(l=>({...l,at:l.at*stretch}))}
  :{synced:false,lines:String(best.plainLyrics||'').split('\n').map(text=>({text:text.trim()}))}
}
function lyricsFor(st){
 const key=st?.title&&!st.ad?st.title+'|'+(st.artist||''):null
 if(key===lyricKey)return
 lyricKey=key;lyricLines=[];lyricOn=-1
 el('lyrics').hidden=true
 if(!key)return
 const show=res=>{
  if(lyricKey!==key)return
  if(!res||!res.lines.length){el('lyrics').hidden=true;return}
  lyricSynced=res.synced;lyricLines=res.lines
  const box=el('lyricLines');box.scrollTop=0
  box.replaceChildren(...res.lines.map(l=>Object.assign(document.createElement('p'),{textContent:l.text||' ',className:l.text?'':'gap',dir:'auto'})))
  box.classList.toggle('plain',!res.synced)
  el('lyrics').hidden=false
 }
 if(lyricCache.has(key))return show(lyricCache.get(key))
 fetchLyrics(st).then(r=>{lyricCache.set(key,r);show(r)},()=>show(null))
}
function lyricsAt(pos){
 if(!lyricSynced||!lyricLines.length||el('lyrics').hidden)return
 let i=-1
 for(let k=0;k<lyricLines.length;k++){if(lyricLines[k].at<=pos+.12)i=k;else break}
 if(i===lyricOn)return
 const box=el('lyricLines'),ps=box.children
 ps[lyricOn]?.classList.remove('on')
 lyricOn=i
 for(let k=0;k<ps.length;k++){ps[k].classList.toggle('past',k<i);ps[k].classList.toggle('on',k===i)}
 const p=ps[i];if(!p)return
 p.classList.add('on')
 if(Date.now()>lyricHold)placeLyric(box,p)
}
// Scrolling the lyrics yourself pauses auto-follow; it resumes by itself after a few seconds,
// or straight away with Sync (which also asks the room for a fresh play position).
function holdLyrics(){lyricHold=Date.now()+5000;el('lyricSync').classList.add('away')}
el('lyricLines').addEventListener('wheel',holdLyrics,{passive:true})
el('lyricLines').addEventListener('touchmove',holdLyrics,{passive:true})
el('lyricLines').addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.offsetX>el('lyricLines').clientWidth)holdLyrics()})
function syncLyrics(){
 lyricHold=0;lyricOn=-1;el('lyricSync').classList.remove('away')
 const b=el('lyricSync');b.classList.remove('spin');void b.offsetWidth;b.classList.add('spin')
 send({resync:true})
}
el('lyricSync').onclick=syncLyrics
setInterval(()=>{if(lyricHold&&Date.now()>lyricHold){lyricHold=0;lyricOn=-1;el('lyricSync').classList.remove('away')}},500)
el('lyricsMore').onclick=()=>{
 const big=el('lyrics').classList.toggle('big')
 el('lyricsMore').textContent=big?'Collapse':'Expand'
 lyricHold=0;lyricOn=-1
}

// --- Friends listening now (from the accounts API), with one-tap Join ---
const presenceOn=()=>localStorage.presence!=='off'
el('presence').checked=presenceOn()
el('presence').onchange=()=>{localStorage.presence=el('presence').checked?'on':'off';refreshMe()}
function renderNow(friends){
 const live=(friends||[]).filter(f=>f.online&&f.now)
 el('nowListening').hidden=!live.length
 el('nowCount').textContent=live.length?live.length+' in a room':''
 const key=JSON.stringify(live.map(f=>[f.id,f.now]))+'|'+roomKey+'|'+JSON.stringify(lastMe?.sent||[])+'|'+Object.keys(asked)
 if(el('nowList').dataset.key===key)return
 el('nowList').dataset.key=key
 el('nowList').replaceChildren(...live.map(f=>{
  const n=f.now,row=document.createElement('div');row.className='now-row'
  const art=document.createElement('div');art.className='now-art'
  if(n.cover&&/^https:\/\/([\w-]+\.)*(scdn\.co|spotifycdn\.com|ytimg\.com|googleusercontent\.com|sndcdn\.com|ggpht\.com)\//.test(n.cover))art.style.backgroundImage=`url("${n.cover.replace(/["\\]/g,'')}")`
  else{art.append(icon('i-note'));paint(art,n.song||f.name)}
  const eq=document.createElement('i');eq.className='eq';eq.append(document.createElement('b'),document.createElement('b'),document.createElement('b'));art.append(eq)
  const info=document.createElement('div');info.className='now-text'
  const who=document.createElement('small');who.textContent=f.name+(n.host?' · hosting':'')
  const song=document.createElement('b');song.textContent=n.song||'Waiting for music'
  const where=document.createElement('small');where.textContent=[n.artist,n.room,siteName(n.platform)].filter(Boolean).join(' · ')
  info.append(who,song,where)
  row.append(art,info)
  if(n.host){
   const st=asked[f.id]?(lastMe?.sent||[]).find(x=>x.to===f.id)?.status||'pending':null
   const label=st==='declined'?'Declined':st?'Requested':'Ask to join'
   const b=pill(label,st?'':'solid',async()=>{
    if(st)return
    if(!el('room').hidden)return error('Leave this room first, then ask '+f.name+'.')
    if(!el('name').value.trim())el('name').value=account?.name||''
    b.disabled=true
    try{await api('ask',{id:f.id});asked[f.id]=Date.now();showWait(f);refreshMe()}
    catch(e){error(e.message);b.disabled=false}
   })
   b.disabled=!!st;row.append(b)
  }
  return row
 }))
}

// Lyrics card color, taken from the cover like Spotify: a colourful cover gives a deep version of
// its main colour; a black-and-white cover gives grey.
let toneFor=null
function coverTone(src){
 if(toneFor===src)return
 toneFor=src
 const set=c=>el('lyrics').style.setProperty('--ly',c)
 if(!src)return set('#2c2c2e')
 const img=new Image();img.crossOrigin='anonymous';img.referrerPolicy='no-referrer'
 img.onload=()=>{
  if(toneFor!==src)return
  try{
   const c=document.createElement('canvas');c.width=c.height=32
   const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0,32,32)
   const d=x.getImageData(0,0,32,32).data
   let all=[0,0,0],vivid=[0,0,0],nv=0,n=0
   for(let i=0;i<d.length;i+=4){
    const r=d[i],g=d[i+1],b=d[i+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b)
    all[0]+=r;all[1]+=g;all[2]+=b;n++
    if(mx-mn>48&&mx>40){vivid[0]+=r;vivid[1]+=g;vivid[2]+=b;nv++}
   }
   const [r,g,b]=nv>n*.12?vivid.map(v=>v/nv):all.map(v=>v/n)
   const mx=Math.max(r,g,b)/255,mn=Math.min(r,g,b)/255,l=(mx+mn)/2
   let h=0,sat=mx===mn?0:(mx-mn)/(1-Math.abs(2*l-1))
   if(mx!==mn){
    const R=r/255,G=g/255,B=b/255,dd=mx-mn
    h=mx===R?((G-B)/dd)%6:mx===G?(B-R)/dd+2:(R-G)/dd+4
    h=Math.round(h*60+360)%360
   }
   sat=nv>n*.12?Math.min(62,Math.round(sat*100)):0
   set(`hsl(${h} ${sat}% ${sat?30:26}%)`)
  }catch{set('#2c2c2e')}
 }
 img.onerror=()=>{if(toneFor===src)set('#2c2c2e')}
 img.src=src
}

// Lyrics follow the song 10 times a second, shifted by how late shared audio reaches this guest.
setInterval(()=>{
 if(!state||!lyricSynced)return
 const pos=Math.min(state.duration,state.pos+(state.paused?0:Math.max(0,Date.now()+offset-state.at)/1000*(state.rate||1)))
 lyricsAt(pos-audioDelay)
},100)

// Keep the current line second from the top: one sung line above it, the next lines below.
function placeLyric(box,p){
 const prev=p.previousElementSibling
 const lineTop=p.getBoundingClientRect().top-box.getBoundingClientRect().top+box.scrollTop
 const above=prev?prev.getBoundingClientRect().height+10:0
 box.scrollTo({top:Math.max(0,lineTop-above-8),behavior:'smooth'})
}

// --- Join requests ---
// Asker: when the host lets you in, their invite arrives and you join straight away.
// Host: a toast shows who is asking, with Let in / Decline.
function handleAsks(me){
 const now=Date.now()
 for(const id in asked)if(now-asked[id]>10*60000){delete asked[id];if(waitFor?.id===id)waitState('expired')}
 const sentTo=new Map((me.sent||[]).map(x=>[x.to,x.status]))
 for(const id in asked)if(sentTo.get(id)==='declined'){
  delete asked[id]
  if(waitFor?.id===id)waitState('declined')
 }
 const inv=(me.invites||[]).find(i=>asked[i.fromId])
 if(inv&&el('room').hidden){
  delete asked[inv.fromId]
  api('dismiss',{id:inv.id}).catch(()=>{})
  el('invite').value=inv.invite
  if(!el('name').value.trim())el('name').value=account?.name||''
  if(waitFor?.id===inv.fromId)waitState('joining')
  start(false)
 }
 showAsk((host&&roomKey?me.asks||[]:[]).find(a=>!answered.has(a.id)))
}
let askNow=null
function showAsk(a){
 askNow=a||null
 el('askToast').hidden=!a
 if(!a)return
 el('askName').textContent=a.name
 el('askAv').replaceChildren(avatar(a.name))
}
async function answerAsk(accept){
 const a=askNow;if(!a)return
 answered.add(a.id);showAsk(null)
 try{
  await api('answer',{id:a.id,accept,invite:roomKey,title:roomName,platform})
  if(accept)error('Letting '+a.name+' in…')
 }catch(e){error(e.message)}
 refreshMe()
}
el('askYes').onclick=()=>answerAsk(true)
el('askNo').onclick=()=>answerAsk(false)

// --- Waiting screen while a host decides on your join request ---
let waitFor=null
function showWait(f){
 waitFor={id:f.id,name:f.name}
 const n=f.now||{}
 const cover=el('waitCover')
 cover.style.backgroundImage='';cover.style.background=''
 if(n.cover&&/^https:\/\/([\w-]+\.)*(scdn\.co|spotifycdn\.com|ytimg\.com|googleusercontent\.com|sndcdn\.com|ggpht\.com)\//.test(n.cover))cover.style.backgroundImage=`url("${n.cover.replace(/["\\]/g,'')}")`
 else paint(cover,n.song||f.name)
 el('waitSong').textContent=n.song?(n.song+(n.artist?' · '+n.artist:'')):''
 el('waitSong').hidden=!n.song
 waitState('waiting')
 el('waitPage').hidden=false
}
function waitState(kind){
 if(!waitFor)return
 const name=waitFor.name,page=el('waitPage')
 page.dataset.state=kind
 const t={waiting:'Asking '+name+' to let you in',joining:name+' let you in',declined:name+' didn’t let you in',expired:'No answer from '+name}[kind]
 const sub={waiting:'They’ll see your request right away.',joining:'Joining the room…',declined:'You can ask again later, or join with an invite.',expired:'The request ran out after 10 minutes.'}[kind]
 el('waitTitle').textContent=t;el('waitSub').textContent=sub
 const busy=kind==='waiting'||kind==='joining'
 el('waitDots').hidden=!busy
 el('waitCancel').hidden=kind!=='waiting'
 el('waitBack').hidden=busy
}
function hideWait(){waitFor=null;el('waitPage').hidden=true}
el('waitCancel').onclick=async()=>{
 const id=waitFor?.id;hideWait()
 if(!id)return
 delete asked[id]
 api('cancel',{id}).catch(()=>{})
 refreshMe()
}
el('waitBack').onclick=hideWait
