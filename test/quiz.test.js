import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuizGame, calcPoints, normalizeOptions, LETTERS } from '../server/games/quiz.js';
import { shuffleDifferent } from '../server/util.js';
import { QUESTIONS } from '../server/data/questions.js';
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

function makeGame(list, opts = {}) {
  const clock = fakeClock();
  const game = new QuizGame({ getPlayers: () => list, options: { rounds: 5, seconds: 20, ...opts }, now: clock.now, schedule: clock.schedule });
  return { game, clock };
}

test('pontuação: mais rápido ganha mais, mínimo 500 e bônus de sequência limitado', () => {
  assert.equal(calcPoints(0, 20000, 1), 1000);
  assert.equal(calcPoints(20000, 20000, 1), 500);
  assert.ok(calcPoints(2000, 20000, 1) > calcPoints(9000, 20000, 1));
  assert.equal(calcPoints(0, 20000, 2), 1100);
  assert.equal(calcPoints(0, 20000, 10), 1300);
});

test('opções inválidas caem no padrão', () => {
  assert.deepEqual(normalizeOptions({ theme: 'xxx', rounds: 999, seconds: 'a' }), { theme: 'misturado', rounds: 10, seconds: 20 });
});

test('banco de perguntas: 4 alternativas distintas e resposta não repetida nas erradas', () => {
  for (const q of QUESTIONS) {
    assert.equal(q.w.length, 3, q.id);
    assert.equal(new Set([q.a, ...q.w]).size, 4, q.id);
  }
});

test('embaralhamento nunca repete a ordem anterior nem a ordem A-B-C-D', () => {
  let prev = null;
  for (let i = 0; i < 300; i++) {
    const order = shuffleDifferent(LETTERS, prev);
    assert.notEqual(order.join(), 'A,B,C,D');
    if (prev) assert.notEqual(order.join(), prev.join());
    assert.deepEqual([...order].sort(), LETTERS);
    prev = order;
  }
});

test('cada celular recebe as mesmas alternativas em ordem própria', () => {
  const list = players('Ana', 'Beto', 'Caio');
  const { game, clock } = makeGame(list);
  game.start();
  clock.runNext(); // intro -> pergunta
  const host = game.hostView();
  assert.equal(host.phase, 'question');
  assert.deepEqual(host.options.map((o) => o.letter), LETTERS);
  for (const p of list) {
    const view = game.playerView(p.id);
    assert.equal(view.options.length, 4);
    assert.deepEqual(view.options.map((o) => o.letter).sort(), LETTERS);
    assert.notEqual(view.options.map((o) => o.letter).join(), 'A,B,C,D');
    assert.equal(view.correctLetter, undefined, 'não pode vazar a resposta durante a pergunta');
  }
});

test('fluxo completo: quem responde certo primeiro pontua mais e o jogo termina no pódio', () => {
  const list = players('Ana', 'Beto');
  const { game, clock } = makeGame(list, { rounds: 5 });
  game.start();
  clock.runNext();
  for (let round = 0; round < 5; round++) {
    assert.equal(game.phase, 'question');
    const right = game.round.correctLetter;
    const wrong = LETTERS.find((l) => l !== right);
    clock.advance(1000);
    assert.equal(game.answer('p0', right), true);
    assert.equal(game.answer('p0', wrong), false, 'segunda resposta é ignorada');
    clock.advance(4000);
    game.answer('p1', round === 0 ? wrong : right); // todos responderam -> revela
    assert.equal(game.phase, 'reveal');
    clock.runNext(); // placar ou final
    if (round < 4) {
      assert.equal(game.phase, 'scoreboard');
      clock.runNext();
    }
  }
  assert.equal(game.phase, 'final');
  const [first, second] = game.ranking();
  assert.equal(first.id, 'p0');
  assert.ok(first.score > second.score);
  assert.equal(game.playerView('p0').podium[0].name, 'Ana');
});

test('tempo esgotado revela mesmo sem respostas', () => {
  const { game, clock } = makeGame(players('Ana'));
  game.start();
  clock.runNext();
  clock.runNext(); // estoura o cronômetro
  assert.equal(game.phase, 'reveal');
  assert.equal(game.playerView('p0').correct, false);
  assert.equal(game.playerView('p0').gain, 0);
});

test('sala: nome obrigatório, nome repetido bloqueado, reconexão mantém o jogador e o 1º vira chefe', () => {
  const sent = [];
  const room = new Room('ABCD', { emit: (...args) => sent.push(args) });
  assert.ok(room.join({ name: '   ', socketId: 's0' }).error);
  const { player } = room.join({ name: 'Vó Maria', avatar: '👵', socketId: 's1' });
  assert.equal(room.vipId, player.id);
  assert.ok(room.join({ name: 'vó maria', socketId: 's2' }).error);
  room.disconnect('s1');
  assert.equal(room.players.get(player.id).connected, false);
  const again = room.join({ playerId: player.id, socketId: 's3' });
  assert.equal(again.player.id, player.id);
  assert.equal(again.player.connected, true);
  assert.ok(room.startGame('nao-existe').error);
  assert.ok(room.startGame('quiz', { rounds: 5 }).ok);
  room.destroy();
});

test('sala: só o chefe consegue começar pelo celular', () => {
  const room = new Room('WXYZ', { emit: () => {} });
  const vip = room.join({ name: 'Gui', socketId: 's1' }).player;
  const other = room.join({ name: 'Tia', socketId: 's2' }).player;
  room.playerAction(other.id, 'vip:start', {});
  assert.equal(room.game, null);
  room.playerAction(vip.id, 'vip:start', {});
  assert.equal(room.game.phase, 'intro');
  room.destroy();
});
