// Accounts, friends and room invites for Listen Together, stored in MongoDB Atlas.
// POST JSON {action, ...}. Signed-in calls send "Authorization: Bearer <token>".
const {MongoClient,ObjectId}=require('mongodb')
const {scrypt,randomBytes,createHash,timingSafeEqual}=require('node:crypto')

let client,indexed
function db(){
 if(!client){
  const {ATLAS_USER:username,ATLAS_PASSWORD:password}=process.env
  if(!username||!password)throw Error('Missing Atlas configuration')
  client=new MongoClient('mongodb+srv://cluster0.vpmcnbn.mongodb.net/?retryWrites=true&w=majority',{
   auth:{username,password},authSource:'admin',appName:'ListenTogetherAccounts',
   maxPoolSize:3,maxIdleTimeMS:60000,serverSelectionTimeoutMS:6000
  })
 }
 const d=client.db('listen_together')
 return {users:d.collection('users'),sessions:d.collection('sessions'),invites:d.collection('invites'),attempts:d.collection('attempts'),asks:d.collection('asks')}
}
async function ensureIndexes(c){
 if(indexed)return
 await Promise.all([
  c.users.createIndex({email:1},{unique:true}),
  c.sessions.createIndex({expiresAt:1},{expireAfterSeconds:0}),
  c.invites.createIndex({expiresAt:1},{expireAfterSeconds:0}),
  c.invites.createIndex({to:1}),
  c.attempts.createIndex({expiresAt:1},{expireAfterSeconds:0}),
  c.asks.createIndex({expiresAt:1},{expireAfterSeconds:0}),
  c.asks.createIndex({to:1}),c.asks.createIndex({from:1})
 ])
 indexed=true
}

class Fail extends Error{constructor(status,message){super(message);this.status=status}}
const fail=(status,message)=>{throw new Fail(status,message)}
const sha=x=>createHash('sha256').update(x).digest('hex')
const hashPassword=(password,salt)=>new Promise((ok,no)=>scrypt(password,salt,64,{N:16384,r:8,p:1},(e,k)=>e?no(e):ok(k)))
const ASK_MS=10*60000,ONLINE_MS=2*60*1000,SESSION_MS=30*86400000,INVITE_MS=6*3600000

function cleanEmail(v){
 const e=typeof v==='string'?v.trim().toLowerCase():''
 if(e.length>200||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))fail(400,'Enter a valid email address.')
 return e
}
function cleanName(v){
 const n=typeof v==='string'?v.trim().replace(/\s+/g,' '):''
 if(!n||n.length>24)fail(400,'Name must be 1–24 characters.')
 return n
}
function cleanPassword(v){
 if(typeof v!=='string'||v.length<8||v.length>200)fail(400,'Password must be at least 8 characters.')
 return v
}
// What a signed-in user is listening to right now, shown to their friends (with the room invite
// so friends can join in one tap). Everything is length-checked; covers only from music CDNs.
const SITES=['open.spotify.com','music.youtube.com','www.youtube.com','soundcloud.com']
function cleanNow(n){
 if(!n||typeof n!=='object')return null
 const str=(v,max)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,max):''
 const out={room:str(n.room,40),song:str(n.song,120),artist:str(n.artist,100),host:n.host===true}
 if(SITES.includes(n.platform))out.platform=n.platform
 if(typeof n.cover==='string'&&n.cover.length<400&&/^https:\/\/([\w-]+\.)*(scdn\.co|spotifycdn\.com|ytimg\.com|googleusercontent\.com|sndcdn\.com|ggpht\.com)\//.test(n.cover))out.cover=n.cover
 return out.room||out.song?out:null
}
const oid=v=>{try{return new ObjectId(String(v))}catch{fail(400,'Unknown person.')}}

// Simple brute-force guard: at most 8 failed sign-ins per email (and 40 per IP) every 15 minutes.
async function limited(c,keys){
 const docs=await c.attempts.find({_id:{$in:keys}}).toArray()
 if(docs.some(d=>d.count>=(d._id.startsWith('ip:')?40:8)))fail(429,'Too many attempts. Try again in 15 minutes.')
}
async function failed(c,keys){
 const expiresAt=new Date(Date.now()+15*60000)
 await Promise.all(keys.map(_id=>c.attempts.updateOne({_id},{$inc:{count:1},$setOnInsert:{expiresAt}},{upsert:true})))
}

async function session(c,user){
 const token=randomBytes(32).toString('base64url')
 await c.sessions.insertOne({_id:sha(token),user:user._id,expiresAt:new Date(Date.now()+SESSION_MS)})
 return {token,user:{id:String(user._id),name:user.name,email:user.email}}
}
async function signedIn(c,req){
 const m=/^Bearer ([\w-]{43})$/.exec(req.headers.authorization||'')
 if(!m)fail(401,'Please sign in.')
 const s=await c.sessions.findOne({_id:sha(m[1]),expiresAt:{$gt:new Date()}})
 if(!s)fail(401,'Your session expired. Please sign in again.')
 const user=await c.users.findOne({_id:s.user})
 if(!user)fail(401,'Please sign in.')
 return {user,sessionId:s._id}
}

const actions={
 async signup(c,b,req,ip){
  const email=cleanEmail(b.email),name=cleanName(b.name),password=cleanPassword(b.password)
  await limited(c,['ip:'+ip])
  const salt=randomBytes(16)
  const hash=await hashPassword(password,salt)
  const user={email,name,salt:salt.toString('base64'),hash:hash.toString('base64'),friends:[],requests:[],created:new Date(),seen:new Date()}
  try{user._id=(await c.users.insertOne(user)).insertedId}
  catch(e){if(e.code===11000)fail(409,'An account with this email already exists. Sign in instead.');throw e}
  return session(c,user)
 },
 async login(c,b,req,ip){
  const email=cleanEmail(b.email)
  if(typeof b.password!=='string')fail(400,'Enter your password.')
  const keys=['email:'+email,'ip:'+ip]
  await limited(c,keys)
  const user=await c.users.findOne({email})
  const hash=await hashPassword(b.password,user?Buffer.from(user.salt,'base64'):randomBytes(16))
  if(!user||!timingSafeEqual(hash,Buffer.from(user.hash,'base64'))){
   await failed(c,keys);fail(401,'Wrong email or password.')
  }
  await c.attempts.deleteOne({_id:'email:'+email})
  return session(c,user)
 },
 async logout(c,b,req){
  const {sessionId}=await signedIn(c,req)
  await c.sessions.deleteOne({_id:sessionId})
  return {ok:true}
 },
 // The panel polls this: it also marks you online and shares what you're listening to with friends.
 async me(c,b,req){
  const {user}=await signedIn(c,req)
  const listening=typeof b.listening==='string'?b.listening.slice(0,120):''
  // hidden: in a private room, friends see you as offline.
  const hidden=b.hidden===true
  await c.users.updateOne({_id:user._id},{$set:{seen:new Date(),hidden,listening:hidden?'':listening,now:hidden?null:cleanNow(b.now)}})
  const ids=[...user.friends,...user.requests]
  const people=new Map((await c.users.find({_id:{$in:ids}},{projection:{name:1,email:1,seen:1,listening:1,now:1,hidden:1}}).toArray()).map(u=>[String(u._id),u]))
  const now=Date.now()
  const card=id=>{const u=people.get(String(id));if(!u)return null;const on=now-u.seen<ONLINE_MS&&!u.hidden;return {id:String(u._id),name:u.name,email:u.email,online:on,listening:on?u.listening||'':'',now:on&&user.friends.some(f=>f.equals(u._id))?u.now||null:null}}
  const asks=await c.asks.find({to:user._id,status:'pending',expiresAt:{$gt:new Date()}}).sort({at:1}).limit(10).toArray()
  const sent=await c.asks.find({from:user._id,expiresAt:{$gt:new Date()}}).limit(10).toArray()
  const invites=await c.invites.find({to:user._id,expiresAt:{$gt:new Date()}}).sort({at:-1}).limit(10).toArray()
  return {
   user:{id:String(user._id),name:user.name,email:user.email},
   friends:user.friends.map(card).filter(Boolean).sort((a,b)=>b.online-a.online||a.name.localeCompare(b.name)),
   requests:user.requests.map(card).filter(Boolean),
   asks:asks.map(a=>({id:String(a._id),from:String(a.from),name:a.fromName,at:a.at})),
   sent:sent.map(a=>({to:String(a.to),status:a.status})),
   invites:invites.map(i=>({id:String(i._id),fromId:String(i.from),from:i.fromName,invite:i.invite,title:i.title,platform:i.platform,at:i.at}))
  }
 },
 async rename(c,b,req){
  const {user}=await signedIn(c,req)
  const name=cleanName(b.name)
  await c.users.updateOne({_id:user._id},{$set:{name}})
  return {ok:true,name}
 },
 async add(c,b,req){
  const {user}=await signedIn(c,req)
  const email=cleanEmail(b.email)
  if(email===user.email)fail(400,'That’s your own email.')
  const other=await c.users.findOne({email})
  if(!other)fail(404,'No Listen Together account uses that email.')
  if(user.friends.some(id=>id.equals(other._id)))return {status:'friends'}
  if(user.requests.some(id=>id.equals(other._id))){
   await befriend(c,user._id,other._id);return {status:'friends'}
  }
  if((other.requests||[]).length>=100)fail(429,'That person has too many pending requests.')
  await c.users.updateOne({_id:other._id},{$addToSet:{requests:user._id}})
  return {status:'sent'}
 },
 async respond(c,b,req){
  const {user}=await signedIn(c,req)
  const id=oid(b.id)
  if(!user.requests.some(x=>x.equals(id)))fail(404,'That request is gone.')
  if(b.accept===true)await befriend(c,user._id,id)
  else await c.users.updateOne({_id:user._id},{$pull:{requests:id}})
  return {ok:true}
 },
 async remove(c,b,req){
  const {user}=await signedIn(c,req)
  const id=oid(b.id)
  await c.users.updateOne({_id:user._id},{$pull:{friends:id,requests:id}})
  await c.users.updateOne({_id:id},{$pull:{friends:user._id,requests:user._id}})
  return {ok:true}
 },
 async invite(c,b,req){
  const {user}=await signedIn(c,req)
  const id=oid(b.id)
  if(!user.friends.some(x=>x.equals(id)))fail(403,'You can only invite friends.')
  if(typeof b.invite!=='string'||!/^[\w-]{43}\.[\w-]{87}$/.test(b.invite))fail(400,'No room to invite to.')
  if(await c.invites.countDocuments({to:id,expiresAt:{$gt:new Date()}})>=20)fail(429,'Your friend has too many pending invites.')
  await c.invites.deleteMany({to:id,from:user._id})
  await c.invites.insertOne({to:id,from:user._id,fromName:user.name,invite:b.invite,
   title:typeof b.title==='string'?b.title.slice(0,120):'',platform:typeof b.platform==='string'?b.platform.slice(0,40):'',
   at:new Date(),expiresAt:new Date(Date.now()+INVITE_MS)})
  return {ok:true}
 },
 // Ask a friend who is hosting a (non-private) room to let you in. They see it right away.
 async ask(c,b,req){
  const {user}=await signedIn(c,req)
  const id=oid(b.id)
  if(!user.friends.some(x=>x.equals(id)))fail(403,'You can only ask friends.')
  const host=await c.users.findOne({_id:id},{projection:{seen:1,hidden:1,now:1}})
  if(!host||host.hidden||!host.now?.host||Date.now()-host.seen>ONLINE_MS)fail(409,'They aren’t hosting a room right now.')
  if(await c.asks.countDocuments({to:id,status:'pending',expiresAt:{$gt:new Date()}})>=10)fail(429,'They have too many requests. Try again shortly.')
  await c.asks.updateOne({to:id,from:user._id},{$set:{fromName:user.name,status:'pending',at:new Date(),expiresAt:new Date(Date.now()+ASK_MS)}},{upsert:true})
  return {ok:true}
 },
 // Asker: withdraw a request before the host answers.
 async cancel(c,b,req){
  const {user}=await signedIn(c,req)
  await c.asks.deleteOne({to:oid(b.id),from:user._id,status:'pending'})
  return {ok:true}
 },
 // Host: accept (sends your room invite to the asker) or decline.
 async answer(c,b,req){
  const {user}=await signedIn(c,req)
  const ask=await c.asks.findOne({_id:oid(b.id),to:user._id,status:'pending'})
  if(!ask)fail(404,'That request is gone.')
  if(b.accept!==true){await c.asks.updateOne({_id:ask._id},{$set:{status:'declined'}});return {ok:true}}
  if(typeof b.invite!=='string'||!/^[\w-]{43}\.[\w-]{87}$/.test(b.invite))fail(400,'No room to let them into.')
  await c.invites.deleteMany({to:ask.from,from:user._id})
  await c.invites.insertOne({to:ask.from,from:user._id,fromName:user.name,invite:b.invite,
   title:typeof b.title==='string'?b.title.slice(0,120):'',platform:typeof b.platform==='string'?b.platform.slice(0,40):'',
   at:new Date(),expiresAt:new Date(Date.now()+INVITE_MS)})
  await c.asks.updateOne({_id:ask._id},{$set:{status:'accepted'}})
  return {ok:true}
 },
 async dismiss(c,b,req){
  const {user}=await signedIn(c,req)
  await c.invites.deleteOne({_id:oid(b.id),to:user._id})
  return {ok:true}
 }
}
async function befriend(c,a,b){
 await c.users.updateOne({_id:a},{$addToSet:{friends:b},$pull:{requests:b}})
 await c.users.updateOne({_id:b},{$addToSet:{friends:a},$pull:{requests:a}})
}

module.exports=async function account(req,res){
 res.setHeader('Cache-Control','private, no-store')
 const origin=req.headers.origin||''
 if(!/^chrome-extension:\/\/[a-p]{32}$/.test(origin))return res.writeHead(403).end()
 res.setHeader('Access-Control-Allow-Origin',origin)
 res.setHeader('Vary','Origin')
 res.setHeader('Access-Control-Allow-Methods','POST')
 res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization')
 if(req.method==='OPTIONS')return res.writeHead(204).end()
 if(req.method!=='POST')return res.writeHead(405).end()
 const send=(status,data)=>{res.setHeader('Content-Type','application/json');res.writeHead(status).end(JSON.stringify(data))}
 try{
  let body=req.body
  if(body===undefined||typeof body==='string'){
   let raw=typeof body==='string'?body:''
   if(body===undefined)for await(const chunk of req){raw+=chunk;if(raw.length>8000)return send(413,{error:'Too large.'})}
   try{body=JSON.parse(raw||'{}')}catch{return send(400,{error:'Bad request.'})}
  }
  const action=actions[body?.action]
  if(!action||!Object.hasOwn(actions,body.action))return send(400,{error:'Unknown action.'})
  const c=db()
  await ensureIndexes(c)
  const ip=String(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'').split(',')[0].trim().slice(0,60)
  send(200,await action(c,body,req,ip))
 }catch(e){
  if(e instanceof Fail)return send(e.status,{error:e.message})
  console.error('Account API error',e.name,e.code)
  send(503,{error:'Accounts are unavailable right now. Try again shortly.'})
 }
}
