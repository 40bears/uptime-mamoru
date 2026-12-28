export const MONITOR_TYPES = {
  http: 'HTTP(s)',
  keyword: 'Keyword',
  json: 'JSON value',
  tcp: 'TCP port',
  ping: 'Ping',
  dns: 'DNS record',
  push: 'Heartbeat',
};
export const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT'];
export const CHANNEL_TYPES = {
  email: 'Email',
  slack: 'Slack',
  discord: 'Discord',
  telegram: 'Telegram',
  webhook: 'Webhook',
};

export class ValidationError extends Error {}

const fail = (message) => { throw new ValidationError(message); };

function text(value, label, { required = true, max = 500 } = {}) {
  const s = String(value ?? '').trim();
  if (required && !s) fail(`${label} is required`);
  if (s.length > max) fail(`${label} is too long`);
  return s;
}

function int(value, label, min, max, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${label} must be between ${min} and ${max}`);
  return n;
}

function httpUrl(value, label) {
  const s = text(value, label, { max: 2000 });
  let url;
  try { url = new URL(s); } catch { fail(`${label} is not a valid URL`); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') fail(`${label} must start with http:// or https://`);
  return url.href;
}

function host(value) {
  const s = text(value, 'Host', { max: 253 });
  // A leading dash would be read as an option by the system ping command.
  if (!/^[A-Za-z0-9_.:][A-Za-z0-9_.:-]*$/.test(s)) fail('Host is not valid');
  return s;
}

export function parseStatusCodes(spec) {
  return spec.split(',').map((part) => {
    const match = part.trim().match(/^(\d{3})(?:-(\d{3}))?$/);
    if (!match) fail('Accepted status codes look like 200-299,301');
    return [Number(match[1]), Number(match[2] ?? match[1])];
  });
}

export function validateMonitor(input) {
  const type = String(input.type ?? '');
  if (!Object.hasOwn(MONITOR_TYPES, type)) fail('Unknown monitor type');
  const c = {};
  if (type === 'http' || type === 'keyword' || type === 'json') {
    c.url = httpUrl(input.url, 'URL');
    c.method = ['GET', 'HEAD', 'POST'].includes(input.method) ? input.method : 'GET';
    if (type !== 'http' && c.method === 'HEAD') fail('HEAD has no body to inspect');
    c.statusCodes = text(input.statusCodes, 'Status codes', { required: false }) || '200-299';
    parseStatusCodes(c.statusCodes);
    c.ignoreTls = input.ignoreTls === true || input.ignoreTls === 'on';
    c.certDays = int(input.certDays, 'Certificate warning days', 0, 365, 14);
  }
  if (type === 'keyword') {
    c.keyword = text(input.keyword, 'Keyword');
    c.invert = input.invert === true || input.invert === 'on';
  }
  if (type === 'json') {
    c.path = text(input.path, 'JSON path');
    c.expected = text(input.expected, 'Expected value', { required: false });
  }
  if (type === 'tcp') {
    c.host = host(input.host);
    c.port = int(input.port, 'Port', 1, 65535) ?? fail('Port is required');
  }
  if (type === 'ping') c.host = host(input.host);
  if (type === 'dns') {
    c.host = host(input.host);
    c.record = DNS_TYPES.includes(input.record) ? input.record : 'A';
    c.expected = text(input.expected, 'Expected value', { required: false });
    c.resolver = text(input.resolver, 'DNS server', { required: false, max: 64 });
    if (c.resolver && !/^[0-9a-fA-F.:]+$/.test(c.resolver)) fail('DNS server must be an IP address');
  }
  return {
    name: text(input.name, 'Name', { max: 100 }),
    type,
    config: c,
    interval: int(input.interval, 'Interval', 20, 86400, 60),
    timeout: int(input.timeout, 'Timeout', 1, 120, 10),
    retries: int(input.retries, 'Retries', 0, 20, 1),
  };
}

export function validateChannel(input) {
  const type = String(input.type ?? '');
  if (!Object.hasOwn(CHANNEL_TYPES, type)) fail('Unknown channel type');
  const c = {};
  if (type === 'slack' || type === 'discord' || type === 'webhook') c.url = httpUrl(input.url, 'Webhook URL');
  if (type === 'telegram') {
    c.token = text(input.token, 'Bot token');
    if (!/^[\w:-]+$/.test(c.token)) fail('Bot token is not valid');
    c.chatId = text(input.chatId, 'Chat ID');
  }
  if (type === 'email') {
    c.host = host(input.host);
    c.port = int(input.port, 'SMTP port', 1, 65535, 587);
    c.user = text(input.user, 'SMTP username', { required: false });
    c.pass = text(input.pass, 'SMTP password', { required: false });
    c.from = text(input.from, 'From address');
    c.to = text(input.to, 'To address');
  }
  return { name: text(input.name, 'Name', { max: 100 }), type, config: c };
}

export function validatePage(input) {
  const slug = text(input.slug, 'Address', { max: 60 }).toLowerCase();
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) fail('Address may use letters, numbers and hyphens');
  const ids = [input.monitorIds ?? []].flat().map(Number).filter(Number.isInteger);
  return { slug, title: text(input.title, 'Title', { max: 100 }), monitorIds: ids };
}
