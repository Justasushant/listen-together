# Listen Together 0.2.4 • Chrome desktop beta

## Install on both computers

1. Extract Listen-Together.zip into a permanent folder. In chrome://extensions disable or remove v0.1. Enable Developer mode, click Load unpacked and choose the folder containing manifest.json. If you replaced the files in the exact same folder, click Reload instead.
2. Pin the extension. Refresh existing music tabs. Use version 0.2.4 on both devices. Old codes do not work. There is no server launcher or account setup for the extension.
3. Use separate music accounts. On Spotify use the English web player, choose this browser as the playback device and use accounts that allow on-demand playback and seeking.

## Listen

Host — Start a song on Spotify, YouTube Music, YouTube or SoundCloud. With that tab active, open the extension, enter your name and choose Create room. Copy the invite once connected. Send it privately. Control playback from the original player.

Guest — Sign into the same service in Chrome, enter a name, paste the entire invite and click Join room. The extension opens the shared song. If the browser prevents autoplay, click Play once on that song.

You can close the side panel. Keep Chrome and the music tab open. Open the panel again for chat or queue controls. Closing the player tab leaves the room. Ending the host session ends the room. Background playback can continue on the music site afterward.

## Queue and chat

Paste full track addresses from the browser address bar. Short share links, playlists, podcasts and live streams are unsupported. Up to 30 distinct tracks are queued. Click the arrow to vote or the check to withdraw. The highest vote count plays first, with older requests winning ties. Votes are per session.

Auto is on by default. At the end of a song, the host opens the top request. If the platform requires a gesture, click Play. Requests leave the queue when playback starts. Turn Auto off for manual approval. Only the host can play a request immediately or remove it. Native autoplay, crossfade or a manual skip near the end may affect end detection.

The last 30 messages are visible to the room, including new arrivals. The host keeps room data in memory. Reactions are temporary.

## Connection and privacy

This beta uses the shared public EMQX test MQTT broker at broker.emqx.io on port 8084. There is no dedicated production server or uptime guarantee. The extension encrypts room messages with AES-GCM and signs host updates with ECDSA before publishing. The relay can see connection metadata, traffic timing and encrypted packets. Anyone with the invite can decrypt messages, join, vote and request music. Use only with trusted friends. Never post the code publicly. No audio or account credentials are shared by the extension.

The extension retries dropped connections. Guests wait up to 60 seconds for a missing host while connected to the broker. Reloading the extension, restarting Chrome or losing the host worker can end the session. Recreate the room if necessary. Keep system clocks within two minutes of each other.

## Playback limits

Playback timing is approximate. Updates run about every 800 ms, with correction thresholds of 350 ms for YouTube and 1.5 seconds for Spotify and SoundCloud. Browser restrictions, buffering, player changes and ads affect timing. The ad switch filters selected third-party domains on supported sites even outside rooms. It does not block Spotify audio ads. Detected host ads pause the shared timeline. Guests catch up after detected local ads. Disable the filter and reload if playback fails.

## Tests

Set PW_DIR to the directory containing node_modules/playwright with Chromium installed. Run npm test. The integration test uses the actual public relay and two Chromium profiles with generated audio. spotify-test.js checks a simulated Spotify player. Signed-in streaming services need separate testing. The bundled MQTT.js client and license are in extension/. The old server.js and Start-room.cmd are legacy v0.1 files and are unused by this version.

## Cloud queue storage in 0.2.4

There is no local server requirement. The extension sends encrypted queues to the Vercel function in api/queue.js. The host browser automatically restores pending links and autoplay for the same platform and Chrome profile. Other guests in future rooms can see those requests. Votes, names, invites, audio, messages and playback positions are excluded from Atlas. Removing extension storage loses the decryption key. Atlas expires records 30 days after the last change. Session only indicates a storage failure. The live room can still work over EMQX.

The API accepts extension POST requests with a random profile-derived capability. Anyone with that capability can replace the encrypted record. The endpoint has no user accounts or rate limits. Keep capabilities private. Use production-only ATLAS_USER and ATLAS_PASSWORD secrets on Vercel. The database role is readWrite on listen_together.host_queues only. The collection needs a TTL index on expiresAt with expireAfterSeconds 0. Preview deployments should remain protected.

Run node api-test.js with database credentials in the environment for a local read test. Run node database-test.js with PW_DIR set to verify a live cloud round trip. That test saves a temporary record identifier in .test-queue-id for cleanup via database.ps1 --cleanup-test on the configured development computer. The old database.js and server.js are legacy development tools. The retired helper launcher is disabled.
