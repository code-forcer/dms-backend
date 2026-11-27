import { Router } from 'express';
import { Deanery, Parish, Station, School, Hospital, Department, Society, Member, MemberPayment, SocietyRemittance } from '../models/index.js';
import { crud } from '../utils/crud.js';
import { ah, bad, forbidden, notFound, isDiocese, round2, escapeRx, uid } from '../utils/helpers.js';
import { audit } from '../utils/audit.js';
import { scopeBy, scopeVisible, getScope, chainOf, inSubtree, NONE } from '../utils/scope.js';
import { nextSeq, getSettings, canActOnBehalf, refValues } from '../utils/services.js';

const r = Router();
const dioOnly = (req) => isDiocese(req.user);
const guard = (Model, field, msg) => async (req, doc) => { if (await Model.exists({ [field]: doc._id })) throw bad(msg); };
const canBehalf = async (req, level, id) => {
  if (isDiocese(req.user)) return true;
  if (!id) return false;
  const s = await getSettings();
  return canActOnBehalf(s, req.user.unitLevel) && (await inSubtree(req, level, id));
};

r.use('/deaneries', crud(Deanery, {
  module: 'Organization', search: ['name', 'dean', 'code'], sort: { name: 1 }, scope: scopeVisible('deanery'), canWrite: dioOnly,
  beforeDelete: guard(Parish, 'deaneryId', 'Remove or move this deanery\'s parishes first.'),
  async prepare(req, body, existing) {
    if (existing) {
      if (!String(body.code || '').trim()) body.code = existing.code;
    } else if (!String(body.code || '').trim()) {
      let code;
      do { code = `DN-${String(await nextSeq('deanery')).padStart(2, '0')}`; } while (await Deanery.exists({ code }));
      body.code = code;
    }
    return body;
  },
}));
r.use('/parishes', crud(Parish, {
  module: 'Organization', search: ['name', 'priest'], filters: ['deaneryId', 'type'], sort: { name: 1 }, scope: scopeVisible('parish'),
  canWrite: async (req, body) => isDiocese(req.user) || (req.user.unitLevel === 'Deanery' && (await canBehalf(req, 'Deanery', body.deaneryId))),
  beforeDelete: guard(Station, 'parishId', 'Remove or move this parish\'s stations first.'),
}));
r.use('/stations', crud(Station, {
  module: 'Organization', search: ['name', 'leader'], filters: ['parishId'], sort: { name: 1 }, scope: scopeVisible('station'),
  lock: { Parish: 'parishId' }, behalf: { level: 'Parish', field: 'parishId' },
  beforeDelete: async (req, d) => { if ((await Society.exists({ stationId: d._id })) || (await Member.exists({ stationId: d._id }))) throw bad('This station still has societies or members.'); },
}));
r.use('/schools', crud(School, { module: 'Organization', search: ['name', 'head'], filters: ['deaneryId', 'levelType'], sort: { name: 1 }, scope: scopeBy('_id', 'school'), canWrite: dioOnly }));
r.use('/hospitals', crud(Hospital, { module: 'Organization', search: ['name', 'admin'], filters: ['deaneryId'], sort: { name: 1 }, scope: scopeBy('_id', 'hospital'), canWrite: dioOnly }));
r.use('/departments', crud(Department, { module: 'Organization', search: ['name', 'head'], sort: { name: 1 }, readLevels: ['Diocese'], canWrite: dioOnly }));

// ---------- Societies & members
r.use('/societies', crud(Society, {
  module: 'Membership', search: ['name', 'code'], filters: ['stationId', 'status'], sort: { name: 1 }, scope: scopeVisible('society'),
  lock: { Station: 'stationId' }, behalf: { level: 'Station', field: 'stationId' },
  beforeDelete: async (req, d) => { if (await Member.exists({ societyIds: d._id })) throw bad('This society still has members.'); },
}));

const memberScope = async (req) => {
  const s = await getScope(req);
  return s ? { $or: [{ stationId: { $in: s.down.station } }, { societyIds: { $in: s.down.society } }] } : {};
};
r.get('/members/search', ah(async (req, res) => {
  if (!isDiocese(req.user)) throw forbidden('Global member search is available to the Diocese only.');
  const q = String(req.query.q || '').trim();
  if (!q) return res.json([]);
  const rx = new RegExp(escapeRx(q), 'i');
  const [st, so] = await Promise.all([Station.find({ name: rx }).select('_id').lean(), Society.find({ name: rx }).select('_id').lean()]);
  const rows = await Member.find({ $or: [{ firstName: rx }, { lastName: rx }, { memberCode: rx }, { phone: rx }, { stationId: { $in: st.map((x) => x._id) } }, { societyIds: { $in: so.map((x) => x._id) } }] }).limit(100).lean();
  res.json(rows);
}));
r.get('/members/:id/profile', ah(async (req, res) => {
  const f = await memberScope(req);
  const m = await Member.findOne({ $and: [{ _id: req.params.id }, f] }).lean();
  if (!m) throw notFound();
  const [payments, societies, station] = await Promise.all([MemberPayment.find({ memberId: m._id }).sort({ date: -1 }).lean(), Society.find({ _id: { $in: m.societyIds } }).lean(), Station.findById(m.stationId).lean()]);
  res.json({ member: m, station, societies, payments, total: round2(payments.reduce((a, p) => a + p.amount, 0)) });
}));
r.use('/members', crud(Member, {
  module: 'Membership', search: ['firstName', 'lastName', 'memberCode', 'phone'], filters: ['stationId', 'societyIds', 'status', 'gender'], sort: { createdAt: -1 },
  scope: memberScope, lock: { Station: 'stationId' }, behalf: { level: 'Station', field: 'stationId' },
  label: (d) => `${d.firstName} ${d.lastName} (${d.memberCode})`,
  async prepare(req, body, existing) {
    if (existing) body.memberCode = existing.memberCode;
    else body.memberCode = `MEM-${String(100 + (await nextSeq('member'))).padStart(6, '0')}`;
    const ids = (body.societyIds || []).map(uid);
    if (ids.length) {
      const ok = await Society.countDocuments({ _id: { $in: ids }, stationId: body.stationId });
      if (ok !== new Set(ids).size) throw bad('A member can only belong to societies of their own station.');
    }
    return body;
  },
}));

// ---------- Member payments & remittances
r.use('/member-payments', crud(MemberPayment, {
  module: 'Collections', filters: ['memberId', 'societyId', 'stationId', 'category'], sort: { date: -1 },
  scope: async (req) => { const s = await getScope(req); return s ? { $or: [{ stationId: { $in: s.down.station } }, { societyId: { $in: s.down.society } }] } : {}; },
  lock: { Station: 'stationId', Society: 'societyId' }, behalf: { level: 'Station', field: 'stationId' }, label: (d) => `₦${d.amount} member payment`,
  async prepare(req, body, existing) {
    if (existing?.remittanceId) throw bad('This payment was already remitted and can no longer change.');
    if (body.category && !(await refValues('memberPay')).includes(body.category)) throw bad('Choose a valid member payment category.');
    const m = await Member.findById(body.memberId).lean();
    if (!m) throw bad('Choose a valid member.');
    if (body.societyId) {
      const so = await Society.findById(body.societyId).lean();
      if (!so) throw bad('Choose a valid society.');
      if (!(m.societyIds || []).map(String).includes(String(so._id))) throw bad('That member does not belong to this society.');
      body.stationId = so.stationId;
    } else { body.societyId = undefined; body.stationId = m.stationId; }
    return body;
  },
  beforeDelete: async (req, d) => { if (d.remittanceId) throw bad('Remitted payments cannot be deleted.'); },
}));
r.get('/member-payments/:id/trace', ah(async (req, res) => {
  const p = await MemberPayment.findById(req.params.id).lean();
  if (!p) throw notFound();
  const s = await getScope(req);
  if (s && !s.down.station.includes(String(p.stationId)) && !s.down.society.includes(String(p.societyId))) throw forbidden();
  const m = await Member.findById(p.memberId).lean();
  const c = await chainOf(p.societyId ? 'Society' : 'Station', p.societyId || p.stationId);
  res.json({ payment: p, member: m, chain: [{ level: 'Member', name: m ? `${m.firstName} ${m.lastName}` : '-' }, c.society && { level: 'Society', name: c.society.name }, c.station && { level: 'Station', name: c.station.name }, c.parish && { level: 'Parish', name: c.parish.name }, c.deanery && { level: 'Deanery', name: c.deanery.name }, { level: 'Diocese', name: 'Diocese' }].filter(Boolean) });
}));

const remScope = async (req) => { const s = await getScope(req); return s ? { $or: [{ stationId: { $in: s.down.station } }, { societyId: { $in: s.down.society } }] } : {}; };
r.get('/society-remittances', ah(async (req, res) => {
  const f = { $and: [await remScope(req), req.query.societyId ? { societyId: req.query.societyId } : {}, req.query.stationId ? { stationId: req.query.stationId } : {}] };
  res.json(await SocietyRemittance.find(f).sort({ date: -1 }).lean());
}));
r.get('/society-remittances/:id', ah(async (req, res) => {
  const rem = await SocietyRemittance.findOne({ $and: [{ _id: req.params.id }, await remScope(req)] }).lean();
  if (!rem) throw notFound();
  const payments = await MemberPayment.find({ remittanceId: rem._id }).lean();
  const members = await Member.find({ _id: { $in: payments.map((p) => p.memberId) } }).lean();
  const mm = Object.fromEntries(members.map((m) => [String(m._id), `${m.firstName} ${m.lastName}`]));
  res.json({ ...rem, payments: payments.map((p) => ({ ...p, memberName: mm[String(p.memberId)] })) });
}));
/** Remit all not-yet-remitted member payments of a society to its station as ONE remittance (no double counting). */
r.post('/society-remittances', ah(async (req, res) => {
  const s = await getSettings();
  const canBehalfSoc = canActOnBehalf(s, req.user.unitLevel) && req.body.societyId && (await inSubtree(req, 'Society', req.body.societyId));
  const societyId = isDiocese(req.user) || canBehalfSoc ? req.body.societyId : req.user.unitLevel === 'Society' ? req.user.unitId : null;
  if (!societyId) throw forbidden('Only a Society (or an authorized parent level) can remit society dues.');
  const so = await Society.findById(societyId).lean();
  if (!so) throw bad('Choose a society.');
  const pays = await MemberPayment.find({ societyId, remittanceId: { $exists: false } });
  const pend = pays.filter((p) => !p.remittanceId);
  if (!pend.length) throw bad('There are no collected dues waiting to be remitted.');
  const amount = round2(pend.reduce((a, p) => a + p.amount, 0));
  const rem = await SocietyRemittance.create({ societyId, stationId: so.stationId, period: req.body.period || '', amount, paymentIds: pend.map((p) => p._id), remittedBy: req.user.name });
  await MemberPayment.updateMany({ _id: { $in: pend.map((p) => p._id) } }, { $set: { remittanceId: rem._id } });
  await audit(req, 'remitted society dues to station', `${so.name}: ₦${amount} (${pend.length} payments)`, 'Collections');
  res.status(201).json(rem);
}));
r.get('/societies/:id/summary', ah(async (req, res) => {
  const s = await getScope(req);
  if (s && !s.down.society.includes(req.params.id)) throw forbidden();
  const pays = await MemberPayment.find({ societyId: req.params.id }).lean();
  const collected = round2(pays.reduce((a, p) => a + p.amount, 0));
  const pending = round2(pays.filter((p) => !p.remittanceId).reduce((a, p) => a + p.amount, 0));
  res.json({ members: await Member.countDocuments({ societyIds: req.params.id }), collected, remitted: round2(collected - pending), pending });
}));
export default r;
