import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDb } from './db.js';
import { createServer } from './app.js';
import { logger } from './logger.js';
import { initFirebase } from './services/push.js';

if (!process.env.JWT_SECRET) {
  logger.error('JWT_SECRET is not set.');
  process.exit(1);
}

initFirebase();

try {
  await connectDb();
} catch (err) {
  logger.error({ err }, 'MongoDB connection failed');
  process.exit(1);
}

const { server, io } = createServer();
const port = Number(process.env.PORT) || 8080;

server.listen(port, '0.0.0.0', () => {
  logger.info(`Chat server listening on 0.0.0.0:${port}`);
});

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down');
  const force = setTimeout(() => {
    logger.error('Forced exit after shutdown timeout');
    process.exit(1);
  }, 10000);
  force.unref?.();

  try {
    io.close();
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await mongoose.disconnect();
    logger.info('Shutdown complete');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Shutdown failed');
    process.exit(1);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => {
  logger.error({ err }, 'Unhandled rejection');
});
