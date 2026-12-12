import { roomCode, newId, cleanName, AVATARS, randomInt, defaultSchedule } from './util.js';
import { GAME_FACTORIES, CATALOG } from './games/index.js';

export const MAX_PLAYERS = 12;
const ROOM_TTL_MS = 3 * 60 * 60 * 1000; // sala sem atividade por 3h é descartada
export const TEAMS = [
  { name: 'Time Coral', color: 'A', emoji: '🔥' },
  { name: 'Time Sol', color: 'B', emoji: '☀️' },
  { name: 'Time Mar', color: 'C', emoji: '🌊' },
];
export const REACTIONS = ['😂', '😱', '👏', '🔥', '😍', '🤡', '😭', '🤯'];
// Pode tocar várias vezes seguidas; o intervalo mínimo só evita inundar a TV.
const REACT_GAP_MS = 120;

export class Room {
  constructor(code, { emit, now = Date.now, schedule = defaultSchedule, rnd = randomInt, getPhotos = () => [] }) {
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
    this.getPhotos = getPhotos;
    this.teamCount = 0;
    this.teamOf = new Map();
    this.season = new Map(); // campeonato da noite: playerId -> { score, wins }
    this.seasonGames = 0;
    this.lastReact = new Map();
    // Conteúdo que já saiu nesta sala: evita repetir pergunta entre partidas da mesma noite.
    this.seen = new Set();
    this.touch();
  }

  // ---------- Times ----------
  setTeams(count) {
    this.teamCount = [0, 2, 3].includes(Number(count)) ? Number(count) : 0;
    this.teamOf.clear();
    if (this.teamCount) this.playerList().forEach((p, i) => this.teamOf.set(p.id, i % this.teamCount));
    this.broadcast();
  }

  cycleTeam(playerId) {
    if (!this.teamCount || !this.players.has(playerId)) return;
    this.teamOf.set(playerId, ((this.teamOf.get(playerId) ?? -1) + 1) % this.teamCount);
    this.broadcast();
  }

  smallestTeam() {
    const sizes = Array.from({ length: this.teamCount }, (_, t) => [...this.teamOf.values()].filter((x) => x === t).length);
    return sizes.indexOf(Math.min(...sizes));
  }

  // ---------- Campeonato da noite ----------
  recordSeason() {
    if (!this.game || this.game.phase !== 'final' || this.game.seasonCounted) return;
    this.game.seasonCounted = true;
    const ranking = this.game.ranking();
    if (!ranking.some((r) => r.score > 0)) return;
    this.seasonGames++;
    for (const r of ranking) {
      const s = this.season.get(r.id) || { score: 0, wins: 0 };
      s.score += r.score;
      if (r.rank === 1) s.wins++;
      this.season.set(r.id, s);
    }
  }

  resetSeason() {
    this.season.clear();
    this.seasonGames = 0;
    this.broadcast();
  }

  seasonView() {
    const list = this.playerList()
      .filter((p) => this.season.has(p.id))
      .map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, ...this.season.get(p.id) }))
      .sort((a, b) => b.score - a.score || b.wins - a.wins);
    return { games: this.seasonGames, ranking: list };
  }

  // ---------- Reações ao vivo ----------
  react(playerId, emoji) {
    const p = this.players.get(playerId);
    if (!p || !REACTIONS.includes(emoji) || !this.hostSocketId) return false;
    const at = this.now();
    if (at - (this.lastReact.get(playerId) || 0) < REACT_GAP_MS) return false;
    this.lastReact.set(playerId, at);
    this.emit(this.hostSocketId, 'react', { emoji, avatar: p.avatar, name: p.name, team: this.teamOf.get(playerId) ?? null });
    return true;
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
    if (this.teamCount) this.teamOf.set(player.id, this.smallestTeam());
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
    this.teamOf.delete(playerId);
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
    const blocked = Factory.canStart?.({ photos: this.getPhotos });
    if (blocked) return { error: blocked };
    this.touch();
    this.game?.destroy();
    this.gameOptions = options || {};
    this.game = new Factory({
      getPlayers: () => this.playerList(),
      options: this.gameOptions,
      onChange: () => { this.recordSeason(); this.broadcast(); },
      photos: this.getPhotos,
      emitHost: (event, data) => this.hostSocketId && this.emit(this.hostSocketId, event, data),
      now: this.now,
      schedule: this.schedule,
      rnd: this.rnd,
      seen: this.seen,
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
      players: this.playerList().map(({ id, name, avatar, connected }) => ({ id, name, avatar, connected, team: this.teamOf.get(id) ?? null })),
      teams: this.teamCount ? TEAMS.slice(0, this.teamCount) : [],
      season: this.seasonView(),
      reactions: REACTIONS,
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
        me: { id: p.id, name: p.name, avatar: p.avatar, isVip: p.id === this.vipId, team: this.teamOf.get(p.id) ?? null },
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
