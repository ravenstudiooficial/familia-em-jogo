import { esc, fmt, makeClock, unlockAudio, sounds } from './shared.js';
import { TV_GAMES, rabiscoLive } from './tv-games.js';
import { loadMemes, memeFor, openMemeManager } from './memes.js';

const socket = window.io();
const clock = makeClock();
const $ = (sel, root = document) => root.querySelector(sel);
const screenEl = $('#screen');
const STORAGE = 'fej:tv';
const INPUT_PHASES = ['question', 'vote', 'guess', 'write', 'draw'];

let catalog = { games: [] };
let joinUrl = location.origin;
let state = null;
let mountedKey = '';
let knownPlayers = new Set();
let soundOn = localStorage.getItem('fej:sound') !== 'off';
let lastTick = null;
const selection = { gameId: 'quiz', options: {} };

const play = (name) => soundOn && sounds[name]?.();
const prettyUrl = () => joinUrl.replace(/^https?:\/\//, '');
const gameMeta = (id) => catalog.games.find((g) => g.id === id);
const ctx = {
  player: (id) => state?.players.find((p) => p.id === id),
  players: () => state?.players || [],
};

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.add('hidden'), 4000);
}

// Opções do jogo selecionado, completadas com o padrão do catálogo.
function optionsFor(gameId) {
  const meta = gameMeta(gameId);
  const saved = selection.options[gameId] || {};
  const opts = {};
  for (const o of meta?.options || []) {
    const valid = o.choices.some((c) => String(c.value) === String(saved[o.key]));
    opts[o.key] = valid ? saved[o.key] : o.default;
  }
  return opts;
}

// ---------- Conexão ----------
async function boot() {
  try {
    const [cat, url] = await Promise.all([fetch('/api/catalog').then((r) => r.json()), fetch('/api/join-url').then((r) => r.json())]);
    catalog = cat;
    joinUrl = url.url;
  } catch { /* segue com o padrão */ }
  const saved = JSON.parse(localStorage.getItem(STORAGE) || 'null');
  if (saved?.selection) Object.assign(selection, saved.selection);
  if (!gameMeta(selection.gameId)) selection.gameId = 'quiz';
  renderWelcome();
  if (saved?.code) resume(saved);
}

function resume(saved) {
  socket.emit('host:resume', { code: saved.code, token: saved.token }, (res) => {
    if (!res?.ok) localStorage.setItem(STORAGE, JSON.stringify({ selection }));
  });
}

function createRoom() {
  unlockAudio();
  socket.emit('host:create', {}, (res) => {
    if (!res?.ok) return toast('Não consegui abrir a sala. Tente de novo.');
    localStorage.setItem(STORAGE, JSON.stringify({ code: res.code, token: res.token, selection }));
  });
}

function persist() {
  const saved = JSON.parse(localStorage.getItem(STORAGE) || '{}');
  localStorage.setItem(STORAGE, JSON.stringify({ ...saved, selection }));
  socket.emit('host:options', { gameId: selection.gameId, options: optionsFor(selection.gameId) });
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
socket.on('draw:stroke', (data) => rabiscoLive.stroke(data));
socket.on('draw:clear', () => rabiscoLive.clear());
socket.on('react', (r) => floatReaction(r));
socket.on('host:state', (next) => {
  state = next;
  if (next.game) clock.sync(next.game.serverNow);
  render();
});

// ---------- Render ----------
function screenKey(s) {
  if (!s) return 'welcome';
  if (!s.game) return 'lobby';
  return `game:${s.game.id}:${s.game.phase}:${s.game.index}:${s.game.step ?? ''}`;
}

function render() {
  const key = screenKey(state);
  const g = state?.game;
  $('#joinChip').classList.toggle('hidden', !g);
  $('#btnSkip').classList.toggle('hidden', !g || g.phase === 'final');
  $('#btnMenu').classList.toggle('hidden', !g);
  $('#btnMemes').classList.toggle('hidden', Boolean(g));
  if (state) {
    $('#chipUrl').textContent = prettyUrl();
    $('#chipCode').textContent = state.code;
  }
  if (key !== mountedKey) {
    mountedKey = key;
    if (!g) mountLobby();
    else mountGame(g);
  }
  if (!g) updateLobby();
  else TV_GAMES[g.id]?.update?.(g, ctx);
}

function renderWelcome(notice) {
  mountedKey = 'welcome';
  screenEl.innerHTML = `
    <section class="welcome">
      <div class="rise">
        <p class="eyebrow">${esc(notice || 'Noite de jogos')}</p>
        <h1>A TV mostra.<br><em>O celular joga.</em></h1>
        <p class="lead">Cada um entra pelo próprio celular, coloca o nome e joga ali mesmo. Simples para qualquer idade.</p>
        <button class="btn btn-go" id="btnCreate">Abrir sala ▶</button>
      </div>
      <div class="steps">
        <div class="step rise" style="--c: var(--A)"><b>1</b>Abra a sala e espelhe esta tela na TV</div>
        <div class="step rise" style="--c: var(--B); animation-delay: .1s"><b>2</b>Todo mundo lê o QR code ou digita o código</div>
        <div class="step rise" style="--c: var(--C); animation-delay: .2s"><b>3</b>Escolham um dos 9 jogos e divirtam-se</div>
      </div>
    </section>`;
  $('#btnCreate').onclick = createRoom;
  ['#joinChip', '#btnSkip', '#btnMenu'].forEach((s) => $(s).classList.add('hidden'));
}

// ---------- Lobby ----------
function mountLobby() {
  const meta = gameMeta(selection.gameId) || { id: 'quiz', name: 'Quiz Relâmpago', emoji: '⚡', tagline: '', options: [], color: 'B' };
  const opts = optionsFor(meta.id);
  const codeTiles = [...state.code].map((c) => `<span>${esc(c)}</span>`).join('');
  const optionGroup = (o) => `
    <div class="opt-group"><p class="eyebrow">${esc(o.label)}</p>
      <div class="${o.type === 'chips' ? 'chips' : 'seg'}">
        ${o.choices.map((c) => `<button class="chip" data-key="${esc(o.key)}" data-value="${esc(c.value)}" aria-pressed="${String(opts[o.key]) === String(c.value)}">${esc(c.label)}</button>`).join('')}
      </div>
    </div>`;
  const chipsOpts = meta.options.filter((o) => o.type === 'chips');
  const segOpts = meta.options.filter((o) => o.type !== 'chips');
  screenEl.innerHTML = `
    <section class="lobby">
      <aside class="join-card">
        <p class="eyebrow">Pegue o celular</p>
        <h2>Aponte a câmera<br>ou acesse</h2>
        <div class="url">${esc(prettyUrl())}</div>
        <img class="qr" src="/qr/${esc(state.code)}" alt="QR code para entrar na sala">
        <p class="eyebrow">Código da sala</p>
        <div class="code">${codeTiles}</div>
      </aside>
      <div class="lobby-main">
        <div class="row-head">
          <h2>Na sala</h2><span id="pcount"></span>
          <div class="head-tools">
            <div class="seg" id="teamSeg" title="Jogar em times">
              ${[[0, 'Sem times'], [2, '2 times'], [3, '3 times']].map(([n, l]) => `<button class="chip" data-teams="${n}" aria-pressed="${state.teams.length === n}">${l}</button>`).join('')}
            </div>
            <button class="chip season-btn ${state.season.games ? '' : 'hidden'}" id="btnSeason">🏆 Campeonato da noite</button>
          </div>
        </div>
        <p class="team-hint ${state.teams.length ? '' : 'hidden'}">Clique num jogador para trocar de time.</p>
        <div class="players" id="players"></div>
        <div class="row-head"><h2>Escolha o jogo</h2></div>
        <div class="picker">
          ${catalog.games.map((g) => `
            <button class="pick ${g.id === meta.id ? 'on' : ''}" data-game="${esc(g.id)}" style="--g: var(--${esc(g.color)})">
              <span class="pick-emoji">${esc(g.emoji)}</span><span class="pick-name">${esc(g.name)}</span>
            </button>`).join('')}
        </div>
        <article class="hero" style="--g: var(--${esc(meta.color)})">
          <div class="hero-id">
            <span class="hero-emoji">${esc(meta.emoji)}</span>
            <h2>${esc(meta.name)}</h2>
            <p class="tag">${esc(meta.tagline)}</p>
          </div>
          <div class="hero-body">
            ${chipsOpts.map(optionGroup).join('')}
            <div class="opt-line">
              ${segOpts.map(optionGroup).join('')}
              <div class="start-row"><p id="startHint"></p><button class="btn btn-go" id="btnStart">Começar ▶</button></div>
            </div>
          </div>
        </article>
      </div>
    </section>`;

  screenEl.querySelectorAll('.chip').forEach((el) => {
    el.onclick = () => {
      const { key, value } = el.dataset;
      const opt = meta.options.find((o) => o.key === key);
      const typed = typeof opt.default === 'number' ? Number(value) : value;
      selection.options[meta.id] = { ...optionsFor(meta.id), [key]: typed };
      screenEl.querySelectorAll(`.chip[data-key="${key}"]`).forEach((c) => c.setAttribute('aria-pressed', String(c === el)));
      persist();
    };
  });
  screenEl.querySelectorAll('[data-game]').forEach((el) => {
    el.onclick = () => {
      if (el.dataset.game === selection.gameId) return;
      selection.gameId = el.dataset.game;
      persist();
      mountLobby();
      updateLobby();
    };
  });
  $('#btnStart').onclick = startGame;
  screenEl.querySelectorAll('[data-teams]').forEach((b) => {
    b.onclick = () => socket.emit('host:teams', { count: Number(b.dataset.teams) });
  });
  $('#btnSeason').onclick = openSeason;
  persist();
}

const TEAM_COLOR = (t) => (t == null ? null : `var(--${['A', 'B', 'C'][t]})`);

// Soma os pontos por time a partir do ranking do jogo (ou do campeonato).
function teamTotals(ranking) {
  if (!state.teams.length) return [];
  return state.teams.map((t, i) => {
    const members = ranking.filter((r) => ctx.player(r.id)?.team === i);
    return { ...t, index: i, score: members.reduce((n, r) => n + r.score, 0), members };
  }).sort((a, b) => b.score - a.score);
}

function teamBars(ranking) {
  const totals = teamTotals(ranking);
  if (!totals.length) return '';
  const max = Math.max(1, ...totals.map((t) => t.score));
  return `<div class="team-bars">${totals.map((t, i) => `
    <div class="team-bar ${i === 0 && t.score > 0 ? 'lead' : ''}" style="--t: var(--${t.color})">
      <span class="team-name">${esc(t.emoji)} ${esc(t.name)}</span>
      <span class="tbar"><i style="width:${(t.score / max) * 100}%"></i></span>
      <span class="team-score">${fmt(t.score)}</span>
      <span class="team-members">${t.members.map((m) => esc(m.avatar)).join('')}</span>
    </div>`).join('')}</div>`;
}

function openSeason() {
  const { ranking, games } = state.season;
  document.querySelector('.modal')?.remove();
  const modal = document.createElement('div');
  modal.className = 'modal';
  const champ = ranking[0];
  modal.innerHTML = `
    <div class="modal-box season-box">
      <div class="modal-head"><h2>🏆 Campeonato da noite</h2><button class="tool" data-close>Fechar ✕</button></div>
      <p class="muted">${games} ${games === 1 ? 'jogo' : 'jogos'} somados. Cada jogo que termina entra aqui.</p>
      ${champ ? `<div class="champ pop"><span class="avatar">${esc(champ.avatar)}</span><div><p class="eyebrow">Liderando a noite</p><h2>${esc(champ.name)}</h2><p class="muted">${fmt(champ.score)} pontos · ${champ.wins} ${champ.wins === 1 ? 'vitória' : 'vitórias'}</p></div></div>` : ''}
      ${teamBars(ranking)}
      <div class="rows">${ranking.map((r, i) => `
        <div class="rrow"><span class="rk">${i + 1}º</span><span class="avatar">${esc(r.avatar)}</span>
        <span class="nm"><span>${esc(r.name)}</span></span><span class="sc">${fmt(r.score)}</span><span class="gn">${'🏅'.repeat(Math.min(r.wins, 5))}</span><span></span></div>`).join('')}</div>
      <div class="final-actions">
        <button class="btn btn-go" id="btnCrown">Coroar o campeão 👑</button>
        <button class="btn btn-ghost" id="btnSeasonReset">Zerar campeonato</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('[data-close]')) modal.remove(); });
  modal.querySelector('#btnSeasonReset').onclick = () => { socket.emit('host:season:reset'); modal.remove(); };
  modal.querySelector('#btnCrown').onclick = () => {
    modal.remove();
    if (!champ) return;
    const crown = document.createElement('div');
    crown.className = 'crowning';
    crown.innerHTML = `<div class="pop"><div class="crown-emoji">👑</div><span class="avatar">${esc(champ.avatar)}</span><p class="eyebrow">Campeão da noite</p><h1>${esc(champ.name)}</h1><p class="lead-tv">${fmt(champ.score)} pontos em ${games} ${games === 1 ? 'jogo' : 'jogos'}</p></div>`;
    document.body.appendChild(crown);
    play('final');
    confetti();
    crown.onclick = () => crown.remove();
    setTimeout(() => crown.remove(), 12000);
  };
}

// Reação vinda de um celular: sobe flutuando na TV.
function floatReaction({ emoji, avatar, team }) {
  // Em rajadas de toques, mantém no máximo 40 emojis voando para a TV não travar.
  const flying = document.querySelectorAll('.reaction');
  if (flying.length >= 40) flying[0].remove();
  const el = document.createElement('div');
  el.className = 'reaction';
  el.style.left = `${8 + Math.random() * 84}%`;
  el.style.setProperty('--drift', `${Math.random() * 80 - 40}px`);
  if (team != null) el.style.setProperty('--t', TEAM_COLOR(team));
  el.innerHTML = `<span class="r-emoji">${esc(emoji)}</span><span class="r-who">${esc(avatar)}</span>`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function updateLobby() {
  const list = state.players;
  const meta = gameMeta(selection.gameId);
  $('#pcount').textContent = `${list.length}/${state.maxPlayers}`;
  const rings = ['var(--A)', 'var(--B)', 'var(--C)', 'var(--D)'];
  const cards = list.map((p, i) => `
    <div class="seat ${p.connected ? '' : 'off'} ${knownPlayers.has(p.id) ? '' : 'pop'} ${state.teams.length ? 'teamed' : ''}" data-seat="${esc(p.id)}" style="--ring:${TEAM_COLOR(p.team) || rings[i % 4]}">
      ${p.team != null && state.teams[p.team] ? `<span class="team-tag" style="--t: var(--${state.teams[p.team].color})">${esc(state.teams[p.team].emoji)}</span>` : ''}
      ${p.id === state.vipId ? '<span class="crown" title="Chefe da sala: pode começar pelo celular">👑</span>' : ''}
      <button class="kick" data-kick="${esc(p.id)}" title="Remover ${esc(p.name)}">✕</button>
      <span class="avatar">${esc(p.avatar)}</span>
      <span class="pname">${esc(p.name)}</span>
    </div>`);
  if (list.length < state.maxPlayers) {
    cards.push(`<div class="seat empty"><span class="avatar">+</span><span class="pname">${list.length ? 'tem lugar' : 'esperando…'}</span></div>`);
  }
  $('#players').innerHTML = cards.join('');
  $('#players').querySelectorAll('[data-kick]').forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); socket.emit('host:kick', { playerId: b.dataset.kick }); };
  });
  if (state.teams.length) {
    $('#players').querySelectorAll('[data-seat]').forEach((el) => {
      el.onclick = () => socket.emit('host:team', { playerId: el.dataset.seat });
    });
  }
  screenEl.querySelectorAll('[data-teams]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.teams) === state.teams.length)));
  $('.team-hint')?.classList.toggle('hidden', !state.teams.length);
  $('#btnSeason')?.classList.toggle('hidden', !state.season.games);
  if ($('#btnSeason')) $('#btnSeason').textContent = `🏆 Campeonato da noite (${state.season.games})`;
  knownPlayers = new Set(list.map((p) => p.id));
  const online = list.filter((p) => p.connected).length;
  const min = meta?.minPlayers ?? 1;
  $('#btnStart').disabled = online < min;
  $('#startHint').textContent = online < min
    ? (online === 0 ? 'Esperando o primeiro jogador entrar…' : `Esse jogo precisa de ${min} jogadores.`)
    : `${online} ${online === 1 ? 'pronto' : 'prontos'}. O 👑 também pode começar pelo celular.`;
}

function startGame() {
  unlockAudio();
  socket.emit('host:start', { gameId: selection.gameId, options: optionsFor(selection.gameId) }, (res) => {
    if (res?.error) toast(res.error);
  });
}

// ---------- Jogo ----------
function mountGame(g) {
  const shared = { intro: mountIntro, scoreboard: mountBoard, final: mountFinal };
  const custom = TV_GAMES[g.id]?.phases?.[g.phase];
  if (shared[g.phase]) shared[g.phase](g);
  else if (custom) screenEl.innerHTML = custom(g, ctx);
  TV_GAMES[g.id]?.after?.(g, ctx);
  lastTick = null;
  if (INPUT_PHASES.includes(g.phase)) play('question');
  if (g.phase === 'reveal') play('reveal');
  if (g.phase === 'go') play('good');
  if (g.phase === 'final') { play('final'); confetti(); }
  memeFor(g, ctx.player);
}

function mountIntro(g) {
  const isQuiz = g.id === 'quiz';
  screenEl.innerHTML = `
    <section class="intro">
      <div class="big-emoji">${esc(isQuiz ? g.themeEmoji : g.emoji)}</div>
      <p class="eyebrow">${esc(isQuiz ? g.name : `${g.total} rodadas`)}</p>
      <h1 class="rise">${esc(isQuiz ? g.themeLabel : g.name)}</h1>
      <p class="rise intro-rules">${esc(g.rules)}</p>
      <p class="rise">Olhem o celular! 📱</p>
    </section>`;
}

function mountBoard(g) {
  screenEl.innerHTML = `
    <section class="board">
      <p class="eyebrow">${esc(g.name)} · depois da rodada ${g.index + 1} de ${g.total}</p>
      <h1>Placar</h1>
      ${teamBars(g.ranking)}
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
  const pod = (p) => (p ? `
    <div class="pod p${p.rank} rise">
      <span class="avatar">${esc(p.avatar)}</span>
      <span class="pn">${esc(p.name)}</span>
      <span class="ps">${fmt(p.score)} pts${p.correct != null ? ` · ${p.correct} acertos` : ''}</span>
      <div class="block">${p.rank}º</div>
    </div>` : '<div></div>');
  screenEl.innerHTML = `
    <section class="final">
      <p class="eyebrow">Fim de jogo · ${esc(g.name)}${g.themeLabel ? ` · ${esc(g.themeLabel)}` : ''}</p>
      <h1>${(() => {
        const teams = teamTotals(r);
        if (teams.length && teams[0].score > 0) return `${esc(teams[0].emoji)} ${esc(teams[0].name)} venceu! 🏆`;
        return r[0] ? `${esc(r[0].name)} venceu! 🏆` : 'Fim de jogo';
      })()}</h1>
      ${teamBars(r)}
      <div class="podium">${pod(r[1])}${pod(r[0])}${pod(r[2])}</div>
      <div class="final-rest">${r.slice(3).map((p) => `<span>${p.rank}º ${esc(p.avatar)} ${esc(p.name)} · ${fmt(p.score)}</span>`).join('')}</div>
      <div class="final-actions">
        <button class="btn btn-go" id="btnAgain">Jogar de novo ↻</button>
        <button class="btn btn-ghost" id="btnLobby">Escolher outro jogo</button>
      </div>
    </section>`;
  $('#btnAgain').onclick = () => socket.emit('host:restart');
  $('#btnLobby').onclick = () => socket.emit('host:lobby');
}

// Cronômetro suave, sincronizado com o relógio do servidor.
function frame() {
  const g = state?.game;
  if (g?.deadline && INPUT_PHASES.includes(g.phase)) {
    const total = g.duration || 20000;
    const left = Math.max(0, g.deadline - clock.now());
    const bar = $('[data-timer-bar]');
    const num = $('[data-timer-num]');
    if (bar) {
      bar.style.transform = `scaleX(${left / total})`;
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
$('#btnMemes').onclick = () => openMemeManager(toast);
$('#btnMenu').onclick = () => socket.emit('host:lobby');
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea')) return;
  if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  if (e.key === 'ArrowRight' && state?.game) socket.emit('host:next');
  if (e.key === 'Enter' && state && !state.game) startGame();
});
document.addEventListener('pointerdown', unlockAudio, { once: true });
syncSoundBtn();
loadMemes(() => soundOn);
boot();
