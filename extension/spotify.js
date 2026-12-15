const albums=new Map()
const normalizeTitle=value=>String(value||'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')
function spotifyTrack(a,title,duration){
 if(!a)return
 const u=new URL(a.href)
 const direct=u.pathname.match(/\/track\/([\w]{22})/)||u.searchParams.get('highlight')?.match(/spotify:track:(\w{22})/)
 if(direct)return location.origin+'/track/'+direct[1]
 const album=u.pathname.match(/\/album\/([a-zA-Z0-9]{22})/)?.[1]
 if(!album)return
 let entry=albums.get(album)
 if(!entry||Date.now()>entry.expires){
  if(albums.size>=30)albums.delete(albums.keys().next().value)
  entry={tracks:[],expires:Date.now()+3600000}
  albums.set(album,entry)
  fetch('https://open.spotify.com/embed/album/'+album,{credentials:'omit',signal:AbortSignal.timeout(8000)})
   .then(r=>r.text()).then(html=>{
    const data=html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i)
    const list=JSON.parse(data[1]).props.pageProps.state.data.entity.trackList
    entry.tracks=list.map(({uri,title,duration})=>({uri,title,duration}))
   }).catch(()=>entry.expires=Date.now()+30000)
 }
 const matches=entry.tracks.filter(t=>normalizeTitle(t.title)===normalizeTitle(title))
 const choice=matches.length===1?matches:matches.filter(t=>Math.abs(t.duration/1000-duration)<2)
 if(choice.length===1&&/^spotify:track:[a-zA-Z0-9]{22}$/.test(choice[0].uri))
  return location.origin+'/track/'+choice[0].uri.split(':')[2]
}
