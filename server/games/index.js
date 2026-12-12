import { QuizGame } from './quiz.js';
import { ProvavelGame } from './provavel.js';
import { ChuteGame } from './chute.js';
import { MentiraGame } from './mentira.js';
import { RabiscoGame } from './rabisco.js';
import { ReflexoGame } from './reflexo.js';
import { FotoGame } from './foto.js';
import { QuemDisseGame } from './quemdisse.js';
import { ImpostorGame } from './impostor.js';
import { THEMES } from '../data/questions.js';

const seg = (key, label, values, suffix = '', def) => ({
  key, label, type: 'seg', default: def,
  choices: values.map((v) => ({ value: v, label: `${v}${suffix}` })),
});

// Catálogo exibido na TV: cada opção vira um seletor no lobby.
export const CATALOG = [
  {
    id: 'quiz', name: 'Quiz Relâmpago', emoji: '⚡', color: 'B', minPlayers: 1,
    tagline: 'Pergunta na TV, resposta no celular. Quem acerta mais rápido leva mais pontos.',
    options: [
      { key: 'theme', label: 'Tema', type: 'chips', default: 'misturado', choices: Object.entries(THEMES).map(([value, t]) => ({ value, label: `${t.emoji} ${t.label}` })) },
      seg('rounds', 'Perguntas', [5, 10, 15], '', 10),
      seg('seconds', 'Tempo', [15, 20, 30], 's', 20),
    ],
  },
  {
    id: 'provavel', name: 'Quem é Mais Provável?', emoji: '👉', color: 'A', minPlayers: 2,
    tagline: 'Todo mundo vota em quem da família faria aquilo. Votou com a maioria, pontuou.',
    options: [seg('rounds', 'Rodadas', [5, 8, 12], '', 8), seg('seconds', 'Tempo', [15, 20, 30], 's', 20)],
  },
  {
    id: 'mentira', name: 'Mentira Convincente', emoji: '🤥', color: 'D', minPlayers: 2,
    tagline: 'Invente uma resposta falsa e engane a família. Depois ache a verdadeira.',
    options: [seg('rounds', 'Rodadas', [3, 5, 7], '', 5), seg('writeSeconds', 'Tempo p/ inventar', [45, 60, 90], 's', 60)],
  },
  {
    id: 'chute', name: 'Chute Certo', emoji: '🎯', color: 'C', minPlayers: 1,
    tagline: 'Perguntas de número. Não precisa saber: quem chegar mais perto vence.',
    options: [seg('rounds', 'Perguntas', [5, 8, 12], '', 8), seg('seconds', 'Tempo', [20, 30, 45], 's', 30)],
  },
  {
    id: 'rabisco', name: 'Rabisco Maluco', emoji: '✏️', color: 'A', minPlayers: 2,
    tagline: 'Um desenha no celular, a TV mostra ao vivo e a família adivinha.',
    options: [seg('laps', 'Desenhos por pessoa', [1, 2], '', 1), seg('seconds', 'Tempo', [60, 80, 100], 's', 80)],
  },
  {
    id: 'foto', name: 'Quem é Essa Foto?', emoji: '📸', color: 'B', minPlayers: 1,
    tagline: 'Fotos da família na TV. Quem reconhece primeiro leva mais pontos.',
    options: [seg('rounds', 'Fotos', [5, 8, 12], '', 8), seg('seconds', 'Tempo', [10, 15, 20], 's', 15)],
  },
  {
    id: 'quemdisse', name: 'Quem Disse Isso?', emoji: '🗣️', color: 'D', minPlayers: 3,
    tagline: 'Todos respondem uma pergunta pessoal. Depois: adivinhe quem escreveu cada resposta.',
    options: [seg('rounds', 'Perguntas', [2, 3, 4], '', 3), seg('writeSeconds', 'Tempo p/ responder', [45, 60, 90], 's', 60)],
  },
  {
    id: 'impostor', name: 'Quem é o Impostor?', emoji: '🕵️', color: 'A', minPlayers: 3,
    tagline: 'Todos sabem a palavra secreta, menos um. Deem pistas e descubram o impostor!',
    options: [seg('rounds', 'Rodadas', [3, 5, 7], '', 5), seg('seconds', 'Tempo por pista', [15, 20, 30], 's', 20)],
  },
  {
    id: 'reflexo', name: 'Reflexo', emoji: '🟢', color: 'C', minPlayers: 1,
    tagline: 'Toque assim que a tela ficar verde. Tocou antes? Queimou!',
    options: [seg('rounds', 'Rodadas', [5, 8, 10], '', 5)],
  },
];

export const GAME_FACTORIES = {
  quiz: QuizGame,
  provavel: ProvavelGame,
  mentira: MentiraGame,
  chute: ChuteGame,
  rabisco: RabiscoGame,
  reflexo: ReflexoGame,
  foto: FotoGame,
  quemdisse: QuemDisseGame,
  impostor: ImpostorGame,
};
