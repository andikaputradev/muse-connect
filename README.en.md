<p align="center"><img src="web/public/muse-connect-logo.svg" alt="Muse Connect logo" width="120" /></p>

<h1 align="center">Muse Connect</h1>

<p align="center">A self-hosted gateway connecting Muse to WhatsApp, Telegram, the web, and OpenAI- and Anthropic-compatible APIs.</p>

<p align="center">
<a href="README.md">Bahasa Indonesia</a> | <a href="README.en.md">English</a>
</p>

<p align="center">Maintained by <strong>Andika Putra Dev</strong> | <a href="https://andikadev.com">andikadev.com</a> | <a href="https://wa.me/6287730139582">WhatsApp +62 877-3013-9582</a></p>

<p align="center">
<img alt="Version 0.15.0" src="https://img.shields.io/badge/Version-0.15.0-0A0A0B.svg?style=flat-square" />
<img alt="MIT License" src="https://img.shields.io/badge/License-MIT-0A0A0B.svg?style=flat-square" />
<img alt="Python 3.11+" src="https://img.shields.io/badge/Python-3.11%2B-0A0A0B.svg?style=flat-square" />
<img alt="Docker Compose" src="https://img.shields.io/badge/Docker-Compose-F97316.svg?style=flat-square" />
<a href="https://github.com/andikaputradev/muse-connect/actions/workflows/release.yml"><img alt="Image publishing status" src="https://github.com/andikaputradev/muse-connect/actions/workflows/release.yml/badge.svg" /></a>
</p>

> [!WARNING]
> Muse Connect is not an official Meta or Muse product and is not affiliated with Meta. It accesses user account sessions through unofficial channels and may stop working if the protocol changes. Use it only with your own accounts and for personal use; you are responsible for how the accounts are used.

## Contents

- [What is Muse Connect?](#what-is-muse-connect)
- [What it looks like](#what-it-looks-like)
- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation): [prebuilt image](#docker-with-the-prebuilt-image), [build from source](#docker-built-from-source), [Linux script](#linux-install-script), [from source](#running-from-source), [Windows](#windows)
- [Connecting your Muse account](#connecting-your-muse-account)
- [CLI commands](#cli-commands)
- [Chat channels](#chat-channels)
- [API](#api)
- [ACP for IDEs](#acp-for-ides)
- [Automatic approval](#automatic-approval)
- [Configuration](#configuration)
- [Language and appearance](#language-and-appearance)
- [Security](#security)
- [Backups, restores, and updates](#backups-restores-and-updates)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Owner, support, and contact](#owner-support-and-contact)
- [License and attribution](#license-and-attribution)

## What is Muse Connect?

Muse Connect runs a local service that connects a logged-in Muse account to several other interfaces.

<p align="center"><img src="assets/readme/flow.en.svg" alt="Muse Connect flow: Muse account to Muse Connect, then to WhatsApp, Telegram, web, API, and ACP" width="860" /></p>

In short, Muse Connect is a bridge that makes Muse reachable from outside the Muse app. Muse from your own account still writes every reply; Muse Connect only passes the messages along:

- **WhatsApp** through an official WhatsApp Cloud API business number, with messages arriving by webhook. To join groups or use your own number, run your own WhatsApp bot and let that bot call the Muse Connect API. Muse Connect never logs in to your personal WhatsApp number.
- **Telegram** through your own Telegram bot. People chat with the bot, Muse replies.
- **Discord, Slack, LINE, Feishu/Lark, DingTalk, WeCom, Matrix, and QQ** follow the same pattern, through each platform's official bot.
- **Web** with its own console and web chat.
- **API** for other apps that want to call Muse the way they call the OpenAI or Anthropic APIs, such as your own bot or an app that already speaks the OpenAI API.

> [!IMPORTANT]
> Muse Connect is not an official Muse API, is not a multi-tenant public service, and is not a substitute for account security. Treat admin tokens, session cookies, databases, and session backups as login credentials.

## What it looks like

The web console follows the andikadev.com design: a framed page on a zinc gradient, a glass pill navigation at the top, centered two-tone page headings, a dark status card on the home page, large rounded cards, and a large footer with a Western Indonesia Time (WIB) clock. Light, dark, and system modes are available, with eight accent choices and orange as the default. On phones there is a bottom navigation bar and a full-screen menu.

The images below are mock mode, not a real account: the home page on desktop (light) and on a phone (dark).

<p align="center">
<img src="assets/readme/konsol-desktop.png" alt="Muse Connect console on desktop" width="640" />
<img src="assets/readme/konsol-hp.png" alt="Muse Connect console on a phone" width="220" />
</p>

Use the web console to log in to your Muse account, configure account allocation, view activity and approvals, manage channels and API access, configure proxies, and update the service. The default language of the console and the system is Indonesian. For English, use the `ID | EN` button on the sign-in screen, or the Appearance menu in the top bar (the menu on phones) after signing in.

## Features

| Area | What you get |
| --- | --- |
| Accounts | Multiple Muse accounts, routed by channel or API key. |
| Web console | Indonesian and English in the andikadev.com style, light, dark, and system modes, eight accent themes (orange by default), a Cmd or Ctrl+K command palette, and a system readiness checklist on the home page. |
| Chat | Web chat and multi-Muse group chats with `@` mentions, sequential relay, parallel mode, multiple rounds, and moderator summaries. |
| Chat channels | 11 platforms: QQ OneBot v11, QQ Official bots, Telegram, Feishu/Lark, DingTalk, Discord, WeCom, Slack, Matrix, WhatsApp, and LINE. |
| API | OpenAI-compatible Chat Completions and Responses, an Anthropic-compatible Messages API, logical sessions, text file uploads, and client-executed tools. |
| IDE | An ACP v1 bridge for supported IDEs, including local and remote Docker connections. |
| Media | Media, audio transcription, and text-to-speech from several providers. |
| Operations | Approvals, activity, proactive push, information lookup, and redacted log exports. |
| Automatic approval | muse-auto-approve style, straight from the server with no muse.ai tab open. YOLO mode approves every card, or use trusted rules per site, action, and chat under Settings > Muse (empty = off). Checkout and purchase cards are never auto-approved. |
| Networking | Outbound proxy per service, plus `PROXY_ONLY` mode to block external requests that do not use a valid proxy. |
| Updates | Online updates from the console when the updater overlay is enabled, with a backup before the version change. |

Each channel still depends on its credentials, platform permissions, and the status of the upstream service.

## Requirements

Choose one of these:

- Docker and Docker Compose v2, or
- Python 3.11+, Node.js 22+, `uv`, and Chrome or Edge for local browser login.

You also need your own Muse account. A domain and HTTPS are required if the console or webhooks are exposed to the internet.

The `muse-browser` container in `docker-compose.yml` can use up to 1.5 GB of memory (set with `MUSE_BROWSER_MEM_LIMIT`). On a small server, use the `--no-browser` option of the [install script](#linux-install-script).

## Installation

The official image is `ghcr.io/andikaputradev/muse-connect`, built for `linux/amd64` and `linux/arm64`.

| Tag | Contents |
| --- | --- |
| `latest`, `0.15.0`, `0.15`, `v0.15.0` | Slim image without FFmpeg. |
| `latest-ffmpeg`, `0.15.0-ffmpeg`, `0.15-ffmpeg`, `v0.15.0-ffmpeg` | Image with FFmpeg for audio and video transcoding. |

### Docker with the prebuilt image

1. Get the repository and prepare the configuration. The official owner and support identity is Andika Putra Dev at [andikadev.com](https://andikadev.com); see [Owner, support, and contact](#owner-support-and-contact).

   ```bash
   git clone https://github.com/andikaputradev/muse-connect.git
   cd muse-connect
   cp .env.example .env
   ```

2. Replace `ADMIN_TOKEN` in `.env` with a strong random token. The language is already set to Indonesian:

   ```dotenv
   MUSE_CONNECT_LANGUAGE=id
   ```

3. Pull the image and start it:

   ```bash
   docker compose pull
   docker compose up -d
   ```

4. Open `http://127.0.0.1:8080/cookie`, sign in with the admin token, then [connect your Muse account](#connecting-your-muse-account).

To pin a version or use FFmpeg, set `MUSE_CONNECT_IMAGE_TAG` in `.env`, for example `0.15.0` or `latest-ffmpeg`.

### Docker built from source

After steps 1 and 2 above, build and run from the local source:

```bash
docker compose up -d --build
```

For FFmpeg audio or video transcoding, set `INSTALL_FFMPEG=true` before building, or use an `-ffmpeg` image tag.

### Linux install script

After cloning the repository, a local install script is available:

```bash
bash install.sh --dir /opt/muse-connect --port 8080 --yes
```

Do not run an install script from a URL you have not inspected. Clone first and run the local script; it is safer and easier to audit.

| Option | Purpose |
| --- | --- |
| `--dir <path>` | Install directory, default `/opt/muse-connect`. |
| `--port <port>` | Host port of the web console, default `8080`. |
| `--token <token>` | Your own `ADMIN_TOKEN`. If empty, the script generates a strong random one. |
| `--ffmpeg` / `--no-ffmpeg` | Use the FFmpeg image (`latest-ffmpeg`) or the slim image. |
| `--browser` / `--no-browser` | Run or skip the `muse-browser` container. Without it, sign in by importing a cookie manually (suits low-memory servers). |
| `--allow-remote-http` | Allow the embedded web login over HTTP from a trusted local network. |
| `--proxy <URL>` | Outbound proxy, for example `http://127.0.0.1:7890`. |
| `--tag <tag>` | A specific image tag. |
| `--build` | Build the image locally instead of pulling it. |
| `--repo <owner/repo>` | Source repository, default `andikaputradev/muse-connect`. |
| `--branch <branch>` | Branch for the configuration files, default `main`. |
| `--dry-run` | Only create the configuration files without starting containers. |
| `-y`, `--yes` | Skip interactive questions. |
| `-h`, `--help` | Show help. |

The script prints its messages in Indonesian.

### Running from source

```bash
(cd web && npm ci && npm run build)
uv run --locked muse-connect run --host 127.0.0.1
```

The legacy `muse2gate` command remains as a compatibility alias so old scripts keep working.

To try it without a real Muse account, use mock mode:

```bash
(cd web && npm ci && npm run build)
uv run --locked muse-connect run --mock --host 127.0.0.1 --port 8080
```

### Windows

Run `start-browser.cmd`. It builds the console and then starts the local service, so `uv` and Node.js must be installed.

## Connecting your Muse account

Open `http://127.0.0.1:8080/cookie` and sign in with the admin token. If `ADMIN_TOKEN` is empty, the console and management API are only reachable directly from the machine running the service. With Docker the token is required, because the container does not treat requests from the host as local.

Connect the account in any of these ways:

- log in with a browser from the **Accounts** page;
- paste the cookie manually on the same page;
- run `muse-connect login`;
- set the `MUSE_COOKIE` variable in `.env`.

`MUSE_BROWSER_LOGIN` sets the browser login mode when running from source. Docker Compose always uses `embedded` (or `docker` through the overlay below), so the value in `.env` is ignored there.

| Value | How login works |
| --- | --- |
| `auto` | Default. Remote Selenium if its address is set, a local browser window when you access the service from the same machine, otherwise a windowless browser whose screen is shown in the console. |
| `cdp` | A windowless browser on the server, shown inside the console. |
| `embedded` | Remote Selenium with VNC, shown inside the console. |
| `chrome`, `edge` | A local browser window. From another machine, it falls back to the view inside the console. |
| `docker` | A desktop in a separate container. |
| `off` | Browser login is disabled. |

Remote browser login needs HTTPS through a reverse proxy. On a trusted local network you can set `MUSE_BROWSER_ALLOW_REMOTE_HTTP=true`, still with a strong `ADMIN_TOKEN`.

For a separate, password-protected login desktop, add the `docker-compose.browser.yml` overlay and set `MUSE_BROWSER_PASSWORD`:

```bash
docker compose -f docker-compose.yml -f docker-compose.browser.yml up -d
```

## CLI commands

From source, prefix commands with `uv run --locked`. With Docker, use `docker compose exec muse-connect muse-connect <command>`.

| Command | Purpose |
| --- | --- |
| `muse-connect run` | Run the service. Options: `--mock`, `--host`, `--port`. |
| `muse-connect login` | Verify and save the Muse cookie. |
| `muse-connect status` | Check the Muse gateway and cookie status. |
| `muse-connect doctor` | Check the environment and configuration. |
| `muse-connect acp` | Run the ACP v1 agent over stdio. |
| `muse-connect print-zed-config` | Print the `agent_servers` configuration for Zed. |
| `muse-connect print-codeg-config` | Print the agent configuration for Codeg. |
| `muse-connect acp-cleanup` | Clean up registered ACP side threads. Options: `--dry-run`, `--all`. |

## Chat channels

Enable channels in the console or with `.env` variables (for example `TELEGRAM_ENABLED=true` plus the bot token). The full list of variables is in [`.env.example`](.env.example).

| Platform | How it connects | Needs a public HTTPS URL |
| --- | --- | --- |
| QQ OneBot v11 | WebSocket to NapCatQQ, Lagrange.OneBot, or LLOneBot (`reverse` mode at `/onebot/v11/ws`, or `forward`). | No |
| QQ Official bot | WebSocket (default) or the `/webhooks/qq-bot` webhook. | Only for the webhook |
| Telegram | Bot API polling. | No |
| Feishu / Lark | Long connection (default) or the `/webhooks/feishu` webhook. | Only for the webhook |
| DingTalk | Stream mode. | No |
| Discord | Gateway. | No |
| WeCom | Encrypted webhook at `/webhooks/wecom`. | Yes |
| Slack | Socket Mode. | No |
| Matrix | Client-Server API `/sync` polling. | No |
| WhatsApp | Cloud API webhook at `/webhooks/whatsapp`. | Yes |
| LINE | Messaging API webhook at `/webhooks/line`. | Yes |

Access is controlled with allowed admin, user, and group lists (`*_ADMIN_USERS`, `*_ALLOWED_USERS`, `*_ALLOWED_GROUPS`).

## API

- OpenAI-compatible base URL: `http://127.0.0.1:8080/v1`
- Anthropic-compatible base URL: `http://127.0.0.1:8080`, with the Messages endpoint under `/v1`

Send the key in the `Authorization: Bearer <key>` or `x-api-key` header. Keys come from `API_KEYS` (the admin token also works). If both are empty, the API is only reachable from the local machine.

| Model | Behaviour |
| --- | --- |
| `muse` | Follows the server's default mode (`API_DEFAULT_MODE`). |
| `muse-side` | Reuses a session on a Muse side branch. |
| `muse-main` | Writes into the Muse main conversation. |
| `muse-ephemeral` | Uses a temporary branch for each request, then cleans it up. |

| Endpoint | Purpose |
| --- | --- |
| `POST /v1/chat/completions` | OpenAI Chat Completions. |
| `POST /v1/responses` | OpenAI Responses. |
| `POST /v1/messages` | Anthropic Messages. |
| `POST /v1/messages/count_tokens` | Token counting (Anthropic). |
| `GET /v1/models` | List models. |
| `/v1/files` | Upload and manage text files. |
| `/v1/conversations` | Manage logical sessions. |
| `POST /v1/audio/transcriptions` | Speech to text. |
| `POST /v1/audio/speech` | Text to speech. |

```bash
curl http://127.0.0.1:8080/v1/chat/completions \
  -H "Authorization: Bearer $MUSE_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Accept-Language: en-US" \
  -d '{"model":"muse-side","messages":[{"role":"user","content":"Hello"}]}'
```

The API error-message language follows the `X-Muse-Connect-Language` header (the legacy `X-Muse2Gate-Language` header is still accepted), then `Accept-Language`, then the system language. Error codes, error types, parameters, and model IDs do not change with the language. Full guides are in [`docs/API.en.md`](docs/API.en.md) and [`docs/API.md`](docs/API.md).

## ACP for IDEs

Muse Connect provides an ACP v1 bridge for supported IDEs. Print the configuration for your IDE with `muse-connect print-zed-config` or `muse-connect print-codeg-config`. The IDE then runs `muse-connect acp` over stdio.

- Working mode: `--mode local_coding` (default, `ACP_DEFAULT_MODE`) or `--mode cloud_muse`.
- Approvals: `--approval ask` (default, `ACP_APPROVAL_MODE`), `read_only`, or `auto`.
- Server on another machine: set `ACP_REMOTE_URL` and `ACP_REMOTE_TOKEN` (the server's `ADMIN_TOKEN`) on the machine running the IDE, or use `muse-connect acp --remote <URL> --token <token>`.

## Automatic approval

Approval cards from Muse normally need a manual click, which can stall long-running or scheduled tasks. In Muse Connect, those cards can be approved straight from the server based on trusted rules you define, with no muse.ai tab open.

Set the rules in the console under **Settings > Muse**, or with the `MUSE_AUTO_APPROVE_TRUSTED_SITES`, `MUSE_AUTO_APPROVE_TRUSTED_ACTIONS`, and `MUSE_AUTO_APPROVE_TRUSTED_CHATS` variables. Rules can be scoped per site, per action, or per chat. They are empty by default, so the feature stays off until you fill them in. Cards that match a rule are approved automatically and recorded in activity. Cards that do not match keep waiting for manual approval.

YOLO mode approves every card except checkout and purchase, so enable it only if you understand the risk. `MUSE_YOLO_MODE` is the starting value for the first account; other accounts can be set individually on the Accounts page.

> [!NOTE]
> Checkout and purchase cards are never auto-approved, including in YOLO mode.

## Configuration

All example variables are in [`.env.example`](.env.example). The most important ones:

**Service and access**

| Variable | Purpose |
| --- | --- |
| `ADMIN_TOKEN` | Sign-in token for the console and management API. It must be strong if the service is reachable from other networks. |
| `MUSE_CONNECT_LANGUAGE` | Default system language, `id` or `en`. The legacy `MUSE2GATE_LANGUAGE` name is still read as an alias. |
| `MUSE_CONNECT_HOST` / `MUSE_CONNECT_PORT` | Backend listen address and port. The variable names are kept so existing configurations keep working. |
| `MUSE_CONNECT_HOST_PORT` | Host port for Docker Compose, default `8080`. |
| `MUSE_CONNECT_IMAGE_TAG` | Image tag used by Compose, default `latest`. |
| `INSTALL_FFMPEG` | `true` to include FFmpeg in a local build. |
| `MUSE_CONNECT_DATA_DIR` | Data, database, and session directory. Default `./data`. |
| `MUSE_CONNECT_LOG_LEVEL` | Log level, default `INFO`. |
| `MUSE_BROWSER_LOGIN` | Browser login mode: `auto`, `cdp`, `embedded`, `chrome`, `edge`, `docker`, or `off`. |

**API, proxy, and updates**

| Variable | Purpose |
| --- | --- |
| `API_KEYS` | Client keys for the `/v1` API, separated by commas, spaces, or new lines. |
| `API_DEFAULT_MODE` | Mode of the `muse` model: `side`, `main`, or `ephemeral`. |
| `API_RATE_LIMIT_PER_MIN` | Requests per key per minute, `0` turns the limit off. |
| `PROXY_ENABLED` / `PROXY_ONLY` | Enables the outbound proxy and blocks external requests without a valid proxy. |
| `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` | Global proxy and its exceptions. Per-service proxies such as `MUSE_PROXY` and `TELEGRAM_PROXY` also exist. |
| `UPDATE_CHECK_REPO` | Release repository checked for updates, default `andikaputradev/muse-connect`. |

**Voice and push**

| Variable | Purpose |
| --- | --- |
| `STT_API_BASE_URL`, `STT_API_KEY`, `STT_MODEL` | Transcription through an OpenAI-compatible interface (for example Groq, SiliconFlow, or OpenAI). |
| `TTS_PROVIDER` | `edge` (default, free), `cartesia`, `openai`, `elevenlabs`, or `custom`. |
| `TTS_VOICE` | TTS voice, default `id-ID-GadisNeural`. |
| `PROACTIVE_PUSH_ENABLED`, `PROACTIVE_PUSH_TARGETS` | Proactive push and its target channels. |

Do not commit `.env`, cookies, tokens, session databases, or session backups. These files are equivalent to login credentials.

## Language and appearance

- The default system and console language is Indonesian.
- You can change the language before and after signing in: the `ID | EN` button on the sign-in screen, or the Appearance menu (the menu on phones) after signing in. The browser choice is saved in `localStorage` under `muse_connect_language`. The legacy `muse2gate_language` key is still read as a fallback.
- Changing the language reloads the page so that navigation labels, settings, toasts, validation, date formats, and number formats stay consistent. Unsaved chat drafts and setting changes may be lost, so save first.
- The system language for bots, channels, the CLI, and requests without headers is set with `MUSE_CONNECT_LANGUAGE` or the runtime `general.language` setting.
- The visual identity follows andikadev: `#FAFAFA` and `#09090B` backgrounds, an orange accent from `#F97316` to `#FB923C`, pill primary buttons with a soft orange gradient and shadow, and a glass pill navigation. The accent choices are orange, terracotta, teal, blue, green, purple, red, and yellow.
- The logo is a two-tone white and orange M on near black. The UI font is Inter and technical text uses JetBrains Mono.

## Security

- Run it as a private service only. Do not expose the console to the internet without a strong `ADMIN_TOKEN` and HTTPS/WSS.
- A Muse session cookie is equivalent to login credentials. Do not share cookies, `data/` databases, browser profiles, or session backups.
- Restrict network access to the console, webhooks, remote ACP, and the Docker updater socket.
- Check bot and channel permissions. Chat platform tokens are secrets too.
- Use a trusted outbound proxy when needed. Enable `PROXY_ONLY=true` only after the proxy route has been tested.
- Rotate any token that has been pasted into a chat, log, issue, or public place.

## Backups, restores, and updates

**Backup.** Back up the whole data directory while the service is stopped, especially the SQLite database and the Muse CLI session folder inside it. Keep the backup encrypted in a private place.

**Restore.** Stop the service, put the data directory back in the same location, check the file permissions, start the service again, and verify the account in the console.

**Updating with the image:**

```bash
docker compose pull
docker compose up -d
```

**Updating from source:**

```bash
git pull
docker compose up -d --build
```

**One-click updates from the console.** The `docker-compose.updater.yml` overlay enables updates through Watchtower:

```bash
docker compose -f docker-compose.yml -f docker-compose.updater.yml up -d
```

This overlay gives the updater container access to the Docker socket, so enable it only if you understand the risk and `UPDATE_WEBHOOK_SECRET` is set to a strong random token. Keep a backup of your data and the previous image or tag, so that rolling back only means restoring the tag and running Compose again.

The console checks for new versions in [GitHub Releases](https://github.com/andikaputradev/muse-connect/releases).

Updates outside Docker take the web console from the release asset `muse-connect-web-static-<tag>.tar.gz`; the legacy name `muse2gate-web-static-<tag>.tar.gz` is still accepted. On a git install, the console is built with npm if that asset is missing. The [`release-web.yml`](.github/workflows/release-web.yml) workflow builds and attaches the asset whenever a Release is published.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Browser login fails | The `MUSE_BROWSER_LOGIN` mode, whether Chrome/Edge or the `muse-browser` container is available, and whether remote access needs HTTPS. |
| Account disconnected | Sign the account in again from the console. Do not delete the data directory before making a backup. |
| API 401 or 403 | `API_KEYS`, the `Authorization` or `x-api-key` header, and the account assigned to that key. |
| Proxy failure | Test the proxy URL, check `NO_PROXY`, and turn off `PROXY_ONLY` temporarily, only locally, to tell routing problems apart from upstream problems. |
| Port already in use | Change `MUSE_CONNECT_HOST_PORT` for Docker or `--port` for the CLI. |
| You need the logs | `docker compose logs -f muse-connect`. Redact tokens, cookies, and keys before sharing logs. |

## Development

```text
src/muse_connect/   Python backend, channels, API, ACP, i18n
web/                React, Vite, and TypeScript console
tests/              backend tests
docs/               API guide and design notes
```

The internal Python package is still named `muse_connect`, and the old data path is retained so existing sessions and databases remain readable. The display name and main CLI are Muse Connect, with the repository `andikaputradev/muse-connect` and the image `ghcr.io/andikaputradev/muse-connect`.

Run the checks before sending changes:

```bash
uv run --locked pytest
uv run --locked ruff check src tests
(cd web && npm test && npm run typecheck && npm run build)
```

Translations must keep Indonesian and English keys and placeholders in parity. Do not translate model IDs, protocol command names, platform permission names, or technical identifiers. Legacy command aliases may be kept solely for input compatibility.

The change history is in [`CHANGELOG.md`](CHANGELOG.md).

## Owner, support, and contact

Muse Connect is maintained by **Wahyu Andika Putra** through **Andika Putra Dev**. The official owner and support identity is [andikadev.com](https://andikadev.com).

| Channel | Contact |
| --- | --- |
| WhatsApp | [+62 877-3013-9582](https://wa.me/6287730139582) |
| Email | [wahyuandikaputra.co.id@gmail.com](mailto:wahyuandikaputra.co.id@gmail.com) |
| Official website | [https://andikadev.com](https://andikadev.com) |
| GitHub | [github.com/andikaputradev](https://github.com/andikaputradev) |
| LinkedIn | [linkedin.com/in/wahyu-andika-putra](https://linkedin.com/in/wahyu-andika-putra) |
| Telegram | [t.me/andikaputradev](https://t.me/andikaputradev) |
| Instagram | [instagram.com/andikaputradev](https://instagram.com/andikaputradev) |
| TikTok | [tiktok.com/@andikaputradev](https://tiktok.com/@andikaputradev) |
| Facebook | [facebook.com/andikaputradev](https://facebook.com/andikaputradev) |
| X | [x.com/andikaputradev](https://x.com/andikaputradev) |
| Location | Wonosobo and Semarang, Central Java, Indonesia |

## License and attribution

Muse Connect is released under the [MIT](LICENSE) license.

Upstream attribution, separate from the current owner and support identity above: this project is based on [MuseConnect](https://github.com/znc15/MuseConnect) by znc15 and contributors. See [LICENSE](LICENSE) and [`web/THIRD_PARTY.md`](web/THIRD_PARTY.md).
