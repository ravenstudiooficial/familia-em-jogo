import { BaseGame, pick, placePoints } from './base.js';

const GO_WINDOW_MS = 3000;

// Cores "pegadinha" que aparecem antes do verde. Nada parecido com verde, para ser justo.
export const DECOYS = ['yellow', 'blue', 'purple', 'orange', 'pink', 'white'];

// Cada rodada sorteia um ritmo: [cores falsas mín, máx], [tempo de cada cor mín, máx em ms].
const PACES = {
  rapido: { label: 'Rápido', decoys: [0, 1], step: [700, 1400] },
  normal: { label: 'Normal', decoys: [1, 3], step: [900, 2000] },
  lento: { label: 'Lento', decoys: [2, 4], step: [1600, 3000] },
  pisca: { label: 'Pisca-pisca', decoys: [3, 6], step: [350, 700] },
};

// Tela vermelha: espere. Ficou verde: toque! Quem toca antes queima a largada.
export class ReflexoGame extends BaseGame {
  static meta = {
    id: 'reflexo', name: 'Reflexo', emoji: '🟢', minPlayers: 1,
    rules: 'Toque SÓ quando a tela ficar VERDE. Antes vão aparecer outras cores para enganar: tocou nelas, queimou a largada e fica sem ponto.',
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
    const paceKeys = Object.keys(PACES);
    const pace = PACES[paceKeys[this.rnd(paceKeys.length)]];
    const between = ([min, max]) => min + this.rnd(max - min + 1);
    // Sequência de cores falsas sem repetir a mesma cor duas vezes seguidas.
    const cues = [];
    for (let n = between(pace.decoys); cues.length < n;) {
      const i = this.rnd(DECOYS.length);
      cues.push(DECOYS[i] === cues.at(-1) ? DECOYS[(i + 1) % DECOYS.length] : DECOYS[i]);
    }
    this.round = { goAt: null, taps: new Map(), early: new Set(), result: null, pace: pace.label, cues, cue: -1, color: 'red' };
    this.phase = 'wait';
    this.deadline = null;
    this.stepMs = () => between(pace.step);
    // Começa no vermelho por um tempo, depois passa pelas cores falsas e só então fica verde.
    this.setTimer(1200 + this.rnd(1500), () => this.nextCue());
  }

  nextCue() {
    if (this.phase !== 'wait') return;
    const r = this.round;
    r.cue++;
    if (r.cue >= r.cues.length) return this.go();
    r.color = r.cues[r.cue];
    this.setTimer(this.stepMs(), () => this.nextCue());
    this.onChange();
  }

  go() {
    this.phase = 'go';
    this.round.color = 'green';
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
      color: this.round.color,
      pace: this.round.pace,
      tappedIds: [...this.round.taps.keys()],
      earlyIds: [...this.round.early],
      result: this.phase === 'reveal' ? this.round.result : null,
    };
  }

  playerRound(id) {
    const mine = this.round.result?.list.find((t) => t.id === id);
    return {
      color: this.round.color,
      early: this.round.early.has(id),
      tapped: this.round.taps.has(id),
      ms: this.round.taps.get(id) ?? null,
      place: mine?.place ?? null,
    };
  }
}
