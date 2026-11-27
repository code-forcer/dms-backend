import 'dotenv/config';
import mongoose from 'mongoose';
import app from './app.js';

const { MONGODB_URI = 'mongodb://127.0.0.1:27017/dms', PORT = 5000 } = process.env;
if (!process.env.JWT_SECRET) { console.error('JWT_SECRET is not set. Copy .env.example to .env first.'); process.exit(1); }
mongoose.connect(MONGODB_URI, {
  maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE) || 10,
  minPoolSize: 1,
  serverSelectionTimeoutMS: 10000,
}).then(() => {
  console.log('MongoDB connected');
  app.listen(PORT, () => console.log(`DMS API running on http://localhost:${PORT}`));
}).catch((e) => { console.error('MongoDB connection failed:', e.message); process.exit(1); });
