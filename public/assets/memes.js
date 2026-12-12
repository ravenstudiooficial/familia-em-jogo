// Memes da família: aparecem de surpresa na TV nos momentos certos, com legenda.
import { esc, sounds } from './shared.js';

const KEY = 'fej:adminKey';
const COOLDOWN_MS = 18000;
let memes = [];
let uploadEnabled = false;
let bag = [];
let lastShown = 0;
let soundOn = () => true;

const GENERIC = [
  'Eu fingindo que sabia a resposta',
  'A família inteira depois dessa pergunta',
  'Quando o celular vibra e você nem leu a pergunta',
  'Calma, ainda dá pra virar o jogo',
  'Eu explicando por que a minha resposta também tava certa',
  'A cara de quem chutou e torceu',
  'Plantão: QI da família em queda livre',
  'Confiança 100%, conhecimento 0%',
  'Quando dizem que o próximo é fácil',
];
const pickOne = (list) => list[Math.floor(Math.random() * list.length)];

export async function loadMemes(isSoundOn) {
  if (isSoundOn) soundOn = isSoundOn;
  try {
    const res = await fetch('/api/memes').then((r) => r.json());
    memes = res.memes || [];
    uploadEnabled = Boolean(res.uploadEnabled);
    bag = [];
  } catch { memes = []; }
  return memes;
}

const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// Se a legenda fala de alguém que está marcado numa foto, usa a foto dessa pessoa.
// Senão sorteia sem repetir até passar por todas.
function nextMeme(who) {
  const mine = who ? memes.filter((m) => m.who && norm(m.who) === norm(who)) : [];
  if (mine.length) return mine[Math.floor(Math.random() * mine.length)].url;
  if (!bag.length) bag = [...memes].sort(() => Math.random() - 0.5);
  return bag.pop().url;
}

export function showMeme(caption, { force = false, delay = 1300, who = null } = {}) {
  if (!memes.length) return;
  const now = Date.now();
  if (!force && now - lastShown < COOLDOWN_MS) return;
  lastShown = now;
  const src = nextMeme(who);
  setTimeout(() => {
    document.querySelector('.meme')?.remove();
    const el = document.createElement('div');
    el.className = 'meme';
    el.style.setProperty('--tilt', `${(Math.random() * 10 - 5).toFixed(1)}deg`);
    el.innerHTML = `<figure><img src="${esc(src)}" alt=""><figcaption>${esc(caption || pickOne(GENERIC))}</figcaption></figure>`;
    document.body.appendChild(el);
    if (soundOn()) sounds.boing();
    setTimeout(() => el.classList.add('out'), 4200);
    setTimeout(() => el.remove(), 4800);
  }, delay);
}

// Decide se a fase atual merece um meme e com qual legenda.
export function memeFor(g, player) {
  if (!memes.length || !g) return;
  const name = (id) => player(id)?.name || 'Alguém';
  const chance = (p) => Math.random() < p;
  const ranking = g.ranking || [];
  const last = ranking.length > 1 ? ranking[ranking.length - 1] : null;

  if (g.phase === 'final') {
    if (last) showMeme(`Prêmio consolação: ${last.name} 🏅`, { force: true, delay: 2600, who: last.name });
    return;
  }
  if (g.phase === 'scoreboard') {
    if (last && chance(0.35)) showMeme(`${last.name} olhando o placar agora:`, { who: last.name });
    return;
  }
  if (g.phase !== 'reveal') return;

  if (g.id === 'quiz') {
    const right = g.reveal.results.filter((r) => r.correct).length;
    if (right === 0) showMeme('Ninguém acertou. A família toda:', { force: true });
    else if (chance(0.3)) showMeme();
  }
  if (g.id === 'provavel' && g.result?.topIds?.length && chance(0.5)) {
    showMeme(`${name(g.result.topIds[0])} descobrindo o que a família pensa:`, { who: name(g.result.topIds[0]) });
  }
  if (g.id === 'mentira') {
    const lie = (g.result || []).find((o) => !o.truth && !o.house && o.voters.length && o.authors.length);
    if (lie && chance(0.6)) showMeme(`${name(lie.voters[0])} caindo na mentira de ${name(lie.authors[0])}:`, { who: name(lie.voters[0]) });
    else if (chance(0.25)) showMeme();
  }
  if (g.id === 'chute' && g.result?.length > 1 && chance(0.5)) {
    const worst = g.result[g.result.length - 1];
    showMeme(`${name(worst.id)} chutando ${worst.value}${g.unit ? ` ${g.unit}` : ''} com toda a confiança:`, { who: name(worst.id) });
  }
  if (g.id === 'rabisco') {
    if (!g.guessedIds?.length) showMeme(`Todo mundo tentando entender o desenho de ${g.drawer?.name || 'alguém'}:`, { force: true, who: g.drawer?.name });
    else if (chance(0.3)) showMeme();
  }
  if (g.id === 'quemdisse' && g.result && !g.result.guesses.some((x) => x.correct) && g.result.guesses.length && chance(0.6)) {
    showMeme(`${name(g.result.author)} depois de enganar a família inteira:`, { who: name(g.result.author) });
  }
  if (g.id === 'impostor' && g.result) {
    const imp = name(g.result.impostorId);
    if (!g.result.caught) showMeme(`${imp} enganando a família inteira:`, { force: true, who: imp });
    else if (chance(0.5)) showMeme(`${imp} quando percebeu que foi descoberto:`, { who: imp });
  }
  if (g.id === 'reflexo' && g.result?.early?.length) {
    showMeme(`${name(g.result.early[0])} queimando a largada:`, { force: true, who: name(g.result.early[0]) });
  }
}

// ---------- Gerenciar memes (TV, com senha de admin) ----------
async function shrink(file) {
  // Reduz para no máximo 1280px e regrava em JPEG: fica leve e sem metadados (GPS etc.).
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

export function openMemeManager(toast) {
  document.querySelector('.modal')?.remove();
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.innerHTML = `
    <div class="modal-box" role="dialog" aria-label="Memes da família">
      <div class="modal-head"><h2>😂 Memes da família</h2><button class="tool" data-close>Fechar ✕</button></div>
      <p class="muted">As fotos aparecem de surpresa na TV durante os jogos e no jogo <b>Quem é Essa Foto?</b>. Escreva <b>quem é</b> embaixo de cada uma: o meme da pessoa aparece quando a legenda falar dela. Ficam só no servidor, não no código.</p>
      <div class="modal-key ${localStorage.getItem(KEY) ? 'hidden' : ''}">
        <input type="password" id="memeKey" placeholder="Senha de admin" autocomplete="off">
        <button class="btn btn-go" id="memeKeyOk">Entrar</button>
      </div>
      <div class="modal-actions ${localStorage.getItem(KEY) ? '' : 'hidden'}">
        <label class="btn btn-go">+ Adicionar fotos<input type="file" id="memeFiles" accept="image/*" multiple hidden></label>
        <button class="btn btn-ghost" id="memeTest">Testar um meme</button>
        <span id="memeStatus" class="muted"></span>
      </div>
      <div class="meme-grid" id="memeGrid"></div>
    </div>`;
  document.body.appendChild(modal);
  const $ = (s) => modal.querySelector(s);
  const status = (t) => { $('#memeStatus').textContent = t; };
  const headers = () => ({ 'x-admin-key': localStorage.getItem(KEY) || '' });

  const renderGrid = () => {
    $('#memeGrid').innerHTML = memes.length
      ? memes.map((m) => `<div class="meme-card"><div class="meme-thumb"><img src="${esc(m.url)}" alt="" loading="lazy"><button data-del="${esc(m.url.split('/').pop())}" title="Apagar">✕</button></div><input class="who-input" data-who="${esc(m.url.split('/').pop())}" value="${esc(m.who)}" placeholder="Quem é?" maxlength="24"></div>`).join('')
      : '<p class="muted">Nenhum meme ainda.</p>';
    modal.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async () => {
        const res = await fetch(`/api/memes/${b.dataset.del}`, { method: 'DELETE', headers: headers() });
        if (res.status === 401) return toast('Senha de admin incorreta.');
        await loadMemes();
        renderGrid();
      };
    });
  };

  modal.addEventListener('change', async (e) => {
    const input = e.target.closest('[data-who]');
    if (!input) return;
    const res = await fetch(`/api/memes/${input.dataset.who}`, { method: 'PATCH', headers: { ...headers(), 'content-type': 'application/json' }, body: JSON.stringify({ who: input.value }) });
    if (res.status === 401) return toast('Entre com a senha de admin para marcar as fotos.');
    input.classList.add('saved');
    setTimeout(() => input.classList.remove('saved'), 1200);
    await loadMemes();
  });
  modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('[data-close]')) modal.remove(); });
  $('#memeKeyOk').onclick = async () => {
    const key = $('#memeKey').value.trim();
    const res = await fetch('/api/memes/check', { method: 'POST', headers: { 'x-admin-key': key } });
    if (res.status !== 204) return toast(uploadEnabled ? 'Senha incorreta.' : 'Upload desligado: falta configurar ADMIN_KEY no servidor.');
    localStorage.setItem(KEY, key);
    $('.modal-key').classList.add('hidden');
    $('.modal-actions').classList.remove('hidden');
  };
  $('#memeTest').onclick = () => { modal.remove(); showMeme(null, { force: true, delay: 200 }); };
  $('#memeFiles').onchange = async (e) => {
    const files = [...e.target.files];
    let ok = 0;
    for (const [i, file] of files.entries()) {
      status(`Enviando ${i + 1} de ${files.length}…`);
      try {
        const blob = await shrink(file);
        const res = await fetch('/api/memes', { method: 'POST', headers: { ...headers(), 'content-type': 'image/jpeg' }, body: blob });
        if (res.status === 401) {
          localStorage.removeItem(KEY);
          toast('Senha de admin incorreta.');
          break;
        }
        if (res.ok) ok++;
      } catch { /* segue para a próxima foto */ }
    }
    status(`${ok} ${ok === 1 ? 'foto enviada' : 'fotos enviadas'} ✓`);
    await loadMemes();
    renderGrid();
  };
  renderGrid();
}
