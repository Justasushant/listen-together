# Listen Together

**Listen to music with friends, in sync — right from Chrome's side panel.**

Listen Together is a Chrome extension for group listening on **Spotify, YouTube Music, YouTube and SoundCloud**. One person hosts; everyone else joins with an invite and hears the same song at the same moment, with a shared queue, chat, live reactions and synced lyrics.

Only the host needs a music app open. Guests hear the host's audio straight inside the extension — no music account or app needed on their side.

![Version](https://img.shields.io/badge/version-0.5.0-black) ![Chrome](https://img.shields.io/badge/Chrome-116%2B-black) ![Manifest](https://img.shields.io/badge/Manifest-V3-black)

---

## Features

**Listening**
- Host shares their music tab's audio with the room (WebRTC, high-quality stereo Opus)
- Guests can instead play in their own Spotify/YouTube, synced to the host's position
- Spotify Canvas — the song's looping video plays behind the player (with a still-cover toggle)
- Synced lyrics (LRCLIB) that follow the song; works for slowed / sped-up versions too
- Auto-switches when the host changes music app

**Room**
- Shared queue with search by song name on the room's platform, votes and auto-play
- Vote to skip, chat with unread badge and previews, floating emoji reactions
- Host controls: who may add songs, chat or control playback; remove people
- Named rooms you can resume later with the same invite link
- Private rooms: everyone inside shows as offline to friends; invite only

**Friends** (optional sign-in)
- Email/password accounts, friend requests
- See which friends are listening now, ask to join, and the host lets you in

**Also**
- Light and dark themes, responsive side panel
- Built-in ad blocker (network filter plus ad skipping on YouTube)

---

## Install (from the ZIP)

You need **Google Chrome 116 or newer** on a desktop computer (Windows, macOS, Linux or ChromeOS). Other Chromium browsers such as Edge or Brave usually work too.

### 1. Download

Either:
- Open the **[Releases](https://github.com/Justasushant/listen-together/releases)** page and download **`ListenTogether-<version>.zip`**, or
- Click **Code → Download ZIP** on this page (you'll get the whole project).

### 2. Unpack

Chrome loads unpacked extensions from a normal folder, so the ZIP must be extracted first.

- **Windows:** right-click the ZIP → **Extract All…** → choose a permanent place, e.g. `Documents\ListenTogether` → **Extract**.
- **macOS:** double-click the ZIP; move the new folder somewhere permanent, e.g. your Documents folder.
- **Linux:** `unzip ListenTogether-<version>.zip -d ~/ListenTogether`

> Keep this folder. Chrome reads the extension from it every time it starts — if you delete or move the folder, the extension stops working.

The right folder is the one that contains **`manifest.json`**. In the release ZIP that's the folder you extracted. In the full-project ZIP it's the **`extension`** folder inside it.

### 3. Load it into Chrome

1. Open **`chrome://extensions`** in the address bar.
2. Turn on **Developer mode** (top-right switch).
3. Click **Load unpacked**.
4. Select the folder that contains `manifest.json` and click **Select Folder**.
5. Listen Together appears in the list. Click the **puzzle-piece icon** in Chrome's toolbar and **pin** Listen Together.

Chrome may show a "Disable developer mode extensions" notice when it starts. That's normal for extensions not installed from the Chrome Web Store; click the **×** to keep it.

### Updating

Download the new ZIP, extract it **over the same folder** (replace the files), then click **↻ Reload** on the Listen Together card in `chrome://extensions`, and refresh any open music tabs.

---

## How to use

### Host a room
1. Open Spotify, YouTube Music, YouTube or SoundCloud in a tab and start a song.
2. On that tab, click the **Listen Together** icon in the toolbar. The side panel opens.
3. Enter your name (and optionally a room name, or switch on **Private room**) and click **Create room**.
4. Audio sharing starts from that tab. If it doesn't, go to the music tab and click the toolbar icon again — Chrome only lets an extension capture a tab's sound right after you click it there. Shortcut: **Alt+Shift+L**, or right-click the page → *Share this tab's audio*.
5. Click the **link icon** (top right of the player) to copy the invite and send it privately to friends.

### Join a room
1. Click the **Listen Together** icon to open the side panel.
2. Enter your name, paste the invite and click **Join**.
3. The host's music plays right in the extension. To use your own music app instead, tap **Use my app**.

### Around the room
| Tab | What's there |
| --- | --- |
| **Player** | Cover or video, play/pause/skip, emoji reactions, audio sharing, synced lyrics (tap **Sync** to jump to the current line), up next |
| **Queue** | Search songs by name or paste a song link, vote songs up, Auto play next |
| **Chat** | Room chat; new messages show a preview and a badge on other tabs |
| **People** | Who's here, host controls, rename the room, invite friends, leave/end the room |

**Your rooms** on the home screen lets you **Resume** a room you hosted (same invite) or **Rejoin** one you were in.

### Friends (optional)
Sign in from the home screen, add friends by the email they signed up with, and you'll see **Listening now** when they're in a room. **Ask to join** sends the host a request; when they tap **Let in** you join automatically. Turn off *Show friends what I'm listening to* to stay hidden.

---

## Build it yourself

### The extension

The extension is **plain JavaScript, HTML and CSS — there is no build step or bundler.** The [`extension`](extension) folder *is* the extension; load it unpacked exactly as above.

```bash
git clone https://github.com/Justasushant/listen-together.git
```
Then load `listen-together/extension` in `chrome://extensions` → **Load unpacked**. After editing files, click **↻ Reload** on the card and refresh the music tabs.

To package a ZIP for sharing:

```powershell
Compress-Archive -Path extension\* -DestinationPath ListenTogether.zip -Force
```
```bash
cd extension && zip -r ../ListenTogether.zip . -x "_metadata/*"
```

### The server (optional — accounts, friends, saved queues)

Rooms themselves don't need a server: they run over three public MQTT relays, with audio sent directly between computers. The server powers sign-in, friends, saved queues and the audio relay login. It's three serverless functions in [`api/`](api) for **Vercel**, backed by **MongoDB Atlas**.

1. **Atlas:** create a free cluster and a database user with `readWrite` on the `listen_together` database. Allow network access from anywhere (`0.0.0.0/0`) so Vercel can connect.
2. **Vercel:** import this repository as a project. In **Settings → Environment Variables** add `ATLAS_USER` and `ATLAS_PASSWORD` (Production). Deploy. Collections and indexes are created on first use.
3. **Point the extension at it:** the API address `https://listen-together-livid.vercel.app` appears in `extension/panel.js`, `extension/worker.js`, `extension/queue-store.js` and `host_permissions` in `extension/manifest.json`. Replace it with your own deployment's address, and update the cluster host in `api/account.js` / `api/queue.js` to match your Atlas cluster.
4. **Audio relay (recommended):** some networks block direct connections, especially between countries or on mobile data. A TURN relay fixes that. In Vercel add **either** `TURN_KEY_ID` and `TURN_KEY_TOKEN` (a Cloudflare Realtime TURN key) **or** `TURN_URLS` (comma separated), `TURN_USERNAME` and `TURN_CREDENTIAL` from any other TURN provider, then redeploy. Without it, affected guests can still tap **Use my app**.

Run locally with `npm install` and `npx vercel dev` (needs the same two environment variables).

### Tests

`npm test` runs the integration tests (`test.js`, `spotify-test.js`). They use Playwright Chromium: set `PW_DIR` to a folder whose `node_modules` contains `playwright` with Chromium installed.

---

## How it works

| Part | Technology |
| --- | --- |
| Extension | Chrome Manifest V3: side panel, service worker, content scripts, offscreen document |
| Room messages | Three public MQTT brokers (EMQX, HiveMQ, shiftr.io) over WebSockets, **AES-GCM encrypted**, host updates **ECDSA-signed**; duplicates dropped |
| Shared audio | `chrome.tabCapture` + WebRTC (direct, or through an optional TURN relay), stereo Opus at 256 kbps |
| Sync | Clock offset via ping/pong; exact player position from the page's media element |
| Lyrics | [LRCLIB](https://lrclib.net) (free, open) |
| Accounts & friends | Vercel serverless functions + MongoDB Atlas; passwords hashed with scrypt |
| Ad blocking | `declarativeNetRequest` rules + in-page ad skipping |

The invite link contains the room key, so **anyone with the invite can join** — share it only with people you trust. Relays see encrypted packets and connection metadata, never the content.

---

## Limitations

- Desktop Chrome only (Chrome for Android doesn't support extensions).
- Public test relays have no uptime guarantee.
- Timing is very close but not sample-perfect; buffering and ads can cause small drift.
- Streaming sites change their pages; if something stops working, refresh the music tab first.
- This is an independent hobby project, not affiliated with Spotify, Google/YouTube or SoundCloud. Ad blocking may conflict with those services' terms — it can be switched off on the home screen.

---

Made by [Justasushant](https://github.com/Justasushant).
