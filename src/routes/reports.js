import { Router } from 'express';
import { Report, Parish, Station, Society, Deanery, School, Hospital } from '../models/index.js';
import { ah, bad, forbidden, notFound, isDiocese, uid } from '../utils/helpers.js';
import { audit } from '../utils/audit.js';
import { getScope, inSubtree } from '../utils/scope.js';
import { getSettings, canActOnBehalf } from '../utils/services.js';

const r = Router();
const MODEL = { station: Station, parish: Parish, deanery: Deanery, society: Society, school: School, hospital: Hospital };
const LV = { Station: 'station', Parish: 'parish', Deanery: 'deanery', Society: 'society', School: 'school', Hospital: 'hospital' };
const CAP = { station: 'Station', parish: 'Parish', deanery: 'Deanery', society: 'Society', school: 'School', hospital: 'Hospital' };

/** Parent resolution (spec 5.2) - computed once, at submission time. */
async function resolveParent(level, unit) {
  if (level === 'station') { const p = await Parish.findById(unit.parishId).lean(); return { parentLevel: 'parish', parentId: p?._id, parentName: p?.name }; }
  if (level === 'parish') { const d = await Deanery.findById(unit.deaneryId).lean(); return { parentLevel: 'deanery', parentId: d?._id, parentName: d?.name }; }
  if (level === 'society') { const s = await Station.findById(unit.stationId).lean(); return { parentLevel: 'station', parentId: s?._id, parentName: s?.name }; }
  return { parentLevel: 'diocese', parentId: undefined, parentName: 'Diocese' };
}

r.get('/', ah(async (req, res) => {
  const { parentLevel, parentId, level, unitId, status } = req.query;
  const u = req.user;
  let f = {};
  if (!isDiocese(u)) {
    const mine = LV[u.unitLevel];
    const s = await getScope(req);
    const settings = await getSettings();
    const or = [{ level: mine, unitId: u.unitId }, { parentLevel: mine, parentId: u.unitId }];
    if (canActOnBehalf(settings, u.unitLevel) && s) {
      for (const k of ['deanery', 'parish', 'station', 'society']) {
        if (s.down[k]?.length) or.push({ level: k, unitId: { $in: s.down[k] } });
      }
    }
    f = { $or: or };
  }
  const and = [f];
  if (parentLevel) and.push({ parentLevel });
  if (parentId) and.push({ parentId });
  if (level) and.push({ level });
  if (unitId) and.push({ unitId });
  if (status) and.push({ status });
  res.json(await Report.find({ $and: and }).sort({ submittedAt: -1 }).limit(500).lean());
}));

r.post('/', ah(async (req, res) => {
  const u = req.user;
  const settings = await getSettings();
  const reqLv = String(req.body.level || '').toLowerCase();
  const behalfOk = !isDiocese(u) && canActOnBehalf(settings, u.unitLevel) && CAP[reqLv] && req.body.unitId && (await inSubtree(req, CAP[reqLv], req.body.unitId));
  const level = isDiocese(u) || behalfOk ? reqLv : LV[u.unitLevel];
  const unitId = isDiocese(u) || behalfOk ? req.body.unitId : u.unitId;
  if (!MODEL[level]) throw bad('This unit level cannot submit reports.');
  const unit = await MODEL[level].findById(unitId).lean();
  if (!unit) throw bad('Choose the unit this report is for.');
  if (!req.body.period) throw bad('Enter the reporting period.');
  const parent = await resolveParent(level, unit);
  const rep = await Report.create({ level, unitId: unit._id, unitName: unit.name, period: req.body.period, narrative: req.body.narrative, amount: Number(req.body.amount) || 0, ...parent, history: [{ status: 'Submitted', by: u.name }] });
  await audit(req, `submitted a ${level} report`, `${unit.name} - ${rep.period}`, 'Reports');
  res.status(201).json(rep);
}));

const canAct = (req, rep) => isDiocese(req.user) || (LV[req.user.unitLevel] === rep.parentLevel && uid(rep.parentId) === req.user.unitId);
const transition = (name, to, from, onlyDiocese = false) => r.post(`/:id/${name}`, ah(async (req, res) => {
  const rep = await Report.findById(req.params.id);
  if (!rep) throw notFound();
  if (onlyDiocese ? !isDiocese(req.user) : !canAct(req, rep)) throw forbidden(onlyDiocese ? 'Only the Diocese can force-approve.' : 'Only the receiving unit can act on this report.');
  if (from && !from.includes(rep.status)) throw bad(`A ${rep.status.toLowerCase()} report cannot be ${to.toLowerCase()}.`);
  rep.status = to;
  rep.history.push({ status: to, by: req.user.name, note: req.body?.note });
  await rep.save();
  await audit(req, `${name.replace('-', ' ')} report`, `${rep.unitName} - ${rep.period}`, 'Reports');
  res.json(rep);
}));
transition('receive', 'Received', ['Submitted']);
transition('approve', 'Approved', ['Submitted', 'Received']);
transition('return', 'Returned', ['Submitted', 'Received']);
transition('force-approve', 'Approved', null, true);
r.post('/:id/resubmit', ah(async (req, res) => {
  const rep = await Report.findById(req.params.id);
  if (!rep) throw notFound();
  const own = isDiocese(req.user) || (LV[req.user.unitLevel] === rep.level && uid(rep.unitId) === req.user.unitId);
  if (!own) throw forbidden();
  if (rep.status !== 'Returned') throw bad('Only returned reports can be resubmitted.');
  if (req.body.narrative !== undefined) rep.narrative = req.body.narrative;
  if (req.body.amount !== undefined) rep.amount = Number(req.body.amount) || 0;
  rep.status = 'Submitted';
  rep.history.push({ status: 'Submitted', by: req.user.name, note: 'Resubmitted' });
  await rep.save();
  await audit(req, 'resubmitted report', `${rep.unitName} - ${rep.period}`, 'Reports');
  res.json(rep);
}));
export default r;
