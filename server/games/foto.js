import { BaseGame, pick, normalizeText } from './base.js';
import { shuffle } from '../util.js';

// Uma foto da família aparece na TV; quem reconhece primeiro leva mais pontos.
export class FotoGame extends BaseGame {
  static meta = {
    id: 'foto', name: 'Quem é Essa Foto?', emoji: '📸', minPlayers: 1,
    rules: 'Aparece uma foto da família na TV. Toque em quem é! Quanto mais rápido, mais pontos.',
  };

  static normalizeOptions(raw) {
    return { rounds: pick(raw.rounds, [5, 8, 12], 8), seconds: pick(raw.seconds, [10, 15, 20], 15) };
  }

  static canStart({ photos }) {
    return photos().length ? null : 'Marque quem aparece em pelo menos 1 foto (botão 😂 Memes na TV).';
  }

  constructor(args) {
    super(args);
    const photos = (args.photos?.() || []).filter((p) => p.who);
    this.photos = shuffle(photos, this.rnd).slice(0, this.options.rounds);
    this.total = this.photos.length;
    // Nomes possíveis: quem aparece nas fotos + quem está jogando.
    const names = new Map();
    for (const n of [...photos.map((p) => p.who), ...this.getPlayers().map((p) => p.name)]) {
      if (!names.has(normalizeText(n))) names.set(normalizeText(n), n);
    }
    this.names = [...names.values()];
  }

  startRound(i) {
    const photo = this.photos[i];
    const others = shuffle(this.names.filter((n) => normalizeText(n) !== normalizeText(photo.who)), this.rnd).slice(0, 3);
    const options = [photo.who, ...others];
    this.round = { photo, options, orders: new Map(), picks: new Map(), result: null };
    for (const p of this.getPlayers()) this.round.orders.set(p.id, shuffle(options, this.rnd));
    this.timed('vote', this.options.seconds, () => this.close());
  }

  handle(playerId, type, payload) {
    if (type !== 'pick' || this.phase !== 'vote' || this.round.picks.has(playerId)) return false;
    if (!this.round.options.includes(payload?.name)) return false;
    this.round.picks.set(playerId, { name: payload.name, ms: this.now() - (this.deadline - this.duration) });
    if (this.online().every((p) => this.round.picks.has(p.id))) this.close();
    else this.onChange();
    return true;
  }

  playersChanged() {
    if (this.phase === 'vote' && this.online().length && this.online().every((p) => this.round.picks.has(p.id))) this.close();
  }

  skip() { if (this.phase === 'vote') this.close(); }

  close() {
    if (this.phase !== 'vote') return;
    this.clearTimer();
    const results = [];
    for (const [id, { name, ms }] of this.round.picks) {
      const correct = name === this.round.photo.who;
      const gain = correct ? 500 + Math.round(500 * Math.max(0, 1 - ms / this.duration)) : 0;
      if (gain) this.award(id, gain);
      results.push({ id, name, correct, gain });
    }
    this.round.result = results;
    this.reveal();
  }

  hostRound() {
    return {
      photo: this.round.photo.url,
      options: this.round.options.slice().sort((a, b) => a.localeCompare(b, 'pt-BR')),
      answeredIds: [...this.round.picks.keys()],
      who: this.phase === 'reveal' ? this.round.photo.who : null,
      result: this.phase === 'reveal' ? this.round.result : null,
    };
  }

  playerRound(id) {
    const view = {
      choices: this.round.orders.get(id) || this.round.options,
      myPick: this.round.picks.get(id)?.name ?? null,
    };
    if (this.phase === 'reveal') {
      view.who = this.round.photo.who;
      view.correct = view.myPick === view.who;
    }
    return view;
  }
}
