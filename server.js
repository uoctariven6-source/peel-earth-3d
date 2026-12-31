// Peel the Earth 3D — Express + ws real-time co-op server (bootstrap placeholder; full server lands in the next commit)
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0, etag: true }));
app.get('/api/health', (_req, res) => res.json({ ok: true, name: 'peel-earth-3d', version: '1.0.0', db: { connected: false, driver: 'booting' } }));
const PORT = Number(process.env.PORT) || 4190;
app.listen(PORT, () => console.log(`[peel-earth-3d] listening on ${PORT}`));
