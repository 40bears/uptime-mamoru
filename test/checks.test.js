import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { runCheck, readPath, pingArgs } from '../src/checks.js';
import { validateMonitor, ValidationError } from '../src/validate.js';

let server;
let base;

before(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/redirect') return res.writeHead(302, { location: '/ok' }).end();
    if (req.url === '/loop') return res.writeHead(302, { location: '/loop' }).end();
    if (req.url === '/slow') return;
    if (req.url === '/fail') return res.writeHead(500).end();
    if (req.url === '/json') return res.end(JSON.stringify({ data: { items: [{ state: 'ready' }] } }));
    res.end('all good');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

const check = (input, timeout = 5) => runCheck({ ...validateMonitor({ name: 'x', ...input }), timeout });

test('http follows redirects and rejects bad status codes', async () => {
  assert.equal((await check({ type: 'http', url: `${base}/redirect` })).ok, true);
  assert.deepEqual((await check({ type: 'http', url: `${base}/fail` })).message, 'HTTP 500');
  assert.equal((await check({ type: 'http', url: `${base}/fail`, statusCodes: '500' })).ok, true);
  assert.equal((await check({ type: 'http', url: `${base}/loop` })).message, 'Too many redirects');
});

test('http times out', async () => {
  const result = await check({ type: 'http', url: `${base}/slow` }, 1);
  assert.equal(result.message, 'No response in 1s');
});

test('keyword, inverted keyword and json value', async () => {
  assert.equal((await check({ type: 'keyword', url: `${base}/ok`, keyword: 'good' })).ok, true);
  assert.equal((await check({ type: 'keyword', url: `${base}/ok`, keyword: 'good', invert: true })).ok, false);
  const json = { type: 'json', url: `${base}/json`, path: 'data.items[0].state' };
  assert.equal((await check({ ...json, expected: 'ready' })).ok, true);
  assert.equal((await check({ ...json, expected: 'busy' })).ok, false);
  assert.equal(readPath({}, 'constructor.name'), undefined);
});

test('tcp open and closed', async () => {
  const { port } = server.address();
  assert.equal((await check({ type: 'tcp', host: '127.0.0.1', port })).ok, true);
  assert.equal((await check({ type: 'tcp', host: '127.0.0.1', port: 1 })).ok, false);
});

test('ping arguments differ by platform', () => {
  assert.deepEqual(pingArgs('a', 2, 'linux'), ['-c', '1', '-W', '2', 'a']);
  assert.deepEqual(pingArgs('a', 2, 'win32'), ['-n', '1', '-w', '2000', 'a']);
});

test('unsafe input is rejected', () => {
  for (const input of [
    { type: 'ping', host: '-f' },
    { type: 'http', url: 'file:///etc/passwd' },
    { type: 'http', url: base, interval: 5 },
    { type: 'constructor' },
  ]) {
    assert.throws(() => validateMonitor({ name: 'x', ...input }), ValidationError);
  }
});
