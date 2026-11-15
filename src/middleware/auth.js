import jwt from 'jsonwebtoken';
import { User, RolePermission } from '../models/index.js';
import { als } from '../utils/tenant.js';
import { HttpError, isDiocese, forbidden } from '../utils/helpers.js';
import { VERIFIER_ROLES } from '../utils/constants.js';
import { resolvePermissions } from '../utils/permissions.js';

export const signToken = (u) => jwt.sign({ id: u._id, d: u.dioceseId }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '12h' });

export async function getUserPermissions(u) {
  const roleDocs = await RolePermission.find({ dioceseId: u.dioceseId }).lean();
  return resolvePermissions(u, roleDocs);
}

export async function authenticate(req, res, next) {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) throw new HttpError(401, 'Sign in to continue.');
    let p;
    try { p = jwt.verify(token, process.env.JWT_SECRET); } catch { throw new HttpError(401, 'Your session has expired. Sign in again.'); }
    const u = await User.findById(p.id).lean();
    if (!u || u.status !== 'Active') throw new HttpError(401, 'This account is not active.');
    const permissions = await getUserPermissions(u);
    req.user = {
      id: String(u._id), name: u.name, email: u.email, role: u.role,
      unitLevel: u.unitLevel, unitId: u.unitId ? String(u.unitId) : null, unitName: u.unitName,
      dioceseId: String(u.dioceseId), permissions,
    };
    als.run({ dioceseId: req.user.dioceseId }, next);
  } catch (e) { next(e); }
}

export const hasPerm = (u, ...perms) => perms.some((p) => u?.permissions?.includes(p));
export const requirePerm = (...perms) => (req, res, next) =>
  (hasPerm(req.user, ...perms) ? next() : next(forbidden('You do not have permission to perform this action.')));

export const requireDiocese = (req, res, next) => (isDiocese(req.user) ? next() : next(forbidden('Only Diocese-level users can do this.')));
export const canVerify = (u) => (isDiocese(u) && VERIFIER_ROLES.includes(u.role)) || hasPerm(u, 'obligations.verify');
export const requireVerifier = (req, res, next) => (canVerify(req.user) ? next() : next(forbidden('Only the Diocese accountant or finance roles can verify payments.')));
