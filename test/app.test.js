import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createMonitor, getMonitor } from '../src/monitors.js';
import { validateMonitor } from '../src/validate.js';
import { readFileSync } from 'node:fs';
import { JA, translateMessage } from '../src/i18n.js';
import { send } from '../src/notify.js';

async function start() {
  const alerts = [];
  const app = createApp({
    dataDir: ':memory:',
    setupCode: 'code123',
    check: async () => ({ ok: true, message: 'ok', ms: 1 }),
    notify: (alert) => alerts.push(alert),
  });
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const get = (path, cookie) => fetch(base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} });
  const post = (path, body, cookie) => fetch(base + path, {
    method: 'POST', redirect: 'manual', headers: cookie ? { cookie } : {}, body: new URLSearchParams(body),
  });
  return { app, base, get, post, alerts };
}

async function signedIn() {
  const t = await start();
  const res = await t.post('/setup', { code: 'code123', password: 'long enough password' });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const settings = await (await t.get('/settings', cookie)).text();
  const csrf = settings.match(/name="_csrf" value="([^"]+)"/)[1];
  return { ...t, cookie, csrf };
}

const monitor = (extra) => validateMonitor({ name: 'Site', type: 'http', url: 'https://example.com', ...extra });

test('alerts once on down and once on recovery, after retries', async () => {
  const { app, alerts } = await start();
  const { id } = createMonitor(app.db, monitor({ retries: 1 }));
  const down = { ok: false, message: 'HTTP 500' };
  app.scheduler.record(id, { ok: true, message: 'ok' });
  app.scheduler.record(id, down);
  assert.equal(getMonitor(app.db, id).status, 'up');
  app.scheduler.record(id, down);
  app.scheduler.record(id, down);
  app.scheduler.record(id, { ok: true, message: 'ok' });
  assert.deepEqual(alerts.map((a) => a.status), ['down', 'up']);
  app.close();
});

test('warns once about an expiring certificate', async () => {
  const { app, alerts } = await start();
  const { id } = createMonitor(app.db, monitor({ certDays: 14 }));
  app.scheduler.record(id, { ok: true, message: 'ok', certDays: 3 });
  app.scheduler.record(id, { ok: true, message: 'ok', certDays: 3 });
  assert.deepEqual(alerts.map((a) => a.status), ['expiring']);
  app.close();
});

test('heartbeat goes down when silent and up when called', async () => {
  const { app, get } = await start();
  const m = createMonitor(app.db, validateMonitor({ name: 'Job', type: 'push', retries: 0 }));
  app.scheduler.evaluatePush(getMonitor(app.db, m.id), Date.now() + 3600000);
  assert.equal(getMonitor(app.db, m.id).status, 'down');
  assert.equal((await get(`/push/${m.push_token}`)).status, 200);
  assert.equal(getMonitor(app.db, m.id).status, 'up');
  assert.equal((await get('/push/wrong')).status, 404);
  app.close();
});

test('setup needs the code, pages need a session, forms need a token', async () => {
  const t = await start();
  assert.equal((await t.get('/')).headers.get('location'), '/setup');
  assert.equal((await t.post('/setup', { code: 'nope', password: 'long enough password' })).status, 400);
  t.app.close();

  const s = await signedIn();
  assert.equal((await s.get('/')).headers.get('location'), '/login');
  assert.equal((await s.get('/', s.cookie)).status, 200);
  assert.equal((await s.post('/monitors/new', { type: 'http' }, s.cookie)).status, 403);
  assert.equal((await s.post('/login', { password: 'wrong' })).status, 401);
  s.app.close();
});

test('monitor names are escaped, and a status page is public', async () => {
  const { app, get, post, cookie, csrf } = await signedIn();
  const made = await post('/monitors/new', { _csrf: csrf, type: 'http', name: '<script>x</script>', url: 'https://example.com' }, cookie);
  assert.equal(made.status, 303);
  const detail = await (await get(made.headers.get('location'), cookie)).text();
  assert.ok(!detail.includes('<script>x'));
  await post('/pages', { _csrf: csrf, title: 'Public', slug: 'main', monitorIds: '1' }, cookie);
  const page = await get('/status/main');
  assert.equal(page.status, 200);
  assert.ok(!(await page.text()).includes('example.com'));
  app.close();
});

test('API responses share one shape', async () => {
  const { app, base, post, cookie, csrf } = await signedIn();
  const settings = await (await post('/settings/api-key', { _csrf: csrf }, cookie)).text();
  const key = settings.match(/um_[\w-]+/)[0];
  const call = async (path, options = {}, auth = key) => {
    const res = await fetch(base + path, {
      ...options,
      headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' },
    });
    const body = await res.json();
    assert.deepEqual(Object.keys(body), ['data', 'error']);
    return { status: res.status, ...body };
  };
  const created = await call('/api/v1/monitors', { method: 'POST', body: JSON.stringify({ name: 'DB', type: 'tcp', host: 'localhost', port: 5432 }) });
  assert.equal(created.status, 201);
  assert.equal((await call('/api/v1/monitors')).data.length, 1);
  assert.equal((await call(`/api/v1/monitors/${created.data.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call('/api/v1/monitors/999')).error.code, 'not_found');
  assert.equal((await call('/api/v1/monitors', { method: 'POST', body: '{}' })).error.code, 'invalid_input');
  assert.equal((await call('/api/v1/monitors', { method: 'POST', body: 'null' })).error.code, 'invalid_json');
  assert.equal((await call('/api/v1/monitors', {}, 'bad')).status, 401);
  app.close();
});

test('every interface string has a Japanese translation', () => {
  const source = readFileSync(new URL('../src/views.js', import.meta.url), 'utf8');
  const keys = [...source.matchAll(/\bt\('([^']+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 50);
  assert.deepEqual(keys.filter((key) => !Object.hasOwn(JA, key)), []);
  assert.equal(translateMessage('ja', 'Name is required'), '名前を入力してください');
});

test('language follows the browser until the switch is used', async () => {
  const { app, base } = await start();
  const open = (path, headers = {}) => fetch(base + path, { redirect: 'manual', headers });
  assert.match(await (await open('/setup', { 'accept-language': 'ja-JP' })).text(), /パスワードを作成/);
  assert.match(await (await open('/setup')).text(), /Create your password/);
  const chosen = await open('/setup?code=abc&lang=ja');
  assert.equal(chosen.headers.get('location'), '/setup?code=abc');
  assert.match(chosen.headers.get('set-cookie'), /^um_lang=ja/);
  assert.match(await (await open('/setup', { cookie: 'um_lang=en', 'accept-language': 'ja' })).text(), /Create your password/);
  // The switch must never send someone to another site.
  assert.ok(!(await open('/.//example.com?lang=ja')).headers.get('location').startsWith('//'));
  app.close();
});

test('alerts use the chosen language, webhooks stay in English', async () => {
  const bodies = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => { bodies.push(JSON.parse(options.body)); return { ok: true }; };
  const alert = { monitor: 'API', monitorId: 1, status: 'down', message: 'No reply', at: '' };
  try {
    await send({ type: 'discord', config: { url: 'http://x' } }, alert, 'ja');
    await send({ type: 'webhook', config: { url: 'http://x' } }, alert, 'ja');
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(bodies[0].content, 'API: 停止しています（応答がありません）');
  assert.deepEqual(bodies[1], alert);
});
