<div align="center">

# 🐇 Session Pair

**WhatsApp pair code & QR session generator for your bot**

[![Node](https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![License](https://img.shields.io/badge/License-Apache--2.0-blue?style=for-the-badge)](LICENSE)
[![Stars](https://img.shields.io/github/stars/rabbitxmd/sessions?style=for-the-badge&color=gold)](https://github.com/rabbitxmd/sessions/stargazers)
[![Forks](https://img.shields.io/github/forks/rabbitxmd/sessions?style=for-the-badge)](https://github.com/rabbitxmd/sessions/fork)

Users link WhatsApp with a **pair code** or **QR code** and get a **session ID** for your bot.
Works with any Baileys-based WhatsApp bot.

</div>

---

## 🚀 One-Click Deploy

Click a button, sign in, add your variable `SESSION_API_URLS` (and `STORAGE_TOKEN` if your API needs one), and you're live.

<div align="center">

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/rabbitxmd/sessions)
[![Deploy to Heroku](https://www.herokucdn.com/deploy/button.svg)](https://heroku.com/deploy?template=https://github.com/rabbitxmd/sessions)

[![Deploy on Railway](https://img.shields.io/badge/Deploy_on-Railway-0B0D0E?style=for-the-badge&logo=railway&logoColor=white)](https://railway.com/new/github)
[![Deploy to Koyeb](https://img.shields.io/badge/Deploy_to-Koyeb-121212?style=for-the-badge&logo=koyeb&logoColor=white)](https://app.koyeb.com/deploy?name=sessions&type=git&repository=github.com/rabbitxmd/sessions&branch=main&builder=dockerfile&env[SESSION_API_URLS]=&env[STORAGE_TOKEN]=&ports=8000;http;/)

</div>

> **Railway:** choose **Deploy from GitHub repo**, pick your fork of this repo, then add the variables.

---

## ✨ How It Works

1. User opens `/pair` (pair code) or `/qrpage` (QR code).
2. After the device is linked, the server uploads `creds.json` to your API.
3. The API returns a file `id` (primary URL first, then backups).
4. User receives the session ID, prefixed with `SESSION_PREFIX`, in WhatsApp.
5. Your bot strips the prefix, fetches `<API>/file/<id>` and logs in with the JSON.

## 📲 Get Your Session ID

1. Open your deployed site, for example `https://your-app.onrender.com`.
2. Choose a method:
   - **Pair code:** open `/pair`, enter your WhatsApp number with country code (no `+`), and press the button.
   - **QR code:** open `/qrpage` and scan the QR code.
3. On your phone: **WhatsApp → Settings → Linked Devices → Link a Device**.
   - Pair code: tap **Link with phone number instead** and type the code shown on the site.
   - QR: scan the code shown on the site.
4. After linking, WhatsApp sends you a message containing your **session ID**, like `ʀᴀʙʙɪᴛxᴍᴅ~abc123`.
5. Copy the full text and keep it private.

## 🌐 Routes

| Route | Purpose |
|---|---|
| `GET /` | Home page |
| `GET /pair` | Pair code page |
| `GET /qrpage` | QR code page |
| `GET /code?number=<digits>` | Returns a pair code |
| `GET /qr` | Returns a QR code |

## ⚙️ Environment Variables

| Name | Required | Default | Description |
|---|---|---|---|
| `SESSION_API_URLS` | | built-in | API base URLs, comma separated (first is primary, rest are backups) |
| `STORAGE_TOKEN` | | — | Bearer token. Only needed if your API asks for one |
| `PORT` | | `8000` | HTTP port (hosts usually set it) |
| `BOT_NAME` | | `ʀᴀʙʙɪᴛxᴍᴅ` | Name shown in WhatsApp messages |
| `SESSION_PREFIX` | | `ʀᴀʙʙɪᴛxᴍᴅ~` | Text before the session ID, your bot must strip it |
| `PAIR_CODE` | | `RABBITXD` | Custom pair code: 8 uppercase letters or digits |
| `THUMB_URL` | | RabbitXMD image | Image sent with the session message |

## 💻 Run Locally

Requires **Node.js 20+**.

```bash
git clone https://github.com/rabbitxmd/sessions.git
cd sessions
npm install
cp .env.example .env   # optional: set SESSION_API_URLS and STORAGE_TOKEN
npm start
```

## 🐳 Docker

```bash
docker build -t session-pair .
docker run -p 8000:8000 --env-file .env session-pair
```

## 🤖 Use the Session ID in Your Bot

The session ID is only the ID itself (for example `Zz9xY8wV7uT6sR5`). It has no link in it.
The package already knows the API, so your bot sets no API URL.

**1. Install**

```bash
npm i github:rabbitxmd/sessions @whiskeysockets/baileys dotenv
```

**2. Set your session ID** in `.env` (or your host's variables):

```env
SESSION_ID=gud_Zz9xY8wV7uT6sR5
```

**3. Use this one file:** [`examples/bot.js`](examples/bot.js)

```js
import 'dotenv/config'
import { mkdirSync, writeFileSync } from 'fs'
import { makeWASocket, useMultiFileAuthState } from '@whiskeysockets/baileys'
import { getCreds } from 'sessions'

const sessionId = process.env.SESSION_ID.replace('gud_', '').trim()   // remove your prefix

mkdirSync('./session', { recursive: true })
writeFileSync('./session/creds.json', await getCreds(sessionId))      // download creds

const { state, saveCreds } = await useMultiFileAuthState('./session')
const sock = makeWASocket({ auth: state })
sock.ev.on('creds.update', saveCreds)
sock.ev.on('connection.update', ({ connection }) => {
    if (connection === 'open') console.log('Bot connected')
})
```

**Prefix:** put your own inside the quotes, like `.replace('khorgos-', '')`. With no prefix, use `.replace('', '')`.
The package never changes the ID. It sends exactly what you give it, so you remove the prefix in your own code.

## 🗄️ Storage API

Your API needs two endpoints:

- `POST /api/storage/session` with header `Authorization: Bearer <token>` and body
  `{ "number": "...", "files": { "creds.json": "..." } }` → returns `{ "success": true, "id": "..." }`
- `GET /file/:id` → returns the stored `creds.json`

## 🔒 Security

- A session ID gives full access to the WhatsApp account. Share it only with your bot.
- Never commit `.env`. Set variables in your host's dashboard.
- Change `PAIR_CODE` if the default is public.

---

<div align="center">

Made with ❤️ by [**RabbitXMD**](https://github.com/rabbitxmd)

⭐ Star this repo if it helped you!

</div>
