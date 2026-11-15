import { Router } from 'express';
import { ah, clean, escapeRx, forbidden, notFound, isDiocese, uid } from './helpers.js';
import { audit } from './audit.js';
import { NONE } from './scope.js';

/**
 * Generic, scoped CRUD router.
 * lock: { Parish: 'parishId' } -> a user at that level can only write rows whose field equals their own unit
 *       (the field is auto-filled when omitted). Diocese bypasses (audited super-permission).
 */
export function crud(Model, o) {
  const r = Router();
  const { module, label = (d) => d.name || String(d._id), search = [], filters = [], populate, scope, lock = {}, prepare, canRead, canWrite, beforeDelete, sort = { createdAt: -1 }, readLevels } = o;

  const readFilter = async (req) => {
    if (canRead && !(await canRead(req))) return NONE;
    if (readLevels && !isDiocese(req.user) && !readLevels.includes(req.user.unitLevel)) return NONE;
    return scope ? await scope(req) : {};
  };
  const lockOk = (req, body) => {
    if (isDiocese(req.user)) return true;
    const field = lock[req.user.unitLevel];
    return !!field && uid(body[field]) === req.user.unitId;
  };
  const allowed = async (req, body) => {
    if (canWrite) return canWrite(req, body);
    return lockOk(req, body);
  };
  const fillLock = (req, body) => {
    const field = lock[req.user.unitLevel];
    if (!isDiocese(req.user) && field && !body[field]) body[field] = req.user.unitId;
  };
  const byId = async (req) => {
    const f = await readFilter(req);
    const doc = await Model.findOne({ $and: [{ _id: req.params.id }, f] });
    if (!doc) throw notFound();
    return doc;
  };

  r.get('/', ah(async (req, res) => {
    let f = await readFilter(req);
    const extra = {};
    for (const k of filters) if (req.query[k] !== undefined && req.query[k] !== '') extra[k] = req.query[k];
    const and = [f, extra];
    if (req.query.q && search.length) { const rx = new RegExp(escapeRx(req.query.q), 'i'); and.push({ $or: search.map((s) => ({ [s]: rx })) }); }
    let q = Model.find({ $and: and }).sort(sort).limit(Math.min(+req.query.limit || 1000, 2000));
    if (populate) q = q.populate(populate);
    res.json(await q.lean());
  }));
  r.get('/:id', ah(async (req, res) => {
    const doc = await byId(req);
    if (populate) await doc.populate(populate);
    res.json(doc);
  }));
  r.post('/', ah(async (req, res) => {
    let body = clean(req.body);
    fillLock(req, body);
    if (prepare) body = (await prepare(req, body, null)) || body;
    if (!(await allowed(req, body))) throw forbidden('You can only create records for your own unit.');
    const doc = await Model.create(body);
    await audit(req, `created ${module.toLowerCase()} record`, label(doc), module);
    res.status(201).json(doc);
  }));
  r.put('/:id', ah(async (req, res) => {
    const doc = await byId(req);
    if (!(await allowed(req, doc.toObject()))) throw forbidden('This record belongs to another unit.');
    let body = { ...doc.toObject(), ...clean(req.body) };
    if (prepare) body = (await prepare(req, body, doc)) || body;
    if (!(await allowed(req, body))) throw forbidden('You cannot move this record to another unit.');
    doc.set(clean(body));
    await doc.save();
    await audit(req, `updated ${module.toLowerCase()} record`, label(doc), module);
    res.json(doc);
  }));
  r.delete('/:id', ah(async (req, res) => {
    const doc = await byId(req);
    if (!(await allowed(req, doc.toObject()))) throw forbidden('This record belongs to another unit.');
    if (beforeDelete) await beforeDelete(req, doc);
    await doc.deleteOne();
    await audit(req, `deleted ${module.toLowerCase()} record`, label(doc), module);
    res.json({ ok: true });
  }));
  return r;
}
