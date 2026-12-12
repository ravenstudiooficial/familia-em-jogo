import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import QRCode from 'qrcode';
import { RoomManager } from './rooms.js';
import { CATALOG } from './games/index.js';
import { AVATARS } from './util.js';
import { memesRouter, createMemeStore } from './memes.js';

const PORT = Number(process.env.PORT) || 3000;
// Opcional: força a URL usada no QR code (ex.: https://jogos.seudominio.com.br).
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MEMES_DIR = process.env.MEMES_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'memes');
const ADMIN_KEY = process.env.ADMIN_KEY || '';

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 8000 });
const memeStore = createMemeStore(MEMES_DIR);
const rooms = new RoomManager({ emit: (socketId, event, data) => io.to(socketId).emit(event, data), getPhotos: () => memeStore.labeledSync() });
setInterval(() => rooms.sweep(), 10 * 60 * 1000).unref();

app.set('trust proxy', true);
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  next();
});
app.use(memesRouter({ store: memeStore, adminKey: ADMIN_KEY }));
app.use('/assets', express.static(path.join(publicDir, 'assets'), { maxAge: 0, setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));

const sendPage = (file) => (_req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(publicDir, file));
};
app.get('/', sendPage('play.html'));
app.get('/j/:code', sendPage('play.html'));
app.get('/tv', sendPage('tv.html'));
app.get('/guia', sendPage('guia.html'));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.count() }));
app.get('/api/catalog', (_req, res) => res.json({ games: CATALOG, avatars: AVATARS }));
app.get('/api/join-url', (req, res) => res.json({ url: PUBLIC_URL || `${req.protocol}://${req.get('host')}` }));
app.get('/qr/:code', async (req, res) => {
  const code = String(req.params.code).toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) return res.status(400).end();
  const base = PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
  const svg = await QRCode.toString(`${base}/j/${code}`, {
    type: 'svg',
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#16142b', light: '#ffffff' },
  });
  res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(svg);
});

const isObj = (v) => v && typeof v === 'object';
const reply = (ack, data) => typeof ack === 'function' && ack(data);

io.on('connection', (socket) => {
  const hostRoom = () => {
    const room = rooms.get(socket.data.code);
    return room && socket.data.role === 'host' && room.hostSocketId === socket.id ? room : null;
  };
  const playerRoom = () => {
    const room = rooms.get(socket.data.code);
    return room && socket.data.role === 'player' && room.players.has(socket.data.playerId) ? room : null;
  };
  const attachHost = (room) => {
    if (room.hostSocketId && room.hostSocketId !== socket.id) io.to(room.hostSocketId).emit('host:replaced');
    room.hostSocketId = socket.id;
    socket.data = { role: 'host', code: room.code };
    room.broadcast();
  };

  socket.on('host:create', (_payload, ack) => {
    const room = rooms.create();
    attachHost(room);
    reply(ack, { ok: true, code: room.code, token: room.hostToken });
    room.broadcast();
  });

  socket.on('host:resume', (payload, ack) => {
    const room = isObj(payload) && rooms.get(payload.code);
    if (!room || room.hostToken !== payload.token) return reply(ack, { ok: false });
    attachHost(room);
    reply(ack, { ok: true, code: room.code, token: room.hostToken });
  });

  socket.on('host:start', (payload, ack) => {
    const room = hostRoom();
    if (!room || !isObj(payload)) return reply(ack, { error: 'Sala não encontrada.' });
    reply(ack, room.startGame(payload.gameId, payload.options));
  });
  socket.on('host:options', (payload) => isObj(payload) && hostRoom()?.setLobbyOptions(payload.gameId, payload.options));
  socket.on('host:next', () => hostRoom()?.next());
  socket.on('host:restart', () => hostRoom()?.restart());
  socket.on('host:lobby', () => hostRoom()?.backToLobby());
  socket.on('host:kick', (payload) => isObj(payload) && hostRoom()?.remove(payload.playerId));
  socket.on('host:teams', (payload) => isObj(payload) && hostRoom()?.setTeams(payload.count));
  socket.on('host:team', (payload) => isObj(payload) && hostRoom()?.cycleTeam(payload.playerId));
  socket.on('host:season:reset', () => hostRoom()?.resetSeason());

  socket.on('player:join', (payload, ack) => {
    if (!isObj(payload)) return reply(ack, { error: 'Dados inválidos.' });
    const room = rooms.get(payload.code);
    if (!room) return reply(ack, { error: 'Sala não encontrada. Confira o código na TV.' });
    const result = room.join({ playerId: payload.playerId, name: payload.name, avatar: payload.avatar, socketId: socket.id });
    if (result.error) return reply(ack, { error: result.error });
    socket.data = { role: 'player', code: room.code, playerId: result.player.id };
    reply(ack, { ok: true, code: room.code, player: result.player });
    room.broadcast();
  });

  socket.on('player:action', (payload, ack) => {
    const room = playerRoom();
    if (!room || !isObj(payload) || typeof payload.type !== 'string') return reply(ack, { error: 'Você não está numa sala.' });
    const result = room.playerAction(socket.data.playerId, payload.type, payload.payload);
    reply(ack, isObj(result) ? result : { ok: Boolean(result) });
  });

  socket.on('player:react', (payload) => {
    const room = playerRoom();
    if (room && isObj(payload)) room.react(socket.data.playerId, payload.emoji);
  });

  socket.on('player:leave', () => {
    const room = playerRoom();
    if (room) room.remove(socket.data.playerId);
    socket.data = {};
  });

  socket.on('disconnect', () => {
    rooms.get(socket.data.code)?.disconnect(socket.id);
  });
});

server.listen(PORT, () => console.log(`Família em Jogo rodando na porta ${PORT}`));
