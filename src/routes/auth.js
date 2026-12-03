import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User, Diocese, RefData, DioceseSettings, AuditLog } from '../models/index.js';
import { als } from '../utils/tenant.js';
import { ah, HttpError, bad } from '../utils/helpers.js';
import { signToken, authenticate, getUserPermissions } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';
import { getSettings, canCreateDues, canActOnBehalf } from '../utils/services.js';
import { VERIFIER_ROLES, REFERENCE } from '../utils/constants.js';

const r = Router();
const shape = async (u, dioceseIdOverride = null) => {
  const activeId = dioceseIdOverride || u.dioceseId;
  const d = await Diocese.findById(activeId).lean();
  const permissions = await getUserPermissions(u, activeId);
  return {
    id: String(u._id), name: u.name, email: u.email, role: u.role,
    unitLevel: u.unitLevel, unitId: u.unitId ? String(u.unitId) : null,
    unitName: u.unitName || (u.unitLevel === 'Diocese' ? d?.name : ''),
    dioceseId: String(activeId), diocese: d?.name, denomination: d?.denomination || 'Catholic',
    currency: d?.currency || '₦', isPlatformAdmin: !!u.isPlatformAdmin, permissions,
  };
};

r.post('/login', ah(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw bad('Enter your email and password.');
  const u = await User.findOne({ email: String(email).toLowerCase() }).select('+passwordHash');
  if (!u || u.status !== 'Active' || !(await bcrypt.compare(password, u.passwordHash))) throw new HttpError(401, 'Incorrect email or password.');
  const d = await Diocese.findById(u.dioceseId).lean();
  if (!d || d.status === 'Suspended') throw new HttpError(403, 'This organization tenant is currently suspended.');
  res.json({ token: signToken(u), user: await shape(u) });
}));

r.post('/register-tenant', ah(async (req, res) => {
  const { organizationName, denomination, code, currency, adminName, email, password } = req.body || {};
  if (!String(organizationName || '').trim()) throw bad('Organization / Diocese name is required.');
  if (!String(adminName || '').trim()) throw bad('Administrator full name is required.');
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail || !cleanEmail.includes('@')) throw bad('Enter a valid administrator email address.');
  if (!password || String(password).length < 8) throw bad('Password must be at least 8 characters.');
  if (await User.exists({ email: cleanEmail })) throw new HttpError(409, 'An account with that email already exists.');

  const diocese = await Diocese.create({
    name: String(organizationName).trim(),
    denomination: String(denomination || 'Catholic').trim() || 'Catholic',
    code: String(code || '').trim(),
    currency: String(currency || '₦').trim() || '₦',
  });

  let adminUser;
  await als.run({ dioceseId: String(diocese._id) }, async () => {
    for (const [key, values] of Object.entries(REFERENCE)) {
      await RefData.create({ key, values });
    }
    await DioceseSettings.create({});
    adminUser = await User.create({
      name: String(adminName).trim(),
      email: cleanEmail,
      passwordHash: await bcrypt.hash(String(password), 10),
      role: 'System Administrator',
      position: 'System Administrator',
      unitLevel: 'Diocese',
      unitName: diocese.name,
      dioceseId: diocese._id,
    });
    await AuditLog.create({
      actor: adminUser.name,
      actorId: adminUser._id,
      actorRole: adminUser.role,
      unitLevel: 'Diocese',
      action: 'registered new multi-tenant organization',
      detail: `${diocese.name} (${diocese.denomination})`,
      module: 'Tenants',
    });
  });

  res.status(201).json({ token: signToken(adminUser), user: await shape(adminUser) });
}));

r.get('/me', authenticate, ah(async (req, res) => {
  const u = await User.findById(req.user.id).lean();
  const s = await getSettings();
  res.json({
    ...(await shape(u, req.user.dioceseId)),
    canDistribute: canCreateDues(s, u.unitLevel),
    canActOnBehalf: canActOnBehalf(s, u.unitLevel),
    canVerify: u.unitLevel === 'Diocese' && VERIFIER_ROLES.includes(u.role),
  });
}));

r.post('/change-password', authenticate, ah(async (req, res) => {
  const { current, next } = req.body || {};
  if (!next || next.length < 8) throw bad('The new password must be at least 8 characters.');
  const u = await User.findById(req.user.id).select('+passwordHash');
  if (!(await bcrypt.compare(current || '', u.passwordHash))) throw bad('Current password is incorrect.');
  u.passwordHash = await bcrypt.hash(next, 10);
  await u.save();
  await audit(req, 'changed their password', u.email, 'Users');
  res.json({ ok: true });
}));

export default r;
