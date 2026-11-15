import mongoose from 'mongoose';
import { Deanery, Parish, Station, Society } from '../models/index.js';
import { isDiocese, forbidden, uid } from './helpers.js';

const ids = (a) => a.map((x) => String(x._id));
const NONE = { _id: { $in: [] } };
export { NONE };

/** The units a user can see: `down` = self + descendants, `up` = ancestors. Null for Diocese (everything). */
export async function getScope(req) {
  if (req._scope !== undefined) return req._scope;
  const u = req.user;
  let s = null;
  if (!isDiocese(u)) {
    const down = { deanery: [], parish: [], station: [], society: [], school: [], hospital: [] };
    const up = { deanery: [], parish: [], station: [] };
    const oid = u.unitId;
    const stationsOf = async (pids) => ids(await Station.find({ parishId: { $in: pids } }).select('_id').lean());
    const societiesOf = async (sids) => ids(await Society.find({ stationId: { $in: sids } }).select('_id').lean());
    if (u.unitLevel === 'Deanery') {
      down.deanery = [oid];
      down.parish = ids(await Parish.find({ deaneryId: oid }).select('_id').lean());
      down.station = await stationsOf(down.parish);
      down.society = await societiesOf(down.station);
    } else if (u.unitLevel === 'Parish') {
      down.parish = [oid];
      const p = await Parish.findById(oid).lean();
      if (p) up.deanery = [uid(p.deaneryId)];
      down.station = await stationsOf([oid]);
      down.society = await societiesOf(down.station);
    } else if (u.unitLevel === 'Station') {
      down.station = [oid];
      const st = await Station.findById(oid).lean();
      if (st) { up.parish = [uid(st.parishId)]; const p = await Parish.findById(st.parishId).lean(); if (p) up.deanery = [uid(p.deaneryId)]; }
      down.society = await societiesOf([oid]);
    } else if (u.unitLevel === 'Society') {
      down.society = [oid];
      const so = await Society.findById(oid).lean();
      if (so) { up.station = [uid(so.stationId)]; const st = await Station.findById(so.stationId).lean(); if (st) { up.parish = [uid(st.parishId)]; const p = await Parish.findById(st.parishId).lean(); if (p) up.deanery = [uid(p.deaneryId)]; } }
    } else if (u.unitLevel === 'School') down.school = [oid];
    else if (u.unitLevel === 'Hospital') down.hospital = [oid];
    s = { down, up, vis: (k) => [...new Set([...(down[k] || []), ...(up[k] || [])])] };
  }
  req._scope = s;
  return s;
}

/** Read filter limiting a collection to the user's own subtree (field holds the unit id). */
export const scopeBy = (field, key) => async (req) => {
  const s = await getScope(req);
  return s ? { [field]: { $in: s.down[key] } } : {};
};
export const scopeVisible = (key) => async (req) => {
  const s = await getScope(req);
  return s ? { _id: { $in: s.vis(key) } } : {};
};

/** Resolve the full ancestor chain of a Station / Society / Parish. */
export async function chainOf(level, id) {
  const c = {};
  let l = level, cur = id;
  if (l === 'Society') { const so = await Society.findById(cur).lean(); if (!so) return c; c.society = so; cur = so.stationId; l = 'Station'; }
  if (l === 'Station') { const st = await Station.findById(cur).lean(); if (!st) return c; c.station = st; cur = st.parishId; l = 'Parish'; }
  if (l === 'Parish') { const p = await Parish.findById(cur).lean(); if (!p) return c; c.parish = p; cur = p.deaneryId; l = 'Deanery'; }
  if (l === 'Deanery') { const d = await Deanery.findById(cur).lean(); if (d) c.deanery = d; }
  return c;
}

/** Is `targetId` of `targetLevel` inside the subtree of user's unit? */
export async function inSubtree(req, targetLevel, targetId) {
  if (isDiocese(req.user)) return true;
  const s = await getScope(req);
  return (s.down[targetLevel.toLowerCase()] || []).includes(String(targetId));
}
export const assertSubtree = async (req, level, id) => {
  if (!(await inSubtree(req, level, id))) throw forbidden('That unit is outside your own branch of the hierarchy.');
};
export const oid = (x) => new mongoose.Types.ObjectId(String(x));
