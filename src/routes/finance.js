import { Router } from 'express';
import { BishopTray, Statutory, Percentage, OtherIncome, SchoolIncome, VoluntaryContribution, MemberPayment, Diocese, Parish, Deanery, Station, Society } from '../models/index.js';
import { crud } from '../utils/crud.js';
import { ah, bad, isDiocese, round2 } from '../utils/helpers.js';
import { scopeBy, getScope } from '../utils/scope.js';
import { refValues, computePercentage } from '../utils/services.js';

const r = Router();
const parishScope = scopeBy('parishId', 'parish');
const common = { scope: parishScope, lock: { Parish: 'parishId' }, filters: ['parishId'], sort: { date: -1 } };
const typed = (field, key) => async (req, body) => {
  const allowed = await refValues(key);
  const names = allowed.map((x) => x.name || x);
  if (!names.includes(body[field])) throw bad(`Choose a valid category for ${field === 'collectionType' ? 'this collection' : 'this income'}.`);
  return body;
};
const lbl = (d) => `₦${Number(d.amount ?? d.sourceAmount).toLocaleString()} on ${d.date?.toISOString?.().slice(0, 10)}`;

r.use('/bishop-tray', crud(BishopTray, { ...common, module: 'Finance', label: lbl }));
r.use('/statutory-collections', crud(Statutory, { ...common, module: 'Finance', filters: ['parishId', 'collectionType'], label: (d) => `${d.collectionType} ${lbl(d)}`, prepare: typed('collectionType', 'statutory') }));
r.use('/other-income', crud(OtherIncome, { ...common, module: 'Finance', filters: ['parishId', 'incomeType'], label: (d) => `${d.incomeType} ${lbl(d)}`, prepare: typed('incomeType', 'otherIncome') }));
r.use('/school-income', crud(SchoolIncome, { scope: scopeBy('schoolId', 'school'), lock: { School: 'schoolId' }, filters: ['schoolId', 'incomeType'], sort: { date: -1 }, module: 'Finance', label: (d) => `${d.incomeType} ${lbl(d)}`, prepare: typed('incomeType', 'schoolIncome') }));
r.use('/percentage-collections', crud(Percentage, {
  ...common, module: 'Finance', filters: ['parishId', 'collectionType'], label: (d) => `${d.collectionType} ${lbl(d)}`,
  async prepare(req, body) {
    const calc = await computePercentage(body);
    if (!calc) throw bad('Choose one of the configured percentage collection types.');
    return { ...body, ...calc }; // client-supplied derived fields are always overwritten
  },
}));

// Reference data (categories, rates) for the forms
r.get('/reference', ah(async (req, res) => {
  const keys = ['statutory', 'percentage', 'otherIncome', 'schoolIncome', 'voluntary', 'inventory'];
  res.json(Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await refValues(k)]))));
}));

// Voluntary contributions: never linked to obligations (FR-VOL-001)
const volScope = async (req) => {
  const s = await getScope(req);
  if (!s) return {};
  const or = ['deanery', 'parish', 'station', 'society'].map((k) => ({ unitLevel: k[0].toUpperCase() + k.slice(1), unitId: { $in: s.down[k] } }));
  return { $or: or };
};
r.use('/voluntary-contributions', crud(VoluntaryContribution, {
  module: 'Voluntary', scope: volScope, search: ['payerName', 'contributionType', 'reference'], filters: ['contributionType', 'unitLevel'], sort: { date: -1 },
  label: (d) => `${d.contributionType} ₦${d.amount}`,
  canWrite: (req, b) => isDiocese(req.user) || (b.unitLevel === req.user.unitLevel && String(b.unitId) === req.user.unitId),
  async prepare(req, body) {
    if (!(await refValues('voluntary')).includes(body.contributionType)) throw bad('Choose a valid contribution type.');
    if (!isDiocese(req.user)) { body.unitLevel = req.user.unitLevel; body.unitId = req.user.unitId; body.unitName = req.user.unitName; }
    else if (!body.unitLevel || body.unitLevel === 'Diocese') { body.unitLevel = 'Diocese'; body.unitId = undefined; body.unitName = (await Diocese.findOne({ _id: req.user.dioceseId }))?.name || 'Diocese'; }
    else {
      const M = { Deanery, Parish, Station, Society }[body.unitLevel];
      const u = M && (await M.findById(body.unitId).lean());
      if (!u) throw bad('Choose the unit this contribution is recorded against.');
      body.unitName = u.name;
    }
    if (!body.payerName) body.payerName = '';
    return body;
  },
}));
r.get('/voluntary-summary', ah(async (req, res) => {
  const rows = await VoluntaryContribution.find(await volScope(req)).lean();
  const by = {};
  for (const x of rows) by[x.contributionType] = round2((by[x.contributionType] || 0) + x.amount);
  res.json({ total: round2(rows.reduce((a, x) => a + x.amount, 0)), count: rows.length, byType: Object.entries(by).map(([name, total]) => ({ name, total })) });
}));

// FR-FIN-004: Finance overview (category + sub-category sums, within the caller's scope)
r.get('/finance/overview', ah(async (req, res) => {
  const ps = await parishScope(req);
  const ss = await scopeBy('schoolId', 'school')(req);
  const sum = (rows, key, f = (x) => x.amount) => { const m = {}; for (const x of rows) m[x[key]] = round2((m[x[key]] || 0) + f(x)); return Object.entries(m).map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total); };
  const tot = (rows, f = (x) => x.amount) => round2(rows.reduce((a, x) => a + f(x), 0));
  const [bt, st, pc, oi, si] = await Promise.all([BishopTray.find(ps).lean(), Statutory.find(ps).lean(), Percentage.find(ps).lean(), OtherIncome.find(ps).lean(), SchoolIncome.find(ss).lean()]);
  const mp = isDiocese(req.user) ? await MemberPayment.find().lean() : [];
  const parishes = await Parish.find().select('name').lean();
  const pn = Object.fromEntries(parishes.map((p) => [String(p._id), p.name]));
  res.json({
    categories: [
      { key: 'bishopTray', label: "Bishop's Tray", total: tot(bt), breakdown: sum(bt.map((x) => ({ ...x, p: pn[String(x.parishId)] || 'Parish' })), 'p') },
      { key: 'statutory', label: 'Statutory Collections', total: tot(st), breakdown: sum(st, 'collectionType') },
      { key: 'percentage', label: 'Percentage Collections (due)', total: tot(pc, (x) => x.due), remitted: tot(pc, (x) => x.remitted), outstanding: tot(pc, (x) => x.outstanding), breakdown: sum(pc, 'collectionType', (x) => x.due) },
      { key: 'otherIncome', label: 'Other Sources of Income', total: tot(oi), breakdown: sum(oi, 'incomeType') },
      { key: 'schoolIncome', label: 'Income from Schools', total: tot(si), breakdown: sum(si, 'incomeType') },
      ...(isDiocese(req.user) ? [{ key: 'membership', label: 'Member & Society Collections', total: tot(mp), breakdown: sum(mp, 'category') }] : []),
    ],
  });
}));
export default r;
