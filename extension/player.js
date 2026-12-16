const $=q=>document.querySelector(q),spotify=location.hostname==='open.spotify.com',cloud=location.hostname==='soundcloud.com'
const seconds=e=>e?.textContent.trim().split(':').reduce((a,b)=>a*60+Number(b),0)
const link=()=>spotify?($('[data-testid="context-item-link"]')||$('[data-testid="now-playing-bar"] a[href*="/track/"]')):$('.playbackSoundBadge__titleLink')
const toggle=()=>$(spotify?'[data-testid="control-button-playpause"]':'.playControls__play')
const bar=()=>$(spotify?'[data-testid="playback-progressbar"] [data-testid="progress-bar"],[data-testid="playback-progressbar"],.playback-bar__progress-time + div':'.playbackTimeline__progressWrapper')
// Precise position for Spotify/SoundCloud. Best: the exact time from the page's media element
// (search-main.js). Fallback: watch the whole-second clock and time when it ticks over.
let clock=null,textSec=null,textAt=0,phase=false
window.addEventListener('message',e=>{
 const c=e.source===window&&e.data?.ltClock
 if(c&&Number.isFinite(c.pos)&&Number.isFinite(c.duration)&&Number.isFinite(c.at))clock=c
})
const clockEl=()=>$(spotify?'[data-testid="playback-position"]':'.playbackTimeline__timePassed span[aria-hidden]')
if(spotify||cloud)setInterval(()=>{
 const s=seconds(clockEl())
 if(s===textSec)return
 phase=textSec!==null&&s===textSec+1;textAt=Date.now();textSec=s
},50)
function precise(pos,duration,paused){
 const now=Date.now(),c=clock
 if(c&&now-c.at<1500&&Math.abs(c.duration-duration)<3&&Math.abs(c.pos-pos)<2.5)
  return {pos:c.pos+(c.paused?0:(now-c.at)/1000*(c.rate||1)),paused:c.paused}
 if(phase&&!paused&&pos===textSec)return {pos:pos+Math.min(.95,(now-textAt)/1000),paused}
 return {pos,paused}
}
function read(){
 const v=$('video'),a=link(),meta=navigator.mediaSession.metadata
 if($('.ad-showing,.ad-interrupting')||document.title==='Advertisement'||spotify&&(/^(advertisement|spotify ad|advertisement from spotify)$/i.test(meta?.title||'')||!!$('[data-testid="now-playing-bar"] [data-testid="ad-container"]')))return {ad:true}
 let url=a?.href||location.href
 let pos=v?.currentTime,duration=v?.duration,paused=v?.paused
 if(spotify||cloud){
  if((!a&&(!spotify||!meta?.title))||!toggle())return {}
  pos=seconds($(spotify?'[data-testid="playback-position"]':'.playbackTimeline__timePassed span[aria-hidden]'))
  duration=seconds($(spotify?'[data-testid="playback-duration"]':'.playbackTimeline__duration span[aria-hidden]'))
  paused=cloud?!toggle().classList.contains('playing'):toggle().getAttribute('aria-label')==='Play'||!!toggle().querySelector('[data-encore-id="icon"][aria-label="Play"]')
  ;({pos,paused}=precise(pos,duration,paused))
 }
 if(!Number.isFinite(pos)||!Number.isFinite(duration)||duration<=0)return {}
 const title=(a?.innerText?.trim()||meta?.title||document.title).slice(0,150)
 const artist=spotify?[...document.querySelectorAll('[data-testid="now-playing-bar"] a[href*="/artist/"]')].map(a=>a.innerText.trim()).filter(Boolean).join(', '):''
 const art=spotify?$('[data-testid="now-playing-bar"] img[data-testid="cover-art-image"],[data-testid="now-playing-bar"] img'):null
 // Prefer the biggest artwork the page offers: Media Session lists several sizes, srcset may hold larger ones.
 const sizes=[...(meta?.artwork||[])].map(x=>({src:x.src,w:parseInt(x.sizes)||0}))
 for(const part of (art?.srcset||'').split(',')){const [src,w]=part.trim().split(/\s+/);if(src)sizes.push({src,w:parseInt(w)||0})}
 sizes.sort((a,b)=>b.w-a.w)
 const cover=sizes[0]?.src||art?.currentSrc||art?.src||(cloud?null:v?.poster)
 if(spotify)url=spotifyTrack(a,title,duration)
 return {at:Date.now(),cover,ended:!spotify&&!cloud&&v.ended,url,pos,duration,paused,rate:spotify||cloud?1:v.playbackRate,title,artist:(artist||meta?.artist)?.slice(0,100)}
}
let lastClick=0
function click(el){
 if(!el||Date.now()-lastClick<2200)return false
 lastClick=Date.now();el.click();return true
}
function seek(el,fraction){
 const rect=el.getBoundingClientRect()
 const opts={bubbles:true,clientX:rect.left+rect.width*fraction,clientY:rect.top+rect.height/2,view:window}
 for(const type of ['pointerdown','mousedown','pointerup','mouseup','click']){
  const EventClass=type.startsWith('pointer')?PointerEvent:MouseEvent
  el.dispatchEvent(new EventClass(type,{...opts,buttons:type.endsWith('down')?1:0}))
 }
}
async function sync(s){
 const cur=read()
 if(cur.ad)return 'Ad playing · catching up afterward'
 if(spotify&&cur.title&&!cur.url&&cur.title===s.title)return 'Matching Spotify track…'
 const native=spotify||cloud
 if(native&&cur.url?.split('?')[0].replace(/\/intl-[\w-]+\//,'/').replace(/\/$/,'')!==s.url){
  if(!s.paused&&location.pathname.replace(/\/intl-[\w-]+\//,'/').replace(/\/$/,'')===new URL(s.url).pathname)click($(spotify?'[data-testid="action-bar-row"] [data-testid="play-button"]':'.soundTitle__playButton button,.soundTitle__playButton .sc-button-play'))
  return 'Press play on the shared track if needed'
 }
 if(!native&&new URL(s.url).searchParams.get('v')!==new URL(location.href).searchParams.get('v'))return 'Return to the shared track'
 if(!cur.url)return 'Waiting for player · press play once'
 const drift=cur.pos-s.pos
 if(Math.abs(drift)>(native?1.5:0.35)){
  if(native){
   if(!bar())return 'Seek unavailable · use the player timeline'
   seek(bar(),Math.min(1,Math.max(0,s.pos/cur.duration)))
  }else $('video').currentTime=s.pos
 }
 if(!native)$('video').playbackRate=s.rate||1
 if(cur.paused!==s.paused){
  if(native)click(toggle())
  else if(s.paused)$('video').pause()
  else try{await $('video').play()}catch{return 'Click play once in the music tab'}
  return 'Matching playback…'
 }
 return Math.abs(drift)>(native?1.5:0.35)?'Adjusting · '+drift.toFixed(1)+' s':'In sync · '+Math.round(Math.abs(drift)*1000)+' ms'
}
chrome.runtime.onMessage.addListener((m,_,reply)=>{
 if(m.local){
  const v=$('video')
  const range=$('[data-testid="volume-bar"] input[type="range"],input[data-testid="volume-bar"],input[type="range"][aria-label*="volume" i]')
  const slider=cloud?$('.volume__sliderWrapper'):null
  const level=m.volume/100
  if(Number.isFinite(level)&&level>=0&&level<=1){
   if(spotify&&range){
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(range,String(level*Number(range.max||100)))
    for(const type of ['input','change'])range.dispatchEvent(new Event(type,{bubbles:true}))
   }else if(cloud&&slider){
    const rect=slider.getBoundingClientRect()
    const opts={bubbles:true,clientX:rect.left+rect.width/2,clientY:rect.bottom-level*rect.height}
    for(const type of ['mousedown','mouseup','click'])slider.dispatchEvent(new MouseEvent(type,opts))
   }else if(!spotify&&!cloud&&v){v.volume=level;v.muted=level===0}
  }
  const volume=spotify&&range?range.value/Number(range.max||100):cloud&&slider?.hasAttribute('aria-valuenow')?Number(slider.getAttribute('aria-valuenow'))/Number(slider.getAttribute('aria-valuemax')||1):!spotify&&!cloud&&v?(v.muted?0:v.volume):null
  const s=read()
  reply({volume:volume===null?null:Math.round(volume*100),playing:!!s.url&&!s.paused&&!s.ad,url:s.url});return
 }
 if(m.start){
  if(!read().ad&&new URL(m.start).pathname===location.pathname){
   if(spotify||cloud){
    if(read().url===m.start){if(read().paused)click(toggle())}
    else click($(spotify?'[data-testid="action-bar-row"] [data-testid="play-button"]':'.soundTitle__playButton button,.soundTitle__playButton .sc-button-play'))
   }else if(location.href.split('&')[0]===m.start)$('video')?.play().catch(()=>{})
  }
  reply(true);return
 }
 if(m.transport){reply(transport(m.transport));return}
 if(m.canvas){
  const id=Math.random().toString(36).slice(2)
  const done=e=>{if(e.source!==window||e.data?.ltCanvasResult?.id!==id)return;window.removeEventListener('message',done);clearTimeout(t);reply(e.data.ltCanvasResult.url||'')}
  const t=setTimeout(()=>{window.removeEventListener('message',done);reply('')},8000)
  window.addEventListener('message',done)
  window.postMessage({ltCanvas:{id,url:m.canvas}},location.origin)
  return true
 }
 if(m.search){
  const id=Math.random().toString(36).slice(2)
  const done=e=>{if(e.source!==window||e.data?.ltResult?.id!==id)return;window.removeEventListener('message',done);clearTimeout(t);reply(e.data.ltResult)}
  const t=setTimeout(()=>{window.removeEventListener('message',done);reply({error:'Search timed out. Refresh the music tab.'})},10000)
  window.addEventListener('message',done)
  window.postMessage({ltSearch:{id,q:m.search}},location.origin)
  return true
 }
 if(m.read){reply(read());return}
 if(m.sync){sync(m.sync).then(reply,()=>reply('Waiting for player'));return true}
})

function transport(kind){
 const v=$('video'),yt=location.hostname==='www.youtube.com',ytm=location.hostname==='music.youtube.com'
 if(kind==='pause'){
  if(!spotify&&!cloud&&v){v.pause();return true}
  const r=read();if(r.url&&!r.paused)toggle()?.click();return true
 }
 if(kind==='toggle'){
  if(!spotify&&!cloud&&v){v.paused?v.play().catch(()=>{}):v.pause();return true}
  const t=toggle();if(!t)return false;t.click();return true
 }
 const sel=kind==='next'
  ?(spotify?'[data-testid="control-button-skip-forward"]':cloud?'.skipControl__next':ytm?'.next-button':'.ytp-next-button')
  :(spotify?'[data-testid="control-button-skip-back"]':cloud?'.skipControl__previous':ytm?'.previous-button':'.ytp-prev-button')
 const b=$(sel)
 if(b&&b.offsetParent!==null&&!b.disabled&&b.getAttribute('aria-disabled')!=='true'){b.click();return true}
 if(kind==='prev'&&v&&(yt||ytm)){v.currentTime=0;return true}
 return false
}
