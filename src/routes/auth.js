import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User, Diocese } from '../models/index.js';
import { ah, HttpError, bad } from '../utils/helpers.js';
import { signToken, authenticate, getUserPermissions } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';
import { getSettings, canCreateDues, canActOnBehalf } from '../utils/services.js';
import { VERIFIER_ROLES } from '../utils/constants.js';

const r = Router();
const shape = async (u) => {
  const d = await Diocese.findById(u.dioceseId).lean();
  const permissions = await getUserPermissions(u);
  return { id: String(u._id), name: u.name, email: u.email, role: u.role, unitLevel: u.unitLevel, unitId: u.unitId ? String(u.unitId) : null, unitName: u.unitName || (u.unitLevel === 'Diocese' ? d?.name : ''), diocese: d?.name, currency: d?.currency || '₦', permissions };
};
r.post('/login', ah(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw bad('Enter your email and password.');
  const u = await User.findOne({ email: String(email).toLowerCase() }).select('+passwordHash');
  if (!u || u.status !== 'Active' || !(await bcrypt.compare(password, u.passwordHash))) throw new HttpError(401, 'Incorrect email or password.');
  res.json({ token: signToken(u), user: await shape(u) });
}));
r.get('/me', authenticate, ah(async (req, res) => {
  const u = await User.findById(req.user.id).lean();
  const s = await getSettings();
  res.json({
    ...(await shape(u)),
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
