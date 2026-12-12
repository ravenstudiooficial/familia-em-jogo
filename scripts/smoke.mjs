import { io } from 'socket.io-client';
const URL = process.env.URL || 'http://localhost:3000';
const once = (s, ev, emit, payload) => new Promise((r) => s.emit(emit, payload, r));
const host = io(URL);
let hostState;
host.on('host:state', (s) => (hostState = s));
const room = await once(host, null, 'host:create', {});
console.log('sala', room.code);
const phones = [];
for (const name of ['Vó Maria', 'Gui', 'Tia Lu']) {
  const s = io(URL); const p = { s, name, state: null };
  s.on('player:state', (st) => (p.state = st));
  const res = await once(s, null, 'player:join', { code: room.code, name, avatar: '🦊' });
  console.log('join', name, res.ok ? 'ok' : res.error);
  phones.push(p);
}
const dup = io(URL); console.log('nome repetido ->', (await once(dup, null, 'player:join', { code: room.code, name: 'gui' })).error);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
console.log('start', await once(host, null, 'host:start', { gameId: 'quiz', options: { theme: 'brasil', rounds: 5, seconds: 15 } }));
host.emit('host:next'); await wait(300);
const g = hostState.game;
console.log('fase', g.phase, '|', g.question, '| TV:', g.options.map(o => o.letter + ':' + o.text).join(' '));
for (const p of phones) console.log('  ', p.name, 'vê', p.state.game.options.map(o => o.letter).join(','), 'vazou resposta?', 'correctLetter' in p.state.game);
// respostas: maria rápido certo; gui certo devagar; tia errado
const right = hostState.game.options; // descobrir a certa pelo reveal depois
phones[0].s.emit('player:action', { type: 'answer', payload: { letter: 'A' } });
await wait(150);
phones[1].s.emit('player:action', { type: 'answer', payload: { letter: 'B' } });
phones[2].s.emit('player:action', { type: 'answer', payload: { letter: 'C' } });
await wait(300);
console.log('fase', hostState.game.phase, 'certa', hostState.game.reveal.correctLetter, 'ranking', hostState.game.ranking.map(r => `${r.name}=${r.score}`).join(' '));
for (const p of phones) console.log('  ', p.name, p.state.game.correct ? 'acertou +' + p.state.game.gain : 'errou', 'rank', p.state.game.rank);
// VIP (Vó Maria) avança
phones[0].s.emit('player:action', { type: 'vip:next' }); await wait(200);
console.log('VIP next ->', hostState.game.phase);
phones[1].s.emit('player:action', { type: 'vip:next' }); await wait(200);
console.log('não-VIP next ->', hostState.game.phase, '(deve continuar scoreboard)');
// reconexão
const pid = phones[2].state.me.id; phones[2].s.disconnect(); await wait(200);
console.log('Tia desconectada ->', hostState.players.find(p => p.id === pid).connected);
const s2 = io(URL); const r2 = await once(s2, null, 'player:join', { code: room.code, playerId: pid });
await wait(200); console.log('Tia reconectou mesmo id?', r2.player.id === pid, hostState.players.find(p => p.id === pid).connected);
const health = await (await fetch(URL + '/health')).json(); console.log('health', health);
const qr = await fetch(URL + '/qr/' + room.code); console.log('qr', qr.status, qr.headers.get('content-type'));
for (const path of ['/', '/tv', '/j/' + room.code, '/assets/tv.js']) console.log(path, (await fetch(URL + path)).status);
process.exit(0);
