const {MongoClient}=require('mongodb')
const {createHash}=require('node:crypto')
let client
function collection(){
 if(!client){
  const {ATLAS_USER:username,ATLAS_PASSWORD:password}=process.env
  if(!username||!password)throw Error('Missing Atlas configuration')
  client=new MongoClient('mongodb+srv://cluster0.vpmcnbn.mongodb.net/?retryWrites=true&w=majority',{
   auth:{username,password},authSource:'admin',appName:'ListenTogetherAPI',
   maxPoolSize:3,maxIdleTimeMS:60000,serverSelectionTimeoutMS:6000
  })
 }
 return client.db('listen_together').collection('host_queues')
}
module.exports=async function queue(req,res){
 res.setHeader('Cache-Control','private, no-store')
 const origin=req.headers.origin||''
 if(!/^chrome-extension:\/\/[a-p]{32}$/.test(origin))return res.writeHead(403).end()
 res.setHeader('Access-Control-Allow-Origin',origin)
 res.setHeader('Vary','Origin')
 res.setHeader('Access-Control-Allow-Methods','POST')
 res.setHeader('Access-Control-Allow-Headers','Content-Type,X-Queue-Key')
 if(req.method==='OPTIONS')return res.writeHead(204).end()
 if(req.method!=='POST')return res.writeHead(405).end()
 const token=req.headers['x-queue-key']
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return res.writeHead(403).end()
 if(!/^text\/plain(;|$)/i.test(req.headers['content-type']||''))return res.writeHead(415).end()
 try{
  let body=req.body
  if(body===undefined){
   body=''
   for await(const chunk of req){
    body+=chunk
    if(body.length>32000)return res.writeHead(413).end()
   }
  }
  if(typeof body!=='string'||body.length>32000)return res.writeHead(413).end()
  const _id=createHash('sha256').update(token).digest('hex')
  if(body==='read'){
   const doc=await collection().findOne({_id,expiresAt:{$gt:new Date()}},{projection:{ciphertext:1}})
   res.setHeader('Content-Type','text/plain')
   return res.writeHead(200).end(doc?.ciphertext||'')
  }
  if(!/^[\w-]{16}\.[\w-]{24,30000}$/.test(body))return res.writeHead(400).end()
  await collection().updateOne({_id},{$set:{ciphertext:body,updatedAt:new Date(),expiresAt:new Date(Date.now()+30*86400000)}},{upsert:true})
  res.writeHead(204).end()
 }catch(e){
  console.error('Queue unavailable',e.name,e.code)
  res.writeHead(503).end()
 }
}
