import { randomBytes } from 'node:crypto';

const hydrate = (row) => row && { ...row, config: JSON.parse(row.config), paused: Boolean(row.paused) };

export const listMonitors = (db) =>
  db.prepare('SELECT * FROM monitors ORDER BY name COLLATE NOCASE').all().map(hydrate);

export const getMonitor = (db, id) => hydrate(db.prepare('SELECT * FROM monitors WHERE id = ?').get(id));

export function createMonitor(db, m) {
  const token = m.type === 'push' ? randomBytes(18).toString('base64url') : null;
  const { lastInsertRowid } = db.prepare(
    'INSERT INTO monitors (name, type, config, interval, timeout, retries, push_token, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(m.name, m.type, JSON.stringify(m.config), m.interval, m.timeout, m.retries, token, Date.now());
  return getMonitor(db, Number(lastInsertRowid));
}

export function updateMonitor(db, id, m) {
  const current = getMonitor(db, id);
  const token = m.type === 'push' ? current.push_token ?? randomBytes(18).toString('base64url') : null;
  db.prepare(
    'UPDATE monitors SET name = ?, type = ?, config = ?, interval = ?, timeout = ?, retries = ?, push_token = ?, failures = 0, cert_days = NULL, cert_warned = NULL WHERE id = ?',
  ).run(m.name, m.type, JSON.stringify(m.config), m.interval, m.timeout, m.retries, token, id);
  return getMonitor(db, id);
}

export const deleteMonitor = (db, id) => db.prepare('DELETE FROM monitors WHERE id = ?').run(id);

export const setPaused = (db, id, paused) =>
  // Resuming a heartbeat starts a fresh window instead of counting the paused time.
  db.prepare("UPDATE monitors SET paused = ?, status = 'pending', failures = 0, last_push = ? WHERE id = ?")
    .run(paused ? 1 : 0, paused ? null : Date.now(), id);

export const recentChecks = (db, id, limit = 40) =>
  db.prepare('SELECT at, status, ms, message FROM checks WHERE monitor_id = ? ORDER BY at DESC LIMIT ?')
    .all(id, limit).reverse();

export const recentEvents = (db, id, limit = 20) =>
  db.prepare('SELECT at, status, message FROM events WHERE monitor_id = ? ORDER BY id DESC LIMIT ?').all(id, limit);

export function uptime(db, id, since) {
  const row = db.prepare(
    "SELECT SUM(status = 'up') AS up, SUM(status = 'down') AS down FROM checks WHERE monitor_id = ? AND at >= ?",
  ).get(id, since);
  const total = (row.up ?? 0) + (row.down ?? 0);
  return total ? (row.up ?? 0) / total : null;
}

export function dailyUptime(db, id, days = 30, now = Date.now()) {
  const day = 86400000;
  const first = Math.floor(now / day) - days + 1;
  const rows = db.prepare(
    "SELECT at / 86400000 AS day, SUM(status = 'up') AS up, SUM(status = 'down') AS down FROM checks WHERE monitor_id = ? AND at >= ? GROUP BY day",
  ).all(id, first * day);
  const byDay = new Map(rows.map((r) => [Math.floor(r.day), r]));
  return Array.from({ length: days }, (_, i) => {
    const r = byDay.get(first + i);
    const total = r ? r.up + r.down : 0;
    return { date: new Date((first + i) * day).toISOString().slice(0, 10), ratio: total ? r.up / total : null };
  });
}
