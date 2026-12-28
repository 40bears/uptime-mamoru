#!/usr/bin/env node
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const HELP = `Usage: uptime-mamoru [options]

  --port <number>   Port to listen on (default 3300, or PORT)
  --host <address>  Address to listen on (default 127.0.0.1, or HOST)
  --data <folder>   Where to keep data (default ~/.uptime-mamoru, or DATA_DIR)
  --help            Show this help
`;

// node:sqlite still prints an experimental warning on Node 22.
const emit = process.emitWarning;
process.emitWarning = (warning, ...rest) => {
  if (!String(warning).includes('SQLite')) emit.call(process, warning, ...rest);
};

const { values } = parseArgs({
  options: {
    port: { type: 'string' },
    host: { type: 'string' },
    data: { type: 'string' },
    help: { type: 'boolean' },
  },
});

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

const port = Number(values.port ?? process.env.PORT ?? 3300);
const host = values.host ?? process.env.HOST ?? '127.0.0.1';
const dataDir = values.data ?? process.env.DATA_DIR ?? join(homedir(), '.uptime-mamoru');

const { createApp } = await import('../src/app.js');
const { hasPassword } = await import('../src/auth.js');
const app = createApp({ dataDir });

app.server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Try --port ${port + 1}.` : error.message);
  process.exit(1);
});

app.server.listen(port, host, () => {
  const address = `http://${host === '0.0.0.0' || host === '127.0.0.1' ? 'localhost' : host}:${app.server.address().port}`;
  console.log(`Uptime Mamoru is running at ${address}`);
  console.log(`Data is stored in ${dataDir}`);
  if (!hasPassword(app.db)) console.log(`\nFinish setup: ${address}/setup?code=${app.setupCode}`);
  app.scheduler.start();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { app.close(); process.exit(0); });
}
