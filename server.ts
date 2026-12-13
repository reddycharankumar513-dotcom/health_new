import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { serverEnv } from './server/config/env';
import { rateLimit } from './server/middleware/auth';
import { apiRouter } from './server/routes/api';

async function startServer() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  // Origin allowlist + baseline security headers (no wildcard CORS on authenticated APIs)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const hostOrigin = `${req.protocol}://${req.get('host')}`;
      const isAllowed =
        serverEnv.allowedOrigins.includes(origin) ||
        origin === hostOrigin ||
        origin.endsWith('.run.app') ||
        origin.endsWith('.googleusercontent.com');
      if (isAllowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Demo-Role,X-Guest-Session,X-Break-Glass');
      } else if (req.path.startsWith('/api/')) {
        return res.status(403).json({ error: 'Origin is not in the API allowlist.' });
      }
    }
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    return next();
  });

  app.use('/api/v1', rateLimit(360, 60_000), apiRouter);

  // Centralized error handler without leaking stack traces or PII
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[Server Error]', err.message.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+/g, '[redacted-email]'));
    res.status(500).json({ error: 'An internal server error occurred.' });
  });

  if (serverEnv.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(serverEnv.port, '0.0.0.0', () => {
    console.log(`Bharat HealthConnect running at http://localhost:${serverEnv.port}`);
  });
}

startServer();
