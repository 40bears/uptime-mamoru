import { randomBytes } from 'node:crypto';
import { openDb } from './db.js';
import { createScheduler } from './scheduler.js';
import { createServer } from './server.js';

export function createApp({ dataDir, setupCode = randomBytes(6).toString('hex'), ...options }) {
  const db = openDb(dataDir);
  const scheduler = createScheduler(db, options);
  const server = createServer({ db, scheduler, setupCode });
  return {
    db,
    scheduler,
    server,
    setupCode,
    close() {
      scheduler.stop();
      server.closeAllConnections();
      server.close();
      db.close();
    },
  };
}
