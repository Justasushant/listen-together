const {WebSocketServer}=require('ws'),http=require('node:http'),{spawn}=require('node:child_process')
const rooms=new Map()
let address='localhost:48571'
const server=http.createServer((req,res)=>{
 if(req.url==='/address' && req.headers.host==='localhost:48571') return res.end(address)
 res.writeHead(404).end()
})
const wss=new WebSocketServer({server,maxPayload:4096})
wss.on('connection',(s,req)=>{
 const [,id,role]=req.url.split('/')
 if(!/^[a-f0-9]{32}$/.test(id))return s.close(4000)
 let r=rooms.get(id)
 if(role==='host'&&!r&&req.headers.host==='localhost:48571'){
  r={host:s,users:new Map(),queue:[]};rooms.set(id,r)
 }else if(!r||role!=='guest'||r.users.size>=12)return s.close(4001)
 const send=(t,m)=>{if(t.readyState===1)t.send(JSON.stringify(m))}
 const all=m=>r.users.forEach((_,t)=>send(t,m))
 const roster=()=>all({users:[...r.users.values()]})
 let count=0,alive=true
 const timer=setInterval(()=>{count=0;if(!alive)return s.terminate();alive=false;s.ping()},15000)
 s.on('pong',()=>alive=true)
 s.on('message',raw=>{
  if(++count>100)return
  let m;try{m=JSON.parse(raw)}catch{return}
  if(!m)return
  if(m.ping)return send(s,{pong:m.ping,now:Date.now()})
  if(!r.users.has(s)){
   if(typeof m.name!=='string')return
   r.users.set(s,m.name.slice(0,24));roster();send(s,{queue:r.queue})
   if(r.state)send(s,r.state)
   return
  }
  const name=r.users.get(s)
  if(s===r.host&&m.state){r.state={state:m.state};all(r.state)}
  if(Number.isInteger(m.react)&&m.react>=0&&m.react<5)all({react:m.react,name})
  if(typeof m.request==='string'&&r.queue.length<30){
   r.queue.push({url:m.request.slice(0,300),name,id:crypto.randomUUID()});all({queue:r.queue})
  }
  if(s===r.host&&m.remove){r.queue=r.queue.filter(q=>q.id!==m.remove);all({queue:r.queue})}
 })
 s.on('close',()=>{
  clearInterval(timer);r.users.delete(s)
  if(s===r.host){rooms.delete(id);r.users.forEach((_,t)=>t.close(4002))}
  else roster()
 })
})
server.listen(48571,'127.0.0.1',()=>{
 console.log('Room server ready. Keep this window open.')
 if(process.argv.includes('--local'))return
 const child=spawn('cloudflared',['tunnel','--url','http://127.0.0.1:48571','--no-autoupdate'])
 child.stderr.on('data',d=>{
  const host=String(d).match(/https:\/\/([a-z0-9-]+\.trycloudflare\.com)/)
  if(host){address=host[1];console.log('Remote invites ready')}
 })
 child.on('exit',()=>{address='localhost:48571';console.log('Tunnel closed. Restart to invite remotely.')})
 process.on('exit',()=>child.kill())
})
