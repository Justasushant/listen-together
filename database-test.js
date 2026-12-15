const {chromium}=require(process.env.PW_DIR+'/node_modules/playwright')
const path=require('path').resolve('extension')
;(async()=>{
 const c=await chromium.launchPersistentContext('',{headless:true,channel:'chromium',args:['--disable-extensions-except='+path,'--load-extension='+path]})
 try{
 const w=c.serviceWorkers()[0]||await c.waitForEvent('serviceworker')
 const result=await w.evaluate(async()=>{
  const r=new Room({start:'host',platform:'music.youtube.com',name:'Test'})
  const store=new QueueStore()
  await store.restore(r)
  r.queue=[{url:'https://music.youtube.com/watch?v=abcdefghijk',name:'Private'}]
  r.auto=false
  store.save(r)
  await store.pending
  const saved=new Room({start:'host',platform:r.platform,name:'Other'})
  await new QueueStore().restore(saved)
  if(saved.queue[0]?.url!==r.queue[0].url||saved.auto||saved.queue[0].name!=='Saved')throw Error('Restore failed')
  return store.token
 })
 console.log('Encrypted Atlas queue restore passed')
 require('fs').writeFileSync('.test-queue-id',require('crypto').createHash('sha256').update(result).digest('hex'))
 }finally{await c.close()}
})()
