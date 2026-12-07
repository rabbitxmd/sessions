// Uploads a session's creds.json to the RabbitXMD API.
// Tries each base URL in order: the first is primary, the rest are backups.
// Returns the file id, which is what the user gets and the bot uses.
//
// Env: SESSION_API_URLS (comma separated, default below)
//      STORAGE_TOKEN (optional, only if your API needs a token)

const API_URLS = (process.env.SESSION_API_URLS || 'https://api.rabbitxmd.site,https://rabbitapi.zone.id')
    .split(',')
    .map(s => s.trim().replace(/\/$/, ''))
    .filter(Boolean);

export const FILE_PATHS = API_URLS.map(base => `${base}/file/`);

export async function uploadSession(credsText, number) {
    const token = process.env.STORAGE_TOKEN;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    let lastError = new Error('no API URL configured');
    for (const base of API_URLS) {
        try {
            const res = await fetch(`${base}/api/storage/session`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ number, files: { 'creds.json': credsText } }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                throw new Error(data.message || `HTTP ${res.status} from ${base}`);
            }
            return data.id;
        } catch (err) {
            lastError = err;
            console.error(`[session-api] upload to ${base} failed:`, err.message);
        }
    }
    throw lastError;
}
