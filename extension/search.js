// YouTube search for the background script (works for YouTube and YouTube Music rooms).
async function ytSearch(q,platform){
 const r=await fetch('https://www.youtube.com/results?search_query='+encodeURIComponent(q)+'&sp=EgIQAQ%253D%253D',{credentials:'omit',signal:AbortSignal.timeout(9000)})
 const html=await r.text()
 const raw=html.match(/ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/)?.[1]
 if(!raw)throw Error('YouTube search is unavailable right now.')
 const out=[],host=platform==='music.youtube.com'?'music.youtube.com':'www.youtube.com'
 ;(function walk(o){
  if(!o||typeof o!=='object'||out.length>=8)return
  const v=o.videoRenderer
  if(v?.videoId&&v.lengthText){
   out.push({url:'https://'+host+'/watch?v='+v.videoId,title:v.title?.runs?.map(x=>x.text).join('')||'Untitled',artist:v.ownerText?.runs?.[0]?.text||'',length:v.lengthText.simpleText||'',thumb:'https://i.ytimg.com/vi/'+v.videoId+'/mqdefault.jpg'})
   return
  }
  for(const k in o)walk(o[k])
 })(JSON.parse(raw))
 return out
}
