import { ObligationPayment, Counter, RefData, DioceseSettings, Station, Parish, Society, Member } from '../models/index.js';
import { round2, uid, isDiocese } from './helpers.js';
import { currentTenant } from './tenant.js';
import { CHILD_LEVEL, REFERENCE } from './constants.js';

export async function nextSeq(key) {
  const c = await Counter.findOneAndUpdate({ key }, { $inc: { seq: 1 } }, { new: true, upsert: true, setDefaultsOnInsert: true });
  return c.seq;
}

export async function getSettings() {
  let s = await DioceseSettings.findOne();
  if (!s) s = await DioceseSettings.create({});
  return s;
}

export async function refValues(key) {
  const r = await RefData.findOne({ key }).lean();
  return r?.values?.length ? r.values : (REFERENCE[key] || []);
}

/** FR-DEL: may a unit at `level` create/distribute dues for its subordinates? */
export function canCreateDues(settings, level) {
  if (level === 'Diocese') return true;
  if (!settings.financialDelegationEnabled) return false;
  return settings.delegationMatrix?.[level] === true;
}

/** May an overall unit at `level` record transactions/changes on behalf of its subordinate levels? */
export function canActOnBehalf(settings, level) {
  if (level === 'Diocese') return true;
  return settings?.actOnBehalfMatrix?.[level] === true;
}

/** FR-FIN-002: rate / due / outstanding are always derived server-side. */
export async function computePercentage(body) {
  const rules = await refValues('percentage');
  const rule = rules.find((x) => x.name === body.collectionType);
  if (!rule) return null;
  const sourceAmount = Number(body.sourceAmount) || 0;
  const remitted = Number(body.remitted) || 0;
  const due = round2(sourceAmount * rule.rate);
  return { rate: rule.rate, due, outstanding: Math.max(round2(due - remitted), 0), overpaid: remitted > due };
}

/** Obligation status derivation (spec 7.2). paid / outstanding are never stored on the obligation. */
export function deriveObligation(ob, sums = {}) {
  const paid = round2(sums['Verified'] || 0);
  const pending = round2(sums['Pending Verification'] || 0);
  const outstanding = Math.max(round2(ob.assessedAmount - paid), 0);
  let status = 'Due';
  if (ob.overrideStatus === 'Waived') status = 'Waived';
  else if (ob.overrideStatus === 'Cancelled') status = 'Cancelled';
  else if (outstanding <= 0 && paid > 0) status = 'Paid';
  else if (paid > 0) status = 'Partially Paid';
  else if (ob.dueDate && new Date(ob.dueDate) < new Date(new Date().toDateString())) status = 'Overdue';
  if (status === 'Partially Paid' && ob.dueDate && new Date(ob.dueDate) < new Date(new Date().toDateString())) status = 'Partially Paid';
  return { paid, pending, outstanding, status };
}

export async function decorateObligations(list) {
  const arr = Array.isArray(list) ? list : [list];
  const ids = arr.map((o) => o._id);
  const rows = ids.length ? await ObligationPayment.aggregate([{ $match: { obligationId: { $in: ids } } }, { $group: { _id: { o: '$obligationId', s: '$verificationStatus' }, t: { $sum: '$amount' } } }]) : [];
  const map = {};
  for (const r of rows) (map[String(r._id.o)] ||= {})[r._id.s] = r.t;
  const out = arr.map((o) => ({ ...(o.toObject ? o.toObject() : o), ...deriveObligation(o, map[String(o._id)]) }));
  return Array.isArray(list) ? out : out[0];
}

/** Direct children of a unit (for distribution / assessments). */
export async function childrenOf(level, id) {
  if (level === 'Deanery') return Parish.find({ deaneryId: id }).sort({ name: 1 }).lean();
  if (level === 'Parish') return Station.find({ parishId: id }).sort({ name: 1 }).lean();
  if (level === 'Station') return Society.find({ stationId: id }).sort({ name: 1 }).lean();
  return [];
}

/** Count of members and societies under each unit of a given level (for Per Member / Per Society). */
export async function unitCounts(level, units) {
  const [stations, parishes, societies, members] = await Promise.all([Station.find().lean(), Parish.find().lean(), Society.find().lean(), Member.aggregate([{ $project: { stationId: 1, societyIds: 1 } }])]);
  const stationParish = Object.fromEntries(stations.map((s) => [String(s._id), String(s.parishId)]));
  const parishDean = Object.fromEntries(parishes.map((p) => [String(p._id), String(p.deaneryId)]));
  const mBy = {}, sBy = {};
  const bump = (m, k, n = 1) => { if (k) m[k] = (m[k] || 0) + n; };
  for (const m of members) {
    const st = String(m.stationId);
    if (level === 'Station') bump(mBy, st);
    if (level === 'Parish') bump(mBy, stationParish[st]);
    if (level === 'Deanery') bump(mBy, parishDean[stationParish[st]]);
    if (level === 'Society') for (const s of m.societyIds || []) bump(mBy, String(s));
  }
  for (const so of societies) {
    const st = String(so.stationId);
    if (level === 'Station') bump(sBy, st);
    if (level === 'Parish') bump(sBy, stationParish[st]);
    if (level === 'Deanery') bump(sBy, parishDean[stationParish[st]]);
    if (level === 'Society') bump(sBy, String(so._id));
  }
  return Object.fromEntries(units.map((u) => [String(u._id), { members: mBy[String(u._id)] || 0, societies: sBy[String(u._id)] || 0 }]));
}
export { CHILD_LEVEL, uid, isDiocese, currentTenant };
