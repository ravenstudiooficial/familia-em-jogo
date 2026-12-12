import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';

// Fotos da família usadas como memes nos jogos. Ficam só no servidor (volume), nunca no repositório.
const TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const NAME_RE = /^[a-f0-9]{24}\.(jpg|png|webp)$/;
const MAX_MEMES = 200;

export function memesRouter({ dir, adminKey }) {
  const router = express.Router();
  const ready = fs.mkdir(dir, { recursive: true }).catch((err) => console.error('Pasta de memes indisponível:', err.message));

  const authorized = (req) => {
    if (!adminKey) return false;
    const given = Buffer.from(String(req.get('x-admin-key') || ''));
    const expected = Buffer.from(adminKey);
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  };

  const list = async () => {
    await ready;
    const files = (await fs.readdir(dir).catch(() => [])).filter((f) => NAME_RE.test(f));
    const stats = await Promise.all(files.map(async (f) => ({ f, t: (await fs.stat(path.join(dir, f))).mtimeMs })));
    return stats.sort((a, b) => b.t - a.t).map(({ f }) => f);
  };

  router.get('/api/memes', async (_req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.json({ memes: (await list()).map((f) => `/memes/${f}`), uploadEnabled: Boolean(adminKey) });
  });

  router.post('/api/memes/check', (req, res) => res.status(authorized(req) ? 204 : 401).end());

  router.post('/api/memes', express.raw({ type: Object.keys(TYPES), limit: '6mb' }), async (req, res) => {
    if (!authorized(req)) return res.status(401).json({ error: 'Senha de admin incorreta.' });
    const ext = TYPES[req.get('content-type')];
    if (!ext || !Buffer.isBuffer(req.body) || req.body.length < 100) return res.status(400).json({ error: 'Envie uma imagem JPG, PNG ou WEBP.' });
    if ((await list()).length >= MAX_MEMES) return res.status(400).json({ error: `Limite de ${MAX_MEMES} memes.` });
    const name = crypto.randomBytes(12).toString('hex') + ext;
    await fs.writeFile(path.join(dir, name), req.body);
    res.status(201).json({ url: `/memes/${name}` });
  });

  router.delete('/api/memes/:name', async (req, res) => {
    if (!authorized(req)) return res.status(401).json({ error: 'Senha de admin incorreta.' });
    if (!NAME_RE.test(req.params.name)) return res.status(400).end();
    await fs.rm(path.join(dir, req.params.name), { force: true });
    res.status(204).end();
  });

  router.use('/memes', express.static(dir, { maxAge: '7d', immutable: true, index: false }));
  return router;
}
