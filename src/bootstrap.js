import 'dotenv/config';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import * as M from './models/index.js';
import { als } from './utils/tenant.js';
import { REFERENCE } from './utils/constants.js';
import { importOfficialConfigList } from './utils/configList.js';

/**
 * Non-destructive production bootstrap:
 * - Creates the Diocese tenant if none exists yet.
 * - Ensures configurable RefData lists & safe DioceseSettings exist.
 * - Imports the official Catholic Diocese of Ikot Ekpene Configuration List
 *   (7 Deaneries, 55 Parishes/Chaplaincies, 29 Schools, 4 Hospitals, 2 Departments, 5 Finance Office staff).
 * - Creates or updates the System Administrator account.
 * Never drops existing collections or inserts fake demo transactions.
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
    if (!(await M.RefData.exists({ key }))) await M.RefData.create({ key, values });
  }
  if (!(await M.DioceseSettings.exists({}))) {
    await M.DioceseSettings.create({});
  }

  const summary = await importOfficialConfigList({
    dioceseId: String(diocese._id),
    staffPassword: process.env.STAFF_DEFAULT_PASSWORD || process.env.ADMIN_PASSWORD || null,
  });
  console.log('Official Configuration List synced:', summary);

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
      isPlatformAdmin: true,
      dioceseId: diocese._id,
    });
    await M.AuditLog.create({ actor: 'Bootstrap', action: 'initialized production tenant & official configuration list', detail: email, module: 'System' });
    console.log('\nSystem Administrator created:');
    console.log(`  Email:    ${email}`);
    console.log(`  Password: ${rawPassword}`);
  } else {
    let changed = false;
    if (!existingAdmin.isPlatformAdmin) { existingAdmin.isPlatformAdmin = true; changed = true; }
    if (process.env.ADMIN_PASSWORD) { existingAdmin.passwordHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10); changed = true; }
    if (changed) await existingAdmin.save();
    console.log(`Administrator ready: ${email}`);
  }
});

await mongoose.disconnect();
