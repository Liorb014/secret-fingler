# Secret Fingler

An online hidden-role party game for 5 to 10 players. Loyalists try to pass Loyal decrees; the Plotters and their secret leader, the Fingler, try to seize power. Play in the browser on phones or computers, with built-in group voice chat.

## Run it

```
npm install
npm start
```

Open http://localhost:3000, create a room, and share the link or 4-letter code. `PORT` sets the port. `npm test` runs 3,000 simulated games against the rules engine.

## How to play

- **Roles:** Loyalists (majority), Plotters, and one Fingler. Plotters know each other and the Fingler. The Fingler only knows the Plotters in 5 to 6 player games.
- **Each round:** the Mayor nominates a Deputy and everyone votes Aye or Nay. If it passes, the Mayor draws 3 decrees, discards 1, and the Deputy enacts 1 of the remaining 2.
- **Failed votes:** three failed votes in a row enact the top decree automatically.
- **Term limits:** the last elected Deputy (and the last Mayor, with more than 5 players alive) can't be nominated as Deputy.
- **Powers:** some Plot decrees give the Mayor a power: peek at the next 3 decrees, investigate a player's team, call a special election, or eliminate a player.
- **Veto:** after 5 Plot decrees, the Deputy can ask to veto both decrees if the Mayor agrees.
- **Winning:** Loyalists win with 5 Loyal decrees or by eliminating the Fingler. Plotters win with 6 Plot decrees or by getting the Fingler elected Deputy after 3 Plot decrees.

## Voice chat

Voice uses direct browser-to-browser audio (WebRTC) with public STUN servers. It works on most home and mobile networks. Some strict networks need a TURN relay server, which isn't set up yet. Browsers only allow the microphone on `https://` or `localhost`.

## Layout

- `game.js`: rules engine (no networking)
- `server.js`: HTTP + WebSocket rooms, reconnect tokens, voice signalling
- `public/`: browser client
