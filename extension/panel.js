const el=id=>document.getElementById(id),error=t=>el('error').textContent=t
const symbols=['♥','🔥','👏','😂','🎧']
let host,invite,platform,state,offset,auto,liveTimer,lastReaction,queueKey,chatKey
function theme(light){
 document.documentElement.classList.toggle('light',light)
 el('theme').textContent=light?'☾':'☼'
 localStorage.light=String(light)
}
theme(localStorage.light==='true')
el('theme').onclick=()=>theme(localStorage.light!=='true')
el('name').value=localStorage.user||''
chrome.declarativeNetRequest.getEnabledRulesets().then(ids=>el('ads').checked=ids.includes('ads'))
el('ads').onchange=()=>chrome.declarativeNetRequest.updateEnabledRulesets(el('ads').checked?{enableRulesetIds:['ads']}:{disableRulesetIds:['ads']})
el('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText(invite);el('copy').textContent='Copied';setTimeout(()=>el('copy').textContent='Copy invite',1600)}
 catch{prompt('Copy invite',invite)}
}
function button(parent,title,action){
 const b=document.createElement('button');b.textContent=title;b.onclick=action;parent.append(b)
}
symbols.forEach((s,react)=>button(el('emotes'),s,()=>send({react})))
el('form').onsubmit=e=>{
 e.preventDefault()
 const url=track(el('request').value)
 if(!url||new URL(url).hostname!==platform)return error('Use a full track URL from '+platform)
 send({request:url});el('request').value='';error('')
}
const port=chrome.runtime.connect({name:'panel'})
function send(m){error('');port.postMessage(m)}
async function start(create){
 const name=el('name').value.trim()
 if(!name)return error('Enter your name.')
 localStorage.user=name
 if(!create)return send({name,start:'guest',invite:el('invite').value.trim()})
 const [t]=await chrome.tabs.query({active:true,currentWindow:true})
 if(!t?.url||!sites.includes(new URL(t.url).hostname))return error('Open a supported music tab first.')
 try{await chrome.tabs.sendMessage(t.id,{read:true})}catch{return error('Refresh the player tab and try again.')}
 send({name,start:'host',tab:t.id,platform:new URL(t.url).hostname})
}
el('create').onclick=()=>start(true)
el('join').onclick=()=>start(false)
el('leave').onclick=()=>send({leave:true})
el('auto').onclick=()=>send({auto:!auto})
el('chat').onsubmit=e=>{
 e.preventDefault()
 send({chat:el('text').value});el('text').value=''
}
function queue(list,id){
 const box=el('queue');box.replaceChildren()
 if(!list.length)box.textContent='Request a track to start the queue.'
 for(const q of list){
  const row=document.createElement('div');row.className='row'
  const label=document.createElement('span')
  label.textContent=q.name+' · '+q.url.split('/').pop()
  label.title=q.url;row.append(label)
  const item=q.id
  button(row,(q.votes.includes(id)?'✓ ':'↑ ')+q.votes.length,()=>send({item,vote:true}))
  if(host){
   button(row,'Play',()=>send({item,play:true}))
   button(row,'×',()=>send({item,remove:true}))
  }
  box.append(row)
 }
}
port.onMessage.addListener(m=>{
 if(m.error)return error(m.error)
 el('home').hidden=!m.closed;el('room').hidden=!!m.closed
 if(m.closed){state=null;queueKey=chatKey=null;el('live').textContent='';return}
 ;({host,invite,platform,state,offset,auto}=m)
 el('copy').hidden=!host;el('copy').disabled=!m.online
 el('role').textContent=host?['Hosting',m.storage].filter(Boolean).join(' · '):'Listening'
 el('leave').textContent=host?'End room':'Leave room'
 const members=m.members
 el('people').textContent=members.length+' joined · '+members.filter(u=>u.playing).length+' listening'
 el('members').replaceChildren(...members.map(u=>{
  const row=document.createElement('div');row.className='row'
  const label=document.createElement('b')
  label.textContent=u.name+(u.id===m.id?' (you)':'')+(u.host?' · Host':'')
  row.append(label,u.playing?'Listening':'Idle');return row
 }))
 if(Date.now()>volumeUntil){
  el('volume').disabled=!Number.isFinite(m.volume)
  el('volume').value=m.volume??0
  el('percent').textContent=el('volume').disabled?'Use player':m.volume+'%'
 }
 showCover(state?.cover)
 el('song').textContent=state?.title||'Waiting for music'
 el('artist').textContent=state?.artist||platform||''
 el('status').textContent=m.status
 el('auto').textContent='Auto · '+(auto?'On':'Off')
 el('auto').disabled=!host
 if(queueKey!==JSON.stringify(m.queue)){queueKey=JSON.stringify(m.queue);queue(m.queue,m.id)}
 if(chatKey!==JSON.stringify(m.chat)){
  chatKey=JSON.stringify(m.chat)
  const box=el('messages')
  box.replaceChildren()
  for(const msg of m.chat){
   const line=document.createElement('div'),b=document.createElement('b')
   b.textContent=msg.name+'  ';line.append(b,msg.text);box.append(line)
  }
  box.scrollTop=box.scrollHeight
 }
 if(m.reaction&&m.reaction.at!==lastReaction&&Date.now()+offset-m.reaction.at<4000){
  lastReaction=m.reaction.at
  el('live').textContent=m.reaction.name+' '+symbols[m.reaction.index]
  clearTimeout(liveTimer);liveTimer=setTimeout(()=>el('live').textContent='',3000)
 }
})
const stamp=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0')
setInterval(()=>{
 const pos=state?Math.min(state.duration,state.pos+(state.paused?0:Math.max(0,Date.now()+offset-state.at)/1000*state.rate)):0
 el('progress').value=state?pos/state.duration:0
 el('time').textContent=stamp(pos);el('duration').textContent=stamp(state?.duration||0)
},250)
function showCover(raw){
 const img=el('cover')
 let src=''
 try{
  const u=new URL(raw)
  if(u.protocol==='https:'&&/(^|\.)(scdn\.co|spotifycdn\.com|ytimg\.com|googleusercontent\.com|sndcdn\.com|ggpht\.com)$/.test(u.hostname))src=u.href
 }catch{}
 if(img.dataset.url===src)return
 img.dataset.url=src;img.hidden=true
 img.onload=()=>img.hidden=false
 img.onerror=()=>img.hidden=true
 if(src)img.src=src
 else img.removeAttribute('src')
}

let volumeUntil=0
el('volume').oninput=e=>{
 volumeUntil=Date.now()+1400
 const volume=Number(e.target.value)
 el('percent').textContent=volume+'%'
 send({volume})
}
