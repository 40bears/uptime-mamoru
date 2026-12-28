# Uptime Mamoru

Small, self-hosted uptime monitoring with public status pages. Open source under the MIT license.

![Monitor list](site/public/dashboard.png)

The app is available in English and Japanese. Use the switch at the top of any screen. Alert language is set under Settings.

## Run

Needs Node.js 22.13 or newer.

```bash
npx uptime-mamoru
```

Open the setup link printed in the terminal and choose a password.

| Option | Variable | Default |
|---|---|---|
| `--port` | `PORT` | `3300` |
| `--host` | `HOST` | `127.0.0.1` |
| `--data` | `DATA_DIR` | `~/.uptime-mamoru` |

### Docker

```bash
docker build -t uptime-mamoru .
```

```bash
docker run -p 3300:3300 -v mamoru:/data uptime-mamoru
```

The setup link is in the container log.

### On a server

Put it behind a reverse proxy with HTTPS, and have the proxy send `X-Forwarded-Proto`.

## Checks

HTTP(s), keyword, JSON value, TCP port, ping, DNS record and heartbeat. HTTP checks also warn before a certificate expires. The shortest interval is 20 seconds. Ping uses the system `ping` command.

## Alerts

Email (SMTP), Slack, Discord, Telegram and webhook. Every channel receives every alert.

## API

Create a key under Settings, then send it as a bearer token.

```bash
curl -H "Authorization: Bearer $KEY" http://localhost:3300/api/v1/monitors
```

| Method | Path |
|---|---|
| GET, POST | `/api/v1/monitors` |
| GET, PUT, DELETE | `/api/v1/monitors/:id` |
| GET | `/api/v1/monitors/:id/checks` |

Every response has the same shape:

```json
{ "data": [], "error": null }
```

```json
{ "data": null, "error": { "code": "not_found", "message": "Not found" } }
```

To add a monitor:

```bash
curl -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -d '{"name":"Website","type":"http","url":"https://example.com"}' http://localhost:3300/api/v1/monitors
```

## Limits

- One server, one admin account.
- Checks run from that server only. If it goes offline, nothing is checked.
- Check history is kept for 31 days.
- Alert credentials are stored unencrypted in the data folder. Protect it and its backups.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).
