import 'dotenv/config'

import express from 'express';
import bodyParser from 'body-parser';
import path from 'path';
import { fileURLToPath } from 'url';

import qrRouter from './qr.js';
import pairRouter from './pair.js';

const app = express();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 8000;

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(__dirname));

// Pairing and QR endpoints used by the pages
app.use('/qr', qrRouter);     // GET /qr        → QR code (data URL)
app.use('/code', pairRouter); // GET /code?number=  → pair code

// Pages
app.get('/pair', (req, res) => res.sendFile(path.join(__dirname, 'pair.html')));
app.get('/qrpage', (req, res) => res.sendFile(path.join(__dirname, 'qr.html')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'main.html')));

app.listen(PORT, () => {
    console.log(`RabbitXMD pair server running on http://localhost:${PORT}`);
});

export default app;
