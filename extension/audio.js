// Offscreen document: the host captures its music tab and sends it to each guest over WebRTC;
// a guest receives that stream and plays it. Signalling travels through the encrypted room relay.
const STUN=[{urls:['stun:stun.l.google.com:19302','stun:stun.cloudflare.com:3478']}]
// Relay (TURN) servers come from the host's worker and are passed to guests inside the encrypted
// offer. They carry the still-encrypted audio when two networks can't reach each other directly.
function config(ice){
 const extra=[]
 for(const s of Array.isArray(ice)?ice.slice(0,4):[]){
  const urls=[].concat(s?.urls||[]).filter(u=>typeof u==='string'&&/^(stun|turns?):[^\s]{3,200}$/.test(u)).slice(0,6)
  if(!urls.length)continue
  const turn=typeof s.username==='string'&&typeof s.credential==='string'
  if(turn)extra.push({urls,username:s.username,credential:s.credential})
  else if(urls.every(u=>u.startsWith('stun:')))extra.push({urls})
 }
 return {iceServers:[...STUN,...extra]}
}
const peers=new Map()
let stream,player,gain=1

chrome.runtime.onMessage.addListener((m,_,reply)=>{
 if(m.to!=='audio')return
 handle(m).then(reply,e=>reply({error:e.message||String(e)}))
 return true
})

function play(s,volume){
 if(!player){player=new Audio();player.autoplay=true}
 player.srcObject=s;player.volume=volume
 player.play().catch(()=>{})
}
function watch(pc,peer){
 pc.onconnectionstatechange=()=>{
  chrome.runtime.sendMessage({from:'audio',peer,state:pc.connectionState}).catch(()=>{})
  if(['failed','closed'].includes(pc.connectionState))peers.get(peer)===pc&&peers.delete(peer)
 }
}
// Send the SDP only once ICE candidates are gathered (no trickle over the relay).
function gathered(pc){
 if(pc.iceGatheringState==='complete')return
 return new Promise(r=>{
  const t=setTimeout(r,5000)
  pc.addEventListener('icegatheringstatechange',()=>{if(pc.iceGatheringState==='complete'){clearTimeout(t);r()}})
 })
}
// Ask for stereo, high-bitrate Opus: music, not voice.
function music(sdp){
 const pt=sdp.match(/a=rtpmap:(\d+) opus\/48000/i)?.[1]
 if(!pt)return sdp
 const re=new RegExp('a=fmtp:'+pt+' ([^\\r\\n]*)')
 const extra='stereo=1;sprop-stereo=1;maxaveragebitrate=256000;useinbandfec=1;usedtx=0'
 return re.test(sdp)?sdp.replace(re,(_,p)=>'a=fmtp:'+pt+' '+p.split(';').filter(x=>!/^(stereo|sprop-stereo|maxaveragebitrate|usedtx|useinbandfec)=/.test(x)).concat(extra).join(';'))
  :sdp.replace(new RegExp('(a=rtpmap:'+pt+' [^\\r\\n]*\\r\\n)'),'$1a=fmtp:'+pt+' '+extra+'\r\n')
}

async function handle(m){
 switch(m.type){
  case 'capture':{
   stop()
   stream=await navigator.mediaDevices.getUserMedia({audio:{mandatory:{chromeMediaSource:'tab',chromeMediaSourceId:m.streamId}},video:false})
   gain=m.volume??1
   play(stream,gain) // capturing silences the tab, so play it here for the host at their own level
   return {ok:true}
  }
  case 'offer':{
   if(!stream)throw Error('Not sharing')
   peers.get(m.peer)?.close()
   const pc=new RTCPeerConnection(config(m.ice));pc.attempt=m.n;peers.set(m.peer,pc);watch(pc,m.peer)
   for(const t of stream.getAudioTracks())pc.addTrack(t,stream)
   await pc.setLocalDescription(await pc.createOffer())
   await gathered(pc)
   return {sdp:music(pc.localDescription.sdp)}
  }
  case 'answer':{
   const pc=peers.get(m.peer)
   // A late reply to an earlier attempt must not break the current one (older versions send no n).
   if(pc&&(m.n===undefined||m.n===pc.attempt)&&pc.signalingState==='have-local-offer')await pc.setRemoteDescription({type:'answer',sdp:music(m.sdp)})
   return {ok:true}
  }
  case 'accept':{
   peers.get('host')?.close()
   gain=m.volume??gain
   const pc=new RTCPeerConnection(config(m.ice));peers.set('host',pc);watch(pc,'host')
   pc.ontrack=e=>play(e.streams[0]||new MediaStream([e.track]),gain)
   await pc.setRemoteDescription({type:'offer',sdp:m.sdp})
   await pc.setLocalDescription(await pc.createAnswer())
   await gathered(pc)
   return {sdp:music(pc.localDescription.sdp)}
  }
  case 'close':peers.get(m.peer)?.close();peers.delete(m.peer);return {ok:true}
  case 'volume':gain=m.volume;if(player)player.volume=gain;return {ok:true}
 }
 return {ok:true}
}
// Guests: report how far behind the host's audio plays here, so lyrics can line up with what you hear.
setInterval(async()=>{
 const pc=peers.get('host')
 if(!pc||pc.connectionState!=='connected')return
 let buffer=0,rtt=0
 for(const r of (await pc.getStats()).values()){
  if(r.type==='inbound-rtp'&&r.kind==='audio'&&r.jitterBufferEmittedCount)buffer=r.jitterBufferDelay/r.jitterBufferEmittedCount
  if(r.type==='candidate-pair'&&r.nominated&&r.state==='succeeded'&&Number.isFinite(r.currentRoundTripTime))rtt=r.currentRoundTripTime
 }
 chrome.runtime.sendMessage({from:'audio',delay:buffer+rtt/2+.03}).catch(()=>{})
},3000)
function stop(){
 for(const pc of peers.values())pc.close()
 peers.clear()
 stream?.getTracks().forEach(t=>t.stop());stream=null
}
