import { runCheck } from './checks.js';
import { getMonitor, listMonitors } from './monitors.js';
import { notifyAll } from './notify.js';

const RETENTION = 31 * 86400000;

export function createScheduler(db, { check = runCheck, notify = (alert) => notifyAll(db, alert) } = {}) {
  const timers = new Map();
  const versions = new Map();
  let cleanup;

  const alert = (monitor, status, message, at) => {
    Promise.resolve(notify({ monitor: monitor.name, monitorId: monitor.id, status, message, at: new Date(at).toISOString() }))
      .catch((error) => console.error(`Alert failed: ${error.message}`));
  };

  function record(id, result, at = Date.now()) {
    const monitor = getMonitor(db, id);
    if (!monitor || monitor.paused) return;
    const failures = result.ok ? 0 : monitor.failures + 1;
    let status = 'up';
    if (!result.ok) status = failures > monitor.retries || monitor.status === 'down' ? 'down' : 'pending';

    db.prepare('INSERT INTO checks (monitor_id, at, status, ms, message) VALUES (?, ?, ?, ?, ?)')
      .run(id, at, status, result.ms ?? null, result.message);

    // A check still being retried does not change what the monitor is reported as.
    const next = status === 'pending' ? monitor.status : status;
    db.prepare('UPDATE monitors SET status = ?, failures = ?, cert_days = ? WHERE id = ?')
      .run(next, failures, result.certDays ?? monitor.cert_days, id);

    if (next !== monitor.status) {
      db.prepare('INSERT INTO events (monitor_id, at, status, message) VALUES (?, ?, ?, ?)')
        .run(id, at, next, result.message);
      if (next === 'down' || monitor.status === 'down') alert(monitor, next, result.message, at);
    }

    const warnAt = monitor.config.certDays;
    if (warnAt && result.certDays != null && result.certDays <= warnAt) {
      // One warning per certificate: the expiry date identifies it.
      const expiry = new Date(result.certExpires ?? at + result.certDays * 86400000).toISOString().slice(0, 10);
      if (monitor.cert_warned !== expiry) {
        db.prepare('UPDATE monitors SET cert_warned = ? WHERE id = ?').run(expiry, id);
        alert(monitor, 'expiring', `Certificate expires in ${result.certDays} days`, at);
      }
    }
  }

  // A heartbeat monitor is down when no beat arrived within its interval plus a grace period.
  function evaluatePush(monitor, now = Date.now()) {
    const since = monitor.last_push ?? monitor.created;
    if (now - since > (monitor.interval + monitor.timeout) * 1000) {
      record(monitor.id, { ok: false, message: 'No heartbeat received' }, now);
    }
  }

  async function tick(id, version) {
    const monitor = getMonitor(db, id);
    if (!monitor || monitor.paused || versions.get(id) !== version) return;
    try {
      if (monitor.type === 'push') evaluatePush(monitor);
      else {
        const result = await check(monitor);
        if (versions.get(id) !== version) return;
        record(id, result);
      }
    } catch (error) {
      console.error(`Check of "${monitor.name}" failed: ${error.message}`);
    }
    if (versions.get(id) === version) timers.set(id, setTimeout(tick, monitor.interval * 1000, id, version));
  }

  function refresh(id, delay = 0) {
    clearTimeout(timers.get(id));
    const version = (versions.get(id) ?? 0) + 1;
    versions.set(id, version);
    const monitor = getMonitor(db, id);
    if (!monitor || monitor.paused) return;
    // Heartbeats get a full window after a restart before being judged.
    const wait = monitor.type === 'push' ? (monitor.interval + monitor.timeout) * 1000 : delay;
    timers.set(id, setTimeout(tick, wait, id, version));
  }

  function beat(token) {
    const row = db.prepare("SELECT id, paused FROM monitors WHERE type = 'push' AND push_token = ?").get(token);
    if (!row) return false;
    if (!row.paused) {
      db.prepare('UPDATE monitors SET last_push = ? WHERE id = ?').run(Date.now(), row.id);
      record(row.id, { ok: true, message: 'Heartbeat received' });
    }
    return true;
  }

  const prune = () => db.prepare('DELETE FROM checks WHERE at < ?').run(Date.now() - RETENTION);

  return {
    record,
    refresh,
    beat,
    evaluatePush,
    start() {
      prune();
      cleanup = setInterval(prune, 3600000);
      // Spread the first checks out so they do not all fire together.
      listMonitors(db).forEach((m, i) => refresh(m.id, Math.min(i * 250, 10000)));
    },
    stop() {
      clearInterval(cleanup);
      for (const [id, timer] of timers) { clearTimeout(timer); versions.set(id, -1); }
      timers.clear();
    },
  };
}
