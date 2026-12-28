import http from 'node:http';
import { readFileSync } from 'node:fs';
import * as auth from './auth.js';
import * as views from './views.js';
import * as store from './monitors.js';
import { send } from './notify.js';
import { ValidationError, validateChannel, validateMonitor, validatePage } from './validate.js';
import { context, LANGUAGES, preferredLanguage, t, language } from './i18n.js';
import { getSetting, setSetting } from './db.js';

const css = readFileSync(new URL('./style.css', import.meta.url));
const MAX_REQUEST = 64 * 1024;

const HEADERS = {
  'content-security-policy': "default-src 'none'; style-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function reply(res, status, body, type = 'text/html; charset=utf-8', extra = {}) {
  res.writeHead(status, { ...HEADERS, 'content-type': type, 'cache-control': 'no-store', ...extra });
  res.end(body);
}
const redirect = (res, location, extra = {}) => {
  res.writeHead(303, { ...HEADERS, location, ...extra });
  res.end();
};
// Every API response has the same two keys.
const json = (res, status, data, error = null) =>
  reply(res, status, JSON.stringify({ data, error }), 'application/json; charset=utf-8');

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_REQUEST) throw new HttpError(413, 'too_large', 'Request is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readForm(req) {
  const params = new URLSearchParams(await readBody(req));
  const out = {};
  for (const key of params.keys()) {
    const all = params.getAll(key);
    out[key] = key === 'monitorIds' ? all : all[0];
  }
  return out;
}

async function readJson(req) {
  if (!String(req.headers['content-type']).startsWith('application/json')) {
    throw new HttpError(415, 'unsupported_type', 'Send application/json');
  }
  let value;
  try { value = JSON.parse(await readBody(req)); } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'invalid_json', 'Body is not valid JSON');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'invalid_json', 'Send a JSON object');
  return value;
}

const cookie = (req) => req.headers.cookie?.match(/(?:^|;\s*)um_session=([\w-]+)/)?.[1];
const secureRequest = (req) => req.headers['x-forwarded-proto'] === 'https';
const sessionCookie = (req, token, maxAge = 2592000) =>
  `um_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureRequest(req) ? '; Secure' : ''}`;

const present = (m) => ({
  id: m.id,
  name: m.name,
  type: m.type,
  status: m.paused ? 'paused' : m.status,
  interval: m.interval,
  timeout: m.timeout,
  retries: m.retries,
  config: m.config,
  pushPath: m.push_token ? `/push/${m.push_token}` : null,
  certificateDays: m.cert_days,
});

export function createServer({ db, scheduler, setupCode }) {
  const attempts = new Map();

  function throttle(req) {
    const key = req.socket.remoteAddress;
    const now = Date.now();
    const entry = attempts.get(key);
    if (!entry || entry.reset < now) attempts.set(key, { count: 1, reset: now + 60000 });
    else if (++entry.count > 10) throw new HttpError(429, 'rate_limited', 'Too many attempts. Wait a minute.');
  }

  const alertLanguage = () => getSetting(db, 'alert_lang') ?? 'en';

  function findMonitor(id) {
    const monitor = store.getMonitor(db, Number(id));
    if (!monitor) throw new HttpError(404, 'not_found', 'Not found');
    return monitor;
  }

  async function api(req, res, path) {
    const key = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!auth.validApiKey(db, key)) throw new HttpError(401, 'unauthorized', 'Send a valid API key');
    const match = path.match(/^\/api\/v1\/monitors(?:\/(\d+)(\/checks)?)?$/);
    if (!match) throw new HttpError(404, 'not_found', 'Not found');
    const [, id, checks] = match;
    const route = `${req.method} ${id ? (checks ? 'checks' : 'one') : 'all'}`;

    if (route === 'GET all') return json(res, 200, store.listMonitors(db).map(present));
    if (route === 'POST all') {
      const monitor = store.createMonitor(db, validateMonitor(await readJson(req)));
      scheduler.refresh(monitor.id);
      return json(res, 201, present(monitor));
    }
    if (route === 'GET one') return json(res, 200, present(findMonitor(id)));
    if (route === 'GET checks') return json(res, 200, store.recentChecks(db, findMonitor(id).id, 100));
    if (route === 'PUT one') {
      const current = findMonitor(id);
      const monitor = store.updateMonitor(db, current.id, validateMonitor(await readJson(req)));
      scheduler.refresh(monitor.id);
      return json(res, 200, present(monitor));
    }
    if (route === 'DELETE one') {
      const monitor = findMonitor(id);
      store.deleteMonitor(db, monitor.id);
      scheduler.refresh(monitor.id);
      return json(res, 200, { id: monitor.id });
    }
    throw new HttpError(405, 'method_not_allowed', 'Method not allowed');
  }

  function statusData(slug) {
    const page = db.prepare('SELECT * FROM pages WHERE slug = ?').get(slug);
    if (!page) throw new HttpError(404, 'not_found', 'Not found');
    const monitors = JSON.parse(page.monitor_ids)
      .map((id) => store.getMonitor(db, id))
      .filter(Boolean)
      .map((m) => ({
        name: m.name,
        status: m.status,
        paused: m.paused,
        ratio: store.uptime(db, m.id, Date.now() - 30 * 86400000),
        days: store.dailyUptime(db, m.id),
      }));
    return { title: page.title, monitors };
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    const get = req.method === 'GET' || req.method === 'HEAD';

    if (path === '/style.css' && get) return reply(res, 200, css, 'text/css; charset=utf-8', { 'cache-control': 'max-age=3600' });
    if (path.startsWith('/api/')) return api(req, res, path);

    const chosen = url.searchParams.get('lang');
    if (get && Object.hasOwn(LANGUAGES, chosen ?? '') && !path.startsWith('/push/')) {
      url.searchParams.delete('lang');
      // Collapsing leading slashes keeps the redirect on this site.
      return redirect(res, path.replace(/^\/+/, '/') + url.search, {
        'set-cookie': `um_lang=${chosen}; Path=/; SameSite=Lax; Max-Age=31536000`,
      });
    }

    const push = path.match(/^\/push\/([\w-]+)$/);
    if (push) {
      if (!scheduler.beat(push[1])) throw new HttpError(404, 'not_found', 'Not found');
      return json(res, 200, { received: true });
    }
    const status = path.match(/^\/status\/([a-z0-9-]+)$/);
    if (status && get) return reply(res, 200, views.statusPage(statusData(status[1])));

    if (!auth.hasPassword(db)) {
      if (path !== '/setup') return redirect(res, '/setup');
      if (get) return reply(res, 200, views.authPage({ mode: 'setup', code: url.searchParams.get('code') }));
      throttle(req);
      const form = await readForm(req);
      let error;
      if (!auth.safeEqual(form.code ?? '', setupCode)) error = 'That setup code is wrong. It is printed where the server was started.';
      else if ((form.password ?? '').length < 10) error = 'Use at least 10 characters.';
      if (error) return reply(res, 400, views.authPage({ mode: 'setup', error, code: form.code }));
      auth.setPassword(db, form.password);
      setSetting(db, 'alert_lang', language());
      return redirect(res, '/', { 'set-cookie': sessionCookie(req, auth.createSession(db)) });
    }

    if (path === '/login') {
      if (get) return reply(res, 200, views.authPage({ mode: 'login' }));
      throttle(req);
      const form = await readForm(req);
      if (!auth.verifyPassword(db, form.password ?? '')) {
        return reply(res, 401, views.authPage({ mode: 'login', error: 'Wrong password.' }));
      }
      return redirect(res, '/', { 'set-cookie': sessionCookie(req, auth.createSession(db)) });
    }

    const token = cookie(req);
    if (!auth.validSession(db, token)) return redirect(res, '/login');
    const csrf = auth.csrfToken(token);

    let form = {};
    if (!get) {
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Method not allowed');
      form = await readForm(req);
      if (!auth.safeEqual(form._csrf ?? '', csrf)) throw new HttpError(403, 'forbidden', 'This form expired. Go back and reload.');
    }
    const page = (body, code = 200) => reply(res, code, body);
    // Shows the same form again with the problem when input is rejected.
    const attempt = (action, again) => {
      try { return action(); } catch (error) {
        if (error instanceof ValidationError) return page(again(error.message), 400);
        throw error;
      }
    };

    if (path === '/' && get) {
      const since = Date.now() - 86400000;
      const monitors = store.listMonitors(db).map((m) => ({
        ...m, checks: store.recentChecks(db, m.id), ratio: store.uptime(db, m.id, since),
      }));
      return page(views.dashboard({ csrf, monitors }));
    }

    if (path === '/monitors/new') {
      if (get) return page(views.monitorForm({ csrf, values: {} }));
      return attempt(() => {
        const monitor = store.createMonitor(db, validateMonitor(form));
        scheduler.refresh(monitor.id);
        redirect(res, `/monitors/${monitor.id}`);
      }, (error) => views.monitorForm({ csrf, values: form, error }));
    }

    const one = path.match(/^\/monitors\/(\d+)(?:\/(edit|pause|delete))?$/);
    if (one) {
      const monitor = findMonitor(one[1]);
      const action = one[2];
      if (!action && get) {
        const host = req.headers.host;
        return page(views.monitorPage({
          csrf,
          monitor,
          checks: store.recentChecks(db, monitor.id, 100),
          events: store.recentEvents(db, monitor.id),
          day: store.uptime(db, monitor.id, Date.now() - 86400000),
          month: store.uptime(db, monitor.id, Date.now() - 30 * 86400000),
          pushUrl: monitor.push_token && `${secureRequest(req) ? 'https' : 'http'}://${host}/push/${monitor.push_token}`,
        }));
      }
      if (action === 'edit') {
        if (get) {
          const values = { ...monitor, ...monitor.config };
          return page(views.monitorForm({ csrf, values, id: monitor.id }));
        }
        return attempt(() => {
          store.updateMonitor(db, monitor.id, validateMonitor(form));
          scheduler.refresh(monitor.id);
          redirect(res, `/monitors/${monitor.id}`);
        }, (error) => views.monitorForm({ csrf, values: form, error, id: monitor.id }));
      }
      if (!get && action === 'pause') {
        store.setPaused(db, monitor.id, !monitor.paused);
        scheduler.refresh(monitor.id);
        return redirect(res, `/monitors/${monitor.id}`);
      }
      if (!get && action === 'delete') {
        store.deleteMonitor(db, monitor.id);
        scheduler.refresh(monitor.id);
        return redirect(res, '/');
      }
    }

    const channels = () => db.prepare('SELECT id, name, type FROM channels ORDER BY id').all();
    if (path === '/channels') {
      if (get) return page(views.channelsPage({ csrf, channels: channels() }));
      return attempt(() => {
        const c = validateChannel(form);
        db.prepare('INSERT INTO channels (name, type, config) VALUES (?, ?, ?)').run(c.name, c.type, JSON.stringify(c.config));
        redirect(res, '/channels');
      }, (error) => views.channelsPage({ csrf, channels: channels(), error, values: form }));
    }
    const channel = path.match(/^\/channels\/(\d+)\/(test|delete)$/);
    if (channel && !get) {
      const row = db.prepare('SELECT * FROM channels WHERE id = ?').get(Number(channel[1]));
      if (!row) throw new HttpError(404, 'not_found', 'Not found');
      if (channel[2] === 'delete') {
        db.prepare('DELETE FROM channels WHERE id = ?').run(row.id);
        return redirect(res, '/channels');
      }
      try {
        await send({ ...row, config: JSON.parse(row.config) },
          { monitor: 'Test monitor', monitorId: 0, status: 'down', message: 'This is a test alert', at: new Date().toISOString() },
          alertLanguage());
        return page(views.channelsPage({ csrf, channels: channels(), message: t('Test sent to {name}.', { name: row.name }) }));
      } catch (error) {
        return page(views.channelsPage({ csrf, channels: channels(), error: t('Test failed: {reason}', { reason: error.message }) }), 502);
      }
    }

    const pages = () => db.prepare('SELECT * FROM pages ORDER BY id').all();
    const pagesView = (extra) => views.pagesPage({ csrf, pages: pages(), monitors: store.listMonitors(db), ...extra });
    if (path === '/pages') {
      if (get) return page(pagesView({}));
      return attempt(() => {
        const p = validatePage(form);
        if (db.prepare('SELECT 1 FROM pages WHERE slug = ?').get(p.slug)) throw new ValidationError('That address is taken');
        db.prepare('INSERT INTO pages (slug, title, monitor_ids) VALUES (?, ?, ?)').run(p.slug, p.title, JSON.stringify(p.monitorIds));
        redirect(res, '/pages');
      }, (error) => pagesView({ error, values: form }));
    }
    const remove = path.match(/^\/pages\/(\d+)\/delete$/);
    if (remove && !get) {
      db.prepare('DELETE FROM pages WHERE id = ?').run(Number(remove[1]));
      return redirect(res, '/pages');
    }

    const settings = (extra) => views.settingsPage({ csrf, alertLang: alertLanguage(), ...extra });
    if (path === '/settings' && get) return page(settings({}));
    if (path === '/settings/alert-language' && !get) {
      if (Object.hasOwn(LANGUAGES, form.language ?? '')) setSetting(db, 'alert_lang', form.language);
      return redirect(res, '/settings');
    }
    if (path === '/settings/api-key' && !get) return page(settings({ apiKey: auth.createApiKey(db) }));
    if (path === '/settings/password' && !get) {
      throttle(req);
      let error;
      if (!auth.verifyPassword(db, form.current ?? '')) error = 'Current password is wrong.';
      else if ((form.password ?? '').length < 10) error = 'Use at least 10 characters.';
      if (error) return page(settings({ error }), 400);
      auth.setPassword(db, form.password);
      return redirect(res, '/login');
    }
    if (path === '/logout' && !get) {
      auth.endSession(db, token);
      return redirect(res, '/login', { 'set-cookie': sessionCookie(req, '', 0) });
    }

    throw new HttpError(404, 'not_found', 'Not found');
  }

  // The switch needs an address that can be opened again, not a form action.
  const reopenable = (url) => url
    .replace(/^\/+/, '/')
    .replace(/^\/(channels|pages)\/\d+\/\w+.*$/, '/$1')
    .replace(/^\/monitors\/(\d+)\/(pause|delete).*$/, '/monitors/$1')
    .replace(/^\/settings\/.*$/, '/settings')
    .replace(/^\/(login|logout)$/, '/');

  return http.createServer((req, res) => context.run({ lang: preferredLanguage(req), here: reopenable(req.url) }, () => {
    handle(req, res).catch((error) => {
      const invalid = error instanceof ValidationError;
      const status = invalid ? 400 : error.status ?? 500;
      if (status === 500) console.error(error);
      const code = invalid ? 'invalid_input' : error.code ?? 'internal_error';
      const message = status === 500 ? 'Something went wrong' : error.message;
      if (res.headersSent) return res.end();
      if (req.url.startsWith('/api/') || req.url.startsWith('/push/')) return json(res, status, null, { code, message });
      reply(res, status, views.messagePage(message));
    });
  }));
}
