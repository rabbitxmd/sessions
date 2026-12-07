// Example: a WhatsApp bot that logs in with a session ID. One file, nothing else needed.
//
// Install:  npm i github:rabbitxmd/sessions @whiskeysockets/baileys dotenv
// .env:     SESSION_ID=gud_Zz9xY8wV7uT6sR5

import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'fs';
import { makeWASocket, useMultiFileAuthState } from '@whiskeysockets/baileys';
import { getCreds } from 'sessions';
// `getCreds` comes from the sessions package. It already knows the API, so you set no API URL.

const txt = process.env.SESSION_ID;
if (!txt) {
  console.error('Environment variable SESSION_ID not found.');
  process.exit(1);
}

const sessionId = txt.replace('gud_', '').trim();
// Remove your prefix here. Change 'gud_' to your own prefix, or leave '' if you use none.
// The package never changes the ID. After this line it must be only the ID, like Zz9xY8wV7uT6sR5.

// Download creds.json and save it to ./session
mkdirSync('./session', { recursive: true });
writeFileSync('./session/creds.json', await getCreds(sessionId));
console.log('Saved credentials to ./session/creds.json');

// Start the bot
const { state, saveCreds } = await useMultiFileAuthState('./session');

const sock = makeWASocket({ auth: state });
sock.ev.on('creds.update', saveCreds);
sock.ev.on('connection.update', ({ connection }) => {
  if (connection === 'open') console.log('Bot connected');
});
