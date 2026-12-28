import { CHANNEL_TYPES, DNS_TYPES, MONITOR_TYPES } from './validate.js';

class Html {
  constructor(value) { this.value = value; }
  toString() { return this.value; }
}
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const render = (v) => {
  if (v instanceof Html) return v.value;
  if (Array.isArray(v)) return v.map(render).join('');
  return v === null || v === undefined || v === false ? '' : escape(v);
};
// Every interpolated value is escaped unless it is itself the result of html``.
export const html = (strings, ...values) =>
  new Html(strings.reduce((out, s, i) => out + s + (i < values.length ? render(values[i]) : ''), ''));

const LABELS = { up: 'Up', down: 'Down', pending: 'Pending', paused: 'Paused' };
const state = (m) => (m.paused ? 'paused' : m.status);
const badge = (s) => html`<span class="badge ${s}">${LABELS[s]}</span>`;
const percent = (ratio) => (ratio === null ? '-' : `${(Math.floor(ratio * 10000) / 100).toFixed(2)}%`);
const time = (ms) => `${new Date(ms).toISOString().slice(0, 19).replace('T', ' ')} UTC`;

function bars(checks, slots = 40) {
  const empty = Array.from({ length: Math.max(0, slots - checks.length) }, () => null);
  return html`<span class="bars" aria-hidden="true">${[...empty, ...checks.slice(-slots)].map((c) =>
    c ? html`<i class="${c.status}" title="${time(c.at)} ${c.message}"></i>` : html`<i></i>`)}</span>`;
}

export function layout({ title, body, csrf, refresh }) {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${refresh ? html`<meta http-equiv="refresh" content="${refresh}">` : ''}
<title>${title}</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' fill='%23000'/%3E%3C/svg%3E">
<link rel="stylesheet" href="/style.css">
</head>
<body>
${csrf ? html`<header>
<a class="brand" href="/">Uptime Mamoru</a>
<nav><a href="/">Monitors</a><a href="/channels">Alerts</a><a href="/pages">Status pages</a><a href="/settings">Settings</a></nav>
</header>` : ''}
<main>${body}</main>
</body>
</html>`.toString();
}

const csrfField = (csrf) => html`<input type="hidden" name="_csrf" value="${csrf}">`;
const notice = (error) => (error ? html`<p class="error" role="alert">${error}</p>` : '');
const field = (label, name, value, attrs = html``, cls = '') =>
  html`<label class="${cls}">${label}<input name="${name}" value="${value ?? ''}" ${attrs}></label>`;
const options = (entries, selected) =>
  entries.map(([value, label]) => html`<option value="${value}" ${value === selected ? html`selected` : ''}>${label}</option>`);
const checkbox = (label, name, checked, cls = '', value = 'on') =>
  html`<label class="check ${cls}"><input type="checkbox" name="${name}" value="${value}" ${checked ? html`checked` : ''}>${label}</label>`;

export function authPage({ mode, error, code }) {
  const setup = mode === 'setup';
  return layout({ title: setup ? 'Set up' : 'Sign in', body: html`
<form method="post" class="narrow">
<h1>${setup ? 'Create your password' : 'Uptime Mamoru'}</h1>
${notice(error)}
${setup ? field('Setup code', 'code', code, html`required autocomplete="off"`) : ''}
${field('Password', 'password', '', html`type="password" required minlength="${setup ? 10 : 1}" autocomplete="${setup ? 'new-password' : 'current-password'}" autofocus`)}
<button>${setup ? 'Create' : 'Sign in'}</button>
</form>` });
}

export function dashboard({ csrf, monitors }) {
  const down = monitors.filter((m) => state(m) === 'down').length;
  return layout({ title: down ? `${down} down` : 'Monitors', csrf, refresh: 20, body: html`
<div class="title"><h1>Monitors</h1><a class="button" href="/monitors/new">Add monitor</a></div>
${monitors.length === 0 ? html`<p class="empty">No monitors yet.</p>` : html`<ul class="rows">
${monitors.map((m) => html`<li><a href="/monitors/${m.id}">
${badge(state(m))}<strong>${m.name}</strong>${bars(m.checks)}<span class="num">${percent(m.ratio)}</span>
</a></li>`)}
</ul>`}` });
}

function chart(checks) {
  const points = checks.filter((c) => c.ms !== null);
  if (points.length < 2) return '';
  const width = 700;
  const height = 120;
  const max = Math.max(...points.map((c) => c.ms), 1);
  const line = points.map((c, i) =>
    `${((i / (points.length - 1)) * width).toFixed(1)},${(height - (c.ms / max) * (height - 8) - 4).toFixed(1)}`).join(' ');
  return html`<figure><figcaption>Response time, peak ${max} ms</figcaption>
<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Response time"><polyline points="${line}"/></svg></figure>`;
}

export function monitorPage({ csrf, monitor: m, checks, events, day, month, pushUrl }) {
  const last = checks.at(-1);
  const target = m.config.url ?? (m.config.port ? `${m.config.host}:${m.config.port}` : m.config.host);
  return layout({ title: m.name, csrf, refresh: 20, body: html`
<div class="title"><h1>${m.name}</h1>${badge(state(m))}</div>
<p class="target">${target ?? ''}</p>
${pushUrl ? html`<p>Call this address at least every ${m.interval} seconds:<br><code>${pushUrl}</code></p>` : ''}
<div class="actions">
<a class="button" href="/monitors/${m.id}/edit">Edit</a>
<form method="post" action="/monitors/${m.id}/pause">${csrfField(csrf)}<button>${m.paused ? 'Resume' : 'Pause'}</button></form>
<details><summary class="button">Delete</summary><form method="post" action="/monitors/${m.id}/delete">${csrfField(csrf)}<button class="solid">Delete with history</button></form></details>
</div>
<dl class="stats">
<div><dt>24 hours</dt><dd>${percent(day)}</dd></div>
<div><dt>30 days</dt><dd>${percent(month)}</dd></div>
<div><dt>Last response</dt><dd>${last?.ms != null ? `${last.ms} ms` : '-'}</dd></div>
${m.cert_days != null ? html`<div><dt>Certificate</dt><dd>${m.cert_days} days</dd></div>` : ''}
</dl>
${bars(checks, 60)}
${chart(checks)}
<h2>History</h2>
${events.length === 0 ? html`<p class="empty">No status changes yet.</p>` : html`<table>
${events.map((e) => html`<tr><td>${badge(e.status)}</td><td>${e.message}</td><td class="num">${time(e.at)}</td></tr>`)}
</table>`}` });
}

export function monitorForm({ csrf, values: v, error, id }) {
  const num = (min, max) => html`type="number" min="${min}" max="${max}"`;
  return layout({ title: id ? 'Edit monitor' : 'Add monitor', csrf, body: html`
<form method="post" class="monitor">
<h1>${id ? 'Edit monitor' : 'Add monitor'}</h1>
${notice(error)}${csrfField(csrf)}
<label>Type<select name="type">${options(Object.entries(MONITOR_TYPES), v.type ?? 'http')}</select></label>
${field('Name', 'name', v.name, html`required maxlength="100"`)}
${field('URL', 'url', v.url, html`type="url" placeholder="https://"`, 'f-web')}
<label class="f-web">Method<select name="method">${options(['GET', 'HEAD', 'POST'].map((x) => [x, x]), v.method)}</select></label>
${field('Keyword', 'keyword', v.keyword, html``, 'f-keyword')}
${checkbox('Down when the keyword is present', 'invert', v.invert, 'f-keyword')}
${field('JSON path', 'path', v.path, html`placeholder="data.status"`, 'f-json')}
${field('Host', 'host', v.host, html``, 'f-host')}
${field('Port', 'port', v.port, num(1, 65535), 'f-tcp')}
<label class="f-dns">Record<select name="record">${options(DNS_TYPES.map((x) => [x, x]), v.record)}</select></label>
${field('Expected value', 'expected', v.expected, html``, 'f-expected')}
${field('DNS server', 'resolver', v.resolver, html`placeholder="1.1.1.1"`, 'f-dns')}
${field('Accepted status codes', 'statusCodes', v.statusCodes ?? '200-299', html``, 'f-web')}
${field('Certificate warning, days', 'certDays', v.certDays ?? 14, num(0, 365), 'f-web')}
${checkbox('Ignore certificate errors', 'ignoreTls', v.ignoreTls, 'f-web')}
${field('Interval, seconds', 'interval', v.interval ?? 60, num(20, 86400))}
${field('Timeout, seconds', 'timeout', v.timeout ?? 10, num(1, 120))}
${field('Retries before down', 'retries', v.retries ?? 1, num(0, 20))}
<button class="solid">Save</button>
</form>` });
}

export function channelsPage({ csrf, channels, error, message, values: v = {} }) {
  return layout({ title: 'Alerts', csrf, body: html`
<div class="title"><h1>Alerts</h1></div>
${notice(error)}${message ? html`<p class="ok" role="status">${message}</p>` : ''}
${channels.length === 0 ? html`<p class="empty">No alert channels yet.</p>` : html`<table>
${channels.map((c) => html`<tr><td><strong>${c.name}</strong></td><td>${CHANNEL_TYPES[c.type]}</td><td><div class="actions">
<form method="post" action="/channels/${c.id}/test">${csrfField(csrf)}<button>Send test</button></form>
<form method="post" action="/channels/${c.id}/delete">${csrfField(csrf)}<button>Remove</button></form></div></td></tr>`)}
</table>`}
<form method="post" class="channel">
<h2>Add channel</h2>${csrfField(csrf)}
<label>Type<select name="type">${options(Object.entries(CHANNEL_TYPES), v.type ?? 'email')}</select></label>
${field('Name', 'name', v.name, html`required maxlength="100"`)}
${field('Webhook URL', 'url', v.url, html`type="url"`, 'c-url')}
${field('Bot token', 'token', '', html`autocomplete="off"`, 'c-telegram')}
${field('Chat ID', 'chatId', v.chatId, html``, 'c-telegram')}
${field('SMTP host', 'host', v.host, html``, 'c-email')}
${field('SMTP port', 'port', v.port ?? 587, html`type="number"`, 'c-email')}
${field('SMTP username', 'user', v.user, html`autocomplete="off"`, 'c-email')}
${field('SMTP password', 'pass', '', html`type="password" autocomplete="new-password"`, 'c-email')}
${field('From', 'from', v.from, html``, 'c-email')}
${field('To', 'to', v.to, html``, 'c-email')}
<button class="solid">Add</button>
</form>` });
}

export function pagesPage({ csrf, pages, monitors, error, values: v = {} }) {
  return layout({ title: 'Status pages', csrf, body: html`
<div class="title"><h1>Status pages</h1></div>
${notice(error)}
${pages.length === 0 ? html`<p class="empty">No status pages yet.</p>` : html`<table>
${pages.map((p) => html`<tr><td><strong>${p.title}</strong></td><td><a href="/status/${p.slug}">/status/${p.slug}</a></td><td><div class="actions">
<form method="post" action="/pages/${p.id}/delete">${csrfField(csrf)}<button>Remove</button></form></div></td></tr>`)}
</table>`}
<form method="post">
<h2>Add page</h2>${csrfField(csrf)}
${field('Title', 'title', v.title, html`required maxlength="100"`)}
${field('Address', 'slug', v.slug, html`required maxlength="60" placeholder="main"`)}
<fieldset><legend>Monitors</legend>
${monitors.map((m) => checkbox(m.name, 'monitorIds', false, '', String(m.id)))}
</fieldset>
<button class="solid">Add</button>
</form>` });
}

export function statusPage({ title, monitors }) {
  const down = monitors.filter((m) => m.status === 'down' && !m.paused).length;
  const known = monitors.filter((m) => m.status !== 'pending' && !m.paused).length;
  let headline = 'All systems operational';
  if (down) headline = `${down} of ${monitors.length} down`;
  else if (known < monitors.length || !monitors.length) headline = 'Waiting for results';
  return layout({ title, refresh: 60, body: html`
<h1>${title}</h1>
<p class="headline ${down ? 'down' : ''}">${headline}</p>
<ul class="public">${monitors.map((m) => html`<li>
<div class="title"><strong>${m.name}</strong>${badge(state(m))}</div>
<span class="bars days" aria-hidden="true">${m.days.map((d) => {
    let cls = '';
    if (d.ratio !== null) cls = d.ratio === 1 ? 'up' : d.ratio >= 0.99 ? 'pending' : 'down';
    return html`<i class="${cls}" title="${d.date} ${percent(d.ratio)}"></i>`;
  })}</span>
<div class="range"><span>30 days</span><span>${percent(m.ratio)}</span></div>
</li>`)}</ul>` });
}

export function settingsPage({ csrf, apiKey, error, message }) {
  return layout({ title: 'Settings', csrf, body: html`
<div class="title"><h1>Settings</h1></div>
${notice(error)}${message ? html`<p class="ok" role="status">${message}</p>` : ''}
<form method="post" action="/settings/password">
<h2>Password</h2>${csrfField(csrf)}
${field('Current password', 'current', '', html`type="password" required autocomplete="current-password"`)}
${field('New password', 'password', '', html`type="password" required minlength="10" autocomplete="new-password"`)}
<button>Change password</button>
</form>
<form method="post" action="/settings/api-key">
<h2>API key</h2>${csrfField(csrf)}
${apiKey ? html`<p>Copy it now. It is shown once.<br><code>${apiKey}</code></p>` : ''}
<button>Create new key</button>
</form>
<form method="post" action="/logout">${csrfField(csrf)}<button>Sign out</button></form>` });
}

export const messagePage = (title, csrf) => layout({ title, csrf, body: html`<h1>${title}</h1><p><a href="/">Back to monitors</a></p>` });
