const {MongoClient}=require('mongodb')
const http=require('node:http')
const {createHash}=require('node:crypto')
const client=new MongoClient('mongodb+srv://cluster0.vpmcnbn.mongodb.net/?retryWrites=true&w=majority',{
 auth:{username:process.env.ATLAS_USER,password:process.env.ATLAS_PASSWORD},
 authSource:'admin',appName:'ListenTogether',serverSelectionTimeoutMS:10000,maxPoolSize:4
})
delete process.env.ATLAS_PASSWORD
const queues=client.db('listen_together').collection('host_queues')
async function main(){
 await client.connect()
 await client.db('listen_together').command({ping:1})
 console.log('Connected to Atlas Cluster0')
 await queues.createIndex({expiresAt:1},{expireAfterSeconds:0})
 if(process.argv.includes('--cleanup-test')){
  const fs=require('node:fs')
  const _id=fs.readFileSync('.test-queue-id','utf8')
  if(!/^[a-f0-9]{64}$/.test(_id))throw Error()
  const row=await queues.findOne({_id})
  if(!row||row.ciphertext.includes('abcdefghijk'))throw Error()
  await queues.deleteOne({_id,ciphertext:row.ciphertext})
  fs.unlinkSync('.test-queue-id')
  console.log('Verified ciphertext and removed test record')
  return client.close()
 }
 if(process.argv.includes('--check')){
  const _id='test-'+crypto.randomUUID()
  await queues.insertOne({_id,expiresAt:new Date(Date.now()+60000)})
  if(!await queues.findOne({_id}))throw Error('read failed')
  await queues.deleteOne({_id})
  console.log('Write, read and cleanup passed')
  return client.close()
 }
 const server=http.createServer((req,res)=>handle(req,res).catch(()=>{res.writeHead(503).end()}))
 server.listen(48572,'127.0.0.1',()=>console.log('Queue storage ready'))
}
main().catch(async e=>{console.error(e.name,e.code||e.cause?.code||'Connection failed');await client.close();process.exitCode=1})

async function handle(req,res){
 res.setHeader('Cache-Control','no-store')
 const token=req.headers['x-queue-key']
 if(req.headers.host!=='127.0.0.1:48572'||req.url!=='/queue'||
    !/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin||'')||
    !/^[a-f0-9]{64}$/.test(token||'')||req.method!=='POST')return res.writeHead(403).end()
 let body=''
 for await(const chunk of req){
  body+=chunk
  if(body.length>32000)return res.writeHead(413).end()
 }
 const _id=createHash('sha256').update(token).digest('hex')
 if(body==='read'){
  const data=await queues.findOne({_id,expiresAt:{$gt:new Date()}})
  return res.writeHead(200).end(data?.ciphertext||'')
 }
 if(!/^[\w-]{16}\.[\w-]{24,30000}$/.test(body))return res.writeHead(400).end()
 await queues.updateOne({_id},{$set:{ciphertext:body,updatedAt:new Date(),expiresAt:new Date(Date.now()+30*86400000)}},{upsert:true})
 res.writeHead(204).end()
}
