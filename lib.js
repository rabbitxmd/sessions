// Use this repo as a package in your bot:
//   npm i github:rabbitxmd/sessions
//   import { getCreds } from 'sessions'
//   const creds = await getCreds('Zz9xY8wV7uT6sR5')
//
// Give it the session ID exactly as the API knows it. The package never
// changes the ID. If you added a prefix, remove it in your own code first.
// The API addresses are built into this package, so a bot never sets them.

import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_APIS = ['https://api.rabbitxmd.site', 'https://rabbitapi.zone.id'];

const clean = list => list.map(s => s.trim().replace(/\/$/, '')).filter(Boolean);

/** Downloads and returns the creds.json text for a session ID. */
export async function getCreds(sessionId, { apis } = {}) {
    const id = String(sessionId || '').trim();
    if (!id) throw new Error('Session ID is empty');
    let lastError = new Error('no API URL configured');
    for (const base of clean(apis || DEFAULT_APIS)) {
        try {
            const res = await fetch(`${base}/file/${encodeURIComponent(id)}`);
            if (!res.ok) throw new Error(`HTTP ${res.status} from ${base}`);
            const text = await res.text();
            JSON.parse(text); // make sure it is valid JSON
            return text;
        } catch (err) {
            lastError = err;
        }
    }
    throw new Error(`Could not download the session: ${lastError.message}`);
}

/**
 * Saves creds.json for a session ID into `dir` (default ./session).
 * An existing creds.json is kept, so the bot's refreshed login is not lost.
 * Pass { force: true } to overwrite it.
 */
export async function loadSession(sessionId, dir = './session', { force = false, apis } = {}) {
    const file = path.join(dir, 'creds.json');
    if (!force && fs.existsSync(file)) return file;
    const creds = await getCreds(sessionId, { apis });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, creds);
    return file;
}

export default loadSession;
