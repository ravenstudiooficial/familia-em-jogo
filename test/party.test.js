import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ProvavelGame } from '../server/games/provavel.js';
import { ChuteGame, parseGuess } from '../server/games/chute.js';
import { MentiraGame } from '../server/games/mentira.js';
import { RabiscoGame } from '../server/games/rabisco.js';
import { ReflexoGame } from '../server/games/reflexo.js';
import { CATALOG, GAME_FACTORIES } from '../server/games/index.js';
import { Room } from '../server/rooms.js';

function fakeClock() {
  let t = 1_000_000;
  const timers = [];
  return {
    now: () => t,
    advance(ms) { t += ms; },
    schedule(fn, ms) {
      const timer = { fn, at: t + ms, active: true };
      timers.push(timer);
      return () => { timer.active = false; };
    },
    runNext() {
      const timer = timers.filter((x) => x.active).sort((a, b) => a.at - b.at)[0];
      if (!timer) return false;
      timer.active = false;
      t = Math.max(t, timer.at);
      timer.fn();
      return true;
    },
  };
}

const players = (...names) => names.map((name, i) => ({ id: `p${i}`, name, avatar: '😎', connected: true }));

function make(Game, list, options = {}) {
  const clock = fakeClock();
  const hostEvents = [];
  const game = new Game({ getPlayers: () => list, options, now: clock.now, schedule: clock.schedule, rnd: (n) => 0, emitHost: (e, d) => hostEvents.push([e, d]) });
  game.start();
  clock.runNext(); // intro -> rodada 1
  return { game, clock, hostEvents };
}

test('catálogo: todo jogo tem fábrica e opções com padrão válido', () => {
  for (const g of CATALOG) {
    assert.ok(GAME_FACTORIES[g.id], g.id);
    for (const o of g.options) assert.ok(o.choices.some((c) => c.value === o.default), `${g.id}.${o.key}`);
  }
});

test('Quem é Mais Provável: não vota em si mesmo e a maioria pontua', () => {
  const list = players('Ana', 'Beto', 'Caio');
  const { game } = make(ProvavelGame, list, { rounds: 5 });
  assert.equal(game.phase, 'vote');
  assert.equal(game.playerView('p0').choices.some((c) => c.id === 'p0'), false);
  assert.equal(game.handle('p0', 'vote', { target: 'p0' }), false);
  game.handle('p0', 'vote', { target: 'p2' });
  game.handle('p1', 'vote', { target: 'p2' });
  game.handle('p2', 'vote', { target: 'p0' });
  assert.equal(game.phase, 'reveal');
  assert.deepEqual(game.round.result.topIds, ['p2']);
  assert.equal(game.score('p0').score, 500);
  assert.equal(game.score('p2').score, 0);
  assert.equal(game.playerView('p1').matched, true);
});

test('Chute Certo: aceita vírgula e ponto de milhar, mais perto ganha mais', () => {
  assert.equal(parseGuess('384.400'), 384400);
  assert.equal(parseGuess('3,8'), 3.8);
  assert.equal(parseGuess('abc'), null);
  const list = players('Ana', 'Beto');
  const { game } = make(ChuteGame, list, { rounds: 5 });
  const a = game.round.a;
  assert.deepEqual(game.handle('p0', 'guess', { value: 'xx' }), { error: 'Digite só números.' });
  game.handle('p0', 'guess', { value: String(a) });
  game.handle('p1', 'guess', { value: String(a + 1000) });
  assert.equal(game.phase, 'reveal');
  assert.equal(game.score('p0').score, 1300);
  assert.equal(game.score('p1').score, 800);
  assert.equal(game.playerView('p0').exact, true);
});

test('Mentira Convincente: bloqueia a verdade, esconde a própria mentira e pontua quem engana', () => {
  const list = players('Ana', 'Beto', 'Caio');
  const { game } = make(MentiraGame, list, { rounds: 3 });
  assert.equal(game.phase, 'write');
  assert.ok(game.handle('p0', 'lie', { text: game.round.a.toUpperCase() }).error);
  game.handle('p0', 'lie', { text: 'mentira da Ana' });
  game.handle('p1', 'lie', { text: 'mentira do Beto' });
  game.handle('p2', 'lie', { text: 'mentira do Caio' });
  assert.equal(game.phase, 'vote');
  const anaChoices = game.playerView('p0').choices;
  assert.equal(anaChoices.some((c) => c.text === 'mentira da Ana'), false);
  const truthKey = game.round.options.find((o) => o.truth).key;
  const anaLieKey = game.round.options.find((o) => o.text === 'mentira da Ana').key;
  game.handle('p0', 'pick', { key: truthKey });
  game.handle('p1', 'pick', { key: anaLieKey });
  game.handle('p2', 'pick', { key: anaLieKey });
  assert.equal(game.phase, 'reveal');
  assert.equal(game.score('p0').score, 1000 + 500 * 2);
  assert.equal(game.playerView('p0').fooled, 2);
  assert.equal(game.playerView('p1').foundTruth, false);
});

test('Rabisco Maluco: só quem desenha vê a palavra, traço vai para a TV e acerto pontua os dois', () => {
  const list = players('Ana', 'Beto', 'Caio');
  const { game, clock, hostEvents } = make(RabiscoGame, list, { laps: 1 });
  assert.equal(game.phase, 'draw');
  assert.equal(game.total, 3);
  const drawer = game.round.drawerId;
  const guessers = list.map((p) => p.id).filter((id) => id !== drawer);
  assert.ok(game.playerView(drawer).word);
  assert.equal(game.playerView(guessers[0]).word, null);
  assert.equal(game.hostView().word, null);
  game.handle(drawer, 'stroke', { id: 's1', c: '#ff6847', pts: [[0.1, 0.2], [0.3, 2]] });
  assert.deepEqual(hostEvents.at(-1)[1].pts, [[0.1, 0.2], [0.3, 1]]);
  assert.equal(game.handle(guessers[0], 'stroke', { id: 's2', pts: [[0, 0]] }), false);
  game.handle(guessers[0], 'guess', { text: 'nada a ver' });
  clock.advance(1000);
  game.handle(guessers[0], 'guess', { text: game.round.word.toUpperCase() });
  assert.ok(game.score(guessers[0]).score >= 500);
  assert.equal(game.score(drawer).score, 200);
  clock.advance(1000);
  game.handle(guessers[1], 'guess', { text: game.round.word });
  assert.equal(game.phase, 'reveal');
});

test('Reflexo: tocar antes queima a largada; o mais rápido ganha mais', () => {
  const list = players('Ana', 'Beto', 'Caio');
  const { game, clock } = make(ReflexoGame, list, { rounds: 5 });
  assert.equal(game.phase, 'wait');
  assert.deepEqual(game.handle('p2', 'tap'), { early: true });
  clock.runNext(); // fica verde
  assert.equal(game.phase, 'go');
  clock.advance(250);
  game.handle('p1', 'tap');
  clock.advance(100);
  game.handle('p0', 'tap');
  assert.equal(game.phase, 'reveal');
  assert.equal(game.score('p1').score, 1000);
  assert.equal(game.score('p0').score, 800);
  assert.equal(game.score('p2').score, 0);
  assert.equal(game.playerView('p1').ms, 250);
});

test('sala: chefe começa o jogo escolhido na TV e jogo exige mínimo de jogadores', () => {
  const room = new Room('QWER', { emit: () => {} });
  const vip = room.join({ name: 'Gui', socketId: 's1' }).player;
  room.setLobbyOptions('rabisco', { laps: 1 });
  room.playerAction(vip.id, 'vip:start');
  assert.equal(room.game, null, 'rabisco precisa de 2');
  room.join({ name: 'Tia', socketId: 's2' });
  room.playerAction(vip.id, 'vip:start');
  assert.equal(room.game.meta.id, 'rabisco');
  room.destroy();
});

import { FotoGame } from '../server/games/foto.js';
import { QuemDisseGame } from '../server/games/quemdisse.js';

test('Quem é Essa Foto: opções incluem a certa, sem repetir, e acerto rápido pontua', () => {
  const list = players('Ana', 'Beto');
  const photos = () => [{ url: '/memes/a.jpg', who: 'Tia Lu' }, { url: '/memes/b.jpg', who: 'Vô Zé' }];
  const clock = fakeClock();
  const game = new FotoGame({ getPlayers: () => list, options: { rounds: 5 }, now: clock.now, schedule: clock.schedule, photos });
  assert.equal(game.total, 2);
  game.start();
  clock.runNext();
  const { who } = game.round.photo;
  const opts = game.playerView('p0').choices;
  assert.ok(opts.includes(who));
  assert.equal(new Set(opts).size, opts.length);
  assert.equal(game.hostView().who, null, 'não revela antes da hora');
  clock.advance(1000);
  game.handle('p0', 'pick', { name: who });
  game.handle('p1', 'pick', { name: opts.find((o) => o !== who) });
  assert.equal(game.phase, 'reveal');
  assert.ok(game.score('p0').score > 900);
  assert.equal(game.score('p1').score, 0);
  assert.ok(FotoGame.canStart({ photos: () => [] }));
  assert.equal(FotoGame.canStart({ photos }), null);
});

test('Quem Disse Isso: autor não vota na própria resposta e ganha por quem enganou', () => {
  const list = players('Ana', 'Beto', 'Caio');
  const { game, clock } = make(QuemDisseGame, list, { rounds: 2 });
  assert.equal(game.phase, 'write');
  game.handle('p0', 'answer', { text: 'resposta da Ana' });
  game.handle('p1', 'answer', { text: 'resposta do Beto' });
  game.handle('p2', 'answer', { text: 'resposta do Caio' });
  assert.equal(game.phase, 'guess');
  assert.equal(game.hostView().authorId, undefined, 'autor fica escondido na TV');
  const author = game.round.current.author;
  const others = list.map((p) => p.id).filter((id) => id !== author);
  assert.equal(game.handle(author, 'guess', { target: others[0] }), false);
  game.handle(others[0], 'guess', { target: author });
  game.handle(others[1], 'guess', { target: others[0] });
  assert.equal(game.phase, 'reveal');
  assert.equal(game.score(others[0]).score, 500);
  assert.equal(game.score(author).score, 150);
  clock.runNext();
  assert.equal(game.phase, 'guess', 'segue para a próxima resposta da mesma pergunta');
  assert.equal(game.round.step, 1);
});

test('sala: times equilibrados, campeonato soma no fim do jogo e reação tem limite', () => {
  const sent = [];
  const clock = fakeClock();
  const room = new Room('TIME', { emit: (...a) => sent.push(a), now: clock.now, schedule: clock.schedule });
  room.hostSocketId = 'host';
  const a = room.join({ name: 'Ana', socketId: 's1' }).player;
  const b = room.join({ name: 'Beto', socketId: 's2' }).player;
  room.setTeams(2);
  assert.notEqual(room.teamOf.get(a.id), room.teamOf.get(b.id));
  const c = room.join({ name: 'Caio', socketId: 's3' }).player;
  assert.ok([0, 1].includes(room.teamOf.get(c.id)));
  assert.equal(room.react(a.id, '😂'), true);
  assert.equal(room.react(a.id, '😂'), false, 'muito rápido');
  assert.equal(room.react(a.id, '💩'), false, 'emoji fora da lista');
  room.startGame('chute', { rounds: 5 });
  room.game.score(a.id).score = 1234;
  room.game.finish();
  assert.equal(room.seasonView().games, 1);
  assert.equal(room.seasonView().ranking[0].id, a.id);
  room.game.onChange();
  assert.equal(room.seasonView().ranking[0].score, 1234, 'não conta o mesmo jogo duas vezes');
  room.destroy();
});

import { ImpostorGame } from '../server/games/impostor.js';

test('Impostor: só ele não vê a palavra, pistas em turno, pego ainda pode chutar a palavra', () => {
  const list = players('Ana', 'Beto', 'Caio');
  const { game } = make(ImpostorGame, list, { rounds: 3 });
  assert.equal(game.phase, 'clue');
  const imp = game.round.impostorId;
  const others = list.map((p) => p.id).filter((id) => id !== imp);
  assert.equal(game.playerView(imp).word, null);
  assert.equal(game.playerView(others[0]).word, game.round.word);
  assert.equal(game.hostView().result, undefined, 'TV não entrega nada');
  assert.notEqual(game.round.order[0], imp, 'impostor nunca começa');
  // Só quem está na vez pode dar pista; não vale dizer a palavra.
  const first = game.currentId;
  const notFirst = list.find((p) => p.id !== first).id;
  assert.equal(game.handle(notFirst, 'clue', { text: 'oi' }), false);
  assert.ok(game.handle(first, 'clue', { text: `é ${game.round.word.toUpperCase()}` }).error);
  for (const id of [...game.round.order]) game.handle(id, 'clue', { text: `pista ${id}` });
  assert.equal(game.phase, 'vote');
  assert.equal(game.round.clues.length, 3);
  game.handle(others[0], 'vote', { target: imp });
  game.handle(others[1], 'vote', { target: imp });
  game.handle(imp, 'vote', { target: others[0] });
  assert.equal(game.phase, 'lastchance');
  assert.equal(game.hostView().caughtId, imp);
  assert.equal(game.handle(others[0], 'guess', { text: game.round.word }), false);
  game.handle(imp, 'guess', { text: game.round.word.toUpperCase() });
  assert.equal(game.phase, 'reveal');
  assert.equal(game.score(others[0]).score, 500);
  assert.equal(game.score(imp).score, 600);
  assert.equal(game.playerView(others[1]).foundIt, true);
});

test('Impostor: empate na votação deixa o impostor escapar com +1000', () => {
  const list = players('Ana', 'Beto', 'Caio', 'Duda');
  const { game } = make(ImpostorGame, list, { rounds: 3 });
  for (const id of [...game.round.order]) game.skip();
  assert.equal(game.phase, 'vote');
  assert.ok(game.round.clues.every((c) => c.text === null));
  const imp = game.round.impostorId;
  const [a, b, c] = list.map((p) => p.id).filter((id) => id !== imp);
  game.handle(a, 'vote', { target: b });
  game.handle(b, 'vote', { target: imp });
  game.handle(c, 'vote', { target: a });
  game.handle(imp, 'vote', { target: c });
  assert.equal(game.phase, 'reveal');
  assert.equal(game.round.result.caught, false);
  assert.equal(game.score(imp).score, 1000);
  assert.equal(game.score(b).score, 500);
});

import { freshPick } from '../server/util.js';

test('sala não repete conteúdo entre partidas e recomeça quando o banco acaba', () => {
  const seen = new Set();
  const bank = ['a', 'b', 'c', 'd', 'e'];
  const first = freshPick(bank, 3, { seen });
  const second = freshPick(bank, 2, { seen });
  assert.equal(new Set([...first, ...second]).size, 5, 'as 5 saem antes de repetir');
  const third = freshPick(bank, 3, { seen });
  assert.equal(new Set(third).size, 3);
  const room = new Room('NREP', { emit: () => {} });
  room.join({ name: 'Ana', socketId: 's1' });
  room.startGame('chute', { rounds: 8 });
  const a = room.game.questions.map((q) => q.q);
  room.startGame('chute', { rounds: 8 });
  const b = room.game.questions.map((q) => q.q);
  assert.equal(a.filter((q) => b.includes(q)).length, 0);
  room.destroy();
});

test('Reflexo: cores pegadinha antes do verde também queimam a largada', () => {
  const list = players('Ana', 'Beto');
  const clock = fakeClock();
  let n = 0;
  const rnd = (max) => (n++ === 0 ? 3 % max : n % max); // 1º sorteio: ritmo pisca-pisca; depois varia
  const game = new ReflexoGame({ getPlayers: () => list, options: { rounds: 5 }, now: clock.now, schedule: clock.schedule, rnd });
  game.start();
  clock.runNext();
  assert.equal(game.hostView().color, 'red');
  clock.runNext();
  assert.notEqual(game.hostView().color, 'red');
  assert.notEqual(game.hostView().color, 'green');
  assert.equal(game.phase, 'wait');
  assert.deepEqual(game.handle('p0', 'tap'), { early: true });
  while (game.phase === 'wait') clock.runNext();
  assert.equal(game.hostView().color, 'green');
  game.handle('p1', 'tap');
  assert.equal(game.phase, 'reveal');
  assert.equal(game.score('p0').score, 0);
});
