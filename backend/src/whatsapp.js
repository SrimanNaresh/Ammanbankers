import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// WhatsApp for the shop: linked once by scanning a QR code with the phone (like WhatsApp Web).
// The login is kept in uploads/whatsapp-auth, so it survives restarts and deploys.
// The library is loaded only when WhatsApp is used, so the app still runs if it is missing.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUTH = path.resolve(__dirname, '../../uploads/whatsapp-auth');

let sock = null;
let state = 'disconnected'; // disconnected | connecting | qr | connected
let qr = null; // data: URL of the QR code to scan
let me = null; // the linked number
let lastError = null;
let starting = null;

const status = () => ({ state, qr: state === 'qr' ? qr : null, me, error: lastError, linked: fs.existsSync(path.join(AUTH, 'creds.json')) });
export const waStatus = status;

// 10-digit Indian mobile -> 91XXXXXXXXXX; else the digits as given (with country code)
export const waJid = (num) => {
  const n = String(num || '').replace(/\D/g, '');
  const full = n.length === 10 ? `91${n}` : n;
  if (!/^\d{11,15}$/.test(full)) throw Object.assign(new Error('WhatsApp number must be a 10-digit mobile, or with the country code'), { status: 400 });
  return `${full}@s.whatsapp.net`;
};

export async function waConnect() {
  if (state === 'connected' || state === 'qr') return status();
  if (starting) { await starting; return status(); }
  starting = (async () => {
    let lib;
    let QR;
    try {
      lib = await import('@whiskeysockets/baileys');
      QR = (await import('qrcode')).default;
    } catch {
      lastError = 'WhatsApp library is not installed on the server';
      state = 'disconnected';
      return;
    }
    const makeWASocket = lib.default?.default || lib.default || lib.makeWASocket;
    const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } = lib;
    fs.mkdirSync(AUTH, { recursive: true });
    const { state: auth, saveCreds } = await useMultiFileAuthState(AUTH);
    let version;
    try { ({ version } = await fetchLatestBaileysVersion()); } catch { /* use the library's own */ }
    state = 'connecting';
    lastError = null;
    const silent = { level: 'silent', child() { return this; }, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} };
    sock = makeWASocket({ auth, version, logger: silent, printQRInTerminal: false, browser: Browsers?.ubuntu ? Browsers.ubuntu('Amman Bankers') : ['Amman Bankers', 'Chrome', '1.0'],
      markOnlineOnConnect: false, syncFullHistory: false });
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async (u) => {
      if (u.qr) { qr = await QR.toDataURL(u.qr, { margin: 1, width: 260 }); state = 'qr'; }
      if (u.connection === 'open') {
        state = 'connected'; qr = null; lastError = null;
        me = String(sock.user?.id || '').split(/[:@]/)[0] || null;
        console.log(`WhatsApp connected as ${me}`);
      }
      if (u.connection === 'close') {
        const code = u.lastDisconnect?.error?.output?.statusCode;
        sock = null; qr = null;
        if (code === DisconnectReason.loggedOut) {
          // unlinked from the phone: forget the login, a new QR is needed
          fs.rmSync(AUTH, { recursive: true, force: true });
          state = 'disconnected'; me = null; lastError = 'WhatsApp was logged out from the phone';
        } else {
          state = 'disconnected';
          setTimeout(() => waConnect().catch(() => {}), 3000); // network drop / restart required: try again
        }
      }
    });
  })();
  try { await starting; } finally { starting = null; }
  return status();
}

export async function waLogout() {
  try { await sock?.logout(); } catch { /* already gone */ }
  sock = null; qr = null; me = null; state = 'disconnected';
  fs.rmSync(AUTH, { recursive: true, force: true });
  return status();
}

export async function waSend(to, text) {
  if (state !== 'connected' || !sock) throw Object.assign(new Error('WhatsApp is not connected'), { status: 400 });
  const jid = waJid(to);
  const [hit] = await sock.onWhatsApp(jid).catch(() => [null]);
  if (hit && hit.exists === false) throw Object.assign(new Error('This number is not on WhatsApp'), { status: 400 });
  await sock.sendMessage(hit?.jid || jid, { text });
  return { to: jid.split('@')[0] };
}

// A login kept from before: connect again when the server starts
export function waResume() {
  if (fs.existsSync(path.join(AUTH, 'creds.json'))) waConnect().catch((e) => console.error('WhatsApp resume failed', e));
}
