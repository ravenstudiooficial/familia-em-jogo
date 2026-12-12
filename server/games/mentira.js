import { BaseGame, pick, normalizeText, cleanText } from './base.js';
import { shuffle, newId } from '../util.js';
import { MENTIRA } from '../data/party.js';

// Cada um inventa uma resposta falsa; depois todos tentam achar a verdade.
export class MentiraGame extends BaseGame {
  static meta = {
    id: 'mentira', name: 'Mentira Convincente', emoji: '🤥', minPlayers: 2,
    rules: 'Invente uma resposta falsa. Depois ache a verdadeira: +1000. Cada pessoa que cair na sua mentira: +500.',
  };

  static normalizeOptions(raw) {
    return { rounds: pick(raw.rounds, [3, 5, 7], 5), writeSeconds: pick(raw.writeSeconds, [45, 60, 90], 60) };
  }

  constructor(args) {
    super(args);
    this.facts = shuffle(MENTIRA, this.rnd).slice(0, this.options.rounds).map(([q, a, fakes]) => ({ q, a, fakes }));
    this.total = this.facts.length;
  }

  startRound(i) {
    this.round = { ...this.facts[i], lies: new Map(), options: [], votes: new Map(), orders: new Map() };
    this.timed('write', this.options.writeSeconds, () => this.openVote());
  }

  handle(playerId, type, payload) {
    if (type === 'lie') return this.writeLie(playerId, payload?.text);
    if (type === 'pick') return this.pickOption(playerId, payload?.key);
    return false;
  }

  writeLie(playerId, raw) {
    if (this.phase !== 'write' || this.round.lies.has(playerId)) return false;
    const text = cleanText(raw, 40);
    if (!text) return { error: 'Escreva alguma coisa!' };
    if (normalizeText(text) === normalizeText(this.round.a)) return { error: 'Essa é a resposta verdadeira! Invente outra 😉' };
    this.round.lies.set(playerId, text);
    if (this.online().every((p) => this.round.lies.has(p.id))) this.openVote();
    else this.onChange();
    return true;
  }

  openVote() {
    if (this.phase !== 'write') return;
    const options = [{ key: newId(), text: this.round.a, truth: true, authors: [] }];
    const byText = new Map();
    for (const [author, text] of this.round.lies) {
      const norm = normalizeText(text);
      if (byText.has(norm)) byText.get(norm).authors.push(author);
      else {
        const opt = { key: newId(), text, truth: false, authors: [author] };
        byText.set(norm, opt);
        options.push(opt);
      }
    }
    // Mentiras "da casa" completam até 4 opções, para sempre ter o que escolher.
    for (const fake of this.round.fakes) {
      if (options.length >= 4) break;
      if (!byText.has(normalizeText(fake))) options.push({ key: newId(), text: fake, truth: false, authors: [], house: true });
    }
    this.round.options = options;
    this.round.tvOrder = shuffle(options.map((o) => o.text), this.rnd);
    for (const p of this.getPlayers()) this.round.orders.set(p.id, shuffle(options.map((o) => o.key), this.rnd));
    this.timed('vote', 25, () => this.close());
    this.onChange();
  }

  choicesFor(playerId) {
    const order = this.round.orders.get(playerId) || this.round.options.map((o) => o.key);
    return order
      .map((key) => this.round.options.find((o) => o.key === key))
      .filter((o) => !o.authors.includes(playerId))
      .map(({ key, text }) => ({ key, text }));
  }

  pickOption(playerId, key) {
    if (this.phase !== 'vote' || this.round.votes.has(playerId)) return false;
    if (!this.choicesFor(playerId).some((o) => o.key === key)) return false;
    this.round.votes.set(playerId, key);
    if (this.online().every((p) => this.round.votes.has(p.id))) this.close();
    else this.onChange();
    return true;
  }

  playersChanged() {
    const everyone = (map) => this.online().length && this.online().every((p) => map.has(p.id));
    if (this.phase === 'write' && everyone(this.round.lies)) this.openVote();
    else if (this.phase === 'vote' && everyone(this.round.votes)) this.close();
  }

  skip() {
    if (this.phase === 'write') this.openVote();
    else if (this.phase === 'vote') this.close();
  }

  close() {
    if (this.phase !== 'vote') return;
    this.clearTimer();
    for (const [voter, key] of this.round.votes) {
      const opt = this.round.options.find((o) => o.key === key);
      if (opt.truth) this.award(voter, 1000);
      else for (const author of opt.authors) this.award(author, 500);
    }
    this.reveal();
  }

  revealOptions() {
    const voters = (key) => [...this.round.votes.entries()].filter(([, k]) => k === key).map(([id]) => id);
    return this.round.options
      .map((o) => ({ text: o.text, truth: o.truth, house: Boolean(o.house), authors: o.authors, voters: voters(o.key) }))
      .sort((a, b) => Number(a.truth) - Number(b.truth));
  }

  hostRound() {
    const view = { question: this.round.q, writtenIds: [...this.round.lies.keys()], votedIds: [...this.round.votes.keys()] };
    if (this.phase === 'vote') view.options = this.round.tvOrder;
    if (this.phase === 'reveal') view.result = this.revealOptions();
    return view;
  }

  playerRound(id) {
    const view = { question: this.round.q, myLie: this.round.lies.get(id) ?? null };
    if (this.phase === 'vote') {
      view.choices = this.choicesFor(id);
      view.myPick = this.round.votes.get(id) ?? null;
    }
    if (this.phase === 'reveal') {
      const picked = this.round.options.find((o) => o.key === this.round.votes.get(id));
      view.truth = this.round.a;
      view.foundTruth = Boolean(picked?.truth);
      view.fooled = [...this.round.votes.values()].filter((k) => this.round.options.find((o) => o.key === k)?.authors.includes(id)).length;
    }
    return view;
  }
}
