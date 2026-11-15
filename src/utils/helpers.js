export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const bad = (m) => new HttpError(400, m);
export const forbidden = (m = 'You are not permitted to perform this action.') => new HttpError(403, m);
export const notFound = (m = 'Record not found.') => new HttpError(404, m);
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const escapeRx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const isDiocese = (u) => u?.unitLevel === 'Diocese';
export const uid = (x) => (x == null ? x : String(x));
const OMIT = ['_id', 'id', 'dioceseId', 'createdAt', 'updatedAt', '__v'];
export const clean = (b, extra = []) => {
  const o = { ...b };
  for (const k of [...OMIT, ...extra]) delete o[k];
  return o;
};
