import { esc, fmt, makeClock, unlockAudio, sounds } from './shared.js';

const socket = window.io();
const clock = makeClock();
const $ = (sel, root = document) => root.querySelector(sel);
const screenEl = $('#screen');
const STORAGE = 'fej:tv';

let catalog = { games: [] };
let joinUrl = location.origin;
let state = null;
let mountedKey = '';
let knownPlayers = new Set();
let soundOn = localStorage.getItem('fej:sound') !== 'off';
let lastTick = null;
const selection = { gameId: 'quiz', options: { theme: 'misturado', rounds: 10, seconds: 20 } };

const play = (name) => soundOn && sounds[name]?.();
const prettyUrl = () => joinUrl.replace(/^https?:\/\//, '');

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.add('hidden'), 3500);
}

// ---------- Conexão ----------
async function boot() {
  try {
    const [cat, url] = await Promise.all([fetch('/api/catalog').then((r) => r.json()), fetch('/api/join-url').then((r) => r.json())]);
    catalog = cat;
    joinUrl = url.url;
  } catch { /* segue com o padrão */ }
  const saved = JSON.parse(localStorage.getItem(STORAGE) || 'null');
  if (saved) Object.assign(selection.options, saved.options || {});
  renderWelcome();
  if (saved?.code) resume(saved);
}

function resume(saved) {
  socket.emit('host:resume', { code: saved.code, token: saved.token }, (res) => {
    if (!res?.ok) localStorage.removeItem(STORAGE);
  });
}

function createRoom() {
  unlockAudio();
  socket.emit('host:create', {}, (res) => {
    if (!res?.ok) return toast('Não consegui abrir a sala. Tente de novo.');
    localStorage.setItem(STORAGE, JSON.stringify({ code: res.code, token: res.token, options: selection.options }));
  });
}

socket.on('connect', () => {
  const saved = JSON.parse(localStorage.getItem(STORAGE) || 'null');
  if (saved?.code && state) resume(saved);
});
socket.on('host:replaced', () => {
  state = null;
  mountedKey = '';
  renderWelcome('Esta sala foi aberta em outra aba ou aparelho.');
});
socket.on('host:sound', (name) => play(name));
socket.on('host:state', (next) => {
  const prev = state;
  state = next;
  if (next.game) clock.sync(next.game.serverNow);
  render(prev);
});

// ---------- Render ----------
function screenKey(s) {
  if (!s) return 'welcome';
  if (!s.game) return 'lobby';
  return `game:${s.game.phase}:${s.game.index}`;
}

function render(prev) {
  const key = screenKey(state);
  const inGame = Boolean(state?.game);
  $('#joinChip').classList.toggle('hidden', !inGame);
  $('#btnSkip').classList.toggle('hidden', !inGame || state.game.phase === 'final');
  $('#btnMenu').classList.toggle('hidden', !inGame);
  if (state) {
    $('#chipUrl').textContent = prettyUrl();
    $('#chipCode').textContent = state.code;
  }
  if (key !== mountedKey) {
    mountedKey = key;
    if (!inGame) mountLobby();
    else mountGame(prev);
  }
  if (!inGame) updateLobby();
  else updateGame();
}

function renderWelcome(notice) {
  mountedKey = 'welcome';
  screenEl.innerHTML = `
    <section class="welcome">
      <div class="rise">
        <p class="eyebrow">${esc(notice || 'Noite de jogos')}</p>
        <h1>A TV mostra.<br><em>O celular joga.</em></h1>
        <p class="lead">Cada um entra pelo próprio celular, coloca o nome e responde ali mesmo. Simples para qualquer idade.</p>
        <button class="btn btn-go" id="btnCreate">Abrir sala ▶</button>
      </div>
      <div class="steps">
        <div class="step rise" style="--c: var(--A)"><b>1</b>Abra a sala e espelhe esta tela na TV</div>
        <div class="step rise" style="--c: var(--B); animation-delay: .1s"><b>2</b>Todo mundo lê o QR code ou digita o código</div>
        <div class="step rise" style="--c: var(--C); animation-delay: .2s"><b>3</b>Escolham o jogo e quem for mais rápido ganha</div>
      </div>
    </section>`;
  $('#btnCreate').onclick = createRoom;
  $('#joinChip').classList.add('hidden');
  $('#btnSkip').classList.add('hidden');
  $('#btnMenu').classList.add('hidden');
}

// ---------- Lobby ----------
function mountLobby() {
  const quiz = catalog.games.find((g) => g.id === 'quiz') || { name: 'Quiz Relâmpago', emoji: '⚡', tagline: '', themes: [], rounds: [5, 10, 15], seconds: [15, 20, 30] };
  const soon = catalog.games.filter((g) => g.status === 'soon');
  const codeTiles = [...state.code].map((c) => `<span>${esc(c)}</span>`).join('');
  screenEl.innerHTML = `
    <section class="lobby">
      <aside class="join-card rise">
        <p class="eyebrow">Pegue o celular</p>
        <h2>Aponte a câmera<br>ou acesse</h2>
        <div class="url">${esc(prettyUrl())}</div>
        <img class="qr" src="/qr/${esc(state.code)}" alt="QR code para entrar na sala">
        <p class="eyebrow">Código da sala</p>
        <div class="code">${codeTiles}</div>
      </aside>
      <div class="lobby-main">
        <div class="row-head"><h2>Na sala</h2><span id="pcount"></span></div>
        <div class="players" id="players"></div>
        <article class="hero rise">
          <div class="hero-id">
            <span class="hero-emoji">${esc(quiz.emoji)}</span>
            <p class="eyebrow">Jogo escolhido</p>
            <h2>${esc(quiz.name)}</h2>
            <p class="tag">${esc(quiz.tagline)}</p>
          </div>
          <div class="hero-body">
            <div class="opt-group"><p class="eyebrow">Tema</p><div class="chips">
              ${quiz.themes.map((t) => chip('theme', t.id, `${t.emoji} ${t.label}`)).join('')}
            </div></div>
            <div class="opt-line">
              <div class="opt-group"><p class="eyebrow">Perguntas</p><div class="seg">
                ${quiz.rounds.map((n) => chip('rounds', n, n)).join('')}
              </div></div>
              <div class="opt-group"><p class="eyebrow">Tempo</p><div class="seg">
                ${quiz.seconds.map((n) => chip('seconds', n, `${n}s`)).join('')}
              </div></div>
              <div class="start-row"><p id="startHint"></p><button class="btn btn-go" id="btnStart">Começar ▶</button></div>
            </div>
          </div>
        </article>
        <div class="soon">
          <span class="eyebrow">Em breve</span>
          ${soon.map((g) => `<button class="soon-pill" data-soon="${esc(g.id)}" title="${esc(g.tagline)}">${esc(g.emoji)} ${esc(g.name)}</button>`).join('')}
        </div>
      </div>
    </section>`;

  screenEl.querySelectorAll('.chip').forEach((el) => {
    el.onclick = () => {
      const { key, value } = el.dataset;
      selection.options[key] = key === 'theme' ? value : Number(value);
      screenEl.querySelectorAll(`.chip[data-key="${key}"]`).forEach((c) => c.setAttribute('aria-pressed', String(c === el)));
      saveOptions();
    };
  });
  screenEl.querySelectorAll('[data-soon]').forEach((el) => {
    el.onclick = () => {
      const g = catalog.games.find((x) => x.id === el.dataset.soon);
      toast(`${g.emoji} ${g.name}: ${g.tagline} Chega em breve!`);
    };
  });
  $('#btnStart').onclick = startGame;
  knownPlayers = new Set();
  saveOptions();
}

function chip(key, value, label) {
  const pressed = String(selection.options[key]) === String(value);
  return `<button class="chip" data-key="${key}" data-value="${esc(value)}" aria-pressed="${pressed}">${esc(label)}</button>`;
}

function saveOptions() {
  const saved = JSON.parse(localStorage.getItem(STORAGE) || '{}');
  localStorage.setItem(STORAGE, JSON.stringify({ ...saved, options: selection.options }));
  socket.emit('host:options', { gameId: selection.gameId, options: selection.options });
}

function updateLobby() {
  const list = state.players;
  $('#pcount').textContent = `${list.length}/${state.maxPlayers}`;
  const rings = ['var(--A)', 'var(--B)', 'var(--C)', 'var(--D)'];
  const cards = list.map((p, i) => {
    const isNew = !knownPlayers.has(p.id);
    return `
      <div class="seat ${p.connected ? '' : 'off'} ${isNew ? 'pop' : ''}" style="--ring:${rings[i % 4]}">
        ${p.id === state.vipId ? '<span class="crown" title="Chefe da sala: pode começar pelo celular">👑</span>' : ''}
        <button class="kick" data-kick="${esc(p.id)}" title="Remover ${esc(p.name)}">✕</button>
        <span class="avatar">${esc(p.avatar)}</span>
        <span class="pname">${esc(p.name)}</span>
      </div>`;
  });
  if (list.length < state.maxPlayers) {
    cards.push(`<div class="seat empty"><span class="avatar">+</span><span class="pname">${list.length ? 'tem lugar' : 'esperando…'}</span></div>`);
  }
  $('#players').innerHTML = cards.join('');
  $('#players').querySelectorAll('[data-kick]').forEach((b) => {
    b.onclick = () => socket.emit('host:kick', { playerId: b.dataset.kick });
  });
  knownPlayers = new Set(list.map((p) => p.id));
  const online = list.filter((p) => p.connected).length;
  $('#btnStart').disabled = online === 0;
  $('#startHint').textContent = online === 0
    ? 'Esperando o primeiro jogador entrar…'
    : `${online} ${online === 1 ? 'jogador pronto' : 'jogadores prontos'}. O 👑 também pode começar pelo celular.`;
}

function startGame() {
  unlockAudio();
  socket.emit('host:start', { gameId: selection.gameId, options: selection.options }, (res) => {
    if (res?.error) toast(res.error);
  });
}

// ---------- Jogo ----------
const playerById = (id) => state.players.find((p) => p.id === id);

function mountGame() {
  const g = state.game;
  const views = { intro: mountIntro, question: mountQuestion, reveal: mountQuestion, scoreboard: mountBoard, final: mountFinal };
  views[g.phase]?.(g);
  if (g.phase === 'question') play('question');
  if (g.phase === 'reveal') play('reveal');
  if (g.phase === 'final') { play('final'); confetti(); }
}

function mountIntro(g) {
  screenEl.innerHTML = `
    <section class="intro">
      <div class="big-emoji">${esc(g.themeEmoji)}</div>
      <p class="eyebrow">Quiz Relâmpago</p>
      <h1 class="rise">${esc(g.themeLabel)}</h1>
      <p class="rise">${g.total} perguntas · ${g.seconds}s cada · olhem o celular!</p>
    </section>`;
}

function mountQuestion(g) {
  const reveal = g.phase === 'reveal';
  screenEl.innerHTML = `
    <section class="q ${reveal ? 'is-reveal' : ''}">
      <div class="q-top">
        <span class="q-count">Pergunta ${g.index + 1} de ${g.total}</span>
        <span class="q-theme">${esc(g.questionTheme)}</span>
        <span class="timer-num" data-timer-num>${reveal ? '' : g.seconds}</span>
      </div>
      <div class="timebar"><i data-timer-bar ${reveal ? 'style="transform:scaleX(0)"' : ''}></i></div>
      <h1 class="q-text">${esc(g.question)}</h1>
      <div class="opts">
        ${g.options.map((o, i) => `
          <div class="opt ans ans-${o.letter} ${reveal && o.letter === g.reveal.correctLetter ? 'right' : ''} ${reveal ? '' : 'pop'}" style="animation-delay:${i * 0.07}s" data-letter="${o.letter}">
            <span class="opt-key"><span class="shape"></span>${o.letter}</span>
            <span class="opt-text">${esc(o.text)}</span>
            ${reveal ? `<span class="opt-votes">${votesFor(g, o.letter)}</span>` : ''}
            ${reveal && o.letter === g.reveal.correctLetter ? '<span class="tick">✓</span>' : ''}
          </div>`).join('')}
      </div>
      ${reveal ? revealBanner(g) : '<div class="answered" id="answered"></div>'}
    </section>`;
}

function votesFor(g, letter) {
  return g.reveal.results
    .filter((r) => r.letter === letter)
    .map((r) => `<span class="avatar pop" title="${esc(playerById(r.id)?.name)}">${esc(playerById(r.id)?.avatar)}</span>`)
    .join('');
}

function revealBanner(g) {
  const fast = g.reveal.fastestId && g.reveal.results.find((r) => r.id === g.reveal.fastestId);
  const right = g.reveal.results.filter((r) => r.correct).length;
  const p = fast && playerById(fast.id);
  return `
    <div class="reveal-banner rise">
      ${p ? `<span class="fast">⚡ Mais rápido: ${esc(p.avatar)} ${esc(p.name)} · +${fmt(fast.gain)}</span>` : ''}
      <span class="muted">${right === 0 ? 'Ninguém acertou essa! 😅' : `${right} de ${g.reveal.results.length} acertaram`}</span>
    </div>`;
}

function mountBoard(g) {
  screenEl.innerHTML = `
    <section class="board">
      <p class="eyebrow">Depois da pergunta ${g.index + 1} de ${g.total}</p>
      <h1>Placar</h1>
      <div class="rows">${rankingRows(g.ranking)}</div>
    </section>`;
  requestAnimationFrame(() => screenEl.querySelectorAll('.bar i').forEach((b) => { b.style.width = b.dataset.w; }));
}

function rankingRows(ranking) {
  const max = Math.max(1, ...ranking.map((r) => r.score));
  return ranking.map((r, i) => {
    const moved = r.prevRank - r.rank;
    const mv = moved > 0 ? `<span class="mv up">▲${moved}</span>` : moved < 0 ? `<span class="mv down">▼${-moved}</span>` : '<span class="mv"></span>';
    return `
      <div class="rrow rise" style="animation-delay:${i * 0.05}s">
        <span class="rk">${r.rank}º</span>
        <span class="avatar">${esc(r.avatar)}</span>
        <span class="nm"><span>${esc(r.name)}${r.streak >= 3 ? ' 🔥' : ''}</span><span class="bar"><i style="width:0" data-w="${(r.score / max) * 100}%"></i></span></span>
        <span class="sc">${fmt(r.score)}</span>
        <span class="gn">${r.gain ? `+${fmt(r.gain)}` : ''}</span>
        ${mv}
      </div>`;
  }).join('');
}

function mountFinal(g) {
  const r = g.ranking;
  const pod = (p, cls) => p ? `
    <div class="pod ${cls} rise">
      <span class="avatar">${esc(p.avatar)}</span>
      <span class="pn">${esc(p.name)}</span>
      <span class="ps">${fmt(p.score)} pts · ${p.correct} acertos</span>
      <div class="block">${p.rank}º</div>
    </div>` : '<div></div>';
  screenEl.innerHTML = `
    <section class="final">
      <p class="eyebrow">Fim de jogo · ${esc(g.themeLabel)}</p>
      <h1>${r[0] ? `${esc(r[0].name)} venceu! 🏆` : 'Fim de jogo'}</h1>
      <div class="podium">${pod(r[1], `p${r[1]?.rank}`)}${pod(r[0], 'p1')}${pod(r[2], `p${r[2]?.rank}`)}</div>
      <div class="final-rest">${r.slice(3).map((p) => `<span>${p.rank}º ${esc(p.avatar)} ${esc(p.name)} · ${fmt(p.score)}</span>`).join('')}</div>
      <div class="final-actions">
        <button class="btn btn-go" id="btnAgain">Jogar de novo ↻</button>
        <button class="btn btn-ghost" id="btnLobby">Escolher outro jogo</button>
      </div>
    </section>`;
  $('#btnAgain').onclick = () => socket.emit('host:restart');
  $('#btnLobby').onclick = () => socket.emit('host:lobby');
}

function updateGame() {
  const g = state.game;
  if (g.phase !== 'question') return;
  const answered = new Set(g.answeredIds || []);
  const el = $('#answered');
  if (!el) return;
  const online = state.players.filter((p) => p.connected || answered.has(p.id));
  el.innerHTML = `<span class="label">Responderam ${answered.size}/${online.length}</span>` +
    online.map((p) => `<span class="avatar ${answered.has(p.id) ? 'done' : ''}" title="${esc(p.name)}">${esc(p.avatar)}</span>`).join('');
}

// Cronômetro suave, sincronizado com o relógio do servidor.
function frame() {
  const g = state?.game;
  if (g?.phase === 'question' && g.deadline) {
    const left = Math.max(0, g.deadline - clock.now());
    const bar = $('[data-timer-bar]');
    const num = $('[data-timer-num]');
    if (bar) {
      bar.style.transform = `scaleX(${left / (g.seconds * 1000)})`;
      bar.style.background = left < 5000 ? 'var(--A)' : 'var(--B)';
    }
    const secs = Math.ceil(left / 1000);
    if (num) {
      num.textContent = secs;
      num.classList.toggle('hurry', secs <= 5);
    }
    if (secs <= 5 && secs > 0 && secs !== lastTick) {
      lastTick = secs;
      play('tick');
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function confetti() {
  const box = document.createElement('div');
  box.className = 'confetti';
  const colors = ['var(--A)', 'var(--B)', 'var(--C)', 'var(--D)', 'var(--paper)'];
  for (let i = 0; i < 90; i++) {
    const c = document.createElement('i');
    c.style.left = `${Math.random() * 100}%`;
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = `${2.4 + Math.random() * 2.2}s`;
    c.style.animationDelay = `${Math.random() * 0.8}s`;
    box.appendChild(c);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 5500);
}

// ---------- Controles ----------
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}
function syncSoundBtn() { $('#btnSound').textContent = soundOn ? '🔊' : '🔇'; }
$('#btnFull').onclick = toggleFullscreen;
$('#btnSound').onclick = () => {
  soundOn = !soundOn;
  localStorage.setItem('fej:sound', soundOn ? 'on' : 'off');
  unlockAudio();
  syncSoundBtn();
};
$('#btnSkip').onclick = () => socket.emit('host:next');
$('#btnMenu').onclick = () => socket.emit('host:lobby');
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea')) return;
  if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  if (e.key === 'ArrowRight' && state?.game) socket.emit('host:next');
  if (e.key === 'Enter' && state && !state.game) startGame();
});
document.addEventListener('pointerdown', unlockAudio, { once: true });
syncSoundBtn();
boot();
