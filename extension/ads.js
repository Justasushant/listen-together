// Built-in ad blocker, content side. Network ads are blocked by ads.json; this handles
// ads that come through the player itself:
//  - YouTube / YouTube Music: mute, fast-forward and click "Skip" on video ads.
//  - Spotify / SoundCloud: audio ads are fast-forwarded (search-main.js) and the tab is muted
//    until the ad ends, in case the player refuses to skip.
let adOn=true,adMuted=false,adVideoMuted=false
chrome.storage.local.get('adblock').then(v=>{adOn=v.adblock!==false;mark()})
chrome.storage.onChanged.addListener(c=>{if(c.adblock){adOn=c.adblock.newValue!==false;mark()}})
function mark(){document.documentElement.toggleAttribute('data-lt-adblock',adOn)}
function youtubeAd(){
 const player=document.querySelector('.html5-video-player')
 const v=document.querySelector('.html5-video-player video,video')
 const showing=!!player?.classList.contains('ad-showing')||!!document.querySelector('.ad-showing,.ad-interrupting')
 for(const b of document.querySelectorAll('.ytp-skip-ad-button,.ytp-ad-skip-button,.ytp-ad-skip-button-modern,.ytp-ad-overlay-close-button'))b.click()
 if(showing&&v){
  if(!adVideoMuted){adVideoMuted=true;v.dataset.ltMuted=v.muted?'1':''}
  v.muted=true
  if(Number.isFinite(v.duration)&&v.duration>0&&v.currentTime<v.duration-.3)v.currentTime=v.duration-.1
  v.playbackRate=16
 }else if(adVideoMuted&&v){
  adVideoMuted=false;v.muted=v.dataset.ltMuted==='1';v.playbackRate=1
 }
 return showing
}
function audioAd(){
 if(location.hostname==='open.spotify.com')return !!read().ad
 if(location.hostname==='soundcloud.com')return !!document.querySelector('.playControls .ad,.playbackSoundBadge .sc-ad, .audibleTile.ad')||/^advertisement/i.test(navigator.mediaSession.metadata?.title||'')
 return false
}
setInterval(()=>{
 const yt=/(^|\.)youtube\.com$/.test(location.hostname)
 const ad=adOn&&(yt?youtubeAd():audioAd())
 if(!yt&&(ad||adMuted))window.postMessage({ltAd:ad},location.origin)
 if(!yt&&ad!==adMuted){adMuted=ad;chrome.runtime.sendMessage({adMute:ad}).catch(()=>{})}
},400)
