const sites=['open.spotify.com','music.youtube.com','www.youtube.com','soundcloud.com']
function track(raw){
 try{
  const u=new URL(raw),h=u.hostname
  if(!sites.includes(h)||u.origin!=='https://'+h)return
  if(h===sites[0]&&/^\/(intl-[\w-]+\/)?track\/[a-zA-Z0-9]{22}$/.test(u.pathname))return u.origin+'/track/'+u.pathname.split('/').pop()
  if(h===sites[3]&&/^\/[\w-]+\/[\w-]+\/?$/.test(u.pathname))return u.origin+u.pathname.replace(/\/$/,'')
  const id=u.searchParams.get('v')
  if([sites[1],sites[2]].includes(h)&&u.pathname==='/watch'&&/^[\w-]{11}$/.test(id))return u.origin+'/watch?v='+id
 }catch{}
}
