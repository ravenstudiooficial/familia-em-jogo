import { BaseGame, pick, cleanText } from './base.js';
import { shuffle } from '../util.js';
import { QUEM_DISSE } from '../data/party.js';

const GUESS_SECONDS = 15;

// Todos respondem uma pergunta pessoal; depois cada resposta aparece na TV e a família adivinha quem escreveu.
export class QuemDisseGame extends BaseGame {
  static meta = {
    id: 'quemdisse', name: 'Quem Disse Isso?', emoji: '🗣️', minPlayers: 3,
    rules: 'Responda a pergunta no celular. Depois cada resposta aparece na TV: adivinhe quem escreveu (+500). Quem engana a família ganha +150 por pessoa.',
  };

  static normalizeOptions(raw) {
    return { rounds: pick(raw.rounds, [2, 3, 4], 3), writeSeconds: pick(raw.writeSeconds, [45, 60, 90], 60) };
  }

  constructor(args) {
    super(args);
    this.prompts = shuffle(QUEM_DISSE, this.rnd).slice(0, this.options.rounds);
    this.total = this.prompts.length;
  }

  startRound(i) {
    this.round = { prompt: this.prompts[i], answers: new Map(), queue: [], current: null, step: 0, guesses: new Map(), result: null };
    this.timed('write', this.options.writeSeconds, () => this.startGuessing());
  }

  handle(playerId, type, payload) {
    if (type === 'answer') return this.write(playerId, payload?.text);
    if (type === 'guess') return this.guess(playerId, payload?.target);
    return false;
  }

  write(playerId, raw) {
    if (this.phase !== 'write' || this.round.answers.has(playerId)) return false;
    const text = cleanText(raw, 60);
    if (!text) return { error: 'Escreva alguma coisa!' };
    this.round.answers.set(playerId, text);
    if (this.online().every((p) => this.round.answers.has(p.id))) this.startGuessing();
    else this.onChange();
    return true;
  }

  startGuessing() {
    if (this.phase !== 'write') return;
    this.round.queue = shuffle([...this.round.answers.entries()].map(([author, text]) => ({ author, text })), this.rnd);
    if (!this.round.queue.length) return this.reveal();
    this.round.step = 0;
    this.askCurrent();
  }

  askCurrent() {
    this.round.current = this.round.queue[this.round.step];
    this.round.guesses = new Map();
    this.round.result = null;
    this.timed('guess', GUESS_SECONDS, () => this.closeGuess());
    this.onChange();
  }

  guessers() {
    return this.online().filter((p) => p.id !== this.round.current.author);
  }

  guess(playerId, target) {
    if (this.phase !== 'guess' || playerId === this.round.current.author || this.round.guesses.has(playerId)) return false;
    if (target === playerId || !this.getPlayers().some((p) => p.id === target)) return false;
    this.round.guesses.set(playerId, target);
    if (this.guessers().every((p) => this.round.guesses.has(p.id))) this.closeGuess();
    else this.onChange();
    return true;
  }

  playersChanged() {
    if (this.phase === 'write' && this.online().length && this.online().every((p) => this.round.answers.has(p.id))) this.startGuessing();
    else if (this.phase === 'guess' && this.guessers().every((p) => this.round.guesses.has(p.id))) this.closeGuess();
  }

  skip() {
    if (this.phase === 'write') this.startGuessing();
    else if (this.phase === 'guess') this.closeGuess();
  }

  closeGuess() {
    if (this.phase !== 'guess') return;
    this.clearTimer();
    const { author } = this.round.current;
    let fooled = 0;
    for (const [id, target] of this.round.guesses) {
      if (target === author) this.award(id, 500);
      else fooled++;
    }
    if (fooled) this.award(author, 150 * fooled);
    this.round.result = { author, guesses: [...this.round.guesses.entries()].map(([id, target]) => ({ id, target, correct: target === author })), fooled };
    this.reveal();
  }

  // Entre uma resposta e outra, a revelação é curta e volta para a próxima resposta.
  reveal() {
    this.deadline = null;
    this.phase = 'reveal';
    const more = this.round.step < this.round.queue.length - 1;
    this.setTimer(more ? 4500 : this.timing.reveal, () => (more ? this.nextAnswer() : this.afterReveal()));
    this.onChange();
  }

  nextAnswer() {
    this.round.step++;
    this.askCurrent();
  }

  next() {
    if (this.phase === 'reveal' && this.round.step < this.round.queue.length - 1) return this.nextAnswer();
    return super.next();
  }

  hostRound() {
    const view = {
      prompt: this.round.prompt,
      writtenIds: [...this.round.answers.keys()],
      step: this.round.step,
      steps: this.round.queue.length,
    };
    if (this.round.current && this.phase !== 'write') {
      view.answer = this.round.current.text;
      view.guessedIds = [...this.round.guesses.keys()];
      view.authorId = this.round.current.author;
    }
    if (this.phase === 'reveal') view.result = this.round.result;
    else delete view.authorId;
    return view;
  }

  playerRound(id) {
    const view = { prompt: this.round.prompt, myAnswer: this.round.answers.get(id) ?? null };
    if (this.round.current && this.phase !== 'write') {
      view.answer = this.round.current.text;
      view.isMine = this.round.current.author === id;
      view.myGuess = this.round.guesses.get(id) ?? null;
      view.choices = this.getPlayers().filter((p) => p.id !== id).map(({ id: pid, name, avatar }) => ({ id: pid, name, avatar }));
      view.step = this.round.step;
      view.steps = this.round.queue.length;
    }
    if (this.phase === 'reveal' && this.round.result) {
      const author = this.getPlayers().find((p) => p.id === this.round.result.author);
      view.author = author ? { name: author.name, avatar: author.avatar } : null;
      view.correct = this.round.result.guesses.find((g) => g.id === id)?.correct ?? false;
      view.fooled = view.isMine ? this.round.result.fooled : 0;
    }
    return view;
  }
}
