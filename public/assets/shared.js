// Utilidades compartilhadas por TV e celular.
export const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');

export const ordinal = (n) => `${n}º`;

// Diferença entre o relógio do servidor e o deste aparelho.
export function makeClock() {
  let offset = 0;
  return {
    sync(serverNow) { if (serverNow) offset = serverNow - Date.now(); },
    now: () => Date.now() + offset,
  };
}

let audioCtx = null;
export function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { audioCtx = null; }
}

function tone(freq, start, dur, type = 'sine', vol = 0.15) {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime + start;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

export const sounds = {
  join: () => { tone(660, 0, 0.12, 'triangle'); tone(990, 0.09, 0.18, 'triangle'); },
  tick: () => tone(1200, 0, 0.05, 'square', 0.05),
  question: () => { tone(523, 0, 0.12, 'triangle'); tone(784, 0.1, 0.2, 'triangle'); },
  reveal: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.08, 0.25, 'triangle', 0.12)),
  final: () => [392, 523, 659, 784, 659, 1047].forEach((f, i) => tone(f, i * 0.13, 0.35, 'triangle', 0.14)),
  good: () => { tone(784, 0, 0.12, 'triangle'); tone(1175, 0.1, 0.25, 'triangle'); },
  bad: () => tone(196, 0, 0.35, 'sawtooth', 0.06),
  boing: () => { tone(220, 0, 0.12, 'square', 0.06); tone(330, 0.1, 0.12, 'square', 0.06); tone(165, 0.22, 0.3, 'triangle', 0.12); },
};
