import express from 'express';
import fs from 'fs-extra';
import pino from 'pino';
import QRCode from 'qrcode';
import axios from 'axios';
import {
    makeWASocket, useMultiFileAuthState, makeCacheableSignalKeyStore,
    Browsers, jidNormalizedUser, fetchLatestBaileysVersion, delay, DisconnectReason,
    generateWAMessageFromContent, proto
} from '@whiskeysockets/baileys';
import { uploadSession } from './session-api.js';

const router = express.Router();

// Branding. Set BOT_NAME / SESSION_PREFIX / THUMB_URL to use your own.
const BRAND = process.env.BOT_NAME || 'ʀᴀʙʙɪᴛxᴍᴅ';
const SESSION_PREFIX = process.env.SESSION_PREFIX || 'ʀᴀʙʙɪᴛxᴍᴅ~';
const THUMB_URL = process.env.THUMB_URL || 'https://rabbitapi.zone.id/8jLAG.jpg';
const MAX_RECONNECT_ATTEMPTS = 3;
const SESSION_TIMEOUT = 60000;

const MESSAGE = `*🍁 ʜᴇʟʟᴏ ${BRAND} ᴜsᴇʀ !*

*🔅ᴅᴏ ɴᴏᴛ sʜᴀʀᴇ ʏᴏᴜʀ sᴇssɪᴏɴ-ɪᴅ ᴡɪᴛʜ ᴀɴʏᴏɴᴇ.ᴛʜɪs ɪs ʏᴏᴜʀ sᴇssɪᴏɴ-ɪᴅ ᴜsᴇ ɪᴛ ᴏɴʟʏ ғᴏʀ ʙᴏᴛ ᴅᴇᴘʟᴏʏᴍᴇɴᴛ.🐚*

*🔐ᴛʜᴀɴᴋs ғᴏʀ ᴜsᴇɪɴɢ ${BRAND} !*`;

async function removeFile(FilePath) {
    try {
        if (!fs.existsSync(FilePath)) return false;
        await fs.remove(FilePath);
        return true;
    } catch (e) {
        console.error('Error removing file:', e);
        return false;
    }
}

router.get('/', async (req, res) => {
    const sessionId = Date.now().toString() + Math.random().toString(36).substring(2, 9);
    const dirs = `./qr_sessions/session_${sessionId}`;
    if (!fs.existsSync('./qr_sessions')) await fs.mkdir('./qr_sessions', { recursive: true });

    let qrGenerated = false;
    let sessionCompleted = false;
    let responseSent = false;
    let reconnectAttempts = 0;
    let currentSocket = null;
    let timeoutHandle = null;
    let isCleaningUp = false;

    async function cleanup(reason = 'unknown') {
        if (isCleaningUp) return;
        isCleaningUp = true;

        console.log(`🧹 Cleaning up session ${sessionId} - Reason: ${reason}`);

        if (timeoutHandle) {
            clearTimeout(timeoutHandle);
            timeoutHandle = null;
        }

        if (currentSocket) {
            try {
                currentSocket.ev.removeAllListeners();
                await currentSocket.end();
            } catch (e) {
                console.error('Error closing socket:', e);
            }
            currentSocket = null;
        }

        setTimeout(async () => {
            await removeFile(dirs);
        }, 5000);
    }

    async function initiateSession() {
        if (sessionCompleted || isCleaningUp) {
            console.log('⚠️ Session already completed or cleaning up');
            return;
        }

        if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
            console.log('❌ Max reconnection attempts reached');
            if (!responseSent && !res.headersSent) {
                responseSent = true;
                res.status(503).send({ code: 'Connection failed after multiple attempts' });
            }
            await cleanup('max_reconnects');
            return;
        }

        if (!fs.existsSync(dirs)) await fs.mkdir(dirs, { recursive: true });
        const { state, saveCreds } = await useMultiFileAuthState(dirs);

        try {
            const { version } = await fetchLatestBaileysVersion();

            if (currentSocket) {
                try {
                    currentSocket.ev.removeAllListeners();
                    await currentSocket.end();
                } catch (e) {}
            }

            currentSocket = makeWASocket({
                version,
                logger: pino({ level: 'silent' }),
                browser: Browsers.macOS('Chrome'),
                auth: {
                    creds: state.creds,
                    keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "fatal" }).child({ level: "fatal" })),
                },
                printQRInTerminal: false,
                markOnlineOnConnect: false,
                generateHighQualityLinkPreview: false,
                defaultQueryTimeoutMs: 60000,
                connectTimeoutMs: 60000,
                keepAliveIntervalMs: 30000,
                retryRequestDelayMs: 250,
                maxRetries: 3,
            });

            const sock = currentSocket;

            const handleQRCode = async (qr) => {
                if (qrGenerated || responseSent || sessionCompleted || isCleaningUp) return;
                qrGenerated = true;

                try {
                    const qrDataURL = await QRCode.toDataURL(qr, { errorCorrectionLevel: 'M' });
                    if (!responseSent && !res.headersSent) {
                        responseSent = true;
                        res.send({
                            qr: qrDataURL,
                            message: 'QR Code Generated! Scan with WhatsApp app.',
                            instructions: [
                                '1. Open WhatsApp on your phone',
                                '2. Go to Settings > Linked Devices',
                                '3. Tap "Link a Device"',
                                '4. Scan the QR code above'
                            ]
                        });
                        console.log('📱 QR Code sent to client');
                    }
                } catch (err) {
                    console.error('Error generating QR code:', err);
                    if (!responseSent && !res.headersSent) {
                        responseSent = true;
                        res.status(500).send({ code: 'Failed to generate QR code' });
                    }
                    await cleanup('qr_error');
                }
            };

            sock.ev.on('connection.update', async (update) => {
                if (isCleaningUp) return;

                const { connection, lastDisconnect, qr, isNewLogin } = update;

                if (qr && !qrGenerated && !sessionCompleted) {
                    await handleQRCode(qr);
                }

                if (connection === 'open') {
                    if (sessionCompleted) return;
                    sessionCompleted = true;

                    try {
                        const credsFile = `${dirs}/creds.json`;
                        if (fs.existsSync(credsFile)) {
                            console.log('📄 Uploading creds.json to API...');
                            const credsText = await fs.readFile(credsFile, 'utf-8');
                            const myNumber = String(sock.authState.creds.me?.id || '').split(':')[0].split('@')[0];
                            const sessionFileId = await uploadSession(credsText, myNumber);
                            console.log('✅ Session uploaded to API, ID:', sessionFileId);

                            const userJid = Object.keys(sock.authState.creds.me || {}).length > 0
                                ? jidNormalizedUser(sock.authState.creds.me.id)
                                : null;

                            if (userJid) {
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
                            }

                            await delay(1000);
                        }
                    } catch (err) {
                        console.error('Error sending session:', err);
                    } finally {
                        await cleanup('session_complete');
                    }
                }

                if (isNewLogin) console.log('🔐 New login via QR code');

                if (connection === 'close') {
                    if (sessionCompleted || isCleaningUp) {
                        console.log('✅ Session completed, not reconnecting');
                        await cleanup('already_complete');
                        return;
                    }

                    const statusCode = lastDisconnect?.error?.output?.statusCode;
                    const reason = lastDisconnect?.error?.output?.payload?.error;

                    console.log(`❌ Connection closed - Status: ${statusCode}, Reason: ${reason}`);

                    if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
                        console.log('❌ Logged out or invalid session');
                        if (!responseSent && !res.headersSent) {
                            responseSent = true;
                            res.status(401).send({ code: 'Invalid QR scan or session expired' });
                        }
                        await cleanup('logged_out');
                    } else if (qrGenerated && !sessionCompleted) {
                        reconnectAttempts++;
                        console.log(`🔁 Reconnection attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS}`);
                        await delay(2000);
                        await initiateSession();
                    } else {
                        await cleanup('connection_closed');
                    }
                }
            });

            sock.ev.on('creds.update', saveCreds);

            timeoutHandle = setTimeout(async () => {
                if (!sessionCompleted && !isCleaningUp) {
                    console.log('⏰ QR generation timeout');
                    if (!responseSent && !res.headersSent) {
                        responseSent = true;
                        res.status(408).send({ code: 'QR generation timeout' });
                    }
                    await cleanup('timeout');
                }
            }, SESSION_TIMEOUT);

        } catch (err) {
            console.error('❌ Error initializing session:', err);
            if (!responseSent && !res.headersSent) {
                responseSent = true;
                res.status(503).send({ code: 'Service Unavailable' });
            }
            await cleanup('init_error');
        }
    }

    await initiateSession();
});

setInterval(async () => {
    try {
        if (!fs.existsSync('./qr_sessions')) return;
        const sessions = await fs.readdir('./qr_sessions');
        const now = Date.now();
        for (const session of sessions) {
            const sessionPath = `./qr_sessions/${session}`;
            try {
                const stats = await fs.stat(sessionPath);
                if (now - stats.mtimeMs > 300000) {
                    console.log(`🗑️ Removing old session: ${session}`);
                    await fs.remove(sessionPath);
                }
            } catch (e) {}
        }
    } catch (e) {
        console.error('Error in cleanup interval:', e);
    }
}, 60000);

process.on('uncaughtException', (err) => {
    const e = String(err);
    const ignore = [
        "conflict", "not-authorized", "Socket connection timeout",
        "rate-overlimit", "Connection Closed", "Timed Out",
        "Value not found", "Stream Errored", "Stream Errored (restart required)",
        "statusCode: 515", "statusCode: 503"
    ];
    if (!ignore.some(x => e.includes(x))) {
        console.log('Caught exception:', err);
    }
});

export default router;