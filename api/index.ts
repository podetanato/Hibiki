import express from 'express';
import { createApiRouter } from './_router';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));

const apiRouter = createApiRouter();
// Mount on both /api and / so requests work whether Vercel preserves or strips the /api prefix
app.use('/api', apiRouter);
app.use('/', apiRouter);

export default app;
