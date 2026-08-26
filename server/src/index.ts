// The Red Hollow game server: Colyseus rooms + join-code registry + HTTP
// endpoints for leaderboard and profile peeks. Join codes are minted here —
// no third-party gaming services (R-50).

import http from 'node:http';
import express from 'express';
import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { HollowRoom } from './room.js';
import { JsonLeaderboardStore, JsonProfileStore } from './stores.js';

const PORT = Number(process.env.PORT ?? 2567);

const app = express();
app.use(express.json());
app.use((_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  next();
});

const board = new JsonLeaderboardStore();
const profiles = new JsonProfileStore();

/** code → roomId. Codes die with their room. */
const joinCodes = new Map<string, string>();

function mintCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
  } while (joinCodes.has(code));
  return code;
}

app.get('/health', (_req, res) => res.json({ ok: true, game: 'the-red-hollow' }));

app.get('/leaderboard', (_req, res) => {
  res.json({ entries: board.ranked() });
});

app.get('/profile/:callsign', (req, res) => {
  const p = profiles.load(req.params.callsign);
  if (!p) return res.status(404).json({ error: 'unknown callsign' });
  res.json(p);
});

app.post('/rooms', async (_req, res) => {
  try {
    const code = mintCode();
    const room = await matchMaker.createRoom('hollow', { joinCode: code });
    joinCodes.set(code, room.roomId);
    res.json({ code, roomId: room.roomId });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.get('/resolve/:code', (req, res) => {
  const roomId = joinCodes.get(req.params.code.toUpperCase());
  if (!roomId) return res.status(404).json({ error: 'bad or expired join code' });
  res.json({ roomId });
});

const httpServer = http.createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({ server: httpServer }),
});

gameServer.define('hollow', HollowRoom);

matchMaker.presence?.subscribe?.('room:dispose', () => {});

// Reap codes for disposed rooms every 30s.
setInterval(() => {
  void (async () => {
    for (const [code, roomId] of joinCodes) {
      try {
        const rooms = await matchMaker.query({ roomId });
        if (rooms.length === 0) joinCodes.delete(code);
      } catch {
        joinCodes.delete(code);
      }
    }
  })();
}, 30_000);

void gameServer.listen(PORT).then(() => {
  console.log(`[red-hollow] server listening on :${PORT} (ws + http)`);
});
