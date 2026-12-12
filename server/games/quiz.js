import { shuffle, shuffleDifferent, randomInt, defaultSchedule, freshPick } from '../util.js';
import { QUESTIONS, THEMES } from '../data/questions.js';

export const LETTERS = ['A', 'B', 'C', 'D'];
export const TIMING = { intro: 3500, reveal: 6500, scoreboard: 5500, grace: 400 };
const ROUND_CHOICES = [5, 10, 15];
const SECOND_CHOICES = [15, 20, 30];

export function normalizeOptions(raw = {}) {
  const theme = THEMES[raw.theme] ? raw.theme : 'misturado';
  const rounds = ROUND_CHOICES.includes(Number(raw.rounds)) ? Number(raw.rounds) : 10;
  const seconds = SECOND_CHOICES.includes(Number(raw.seconds)) ? Number(raw.seconds) : 20;
  return { theme, rounds, seconds };
}

// Acerto vale de 500 (no último instante) a 1000 (instantâneo), mais bônus de sequência.
export function calcPoints(elapsedMs, limitMs, streak) {
  const ratio = Math.min(Math.max(elapsedMs / limitMs, 0), 1);
  const base = Math.round(1000 - 500 * ratio);
  const bonus = Math.min(Math.max(streak - 1, 0) * 100, 300);
  return base + bonus;
}

export function pickQuestions(theme, count, rnd = randomInt, pool = QUESTIONS, seen = null) {
  const filtered = theme === 'misturado' ? pool : pool.filter((q) => q.theme === theme);
  return freshPick(filtered, Math.min(count, filtered.length), { rnd, seen });
}

export class QuizGame {
  constructor({ getPlayers, options, onChange, now = Date.now, schedule = defaultSchedule, rnd = randomInt, timing, pool, seen = null }) {
    this.getPlayers = getPlayers;
    this.onChange = onChange || (() => {});
    this.now = now;
    this.schedule = schedule;
    this.rnd = rnd;
    this.timing = { ...TIMING, ...timing };
    this.options = normalizeOptions(options);
    this.questions = pickQuestions(this.options.theme, this.options.rounds, rnd, pool, seen);
    this.scores = new Map();
    this.orders = new Map();
    this.prevRanks = new Map();
    this.phase = 'idle';
    this.index = -1;
    this.round = null;
    this.reveal = null;
    this.cancelTimer = null;
  }

  get limitMs() {
    return this.options.seconds * 1000;
  }

  start() {
    this.phase = 'intro';
    this.setTimer(this.timing.intro, () => this.ask(0));
    this.onChange();
  }

  destroy() {
    this.clearTimer();
  }

  setTimer(ms, fn) {
    this.clearTimer();
    this.cancelTimer = this.schedule(fn, ms);
  }

  clearTimer() {
    if (this.cancelTimer) this.cancelTimer();
    this.cancelTimer = null;
  }

  score(playerId) {
    if (!this.scores.has(playerId)) this.scores.set(playerId, { score: 0, streak: 0, correct: 0, lastGain: 0 });
    return this.scores.get(playerId);
  }

  orderFor(playerId) {
    if (!this.orders.has(playerId)) this.orders.set(playerId, shuffleDifferent(LETTERS, null, this.rnd));
    return this.orders.get(playerId);
  }

  ask(index) {
    const q = this.questions[index];
    if (!q) return this.finish();
    const texts = shuffle([q.a, ...q.w], this.rnd);
    const options = LETTERS.map((letter, k) => ({ letter, text: texts[k] }));
    const startedAt = this.now();
    this.index = index;
    this.round = {
      question: q.q,
      theme: q.theme,
      options,
      correctLetter: options.find((o) => o.text === q.a).letter,
      startedAt,
      deadline: startedAt + this.limitMs,
      answers: new Map(),
    };
    for (const p of this.getPlayers()) {
      this.orders.set(p.id, shuffleDifferent(LETTERS, this.orders.get(p.id), this.rnd));
    }
    this.reveal = null;
    this.phase = 'question';
    this.setTimer(this.limitMs + this.timing.grace, () => this.endQuestion());
    this.onChange();
  }

  answer(playerId, letter) {
    if (this.phase !== 'question' || !LETTERS.includes(letter)) return false;
    if (this.round.answers.has(playerId)) return false;
    const at = this.now();
    if (at > this.round.deadline + this.timing.grace) return false;
    this.round.answers.set(playerId, { letter, ms: Math.max(0, at - this.round.startedAt) });
    if (this.everyoneAnswered()) this.endQuestion();
    else this.onChange();
    return true;
  }

  everyoneAnswered() {
    const online = this.getPlayers().filter((p) => p.connected);
    return online.length > 0 && online.every((p) => this.round.answers.has(p.id));
  }

  playersChanged() {
    if (this.phase === 'question' && this.everyoneAnswered()) this.endQuestion();
  }

  endQuestion() {
    if (this.phase !== 'question') return;
    this.clearTimer();
    this.prevRanks = new Map(this.ranking().map((r) => [r.id, r.rank]));
    const { correctLetter, answers } = this.round;
    const counts = Object.fromEntries(LETTERS.map((l) => [l, 0]));
    const results = [];
    let fastestId = null;
    let fastestMs = Infinity;
    for (const p of this.getPlayers()) {
      const s = this.score(p.id);
      const a = answers.get(p.id);
      if (a) counts[a.letter]++;
      const correct = Boolean(a && a.letter === correctLetter);
      let gain = 0;
      if (correct) {
        s.streak++;
        s.correct++;
        gain = calcPoints(a.ms, this.limitMs, s.streak);
        s.score += gain;
        if (a.ms < fastestMs) {
          fastestMs = a.ms;
          fastestId = p.id;
        }
      } else {
        s.streak = 0;
      }
      s.lastGain = gain;
      results.push({ id: p.id, letter: a?.letter ?? null, correct, gain, ms: a?.ms ?? null });
    }
    this.reveal = { correctLetter, counts, results, fastestId };
    this.phase = 'reveal';
    this.setTimer(this.timing.reveal, () => this.afterReveal());
    this.onChange();
  }

  afterReveal() {
    if (this.index >= this.questions.length - 1) return this.finish();
    this.phase = 'scoreboard';
    this.setTimer(this.timing.scoreboard, () => this.ask(this.index + 1));
    this.onChange();
  }

  finish() {
    this.clearTimer();
    this.phase = 'final';
    this.onChange();
  }

  // Botão "Pular / Próxima" da TV ou do chefe da sala.
  next() {
    switch (this.phase) {
      case 'intro': return this.ask(0);
      case 'question': return this.endQuestion();
      case 'reveal': return this.afterReveal();
      case 'scoreboard': return this.ask(this.index + 1);
      default: return undefined;
    }
  }

  handle(playerId, type, payload) {
    if (type === 'answer') return this.answer(playerId, payload?.letter);
    return false;
  }

  ranking() {
    const list = this.getPlayers().map((p) => {
      const s = this.score(p.id);
      return { id: p.id, name: p.name, avatar: p.avatar, score: s.score, gain: s.lastGain, streak: s.streak, correct: s.correct };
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
    const theme = THEMES[this.round?.theme] ? this.round.theme : this.options.theme;
    return {
      id: 'quiz',
      name: 'Quiz Relâmpago',
      emoji: '⚡',
      rules: 'Responda no celular. Acerto vale de 500 a 1000 pontos: quanto mais rápido, mais pontos. Acertos seguidos dão bônus.',
      phase: this.phase,
      index: this.index,
      total: this.questions.length,
      seconds: this.options.seconds,
      theme: this.options.theme,
      themeLabel: THEMES[this.options.theme].label,
      themeEmoji: THEMES[this.options.theme].emoji,
      questionTheme: THEMES[theme].label,
      serverNow: this.now(),
      deadline: this.round?.deadline ?? null,
      duration: this.limitMs,
    };
  }

  hostView() {
    const view = this.baseView();
    if (this.round && this.phase !== 'intro') {
      view.question = this.round.question;
      view.options = this.round.options;
      view.answeredIds = [...this.round.answers.keys()];
    }
    if (this.reveal && (this.phase === 'reveal')) view.reveal = this.reveal;
    if (this.phase === 'scoreboard' || this.phase === 'final' || this.phase === 'reveal') view.ranking = this.ranking();
    return view;
  }

  playerView(playerId) {
    const view = this.baseView();
    const s = this.score(playerId);
    const ranking = this.ranking();
    const me = ranking.find((r) => r.id === playerId);
    view.score = s.score;
    view.streak = s.streak;
    view.rank = me?.rank ?? null;
    view.players = ranking.length;
    if (this.round && this.phase !== 'intro') {
      view.question = this.round.question;
      view.options = this.orderFor(playerId).map((l) => this.round.options.find((o) => o.letter === l));
      view.myAnswer = this.round.answers.get(playerId)?.letter ?? null;
    }
    if (this.phase === 'reveal' && this.reveal) {
      const mine = this.reveal.results.find((r) => r.id === playerId);
      view.correct = Boolean(mine?.correct);
      view.gain = mine?.gain ?? 0;
      view.fastest = this.reveal.fastestId === playerId;
      view.correctLetter = this.reveal.correctLetter;
      view.correctText = this.round.options.find((o) => o.letter === this.reveal.correctLetter).text;
    }
    if (this.phase === 'final') view.podium = ranking.slice(0, 3).map(({ name, avatar, score, rank }) => ({ name, avatar, score, rank }));
    return view;
  }
}
