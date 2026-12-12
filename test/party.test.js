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
