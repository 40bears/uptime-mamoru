import { AsyncLocalStorage } from 'node:async_hooks';

export const LANGUAGES = { en: 'English', ja: '日本語' };

// English text is the key, so anything missing here still reads correctly.
export const JA = {
  'Monitors': '監視一覧',
  'Alerts': '通知',
  'Status pages': 'ステータスページ',
  'Settings': '設定',
  'Language': '言語',
  'Set up': '初期設定',
  'Sign in': 'ログイン',
  'Create your password': 'パスワードを作成',
  'Setup code': 'セットアップコード',
  'Password': 'パスワード',
  'Create': '作成',
  'Up': '稼働中',
  'Down': '停止',
  'Pending': '確認中',
  'Paused': '一時停止',
  '{n} down': '{n}件停止',
  'Add monitor': '監視を追加',
  'Edit monitor': '監視を編集',
  'No monitors yet.': '監視項目はまだありません。',
  'Response time, peak {n} ms': '応答時間（最大 {n} ms）',
  'Response time': '応答時間',
  'Call this address at least every {n} seconds:': '{n}秒以内の間隔でこのアドレスを呼び出してください:',
  'Edit': '編集',
  'Pause': '一時停止',
  'Resume': '再開',
  'Delete': '削除',
  'Delete with history': '履歴ごと削除',
  '24 hours': '24時間',
  '30 days': '30日間',
  'Last response': '直近の応答',
  'Certificate': '証明書',
  '{n} days': '残り{n}日',
  'History': '履歴',
  'No status changes yet.': '状態の変化はまだありません。',
  'Type': '種類',
  'Name': '名前',
  'URL': 'URL',
  'Method': 'メソッド',
  'Keyword': 'キーワード',
  'Down when the keyword is present': 'キーワードがあれば停止とみなす',
  'JSON path': 'JSONパス',
  'Host': 'ホスト',
  'Port': 'ポート',
  'Record': 'レコード',
  'Expected value': '期待する値',
  'DNS server': 'DNSサーバー',
  'Accepted status codes': '正常とするステータスコード',
  'Certificate warning, days': '証明書の警告（日数）',
  'Certificate warning days': '証明書の警告日数',
  'Ignore certificate errors': '証明書エラーを無視',
  'Interval, seconds': '間隔（秒）',
  'Interval': '間隔',
  'Timeout, seconds': 'タイムアウト（秒）',
  'Timeout': 'タイムアウト',
  'Retries before down': '停止と判定するまでの再試行回数',
  'Retries': '再試行回数',
  'Status codes': 'ステータスコード',
  'Save': '保存',
  'HTTP(s)': 'HTTP(s)',
  'JSON value': 'JSONの値',
  'TCP port': 'TCPポート',
  'Ping': 'Ping',
  'DNS record': 'DNSレコード',
  'Heartbeat': 'ハートビート',
  'Email': 'メール',
  'Slack': 'Slack',
  'Discord': 'Discord',
  'Telegram': 'Telegram',
  'Webhook': 'Webhook',
  'No alert channels yet.': '通知先はまだありません。',
  'Send test': 'テスト送信',
  'Remove': '削除',
  'Add channel': '通知先を追加',
  'Webhook URL': 'Webhook URL',
  'Bot token': 'ボットトークン',
  'Chat ID': 'チャットID',
  'SMTP host': 'SMTPホスト',
  'SMTP port': 'SMTPポート',
  'SMTP username': 'SMTPユーザー名',
  'SMTP password': 'SMTPパスワード',
  'From': '差出人',
  'From address': '差出人アドレス',
  'To': '宛先',
  'To address': '宛先アドレス',
  'Add': '追加',
  'Test sent to {name}.': '{name}にテストを送信しました。',
  'Test failed: {reason}': 'テストに失敗しました: {reason}',
  'No status pages yet.': 'ステータスページはまだありません。',
  'Add page': 'ページを追加',
  'Title': 'タイトル',
  'Address': 'アドレス',
  'All systems operational': 'すべて正常に稼働しています',
  '{down} of {total} down': '{total}件中{down}件が停止しています',
  'Waiting for results': '結果を確認中です',
  'Current password': '現在のパスワード',
  'New password': '新しいパスワード',
  'Change password': 'パスワードを変更',
  'API key': 'APIキー',
  'Copy it now. It is shown once.': '一度しか表示されません。今すぐコピーしてください。',
  'Create new key': '新しいキーを作成',
  'Alert language': '通知の言語',
  'Sign out': 'ログアウト',
  'Back to monitors': '監視一覧に戻る',

  'Accepted status codes look like 200-299,301': 'ステータスコードは 200-299,301 の形式で入力してください',
  'Unknown monitor type': '監視の種類が不明です',
  'HEAD has no body to inspect': 'HEADでは本文を確認できません',
  'Host is not valid': 'ホストが正しくありません',
  'DNS server must be an IP address': 'DNSサーバーはIPアドレスで指定してください',
  'Unknown channel type': '通知の種類が不明です',
  'Bot token is not valid': 'ボットトークンが正しくありません',
  'Address may use letters, numbers and hyphens': 'アドレスには英数字とハイフンが使えます',
  'That address is taken': 'そのアドレスはすでに使われています',
  'Request is too large': 'リクエストが大きすぎます',
  'Not found': '見つかりません',
  'Method not allowed': 'この操作はできません',
  'Too many attempts. Wait a minute.': '試行回数が多すぎます。1分ほどお待ちください。',
  'This form expired. Go back and reload.': 'フォームの有効期限が切れました。戻って再読み込みしてください。',
  'Something went wrong': 'エラーが発生しました',
  'That setup code is wrong. It is printed where the server was started.': 'セットアップコードが違います。サーバーを起動した画面に表示されています。',
  'Use at least 10 characters.': '10文字以上で入力してください。',
  'Wrong password.': 'パスワードが違います。',
  'Current password is wrong.': '現在のパスワードが違います。',

  'Keyword is present': 'キーワードが含まれています',
  'Keyword not found': 'キーワードが見つかりません',
  'Response is not JSON': 'レスポンスがJSONではありません',
  'Too many redirects': 'リダイレクトが多すぎます',
  'Bad redirect': 'リダイレクト先が不正です',
  'No reply': '応答がありません',
  'Reply received': '応答がありました',
  'The ping command is not installed': 'pingコマンドがインストールされていません',
  'Heartbeat received': 'ハートビートを受信しました',
  'No heartbeat received': 'ハートビートが届いていません',
  'Resolved': '名前解決できました',
  'Test monitor': 'テスト監視',
  'This is a test alert': 'これはテスト通知です',
};

export const translate = (lang, key, vars = {}) =>
  ((lang === 'ja' && Object.hasOwn(JA, key)) ? JA[key] : key)
    .replace(/\{(\w+)\}/g, (all, name) => vars[name] ?? all);

// Messages with a changing part, produced by validation and checks.
const PATTERNS = [
  [/^(.+) is required$/, (m, t) => `${t(m[1])}を入力してください`],
  [/^(.+) is too long$/, (m, t) => `${t(m[1])}が長すぎます`],
  [/^(.+) must be between (\d+) and (\d+)$/, (m, t) => `${t(m[1])}は${m[2]}から${m[3]}の範囲で入力してください`],
  [/^(.+) is not a valid URL$/, (m, t) => `${t(m[1])}の形式が正しくありません`],
  [/^(.+) must start with http:\/\/ or https:\/\/$/, (m, t) => `${t(m[1])}は http:// または https:// で始めてください`],
  [/^HTTP (\d+)$/, (m) => `HTTP ${m[1]}`],
  [/^No response in (\d+)s$/, (m) => `${m[1]}秒以内に応答がありません`],
  [/^Port (\d+) open$/, (m) => `ポート${m[1]}は開いています`],
  [/^Nothing at (.+)$/, (m) => `${m[1]} に値がありません`],
  [/^Got (.+)$/, (m) => `取得した値: ${m[1]}`],
  [/^Certificate expires in (-?\d+) days$/, (m) => `証明書の有効期限まで残り${m[1]}日です`],
  [/^(\S+) is (.+)$/, (m) => `${m[1]} の値は ${m[2]} です`],
];

export function translateMessage(lang, message) {
  if (lang !== 'ja') return message;
  if (Object.hasOwn(JA, message)) return JA[message];
  const t = (key) => translate(lang, key);
  for (const [pattern, format] of PATTERNS) {
    const match = message.match(pattern);
    if (match) return format(match, t);
  }
  return message;
}

// The language and address of the request being answered.
export const context = new AsyncLocalStorage();
export const language = () => context.getStore()?.lang ?? 'en';
export const t = (key, vars) => translate(language(), key, vars);
export const tm = (message) => translateMessage(language(), message);

export function preferredLanguage(req) {
  const chosen = req.headers.cookie?.match(/(?:^|;\s*)um_lang=(en|ja)(?:;|$)/)?.[1];
  if (chosen) return chosen;
  return /^\s*ja\b/i.test(req.headers['accept-language'] ?? '') ? 'ja' : 'en';
}
