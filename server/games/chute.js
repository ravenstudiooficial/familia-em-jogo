import { BaseGame, pick, placePoints } from './base.js';
import { shuffle } from '../util.js';
import { CHUTE } from '../data/party.js';

export function parseGuess(value) {
  const n = Number(String(value ?? '').replace(/\s/g, '').replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && Math.abs(n) < 1e12 ? n : null;
}

// Pergunta de número: ganha mais quem chegar mais perto. Exato vale bônus.
export class ChuteGame extends BaseGame {
  static meta = {
    id: 'chute', name: 'Chute Certo', emoji: '🎯', minPlayers: 1,
    rules: 'Digite um número. Quem chegar mais perto ganha mais. Acertar em cheio vale +300.',
  };

  static normalizeOptions(raw) {
    return { rounds: pick(raw.rounds, [5, 8, 12], 8), seconds: pick(raw.seconds, [20, 30, 45], 30) };
  }

  constructor(args) {
    super(args);
    this.questions = shuffle(CHUTE, this.rnd).slice(0, this.options.rounds).map(([q, a, unit]) => ({ q, a, unit }));
    this.total = this.questions.length;
  }

  startRound(i) {
    this.round = { ...this.questions[i], guesses: new Map(), result: null };
    this.timed('guess', this.options.seconds, () => this.close());
  }

  handle(playerId, type, payload) {
    if (type !== 'guess' || this.phase !== 'guess' || this.round.guesses.has(playerId)) return false;
    const value = parseGuess(payload?.value);
    if (value === null) return { error: 'Digite só números.' };
    this.round.guesses.set(playerId, value);
    if (this.online().every((p) => this.round.guesses.has(p.id))) this.close();
    else this.onChange();
    return true;
  }

  playersChanged() {
    if (this.phase === 'guess' && this.online().length && this.online().every((p) => this.round.guesses.has(p.id))) this.close();
  }

  skip() { if (this.phase === 'guess') this.close(); }

  close() {
    if (this.phase !== 'guess') return;
    this.clearTimer();
    const list = [...this.round.guesses.entries()]
      .map(([id, value]) => ({ id, value, diff: Math.abs(value - this.round.a) }))
      .sort((x, y) => x.diff - y.diff);
    let place = 0;
    list.forEach((g, i) => {
      if (i === 0 || g.diff !== list[i - 1].diff) place = i + 1;
      g.place = place;
      g.gain = placePoints(place) + (g.diff === 0 ? 300 : 0);
      this.award(g.id, g.gain);
    });
    this.round.result = list;
    this.reveal();
  }

  hostRound() {
    return {
      question: this.round.q,
      unit: this.round.unit,
      answeredIds: [...this.round.guesses.keys()],
      answer: this.phase === 'reveal' ? this.round.a : null,
      result: this.phase === 'reveal' ? this.round.result : null,
    };
  }

  playerRound(id) {
    const view = { question: this.round.q, unit: this.round.unit, myGuess: this.round.guesses.get(id) ?? null };
    if (this.phase === 'reveal') {
      view.answer = this.round.a;
      const mine = this.round.result.find((g) => g.id === id);
      view.place = mine?.place ?? null;
      view.exact = mine?.diff === 0;
    }
    return view;
  }
}
