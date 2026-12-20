import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import userRoutes from './routes/users.js';
import accessRoutes from './routes/access.js';
import companyRoutes from './routes/company.js';
import customerRoutes from './routes/customers.js';
import loanRoutes from './routes/loans.js';
import collectionRoutes from './routes/collections.js';
import paymentRoutes from './routes/payments.js';
import interestRateRoutes from './routes/interestRates.js';
import loanNoRoutes from './routes/loanNo.js';
import renewalRoutes from './routes/renewals.js';
import closureRoutes from './routes/closures.js';
import reportRoutes from './routes/reports.js';
import billingRoutes from './routes/billing.js';
import notificationRoutes from './routes/notifications.js';
import notesRoutes from './routes/notes.js';
import whatsappRoutes from './routes/whatsapp.js';
import { waResume } from './whatsapp.js';
import { startNotifyJob } from './notifyJob.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' })); // customer photo + up to 3 ID proof photos

const origins = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use((req, res, next) => {
  const o = req.headers.origin;
  if (o && origins.includes(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/users', userRoutes);
app.use('/api/menu-access', accessRoutes);
app.use('/api/company', companyRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/loans', loanRoutes);
app.use('/api/collections', collectionRoutes);
app.use('/api/collections', paymentRoutes); // Receive Payment, Payment History
app.use('/api/interest-rates', interestRateRoutes);
app.use('/api/loan-no', loanNoRoutes);
app.use('/api/renewals', renewalRoutes);
app.use('/api/closures', closureRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/notes', notesRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// React PWA build
const dist = path.resolve(__dirname, '../../frontend/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, {
    setHeaders(res, file) {
      const name = path.basename(file);
      if (name === 'sw.js' || name === 'index.html' || name.endsWith('.webmanifest') || name.startsWith('workbox-')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (file.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  }));
  app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(dist, 'index.html'));
  });
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

const port = Number(process.env.PORT || 5220);
const host = process.env.HOST || '127.0.0.1';
app.listen(port, host, () => {
  console.log(`Amman Bankers API on http://${host}:${port}`);
  waResume(); // WhatsApp linked before: connect again
  startNotifyJob(); // notifications on WhatsApp every day at 11 AM
});
