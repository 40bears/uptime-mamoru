import { CHANNEL_TYPES, DNS_TYPES, MONITOR_TYPES } from './validate.js';
import { context, language, LANGUAGES, t, tm } from './i18n.js';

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
const badge = (s) => html`<span class="badge ${s}">${t(LABELS[s])}</span>`;
const percent = (ratio) => (ratio === null ? '-' : `${(Math.floor(ratio * 10000) / 100).toFixed(2)}%`);
const time = (ms) => `${new Date(ms).toISOString().slice(0, 19).replace('T', ' ')} UTC`;

function bars(checks, slots = 40) {
  const empty = Array.from({ length: Math.max(0, slots - checks.length) }, () => null);
  return html`<span class="bars" aria-hidden="true">${[...empty, ...checks.slice(-slots)].map((c) =>
    c ? html`<i class="${c.status}" title="${time(c.at)} ${tm(c.message)}"></i>` : html`<i></i>`)}</span>`;
}

function languageSwitch() {
  const here = context.getStore()?.here ?? '/';
  const join = here.includes('?') ? '&' : '?';
  return html`<nav class="lang" aria-label="${t('Language')}">${Object.entries(LANGUAGES).map(([code, name]) =>
    html`<a href="${here}${join}lang=${code}" lang="${code}" ${code === language() ? html`aria-current="true"` : ''}>${name}</a>`)}</nav>`;
}

export function layout({ title, body, csrf, refresh }) {
  return html`<!doctype html>
<html lang="${language()}">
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
<nav><a href="/">${t('Monitors')}</a><a href="/channels">${t('Alerts')}</a><a href="/pages">${t('Status pages')}</a><a href="/settings">${t('Settings')}</a></nav>
${languageSwitch()}
</header>` : languageSwitch()}
<main>${body}</main>
</body>
</html>`.toString();
}

const translated = (entries) => Object.entries(entries).map(([value, label]) => [value, t(label)]);
const csrfField = (csrf) => html`<input type="hidden" name="_csrf" value="${csrf}">`;
const notice = (error) => (error ? html`<p class="error" role="alert">${tm(error)}</p>` : '');
const field = (label, name, value, attrs = html``, cls = '') =>
  html`<label class="${cls}">${label}<input name="${name}" value="${value ?? ''}" ${attrs}></label>`;
const options = (entries, selected) =>
  entries.map(([value, label]) => html`<option value="${value}" ${value === selected ? html`selected` : ''}>${label}</option>`);
const checkbox = (label, name, checked, cls = '', value = 'on') =>
  html`<label class="check ${cls}"><input type="checkbox" name="${name}" value="${value}" ${checked ? html`checked` : ''}>${label}</label>`;

export function authPage({ mode, error, code }) {
  const setup = mode === 'setup';
  return layout({ title: t(setup ? 'Set up' : 'Sign in'), body: html`
<form method="post" class="narrow">
<h1>${setup ? t('Create your password') : 'Uptime Mamoru'}</h1>
${notice(error)}
${setup ? field(t('Setup code'), 'code', code, html`required autocomplete="off"`) : ''}
${field(t('Password'), 'password', '', html`type="password" required minlength="${setup ? 10 : 1}" autocomplete="${setup ? 'new-password' : 'current-password'}" autofocus`)}
<button>${t(setup ? 'Create' : 'Sign in')}</button>
</form>` });
}

export function dashboard({ csrf, monitors }) {
  const down = monitors.filter((m) => state(m) === 'down').length;
  return layout({ title: down ? t('{n} down', { n: down }) : t('Monitors'), csrf, refresh: 20, body: html`
<div class="title"><h1>${t('Monitors')}</h1><a class="button" href="/monitors/new">${t('Add monitor')}</a></div>
${monitors.length === 0 ? html`<p class="empty">${t('No monitors yet.')}</p>` : html`<ul class="rows">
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
  return html`<figure><figcaption>${t('Response time, peak {n} ms', { n: max })}</figcaption>
<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${t('Response time')}"><polyline points="${line}"/></svg></figure>`;
}

export function monitorPage({ csrf, monitor: m, checks, events, day, month, pushUrl }) {
  const last = checks.at(-1);
  const target = m.config.url ?? (m.config.port ? `${m.config.host}:${m.config.port}` : m.config.host);
  return layout({ title: m.name, csrf, refresh: 20, body: html`
<div class="title"><h1>${m.name}</h1>${badge(state(m))}</div>
<p class="target">${target ?? ''}</p>
${pushUrl ? html`<p>${t('Call this address at least every {n} seconds:', { n: m.interval })}<br><code>${pushUrl}</code></p>` : ''}
<div class="actions">
<a class="button" href="/monitors/${m.id}/edit">${t('Edit')}</a>
<form method="post" action="/monitors/${m.id}/pause">${csrfField(csrf)}<button>${t(m.paused ? 'Resume' : 'Pause')}</button></form>
<details><summary class="button">${t('Delete')}</summary><form method="post" action="/monitors/${m.id}/delete">${csrfField(csrf)}<button class="solid">${t('Delete with history')}</button></form></details>
</div>
<dl class="stats">
<div><dt>${t('24 hours')}</dt><dd>${percent(day)}</dd></div>
<div><dt>${t('30 days')}</dt><dd>${percent(month)}</dd></div>
<div><dt>${t('Last response')}</dt><dd>${last?.ms != null ? `${last.ms} ms` : '-'}</dd></div>
${m.cert_days != null ? html`<div><dt>${t('Certificate')}</dt><dd>${t('{n} days', { n: m.cert_days })}</dd></div>` : ''}
</dl>
${bars(checks, 60)}
${chart(checks)}
<h2>${t('History')}</h2>
${events.length === 0 ? html`<p class="empty">${t('No status changes yet.')}</p>` : html`<table>
${events.map((e) => html`<tr><td>${badge(e.status)}</td><td>${tm(e.message)}</td><td class="num">${time(e.at)}</td></tr>`)}
</table>`}` });
}

export function monitorForm({ csrf, values: v, error, id }) {
  const num = (min, max) => html`type="number" min="${min}" max="${max}"`;
  return layout({ title: t(id ? 'Edit monitor' : 'Add monitor'), csrf, body: html`
<form method="post" class="monitor">
<h1>${t(id ? 'Edit monitor' : 'Add monitor')}</h1>
${notice(error)}${csrfField(csrf)}
<label>${t('Type')}<select name="type">${options(translated(MONITOR_TYPES), v.type ?? 'http')}</select></label>
${field(t('Name'), 'name', v.name, html`required maxlength="100"`)}
${field(t('URL'), 'url', v.url, html`type="url" placeholder="https://"`, 'f-web')}
<label class="f-web">${t('Method')}<select name="method">${options(['GET', 'HEAD', 'POST'].map((x) => [x, x]), v.method)}</select></label>
${field(t('Keyword'), 'keyword', v.keyword, html``, 'f-keyword')}
${checkbox(t('Down when the keyword is present'), 'invert', v.invert, 'f-keyword')}
${field(t('JSON path'), 'path', v.path, html`placeholder="data.status"`, 'f-json')}
${field(t('Host'), 'host', v.host, html``, 'f-host')}
${field(t('Port'), 'port', v.port, num(1, 65535), 'f-tcp')}
<label class="f-dns">${t('Record')}<select name="record">${options(DNS_TYPES.map((x) => [x, x]), v.record)}</select></label>
${field(t('Expected value'), 'expected', v.expected, html``, 'f-expected')}
${field(t('DNS server'), 'resolver', v.resolver, html`placeholder="1.1.1.1"`, 'f-dns')}
${field(t('Accepted status codes'), 'statusCodes', v.statusCodes ?? '200-299', html``, 'f-web')}
${field(t('Certificate warning, days'), 'certDays', v.certDays ?? 14, num(0, 365), 'f-web')}
${checkbox(t('Ignore certificate errors'), 'ignoreTls', v.ignoreTls, 'f-web')}
${field(t('Interval, seconds'), 'interval', v.interval ?? 60, num(20, 86400))}
${field(t('Timeout, seconds'), 'timeout', v.timeout ?? 10, num(1, 120))}
${field(t('Retries before down'), 'retries', v.retries ?? 1, num(0, 20))}
<button class="solid">${t('Save')}</button>
</form>` });
}

export function channelsPage({ csrf, channels, error, message, values: v = {} }) {
  return layout({ title: t('Alerts'), csrf, body: html`
<div class="title"><h1>${t('Alerts')}</h1></div>
${notice(error)}${message ? html`<p class="ok" role="status">${message}</p>` : ''}
${channels.length === 0 ? html`<p class="empty">${t('No alert channels yet.')}</p>` : html`<table>
${channels.map((c) => html`<tr><td><strong>${c.name}</strong></td><td>${t(CHANNEL_TYPES[c.type])}</td><td><div class="actions">
<form method="post" action="/channels/${c.id}/test">${csrfField(csrf)}<button>${t('Send test')}</button></form>
<form method="post" action="/channels/${c.id}/delete">${csrfField(csrf)}<button>${t('Remove')}</button></form></div></td></tr>`)}
</table>`}
<form method="post" class="channel">
<h2>${t('Add channel')}</h2>${csrfField(csrf)}
<label>${t('Type')}<select name="type">${options(translated(CHANNEL_TYPES), v.type ?? 'email')}</select></label>
${field(t('Name'), 'name', v.name, html`required maxlength="100"`)}
${field(t('Webhook URL'), 'url', v.url, html`type="url"`, 'c-url')}
${field(t('Bot token'), 'token', '', html`autocomplete="off"`, 'c-telegram')}
${field(t('Chat ID'), 'chatId', v.chatId, html``, 'c-telegram')}
${field(t('SMTP host'), 'host', v.host, html``, 'c-email')}
${field(t('SMTP port'), 'port', v.port ?? 587, html`type="number"`, 'c-email')}
${field(t('SMTP username'), 'user', v.user, html`autocomplete="off"`, 'c-email')}
${field(t('SMTP password'), 'pass', '', html`type="password" autocomplete="new-password"`, 'c-email')}
${field(t('From'), 'from', v.from, html``, 'c-email')}
${field(t('To'), 'to', v.to, html``, 'c-email')}
<button class="solid">${t('Add')}</button>
</form>` });
}

export function pagesPage({ csrf, pages, monitors, error, values: v = {} }) {
  return layout({ title: t('Status pages'), csrf, body: html`
<div class="title"><h1>${t('Status pages')}</h1></div>
${notice(error)}
${pages.length === 0 ? html`<p class="empty">${t('No status pages yet.')}</p>` : html`<table>
${pages.map((p) => html`<tr><td><strong>${p.title}</strong></td><td><a href="/status/${p.slug}">/status/${p.slug}</a></td><td><div class="actions">
<form method="post" action="/pages/${p.id}/delete">${csrfField(csrf)}<button>${t('Remove')}</button></form></div></td></tr>`)}
</table>`}
<form method="post">
<h2>${t('Add page')}</h2>${csrfField(csrf)}
${field(t('Title'), 'title', v.title, html`required maxlength="100"`)}
${field(t('Address'), 'slug', v.slug, html`required maxlength="60" placeholder="main"`)}
<fieldset><legend>${t('Monitors')}</legend>
${monitors.map((m) => checkbox(m.name, 'monitorIds', false, '', String(m.id)))}
</fieldset>
<button class="solid">${t('Add')}</button>
</form>` });
}

export function statusPage({ title, monitors }) {
  const down = monitors.filter((m) => m.status === 'down' && !m.paused).length;
  const known = monitors.filter((m) => m.status !== 'pending' && !m.paused).length;
  let headline = t('All systems operational');
  if (down) headline = t('{down} of {total} down', { down, total: monitors.length });
  else if (known < monitors.length || !monitors.length) headline = t('Waiting for results');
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
<div class="range"><span>${t('30 days')}</span><span>${percent(m.ratio)}</span></div>
</li>`)}</ul>` });
}

export function settingsPage({ csrf, apiKey, error, message, alertLang }) {
  return layout({ title: t('Settings'), csrf, body: html`
<div class="title"><h1>${t('Settings')}</h1></div>
${notice(error)}${message ? html`<p class="ok" role="status">${message}</p>` : ''}
<form method="post" action="/settings/password">
<h2>${t('Password')}</h2>${csrfField(csrf)}
${field(t('Current password'), 'current', '', html`type="password" required autocomplete="current-password"`)}
${field(t('New password'), 'password', '', html`type="password" required minlength="10" autocomplete="new-password"`)}
<button>${t('Change password')}</button>
</form>
<form method="post" action="/settings/alert-language">
<h2>${t('Alert language')}</h2>${csrfField(csrf)}
<select name="language" aria-label="${t('Alert language')}">${options(Object.entries(LANGUAGES), alertLang)}</select>
<button>${t('Save')}</button>
</form>
<form method="post" action="/settings/api-key">
<h2>${t('API key')}</h2>${csrfField(csrf)}
${apiKey ? html`<p>${t('Copy it now. It is shown once.')}<br><code>${apiKey}</code></p>` : ''}
<button>${t('Create new key')}</button>
</form>
<form method="post" action="/logout">${csrfField(csrf)}<button>${t('Sign out')}</button></form>` });
}

export const messagePage = (title, csrf) => layout({ title: tm(title), csrf, body: html`<h1>${tm(title)}</h1><p><a href="/">${t('Back to monitors')}</a></p>` });
