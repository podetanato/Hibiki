import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createApiRouter } from './_router.js';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));

// Restore original /api/<subpath> when Vercel rewrites /api/(.*) -> /api/index?__path=$1
app.use((req: Request, _res: Response, next: NextFunction) => {
  try {
    const parsed = new URL(req.url || '/', 'http://localhost');
    const rewrittenPath = parsed.searchParams.get('__path');
    if (rewrittenPath !== null) {
      parsed.searchParams.delete('__path');
      const cleanPath = rewrittenPath.replace(/^\/+/, '');
      const qs = parsed.searchParams.toString();
      req.url = `/${cleanPath}${qs ? `?${qs}` : ''}`;
    }
  } catch {
    // Keep original req.url if malformed
  }
  next();
});

const apiRouter = createApiRouter();
// Mount on both /api and / so requests work whether Vercel preserves or strips the /api prefix
app.use('/api', apiRouter);
app.use('/', apiRouter);

app.use((req: Request, res: Response) => {
  res.status(404).json({
    error: 'API route not found',
    path: req.path,
  });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof Error ? err.message : 'Internal server error';
  if (!res.headersSent) {
    res.status(500).json({ error: message });
  }
});

export default app;
