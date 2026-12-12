// Telas de cada jogo na TV. Cada fase devolve HTML; `update` atualiza partes vivas sem remontar.
import { esc, fmt } from './shared.js';

const av = (p, cls = '') => (p ? `<span class="avatar ${cls}" title="${esc(p.name)}">${esc(p.avatar)}</span>` : '');

function head(g, left, right = '', timer = true) {
  return `
    <div class="q-top">
      <span class="q-count">${left}</span>
      <span class="q-theme">${right}</span>
      ${timer ? '<span class="timer-num" data-timer-num></span>' : ''}
    </div>
    ${timer ? '<div class="timebar"><i data-timer-bar></i></div>' : ''}`;
}
const roundOf = (g, word = 'Rodada') => `${word} ${g.index + 1} de ${g.total}`;

// Linha "Responderam 3/5" com os bonequinhos acendendo.
function progress(ctx, doneIds, label, badIds = []) {
  const el = document.getElementById('progress');
  if (!el) return;
  const done = new Set(doneIds || []);
  const bad = new Set(badIds);
  const list = ctx.players().filter((p) => p.connected || done.has(p.id) || bad.has(p.id));
  const count = doneIds === null ? bad.size : done.size;
  el.innerHTML = `<span class="label">${label} ${count}/${list.length}</span>` +
    list.map((p) => av(p, done.has(p.id) ? 'done' : bad.has(p.id) ? 'burned' : '')).join('');
}

// ---------- Quiz Relâmpago ----------
function quizScreen(g, ctx) {
  const reveal = g.phase === 'reveal';
  const votes = (letter) => g.reveal.results.filter((r) => r.letter === letter).map((r) => av(ctx.player(r.id), 'pop')).join('');
  let banner = '<div class="answered" id="progress"></div>';
  if (reveal) {
    const fast = g.reveal.fastestId && g.reveal.results.find((r) => r.id === g.reveal.fastestId);
    const p = fast && ctx.player(fast.id);
    const right = g.reveal.results.filter((r) => r.correct).length;
    banner = `
      <div class="reveal-banner rise">
        ${p ? `<span class="fast">⚡ Mais rápido: ${esc(p.avatar)} ${esc(p.name)} · +${fmt(fast.gain)}</span>` : ''}
        <span class="muted">${right === 0 ? 'Ninguém acertou essa! 😅' : `${right} de ${g.reveal.results.length} acertaram`}</span>
      </div>`;
  }
  return `
    <section class="q ${reveal ? 'is-reveal' : ''}">
      ${head(g, roundOf(g, 'Pergunta'), esc(g.questionTheme), !reveal)}
      <h1 class="q-text">${esc(g.question)}</h1>
      <div class="opts">
        ${g.options.map((o, i) => `
          <div class="opt ans ans-${o.letter} ${reveal && o.letter === g.reveal.correctLetter ? 'right' : ''} ${reveal ? '' : 'pop'}" style="animation-delay:${i * 0.07}s">
            <span class="opt-key"><span class="shape"></span>${o.letter}</span>
            <span class="opt-text">${esc(o.text)}</span>
            ${reveal ? `<span class="opt-votes">${votes(o.letter)}</span>` : ''}
            ${reveal && o.letter === g.reveal.correctLetter ? '<span class="tick">✓</span>' : ''}
          </div>`).join('')}
      </div>
      ${banner}
    </section>`;
}

// ---------- Quem é Mais Provável? ----------
const provavelTitle = (g) => `<h1 class="q-text">Quem é mais provável de <em class="hl">${esc(g.prompt)}</em>?</h1>`;

function provavelReveal(g, ctx) {
  const r = g.result;
  const max = Math.max(1, ...r.tally.map((t) => t.count));
  const winners = r.topIds.map((id) => ctx.player(id)).filter(Boolean);
  return `
    <section class="q">
      ${head(g, roundOf(g), 'Quem é Mais Provável?', false)}
      ${provavelTitle(g)}
      <div class="verdict-line rise">${winners.length ? `A família decidiu: ${winners.map((p) => `${esc(p.avatar)} <b>${esc(p.name)}</b>`).join(' e ')}!` : 'Ninguém votou 🤷'}</div>
      <div class="tally">
        ${r.tally.map((t, i) => {
          const p = ctx.player(t.id);
          return `
            <div class="tally-row rise ${r.topIds.includes(t.id) ? 'top' : ''}" style="animation-delay:${i * 0.06}s">
              ${av(p)}<span class="tn">${esc(p?.name)}</span>
              <span class="tbar"><i style="width:${(t.count / max) * 100}%"></i></span>
              <span class="tc">${t.count} ${t.count === 1 ? 'voto' : 'votos'}</span>
              <span class="tv">${t.voters.map((id) => av(ctx.player(id), 'mini')).join('')}</span>
            </div>`;
        }).join('')}
      </div>
    </section>`;
}

// ---------- Chute Certo ----------
// Anos (sem unidade) aparecem sem separador de milhar: 1969, não 1.969.
const num = (v, unit) => (unit ? fmt(v) : String(v));

function chuteReveal(g, ctx) {
  const unit = g.unit ? ` ${esc(g.unit)}` : '';
  return `
    <section class="q">
      ${head(g, roundOf(g, 'Pergunta'), 'Chute Certo', false)}
      <h1 class="q-text small">${esc(g.question)}</h1>
      <div class="big-answer pop">${num(g.answer, g.unit)}${unit}</div>
      <div class="tally">
        ${g.result.length ? g.result.map((r, i) => {
          const p = ctx.player(r.id);
          const diff = r.diff === 0 ? 'em cheio! 🎯' : `${r.value > g.answer ? '+' : '−'}${num(r.diff, g.unit)}`;
          return `
            <div class="tally-row rise ${r.place === 1 ? 'top' : ''}" style="animation-delay:${i * 0.06}s">
              <span class="tp">${r.place}º</span>${av(p)}<span class="tn">${esc(p?.name)}</span>
              <span class="tval">${num(r.value, g.unit)}${unit}</span><span class="tc">${diff}</span><span class="tg">+${fmt(r.gain)}</span>
            </div>`;
        }).join('') : '<p class="muted center-text">Ninguém chutou dessa vez.</p>'}
      </div>
    </section>`;
}

// ---------- Mentira Convincente ----------
const blank = (q) => esc(q).replace('___', '<span class="blank">_____</span>');

function mentiraReveal(g, ctx) {
  return `
    <section class="q">
      ${head(g, roundOf(g), 'Mentira Convincente', false)}
      <h1 class="q-text small">${blank(g.question)}</h1>
      <div class="lie-grid">
        ${g.result.map((o, i) => {
          const authors = o.authors.map((id) => ctx.player(id)).filter(Boolean);
          const who = o.truth ? '✓ VERDADE' : o.house ? 'mentira da casa 🏠' : `mentira de ${authors.map((p) => `${esc(p.avatar)} ${esc(p.name)}`).join(' e ')}`;
          return `
            <div class="lie-card rise ${o.truth ? 'truth' : ''}" style="animation-delay:${i * 0.25}s">
              <span class="lie-who">${who}</span>
              <span class="lie-text">${esc(o.text)}</span>
              <span class="lie-voters">${o.voters.map((id) => av(ctx.player(id), 'mini')).join('') || '<span class="muted">ninguém caiu</span>'}</span>
            </div>`;
        }).join('')}
      </div>
    </section>`;
}

// ---------- Rabisco Maluco ----------
const board = { strokes: [], ctx: null };
const WIDTH = { small: 7, big: 22 };

function paintSegment(s, from) {
  const c = board.ctx;
  if (!c || s.pts.length === 0) return;
  c.strokeStyle = s.c;
  c.fillStyle = s.c;
  c.lineWidth = WIDTH[s.w] || WIDTH.small;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const pts = s.pts.slice(Math.max(0, from - 1));
  if (pts.length === 1) {
    c.beginPath();
    c.arc(pts[0][0] * 1000, pts[0][1] * 1000, c.lineWidth / 2, 0, Math.PI * 2);
    c.fill();
    return;
  }
  c.beginPath();
  c.moveTo(pts[0][0] * 1000, pts[0][1] * 1000);
  for (const [x, y] of pts.slice(1)) c.lineTo(x * 1000, y * 1000);
  c.stroke();
}

function repaint() {
  if (!board.ctx) return;
  board.ctx.fillStyle = '#ffffff';
  board.ctx.fillRect(0, 0, 1000, 1000);
  for (const s of board.strokes) paintSegment(s, 0);
}

export const rabiscoLive = {
  stroke(data) {
    let s = board.strokes.find((x) => x.id === data.id);
    if (!s) {
      s = { id: data.id, c: data.c, w: data.w, pts: [] };
      board.strokes.push(s);
    }
    const from = s.pts.length;
    s.pts.push(...data.pts);
    paintSegment(s, from);
  },
  clear() {
    board.strokes = [];
    repaint();
  },
};

function rabiscoScreen(g, ctx) {
  const reveal = g.phase === 'reveal';
  const d = g.drawer;
  const guessed = (g.guessedIds || []).map((id) => ctx.player(id)).filter(Boolean);
  return `
    <section class="draw-screen">
      <div class="canvas-wrap"><canvas id="board" width="1000" height="1000" aria-label="Desenho"></canvas></div>
      <aside class="draw-side">
        ${head(g, roundOf(g, 'Desenho'), '', !reveal)}
        <div class="drawer-tag">${d ? `${esc(d.avatar)} <b>${esc(d.name)}</b> ${reveal ? 'desenhou' : 'está desenhando'}` : ''}</div>
        ${reveal
          ? `<p class="eyebrow">Era</p><div class="big-answer pop">${esc(g.word)}</div>
             <p class="muted">${guessed.length ? `Acertaram: ${guessed.map((p) => `${esc(p.avatar)} ${esc(p.name)}`).join(', ')}` : 'Ninguém acertou 😅'}</p>`
          : `<p class="eyebrow">Palavra</p><div class="hint">${esc(g.hint).split('').map((ch) => (ch === ' ' ? '<i class="gap"></i>' : `<span>${ch === '_' ? '' : esc(ch)}</span>`)).join('')}</div>
             <p class="muted">${g.letters} letras · digitem o palpite no celular</p>
             <div class="feed" id="feed"></div>`}
      </aside>
    </section>`;
}

function rabiscoAfter(g) {
  const canvas = document.getElementById('board');
  board.ctx = canvas?.getContext('2d') ?? null;
  board.strokes = JSON.parse(JSON.stringify(g.strokes || []));
  repaint();
}

function rabiscoUpdate(g, ctx) {
  // O estado completo também traz os traços: garante que nada se perdeu.
  if ((g.strokes || []).reduce((n, s) => n + s.pts.length, 0) !== board.strokes.reduce((n, s) => n + s.pts.length, 0)) {
    board.strokes = JSON.parse(JSON.stringify(g.strokes || []));
    repaint();
  }
  const feed = document.getElementById('feed');
  if (!feed) return;
  feed.innerHTML = (g.feed || []).slice().reverse().map((f) => {
    const p = ctx.player(f.id);
    return f.ok
      ? `<div class="feed-row ok">${esc(p?.avatar)} <b>${esc(p?.name)}</b> acertou! ✓</div>`
      : `<div class="feed-row">${esc(p?.avatar)} ${esc(p?.name)}: <i>"${esc(f.text)}"</i></div>`;
  }).join('');
}

// ---------- Reflexo ----------
function reflexoReveal(g, ctx) {
  const { list, early } = g.result;
  return `
    <section class="q">
      ${head(g, roundOf(g), 'Reflexo', false)}
      <div class="tally">
        ${list.map((t, i) => {
          const p = ctx.player(t.id);
          return `<div class="tally-row rise ${i === 0 ? 'top' : ''}" style="animation-delay:${i * 0.06}s">
            <span class="tp">${t.place}º</span>${av(p)}<span class="tn">${esc(p?.name)}</span>
            <span class="tval">${fmt(t.ms)} ms</span><span class="tg">+${fmt(t.gain)}</span></div>`;
        }).join('')}
        ${early.map((id) => `<div class="tally-row burned">${'🔥'}${av(ctx.player(id))}<span class="tn">${esc(ctx.player(id)?.name)}</span><span class="tc">queimou a largada</span></div>`).join('')}
        ${!list.length && !early.length ? '<p class="muted center-text">Ninguém tocou!</p>' : ''}
      </div>
    </section>`;
}

const reflexoLight = (go, g) => `
  <section class="light ${go ? 'go' : `wait c-${esc(g.color || 'red')}`}">
    ${go ? '' : `<p class="light-pace">${esc(roundOf(g))} · ritmo ${esc(g.pace || '')}</p>`}
    <div class="light-text">${go ? 'TOQUE!' : 'ESPERE…'}</div>
    ${go ? '' : '<p class="light-hint">Só vale no <b>VERDE</b> 🟢</p>'}
    <div class="answered light-progress" id="progress"></div>
  </section>`;


// ---------- Quem é Essa Foto? ----------
function fotoScreen(g, ctx) {
  const reveal = g.phase === 'reveal';
  const right = reveal ? g.result.filter((r) => r.correct) : [];
  return `
    <section class="photo-screen">
      <div class="photo-frame ${reveal ? 'revealed' : ''}"><img src="${esc(g.photo)}" alt=""></div>
      <aside class="draw-side">
        ${head(g, roundOf(g, 'Foto'), '', !reveal)}
        ${reveal
          ? `<p class="eyebrow">Era</p><div class="big-answer pop">${esc(g.who)}</div>
             <p class="lead-tv">${right.length ? `Acertaram: ${right.map((r) => `${esc(ctx.player(r.id)?.avatar)} ${esc(ctx.player(r.id)?.name)}`).join(', ')}` : 'Ninguém reconheceu! 🙈'}</p>`
          : `<h1 class="q-text small">Quem é?</h1>
             <div class="name-list">${g.options.map((n) => `<span>${esc(n)}</span>`).join('')}</div>
             <div class="answered" id="progress"></div>`}
      </aside>
    </section>`;
}

// ---------- Quem Disse Isso? ----------
function quemDisseScreen(g, ctx) {
  const reveal = g.phase === 'reveal';
  if (reveal && !g.result) {
    return `<section class="q">${head(g, roundOf(g, 'Pergunta'), 'Quem Disse Isso?', false)}<h1 class="q-text">${esc(g.prompt)}</h1><div class="verdict-line">Ninguém respondeu essa! 🦗</div></section>`;
  }
  const author = reveal ? ctx.player(g.result.author) : null;
  const right = reveal ? g.result.guesses.filter((x) => x.correct).map((x) => ctx.player(x.id)).filter(Boolean) : [];
  return `
    <section class="q">
      ${head(g, `Resposta ${g.step + 1} de ${g.steps}`, esc(g.prompt), !reveal)}
      <blockquote class="said pop">“${esc(g.answer)}”</blockquote>
      ${reveal
        ? `<div class="verdict-line rise">Quem disse foi ${esc(author?.avatar)} <b>${esc(author?.name)}</b>!</div>
           <p class="lead-tv">${right.length ? `Descobriram: ${right.map((p) => `${esc(p.avatar)} ${esc(p.name)}`).join(', ')}` : 'Enganou todo mundo! 😏'}</p>`
        : '<p class="lead-tv">Quem escreveu isso? Vote no celular!</p><div class="answered" id="progress"></div>'}
    </section>`;
}

// ---------- Quem é o Impostor? ----------
const impostorHead = (g, timer = true) => head(g, roundOf(g), `${esc(g.catEmoji)} Categoria: <b>${esc(g.cat)}</b>`, timer);

// Lista de pistas na ordem de fala: quem já falou, quem está pensando e quem ainda vai falar.
function clueList(g, ctx, highlightId = null) {
  const said = new Map(g.clues.map((c) => [c.id, c]));
  return g.order.map((id) => {
    const p = ctx.player(id);
    const c = said.get(id);
    const now = id === g.currentId;
    const text = c ? (c.text ? esc(c.text) : '⏰ passou') : now ? 'pensando…' : '·';
    const cls = [c ? (c.text ? 'done' : 'timeout') : '', now ? 'now' : '', id === highlightId ? 'imp' : ''].join(' ');
    return `<div class="clue ${cls}">${av(p)}<span class="cn">${esc(p?.name ?? '?')}</span><span class="ct">${text}</span></div>`;
  }).join('');
}

function impostorClue(g, ctx) {
  const p = ctx.player(g.currentId);
  return `
    <section class="q">
      ${impostorHead(g)}
      <h1 class="q-text small">Vez de ${esc(p?.avatar)} <em class="hl">${esc(p?.name)}</em> dar uma pista</h1>
      <p class="lead-tv">Uma palavra que lembre a palavra secreta, sem entregar demais. O impostor está ouvindo 🕵️</p>
      <div class="clue-list" id="clues">${clueList(g, ctx)}</div>
    </section>`;
}

function impostorVote(g, ctx) {
  return `
    <section class="q">
      ${impostorHead(g)}
      <h1 class="q-text small">Quem é o impostor? Vote no celular! 🕵️</h1>
      <div class="clue-list">${clueList(g, ctx)}</div>
      <div class="answered" id="progress"></div>
    </section>`;
}

function impostorLastChance(g, ctx) {
  const p = ctx.player(g.caughtId);
  return `
    <section class="q">
      ${impostorHead(g)}
      <div class="verdict-line rise">Pegamos! ${esc(p?.avatar)} <b>${esc(p?.name)}</b> era o impostor 😱</div>
      <h1 class="q-text small">Última chance: se adivinhar a palavra secreta, ainda leva +600!</h1>
      <div class="clue-list">${clueList(g, ctx, g.caughtId)}</div>
    </section>`;
}

function impostorReveal(g, ctx) {
  const r = g.result;
  const p = ctx.player(r.impostorId);
  const found = r.tally.find((t) => t.id === r.impostorId)?.voters.map((id) => ctx.player(id)).filter(Boolean) || [];
  const verdict = r.caught
    ? `Pegaram ${esc(p?.avatar)} <b>${esc(p?.name)}</b>! 🎯`
    : `${esc(p?.avatar)} <b>${esc(p?.name)}</b> era o impostor e escapou! 😈`;
  const guess = r.caught && r.guess != null
    ? `<p class="lead-tv">Chute do impostor: <b>${esc(r.guess)}</b> ${r.guessedRight ? '✅ acertou!' : '❌'}</p>`
    : '';
  return `
    <section class="q">
      ${impostorHead(g, false)}
      <p class="eyebrow">A palavra secreta era</p>
      <div class="big-answer pop">${esc(r.word)}</div>
      <div class="verdict-line rise">${verdict}</div>
      ${guess}
      <p class="lead-tv">${found.length ? `Votaram certo: ${found.map((x) => `${esc(x.avatar)} ${esc(x.name)}`).join(', ')}` : 'Ninguém desconfiou! 🙈'}</p>
      <div class="clue-list">${clueList(g, ctx, r.impostorId)}</div>
    </section>`;
}

// Registro: fases de cada jogo e atualização ao vivo.
export const TV_GAMES = {
  impostor: {
    phases: { clue: impostorClue, vote: impostorVote, lastchance: impostorLastChance, reveal: impostorReveal },
    update: (g, ctx) => {
      if (g.phase === 'vote') progress(ctx, g.votedIds, 'Votaram');
      if (g.phase === 'clue') {
        const el = document.getElementById('clues');
        if (el) el.innerHTML = clueList(g, ctx);
        const title = document.querySelector('.q-text.small');
        const p = ctx.player(g.currentId);
        if (title && p) title.innerHTML = `Vez de ${esc(p.avatar)} <em class="hl">${esc(p.name)}</em> dar uma pista`;
      }
    },
  },
  foto: {
    phases: { vote: fotoScreen, reveal: fotoScreen },
    update: (g, ctx) => g.phase === 'vote' && progress(ctx, g.answeredIds, 'Responderam'),
  },
  quemdisse: {
    phases: {
      write: (g) => `<section class="q">${head(g, roundOf(g, 'Pergunta'), 'Quem Disse Isso?')}<h1 class="q-text">${esc(g.prompt)}</h1><p class="lead-tv">Respondam no celular. Ninguém vai saber quem escreveu… por enquanto 🤫</p><div class="answered" id="progress"></div></section>`,
      guess: quemDisseScreen,
      reveal: quemDisseScreen,
    },
    update: (g, ctx) => {
      if (g.phase === 'write') progress(ctx, g.writtenIds, 'Responderam');
      if (g.phase === 'guess') progress(ctx, g.guessedIds, 'Votaram');
    },
  },
  quiz: {
    phases: { question: quizScreen, reveal: quizScreen },
    update: (g, ctx) => g.phase === 'question' && progress(ctx, g.answeredIds, 'Responderam'),
  },
  provavel: {
    phases: {
      vote: (g) => `<section class="q">${head(g, roundOf(g), 'Quem é Mais Provável?')}${provavelTitle(g)}<p class="lead-tv">Vote no celular! 👉</p><div class="answered" id="progress"></div></section>`,
      reveal: provavelReveal,
    },
    update: (g, ctx) => g.phase === 'vote' && progress(ctx, g.votedIds, 'Votaram'),
  },
  chute: {
    phases: {
      guess: (g) => `<section class="q">${head(g, roundOf(g, 'Pergunta'), 'Chute Certo')}<h1 class="q-text">${esc(g.question)}</h1>${g.unit ? `<p class="lead-tv">Resposta em <b>${esc(g.unit)}</b></p>` : ''}<p class="lead-tv">Digite seu chute no celular 🎯</p><div class="answered" id="progress"></div></section>`,
      reveal: chuteReveal,
    },
    update: (g, ctx) => g.phase === 'guess' && progress(ctx, g.answeredIds, 'Chutaram'),
  },
  mentira: {
    phases: {
      write: (g) => `<section class="q">${head(g, roundOf(g), 'Mentira Convincente')}<h1 class="q-text">${blank(g.question)}</h1><p class="lead-tv">Inventem no celular uma resposta <b>falsa</b> que pareça verdade 🤥</p><div class="answered" id="progress"></div></section>`,
      vote: (g) => `<section class="q">${head(g, roundOf(g), 'Qual é a verdade?')}<h1 class="q-text small">${blank(g.question)}</h1><div class="lie-grid">${g.options.map((t, i) => `<div class="lie-card pop" style="animation-delay:${i * 0.06}s"><span class="lie-text">${esc(t)}</span></div>`).join('')}</div><div class="answered" id="progress"></div></section>`,
      reveal: mentiraReveal,
    },
    update: (g, ctx) => {
      if (g.phase === 'write') progress(ctx, g.writtenIds, 'Inventaram');
      if (g.phase === 'vote') progress(ctx, g.votedIds, 'Votaram');
    },
  },
  rabisco: {
    phases: { draw: rabiscoScreen, reveal: rabiscoScreen },
    after: rabiscoAfter,
    update: (g, ctx) => rabiscoUpdate(g, ctx),
  },
  reflexo: {
    phases: { wait: (g) => reflexoLight(false, g), go: (g) => reflexoLight(true, g), reveal: reflexoReveal },
    update: (g, ctx) => {
      if (g.phase === 'wait') {
        const light = document.querySelector('.light');
        if (light) light.className = `light wait c-${g.color || 'red'}`;
        progress(ctx, null, '🔥 Queimaram', g.earlyIds);
      }
      if (g.phase === 'go') progress(ctx, g.tappedIds, 'Tocaram', g.earlyIds);
    },
  },
};
