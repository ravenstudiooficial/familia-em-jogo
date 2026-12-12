import { BaseGame, pick } from './base.js';
import { shuffle } from '../util.js';
import { PROVAVEL } from '../data/party.js';

// Todos votam em quem da família faria aquilo. Quem vota com a maioria pontua.
export class ProvavelGame extends BaseGame {
  static meta = {
    id: 'provavel', name: 'Quem é Mais Provável?', emoji: '👉', minPlayers: 2,
    rules: 'Vote em quem da família faria isso. Quem vota igual à maioria ganha 500 pontos.',
  };

  static normalizeOptions(raw) {
    return { rounds: pick(raw.rounds, [5, 8, 12], 8), seconds: pick(raw.seconds, [15, 20, 30], 20) };
  }

  constructor(args) {
    super(args);
    this.prompts = shuffle(PROVAVEL, this.rnd).slice(0, this.options.rounds);
    this.total = this.prompts.length;
  }

  startRound(i) {
    this.round = { prompt: this.prompts[i], votes: new Map(), result: null };
    this.timed('vote', this.options.seconds, () => this.close());
  }

  handle(playerId, type, payload) {
    if (type !== 'vote' || this.phase !== 'vote') return false;
    const target = payload?.target;
    if (target === playerId || this.round.votes.has(playerId)) return false;
    if (!this.getPlayers().some((p) => p.id === target)) return false;
    this.round.votes.set(playerId, target);
    if (this.online().every((p) => this.round.votes.has(p.id))) this.close();
    else this.onChange();
    return true;
  }

  playersChanged() {
    if (this.phase === 'vote' && this.online().length && this.online().every((p) => this.round.votes.has(p.id))) this.close();
  }

  skip() { if (this.phase === 'vote') this.close(); }

  close() {
    if (this.phase !== 'vote') return;
    this.clearTimer();
    const tally = new Map();
    for (const [voter, target] of this.round.votes) {
      if (!tally.has(target)) tally.set(target, []);
      tally.get(target).push(voter);
    }
    const list = [...tally.entries()].map(([id, voters]) => ({ id, voters, count: voters.length })).sort((a, b) => b.count - a.count);
    const max = list[0]?.count ?? 0;
    const topIds = list.filter((t) => t.count === max).map((t) => t.id);
    for (const [voter, target] of this.round.votes) if (topIds.includes(target)) this.award(voter, 500);
    this.round.result = { tally: list, topIds };
    this.reveal();
  }

  hostRound() {
    return { prompt: this.round.prompt, votedIds: [...this.round.votes.keys()], result: this.phase === 'reveal' ? this.round.result : null };
  }

  playerRound(id) {
    const view = {
      prompt: this.round.prompt,
      choices: this.getPlayers().filter((p) => p.id !== id).map(({ id: pid, name, avatar }) => ({ id: pid, name, avatar })),
      myVote: this.round.votes.get(id) ?? null,
    };
    if (this.phase === 'reveal') {
      const r = this.round.result;
      const byId = (pid) => this.getPlayers().find((p) => p.id === pid);
      view.top = r.topIds.map((pid) => ({ name: byId(pid)?.name, avatar: byId(pid)?.avatar }));
      view.matched = r.topIds.includes(view.myVote);
      view.votesOnMe = r.tally.find((t) => t.id === id)?.count ?? 0;
    }
    return view;
  }
}
