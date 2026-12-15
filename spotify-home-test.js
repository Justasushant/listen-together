const {chromium}=require(process.env.PW_DIR+'/node_modules/playwright')
const path=require('path').resolve('extension')
const assert=require('node:assert/strict')
;(async()=>{
 const c=await chromium.launchPersistentContext('',{headless:true,channel:'chromium',args:['--disable-extensions-except='+path,'--load-extension='+path]})
 try{
 const w=c.serviceWorkers()[0]||await c.waitForEvent('serviceworker')
 const p=await c.newPage()
 await p.goto('chrome-extension://'+new URL(w.url()).host+'/panel.html')
 const page=await c.newPage()
 await page.route('https://open.spotify.com/',r=>r.fulfill({contentType:'text/html',body:`
 <div data-testid="now-playing-bar">
 <img data-testid="cover-art-image" src="https://i.scdn.co/image/ab67616d000011eb4768108e37209740cf5bc514">
 <a data-testid="context-item-link" href="/album/1cRbbPxFMpHFeYIkLqqzBo">500 Miles</a>
 <a href="/artist/6yrBBtqX2gKCHCrZOYBDrB">Peter, Paul and Mary</a>
 <button data-testid="control-button-playpause" aria-label="Pause"></button>
 <span data-testid="playback-position">0:07</span><span data-testid="playback-duration">2:42</span></div>`}))
 await page.goto('https://open.spotify.com/')
 await page.bringToFront()
 await p.evaluate(()=>{el('name').value='Test';el('create').click()})
 await p.waitForFunction(()=>state?.url&&el('cover').naturalWidth>0,null,{timeout:25000}).catch(async e=>{console.log(await p.innerText('body'));throw e})
 const result=await p.evaluate(()=>[state.url,el('song').textContent,el('artist').textContent,state.pos,state.duration,el('cover').hidden])
 console.log(result)
 assert.deepEqual(result,['https://open.spotify.com/track/6oMZhY0f1ReI6AJDDYfuSb','500 Miles','Peter, Paul and Mary',7,162,false])
 await p.click('#leave')
 }finally{await c.close()}
})()
