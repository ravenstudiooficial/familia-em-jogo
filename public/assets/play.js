import { esc, fmt, makeClock, unlockAudio, sounds } from './shared.js';
import { PHONE_GAMES } from './play-games.js';

const socket = window.io();
const clock = makeClock();
const app = document.getElementById('app');
const STORAGE = 'fej:player';
const INPUT_PHASES = ['question', 'vote', 'guess', 'write', 'draw'];
const $ = (sel) => app.querySelector(sel);

let avatars = ['😎', '🤠', '👵', '👴', '🦊', '🐼', '🐸', '🦁', '🐯', '🐶', '🐱', '🐵'];
let session = JSON.parse(localStorage.getItem(STORAGE) || 'null'); // { code, playerId, name, avatar }
let state = null;
let mountedKey = '';
let lastSecs = null;

const pathCode = (location.pathname.match(/^\/j\/([a-z]{4})$/i)?.[1] || new URLSearchParams(location.search).get('c') || '').toUpperCase();
const vibrate = (p) => navigator.vibrate?.(p);

async function keepAwake() {
  try { await navigator.wakeLock?.request('screen'); } catch { /* sem suporte */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state) keepAwake(); });

// Envia uma ação do jogo e devolve a resposta do servidor (ex.: { error }).
const send = (type, payload) => new Promise((resolve) => {
  socket.timeout(5000).emit('player:action', { type, payload }, (err, res) => resolve(err ? { error: 'Conexão instável. Tente de novo.' } : res));
});

// ---------- Entrar / reconectar ----------
function showJoin(error = '') {
  state = null;
  mountedKey = 'join';
  document.body.className = '';
  const code = pathCode || session?.code || '';
  const chosen = session?.avatar || avatars[Math.floor(Math.random() * avatars.length)];
  app.innerHTML = `
    <section class="join">
      <div class="brand"><span>◆</span> Família em Jogo</div>
      <div>
        <h1>Bora jogar!</h1>
        <p class="sub">Digite o código que aparece na TV e o seu nome.</p>
      </div>
      <label class="field">Código da sala
        <input id="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(code)}" placeholder="ABCD">
      </label>
      <label class="field">Seu nome
        <input id="name" maxlength="16" autocomplete="nickname" enterkeyhint="go" value="${esc(session?.name || '')}" placeholder="Ex.: Vó Maria">
      </label>
      <div class="field">Escolha seu bonequinho
        <div class="avatars" role="group" aria-label="Bonequinho">
          ${avatars.map((a) => `<button type="button" data-avatar="${esc(a)}" aria-pressed="${a === chosen}">${esc(a)}</button>`).join('')}
        </div>
      </div>
      <button class="btn btn-go big" id="btnJoin">Entrar ▶</button>
      <p class="err" id="err" role="alert">${esc(error)}</p>
    </section>`;
  let avatar = chosen;
  app.querySelectorAll('[data-avatar]').forEach((b) => {
    b.onclick = () => {
      avatar = b.dataset.avatar;
      app.querySelectorAll('[data-avatar]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    };
  });
  const codeInput = $('#code');
  codeInput.oninput = () => { codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z]/g, ''); };
  const submit = () => {
    unlockAudio();
    const payload = { code: codeInput.value.trim(), name: $('#name').value.trim(), avatar };
    if (payload.code.length !== 4) return showError('O código tem 4 letras. Olhe na TV!');
    if (!payload.name) return showError('Digite seu nome.');
    $('#btnJoin').disabled = true;
    join(payload);
  };
  $('#btnJoin').onclick = submit;
  $('#name').onkeydown = (e) => { if (e.key === 'Enter') submit(); };
}

function showError(msg) {
  const el = $('#err');
  if (el) el.textContent = msg;
  const btn = $('#btnJoin');
  if (btn) btn.disabled = false;
}

function join(payload) {
  socket.emit('player:join', payload, (res) => {
    if (!res?.ok) {
      if (payload.playerId) {
        session = null;
        localStorage.removeItem(STORAGE);
        return showJoin(res?.error || '');
      }
      return showError(res?.error || 'Não deu para entrar. Tente de novo.');
    }
    session = { code: res.code, playerId: res.player.id, name: res.player.name, avatar: res.player.avatar };
    localStorage.setItem(STORAGE, JSON.stringify(session));
    if (location.pathname !== '/') history.replaceState(null, '', '/');
    keepAwake();
    vibrate(40);
  });
}

function showConnecting() {
  mountedKey = 'connecting';
  app.innerHTML = '<div class="center"><div class="me-avatar">⏳</div><h1>Conectando…</h1><p>Só um instante.</p></div>';
}

socket.on('connect', () => {
  if (session && (!pathCode || pathCode === session.code)) join({ code: session.code, playerId: session.playerId });
});
socket.on('player:removed', () => {
  session = null;
  localStorage.removeItem(STORAGE);
  showJoin('Você saiu da sala.');
});
socket.on('player:state', (next) => {
  state = next;
  if (next.game) clock.sync(next.game.serverNow);
  render();
});

// ---------- Render ----------
function keyOf(s) {
  const g = s.game;
  if (!g) return 'lobby';
  return `${g.id}:${g.phase}:${g.index}:${PHONE_GAMES[g.id]?.subkey?.(g) ?? ''}`;
}

const api = {
  app,
  send,
  rerender: () => { mountedKey = ''; render(); },
  vipButtons(buttons) {
    if (!state?.me.isVip) return '';
    return `<div class="vip-row">${buttons.map(([action, label, cls]) => `<button class="btn ${cls || 'btn-ghost'}" data-vip="${action}">${label}</button>`).join('')}</div>`;
  },
  bindVip() {
    app.querySelectorAll('[data-vip]').forEach((b) => {
      b.onclick = async () => {
        unlockAudio();
        vibrate(20);
        const res = await send(b.dataset.vip);
        if (res?.error) alertInline(res.error);
      };
    });
  },
};

function alertInline(msg) {
  let el = app.querySelector('.err.inline');
  if (!el) {
    el = document.createElement('p');
    el.className = 'err inline';
    el.setAttribute('role', 'alert');
    app.appendChild(el);
  }
  el.textContent = msg;
}

function render() {
  const g = state.game;
  const mod = g && PHONE_GAMES[g.id];
  document.body.className = g?.phase === 'reveal'
    ? (g.gain > 0 ? 'good' : 'bad')
    : (mod?.bodyClass?.(g) || '');
  const key = keyOf(state);
  if (key === mountedKey) {
    if (!g) renderLobby(false); // contagem de jogadores pode mudar
    return;
  }
  mountedKey = key;
  lastSecs = null;
  if (!g) return renderLobby();
  const shared = { intro: renderIntro, scoreboard: renderBoard, final: renderFinal };
  if (shared[g.phase]) shared[g.phase](g);
  else mod?.phases?.[g.phase]?.(g, api);
  if (REACT_PHASES.includes(g.phase)) addReactions();
}

// Barra de reações: aparece nas telas de espera e de resultado.
const REACT_PHASES = ['intro', 'reveal', 'scoreboard', 'final'];
let lastReactAt = 0;
function addReactions() {
  const list = state?.reactions || [];
  if (!list.length || app.querySelector('.react-bar')) return;
  const bar = document.createElement('div');
  bar.className = 'react-bar';
  bar.innerHTML = list.map((e) => `<button data-react="${esc(e)}" aria-label="Reagir ${esc(e)}">${esc(e)}</button>`).join('');
  bar.onclick = (ev) => {
    const b = ev.target.closest('[data-react]');
    if (!b || Date.now() - lastReactAt < 600) return;
    lastReactAt = Date.now();
    socket.emit('player:react', { emoji: b.dataset.react });
    vibrate(15);
    b.classList.remove('sent');
    void b.offsetWidth;
    b.classList.add('sent');
  };
  app.appendChild(bar);
}

function renderLobby(animate = true) {
  const { me } = state;
  const others = state.players.filter((p) => p.id !== me.id).length;
  app.innerHTML = `
    <div class="brand"><span>◆</span> Família em Jogo</div>
    <div class="center">
      <div class="me-avatar ${animate ? 'pop' : ''}">${esc(me.avatar)}</div>
      <h1>Oi, ${esc(me.name)}!</h1>
      <p class="lead">Você está na sala. Agora é só olhar para a TV 📺</p>
      <p>${others === 0 ? 'Você é o primeiro a chegar.' : `Mais ${others} ${others === 1 ? 'pessoa' : 'pessoas'} na sala.`}</p>
      ${me.isVip ? `
        <div class="vip-card">
          <p>👑 <b>Você é o chefe da sala.</b> Quando todo mundo entrar, toque para começar.</p>
          <button class="btn btn-go big" data-vip="vip:start">${esc(state.lobbyGame?.emoji || '')} Começar ${esc(state.lobbyGame?.name || 'jogo')}</button>
        </div>` : ''}
    </div>
    <div class="footer"><button class="link" id="btnLeave">Sair da sala</button></div>`;
  const team = me.team != null ? state.teams[me.team] : null;
  if (team) $('.me-avatar').insertAdjacentHTML('afterend', `<p class="team-badge" style="--t: var(--${team.color})">${esc(team.emoji)} Você é do ${esc(team.name)}</p>`);
  api.bindVip();
  addReactions();
  $('#btnLeave').onclick = () => {
    socket.emit('player:leave');
    session = null;
    localStorage.removeItem(STORAGE);
    showJoin();
  };
}

function renderIntro(g) {
  const isQuiz = g.id === 'quiz';
  app.innerHTML = `
    <div class="center">
      <div class="verdict pop">${esc(isQuiz ? g.themeEmoji : g.emoji)}</div>
      <p class="pill">${esc(isQuiz ? g.themeLabel : g.name)}</p>
      <h1>Prepare-se!</h1>
      <p class="rules">${esc(g.rules)}</p>
    </div>`;
}

function renderBoard(g) {
  app.innerHTML = `
    <div class="center">
      <p>Você está em</p>
      <div class="rank-big pop">${g.rank}º</div>
      <p class="score-line">${fmt(g.score)} pontos</p>
      <p>de ${g.players} ${g.players === 1 ? 'jogador' : 'jogadores'} · olhe o placar na TV</p>
    </div>
    ${api.vipButtons([['vip:next', 'Próxima rodada ⏭']])}`;
  api.bindVip();
}

function renderFinal(g) {
  const medal = ['🥇', '🥈', '🥉'][g.rank - 1] || '👏';
  vibrate([60, 80, 60, 80, 120]);
  sounds.final();
  app.innerHTML = `
    <div class="center">
      <div class="verdict pop">${medal}</div>
      <h1>${g.rank === 1 ? 'Você venceu!' : `Você ficou em ${g.rank}º`}</h1>
      <p class="score-line">${fmt(g.score)} pontos</p>
      <div class="mini-podium">
        ${(g.podium || []).map((p) => `<div><span>${p.rank}º ${esc(p.avatar)} ${esc(p.name)}</span><span>${fmt(p.score)}</span></div>`).join('')}
      </div>
    </div>
    ${api.vipButtons([['vip:restart', 'Jogar de novo ↻', 'btn-go'], ['vip:lobby', 'Menu']])}`;
  api.bindVip();
}

// Cronômetro do celular.
function frame() {
  const g = state?.game;
  if (g?.deadline && INPUT_PHASES.includes(g.phase)) {
    const total = g.duration || 20000;
    const left = Math.max(0, g.deadline - clock.now());
    const bar = app.querySelector('[data-bar]');
    const secsEl = app.querySelector('[data-secs]');
    if (bar) {
      bar.style.transform = `scaleX(${left / total})`;
      bar.style.background = left < 5000 ? 'var(--A)' : 'var(--B)';
    }
    const secs = Math.ceil(left / 1000);
    if (secsEl) {
      secsEl.textContent = secs;
      secsEl.classList.toggle('hurry', secs <= 5);
    }
    if (secs !== lastSecs && secs <= 3 && secs > 0 && app.querySelector('.answers, .people, .answer-form')) vibrate(15);
    lastSecs = secs;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- Início ----------
document.addEventListener('pointerdown', unlockAudio, { once: true });
fetch('/api/catalog').then((r) => r.json()).then((c) => {
  if (Array.isArray(c.avatars) && c.avatars.length) avatars = c.avatars;
  if (mountedKey === 'join' && !$('#name')?.value) showJoin($('#err')?.textContent || '');
}).catch(() => {});

if (session && (!pathCode || pathCode === session.code)) showConnecting();
else showJoin();
