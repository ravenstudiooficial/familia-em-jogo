import { BaseGame, pick, cleanText, normalizeText } from './base.js';
import { shuffle } from '../util.js';
import { IMPOSTOR } from '../data/party.js';

const VOTE_SECONDS = 40;
const LAST_CHANCE_SECONDS = 20;

// Todos recebem a palavra secreta, menos o impostor. Um de cada vez dá uma pista;
// o impostor só vê a categoria e as pistas dos outros. Depois a família vota.
export class ImpostorGame extends BaseGame {
  static meta = {
    id: 'impostor', name: 'Quem é o Impostor?', emoji: '🕵️', minPlayers: 3,
    rules: 'Todo mundo recebe a palavra secreta, menos o impostor. Cada um dá uma pista, um de cada vez. Depois votem: achou o impostor, +500. Escapou, ele leva +1000. Pego, ainda pode chutar a palavra (+600).',
  };

  static normalizeOptions(raw) {
    return { rounds: pick(raw.rounds, [3, 5, 7], 5), seconds: pick(raw.seconds, [15, 20, 30], 20) };
  }

  constructor(args) {
    super(args);
    const pool = IMPOSTOR.flatMap((c) => c.words.map((word) => ({ cat: c.cat, emoji: c.emoji, word })));
    this.secrets = shuffle(pool, this.rnd).slice(0, this.options.rounds);
    this.total = this.secrets.length;
    this.lastImpostor = null;
  }

  startRound(i) {
    const ids = this.online().map((p) => p.id);
    // Evita o mesmo impostor duas rodadas seguidas quando dá.
    const candidates = ids.length > 1 ? ids.filter((id) => id !== this.lastImpostor) : ids;
    const impostorId = candidates[this.rnd(candidates.length)] ?? null;
    this.lastImpostor = impostorId;
    const order = shuffle(ids, this.rnd);
    // O impostor nunca começa: precisa ouvir pelo menos uma pista.
    if (order[0] === impostorId && order.length > 1) [order[0], order[1]] = [order[1], order[0]];
    this.round = { ...this.secrets[i], impostorId, order, turn: -1, clues: [], votes: new Map(), caught: false, guess: null, result: null };
    this.nextTurn(false);
  }

  get currentId() { return this.phase === 'clue' ? this.round.order[this.round.turn] : null; }

  isOnline(id) { return this.online().some((p) => p.id === id); }

  // Passa a vez para o próximo jogador conectado; se acabou a fila, abre a votação.
  nextTurn(notify = true) {
    const { order } = this.round;
    let t = this.round.turn + 1;
    while (t < order.length && !this.isOnline(order[t])) t++;
    this.round.turn = t;
    if (t >= order.length) this.startVote();
    else this.timed('clue', this.options.seconds, () => this.timeoutTurn());
    if (notify) this.onChange();
  }

  timeoutTurn() {
    if (this.phase !== 'clue') return;
    this.round.clues.push({ id: this.currentId, text: null });
    this.nextTurn();
  }

  startVote() {
    this.timed('vote', VOTE_SECONDS, () => this.closeVote());
  }

  handle(playerId, type, payload) {
    if (type === 'clue') return this.clue(playerId, payload?.text);
    if (type === 'vote') return this.vote(playerId, payload?.target);
    if (type === 'guess') return this.guessWord(playerId, payload?.text);
    return false;
  }

  clue(playerId, raw) {
    if (this.phase !== 'clue' || playerId !== this.currentId) return false;
    const text = cleanText(raw, 24);
    if (!text) return { error: 'Escreva uma pista!' };
    const secret = normalizeText(this.round.word);
    if (playerId !== this.round.impostorId && normalizeText(text).includes(secret)) {
      return { error: 'Não vale falar a palavra! 🙊' };
    }
    this.round.clues.push({ id: playerId, text });
    this.nextTurn();
    return true;
  }

  voters() { return this.online(); }

  vote(playerId, target) {
    if (this.phase !== 'vote' || target === playerId || this.round.votes.has(playerId)) return false;
    if (!this.getPlayers().some((p) => p.id === target)) return false;
    this.round.votes.set(playerId, target);
    if (this.voters().every((p) => this.round.votes.has(p.id))) this.closeVote();
    else this.onChange();
    return true;
  }

  closeVote() {
    if (this.phase !== 'vote') return;
    this.clearTimer();
    const { impostorId } = this.round;
    const tally = new Map();
    for (const [voter, target] of this.round.votes) {
      if (!tally.has(target)) tally.set(target, []);
      tally.get(target).push(voter);
    }
    const list = [...tally.entries()].map(([id, voters]) => ({ id, voters, count: voters.length })).sort((a, b) => b.count - a.count);
    const max = list[0]?.count ?? 0;
    const topIds = list.filter((t) => t.count === max).map((t) => t.id);
    // Empate no topo conta como fuga: a família não se decidiu.
    this.round.caught = topIds.length === 1 && topIds[0] === impostorId;
    for (const [voter, target] of this.round.votes) if (target === impostorId) this.award(voter, 500);
    this.round.tally = list;
    if (!this.round.caught) {
      this.award(impostorId, 1000);
      return this.endRound();
    }
    if (!this.isOnline(impostorId)) return this.endRound();
    this.timed('lastchance', LAST_CHANCE_SECONDS, () => this.endRound());
    this.onChange();
  }

  guessWord(playerId, raw) {
    if (this.phase !== 'lastchance' || playerId !== this.round.impostorId) return false;
    const text = cleanText(raw, 30);
    if (!text) return { error: 'Chute uma palavra!' };
    this.round.guess = text;
    if (normalizeText(text) === normalizeText(this.round.word)) this.award(playerId, 600);
    this.endRound();
    return true;
  }

  endRound() {
    if (!['vote', 'lastchance'].includes(this.phase)) return;
    this.clearTimer();
    const r = this.round;
    r.result = {
      impostorId: r.impostorId,
      word: r.word,
      caught: r.caught,
      tally: r.tally || [],
      guess: r.guess,
      guessedRight: r.guess != null && normalizeText(r.guess) === normalizeText(r.word),
    };
    this.reveal();
  }

  playersChanged() {
    if (this.phase === 'clue' && !this.isOnline(this.currentId)) this.nextTurn();
    else if (this.phase === 'vote' && this.voters().length && this.voters().every((p) => this.round.votes.has(p.id))) this.closeVote();
    else if (this.phase === 'lastchance' && !this.isOnline(this.round.impostorId)) this.endRound();
  }

  skip() {
    if (this.phase === 'clue') this.timeoutTurn();
    else if (this.phase === 'vote') this.closeVote();
    else if (this.phase === 'lastchance') this.endRound();
  }

  hostRound() {
    const r = this.round;
    const view = {
      cat: r.cat,
      catEmoji: r.emoji,
      order: r.order,
      clues: r.clues,
      currentId: this.currentId,
      votedIds: [...r.votes.keys()],
    };
    // A TV é pública (o impostor também olha): palavra e impostor só aparecem quando ele é pego.
    if (this.phase === 'lastchance') view.caughtId = r.impostorId;
    if (this.phase === 'reveal') view.result = r.result;
    return view;
  }

  playerRound(id) {
    const r = this.round;
    const isImpostor = id === r.impostorId;
    const view = {
      cat: r.cat,
      catEmoji: r.emoji,
      isImpostor,
      word: isImpostor ? null : r.word,
      clues: r.clues.map((c) => ({ ...c, name: this.getPlayers().find((p) => p.id === c.id)?.name ?? '?' })),
      myTurn: this.currentId === id,
      currentName: this.getPlayers().find((p) => p.id === this.currentId)?.name ?? null,
      myVote: r.votes.get(id) ?? null,
    };
    if (this.phase === 'vote') {
      view.choices = this.getPlayers().filter((p) => p.id !== id).map(({ id: pid, name, avatar }) => ({ id: pid, name, avatar }));
    }
    if (this.phase === 'reveal' || this.phase === 'lastchance') {
      const imp = this.getPlayers().find((p) => p.id === r.impostorId);
      view.impostor = imp ? { name: imp.name, avatar: imp.avatar } : null;
    }
    if (this.phase === 'reveal') {
      view.word = r.word;
      view.caught = r.caught;
      view.foundIt = view.myVote === r.impostorId;
      view.guess = r.guess;
      view.guessedRight = r.result.guessedRight;
    }
    return view;
  }
}
