import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Resolver } from 'node:dns/promises';
import { execFile } from 'node:child_process';
import { parseStatusCodes } from './validate.js';

const MAX_BODY = 1024 * 1024;
const MAX_REDIRECTS = 10;

function request(url, { method, ignoreTls, signal }, redirects = 0) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    let certExpires = null;
    const req = lib.request(url, {
      method,
      signal,
      agent: false,
      rejectUnauthorized: !ignoreTls,
      headers: { 'user-agent': 'uptime-mamoru', accept: '*/*' },
    }, (res) => {
      const { statusCode, headers } = res;
      if (statusCode >= 300 && statusCode < 400 && headers.location) {
        res.destroy();
        if (redirects >= MAX_REDIRECTS) return reject(new Error('Too many redirects'));
        const next = new URL(headers.location, url);
        if (next.protocol !== 'http:' && next.protocol !== 'https:') return reject(new Error('Bad redirect'));
        const nextMethod = statusCode === 303 ? 'GET' : method;
        return resolve(request(next.href, { method: nextMethod, ignoreTls, signal }, redirects + 1));
      }
      const chunks = [];
      let size = 0;
      const done = () => resolve({ statusCode, certExpires, body: Buffer.concat(chunks).toString('utf8') });
      res.on('data', (chunk) => {
        chunks.push(chunk);
        size += chunk.length;
        if (size >= MAX_BODY) { done(); res.destroy(); }
      });
      res.on('end', done);
      res.on('error', reject);
    });
    req.on('socket', (socket) => {
      socket.once('secureConnect', () => {
        const validTo = socket.getPeerCertificate()?.valid_to;
        if (validTo) certExpires = Date.parse(validTo);
      });
    });
    req.on('error', reject);
    req.end();
  });
}

export function readPath(object, path) {
  return path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)
    .reduce((value, key) => (value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : undefined), object);
}

async function checkHttp(type, config, signal) {
  const res = await request(config.url, { method: config.method, ignoreTls: config.ignoreTls, signal });
  const certDays = res.certExpires ? Math.floor((res.certExpires - Date.now()) / 86400000) : null;
  const cert = { certDays, certExpires: res.certExpires };
  const down = (message) => ({ ok: false, message, ...cert });
  const up = (message) => ({ ok: true, message, ...cert });

  const accepted = parseStatusCodes(config.statusCodes).some(([a, b]) => res.statusCode >= a && res.statusCode <= b);
  if (!accepted) return down(`HTTP ${res.statusCode}`);

  if (type === 'keyword') {
    const found = res.body.includes(config.keyword);
    if (found === config.invert) return down(found ? 'Keyword is present' : 'Keyword not found');
  }
  if (type === 'json') {
    let data;
    try { data = JSON.parse(res.body); } catch { return down('Response is not JSON'); }
    const value = readPath(data, config.path);
    if (value === undefined) return down(`Nothing at ${config.path}`);
    const actual = typeof value === 'object' ? JSON.stringify(value) : String(value);
    if (config.expected && actual !== config.expected) return down(`${config.path} is ${actual.slice(0, 100)}`);
  }
  return up(`HTTP ${res.statusCode}`);
}

function checkTcp({ host, port }, signal) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port, signal });
    socket.once('connect', () => { socket.destroy(); resolve({ ok: true, message: `Port ${port} open` }); });
    socket.once('error', reject);
  });
}

export function pingArgs(host, seconds, platform = process.platform) {
  if (platform === 'win32') return ['-n', '1', '-w', String(seconds * 1000), host];
  if (platform === 'darwin') return ['-c', '1', '-t', String(seconds), host];
  return ['-c', '1', '-W', String(seconds), host];
}

function checkPing({ host }, seconds, signal) {
  return new Promise((resolve, reject) => {
    execFile('ping', pingArgs(host, seconds), { signal }, (error, stdout) => {
      if (error?.code === 'ENOENT') return reject(new Error('The ping command is not installed'));
      if (error) return reject(new Error('No reply'));
      const time = stdout.match(/time[=<]\s*([\d.]+)\s*ms/i);
      resolve({ ok: true, message: 'Reply received', ms: time ? Math.round(Number(time[1])) : undefined });
    });
  });
}

async function checkDns({ host, record, expected, resolver: server }, seconds) {
  const resolver = new Resolver({ timeout: seconds * 1000, tries: 1 });
  if (server) resolver.setServers([server]);
  const answers = await resolver.resolve(host, record);
  const values = answers.map((a) => {
    if (record === 'MX') return a.exchange;
    if (record === 'TXT') return a.join('');
    return String(a);
  });
  if (expected && !values.includes(expected)) return { ok: false, message: `Got ${values.join(', ').slice(0, 200)}` };
  return { ok: true, message: values.join(', ').slice(0, 200) || 'Resolved' };
}

// Runs one active check. Never throws: every failure becomes { ok: false }.
export async function runCheck({ type, config, timeout }) {
  const started = performance.now();
  const signal = AbortSignal.timeout(timeout * 1000);
  let result;
  try {
    if (type === 'tcp') result = await checkTcp(config, signal);
    else if (type === 'ping') result = await checkPing(config, timeout, signal);
    else if (type === 'dns') result = await checkDns(config, timeout);
    else result = await checkHttp(type, config, signal);
  } catch (error) {
    const message = signal.aborted ? `No response in ${timeout}s` : (error.message || error.code || 'Check failed');
    result = { ok: false, message };
  }
  return { ...result, ms: result.ms ?? Math.round(performance.now() - started) };
}
