import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import authRoutes from './routes/auth.js';
import org from './routes/org.js';
import finance from './routes/finance.js';
import reports from './routes/reports.js';
import obligations from './routes/obligations.js';
import admin from './routes/admin.js';
import dashboard from './routes/dashboard.js';
import { authenticate } from './middleware/auth.js';

const app = express();
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: (process.env.CLIENT_ORIGIN || 'http://localhost:3000').split(','), credentials: true }));
app.use(express.json({ limit: '1mb' }));
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

app.get('/api/health', (req, res) => res.json({ ok: true, name: 'DMS API' }));
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false }));
app.use('/api/auth', authRoutes);
app.use('/api', authenticate); // everything below needs a signed-in user; the tenant context is set here
app.use('/api/dashboard', dashboard);
app.use('/api/reports', reports);
for (const router of [org, finance, obligations, admin]) app.use('/api', router);

app.use('/api', (req, res) => res.status(404).json({ message: 'Endpoint not found.' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.name === 'ValidationError') return res.status(400).json({ message: Object.values(err.errors).map((e) => e.message).join(' ') });
  if (err.name === 'CastError') return res.status(400).json({ message: `Invalid value for ${err.path}.` });
  if (err.code === 11000) return res.status(409).json({ message: 'That value already exists.' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ message: status >= 500 ? 'Something went wrong on the server.' : err.message });
});
export default app;
