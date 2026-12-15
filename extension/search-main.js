// Runs in the music page itself (not the isolated extension world) so it can reuse the
// page's own sign-in to search: Spotify's access token, SoundCloud's client_id.
// player.js asks via window.postMessage({ltSearch:{id,q}}) and gets {ltResult:{id,items|error}}.
(()=>{
 const spotify=location.hostname==='open.spotify.com'
 let token='',clientId=''
 const look=(url,headers)=>{
  try{
   if(spotify){
    const auth=headers&&(headers.get?.('authorization')||headers.authorization||headers.Authorization)
    if(typeof auth==='string'&&/^Bearer [\w-]{40,}/.test(auth))token=auth
   }else{
    const id=new URL(String(url),location.href).searchParams.get('client_id')
    if(id)clientId=id
   }
  }catch{}
 }
 const origFetch=window.fetch
 window.fetch=function(input,init){
  try{
   const url=input instanceof Request?input.url:input
   const headers=init?.headers?new Headers(init.headers):input instanceof Request?input.headers:null
   look(url,headers)
  }catch{}
  return origFetch.apply(this,arguments)
 }
 const open=XMLHttpRequest.prototype.open,setHeader=XMLHttpRequest.prototype.setRequestHeader
 XMLHttpRequest.prototype.open=function(m,url){look(url);return open.apply(this,arguments)}
 XMLHttpRequest.prototype.setRequestHeader=function(k,v){if(/^authorization$/i.test(k))look('',{authorization:v});return setHeader.apply(this,arguments)}

 const time=ms=>{const s=Math.round(ms/1000);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
 async function search(q){
  if(spotify){
   if(!token)throw Error('Play something in Spotify first, then search again.')
   const r=await origFetch('https://api.spotify.com/v1/search?type=track&limit=8&q='+encodeURIComponent(q),{headers:{authorization:token}})
   if(!r.ok)throw Error(r.status===401?'Spotify sign-in expired. Refresh the Spotify tab.':'Spotify search failed.')
   const data=await r.json()
   return (data.tracks?.items||[]).map(t=>({
    url:'https://open.spotify.com/track/'+t.id,title:t.name,artist:(t.artists||[]).map(a=>a.name).join(', '),
    thumb:(t.album?.images||[]).slice(-2)[0]?.url||'',length:time(t.duration_ms||0)
   }))
  }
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
  if(e.source!==window||!e.data?.ltSearch)return
  const {id,q}=e.data.ltSearch
  search(String(q).slice(0,120)).then(items=>window.postMessage({ltResult:{id,items}},location.origin),err=>window.postMessage({ltResult:{id,error:err.message}},location.origin))
 })
})()
