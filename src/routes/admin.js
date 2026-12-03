import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User, RolePermission, Diocese, DioceseSettings, RefData, AuditLog, InventoryItem, Sale, Assessment, Obligation, Deanery, Parish, Station, School, Hospital, Society } from '../models/index.js';
import { crud } from '../utils/crud.js';
import { als } from '../utils/tenant.js';
import { ah, bad, forbidden, notFound, isDiocese, round2, clean, escapeRx } from '../utils/helpers.js';
import { audit } from '../utils/audit.js';
import { requireDiocese, requirePerm, hasPerm, requirePlatformAdmin, signToken } from '../middleware/auth.js';
import { getSettings, canCreateDues, canActOnBehalf, refValues } from '../utils/services.js';
import { LEVELS, ROLES, DENOMINATIONS, REFERENCE } from '../utils/constants.js';
import { PERMISSIONS, buildRoleMatrix, filterValidPerms } from '../utils/permissions.js';
import { importOfficialConfigList } from '../utils/configList.js';

const r = Router();
const dioOnly = (req) => isDiocese(req.user);

// ---------- Financial authority & delegation
const PRESETS = {
  'Diocese Only': { Deanery: false, Parish: false, Station: false },
  'Diocese + Deaneries': { Deanery: true, Parish: false, Station: false },
  'Diocese + Deaneries + Parishes': { Deanery: true, Parish: true, Station: false },
  'Diocese + Deaneries + Parishes + Stations': { Deanery: true, Parish: true, Station: true },
};
r.get('/settings/financial-authority', ah(async (req, res) => {
  const s = (await getSettings()).toObject();
  res.json({ ...s, canDistribute: canCreateDues(s, req.user.unitLevel), canActOnBehalf: canActOnBehalf(s, req.user.unitLevel), presets: PRESETS });
}));
r.put('/settings/financial-authority', requireDiocese, ah(async (req, res) => {
  const s = await getSettings();
  const b = req.body || {};
  if (typeof b.financialDelegationEnabled === 'boolean') s.financialDelegationEnabled = b.financialDelegationEnabled;
  if (b.delegationMode) {
    s.delegationMode = b.delegationMode;
    if (PRESETS[b.delegationMode]) s.delegationMatrix = { ...PRESETS[b.delegationMode] };
  }
  if (b.delegationMatrix && b.delegationMode === 'Custom') s.delegationMatrix = { Deanery: !!b.delegationMatrix.Deanery, Parish: !!b.delegationMatrix.Parish, Station: !!b.delegationMatrix.Station };
  if (b.actOnBehalfMatrix) s.actOnBehalfMatrix = { Deanery: !!b.actOnBehalfMatrix.Deanery, Parish: !!b.actOnBehalfMatrix.Parish, Station: !!b.actOnBehalfMatrix.Station };
  if (typeof b.approvalRequired === 'boolean') s.approvalRequired = b.approvalRequired;
  if (typeof b.paymentVerificationRequired === 'boolean') s.paymentVerificationRequired = b.paymentVerificationRequired;
  s.updatedBy = req.user.name;
  await s.save(); // non-destructive: nothing existing is touched (FR-DEL-004)
  await audit(req, 'changed financial authority settings', `delegation ${s.financialDelegationEnabled ? 'ON' : 'OFF'}, mode: ${s.delegationMode}, act-on-behalf: D=${!!s.actOnBehalfMatrix?.Deanery} P=${!!s.actOnBehalfMatrix?.Parish} S=${!!s.actOnBehalfMatrix?.Station}`, 'Settings');
  res.json({ ...s.toObject(), presets: PRESETS });
}));
r.get('/system-config', requirePerm('config.manage'), ah(async (req, res) => {
  const d = await Diocese.findById(req.user.dioceseId).lean();
  res.json({ diocese: d, denominations: DENOMINATIONS });
}));
r.put('/system-config', requirePerm('config.manage'), ah(async (req, res) => {
  const d = await Diocese.findById(req.user.dioceseId);
  if (!d) throw notFound();
  const { name, denomination, code, currency } = req.body || {};
  if (name !== undefined) { if (!String(name).trim()) throw bad('Organization / Diocese name is required.'); d.name = String(name).trim(); }
  if (denomination !== undefined) { if (!String(denomination).trim()) throw bad('Denomination is required.'); d.denomination = String(denomination).trim(); }
  if (code !== undefined) d.code = String(code).trim();
  if (currency !== undefined) { if (!String(currency).trim()) throw bad('Currency symbol is required.'); d.currency = String(currency).trim(); }
  await d.save();
  await audit(req, 'updated organization configuration', `${d.name} (${d.denomination}, ${d.currency})`, 'Configuration');
  res.json({ diocese: d });
}));

// ---------- Multi-tenancy (Platform Super Admin)
r.get('/tenants', requirePlatformAdmin, ah(async (req, res) => {
  const [list, users, deaneries, parishes] = await Promise.all([
    Diocese.find().sort({ createdAt: 1 }).lean(),
    User.aggregate([{ $group: { _id: '$dioceseId', count: { $sum: 1 } } }]),
    Deanery.collection.aggregate([{ $group: { _id: '$dioceseId', count: { $sum: 1 } } }]).toArray(),
    Parish.collection.aggregate([{ $group: { _id: '$dioceseId', count: { $sum: 1 } } }]).toArray(),
  ]);
  const toMap = (arr) => Object.fromEntries(arr.map((x) => [String(x._id), x.count]));
  const um = toMap(users), dm = toMap(deaneries), pm = toMap(parishes);
  res.json({
    denominations: DENOMINATIONS,
    tenants: list.map((d) => ({
      ...d,
      userCount: um[String(d._id)] || 0,
      deaneryCount: dm[String(d._id)] || 0,
      parishCount: pm[String(d._id)] || 0,
      current: String(d._id) === req.user.dioceseId,
    })),
  });
}));

r.post('/tenants', requirePlatformAdmin, ah(async (req, res) => {
  const { organizationName, denomination, code, currency, adminName, email, password } = req.body || {};
  if (!String(organizationName || '').trim()) throw bad('Organization / Diocese name is required.');
  if (!String(adminName || '').trim()) throw bad('Administrator full name is required.');
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail || !cleanEmail.includes('@')) throw bad('Enter a valid administrator email.');
  if (!password || String(password).length < 8) throw bad('Administrator password must be at least 8 characters.');
  if (await User.exists({ email: cleanEmail })) throw bad('An account with that email already exists.');

  const tenant = await Diocese.create({
    name: String(organizationName).trim(),
    denomination: String(denomination || 'Catholic').trim() || 'Catholic',
    code: String(code || '').trim(),
    currency: String(currency || '₦').trim() || '₦',
  });

  await als.run({ dioceseId: String(tenant._id) }, async () => {
    for (const [key, values] of Object.entries(REFERENCE)) {
      await RefData.create({ key, values });
    }
    await DioceseSettings.create({});
    await User.create({
      name: String(adminName).trim(),
      email: cleanEmail,
      passwordHash: await bcrypt.hash(String(password), 10),
      role: 'System Administrator',
      position: 'System Administrator',
      unitLevel: 'Diocese',
      unitName: tenant.name,
      dioceseId: tenant._id,
    });
    await AuditLog.create({
      actor: req.user.name,
      actorId: req.user.id,
      actorRole: req.user.role,
      unitLevel: 'Diocese',
      action: 'provisioned new organization tenant',
      detail: `${tenant.name} (${tenant.denomination})`,
      module: 'Tenants',
    });
  });

  await audit(req, 'provisioned new organization tenant', `${tenant.name} (${tenant.denomination})`, 'Tenants');
  res.status(201).json(tenant);
}));

r.put('/tenants/:id', requirePlatformAdmin, ah(async (req, res) => {
  const tenant = await Diocese.findById(req.params.id);
  if (!tenant) throw notFound();
  const { name, denomination, code, currency, status } = req.body || {};
  if (name !== undefined) { if (!String(name).trim()) throw bad('Organization name is required.'); tenant.name = String(name).trim(); }
  if (denomination !== undefined) tenant.denomination = String(denomination).trim() || 'Catholic';
  if (code !== undefined) tenant.code = String(code).trim();
  if (currency !== undefined) tenant.currency = String(currency).trim() || '₦';
  if (status !== undefined) {
    if (!['Active', 'Suspended'].includes(status)) throw bad('Invalid status.');
    if (String(tenant._id) === req.user.dioceseId && status === 'Suspended') throw bad('You cannot suspend the workspace you are currently signed into.');
    tenant.status = status;
  }
  await tenant.save();
  await audit(req, 'updated tenant organization', `${tenant.name} (${tenant.status})`, 'Tenants');
  res.json(tenant);
}));

r.post('/tenants/:id/switch', requirePlatformAdmin, ah(async (req, res) => {
  const tenant = await Diocese.findById(req.params.id).lean();
  if (!tenant) throw notFound();
  if (tenant.status === 'Suspended') throw bad('Cannot switch into a suspended organization.');
  const u = await User.findById(req.user.id).lean();
  res.json({ token: signToken(u, tenant._id), diocese: tenant });
}));
r.post('/system-config/sync-official', requirePerm('config.manage'), ah(async (req, res) => {
  const summary = await importOfficialConfigList({
    dioceseId: req.user.dioceseId,
    staffPassword: process.env.STAFF_DEFAULT_PASSWORD || 'Password123!',
  });
  await audit(req, 'synced official Diocese configuration list', `Deaneries +${summary.deaneries}, Parishes +${summary.parishes}, Schools +${summary.schools}, Hospitals +${summary.hospitals}, Staff +${summary.staff}`, 'Configuration');
  res.json({ ok: true, summary });
}));
r.post('/system-config/import-official', requirePerm('config.manage'), ah(async (req, res) => {
  const counts = await importOfficialConfigList({ dioceseId: req.user.dioceseId });
  const totalAdded = Object.values(counts).reduce((a, n) => a + n, 0);
  await audit(req, 'imported official configuration list', `${totalAdded} record(s) added`, 'Configuration');
  res.json({ counts, totalAdded });
}));
r.get('/settings/delegated-activity', requireDiocese, ah(async (req, res) => {
  const rows = await Obligation.aggregate([
    { $match: { createdByLevel: { $ne: 'Diocese' }, parentObligationId: { $exists: true } } },
    { $group: { _id: { l: '$createdByLevel', i: '$createdById', n: '$createdByName' }, count: { $sum: 1 }, total: { $sum: '$assessedAmount' }, pending: { $sum: { $cond: ['$pendingApproval', 1, 0] } } } },
    { $sort: { total: -1 } },
  ]);
  res.json(rows.map((x) => ({ level: x._id.l, unitName: x._id.n, count: x.count, total: round2(x.total), pending: x.pending })));
}));
r.get('/settings/approvals', requireDiocese, ah(async (req, res) => {
  const assessments = await Assessment.find({ status: 'Pending Approval' }).lean();
  const pend = await Obligation.find({ pendingApproval: true }).lean();
  const g = {};
  for (const o of pend) { const k = String(o.parentObligationId); (g[k] ||= { parentObligationId: k, title: o.title, createdByName: o.createdByName, createdByLevel: o.createdByLevel, items: [], total: 0 }); g[k].items.push(o); g[k].total = round2(g[k].total + o.assessedAmount); }
  res.json({ assessments, groups: Object.values(g) });
}));

// ---------- Users & Permissions
r.get('/permissions', requirePerm('users.manage'), ah(async (req, res) => {
  const docs = await RolePermission.find().lean();
  res.json({ catalog: PERMISSIONS, rolePermissions: buildRoleMatrix(docs) });
}));
r.put('/permissions/role', requirePerm('users.manage'), ah(async (req, res) => {
  const { role, permissions } = req.body || {};
  if (!ROLES.includes(role)) throw bad('Choose a valid role.');
  const cleanPerms = filterValidPerms(permissions);
  if (role === 'System Administrator' && !cleanPerms.includes('users.manage')) cleanPerms.push('users.manage');
  await RolePermission.findOneAndUpdate(
    { dioceseId: req.user.dioceseId, role },
    { $set: { permissions: cleanPerms, updatedBy: req.user.name } },
    { upsert: true, new: true }
  );
  await audit(req, 'updated role permissions', `${role} (${cleanPerms.length} permissions)`, 'Permissions');
  res.json({ role, permissions: cleanPerms });
}));
r.get('/users', requirePerm('users.manage'), ah(async (req, res) => {
  const f = {};
  if (req.query.q) { const rx = new RegExp(escapeRx(req.query.q), 'i'); f.$or = [{ name: rx }, { email: rx }, { role: rx }, { unitName: rx }]; }
  res.json(await User.find(f).sort({ name: 1 }).lean());
}));
async function unitFor(b) {
  if (b.unitLevel === 'Diocese') return { unitId: undefined, unitName: 'Diocese' };
  const M = { Deanery, Parish, Station, Society, School, Hospital }[b.unitLevel];
  const u = M && b.unitId && (await M.findById(b.unitId).lean());
  if (!u) throw bad('Choose the unit this user belongs to.');
  return { unitId: u._id, unitName: u.name };
}
r.post('/users', requirePerm('users.manage'), ah(async (req, res) => {
  const b = clean(req.body, ['passwordHash']);
  if (!b.password || b.password.length < 8) throw bad('Set a password of at least 8 characters.');
  if (!LEVELS.includes(b.unitLevel) || !ROLES.includes(b.role)) throw bad('Choose a valid role and unit level.');
  if (b.grantedPermissions !== undefined) b.grantedPermissions = filterValidPerms(b.grantedPermissions);
  if (b.revokedPermissions !== undefined) b.revokedPermissions = filterValidPerms(b.revokedPermissions);
  const u = await User.create({ ...b, ...(await unitFor(b)), passwordHash: await bcrypt.hash(b.password, 10), dioceseId: req.user.dioceseId });
  await audit(req, 'created a user account', `${u.name} (${u.role})`, 'Users');
  res.status(201).json(u);
}));
r.put('/users/:id', requirePerm('users.manage'), ah(async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u) throw notFound();
  const b = clean(req.body, ['passwordHash']);
  if (b.unitLevel) Object.assign(b, await unitFor({ ...u.toObject(), ...b }));
  if (b.password) { if (b.password.length < 8) throw bad('Password must be at least 8 characters.'); u.passwordHash = await bcrypt.hash(b.password, 10); }
  if (String(u._id) === req.user.id && b.status === 'Inactive') throw bad('You cannot deactivate your own account.');
  if (b.grantedPermissions !== undefined) b.grantedPermissions = filterValidPerms(b.grantedPermissions);
  if (b.revokedPermissions !== undefined) b.revokedPermissions = filterValidPerms(b.revokedPermissions);
  delete b.password;
  u.set(b); await u.save();
  await audit(req, 'updated a user account', `${u.name} (${u.role})`, 'Users');
  res.json(u);
}));
r.delete('/users/:id', requirePerm('users.manage'), ah(async (req, res) => {
  if (req.params.id === req.user.id) throw bad('You cannot delete your own account.');
  const u = await User.findByIdAndDelete(req.params.id);
  if (!u) throw notFound();
  await audit(req, 'deleted a user account', u.name, 'Users');
  res.json({ ok: true });
}));
r.get('/roles', (req, res) => res.json({ roles: ROLES, levels: LEVELS }));

// ---------- Audit log (append-only: no update/delete is exposed)
r.get('/audit-log', requirePerm('audit.read'), ah(async (req, res) => {
  const f = {};
  if (req.query.module) f.module = req.query.module;
  if (req.query.unitId) f.unitId = req.query.unitId;
  if (req.query.from || req.query.to) f.time = { ...(req.query.from && { $gte: new Date(req.query.from) }), ...(req.query.to && { $lte: new Date(req.query.to + 'T23:59:59') }) };
  if (req.query.q) { const rx = new RegExp(escapeRx(req.query.q), 'i'); f.$or = [{ actor: rx }, { action: rx }, { detail: rx }]; }
  res.json(await AuditLog.find(f).sort({ time: -1 }).limit(+req.query.limit || 300).lean());
}));

// ---------- Church store (permission-gated across all org levels)
r.use('/inventory', crud(InventoryItem, {
  module: 'Store', search: ['name', 'sku', 'category'], filters: ['category'], sort: { name: 1 },
  canRead: (req) => hasPerm(req.user, 'store.view', 'store.pos', 'store.inventory'),
  canWrite: (req) => hasPerm(req.user, 'store.inventory'),
  async prepare(req, body, existing) {
    if (body.sku) { const dup = await InventoryItem.findOne({ sku: body.sku, _id: { $ne: existing?._id } }); if (dup) throw bad('Another item already uses that SKU.'); }
    return body;
  },
}));
r.get('/inventory-summary', requirePerm('store.view', 'store.pos', 'store.inventory'), ah(async (req, res) => {
  const items = await InventoryItem.find().lean();
  res.json({ items: items.length, lowStock: items.filter((i) => i.stock <= i.reorder).length, value: round2(items.reduce((a, i) => a + i.price * i.stock, 0)) });
}));
/** FR-POS-001: sale + stock decrement is all-or-nothing (conditional decrements with compensation on failure). */
r.post('/sales', requirePerm('store.pos'), ah(async (req, res) => {
  const lines = (req.body.items || []).map((l) => ({ itemId: l.itemId, qty: Math.floor(+l.qty) })).filter((l) => l.qty > 0);
  if (!lines.length) throw bad('Add at least one item to the cart.');
  const items = await InventoryItem.find({ _id: { $in: lines.map((l) => l.itemId) } }).lean();
  const byId = Object.fromEntries(items.map((i) => [String(i._id), i]));
  const snapshot = lines.map((l) => { const i = byId[String(l.itemId)]; if (!i) throw bad('An item in the cart no longer exists.'); return { itemId: i._id, name: i.name, price: i.price, qty: l.qty }; });
  const applied = [];
  try {
    for (const l of snapshot) {
      const ok = await InventoryItem.updateOne({ _id: l.itemId, stock: { $gte: l.qty } }, { $inc: { stock: -l.qty } });
      if (!ok.modifiedCount) throw bad(`Not enough stock for ${l.name}.`);
      applied.push(l);
    }
    const subtotal = round2(snapshot.reduce((a, l) => a + l.price * l.qty, 0));
    const discount = Math.max(+req.body.discount || 0, 0);
    const sale = await Sale.create({ customer: req.body.customer || 'Walk-in customer', payment: req.body.payment || 'Cash', items: snapshot, subtotal, discount, total: Math.max(round2(subtotal - discount), 0), soldBy: req.user.name });
    await audit(req, 'completed a sale', `₦${sale.total} - ${snapshot.length} item(s)`, 'Store');
    res.status(201).json(sale);
  } catch (e) {
    for (const l of applied) await InventoryItem.updateOne({ _id: l.itemId }, { $inc: { stock: l.qty } });
    throw e;
  }
}));
r.get('/sales', requirePerm('store.view', 'store.pos', 'store.inventory'), ah(async (req, res) => res.json(await Sale.find().sort({ time: -1 }).limit(300).lean())));
r.get('/sales/:id', requirePerm('store.view', 'store.pos', 'store.inventory'), ah(async (req, res) => { const s = await Sale.findById(req.params.id).lean(); if (!s) throw notFound(); res.json(s); }));
export default r;
