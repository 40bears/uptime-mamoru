import nodemailer from 'nodemailer';
import { getSetting } from './db.js';
import { translate, translateMessage } from './i18n.js';

const SENTENCES = {
  en: (name, status, message) => `${name} is ${status}: ${message}`,
  ja: (name, status, message) => `${name}: ${{ up: '復旧しました', down: '停止しています', expiring: '証明書の期限が近づいています' }[status]}（${message}）`,
};

async function post(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

// Webhooks always get the English values, so programs can rely on them.
export async function send(channel, alert, lang = 'en') {
  const { config, type } = channel;
  const name = alert.monitorId === 0 ? translate(lang, alert.monitor) : alert.monitor;
  const line = SENTENCES[lang](name, alert.status, translateMessage(lang, alert.message));
  if (type === 'slack') return post(config.url, { text: line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') });
  if (type === 'discord') return post(config.url, { content: line.slice(0, 2000), allowed_mentions: { parse: [] } });
  if (type === 'telegram') {
    return post(`https://api.telegram.org/bot${config.token}/sendMessage`, { chat_id: config.chatId, text: line.slice(0, 4000) });
  }
  if (type === 'webhook') return post(config.url, alert);
  if (type === 'email') {
    const transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.port === 465,
      auth: config.user ? { user: config.user, pass: config.pass } : undefined,
      connectionTimeout: 15000,
    });
    return transport.sendMail({
      from: config.from,
      to: config.to,
      subject: lang === 'ja' ? line.replace(/（.*）$/s, '') : `${alert.monitor} is ${alert.status}`,
      text: `${line}\n${alert.at}`,
    });
  }
  throw new Error('Unknown channel type');
}

export async function notifyAll(db, alert) {
  const channels = db.prepare('SELECT * FROM channels').all();
  const lang = getSetting(db, 'alert_lang') ?? 'en';
  const results = await Promise.allSettled(
    channels.map((row) => send({ ...row, config: JSON.parse(row.config) }, alert, lang)),
  );
  results.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`Alert to "${channels[i].name}" failed: ${r.reason.message}`);
  });
}
