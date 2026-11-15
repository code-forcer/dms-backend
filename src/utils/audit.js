import { AuditLog } from '../models/index.js';
/** Append-only audit trail. The actor always comes from the authenticated session. */
export async function audit(req, action, detail = '', module = 'System') {
  try {
    const u = req.user;
    await AuditLog.create({ actor: u.name, actorId: u.id, actorRole: u.role, unitLevel: u.unitLevel, unitId: u.unitId, action, detail, module });
  } catch (e) { console.error('audit failed', e.message); }
}
