const {chromium}=require(process.env.PW_DIR+'/node_modules/playwright')
const path=require('path').resolve('extension')
const assert=require('node:assert/strict')
const contexts=[]
const url='https://music.youtube.com/watch?v=abcdefghijk'
async function user(name){
 const c=await chromium.launchPersistentContext('',{headless:true,channel:'chromium',args:['--disable-extensions-except='+path,'--load-extension='+path]})
 contexts.push(c)
 c.on('weberror',e=>console.log(e.error()));const w=c.serviceWorkers()[0]||await c.waitForEvent('serviceworker',{timeout:6000})
 const wav=Buffer.alloc(1600044,128)
 wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8)
 Buffer.from('1000000001000100401f0000401f00000100080064617461','hex').copy(wav,16)
 wav.writeUInt32LE(wav.length-44,40)
 await c.route('https://music.youtube.com/**',r=>r.fulfill({contentType:'text/html',body:'<title>Test Song</title><video preload="auto" muted src="data:audio/wav;base64,'+wav.toString('base64')+'"></video>'}))
 const p=await c.newPage()
 p.setDefaultTimeout(8000)
 p.on('pageerror',console.error)
 await p.goto(new URL(w.url()).origin.replace('null','chrome-extension://'+new URL(w.url()).host)+'/panel.html')
 await p.fill('#name',name)
 return p
}
async function run(){
 let h=await user('Host'),g=await user('Guest')
 const music=await h.context().newPage()
 await music.goto(url)
 await music.waitForFunction(()=>document.querySelector('video').readyState>0)
 await music.evaluate(()=>document.querySelector('video').currentTime=52)
 await music.bringToFront()
 await h.evaluate(()=>el('create').click())
 await h.waitForSelector('#room')
 await h.waitForFunction(()=>!el('copy').disabled,{},{timeout:16000});const code=await h.evaluate(()=>invite)
 console.log('host connected',code.length)
 await g.fill('#invite',code)
 
 await g.click('#join')
 await g.waitForFunction(()=>el('people').textContent.includes('Host'),null,{timeout:30000})
 const w=g.context().serviceWorkers()[0]
 await w.evaluate(()=>{room.client.stream.destroy()})
 for(let i=0;i<14;i++){
  await new Promise(r=>setTimeout(r,2000))
  console.log(await w.evaluate(()=>[room?.status,room?.client.connected,room?.client.reconnecting,room?.client.stream?.socket?.readyState,room?.online]))
  if(await w.evaluate(()=>room?.online))break
 }
 await h.click('#leave')
 await g.waitForSelector('#home')
 console.log('PASS')
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>Promise.all(contexts.map(c=>c.close())))



