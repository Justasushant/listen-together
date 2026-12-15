const http=require('node:http'),assert=require('node:assert/strict')
const handler=require('./api/queue')
const server=http.createServer(handler)
server.listen(0,'127.0.0.1',async()=>{
 const url='http://127.0.0.1:'+server.address().port
 const token=require('crypto').randomBytes(32).toString('hex')
 const post=(body,origin='chrome-extension://'+'a'.repeat(32),key=token)=>fetch(url,{method:'POST',headers:{origin,'x-queue-key':key},body})
 try{
  assert.equal((await post('read','https://example.com')).status,403)
  assert.equal((await post('read',undefined,'bad')).status,403)
  assert.equal((await post('malformed')).status,400)
  assert.equal((await post('read')).status,200)
  console.log('Local API validation and Atlas read passed')
  process.exit(0)
 }catch(e){console.error(e.message);process.exit(1)}
})
