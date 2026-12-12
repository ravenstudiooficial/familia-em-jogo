import { BaseGame, pick, placePoints } from './base.js';

const GO_WINDOW_MS = 3000;

// Tela vermelha: espere. Ficou verde: toque! Quem toca antes queima a largada.
export class ReflexoGame extends BaseGame {
  static meta = {
    id: 'reflexo', name: 'Reflexo', emoji: '🟢', minPlayers: 1,
    rules: 'Espere a tela ficar VERDE e toque o mais rápido possível. Tocou antes? Queimou a largada e fica sem ponto.',
  };

  static normalizeOptions(raw) {
    return { rounds: pick(raw.rounds, [5, 8, 10], 5) };
  }

  constructor(args) {
    super(args);
    this.total = this.options.rounds;
    this.timing = { ...this.timing, reveal: 5000, scoreboard: 4000 };
  }

  startRound() {
    this.round = { goAt: null, taps: new Map(), early: new Set(), result: null };
    this.phase = 'wait';
    this.deadline = null;
    const delay = 2000 + this.rnd(3500);
    this.setTimer(delay, () => this.go());
  }

  go() {
    this.phase = 'go';
    this.round.goAt = this.now();
    this.setTimer(GO_WINDOW_MS, () => this.close());
    this.onChange();
  }

  handle(playerId, type) {
    if (type !== 'tap') return false;
    if (this.phase === 'wait') {
      if (this.round.early.has(playerId) || this.round.taps.has(playerId)) return false;
      this.round.early.add(playerId);
      this.onChange();
      return { early: true };
    }
    if (this.phase !== 'go' || this.round.early.has(playerId) || this.round.taps.has(playerId)) return false;
    this.round.taps.set(playerId, this.now() - this.round.goAt);
    const waiting = this.online().filter((p) => !this.round.early.has(p.id));
    if (waiting.every((p) => this.round.taps.has(p.id))) this.close();
    else this.onChange();
    return true;
  }

  skip() {
    if (this.phase === 'wait') this.go();
    else if (this.phase === 'go') this.close();
  }

  close() {
    if (this.phase !== 'go') return;
    this.clearTimer();
    const list = [...this.round.taps.entries()].map(([id, ms]) => ({ id, ms })).sort((a, b) => a.ms - b.ms);
    list.forEach((t, i) => {
      t.place = i + 1;
      t.gain = placePoints(t.place);
      this.award(t.id, t.gain);
    });
    this.round.result = { list, early: [...this.round.early] };
    this.reveal();
  }

  hostRound() {
    return {
      tappedIds: [...this.round.taps.keys()],
      earlyIds: [...this.round.early],
      result: this.phase === 'reveal' ? this.round.result : null,
    };
  }

  playerRound(id) {
    const mine = this.round.result?.list.find((t) => t.id === id);
    return {
      early: this.round.early.has(id),
      tapped: this.round.taps.has(id),
      ms: this.round.taps.get(id) ?? null,
      place: mine?.place ?? null,
    };
  }
}
