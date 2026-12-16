// Runs in the music page itself (not the isolated extension world) so it can reuse the
// page's own sign-in to search: Spotify's access token, SoundCloud's client_id.
// player.js asks via window.postMessage({ltSearch:{id,q}}) and gets {ltResult:{id,items|error}}.
(()=>{
 const spotify=location.hostname==='open.spotify.com'
 let token='',clientId='',clientToken='',appVersion='',searchHash=''
 const look=(url,headers)=>{
  try{
   if(spotify){
    const get=k=>headers&&(headers.get?.(k)||headers[k]||headers[k.replace(/(^|-)\w/g,c=>c.toUpperCase())])
    const auth=get('authorization')
    if(typeof auth==='string'&&/^Bearer [\w-]{40,}/.test(auth))token=auth
    const ct=get('client-token');if(typeof ct==='string'&&ct.length>20)clientToken=ct
    const av=get('spotify-app-version');if(typeof av==='string')appVersion=av
    // If the user searched in Spotify itself, remember the search query's id.
    const h=String(url).includes('pathfinder')&&String(url).match(/searchDesktop[\s\S]*?([0-9a-f]{64})/)
    if(h)searchHash=h[1]
   }else{
    const id=new URL(String(url),location.href).searchParams.get('client_id')
    if(id)clientId=id
   }
  }catch{}
 }
 // Ad skipper: remember every audio/video element the player uses, so an ad can be muted and
 // fast-forwarded the moment the extension sees one (Spotify/SoundCloud don't put them in the page).
 const media=new Set()
 const origPlay=HTMLMediaElement.prototype.play
 HTMLMediaElement.prototype.play=function(){media.add(this);return origPlay.apply(this,arguments)}
 const origCreate=document.createElement
 document.createElement=function(tag){const el=origCreate.apply(this,arguments);if(/^(audio|video)$/i.test(String(tag)))media.add(el);return el}
 // Exact play position for synced lyrics: the on-screen clock only shows whole seconds.
 setInterval(()=>{
  let best=null
  for(const m of media){
   try{if(m.isConnected===false&&m.paused)continue;if(!Number.isFinite(m.duration)||m.duration<=0||m.readyState<1)continue;if(!best||!m.paused&&best.paused)best=m}catch{}
  }
  if(best)window.postMessage({ltClock:{pos:best.currentTime,duration:best.duration,paused:best.paused,rate:best.playbackRate,at:Date.now()}},location.origin)
 },250)
 let skipping=false
 window.addEventListener('message',e=>{
  if(e.source!==window||typeof e.data?.ltAd!=='boolean')return
  if(e.data.ltAd){
   skipping=true
   for(const m of media){
    try{
     m.muted=true
     if(Number.isFinite(m.duration)&&m.duration>0&&m.duration<120&&m.currentTime<m.duration-.4)m.currentTime=m.duration-.2
     m.playbackRate=16
    }catch{}
   }
  }else if(skipping){
   skipping=false
   for(const m of media){try{m.playbackRate=1;m.muted=false}catch{}}
  }
 })
 const origFetch=window.fetch
 window.fetch=function(input,init){
  try{
   const url=input instanceof Request?input.url:input
   const headers=init?.headers?new Headers(init.headers):input instanceof Request?input.headers:null
   look(url,headers)
   if(spotify&&!searchHash&&String(url).includes('pathfinder')&&typeof init?.body==='string'&&init.body.includes('searchDesktop'))
    {searchHash=JSON.parse(init.body).extensions?.persistedQuery?.sha256Hash||'';searchOp='searchDesktop'}
  }catch{}
  return origFetch.apply(this,arguments)
 }
 const open=XMLHttpRequest.prototype.open,setHeader=XMLHttpRequest.prototype.setRequestHeader
 XMLHttpRequest.prototype.open=function(m,url){look(url);return open.apply(this,arguments)}
 XMLHttpRequest.prototype.setRequestHeader=function(k,v){if(/^(authorization|client-token|spotify-app-version)$/i.test(k))look('',{[k.toLowerCase()]:v});return setHeader.apply(this,arguments)}

 const time=ms=>{const s=Math.round(ms/1000);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
 // Find the id of one of Spotify's own track-search queries inside the web player's scripts.
 // "assistedCurationSearch" (the "add songs to playlist" search) lives in the main bundle,
 // "searchDesktop" (the search page) in a lazy chunk; either returns searchV2.tracksV2.
 let searchOp='searchDesktop'
 async function findSearchHash(){
  if(searchHash)return searchHash
  const urls=new Set([...document.scripts].map(s=>s.src),...performance.getEntriesByType('resource').map(e=>e.name))
  for(const u of urls){
   if(!/^https:\/\/(open\.spotifycdn\.com|open\.spotify\.com)\/.*\.js(\?|$)/.test(u))continue
   try{
    const text=await (await origFetch(u)).text()
    const a=text.match(/"assistedCurationSearch","query","([0-9a-f]{64})"/)
    if(a){searchOp='assistedCurationSearch';return searchHash=a[1]}
    const m=text.match(/"searchDesktop","query","([0-9a-f]{64})"/)
    if(m){searchOp='searchDesktop';return searchHash=m[1]}
   }catch{}
  }
  return ''
 }
 // Spotify's result layout varies between its queries, so find the track object wherever it is
 // (the object whose uri is spotify:track:…) and read each field from the shapes Spotify uses.
 function trackObject(x){
  let best=null
  ;(function walk(o,depth){
   if(!o||typeof o!=='object'||depth>6)return
   if(typeof o.uri==='string'&&/^spotify:track:[A-Za-z0-9]{22}$/.test(o.uri)){if(!best||(!best.name&&o.name))best=o;if(o.name)return}
   for(const k in o)walk(o[k],depth+1)
  })(x,0)
  return best
 }
 // Every track object anywhere in a response (used if Spotify changes its result layout).
 function allTracks(x){
  const out=[]
  ;(function walk(o,depth){
   if(!o||typeof o!=='object'||depth>8||out.length>=12)return
   if(typeof o.uri==='string'&&/^spotify:track:[A-Za-z0-9]{22}$/.test(o.uri)){out.push(spotifyItem(o));return}
   for(const k in o)walk(o[k],depth+1)
  })(x,0)
  return out
 }
 // Missing name or cover? Ask Spotify's public oEmbed (same site, no sign-in needed).
 async function fillIn(t){
  if(t.title&&t.thumb)return t
  try{
   const d=await (await origFetch('https://open.spotify.com/oembed?url='+encodeURIComponent(t.url))).json()
   return {...t,title:t.title||d.title||'',thumb:t.thumb||d.thumbnail_url||''}
  }catch{return t}
 }
 const spotifyItem=x=>{
  const d=trackObject(x)
  if(!d)return null
  const artists=(d.artists?.items||d.artists||[]).map(a=>a?.profile?.name||a?.name).filter(Boolean)
  const firstArtist=d.firstArtist?.items?.map(a=>a?.profile?.name).filter(Boolean)||[]
  const sources=d.albumOfTrack?.coverArt?.sources||d.album?.images||d.coverArt?.sources||d.albumOfTrack?.images||[]
  const cover=[...sources].sort((a,b)=>(a.width||0)-(b.width||0)).find(x=>(x.width||0)>=200)?.url||sources[0]?.url||''
  const ms=d.duration?.totalMilliseconds??d.trackDuration?.totalMilliseconds??d.duration_ms??0
  return {url:'https://open.spotify.com/track/'+d.uri.split(':')[2],title:d.name||d.title||'',artist:[...new Set([...artists,...firstArtist])].join(', '),thumb:cover,length:ms?time(ms):''}
 }
 async function spotifySearch(q){
  if(!token)throw Error('Play or click something in Spotify first, then search again.')
  let status=0
  // 1) Spotify's public Web API with the web player's token.
  try{
   const r=await origFetch('https://api.spotify.com/v1/search?type=track&limit=8&q='+encodeURIComponent(q),{headers:{authorization:token}})
   status=r.status
   if(r.ok){
    const data=await r.json()
    return (data.tracks?.items||[]).map(t=>({
     url:'https://open.spotify.com/track/'+t.id,title:t.name,artist:(t.artists||[]).map(a=>a.name).join(', '),
     thumb:(t.album?.images||[]).slice(-2)[0]?.url||'',length:time(t.duration_ms||0)
    }))
   }
  }catch{}
  // 2) The same search the web player uses.
  const hash=await findSearchHash()
  if(hash){
   const headers={authorization:token,'content-type':'application/json;charset=UTF-8','app-platform':'WebPlayer',accept:'application/json'}
   if(clientToken)headers['client-token']=clientToken
   if(appVersion)headers['spotify-app-version']=appVersion
   const variables=searchOp==='assistedCurationSearch'?{term:q,limit:10,numberOfTopResults:5}
    :{searchTerm:q,offset:0,limit:10,numberOfTopResults:5,includeAudiobooks:false,includeArtistHasConcertsField:false,includePreReleases:false,includeLocalConcertsField:false,includeAuthors:false}
   const body={variables,operationName:searchOp,extensions:{persistedQuery:{version:1,sha256Hash:hash}}}
   const r=await origFetch('https://api-partner.spotify.com/pathfinder/v2/query',{method:'POST',headers,body:JSON.stringify(body)})
   status=r.status
   if(r.ok){
    const data=await r.json()
    const list=data.data?.searchV2?.tracksV2?.items||data.data?.searchV2?.tracks?.items||[]
    const seen=new Set()
    let items=list.map(spotifyItem).filter(Boolean)
    if(!items.length)items=allTracks(data.data||data)
    items=items.filter(t=>t&&!seen.has(t.url)&&seen.add(t.url)).slice(0,8)
    items=await Promise.all(items.map(fillIn))
    items=items.filter(t=>t.title)
    if(items.length||!data.errors)return items.slice(0,8)
    status='query'
   }
  }
  throw Error(status===401?'Spotify sign-in expired. Refresh the Spotify tab.':status===429?'Spotify is limiting searches. Wait a minute and try again.'
   :!hash?'Search once inside Spotify (top search bar), then try here again.':'Spotify search failed ('+status+'). Refresh the Spotify tab and try again.')
 }
 // Spotify Canvas: the short looping video shown behind some songs in Spotify.
 let canvasHash=''
 async function findCanvasHash(){
  if(canvasHash)return canvasHash
  const urls=new Set([...document.scripts].map(s=>s.src),...performance.getEntriesByType('resource').map(e=>e.name))
  for(const u of urls){
   if(!/^https:\/\/(open\.spotifycdn\.com|open\.spotify\.com)\/.*\.js(\?|$)/.test(u))continue
   try{const m=(await (await origFetch(u)).text()).match(/"canvas","query","([0-9a-f]{64})"/);if(m)return canvasHash=m[1]}catch{}
  }
  return ''
 }
 async function canvas(trackUrl){
  const id=String(trackUrl).match(/track\/([A-Za-z0-9]{22})/)?.[1]
  if(!spotify||!id||!token)return ''
  const hash=await findCanvasHash()
  if(!hash)return ''
  const headers={authorization:token,'content-type':'application/json;charset=UTF-8','app-platform':'WebPlayer',accept:'application/json'}
  if(clientToken)headers['client-token']=clientToken
  if(appVersion)headers['spotify-app-version']=appVersion
  const r=await origFetch('https://api-partner.spotify.com/pathfinder/v2/query',{method:'POST',headers,
   body:JSON.stringify({variables:{trackUri:'spotify:track:'+id},operationName:'canvas',extensions:{persistedQuery:{version:1,sha256Hash:hash}}})})
  if(!r.ok)return ''
  const c=(await r.json()).data?.trackUnion?.canvas
  return typeof c?.url==='string'&&/\.mp4(\?|$)/.test(c.url)?c.url:''
 }
 async function search(q){
  if(spotify)return spotifySearch(q)
  if(!clientId)throw Error('Play something on SoundCloud first, then search again.')
  const r=await origFetch('https://api-v2.soundcloud.com/search/tracks?limit=8&q='+encodeURIComponent(q)+'&client_id='+clientId)
  if(!r.ok)throw Error('SoundCloud search failed. Refresh the SoundCloud tab.')
  const data=await r.json()
  return (data.collection||[]).filter(t=>t.permalink_url).map(t=>({
   url:t.permalink_url.split('?')[0],title:t.title,artist:t.user?.username||'',
   thumb:(t.artwork_url||t.user?.avatar_url||'').replace('-large.','-t300x300.'),length:time(t.full_duration||t.duration||0)
  }))
 }
 window.addEventListener('message',e=>{
  if(e.source===window&&e.data?.ltCanvas){
   const {id,url}=e.data.ltCanvas
   canvas(url).then(u=>window.postMessage({ltCanvasResult:{id,url:u}},location.origin),()=>window.postMessage({ltCanvasResult:{id,url:''}},location.origin))
   return
  }
  if(e.source!==window||!e.data?.ltSearch)return
  const {id,q}=e.data.ltSearch
  search(String(q).slice(0,120)).then(items=>window.postMessage({ltResult:{id,items}},location.origin),err=>window.postMessage({ltResult:{id,error:err.message}},location.origin))
 })
})()
