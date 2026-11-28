import 'dotenv/config';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import * as M from './models/index.js';
import { als } from './utils/tenant.js';
import { ensureOfficialDioceseConfig } from './utils/dioceseConfigData.js';

/**
 * Non-destructive production bootstrap:
 * - Ensures the Diocese tenant, configurable RefData lists, safe DioceseSettings,
 *   and the official Catholic Diocese of Ikot Ekpene Configuration List (7 Deaneries,
 *   55 Parishes/Chaplaincies, 29 Schools, 4 Hospitals, and 5 Finance Office staff) exist.
 * - Ensures the System Administrator account exists.
 * Never drops existing collections or inserts fake demo transactions.
 */
await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dms');
await Promise.all(Object.values(M).map((m) => m.syncIndexes?.()));

const { diocese, summary } = await ensureOfficialDioceseConfig({
  defaultStaffPassword: process.env.STAFF_DEFAULT_PASSWORD || 'Password123!',
});
console.log(`Diocese tenant ready: ${diocese.name}`);
console.log('Official Configuration List synced:', summary);

await als.run({ dioceseId: String(diocese._id) }, async () => {
  const email = (process.env.ADMIN_EMAIL || 'admin@dms.org').toLowerCase();
  const existingAdmin = await M.User.findOne({ email });
  if (!existingAdmin) {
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
    await M.AuditLog.create({ actor: 'Bootstrap', action: 'initialized production tenant & official configuration list', detail: email, module: 'System' });
    console.log('\nSystem Administrator created:');
    console.log(`  Email:    ${email}`);
    console.log(`  Password: ${rawPassword}`);
  } else if (process.env.ADMIN_PASSWORD) {
    existingAdmin.passwordHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
    await existingAdmin.save();
    console.log(`\nUpdated password for existing administrator: ${email}`);
  } else {
    console.log(`Existing administrator preserved: ${email}`);
  }
});

await mongoose.disconnect();
