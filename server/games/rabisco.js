import { BaseGame, pick, normalizeText, cleanText } from './base.js';
import { shuffle } from '../util.js';
import { RABISCO } from '../data/party.js';

const MAX_STROKES = 600;
const MAX_POINTS_PER_STROKE = 400;
const COLORS = ['#16142b', '#ff6847', '#ffc53d', '#23c4a8', '#8f74ff', '#ffffff'];

const clamp01 = (n) => Math.min(1, Math.max(0, Number(n) || 0));

// Um desenha no celular, a TV mostra ao vivo, o resto adivinha digitando.
export class RabiscoGame extends BaseGame {
  static meta = {
    id: 'rabisco', name: 'Rabisco Maluco', emoji: '✏️', minPlayers: 2,
    rules: 'Um desenha no celular e a TV mostra. Os outros digitam o palpite: quem acerta mais rápido ganha mais, e quem desenhou ganha 200 por acerto.',
  };

  static normalizeOptions(raw) {
    return { laps: pick(raw.laps, [1, 2], 1), seconds: pick(raw.seconds, [60, 80, 100], 80) };
  }

  constructor(args) {
    super(args);
    this.drawOrder = this.getPlayers().filter((p) => p.connected).map((p) => p.id);
    this.total = this.drawOrder.length * this.options.laps;
    this.words = this.fresh(RABISCO, this.total);
  }

  startRound(i) {
    // Pula quem desenharia mas saiu da sala.
    let drawerId = this.drawOrder[i % this.drawOrder.length];
    const online = this.online();
    if (!online.some((p) => p.id === drawerId) && online.length) drawerId = online[i % online.length].id;
    this.round = { drawerId, word: this.words[i % this.words.length], strokes: [], guessed: new Map(), feed: [], lastGuess: new Map() };
    this.timed('draw', this.options.seconds, () => this.close());
  }

  handle(playerId, type, payload) {
    if (this.phase !== 'draw') return false;
    const isDrawer = playerId === this.round.drawerId;
    if (type === 'stroke' && isDrawer) return this.addStroke(payload);
    if (type === 'clear' && isDrawer) {
      this.round.strokes = [];
      this.emitHost('draw:clear', {});
      return true;
    }
    if (type === 'guess' && !isDrawer) return this.guess(playerId, payload?.text);
    return false;
  }

  addStroke(payload) {
    const id = String(payload?.id || '').slice(0, 24);
    const pts = Array.isArray(payload?.pts) ? payload.pts.slice(0, 80).map(([x, y]) => [clamp01(x), clamp01(y)]) : [];
    if (!id || !pts.length) return false;
    let stroke = this.round.strokes.find((s) => s.id === id);
    if (!stroke) {
      if (this.round.strokes.length >= MAX_STROKES) return false;
      stroke = { id, c: COLORS.includes(payload.c) ? payload.c : COLORS[0], w: payload.w === 'big' ? 'big' : 'small', pts: [] };
      this.round.strokes.push(stroke);
    }
    if (stroke.pts.length + pts.length > MAX_POINTS_PER_STROKE) return false;
    stroke.pts.push(...pts);
    this.emitHost('draw:stroke', { id, c: stroke.c, w: stroke.w, pts });
    return true;
  }

  guess(playerId, raw) {
    if (this.round.guessed.has(playerId)) return false;
    const at = this.now();
    if (at - (this.round.lastGuess.get(playerId) || 0) < 700) return { error: 'Calma! Um palpite de cada vez.' };
    this.round.lastGuess.set(playerId, at);
    const text = cleanText(raw, 30);
    if (!text) return false;
    if (normalizeText(text) === normalizeText(this.round.word)) {
      const left = Math.max(0, this.deadline - at) / (this.options.seconds * 1000);
      const gain = 500 + Math.round(500 * left);
      this.round.guessed.set(playerId, gain);
      this.award(playerId, gain);
      this.award(this.round.drawerId, 200);
      this.round.feed.push({ id: playerId, ok: true });
      const guessers = this.online().filter((p) => p.id !== this.round.drawerId);
      if (guessers.every((p) => this.round.guessed.has(p.id))) return this.close() ?? { ok: true };
    } else {
      this.round.feed.push({ id: playerId, ok: false, text });
    }
    this.round.feed = this.round.feed.slice(-8);
    this.onChange();
    return { ok: true, correct: this.round.guessed.has(playerId) };
  }

  playersChanged() {
    if (this.phase !== 'draw') return;
    const drawerOnline = this.online().some((p) => p.id === this.round.drawerId);
    const guessers = this.online().filter((p) => p.id !== this.round.drawerId);
    if (!drawerOnline || (guessers.length && guessers.every((p) => this.round.guessed.has(p.id)))) this.close();
  }

  skip() { if (this.phase === 'draw') this.close(); }

  close() {
    if (this.phase !== 'draw') return;
    this.clearTimer();
    this.reveal();
  }

  hint() {
    // Mostra só o formato da palavra (letras viram traços, espaços e hífens ficam).
    return [...this.round.word].map((ch) => (/[\s-]/.test(ch) ? ch : '_')).join('');
  }

  hostRound() {
    const drawer = this.getPlayers().find((p) => p.id === this.round.drawerId);
    return {
      drawer: drawer ? { id: drawer.id, name: drawer.name, avatar: drawer.avatar } : null,
      hint: this.hint(),
      letters: [...this.round.word].filter((ch) => !/[\s-]/.test(ch)).length,
      strokes: this.round.strokes,
      feed: this.round.feed,
      guessedIds: [...this.round.guessed.keys()],
      word: this.phase === 'reveal' ? this.round.word : null,
      seconds: this.options.seconds,
    };
  }

  playerRound(id) {
    const drawer = this.getPlayers().find((p) => p.id === this.round.drawerId);
    const isDrawer = id === this.round.drawerId;
    return {
      isDrawer,
      drawerName: drawer?.name,
      drawerAvatar: drawer?.avatar,
      word: isDrawer || this.phase === 'reveal' ? this.round.word : null,
      hint: this.hint(),
      guessed: this.round.guessed.has(id),
      guessedCount: this.round.guessed.size,
      colors: COLORS,
      seconds: this.options.seconds,
    };
  }
}
