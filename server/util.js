import crypto from 'node:crypto';

export const randomInt = (max) => crypto.randomInt(max);

export function shuffle(list, rnd = randomInt) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Embaralha garantindo ordem diferente da anterior e da ordem "natural",
// para ninguém conseguir decorar onde fica cada letra no celular.
export function shuffleDifferent(list, previous, rnd = randomInt) {
  if (list.length < 3) return shuffle(list, rnd);
  const natural = list.join();
  const prev = previous ? previous.join() : null;
  let candidate = shuffle(list, rnd);
  for (let tries = 0; tries < 20; tries++) {
    const key = candidate.join();
    if (key !== prev && key !== natural) return candidate;
    candidate = shuffle(list, rnd);
  }
  return candidate;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sem I e O para não confundir com 1 e 0
export function roomCode(length = 4, rnd = randomInt) {
  let code = '';
  for (let i = 0; i < length; i++) code += CODE_CHARS[rnd(CODE_CHARS.length)];
  return code;
}

export const newId = () => crypto.randomBytes(12).toString('base64url');

export function defaultSchedule(fn, ms) {
  const t = setTimeout(fn, ms);
  return () => clearTimeout(t);
}

export function cleanName(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
}

export const AVATARS = [
  '😎', '🤠', '👵', '👴', '🦊', '🐼', '🐸', '🦁', '🐯', '🐶', '🐱', '🐵',
  '🦄', '🐙', '🐢', '🦉', '🍕', '🌵', '🚀', '⚽', '🎸', '👑', '🌻', '🍩',
];
