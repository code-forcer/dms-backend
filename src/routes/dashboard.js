import { Router } from 'express';
import { Deanery, Parish, Station, Society, Member, School, Hospital, Report, AuditLog, InventoryItem, Sale, MemberPayment, SocietyRemittance, BishopTray, Statutory, Percentage, OtherIncome, SchoolIncome, VoluntaryContribution } from '../models/index.js';
import { ah, isDiocese, round2 } from '../utils/helpers.js';
import { getScope } from '../utils/scope.js';
import { decorateObligations } from '../utils/services.js';
import { Obligation } from '../models/index.js';

const r = Router();
const sum = (rows, f = (x) => x.amount) => round2(rows.reduce((a, x) => a + f(x), 0));
const LV = { Station: 'station', Parish: 'parish', Deanery: 'deanery', Society: 'society', School: 'school', Hospital: 'hospital' };

r.get('/', ah(async (req, res) => {
  const u = req.user;
  const s = await getScope(req);
  const out = { level: u.unitLevel };
  const inScope = (k) => (s ? { _id: { $in: s.down[k] } } : {});
  const [dn, pr, st, so, me, sc, ho] = await Promise.all([Deanery.countDocuments(inScope('deanery')), Parish.countDocuments(inScope('parish')), Station.countDocuments(inScope('station')), Society.countDocuments(inScope('society')),
    Member.countDocuments(s ? { $or: [{ stationId: { $in: s.down.station } }, { societyIds: { $in: s.down.society } }] } : {}), School.countDocuments(inScope('school')), Hospital.countDocuments(inScope('hospital'))]);
  out.counts = { deaneries: dn, parishes: pr, stations: st, societies: so, members: me, schools: sc, hospitals: ho };

  // Reports waiting for me, and my own latest submissions
  const mine = LV[u.unitLevel];
  out.inbox = isDiocese(u) ? await Report.find({ status: { $in: ['Submitted', 'Received'] } }).sort({ submittedAt: -1 }).limit(8).lean()
    : mine ? await Report.find({ parentLevel: mine, parentId: u.unitId, status: { $in: ['Submitted', 'Received'] } }).sort({ submittedAt: -1 }).limit(8).lean() : [];
  out.inboxCount = isDiocese(u) ? await Report.countDocuments({ status: { $in: ['Submitted', 'Received'] } }) : out.inbox.length;
  out.myReports = mine && !isDiocese(u) ? await Report.find({ level: mine, unitId: u.unitId }).sort({ submittedAt: -1 }).limit(5).lean() : [];

  // Finance totals
  const pf = s ? { parishId: { $in: s.down.parish } } : {};
  if (['Diocese', 'Deanery', 'Parish'].includes(u.unitLevel)) {
    const [bt, sta, pc, oi] = await Promise.all([BishopTray.find(pf).lean(), Statutory.find(pf).lean(), Percentage.find(pf).lean(), OtherIncome.find(pf).lean()]);
    out.finance = { bishopTray: sum(bt), statutory: sum(sta), percentageDue: sum(pc, (x) => x.due), percentageOutstanding: sum(pc, (x) => x.outstanding), otherIncome: sum(oi) };
  }
  if (u.unitLevel === 'Diocese' || u.unitLevel === 'School') {
    const si = await SchoolIncome.find(s ? { schoolId: { $in: s.down.school } } : {}).lean();
    out.schoolIncome = sum(si);
  }
  // What I owe
  if (!isDiocese(u) && ['Deanery', 'Parish', 'Station', 'Society'].includes(u.unitLevel)) {
    const obs = await decorateObligations(await Obligation.find({ unitLevel: u.unitLevel, unitId: u.unitId, pendingApproval: { $ne: true }, overrideStatus: { $ne: 'Cancelled' } }).lean());
    out.owed = { assessed: sum(obs, (x) => x.assessedAmount), paid: sum(obs, (x) => x.paid), outstanding: sum(obs, (x) => x.outstanding), overdue: obs.filter((x) => x.status === 'Overdue').length, count: obs.length };
  }
  if (u.unitLevel === 'Station') {
    const [direct, rem] = await Promise.all([MemberPayment.find({ stationId: u.unitId, societyId: { $exists: false } }).lean(), SocietyRemittance.find({ stationId: u.unitId }).lean()]);
    out.recognized = { direct: sum(direct), remittances: sum(rem), total: round2(sum(direct) + sum(rem)) }; // never counts remitted member payments twice
    out.unaffiliated = await Member.countDocuments({ stationId: u.unitId, societyIds: { $size: 0 } });
  }
  if (u.unitLevel === 'Society') {
    const pays = await MemberPayment.find({ societyId: u.unitId }).lean();
    const pending = sum(pays.filter((p) => !p.remittanceId));
    out.society = { collected: sum(pays), pending, remitted: round2(sum(pays) - pending) };
  }
  if (isDiocese(u)) {
    const [low, sales, vol, activity] = await Promise.all([InventoryItem.find().lean(), Sale.find().lean(), VoluntaryContribution.find().lean(), AuditLog.find().sort({ time: -1 }).limit(8).lean()]);
    out.store = { lowStock: low.filter((i) => i.stock <= i.reorder).length, items: low.length, sales: sum(sales, (x) => x.total) };
    out.voluntary = sum(vol);
    out.activity = activity;
  }
  res.json(out);
}));
export default r;
