# Família em Jogo

Plataforma de jogos em família: a **TV** (notebook espelhado) mostra o jogo e cada pessoa joga pelo **próprio celular**.

- TV: `https://SEU-DOMINIO/tv` → "Abrir sala"
- Celular: `https://SEU-DOMINIO` (ou lendo o QR code da TV) → código + nome + bonequinho
- Guia para a família: `https://SEU-DOMINIO/guia`

## Jogos
- **Quiz Relâmpago** ⚡: pergunta na TV, alternativas no celular em **ordem embaralhada por pessoa e por rodada**. Acerto vale 500–1000 pts conforme a rapidez, +100 por acerto seguido (até +300). 8 temas, 5/10/15 perguntas, 15/20/30s.
- Em breve: Quem é Mais Provável?, Mentira Convincente, Rabisco Maluco, Chute Certo, Reflexo.

O primeiro a entrar vira **chefe da sala 👑** e pode começar/avançar pelo celular. TV: `F` tela cheia, `→` pular, `Enter` começar.

## Rodar
```bash
npm install
npm run dev          # http://localhost:3000/tv
npm test             # testes da lógica
URL=http://localhost:3000 node scripts/smoke.mjs   # simula TV + 3 celulares (precisa do devDependency socket.io-client)
```

## Deploy (Dokploy)
Build pelo `Dockerfile`, porta **3000**, healthcheck em `/health`. Estado das salas fica em memória: rode **1 réplica só**. WebSocket funciona direto pelo Traefik/Cloudflare.

## Estrutura
- `server/rooms.js`: salas, jogadores, reconexão, chefe da sala
- `server/games/quiz.js`: motor do quiz (fases, pontuação, embaralhamento); novos jogos seguem a mesma interface (`start/next/handle/hostView/playerView/playersChanged/destroy`) e entram em `server/games/index.js`
- `server/data/questions.js`: banco de perguntas por tema
- `public/`: `tv.html` e `play.html` (HTML/CSS/JS puro, sem build)
