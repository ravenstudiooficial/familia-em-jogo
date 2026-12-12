import { QuizGame } from './quiz.js';
import { THEMES } from '../data/questions.js';

// Catálogo exibido na TV. Os "soon" já aparecem como próximos jogos da plataforma.
export const CATALOG = [
  {
    id: 'quiz',
    name: 'Quiz Relâmpago',
    emoji: '⚡',
    tagline: 'Pergunta na TV, resposta no celular. Quem acerta mais rápido leva mais pontos.',
    status: 'ready',
    themes: Object.entries(THEMES).map(([id, t]) => ({ id, ...t })),
    rounds: [5, 10, 15],
    seconds: [15, 20, 30],
  },
  { id: 'provavel', name: 'Quem é Mais Provável?', emoji: '👉', tagline: 'Todo mundo vota em quem da família faria aquilo.', status: 'soon' },
  { id: 'mentira', name: 'Mentira Convincente', emoji: '🤥', tagline: 'Invente uma resposta falsa e engane os outros.', status: 'soon' },
  { id: 'rabisco', name: 'Rabisco Maluco', emoji: '✏️', tagline: 'Desenhe no celular, a família adivinha na TV.', status: 'soon' },
  { id: 'chute', name: 'Chute Certo', emoji: '🎯', tagline: 'Quem chegar mais perto do número vence.', status: 'soon' },
  { id: 'reflexo', name: 'Reflexo', emoji: '🟢', tagline: 'Toque assim que a TV ficar verde. Sem roubar!', status: 'soon' },
];

export const GAME_FACTORIES = { quiz: QuizGame };
