import http from 'http';
import compression from 'compression';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { HttpError } from './errors.js';
import { logger } from './logger.js';
import { authRouter } from './routes/auth.js';
import { conversationRouter } from './routes/conversation.js';
import { meRouter } from './routes/me.js';
import { mediaRouter } from './routes/media.js';
import { pairRouter } from './routes/pair.js';
import { sharedRouter } from './routes/shared.js';
import { attachSocket } from './sockets/chat.js';

const corsOrigin = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((value) => value.trim()).filter(Boolean)
  : true;

export function createServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
  app.use(compression());
  app.use(
    cors({
      origin: corsOrigin,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many attempts. Try again later.' },
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 240,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Slow down.' },
  });

  app.get('/health', async (_req, res) => {
    const mongo = mongoose.connection.readyState === 1 ? 'up' : 'down';
    const ok = mongo === 'up';
    res.status(ok ? 200 : 503).json({ ok, mongo });
  });

  app.use('/api/auth', authLimiter, authRouter);
  app.use('/api', apiLimiter);
  app.use('/api/me', meRouter);
  app.use('/api/pair', pairRouter);
  app.use('/api/conversation', conversationRouter);
  app.use('/api/media', mediaRouter);
  app.use('/api/shared', sharedRouter);

  app.use((err, _req, res, _next) => {
    const status = err instanceof HttpError ? err.status : 500;
    if (status >= 500) logger.error({ err }, 'Unhandled error');
    const message = status >= 500 && !(err instanceof HttpError) ? 'Server error.' : err.message;
    res.status(status || 500).json({ error: message || 'Server error.' });
  });

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: corsOrigin === true ? '*' : corsOrigin },
    pingInterval: 25000,
    pingTimeout: 60000,
    maxHttpBufferSize: 1e6,
  });
  attachSocket(io);
  return { app, server, io };
}
