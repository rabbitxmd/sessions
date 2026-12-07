import express from 'express';
import fs from 'fs-extra';
import pino from 'pino';
import pn from 'awesome-phonenumber';
import axios from 'axios';
import {
    makeWASocket, useMultiFileAuthState, delay,
    makeCacheableSignalKeyStore, Browsers, jidNormalizedUser,
    fetchLatestBaileysVersion, DisconnectReason,
    generateWAMessageFromContent, proto
} from '@whiskeysockets/baileys';
import { uploadSession } from './session-api.js';

const router = express.Router();

// Branding. Set BOT_NAME / SESSION_PREFIX / THUMB_URL to use your own.
const BRAND = process.env.BOT_NAME || 'ʀᴀʙʙɪᴛxᴍᴅ';
const SESSION_PREFIX = process.env.SESSION_PREFIX || 'ʀᴀʙʙɪᴛxᴍᴅ~';
const THUMB_URL = process.env.THUMB_URL || 'https://rabbitapi.zone.id/8jLAG.jpg';
const MAX_RECONNECT_ATTEMPTS = 3;
const SESSION_TIMEOUT = 5 * 60 * 1000;
const CLEANUP_DELAY = 5000;

const MESSAGE = `*🍁 ʜᴇʟʟᴏ ${BRAND} ᴜsᴇʀ !*

*🔅ᴅᴏ ɴᴏᴛ sʜᴀʀᴇ ʏᴏᴜʀ sᴇssɪᴏɴ-ɪᴅ ᴡɪᴛʜ ᴀɴʏᴏɴᴇ.ᴛʜɪs ɪs ʏᴏᴜʀ sᴇssɪᴏɴ-ɪᴅ ᴜsᴇ ɪᴛ ᴏɴʟʏ ғᴏʀ ʙᴏᴛ ᴅᴇᴘʟᴏʏᴍᴇɴᴛ.🐚*

*🔐ᴛʜᴀɴᴋs ғᴏʀ ᴜsᴇɪɴɢ ${BRAND} !*`;

async function removeFile(FilePath) {
    try {
        if (!fs.existsSync(FilePath)) return false;
        await fs.remove(FilePath);
        return true;
    } catch (e) { console.error('Error removing file:', e); return false; }
}

router.get('/', async (req, res) => {
    let num = req.query.number;
    if (!num) return res.status(400).send({ code: 'Phone number is required' });

    num = num.replace(/[^0-9]/g, '');
    const phone = pn('+' + num);
    if (!phone.isValid()) return res.status(400).send({ code: 'Invalid phone number.' });
    num = phone.getNumber('e164').replace('+', '');

    const sessionId = Date.now().toString() + Math.random().toString(36).substring(2, 9);
    const dirs = `./auth_info_baileys/session_${sessionId}`;

    let pairingCodeSent = false, sessionCompleted = false, isCleaningUp = false;
    let responseSent = false, reconnectAttempts = 0, currentSocket = null, timeoutHandle = null;

    async function cleanup(reason = 'unknown') {
        if (isCleaningUp) return;
        isCleaningUp = true;
        console.log(`🧹 Cleanup ${sessionId} (${num}) - ${reason}`);
        if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
        if (currentSocket) {
            try { currentSocket.ev.removeAllListeners(); await currentSocket.end(); } catch (e) {}
            currentSocket = null;
        }
        setTimeout(async () => { await removeFile(dirs); }, CLEANUP_DELAY);
    }

    async function initiateSession() {
        if (sessionCompleted || isCleaningUp) return;
        if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
            if (!responseSent && !res.headersSent) { responseSent = true; res.status(503).send({ code: 'Connection failed after multiple attempts' }); }
            await cleanup('max_reconnects'); return;
        }
        try {
            if (!fs.existsSync(dirs)) await fs.mkdir(dirs, { recursive: true });
            const { state, saveCreds } = await useMultiFileAuthState(dirs);
            const { version } = await fetchLatestBaileysVersion();

            if (currentSocket) {
                try { currentSocket.ev.removeAllListeners(); await currentSocket.end(); } catch (e) {}
            }

            currentSocket = makeWASocket({
                version,
                auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "fatal" }).child({ level: "fatal" })) },
                printQRInTerminal: false, logger: pino({ level: "silent" }),
                browser: Browsers.macOS('Chrome'), markOnlineOnConnect: false,
                generateHighQualityLinkPreview: false, defaultQueryTimeoutMs: 60000,
                connectTimeoutMs: 60000, keepAliveIntervalMs: 30000, retryRequestDelayMs: 250, maxRetries: 3,
            });

            const sock = currentSocket;

            sock.ev.on('connection.update', async (update) => {
                if (isCleaningUp) return;
                const { connection, lastDisconnect, isNewLogin } = update;

                if (connection === 'open') {
                    if (sessionCompleted) return;
                    sessionCompleted = true;
                    try {
                        const credsFile = `${dirs}/creds.json`;
                        if (fs.existsSync(credsFile)) {
                            const credsText = await fs.readFile(credsFile, 'utf-8');
                            const sessionFileId = await uploadSession(credsText, num);
                            const userJid = jidNormalizedUser(num + '@s.whatsapp.net');

                            const { data: thumb } = await axios.get(
                                THUMB_URL,
                                { responseType: "arraybuffer" }
                            );

                            const interactiveMsg = generateWAMessageFromContent(
                                userJid,
                                {
                                    viewOnceMessage: {
                                        message: {
                                            interactiveMessage: proto.Message.InteractiveMessage.create({
                                                header: proto.Message.InteractiveMessage.Header.create({
                                                    title: `${BRAND}-sᴇssɪᴏɴ`,
                                                    hasMediaAttachment: false,
                                                }),
                                                body: proto.Message.InteractiveMessage.Body.create({
                                                    text: MESSAGE,
                                                }),
                                                nativeFlowMessage:
                                                    proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                                        buttons: [
                                                            { name: "inapp_signup", buttonParamsJson: "{}" },
                                                        ],
                                                    }),
                                                contextInfo: {
                                                    participant: "0@s.whatsapp.net",
                                                    quotedMessage: {
                                                        orderMessage: {
                                                            orderId: BRAND,
                                                            itemCount: 1,
                                                            status: 1,
                                                            surface: 1,
                                                            message: BRAND,
                                                            sellerJid: "0@s.whatsapp.net",
                                                            thumbnail: Buffer.from(thumb),
                                                        },
                                                    },
                                                },
                                            }),
                                        },
                                    },
                                },
                                {}
                            );

                            await sock.relayMessage(userJid, interactiveMsg.message, { messageId: interactiveMsg.key.id });

                            // ===== Session ID message with prefix + copy button =====
                            const prefixedSessionId = `${SESSION_PREFIX}${sessionFileId}`;

                            const sessionText = `*🔖ʏᴏᴜʀ sᴇssɪᴏɴ-ɪᴅ ɢᴀɴᴀʀᴀᴛᴇ sᴜᴄᴇssғᴜʟʟ !*

*${prefixedSessionId}*

*🗃️- ᴘᴏᴡᴇʀᴇᴅ ʙʏ ${BRAND} !*`;

                            const sessionMsg = generateWAMessageFromContent(
                                userJid,
                                {
                                    viewOnceMessage: {
                                        message: {
                                            messageContextInfo: { deviceListMetadata: {} },
                                            interactiveMessage: proto.Message.InteractiveMessage.create({
                                                body: proto.Message.InteractiveMessage.Body.create({
                                                    text: sessionText,
                                                }),
                                                nativeFlowMessage:
                                                    proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                                        buttons: [
                                                            {
                                                                name: "cta_copy",
                                                                buttonParamsJson: JSON.stringify({
                                                                    display_text: "❒ ᴄᴏᴘʏ ᴄᴏᴅᴇ",
                                                                    copy_code: prefixedSessionId,
                                                                }),
                                                            },
                                                        ],
                                                    }),
                                                contextInfo: {
                                                    stanzaId: interactiveMsg.key.id,
                                                    participant: userJid,
                                                    quotedMessage: interactiveMsg.message,
                                                },
                                            }),
                                        },
                                    },
                                },
                                {}
                            );

                            await sock.relayMessage(userJid, sessionMsg.message, { messageId: sessionMsg.key.id });

                            await delay(1000);
                        }
                    } catch (err) { console.error('Error sending session:', err); }
                    finally { await cleanup('session_complete'); }
                }

                if (isNewLogin) console.log(`🔐 New login via pair code for ${num}`);

                if (connection === 'close') {
                    if (sessionCompleted || isCleaningUp) { await cleanup('already_complete'); return; }
                    const statusCode = lastDisconnect?.error?.output?.statusCode;
                    if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
                        if (!responseSent && !res.headersSent) { responseSent = true; res.status(401).send({ code: 'Invalid pairing code or session expired' }); }
                        await cleanup('logged_out');
                    } else if (pairingCodeSent && !sessionCompleted) {
                        reconnectAttempts++;
                        await delay(2000); await initiateSession();
                    } else { await cleanup('connection_closed'); }
                }
            });

            if (!sock.authState.creds.registered && !pairingCodeSent && !isCleaningUp) {
                await delay(1500);
                try {
                    pairingCodeSent = true;
                    const customPairingCode = process.env.PAIR_CODE || 'RABBITXD'; // must be 8 alphanumeric uppercase chars
                    let code = await sock.requestPairingCode(num, customPairingCode);
                    code = code?.match(/.{1,4}/g)?.join('-') || code;
                    console.log('🔗 Pairing code:', code);
                    if (!responseSent && !res.headersSent) { responseSent = true; res.send({ code }); }
                } catch (error) {
                    pairingCodeSent = false;
                    if (!responseSent && !res.headersSent) { responseSent = true; res.status(503).send({ code: 'Failed to get pairing code' }); }
                    await cleanup('pairing_code_error');
                }
            }

            sock.ev.on('creds.update', saveCreds);

            timeoutHandle = setTimeout(async () => {
                if (!sessionCompleted && !isCleaningUp) {
                    if (!responseSent && !res.headersSent) { responseSent = true; res.status(408).send({ code: 'Pairing timeout' }); }
                    await cleanup('timeout');
                }
            }, SESSION_TIMEOUT);

        } catch (err) {
            console.error(`❌ Error initializing session for ${num}:`, err);
            if (!responseSent && !res.headersSent) { responseSent = true; res.status(503).send({ code: 'Service Unavailable' }); }
            await cleanup('init_error');
        }
    }

    await initiateSession();
});

setInterval(async () => {
    try {
        const baseDir = './auth_info_baileys';
        if (!fs.existsSync(baseDir)) return;
        const sessions = await fs.readdir(baseDir);
        const now = Date.now();
        for (const session of sessions) {
            try {
                const stats = await fs.stat(`${baseDir}/${session}`);
                if (now - stats.mtimeMs > 10 * 60 * 1000) await fs.remove(`${baseDir}/${session}`);
            } catch (e) {}
        }
    } catch (e) { console.error('Error in cleanup interval:', e); }
}, 60000);

process.on('SIGTERM', async () => { try { await fs.remove('./auth_info_baileys'); } catch (e) {} process.exit(0); });
process.on('SIGINT', async () => { try { await fs.remove('./auth_info_baileys'); } catch (e) {} process.exit(0); });
process.on('uncaughtException', (err) => {
    const e = String(err);
    const ignore = ["conflict","not-authorized","Socket connection timeout","rate-overlimit","Connection Closed","Timed Out","Value not found","Stream Errored","Stream Errored (restart required)","statusCode: 515","statusCode: 503"];
    if (!ignore.some(x => e.includes(x))) console.log('Caught exception:', err);
});

export default router;