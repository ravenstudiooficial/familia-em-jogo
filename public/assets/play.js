import { esc, fmt, makeClock, unlockAudio, sounds } from './shared.js';

const socket = window.io();
const clock = makeClock();
const app = document.getElementById('app');
const STORAGE = 'fej:player';
const $ = (sel) => app.querySelector(sel);

let avatars = ['😎', '🤠', '👵', '👴', '🦊', '🐼', '🐸', '🦁', '🐯', '🐶', '🐱', '🐵'];
let session = JSON.parse(localStorage.getItem(STORAGE) || 'null'); // { code, playerId, name, avatar }
let state = null;
let mountedKey = '';
let pendingAnswer = null; // resposta tocada antes do servidor confirmar
let lastSecs = null;
let wakeLock = null;

const pathCode = (location.pathname.match(/^\/j\/([a-z]{4})$/i)?.[1] || new URLSearchParams(location.search).get('c') || '').toUpperCase();

const vibrate = (p) => navigator.vibrate?.(p);
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state) keepAwake(); });

// ---------- Entrar / reconectar ----------
function showJoin(error = '') {
  state = null;
  mountedKey = 'join';
  document.body.className = '';
  const code = pathCode || session?.code || '';
  const chosen = session?.avatar || avatars[Math.floor(Math.random() * avatars.length)];
  app.innerHTML = `
    <section class="join" style="display:flex;flex-direction:column;gap:1.1rem">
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
  (code ? $('#name') : codeInput).focus({ preventScroll: true });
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
  const answered = g.phase === 'question' && (g.myAnswer || pendingAnswer?.index === g.index);
  return `${g.phase}:${g.index}:${answered ? 'sent' : ''}`;
}

function render() {
  const key = keyOf(state);
  if (state.game?.phase !== 'question') pendingAnswer = null;
  document.body.className = state.game?.phase === 'reveal' ? (state.game.correct ? 'good' : 'bad') : '';
  if (key === mountedKey && !state.game) return renderLobby(false); // contagem de jogadores pode mudar
  if (key === mountedKey) return;
  mountedKey = key;
  const g = state.game;
  if (!g) return renderLobby();
  const views = { intro: renderIntro, question: renderQuestion, reveal: renderReveal, scoreboard: renderBoard, final: renderFinal };
  views[g.phase]?.(g);
}

function vipButtons(buttons) {
  if (!state.me.isVip) return '';
  return `<div class="vip-row">${buttons.map(([action, label, cls]) => `<button class="btn ${cls || 'btn-ghost'}" data-vip="${action}">${label}</button>`).join('')}</div>`;
}
function bindVip() {
  app.querySelectorAll('[data-vip]').forEach((b) => {
    b.onclick = () => {
      unlockAudio();
      socket.emit('player:action', { type: b.dataset.vip });
      vibrate(20);
    };
  });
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
          <button class="btn btn-go big" data-vip="vip:start">Começar ${esc(state.lobbyGame?.name || 'jogo')} ▶</button>
        </div>` : ''}
    </div>
    <div class="footer"><button class="link" id="btnLeave">Sair da sala</button></div>`;
  bindVip();
  $('#btnLeave').onclick = () => {
    socket.emit('player:leave');
    session = null;
    localStorage.removeItem(STORAGE);
    showJoin();
  };
}

function renderIntro(g) {
  app.innerHTML = `
    <div class="center">
      <div class="verdict pop">${esc(g.themeEmoji)}</div>
      <p class="pill">${esc(g.themeLabel)}</p>
      <h1>Prepare o dedo!</h1>
      <p>As respostas aparecem aqui, cada vez numa ordem diferente. Leia antes de tocar 😉</p>
    </div>`;
}

function renderQuestion(g) {
  const sent = g.myAnswer || (pendingAnswer?.index === g.index ? pendingAnswer.letter : null);
  if (sent) {
    const opt = g.options.find((o) => o.letter === sent);
    app.innerHTML = `
      ${timerHead(g)}
      <div class="center">
        <h1>Resposta enviada ✓</h1>
        <div class="sent-tile ans ans-${sent}"><span class="key">${sent}</span><span>${esc(opt?.text)}</span></div>
        <p>Agora espera a galera… 👀</p>
      </div>`;
    return;
  }
  app.innerHTML = `
    ${timerHead(g)}
    <p class="qtext">${esc(g.question)}</p>
    <div class="answers">
      ${g.options.map((o, i) => `
        <button class="answer ans ans-${o.letter} rise" style="animation-delay:${i * 0.05}s" data-letter="${o.letter}" aria-label="Letra ${o.letter}: ${esc(o.text)}">
          <span class="key"><span class="shape"></span>${o.letter}</span>
          <span class="txt">${esc(o.text)}</span>
        </button>`).join('')}
    </div>`;
  app.querySelectorAll('[data-letter]').forEach((b) => {
    b.onclick = () => {
      if (pendingAnswer?.index === g.index) return;
      pendingAnswer = { index: g.index, letter: b.dataset.letter };
      vibrate(30);
      socket.emit('player:action', { type: 'answer', payload: { letter: b.dataset.letter } });
      render();
    };
  });
}

function timerHead(g) {
  return `
    <div class="qhead"><span>Pergunta ${g.index + 1}/${g.total}</span><span class="secs" data-secs>${g.seconds}</span></div>
    <div class="timebar"><i data-bar></i></div>`;
}

function renderReveal(g) {
  if (g.correct) { sounds.good(); vibrate([40, 60, 40]); } else { sounds.bad(); vibrate(250); }
  app.innerHTML = `
    <div class="center">
      <div class="verdict pop">${g.correct ? '🎉' : g.myAnswer ? '😬' : '⏰'}</div>
      <h1>${g.correct ? 'Acertou!' : g.myAnswer ? 'Não foi dessa vez' : 'O tempo acabou'}</h1>
      ${g.correct ? `<div class="gain rise">+${fmt(g.gain)}</div>` : ''}
      ${g.fastest ? '<p class="pill">⚡ Você foi o mais rápido!</p>' : ''}
      ${g.streak >= 2 ? `<p class="pill">🔥 ${g.streak} seguidas</p>` : ''}
      ${g.correct ? '' : `<p class="right-answer">Certa: ${esc(g.correctLetter)} · ${esc(g.correctText)}</p>`}
      <p class="score-line">${fmt(g.score)} pontos · ${g.rank}º lugar</p>
    </div>
    ${vipButtons([['vip:next', 'Próxima ⏭']])}`;
  bindVip();
}

function renderBoard(g) {
  app.innerHTML = `
    <div class="center">
      <p>Você está em</p>
      <div class="rank-big pop">${g.rank}º</div>
      <p class="score-line">${fmt(g.score)} pontos</p>
      <p>de ${g.players} ${g.players === 1 ? 'jogador' : 'jogadores'} · olhe o placar na TV</p>
    </div>
    ${vipButtons([['vip:next', 'Próxima pergunta ⏭']])}`;
  bindVip();
}

function renderFinal(g) {
  const medal = ['🥇', '🥈', '🥉'][g.rank - 1] || '👏';
  vibrate([60, 80, 60, 80, 120]);
  app.innerHTML = `
    <div class="center">
      <div class="verdict pop">${medal}</div>
      <h1>${g.rank === 1 ? 'Você venceu!' : `Você ficou em ${g.rank}º`}</h1>
      <p class="score-line">${fmt(g.score)} pontos</p>
      <div class="mini-podium">
        ${(g.podium || []).map((p) => `<div><span>${p.rank}º ${esc(p.avatar)} ${esc(p.name)}</span><span>${fmt(p.score)}</span></div>`).join('')}
      </div>
    </div>
    ${vipButtons([['vip:restart', 'Jogar de novo ↻', 'btn-go'], ['vip:lobby', 'Menu']])}`;
  bindVip();
}

// Cronômetro do celular.
function frame() {
  const g = state?.game;
  if (g?.phase === 'question' && g.deadline) {
    const left = Math.max(0, g.deadline - clock.now());
    const bar = app.querySelector('[data-bar]');
    const secsEl = app.querySelector('[data-secs]');
    if (bar) {
      bar.style.transform = `scaleX(${left / (g.seconds * 1000)})`;
      bar.style.background = left < 5000 ? 'var(--A)' : 'var(--B)';
    }
    const secs = Math.ceil(left / 1000);
    if (secsEl) {
      secsEl.textContent = secs;
      secsEl.classList.toggle('hurry', secs <= 5);
    }
    if (secs !== lastSecs && secs <= 3 && secs > 0 && !g.myAnswer && !pendingAnswer) vibrate(15);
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
