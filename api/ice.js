// Hands the host short-lived TURN relay details, used when two networks can't reach each other
// directly. Configure ONE of these in Vercel (without either, only direct links are offered):
//  - Cloudflare Realtime TURN: TURN_KEY_ID + TURN_KEY_TOKEN
//  - any other TURN service:   TURN_URLS (comma separated) + TURN_USERNAME + TURN_CREDENTIAL
const {createHash}=require('node:crypto')
const HOURS=12
// Light per-instance limit: a host asks once per sharing session.
const hits=new Map()
function limited(ip){
 const now=Date.now(),key=createHash('sha256').update(ip).digest('hex')
 if(hits.size>5000)hits.clear()
 const h=hits.get(key)
 if(!h||now>h.until){hits.set(key,{n:1,until:now+15*60000});return false}
 return ++h.n>20
}
async function servers(){
 const {TURN_KEY_ID:id,TURN_KEY_TOKEN:token,TURN_URLS:urls,TURN_USERNAME:username,TURN_CREDENTIAL:credential}=process.env
 if(id&&token){
  const r=await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/'+encodeURIComponent(id)+'/credentials/generate-ice-servers',{
   method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:JSON.stringify({ttl:HOURS*3600}),signal:AbortSignal.timeout(6000)})
  if(!r.ok)throw Error('TURN provider '+r.status)
  // Browsers block port 53, and waiting on it only slows the connection down.
  return [].concat((await r.json()).iceServers||[]).map(s=>({...s,urls:[].concat(s.urls).filter(u=>!/:53(\?|$)/.test(u))}))
 }
 if(urls&&username&&credential)return [{urls:urls.split(',').map(u=>u.trim()).filter(Boolean),username,credential}]
 return []
}
module.exports=async function ice(req,res){
 res.setHeader('Cache-Control','private, no-store')
 const origin=req.headers.origin||''
 if(!/^chrome-extension:\/\/[a-p]{32}$/.test(origin))return res.writeHead(403).end()
 res.setHeader('Access-Control-Allow-Origin',origin)
 res.setHeader('Vary','Origin')
 res.setHeader('Access-Control-Allow-Methods','POST')
 if(req.method==='OPTIONS')return res.writeHead(204).end()
 if(req.method!=='POST')return res.writeHead(405).end()
 if(limited(String(req.headers['x-forwarded-for']||'').split(',')[0].trim()))return res.writeHead(429).end()
 try{
  const iceServers=await servers()
  res.setHeader('Content-Type','application/json')
  res.writeHead(200).end(JSON.stringify({iceServers}))
 }catch(e){
  console.error('TURN unavailable',e.message)
  res.writeHead(503).end()
 }
}
