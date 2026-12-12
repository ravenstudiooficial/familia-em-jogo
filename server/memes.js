import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';

// Fotos da família (memes e jogo "Quem é Essa Foto?"). Ficam só no servidor (volume), nunca no repositório.
const TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const NAME_RE = /^[a-f0-9]{24}\.(jpg|png|webp)$/;
const MAX_MEMES = 200;
const META = 'meta.json';

const cleanWho = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);

export function createMemeStore(dir) {
  let meta = {};
  const ready = (async () => {
    await fs.mkdir(dir, { recursive: true }).catch((err) => console.error('Pasta de memes indisponível:', err.message));
    meta = JSON.parse(await fs.readFile(path.join(dir, META), 'utf8').catch(() => '{}'));
  })();
  const saveMeta = () => fs.writeFile(path.join(dir, META), JSON.stringify(meta)).catch(() => {});

  const files = async () => {
    await ready;
    const list = (await fs.readdir(dir).catch(() => [])).filter((f) => NAME_RE.test(f));
    const stats = await Promise.all(list.map(async (f) => ({ f, t: (await fs.stat(path.join(dir, f))).mtimeMs })));
    return stats.sort((a, b) => b.t - a.t).map(({ f }) => f);
  };

  return {
    dir,
    files,
    async list() {
      return (await files()).map((f) => ({ url: `/memes/${f}`, who: meta[f]?.who || '' }));
    },
    // Usado pelo jogo de fotos (síncrono para não travar a criação do jogo).
    labeledSync() {
      return Object.entries(meta).filter(([, m]) => m.who).map(([f, m]) => ({ url: `/memes/${f}`, who: m.who }));
    },
    async add(buffer, ext) {
      const name = crypto.randomBytes(12).toString('hex') + ext;
      await fs.writeFile(path.join(dir, name), buffer);
      meta[name] = { who: '' };
      await saveMeta();
      return name;
    },
    async label(name, who) {
      await ready;
      meta[name] = { ...meta[name], who: cleanWho(who) };
      await saveMeta();
    },
    async remove(name) {
      await fs.rm(path.join(dir, name), { force: true });
      delete meta[name];
      await saveMeta();
    },
  };
}

export function memesRouter({ store, adminKey }) {
  const router = express.Router();

  const authorized = (req) => {
    if (!adminKey) return false;
    const given = Buffer.from(String(req.get('x-admin-key') || ''));
    const expected = Buffer.from(adminKey);
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  };

  router.get('/api/memes', async (_req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.json({ memes: await store.list(), uploadEnabled: Boolean(adminKey) });
  });

  router.post('/api/memes/check', (req, res) => res.status(authorized(req) ? 204 : 401).end());

  router.post('/api/memes', express.raw({ type: Object.keys(TYPES), limit: '6mb' }), async (req, res) => {
    if (!authorized(req)) return res.status(401).json({ error: 'Senha de admin incorreta.' });
    const ext = TYPES[req.get('content-type')];
    if (!ext || !Buffer.isBuffer(req.body) || req.body.length < 100) return res.status(400).json({ error: 'Envie uma imagem JPG, PNG ou WEBP.' });
    if ((await store.files()).length >= MAX_MEMES) return res.status(400).json({ error: `Limite de ${MAX_MEMES} fotos.` });
    const name = await store.add(req.body, ext);
    res.status(201).json({ url: `/memes/${name}` });
  });

  router.patch('/api/memes/:name', express.json({ limit: '2kb' }), async (req, res) => {
    if (!authorized(req)) return res.status(401).json({ error: 'Senha de admin incorreta.' });
    if (!NAME_RE.test(req.params.name)) return res.status(400).end();
    await store.label(req.params.name, req.body?.who);
    res.status(204).end();
  });

  router.delete('/api/memes/:name', async (req, res) => {
    if (!authorized(req)) return res.status(401).json({ error: 'Senha de admin incorreta.' });
    if (!NAME_RE.test(req.params.name)) return res.status(400).end();
    await store.remove(req.params.name);
    res.status(204).end();
  });

  router.use('/memes', express.static(store.dir, { maxAge: '7d', immutable: true, index: false }));
  return router;
}
