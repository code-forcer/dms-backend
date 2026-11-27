import 'dotenv/config';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import * as M from './models/index.js';
import { als } from './utils/tenant.js';
import { REFERENCE } from './utils/constants.js';

/**
 * Non-destructive production bootstrap:
 * - Creates the Diocese tenant if none exists yet.
 * - Ensures configurable RefData lists & safe DioceseSettings exist.
 * - Creates the initial System Administrator account ONLY when zero users exist.
 * Never drops existing collections or inserts fake demo records.
 */
await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dms');
await Promise.all(Object.values(M).map((m) => m.syncIndexes?.()));

let diocese = await M.Diocese.findOne();
if (!diocese) {
  diocese = await M.Diocese.create({
    name: process.env.DIOCESE_NAME || 'Catholic Diocese of Ikot Ekpene',
    code: process.env.DIOCESE_CODE || 'IKE',
    currency: process.env.DIOCESE_CURRENCY || '₦',
  });
  console.log(`Created Diocese tenant: ${diocese.name}`);
} else {
  console.log(`Using existing Diocese tenant: ${diocese.name}`);
}

await als.run({ dioceseId: String(diocese._id) }, async () => {
  for (const [key, values] of Object.entries(REFERENCE)) {
    const exists = await M.RefData.exists({ key });
    if (!exists) await M.RefData.create({ key, values });
  }
  if (!(await M.DioceseSettings.exists({}))) {
    await M.DioceseSettings.create({});
  }

  const userCount = await M.User.countDocuments();
  if (userCount === 0) {
    const email = (process.env.ADMIN_EMAIL || 'admin@diocese.org').toLowerCase();
    const rawPassword = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
    const name = process.env.ADMIN_NAME || 'System Administrator';
    await M.User.create({
      name,
      email,
      passwordHash: await bcrypt.hash(rawPassword, 10),
      role: 'System Administrator',
      position: 'System Administrator',
      unitLevel: 'Diocese',
      unitName: 'Diocese',
      dioceseId: diocese._id,
    });
    await M.AuditLog.create({ actor: 'Bootstrap', action: 'initialized production tenant', detail: email, module: 'System' });
    console.log('\nInitial System Administrator created:');
    console.log(`  Email:    ${email}`);
    console.log(`  Password: ${rawPassword}`);
    console.log('  (Change this password immediately after signing in.)');
  } else {
    console.log(`Existing users preserved (${userCount} user account(s) found).`);
  }
});

await mongoose.disconnect();
