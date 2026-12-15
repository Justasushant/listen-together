const {chromium}=require(process.env.PW_DIR+'/node_modules/playwright')
const assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch()
 try{
 const page=await browser.newPage()
 const track='https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp'
 await page.route('https://open.spotify.com/**',route=>route.fulfill({contentType:'text/html',body:`
 <title>Test song</title><div data-testid="now-playing-bar"><a href="${track}">Track</a></div>
 <button data-testid="control-button-playpause" aria-label="Play" onclick="this.setAttribute('aria-label','Pause')"></button>
 <div data-testid="playback-position">0:11</div><div data-testid="playback-duration">3:00</div>
 <div data-testid="playback-progressbar" onclick="document.querySelector('[data-testid=playback-position]').textContent='1:30'"></div>` }))
 await page.goto(track)
 await page.evaluate(()=>window.chrome={runtime:{onMessage:{addListener(fn){window.msg=fn}}}})
 await page.addScriptTag({path:'extension/spotify.js'})
 await page.addScriptTag({path:'extension/player.js'})
 assert.equal(await page.evaluate(()=>read().pos),11)
 await page.evaluate(()=>document.title='Advertisement')
 assert.equal(await page.evaluate(()=>read().ad),true)
 const run=()=>page.evaluate(()=>sync({url:location.href,pos:90,paused:false}))
 assert.match(await run(),/Ad playing/)
 await page.evaluate(()=>document.title='Test song')
 await run()
 assert.match(await run(),/In sync/)
 console.log('Spotify fixture: ad wait, seek and resume passed')
 }finally{await browser.close()}
})()

