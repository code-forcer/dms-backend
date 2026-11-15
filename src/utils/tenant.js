import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose from 'mongoose';

/** Per-request tenant (Diocese) context. Every model is automatically scoped to it. */
export const als = new AsyncLocalStorage();
export const currentTenant = () => als.getStore()?.dioceseId;

export function tenantPlugin(schema) {
  if (schema.options.noTenant) return;
  schema.add({ dioceseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Diocese', index: true } });
  schema.pre('validate', function () {
    const t = currentTenant();
    if (t && !this.dioceseId) this.dioceseId = t;
  });
  const ops = ['find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete', 'countDocuments', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany'];
  schema.pre(ops, function () {
    const t = currentTenant();
    if (t) this.where({ dioceseId: t });
  });
  schema.pre('aggregate', function () {
    const t = currentTenant();
    if (t) this.pipeline().unshift({ $match: { dioceseId: new mongoose.Types.ObjectId(t) } });
  });
  schema.pre('insertMany', function (next, docs) {
    const t = currentTenant();
    if (t) for (const d of [].concat(docs)) if (!d.dioceseId) d.dioceseId = t;
    next();
  });
}
