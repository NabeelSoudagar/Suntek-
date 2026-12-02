import express from 'express';
import helmet from 'helmet';
import { createClient } from '@supabase/supabase-js';
import { fileURLToPath } from 'node:url';
import { ApiError, createRouter } from './routes.js';

const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key, PORT = 3000 } = process.env;
function isPublicKey(value) {
  if (value?.startsWith('sb_publishable_')) return true;
  try {
    const payload = value?.split('.')[1];
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).role === 'anon';
  } catch {
    return false;
  }
}

const configured = Boolean(url && isPublicKey(key));
const app = express();
const dist = fileURLToPath(new URL('../dist/', import.meta.url));

app.use(helmet({
  strictTransportSecurity: process.env.NODE_ENV === 'production' ? undefined : false,
  contentSecurityPolicy: {
    directives: {
      connectSrc: ["'self'", ...(url ? [new URL(url).origin] : [])],
      upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
    },
  },
}));
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.json({ limit: '16kb' }));
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/api/config', (_req, res) => {
  if (!configured) throw new ApiError(503, 'Supabase is not configured.');
  res.json({ url, key });
});

app.use('/api', async (req, _res, next) => {
  const token = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') || '')?.[1];
  if (!token) throw new ApiError(401, 'Sign in to continue.');
  if (!configured) throw new ApiError(503, 'Supabase is not configured.');

  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: 'Bearer ' + token } },
  });
  const { data, error } = await db.auth.getUser(token);
  if (error?.status >= 500) throw new ApiError(503, 'Authentication is unavailable.');
  if (error || !data.user) throw new ApiError(401, 'Your session is invalid or expired.');
  req.db = db;
  req.userId = data.user.id;
  next();
}, createRouter(), (_req, _res) => {
  throw new ApiError(404, 'API route not found.');
});

app.use(express.static(dist));
app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: dist }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof ApiError) return res.status(error.status).json({ error: error.message });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  if (error.status === 413) return res.status(413).json({ error: 'Request is too large.' });
  if (error.status === 404) return res.status(404).json({ error: 'Page not found.' });
  console.error(req.method, req.path, error.code || error.name);
  res.status(500).json({ error: 'Something went wrong. Try again.' });
});

app.listen(PORT, () => console.log('Daymark listening on port ' + PORT));

