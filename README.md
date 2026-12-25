# Secret Fingler

An online hidden-role party game for 5 to 12 players (the host can raise the limit up to 20). Loyalists try to pass Loyal decrees; the Fascists and their secret leader, the Fingler, try to seize power. Play in the browser on phones or computers, with built-in group voice chat.

More of my projects are in [my portfolio](https://liorb014.github.io/).

## Run it

```
npm install
npm start
```

Open http://localhost:3000, create a room, and share the link or 4-letter code. `PORT` sets the port. `npm test` runs 3,000 simulated games against the rules engine.

## How to play

- **Roles:** Loyalists (always a bare majority), Fascists (the Fingler's helpers), and one Fingler. Fascists know each other and the Fingler. The Fingler only knows the Fascists in 5 to 6 player games.

  | Players | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | n |
  |---|---|---|---|---|---|---|---|---|---|
  | Loyalists | 3 | 4 | 4 | 5 | 5 | 6 | 6 | 7 | n/2+1 (rounded down) |
  | Fascists | 1 | 1 | 2 | 2 | 3 | 3 | 4 | 4 | the rest minus the Fingler |
- **Each round:** the Mayor nominates a Deputy and everyone votes Ya! or Nein!. If it passes, the Mayor draws 3 decrees, discards 1, and the Deputy enacts 1 of the remaining 2.
- **Failed votes:** three failed votes in a row enact the top decree automatically.
- **Term limits:** the last elected Deputy (and the last Mayor, with more than 5 players alive) can't be nominated as Deputy.
- **Powers:** some Plot decrees give the Mayor a power: peek at the next 3 decrees, investigate a player's team, call a special election, or eliminate a player.
- **Veto:** after 5 Plot decrees, the Deputy can ask to veto both decrees if the Mayor agrees.
- **Winning:** Loyalists win with 5 Loyal decrees or by eliminating the Fingler. Fascists win with 6 Plot decrees or by getting the Fingler elected Deputy after 3 Plot decrees.

## Voice chat

Voice uses direct browser-to-browser audio (WebRTC) with public STUN servers. It works on most home and mobile networks. Some strict networks need a TURN relay server, which isn't set up yet. Browsers only allow the microphone on `https://` or `localhost`.

## Layout

- `game.js`: rules engine (no networking)
- `server.js`: HTTP + WebSocket rooms, reconnect tokens, voice signalling
- `entries.js`: the entry history for the owner's activity page
- `public/`: browser client
- `loading/`: the page shown while a sleeping server wakes up (`loading.js` serves it)

## Keeping games alive through updates

`render.yaml` also creates a free Render Key Value instance and passes its address to the game as `REDIS_URL`.
Every room (players, game, chat, settings) is saved there, so when a new version deploys, players are reconnected to the same room and game.
Without `REDIS_URL` the game still works, but a restart closes all rooms.

## The loading page

A free server sleeps after 15 minutes with nobody in, and the next visitor waits up to a minute. `loading/site/index.html` is what they see meanwhile, instead of the host's page: one file, in the game's look, in Hebrew and English. It asks `/api/health` every 2.5 seconds, opens the game by itself the moment it answers, and offers **Try again** after 75 seconds. The service worker `loading/sw.js` (served as `/sw.js`) shows it at the game's own address, in every browser that has been in the game before. It steps in only when the server doesn't answer as the game: the game marks its answers with `X-Game`. A browser's first visit while the server sleeps still gets the host's page: nothing of ours is running then.

The same page also stands at `https://play-secret-fingler.onrender.com`, a free static site that opens the game. Nothing links there any more: everything happens at the game's own address.

## Activity

**Who is playing:** whenever it changes (looked at every 10 seconds), the server writes a line like `[stats] rooms=1 players=2 names=["Ann","Ben"]` to its log (Render's **Logs**), or `[stats] rooms=0 players=0` once everyone has left: the people connected right now, their names (50 at most) and the rooms they are in. Bots don't count, and the line never has a room code. Only the owner can read the log.

The numbers, without the names, are at `/api/stats` on the site (`{"rooms":2,"players":9,"bots":2,"visitors":3,"memoryMb":90,"memoryLimitMb":512,"lastPlayerAt":…,"startedAt":…}`: bots in those rooms, visitors with the game open but not in a room, and the server's memory now and its limit), for the owner alone: they answer only a request with `Authorization: Bearer <key>`, where the key is the `STATS_KEY` set on the server (without it, the address answers 404). The owner's activity page (https://game-leads.onrender.com, from OilToFly's repository) shows them. They are counts only, never a room code or a name. Opening it wakes a sleeping free service, like any visit.

**Entry history:** the server also tells OilToFly, which keeps the list for that page, when each entry started and ended (`entries.js`): players from the moment they are in a room until they leave, and visitors, who had the game open and never went into a room. Someone who drops out and is back within two minutes is still in the same entry, also through an update when rooms are saved in Key Value. An entry has a random id, its times and the player's name, never a room code. OilToFly shows the name to the owner alone: in the history, and in the notification on the owner's phone when someone goes in. It is on only where Render runs the server and `STATS_KEY` is set (or with `ENTRIES_URL`, for another address).
