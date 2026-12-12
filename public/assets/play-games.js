// Telas de cada jogo no celular. Cada fase monta a tela em `api.app` e liga os toques.
import { esc, fmt, sounds } from './shared.js';

const vibrate = (p) => navigator.vibrate?.(p);
const head = (g, label = 'Rodada') => `
  <div class="qhead"><span>${label} ${g.index + 1}/${g.total}</span><span class="secs" data-secs></span></div>
  <div class="timebar"><i data-bar></i></div>`;
const waitScreen = (title, sub, extra = '') => `<div class="center"><h1>${title}</h1>${extra}<p>${sub}</p></div>`;

function resultScreen(api, g, { good, emoji, title, lines = [] }) {
  if (good) { sounds.good(); vibrate([40, 60, 40]); } else { sounds.bad(); vibrate(200); }
  api.app.innerHTML = `
    <div class="center">
      <div class="verdict pop">${emoji}</div>
      <h1>${title}</h1>
      ${g.gain ? `<div class="gain rise">+${fmt(g.gain)}</div>` : ''}
      ${lines.join('')}
      <p class="score-line">${fmt(g.score)} pontos · ${g.rank}º lugar</p>
    </div>
    ${api.vipButtons([['vip:next', 'Próxima ⏭']])}`;
  api.bindVip();
}

// Formulário de texto/número que mostra o erro vindo do servidor sem perder o que foi digitado.
function textForm(api, { id, type, placeholder, inputmode = 'text', max = 40, button, send }) {
  const form = api.app.querySelector(`#${id}`);
  const input = form.querySelector('input');
  const err = form.querySelector('.err');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const value = input.value.trim();
    if (!value) return;
    form.querySelector('button').disabled = true;
    const res = await send(value);
    form.querySelector('button').disabled = false;
    if (res?.error) {
      err.textContent = res.error;
      vibrate(120);
    }
  };
  input.focus({ preventScroll: true });
  return { input, err, type, placeholder, inputmode, max, button };
}
const formHtml = (id, { placeholder, inputmode = 'text', max = 40, button = 'Enviar' }) => `
  <form class="answer-form" id="${id}" autocomplete="off">
    <input class="big-input" maxlength="${max}" inputmode="${inputmode}" enterkeyhint="send" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}">
    <button class="btn btn-go big" type="submit">${button}</button>
    <p class="err" role="alert"></p>
  </form>`;

// ---------- Quiz Relâmpago ----------
let quizPending = null;
const quiz = {
  subkey: (g) => (g.phase === 'question' && (g.myAnswer || quizPending?.index === g.index) ? 'sent' : ''),
  phases: {
    question(g, api) {
      const sent = g.myAnswer || (quizPending?.index === g.index ? quizPending.letter : null);
      if (sent) {
        const opt = g.options.find((o) => o.letter === sent);
        api.app.innerHTML = `${head(g, 'Pergunta')}
          <div class="center"><h1>Resposta enviada ✓</h1>
            <div class="sent-tile ans ans-${sent}"><span class="key">${sent}</span><span>${esc(opt?.text)}</span></div>
            <p>Agora espera a galera… 👀</p></div>`;
        return;
      }
      api.app.innerHTML = `${head(g, 'Pergunta')}
        <p class="qtext">${esc(g.question)}</p>
        <div class="answers">
          ${g.options.map((o, i) => `
            <button class="answer ans ans-${o.letter} rise" style="animation-delay:${i * 0.05}s" data-letter="${o.letter}" aria-label="Letra ${o.letter}: ${esc(o.text)}">
              <span class="key"><span class="shape"></span>${o.letter}</span>
              <span class="txt">${esc(o.text)}</span>
            </button>`).join('')}
        </div>`;
      api.app.querySelectorAll('[data-letter]').forEach((b) => {
        b.onclick = () => {
          if (quizPending?.index === g.index) return;
          quizPending = { index: g.index, letter: b.dataset.letter };
          vibrate(30);
          api.send('answer', { letter: b.dataset.letter });
          api.rerender();
        };
      });
    },
    reveal(g, api) {
      resultScreen(api, g, {
        good: g.correct,
        emoji: g.correct ? '🎉' : g.myAnswer ? '😬' : '⏰',
        title: g.correct ? 'Acertou!' : g.myAnswer ? 'Não foi dessa vez' : 'O tempo acabou',
        lines: [
          g.fastest ? '<p class="pill">⚡ Você foi o mais rápido!</p>' : '',
          g.streak >= 2 ? `<p class="pill">🔥 ${g.streak} seguidas</p>` : '',
          g.correct ? '' : `<p class="right-answer">Certa: ${esc(g.correctLetter)} · ${esc(g.correctText)}</p>`,
        ],
      });
    },
  },
};

// ---------- Quem é Mais Provável? ----------
const provavel = {
  subkey: (g) => (g.myVote ? 'voted' : ''),
  phases: {
    vote(g, api) {
      if (g.myVote) {
        const p = g.choices.find((c) => c.id === g.myVote);
        api.app.innerHTML = `${head(g)}${waitScreen('Voto enviado ✓', 'Espera a família votar… 🤫', `<div class="me-avatar small">${esc(p?.avatar)}</div><p class="lead">${esc(p?.name)}</p>`)}`;
        return;
      }
      api.app.innerHTML = `${head(g)}
        <p class="qtext">Quem é mais provável de <span class="hl">${esc(g.prompt)}</span>?</p>
        <div class="people">
          ${g.choices.map((c) => `<button class="person" data-target="${esc(c.id)}"><span class="avatar">${esc(c.avatar)}</span><span>${esc(c.name)}</span></button>`).join('')}
        </div>`;
      api.app.querySelectorAll('[data-target]').forEach((b) => {
        b.onclick = () => { vibrate(30); api.send('vote', { target: b.dataset.target }); };
      });
    },
    reveal(g, api) {
      const names = (g.top || []).map((p) => `${esc(p.avatar)} ${esc(p.name)}`).join(' e ');
      resultScreen(api, g, {
        good: g.matched,
        emoji: g.matched ? '🤝' : '🙃',
        title: g.matched ? 'Votou com a maioria!' : 'A família discordou de você',
        lines: [
          names ? `<p class="right-answer">A família escolheu: ${names}</p>` : '',
          g.votesOnMe ? `<p class="pill">Você recebeu ${g.votesOnMe} ${g.votesOnMe === 1 ? 'voto' : 'votos'} 😅</p>` : '',
        ],
      });
    },
  },
};

// ---------- Chute Certo ----------
const num = (v, unit) => (unit ? fmt(v) : String(v));
const chute = {
  subkey: (g) => (g.myGuess != null ? 'sent' : ''),
  phases: {
    guess(g, api) {
      const unit = g.unit ? ` ${esc(g.unit)}` : '';
      if (g.myGuess != null) {
        api.app.innerHTML = `${head(g, 'Pergunta')}${waitScreen('Chute enviado ✓', 'Espera os outros chutarem…', `<div class="rank-big">${num(g.myGuess, g.unit)}</div><p class="lead">${unit}</p>`)}`;
        return;
      }
      api.app.innerHTML = `${head(g, 'Pergunta')}
        <p class="qtext">${esc(g.question)}</p>
        ${g.unit ? `<p class="unit">Responda em <b>${esc(g.unit)}</b></p>` : ''}
        ${formHtml('guessForm', { placeholder: 'Seu chute', inputmode: 'decimal', max: 15, button: 'Chutar 🎯' })}`;
      textForm(api, { id: 'guessForm', send: (value) => api.send('guess', { value }) });
    },
    reveal(g, api) {
      const unit = g.unit ? ` ${esc(g.unit)}` : '';
      resultScreen(api, g, {
        good: g.place && g.place <= 3,
        emoji: g.exact ? '🎯' : g.place === 1 ? '🥇' : g.place ? '📏' : '⏰',
        title: g.exact ? 'EM CHEIO!' : g.place ? `Você ficou em ${g.place}º` : 'Você não chutou',
        lines: [
          `<p class="right-answer">Resposta: ${num(g.answer, g.unit)}${unit}</p>`,
          g.myGuess != null ? `<p class="pill">Seu chute: ${num(g.myGuess, g.unit)}${unit}</p>` : '',
        ],
      });
    },
  },
};

// ---------- Mentira Convincente ----------
const blank = (q) => esc(q).replace('___', '<span class="blank">______</span>');
const mentira = {
  subkey: (g) => (g.phase === 'write' && g.myLie ? 'sent' : g.phase === 'vote' && g.myPick ? 'sent' : ''),
  phases: {
    write(g, api) {
      if (g.myLie) {
        api.app.innerHTML = `${head(g)}${waitScreen('Mentira guardada 🤫', 'Espera os outros inventarem…', `<p class="right-answer">${esc(g.myLie)}</p>`)}`;
        return;
      }
      api.app.innerHTML = `${head(g)}
        <p class="qtext">${blank(g.question)}</p>
        <p class="unit">Invente uma resposta <b>falsa</b> que pareça verdade:</p>
        ${formHtml('lieForm', { placeholder: 'Sua mentira', button: 'Enviar mentira 🤥' })}`;
      textForm(api, { id: 'lieForm', send: (text) => api.send('lie', { text }) });
    },
    vote(g, api) {
      if (g.myPick) {
        api.app.innerHTML = `${head(g)}${waitScreen('Escolhido ✓', 'Será que você caiu numa mentira? 👀')}`;
        return;
      }
      api.app.innerHTML = `${head(g)}
        <p class="qtext">${blank(g.question)}</p>
        <p class="unit">Qual é a <b>verdade</b>? (a sua mentira não aparece aqui)</p>
        <div class="answers">
          ${g.choices.map((c, i) => `<button class="answer plain rise" style="animation-delay:${i * 0.05}s" data-key="${esc(c.key)}"><span class="txt">${esc(c.text)}</span></button>`).join('')}
        </div>`;
      api.app.querySelectorAll('[data-key]').forEach((b) => {
        b.onclick = () => { vibrate(30); api.send('pick', { key: b.dataset.key }); };
      });
    },
    reveal(g, api) {
      resultScreen(api, g, {
        good: g.foundTruth || g.fooled > 0,
        emoji: g.foundTruth ? '🕵️' : g.fooled ? '😈' : '🤡',
        title: g.foundTruth ? 'Achou a verdade!' : 'Caiu numa mentira!',
        lines: [
          `<p class="right-answer">Verdade: ${esc(g.truth)}</p>`,
          g.fooled ? `<p class="pill">Sua mentira enganou ${g.fooled} ${g.fooled === 1 ? 'pessoa' : 'pessoas'} 😈</p>` : '',
        ],
      });
    },
  },
};

// ---------- Rabisco Maluco ----------
function drawPad(api, g) {
  const canvas = api.app.querySelector('#pad');
  const c = canvas.getContext('2d');
  const W = { small: 7, big: 22 };
  let color = g.colors[0];
  let width = 'small';
  let current = null;
  let buffer = [];
  let timer = null;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, 1000, 1000);
  const flush = () => {
    if (current && buffer.length) api.send('stroke', { id: current, c: color, w: width, pts: buffer });
    buffer = [];
  };
  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  let last = null;
  canvas.onpointerdown = (e) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    current = Math.random().toString(36).slice(2, 12);
    last = point(e);
    buffer = [last];
    c.fillStyle = color;
    c.beginPath();
    c.arc(last[0] * 1000, last[1] * 1000, W[width] / 2, 0, Math.PI * 2);
    c.fill();
    timer = setInterval(flush, 50);
  };
  canvas.onpointermove = (e) => {
    if (!current) return;
    const p = point(e);
    c.strokeStyle = color;
    c.lineWidth = W[width];
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(last[0] * 1000, last[1] * 1000);
    c.lineTo(p[0] * 1000, p[1] * 1000);
    c.stroke();
    last = p;
    buffer.push(p);
  };
  const end = () => {
    if (!current) return;
    clearInterval(timer);
    flush();
    current = null;
  };
  canvas.onpointerup = end;
  canvas.onpointercancel = end;
  api.app.querySelectorAll('[data-color]').forEach((b) => {
    b.onclick = () => {
      color = b.dataset.color;
      api.app.querySelectorAll('[data-color]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    };
  });
  api.app.querySelector('#btnSize').onclick = (e) => {
    width = width === 'small' ? 'big' : 'small';
    e.currentTarget.textContent = width === 'small' ? '✏️ Fino' : '🖍️ Grosso';
  };
  api.app.querySelector('#btnClear').onclick = () => {
    c.fillStyle = '#fff';
    c.fillRect(0, 0, 1000, 1000);
    api.send('clear', {});
  };
}

const rabisco = {
  subkey: (g) => (g.isDrawer ? 'drawer' : g.guessed ? 'guessed' : 'guesser'),
  bodyClass: (g) => (g.phase === 'draw' && g.isDrawer ? 'drawing' : ''),
  phases: {
    draw(g, api) {
      if (g.isDrawer) {
        api.app.innerHTML = `${head(g, 'Desenho')}
          <p class="draw-word">Desenhe: <b>${esc(g.word)}</b></p>
          <canvas id="pad" width="1000" height="1000" aria-label="Área de desenho"></canvas>
          <div class="tools-row">
            ${g.colors.map((col, i) => `<button class="swatch" data-color="${col}" style="background:${col}" aria-label="Cor" aria-pressed="${i === 0}"></button>`).join('')}
          </div>
          <div class="vip-row"><button class="btn btn-ghost" id="btnSize">✏️ Fino</button><button class="btn btn-ghost" id="btnClear">🗑️ Limpar</button></div>
          <p class="unit">Sem escrever letras, hein! 😉</p>`;
        drawPad(api, g);
        return;
      }
      if (g.guessed) {
        api.app.innerHTML = `${head(g, 'Desenho')}${waitScreen('Acertou! 🎉', 'Agora torce pelos outros 😄', `<div class="gain">+${fmt(g.gain)}</div>`)}`;
        sounds.good();
        vibrate([40, 60, 40]);
        return;
      }
      api.app.innerHTML = `${head(g, 'Desenho')}
        <div class="center compact">
          <p class="lead">${esc(g.drawerAvatar)} ${esc(g.drawerName)} está desenhando.<br>Olhe a TV! 📺</p>
          <div class="hint-phone">${esc(g.hint).replace(/_/g, '＿')}</div>
        </div>
        ${formHtml('guessForm', { placeholder: 'O que é o desenho?', max: 30, button: 'Chutar 💡' })}`;
      const form = textForm(api, {
        id: 'guessForm',
        send: async (text) => {
          const res = await api.send('guess', { text });
          if (res?.ok && !res.correct) {
            form.err.textContent = `"${text}" não é… tenta de novo!`;
            form.input.value = '';
            vibrate(80);
          }
          return res;
        },
      });
    },
    reveal(g, api) {
      resultScreen(api, g, {
        good: g.isDrawer ? g.gain > 0 : g.guessed,
        emoji: g.isDrawer ? '🎨' : g.guessed ? '🎉' : '🤔',
        title: g.isDrawer ? (g.gain ? 'Mandou bem no desenho!' : 'Ninguém entendeu 😅') : g.guessed ? 'Acertou!' : 'Não deu dessa vez',
        lines: [`<p class="right-answer">Era: ${esc(g.word)}</p>`],
      });
    },
  },
};

// ---------- Reflexo ----------
const reflexo = {
  subkey: (g) => (g.early ? 'early' : g.tapped ? 'tapped' : ''),
  bodyClass: (g) => (g.phase === 'wait' ? `wait c-${g.color || 'red'}` : g.phase === 'go' ? 'go' : ''),
  phases: {
    wait(g, api) { reflexoPad(g, api, false); },
    go(g, api) { reflexoPad(g, api, true); },
    reveal(g, api) {
      resultScreen(api, g, {
        good: Boolean(g.place),
        emoji: g.early ? '🔥' : g.place === 1 ? '⚡' : g.place ? '👍' : '😴',
        title: g.early ? 'Queimou a largada!' : g.place ? `${g.place}º mais rápido` : 'Não tocou',
        lines: [g.ms != null ? `<p class="pill">${fmt(g.ms)} ms</p>` : ''],
      });
    },
  },
};

function reflexoPad(g, api, go) {
  if (g.early) {
    api.app.innerHTML = waitScreen('🔥 Queimou!', 'Você tocou antes de ficar verde. Espere a próxima rodada.');
    return;
  }
  if (g.tapped) {
    api.app.innerHTML = waitScreen('Tocou! ⚡', 'Veja o resultado na TV', `<div class="rank-big">${fmt(g.ms)}<small> ms</small></div>`);
    return;
  }
  api.app.innerHTML = `<button class="tap-pad" id="tapPad">${go ? 'TOQUE!' : 'ESPERE…'}<small>${go ? '' : 'só vale no VERDE 🟢 — as outras cores são pegadinha!'}</small></button>`;
  api.app.querySelector('#tapPad').onpointerdown = (e) => {
    e.preventDefault();
    vibrate(go ? 40 : 300);
    api.send('tap', {});
  };
  if (go) vibrate(60);
}


// ---------- Quem é Essa Foto? ----------
const foto = {
  subkey: (g) => (g.myPick ? 'sent' : ''),
  phases: {
    vote(g, api) {
      if (g.myPick) {
        api.app.innerHTML = `${head(g, 'Foto')}${waitScreen('Resposta enviada ✓', 'Será que acertou? Olhe a TV 👀', `<p class="right-answer">${esc(g.myPick)}</p>`)}`;
        return;
      }
      api.app.innerHTML = `${head(g, 'Foto')}
        <p class="qtext">Quem é na foto da TV? 📸</p>
        <div class="answers">
          ${g.choices.map((n, i) => `<button class="answer plain rise" style="animation-delay:${i * 0.05}s" data-name="${esc(n)}"><span class="txt">${esc(n)}</span></button>`).join('')}
        </div>`;
      api.app.querySelectorAll('[data-name]').forEach((b) => {
        b.onclick = () => { vibrate(30); api.send('pick', { name: b.dataset.name }); };
      });
    },
    reveal(g, api) {
      resultScreen(api, g, {
        good: g.correct,
        emoji: g.correct ? '📸' : g.myPick ? '🙈' : '⏰',
        title: g.correct ? 'Reconheceu!' : g.myPick ? 'Não era…' : 'O tempo acabou',
        lines: [`<p class="right-answer">Era: ${esc(g.who)}</p>`],
      });
    },
  },
};

// ---------- Quem Disse Isso? ----------
const quemdisse = {
  subkey: (g) => `${g.step ?? ''}:${g.phase === 'write' && g.myAnswer ? 'sent' : ''}${g.phase === 'guess' && g.myGuess ? 'voted' : ''}`,
  phases: {
    write(g, api) {
      if (g.myAnswer) {
        api.app.innerHTML = `${head(g, 'Pergunta')}${waitScreen('Resposta guardada 🤫', 'Ninguém vai saber que foi você… será?', `<p class="right-answer">${esc(g.myAnswer)}</p>`)}`;
        return;
      }
      api.app.innerHTML = `${head(g, 'Pergunta')}
        <p class="qtext">${esc(g.prompt)}</p>
        <p class="unit">Responda com sinceridade (ou não 😏). Depois a família tenta adivinhar quem escreveu.</p>
        ${formHtml('saidForm', { placeholder: 'Sua resposta', max: 60, button: 'Enviar 🗣️' })}`;
      textForm(api, { id: 'saidForm', send: (text) => api.send('answer', { text }) });
    },
    guess(g, api) {
      const quote = `<blockquote class="said-phone">“${esc(g.answer)}”</blockquote>`;
      if (g.isMine) {
        api.app.innerHTML = `${head(g, `Resposta ${g.step + 1}/${g.steps} ·`)}${quote}${waitScreen('Essa é a sua! 😐', 'Faça cara de paisagem enquanto a família vota…')}`;
        return;
      }
      if (g.myGuess) {
        const p = g.choices.find((c) => c.id === g.myGuess);
        api.app.innerHTML = `${head(g, `Resposta ${g.step + 1}/${g.steps} ·`)}${quote}${waitScreen('Voto enviado ✓', `Você acha que foi ${esc(p?.avatar)} ${esc(p?.name)}`)}`;
        return;
      }
      api.app.innerHTML = `${head(g, `Resposta ${g.step + 1}/${g.steps} ·`)}
        ${quote}
        <p class="unit">Quem escreveu isso?</p>
        <div class="people">
          ${g.choices.map((c) => `<button class="person" data-target="${esc(c.id)}"><span class="avatar">${esc(c.avatar)}</span><span>${esc(c.name)}</span></button>`).join('')}
        </div>`;
      api.app.querySelectorAll('[data-target]').forEach((b) => {
        b.onclick = () => { vibrate(30); api.send('guess', { target: b.dataset.target }); };
      });
    },
    reveal(g, api) {
      if (!g.answer) {
        resultScreen(api, g, { good: false, emoji: '🦗', title: 'Ninguém respondeu essa!' });
        return;
      }
      const who = g.author ? `${esc(g.author.avatar)} ${esc(g.author.name)}` : '?';
      if (g.isMine) {
        resultScreen(api, g, {
          good: g.fooled > 0,
          emoji: g.fooled ? '😏' : '🫣',
          title: g.fooled ? `Enganou ${g.fooled} ${g.fooled === 1 ? 'pessoa' : 'pessoas'}!` : 'Te descobriram!',
          lines: [`<p class="pill">“${esc(g.answer)}”</p>`],
        });
        return;
      }
      resultScreen(api, g, {
        good: g.correct,
        emoji: g.correct ? '🕵️' : '🤔',
        title: g.correct ? 'Descobriu!' : 'Errou o autor',
        lines: [`<p class="right-answer">Foi ${who}</p>`],
      });
    },
  },
};

// ---------- Quem é o Impostor? ----------
const secretCard = (g) => (g.isImpostor
  ? `<div class="secret-card imp"><span class="sc-label">🕵️ Você é o IMPOSTOR!</span><b>${esc(g.catEmoji)} ${esc(g.cat)}</b><small>Você não sabe a palavra. Preste atenção nas pistas e finja que sabe 😏</small></div>`
  : `<div class="secret-card"><span class="sc-label">Palavra secreta · ${esc(g.catEmoji)} ${esc(g.cat)}</span><b>${esc(g.word)}</b><small>Não mostre para ninguém!</small></div>`);
const phoneClues = (g) => (g.clues.length
  ? `<ul class="clues-phone">${g.clues.map((c) => `<li><span>${esc(c.name)}</span><b>${c.text ? esc(c.text) : '⏰'}</b></li>`).join('')}</ul>`
  : '');

const impostor = {
  subkey: (g) => (g.phase === 'clue' ? `${g.clues.length}:${g.myTurn ? 'me' : ''}` : g.phase === 'vote' && g.myVote ? 'voted' : ''),
  phases: {
    clue(g, api) {
      if (g.myTurn) {
        vibrate([60, 40, 60]);
        api.app.innerHTML = `${head(g)}${secretCard(g)}
          <p class="qtext small">Sua vez! Dê <span class="hl">uma pista</span></p>
          ${formHtml('clueForm', { placeholder: 'Sua pista (1 palavra)', max: 24, button: 'Dar pista 🕵️' })}
          ${phoneClues(g)}`;
        textForm(api, { id: 'clueForm', send: (text) => api.send('clue', { text }) });
        return;
      }
      api.app.innerHTML = `${head(g)}${secretCard(g)}
        <p class="unit">Vez de <b>${esc(g.currentName ?? '…')}</b> dar a pista. Olhe a TV 📺</p>
        ${phoneClues(g)}`;
    },
    vote(g, api) {
      if (g.myVote) {
        const p = g.choices.find((c) => c.id === g.myVote);
        api.app.innerHTML = `${head(g)}${waitScreen('Voto enviado ✓', 'Espera a família votar… 🤫', `<div class="me-avatar small">${esc(p?.avatar)}</div><p class="lead">${esc(p?.name)}</p>`)}`;
        return;
      }
      api.app.innerHTML = `${head(g)}
        <p class="qtext">${g.isImpostor ? 'Disfarce! Vote em alguém 😇' : 'Quem é o <span class="hl">impostor</span>?'}</p>
        ${phoneClues(g)}
        <div class="people">
          ${g.choices.map((c) => `<button class="person" data-target="${esc(c.id)}"><span class="avatar">${esc(c.avatar)}</span><span>${esc(c.name)}</span></button>`).join('')}
        </div>`;
      api.app.querySelectorAll('[data-target]').forEach((b) => {
        b.onclick = () => { vibrate(30); api.send('vote', { target: b.dataset.target }); };
      });
    },
    lastchance(g, api) {
      if (g.isImpostor) {
        vibrate(200);
        api.app.innerHTML = `${head(g)}
          <div class="center"><div class="verdict pop">🫣</div><h1>Te pegaram!</h1>
          <p>Última chance: adivinhe a palavra secreta (${esc(g.catEmoji)} ${esc(g.cat)}) e ganhe +600</p></div>
          ${formHtml('guessForm', { placeholder: 'Qual era a palavra?', max: 30, button: 'Chutar 🎯' })}
          ${phoneClues(g)}`;
        textForm(api, { id: 'guessForm', send: (text) => api.send('guess', { text }) });
        return;
      }
      api.app.innerHTML = `${head(g)}${waitScreen('Pegamos! 🎯', `${esc(g.impostor?.avatar)} ${esc(g.impostor?.name)} está tentando adivinhar a palavra…`)}`;
    },
    reveal(g, api) {
      const who = g.impostor ? `${esc(g.impostor.avatar)} ${esc(g.impostor.name)}` : '?';
      const word = `<p class="right-answer">Palavra: ${esc(g.word)}</p>`;
      if (g.isImpostor) {
        resultScreen(api, g, {
          good: !g.caught || g.guessedRight,
          emoji: !g.caught ? '😈' : g.guessedRight ? '😅' : '🫣',
          title: !g.caught ? 'Escapou! Ninguém te pegou' : g.guessedRight ? 'Pego, mas acertou a palavra!' : 'Te pegaram!',
          lines: [word],
        });
        return;
      }
      resultScreen(api, g, {
        good: g.foundIt,
        emoji: g.foundIt ? '🕵️' : '🙃',
        title: g.foundIt ? 'Achou o impostor!' : 'Não era esse…',
        lines: [`<p class="right-answer">O impostor era ${who}</p>`, g.caught ? '' : '<p class="pill">O impostor escapou 😈</p>'],
      });
    },
  },
};

export const PHONE_GAMES = { quiz, provavel, chute, mentira, rabisco, reflexo, foto, quemdisse, impostor };
