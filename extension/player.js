const $=q=>document.querySelector(q),spotify=location.hostname==='open.spotify.com',cloud=location.hostname==='soundcloud.com'
const seconds=e=>e?.textContent.trim().split(':').reduce((a,b)=>a*60+Number(b),0)
const link=()=>spotify?($('[data-testid="context-item-link"]')||$('[data-testid="now-playing-bar"] a[href*="/track/"]')):$('.playbackSoundBadge__titleLink')
const toggle=()=>$(spotify?'[data-testid="control-button-playpause"]':'.playControls__play')
const bar=()=>$(spotify?'[data-testid="playback-progressbar"] [data-testid="progress-bar"],[data-testid="playback-progressbar"],.playback-bar__progress-time + div':'.playbackTimeline__progressWrapper')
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
 }
 if(!Number.isFinite(pos)||!Number.isFinite(duration)||duration<=0)return {}
 const title=(a?.innerText?.trim()||meta?.title||document.title).slice(0,150)
 const artist=spotify?[...document.querySelectorAll('[data-testid="now-playing-bar"] a[href*="/artist/"]')].map(a=>a.innerText.trim()).filter(Boolean).join(', '):''
 const art=spotify?$('[data-testid="now-playing-bar"] img[data-testid="cover-art-image"],[data-testid="now-playing-bar"] img'):null
 const cover=art?.currentSrc||art?.src||meta?.artwork?.at(-1)?.src||(cloud?null:v?.poster)
 if(spotify)url=spotifyTrack(a,title,duration)
 return {cover,ended:!spotify&&!cloud&&v.ended,url,pos,duration,paused,rate:spotify||cloud?1:v.playbackRate,title,artist:(artist||meta?.artist)?.slice(0,100)}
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
 if(m.read){reply(read());return}
 if(m.sync){sync(m.sync).then(reply,()=>reply('Waiting for player'));return true}
})
