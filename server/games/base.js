import { randomInt, defaultSchedule, freshPick } from '../util.js';

export const BASE_TIMING = { intro: 4000, reveal: 7000, scoreboard: 5000, grace: 400 };

export const pick = (value, choices, fallback) => (choices.includes(Number(value)) ? Number(value) : fallback);

// Pontos por colocação (1º, 2º, ...). Empates recebem a mesma pontuação.
export const PLACE_POINTS = [1000, 800, 650, 500, 400, 300, 250];
export const placePoints = (place) => PLACE_POINTS[place - 1] ?? 200;

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanText(value, max = 40) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * Fluxo comum: intro -> [fases do jogo] -> reveal -> scoreboard -> ... -> final.
 * Subclasses implementam startRound(index), skip(), hostRound(), playerRound(id)
 * e chamam this.reveal() quando a rodada termina.
 */
export class BaseGame {
  constructor({ getPlayers, options, onChange, emitHost, now = Date.now, schedule = defaultSchedule, rnd = randomInt, timing, seen = null }) {
    this.seen = seen;
    this.getPlayers = getPlayers;
    this.onChange = onChange || (() => {});
    this.emitHost = emitHost || (() => {});
    this.now = now;
    this.schedule = schedule;
    this.rnd = rnd;
    this.timing = { ...BASE_TIMING, ...timing };
    this.options = this.constructor.normalizeOptions(options || {});
    this.scores = new Map();
    this.prevRanks = new Map();
    this.phase = 'idle';
    this.index = -1;
    this.total = 0;
    this.deadline = null;
    this.cancelTimer = null;
  }

  static normalizeOptions(raw) { return raw; }

  // Conteúdo sem repetir o que já saiu na sala nesta noite.
  fresh(list, count) { return freshPick(list, count, { rnd: this.rnd, seen: this.seen }); }

  get meta() { return this.constructor.meta; }

  online() { return this.getPlayers().filter((p) => p.connected); }

  setTimer(ms, fn) {
    this.clearTimer();
    this.cancelTimer = this.schedule(fn, ms);
  }

  clearTimer() {
    if (this.cancelTimer) this.cancelTimer();
    this.cancelTimer = null;
  }

  // Abre uma fase com cronômetro visível; ao estourar chama onTimeout.
  timed(phase, seconds, onTimeout) {
    this.phase = phase;
    this.duration = seconds * 1000;
    this.deadline = this.now() + this.duration;
    this.setTimer(seconds * 1000 + this.timing.grace, onTimeout);
  }

  score(id) {
    if (!this.scores.has(id)) this.scores.set(id, { score: 0, gain: 0, streak: 0 });
    return this.scores.get(id);
  }

  award(id, points) {
    const s = this.score(id);
    s.score += points;
    s.gain += points;
  }

  start() {
    this.phase = 'intro';
    this.setTimer(this.timing.intro, () => this.beginRound(0));
    this.onChange();
  }

  beginRound(index) {
    if (index >= this.total) return this.finish();
    this.index = index;
    this.prevRanks = new Map(this.ranking().map((r) => [r.id, r.rank]));
    for (const s of this.scores.values()) s.gain = 0;
    this.startRound(index);
    this.onChange();
  }

  reveal() {
    this.deadline = null;
    this.phase = 'reveal';
    this.setTimer(this.timing.reveal, () => this.afterReveal());
    this.onChange();
  }

  afterReveal() {
    if (this.index >= this.total - 1) return this.finish();
    this.phase = 'scoreboard';
    this.setTimer(this.timing.scoreboard, () => this.beginRound(this.index + 1));
    this.onChange();
  }

  finish() {
    this.clearTimer();
    this.deadline = null;
    this.phase = 'final';
    this.onChange();
  }

  next() {
    if (this.phase === 'intro') return this.beginRound(0);
    if (this.phase === 'reveal') return this.afterReveal();
    if (this.phase === 'scoreboard') return this.beginRound(this.index + 1);
    if (this.phase !== 'final') return this.skip();
    return undefined;
  }

  skip() {}
  playersChanged() {}
  destroy() { this.clearTimer(); }
  handle() { return false; }

  ranking() {
    const list = this.getPlayers().map((p) => {
      const s = this.score(p.id);
      return { id: p.id, name: p.name, avatar: p.avatar, score: s.score, gain: s.gain, streak: s.streak };
    });
    list.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'pt-BR'));
    let rank = 0;
    list.forEach((r, i) => {
      if (i === 0 || r.score !== list[i - 1].score) rank = i + 1;
      r.rank = rank;
      r.prevRank = this.prevRanks.get(r.id) ?? rank;
    });
    return list;
  }

  baseView() {
    return {
      id: this.meta.id,
      name: this.meta.name,
      emoji: this.meta.emoji,
      rules: this.meta.rules,
      phase: this.phase,
      index: this.index,
      total: this.total,
      serverNow: this.now(),
      deadline: this.deadline,
      duration: this.duration ?? null,
    };
  }

  hostView() {
    const view = { ...this.baseView(), ...(this.index >= 0 ? this.hostRound() : {}) };
    if (['reveal', 'scoreboard', 'final'].includes(this.phase)) view.ranking = this.ranking();
    return view;
  }

  playerView(id) {
    const ranking = this.ranking();
    const me = ranking.find((r) => r.id === id);
    const view = {
      ...this.baseView(),
      ...(this.index >= 0 ? this.playerRound(id) : {}),
      score: me?.score ?? 0,
      gain: me?.gain ?? 0,
      rank: me?.rank ?? null,
      players: ranking.length,
    };
    if (this.phase === 'final') view.podium = ranking.slice(0, 3).map(({ name, avatar, score, rank }) => ({ name, avatar, score, rank }));
    return view;
  }
}
