import { roomCode, newId, cleanName, AVATARS, randomInt, defaultSchedule } from './util.js';
import { GAME_FACTORIES, CATALOG } from './games/index.js';

export const MAX_PLAYERS = 12;
const ROOM_TTL_MS = 3 * 60 * 60 * 1000; // sala sem atividade por 3h é descartada

export class Room {
  constructor(code, { emit, now = Date.now, schedule = defaultSchedule, rnd = randomInt }) {
    this.code = code;
    this.hostToken = newId();
    this.hostSocketId = null;
    this.players = new Map();
    this.vipId = null;
    this.game = null;
    this.gameOptions = {};
    this.emit = emit;
    this.now = now;
    this.schedule = schedule;
    this.rnd = rnd;
    this.touch();
  }

  touch() {
    this.lastActivity = this.now();
  }

  playerList() {
    return [...this.players.values()].sort((a, b) => a.joinedAt - b.joinedAt);
  }

  findBySocket(socketId) {
    return this.playerList().find((p) => p.socketId === socketId) || null;
  }

  join({ playerId, name, avatar, socketId }) {
    this.touch();
    const existing = playerId && this.players.get(playerId);
    if (existing) {
      existing.socketId = socketId;
      existing.connected = true;
      this.game?.playersChanged?.();
      this.broadcast();
      return { player: existing };
    }
    const clean = cleanName(name);
    if (!clean) return { error: 'Digite seu nome.' };
    if (this.players.size >= MAX_PLAYERS) return { error: `A sala está cheia (máximo ${MAX_PLAYERS}).` };
    const taken = this.playerList().some((p) => p.name.toLocaleLowerCase('pt-BR') === clean.toLocaleLowerCase('pt-BR'));
    if (taken) return { error: 'Já tem alguém com esse nome. Tente um apelido!' };
    const player = {
      id: newId(),
      name: clean,
      avatar: AVATARS.includes(avatar) ? avatar : AVATARS[this.rnd(AVATARS.length)],
      socketId,
      connected: true,
      joinedAt: this.now(),
    };
    this.players.set(player.id, player);
    if (!this.vipId) this.vipId = player.id;
    if (this.hostSocketId) this.emit(this.hostSocketId, 'host:sound', 'join');
    this.broadcast();
    return { player };
  }

  disconnect(socketId) {
    if (this.hostSocketId === socketId) {
      this.hostSocketId = null;
      return;
    }
    const p = this.findBySocket(socketId);
    if (!p) return;
    p.connected = false;
    p.socketId = null;
    this.game?.playersChanged?.();
    this.broadcast();
  }

  remove(playerId) {
    const p = this.players.get(playerId);
    if (!p) return;
    if (p.socketId) this.emit(p.socketId, 'player:removed', {});
    this.players.delete(playerId);
    if (this.vipId === playerId) this.vipId = this.playerList()[0]?.id ?? null;
    this.game?.playersChanged?.();
    this.broadcast();
  }

  startGame(gameId, options) {
    const Factory = GAME_FACTORIES[gameId];
    if (!Factory) return { error: 'Esse jogo ainda não está disponível.' };
    const meta = CATALOG.find((g) => g.id === gameId);
    const online = this.playerList().filter((p) => p.connected).length;
    const min = meta?.minPlayers ?? 1;
    if (online < min) return { error: `${meta.name} precisa de pelo menos ${min} ${min === 1 ? 'jogador' : 'jogadores'} conectados.` };
    this.touch();
    this.game?.destroy();
    this.gameOptions = options || {};
    this.game = new Factory({
      getPlayers: () => this.playerList(),
      options: this.gameOptions,
      onChange: () => this.broadcast(),
      emitHost: (event, data) => this.hostSocketId && this.emit(this.hostSocketId, event, data),
      now: this.now,
      schedule: this.schedule,
      rnd: this.rnd,
    });
    this.gameId = gameId;
    this.game.start();
    return { ok: true };
  }

  restart() {
    if (!this.gameId) return { error: 'Nenhum jogo para repetir.' };
    return this.startGame(this.gameId, this.gameOptions);
  }

  next() {
    this.touch();
    this.game?.next();
  }

  backToLobby() {
    this.game?.destroy();
    this.game = null;
    this.broadcast();
  }

  playerAction(playerId, type, payload) {
    this.touch();
    const isVip = playerId === this.vipId;
    if (type === 'vip:start' && isVip && !this.game) return this.startGame(this.gameId || 'quiz', this.gameOptions);
    if (type === 'vip:next' && isVip) return this.next();
    if (type === 'vip:restart' && isVip && this.game?.phase === 'final') return this.restart();
    if (type === 'vip:lobby' && isVip) return this.backToLobby();
    return this.game?.handle(playerId, type, payload);
  }

  setLobbyOptions(gameId, options) {
    if (this.game || !GAME_FACTORIES[gameId]) return;
    this.gameId = gameId;
    this.gameOptions = options || {};
    this.broadcast();
  }

  publicState() {
    return {
      code: this.code,
      vipId: this.vipId,
      stage: this.game ? 'game' : 'lobby',
      maxPlayers: MAX_PLAYERS,
      players: this.playerList().map(({ id, name, avatar, connected }) => ({ id, name, avatar, connected })),
    };
  }

  broadcast() {
    const base = this.publicState();
    if (this.hostSocketId) {
      this.emit(this.hostSocketId, 'host:state', { ...base, game: this.game?.hostView() ?? null });
    }
    const lobbyGame = CATALOG.find((g) => g.id === (this.gameId || 'quiz'));
    for (const p of this.players.values()) {
      if (!p.socketId) continue;
      this.emit(p.socketId, 'player:state', {
        ...base,
        me: { id: p.id, name: p.name, avatar: p.avatar, isVip: p.id === this.vipId },
        lobbyGame: lobbyGame ? { id: lobbyGame.id, name: lobbyGame.name, emoji: lobbyGame.emoji, tagline: lobbyGame.tagline } : null,
        game: this.game?.playerView(p.id) ?? null,
      });
    }
  }

  destroy() {
    this.game?.destroy();
  }
}

export class RoomManager {
  constructor(deps) {
    this.deps = deps;
    this.rooms = new Map();
  }

  create() {
    let code;
    do code = roomCode(4, this.deps.rnd); while (this.rooms.has(code));
    const room = new Room(code, this.deps);
    this.rooms.set(code, room);
    return room;
  }

  get(code) {
    return this.rooms.get(String(code || '').toUpperCase()) || null;
  }

  count() {
    return this.rooms.size;
  }

  sweep(now = Date.now()) {
    for (const [code, room] of this.rooms) {
      if (now - room.lastActivity > ROOM_TTL_MS) {
        room.destroy();
        this.rooms.delete(code);
      }
    }
  }
}
