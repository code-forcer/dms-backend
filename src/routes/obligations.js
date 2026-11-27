import { Router } from 'express';
import { Assessment, Obligation, ObligationPayment, Deanery, Parish, Station, Society, VoluntaryContribution } from '../models/index.js';
import { ah, bad, forbidden, notFound, isDiocese, round2, uid, clean } from '../utils/helpers.js';
import { audit } from '../utils/audit.js';
import { requireVerifier, requireDiocese } from '../middleware/auth.js';
import { CHILD_LEVEL } from '../utils/constants.js';
import { getSettings, canCreateDues, canActOnBehalf, decorateObligations, childrenOf, unitCounts } from '../utils/services.js';
import { getScope, inSubtree, NONE } from '../utils/scope.js';

const r = Router();
const UNIT = { Deanery, Parish, Station, Society };
const DENIED = 'Creating dues is currently managed by the Diocese. Ask a Diocese administrator to enable delegation for your level.';

// ---------- Assessments
const assessmentScope = (req) => (isDiocese(req.user) ? {} : { issuingLevel: req.user.unitLevel, issuingUnitId: req.user.unitId });

/** FR-OBL-001: one Obligation per targeted unit, computed per distribution method, inserted in a single insertMany. */
async function generateObligations(a, actor) {
  const Model = UNIT[a.targetLevel];
  let units;
  if (a.issuingLevel !== 'Diocese') units = await childrenOf(a.issuingLevel, a.issuingUnitId);
  else units = await Model.find().sort({ name: 1 }).lean();
  if (a.targetUnitIds?.length) { const set = new Set(a.targetUnitIds.map(String)); units = units.filter((u) => set.has(String(u._id))); }
  if (!units.length) throw bad(`There are no ${a.targetLevel.toLowerCase()} units to assess.`);
  const m = a.distributionMethod;
  let amounts;
  if (m === 'Equal Distribution') {
    const each = Math.floor((a.totalAmount / units.length) * 100) / 100;
    amounts = units.map(() => each);
    amounts[amounts.length - 1] = round2(a.totalAmount - each * (units.length - 1));
  } else if (m === 'Fixed Amount per Unit') amounts = units.map(() => a.unitValue);
  else if (m === 'Percentage') amounts = units.map(() => round2((a.totalAmount * a.unitValue) / 100));
  else if (m === 'Per Member' || m === 'Per Society') {
    const c = await unitCounts(a.targetLevel, units);
    amounts = units.map((u) => round2(a.unitValue * c[String(u._id)][m === 'Per Member' ? 'members' : 'societies']));
  } else {
    const al = Object.fromEntries((a.allocations || []).map((x) => [String(x.unitId), x.amount]));
    amounts = units.map((u) => round2(al[String(u._id)] || 0));
  }
  const rows = units.map((u, i) => ({ u, amount: amounts[i] })).filter((x) => x.amount > 0);
  if (!rows.length) throw bad('Every unit would be assessed ₦0. Check the amounts.');
  await Obligation.insertMany(rows.map(({ u, amount }) => ({
    assessmentId: a._id, title: a.title, unitLevel: a.targetLevel, unitId: u._id, unitName: u.name, assessedAmount: amount, dueDate: a.dueDate,
    createdByLevel: a.issuingLevel, createdById: a.issuingUnitId, createdByName: a.issuingUnitName || actor.name,
  })));
  a.totalAmount = round2(rows.reduce((s, x) => s + x.amount, 0));
  return rows.length;
}

r.get('/assessments', ah(async (req, res) => {
  const list = await Assessment.find(assessmentScope(req)).sort({ createdAt: -1 }).lean();
  const counts = await Obligation.aggregate([{ $group: { _id: '$assessmentId', n: { $sum: 1 } } }]);
  const m = Object.fromEntries(counts.map((c) => [String(c._id), c.n]));
  res.json(list.map((a) => ({ ...a, obligationCount: m[String(a._id)] || 0 })));
}));
r.get('/assessments/:id', ah(async (req, res) => {
  const a = await Assessment.findOne({ $and: [{ _id: req.params.id }, assessmentScope(req)] }).lean();
  if (!a) throw notFound();
  res.json(a);
}));
r.post('/assessments', ah(async (req, res) => {
  const b = clean(req.body, ['status', 'issuingLevel', 'issuingUnitId', 'issuingUnitName', 'publishedAt']);
  const s = await getSettings();
  if (!isDiocese(req.user)) {
    if (!canCreateDues(s, req.user.unitLevel)) throw forbidden(DENIED);
    if (b.targetLevel !== CHILD_LEVEL[req.user.unitLevel]) throw forbidden('You can only assess your immediate sub-level.');
    b.issuingLevel = req.user.unitLevel; b.issuingUnitId = req.user.unitId; b.issuingUnitName = req.user.unitName;
  }
  const a = await Assessment.create(b);
  await audit(req, 'created an assessment', a.title, 'Assessments');
  res.status(201).json(a);
}));
r.put('/assessments/:id', ah(async (req, res) => {
  const a = await Assessment.findOne({ $and: [{ _id: req.params.id }, assessmentScope(req)] });
  if (!a) throw notFound();
  if (a.status !== 'Draft') throw bad('Only draft assessments can be edited.');
  a.set(clean(req.body, ['status', 'issuingLevel', 'issuingUnitId', 'issuingUnitName', 'publishedAt']));
  await a.save();
  await audit(req, 'updated an assessment', a.title, 'Assessments');
  res.json(a);
}));
r.post('/assessments/:id/publish', ah(async (req, res) => {
  const a = await Assessment.findOne({ $and: [{ _id: req.params.id }, assessmentScope(req)] });
  if (!a) throw notFound();
  if (!['Draft', 'Returned'].includes(a.status)) throw bad('This assessment has already been published.');
  const s = await getSettings();
  if (!isDiocese(req.user)) {
    if (!canCreateDues(s, req.user.unitLevel)) throw forbidden(DENIED);
    if (s.approvalRequired) { a.status = 'Pending Approval'; await a.save(); await audit(req, 'submitted an assessment for approval', a.title, 'Assessments'); return res.json(a); }
  }
  const n = await generateObligations(a, req.user);
  a.status = 'Published'; a.publishedAt = new Date();
  await a.save();
  await audit(req, 'published an assessment', `${a.title} - ${n} obligations generated`, 'Assessments');
  res.json({ ...a.toObject(), generated: n });
}));
r.post('/assessments/:id/approve', requireDiocese, ah(async (req, res) => {
  const a = await Assessment.findById(req.params.id);
  if (!a || a.status !== 'Pending Approval') throw bad('This assessment is not waiting for approval.');
  const n = await generateObligations(a, req.user);
  a.status = 'Published'; a.publishedAt = new Date();
  await a.save();
  await audit(req, 'approved a delegated assessment', `${a.title} (${a.issuingUnitName})`, 'Assessments');
  res.json({ ...a.toObject(), generated: n });
}));
r.post('/assessments/:id/return', requireDiocese, ah(async (req, res) => {
  const a = await Assessment.findById(req.params.id);
  if (!a || a.status !== 'Pending Approval') throw bad('This assessment is not waiting for approval.');
  a.status = 'Returned'; await a.save();
  await audit(req, 'returned a delegated assessment', a.title, 'Assessments');
  res.json(a);
}));
r.post('/assessments/:id/close', requireDiocese, ah(async (req, res) => {
  const a = await Assessment.findById(req.params.id);
  if (!a) throw notFound();
  a.status = 'Closed'; await a.save();
  await audit(req, 'closed an assessment', a.title, 'Assessments');
  res.json(a);
}));

// ---------- Obligations
/** Target units never see obligations that are pending approval (FR-DEL-005); the distributor still sees its children. */
async function obScope(req) {
  if (isDiocese(req.user)) return {};
  const or = [
    { unitLevel: req.user.unitLevel, unitId: req.user.unitId, pendingApproval: { $ne: true } },
    { createdByLevel: req.user.unitLevel, createdById: req.user.unitId },
  ];
  const settings = await getSettings();
  if (canActOnBehalf(settings, req.user.unitLevel)) {
    const s = await getScope(req);
    for (const lvl of ['Deanery', 'Parish', 'Station', 'Society']) {
      const ids = s?.down?.[lvl.toLowerCase()] || [];
      if (ids.length) or.push({ unitLevel: lvl, unitId: { $in: ids }, pendingApproval: { $ne: true } });
    }
  }
  return { $or: or };
}

r.get('/obligations', ah(async (req, res) => {
  const and = [await obScope(req)];
  for (const k of ['unitLevel', 'unitId', 'assessmentId', 'parentObligationId']) if (req.query[k]) and.push({ [k]: req.query[k] });
  if (req.query.mine === '1' && !isDiocese(req.user)) and.push({ unitLevel: req.user.unitLevel, unitId: req.user.unitId });
  if (req.query.issued === '1' && !isDiocese(req.user)) and.push({ createdByLevel: req.user.unitLevel, createdById: req.user.unitId });
  if (req.query.pendingApproval === '1') and.push({ pendingApproval: true });
  let rows = await decorateObligations(await Obligation.find({ $and: and }).sort({ createdAt: -1 }).limit(2000).lean());
  if (req.query.status) rows = rows.filter((x) => x.status === req.query.status);
  res.json(rows);
}));
r.post('/obligations/bulk-approval', requireDiocese, ah(async (req, res) => {
  const { ids = [], action } = req.body;
  if (!['approve', 'return'].includes(action)) throw bad('Choose approve or return.');
  const set = action === 'approve' ? { pendingApproval: false, approvalStatus: 'Approved' } : { pendingApproval: false, approvalStatus: 'Returned', overrideStatus: 'Cancelled' };
  const r2 = await Obligation.updateMany({ _id: { $in: ids }, pendingApproval: true }, { $set: set });
  await audit(req, `${action === 'approve' ? 'approved' : 'returned'} delegated obligations`, `${r2.modifiedCount} obligation(s)`, 'Assessments');
  res.json({ updated: r2.modifiedCount });
}));
async function loadOb(req) {
  const ob = await Obligation.findOne({ $and: [{ _id: req.params.id }, await obScope(req)] });
  if (!ob) throw notFound();
  return ob;
}
r.get('/obligations/:id', ah(async (req, res) => {
  const ob = await loadOb(req);
  const [dec, payments, children, assessment] = await Promise.all([decorateObligations(ob), ObligationPayment.find({ obligationId: ob._id }).sort({ date: -1 }).lean(), Obligation.find({ parentObligationId: ob._id }).lean(), Assessment.findById(ob.assessmentId).lean()]);
  const kids = await decorateObligations(children);
  const distributed = round2(kids.filter((k) => k.approvalStatus !== 'Returned' && k.overrideStatus !== 'Cancelled').reduce((a, k) => a + k.assessedAmount, 0));
  res.json({ ...dec, payments, children: kids, assessment, distributed, undistributed: Math.max(round2(ob.assessedAmount - distributed), 0) });
}));
r.post('/obligations/:id/override', requireDiocese, ah(async (req, res) => {
  const ob = await loadOb(req);
  if (!['', 'Waived', 'Cancelled'].includes(req.body.overrideStatus)) throw bad('Choose Waived, Cancelled, or clear the override.');
  ob.overrideStatus = req.body.overrideStatus; await ob.save();
  await audit(req, `set obligation override: ${ob.overrideStatus || 'cleared'}`, `${ob.title} - ${ob.unitName}`, 'Obligations');
  res.json(ob);
}));

/** FR-OBL-002 / spec 7.3 distribution of a received obligation into child obligations. */
r.post('/obligations/:id/distribute', ah(async (req, res) => {
  const ob = await loadOb(req);
  const u = req.user;
  const s = await getSettings();
  if (!isDiocese(u)) {
    if (!(ob.unitLevel === u.unitLevel && String(ob.unitId) === u.unitId)) throw forbidden('You can only distribute obligations assessed against your own unit.');
    if (!canCreateDues(s, u.unitLevel)) throw forbidden(DENIED);
  }
  if (ob.pendingApproval) throw bad('This obligation is still waiting for Diocese approval.');
  if (ob.overrideStatus) throw bad(`A ${ob.overrideStatus.toLowerCase()} obligation cannot be distributed.`);
  const childLevel = CHILD_LEVEL[ob.unitLevel];
  if (!childLevel) throw bad('Societies are the lowest level and cannot distribute further.');
  const kids = await childrenOf(ob.unitLevel, ob.unitId); // hierarchy containment (FR-DEL-003)
  const kidMap = Object.fromEntries(kids.map((k) => [String(k._id), k]));
  const existing = await Obligation.find({ parentObligationId: ob._id, overrideStatus: { $ne: 'Cancelled' } }).lean();
  const done = round2(existing.reduce((a, k) => a + k.assessedAmount, 0));
  const remaining = round2(ob.assessedAmount - done);
  if (remaining <= 0) throw bad('The whole amount has already been distributed.');
  let plan = [];
  if (req.body.method === 'Custom Allocation') {
    plan = (req.body.allocations || []).map((a) => ({ id: String(a.unitId), amount: round2(a.amount) })).filter((a) => a.amount > 0);
  } else {
    const ids = (req.body.unitIds?.length ? req.body.unitIds : kids.map((k) => k._id)).map(String);
    if (!ids.length) throw bad(`This ${ob.unitLevel.toLowerCase()} has no ${childLevel.toLowerCase()} units yet.`);
    const each = Math.floor((remaining / ids.length) * 100) / 100;
    plan = ids.map((id, i) => ({ id, amount: i === ids.length - 1 ? round2(remaining - each * (ids.length - 1)) : each }));
  }
  if (!plan.length) throw bad('Enter an amount for at least one unit.');
  for (const p of plan) if (!kidMap[p.id]) throw forbidden('One of the selected units is outside your own branch.');
  const total = round2(plan.reduce((a, p) => a + p.amount, 0));
  if (total > remaining) throw bad(`The allocation (${total}) is more than what is left to distribute (${remaining}).`);
  const pending = !isDiocese(u) && s.approvalRequired;
  const created = await Obligation.insertMany(plan.map((p) => ({
    assessmentId: ob.assessmentId, title: ob.title, unitLevel: childLevel, unitId: p.id, unitName: kidMap[p.id].name, assessedAmount: p.amount, dueDate: ob.dueDate,
    parentObligationId: ob._id, pendingApproval: pending, createdByLevel: u.unitLevel, createdById: isDiocese(u) ? undefined : u.unitId, createdByName: isDiocese(u) ? 'Diocese' : u.unitName,
  })));
  await audit(req, 'distributed an obligation', `${ob.title}: ${ob.unitName} -> ${created.length} ${childLevel.toLowerCase()}(s), total ${total}${pending ? ' (pending approval)' : ''}`, 'Obligations');
  res.status(201).json({ created: created.length, pendingApproval: pending, remaining: round2(remaining - total) });
}));

// ---------- Payments
r.post('/obligations/:id/payments', ah(async (req, res) => {
  const ob = await loadOb(req);
  const u = req.user;
  const s = await getSettings();
  const ownOrBehalf = isDiocese(u) || (ob.unitLevel === u.unitLevel && String(ob.unitId) === u.unitId) || (canActOnBehalf(s, u.unitLevel) && (await inSubtree(req, ob.unitLevel, ob.unitId)));
  if (!ownOrBehalf) throw forbidden('You can only pay obligations assessed against your own unit.');
  if (ob.pendingApproval) throw bad('This obligation is waiting for Diocese approval.');
  if (ob.overrideStatus) throw bad(`A ${ob.overrideStatus.toLowerCase()} obligation does not accept payments.`);
  const amount = round2(req.body.amount);
  if (!(amount > 0)) throw bad('Enter an amount greater than zero.');
  const dec = await decorateObligations(ob);
  const pay = await ObligationPayment.create({
    obligationId: ob._id, amount, date: req.body.date || new Date(), method: req.body.method || 'Bank Transfer', reference: req.body.reference, notes: req.body.notes,
    verificationStatus: s.paymentVerificationRequired ? 'Pending Verification' : 'Verified', // FR-OBL-003: the obligation itself is never mutated
    flaggedForReview: amount > round2(dec.outstanding - dec.pending), recordedBy: u.name,
  });
  await audit(req, 'recorded an obligation payment', `${ob.title} - ${ob.unitName}: ₦${amount}${pay.flaggedForReview ? ' (flagged: exceeds outstanding)' : ''}`, 'Payments');
  res.status(201).json(pay);
}));
r.get('/obligation-payments', ah(async (req, res) => {
  const obs = await Obligation.find(await obScope(req)).select('title unitName unitLevel assessedAmount').lean();
  const m = Object.fromEntries(obs.map((o) => [String(o._id), o]));
  const f = { obligationId: { $in: obs.map((o) => o._id) } };
  if (req.query.status) f.verificationStatus = req.query.status;
  const rows = await ObligationPayment.find(f).sort({ createdAt: -1 }).limit(500).lean();
  res.json(rows.map((p) => ({ ...p, obligation: m[String(p.obligationId)] })));
}));
const decide = (name, to) => r.post(`/obligation-payments/:id/${name}`, requireVerifier, ah(async (req, res) => {
  const p = await ObligationPayment.findById(req.params.id);
  if (!p) throw notFound();
  p.verificationStatus = to; p.verifiedBy = req.user.name; p.verifiedAt = new Date();
  await p.save(); // a rejected payment is kept for audit but never counts toward "paid"
  await audit(req, `${name === 'verify' ? 'verified' : 'rejected'} a payment`, `₦${p.amount} (${p.reference || 'no reference'})`, 'Payments');
  res.json(p);
}));
decide('verify', 'Verified');
decide('reject', 'Rejected');

// ---------- Dashboards (Diocese). Totals use root obligations only so distributed children are never double counted.
async function rootObligations() { return decorateObligations(await Obligation.find({ parentObligationId: { $exists: false }, overrideStatus: { $ne: 'Cancelled' } }).lean()); }
r.get('/finance/collections-dashboard', requireDiocese, ah(async (req, res) => {
  const rows = await rootObligations();
  const sum = (k) => round2(rows.reduce((a, x) => a + (x[k] || 0), 0));
  const vol = await VoluntaryContribution.find().lean();
  const count = (st) => rows.filter((x) => x.status === st).length;
  res.json({
    assessed: round2(rows.filter((x) => x.status !== 'Waived').reduce((a, x) => a + x.assessedAmount, 0)), collected: sum('paid'), pending: sum('pending'),
    outstanding: round2(rows.filter((x) => x.status !== 'Waived').reduce((a, x) => a + x.outstanding, 0)),
    voluntary: { total: round2(vol.reduce((a, x) => a + x.amount, 0)), count: vol.length },
    counts: { paid: count('Paid'), partial: count('Partially Paid'), overdue: count('Overdue'), due: count('Due'), waived: count('Waived') },
    overdue: rows.filter((x) => x.status === 'Overdue').map((x) => ({ _id: x._id, title: x.title, unitName: x.unitName, unitLevel: x.unitLevel, outstanding: x.outstanding, dueDate: x.dueDate })),
  });
}));
r.get('/finance/reconciliation', requireDiocese, ah(async (req, res) => {
  const rows = (await rootObligations()).filter((x) => !['Paid', 'Waived'].includes(x.status));
  res.json(rows.map((x) => ({ _id: x._id, title: x.title, unitName: x.unitName, unitLevel: x.unitLevel, assessed: x.assessedAmount, collected: x.paid, pending: x.pending, difference: x.outstanding, status: x.status, dueDate: x.dueDate, needsAttention: x.status === 'Overdue' })));
}));
export default r;
