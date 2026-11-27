import { ROLES } from './constants.js';

export const PERMISSIONS = [
  { key: 'store.view', label: 'View Church Store & sales history', module: 'Church Store' },
  { key: 'store.pos', label: 'Operate Point of Sale (POS)', module: 'Church Store' },
  { key: 'store.inventory', label: 'Manage store inventory (add/edit/delete)', module: 'Church Store' },

  { key: 'reports.submit', label: 'Submit unit reports', module: 'Reporting' },
  { key: 'reports.review', label: 'Receive, approve or return incoming reports', module: 'Reporting' },

  { key: 'finance.read', label: 'View finance records & overview', module: 'Finance' },
  { key: 'finance.write', label: 'Record & edit finance entries', module: 'Finance' },

  { key: 'obligations.pay', label: 'Record payments against obligations', module: 'Assessments' },
  { key: 'obligations.verify', label: 'Verify or reject obligation payments', module: 'Assessments' },
  { key: 'obligations.manage', label: 'Create & publish assessments', module: 'Assessments' },

  { key: 'members.read', label: 'View members & societies', module: 'Membership' },
  { key: 'members.write', label: 'Register & edit members and societies', module: 'Membership' },

  { key: 'org.manage', label: 'Add & edit organizational units', module: 'Administration' },
  { key: 'config.manage', label: 'Configure categories, entry points & hierarchy', module: 'Administration' },
  { key: 'users.manage', label: 'Manage users, roles & permissions', module: 'Administration' },
  { key: 'audit.read', label: 'View audit trail', module: 'Administration' },
];

export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);

const ALL = [...PERMISSION_KEYS];

export const DEFAULT_ROLE_PERMISSIONS = {
  'Bishop': ALL,
  'Curia / Diocesan Management': ALL,
  'System Administrator': ALL,
  'Finance Administrator': ALL.filter((k) => !['users.manage'].includes(k)),
  'Accountant': ALL.filter((k) => !['users.manage', 'config.manage'].includes(k)),
  'Assistant Accountant': ALL.filter((k) => !['users.manage', 'config.manage', 'obligations.manage'].includes(k)),
  'Office Assistant I': ['store.view', 'store.pos', 'reports.submit', 'finance.read', 'finance.write', 'obligations.pay', 'members.read', 'members.write'],
  'Office Assistant II': ['store.view', 'store.pos', 'reports.submit', 'finance.read', 'finance.write', 'obligations.pay', 'members.read', 'members.write'],
  'Diocesan Office Staff': ['store.view', 'store.pos', 'reports.submit', 'finance.read', 'finance.write', 'obligations.pay', 'members.read', 'members.write'],

  'Dean': ['reports.submit', 'reports.review', 'finance.read', 'obligations.pay'],
  'Deanery Officer': ['reports.submit', 'reports.review', 'finance.read', 'obligations.pay'],

  'Parish Priest': ['reports.submit', 'reports.review', 'finance.read', 'finance.write', 'obligations.pay', 'org.manage'],
  'Parish Administrator': ['reports.submit', 'reports.review', 'finance.read', 'finance.write', 'obligations.pay', 'org.manage'],
  'Parish Finance Officer': ['reports.submit', 'reports.review', 'finance.read', 'finance.write', 'obligations.pay'],
  'Parish Data Entry Officer': ['reports.submit', 'finance.read', 'finance.write', 'obligations.pay'],

  'Station Data Entry Officer': ['reports.submit', 'reports.review', 'members.read', 'members.write', 'obligations.pay'],
  'Society Treasurer': ['reports.submit', 'members.read', 'members.write', 'obligations.pay'],

  'School Administrator': ['reports.submit', 'finance.read', 'finance.write'],
  'School Finance Officer': ['reports.submit', 'finance.read', 'finance.write'],
  'School Data Entry Officer': ['reports.submit', 'finance.read', 'finance.write'],

  'Hospital Administrator': ['reports.submit'],
  'Hospital Finance Officer': ['reports.submit'],
  'Hospital Data Entry Officer': ['reports.submit'],
};

export const filterValidPerms = (arr) =>
  Array.isArray(arr) ? [...new Set(arr.filter((k) => PERMISSION_KEYS.includes(k)))] : [];

export function resolvePermissions(user, roleDocs = []) {
  const map = new Map(roleDocs.map((d) => [d.role, d.permissions]));
  const base = map.has(user.role) ? map.get(user.role) : (DEFAULT_ROLE_PERMISSIONS[user.role] || []);
  const set = new Set(base);
  for (const g of user.grantedPermissions || []) {
    if (PERMISSION_KEYS.includes(g)) set.add(g);
  }
  for (const r of user.revokedPermissions || []) {
    set.delete(r);
  }
  if (user.unitLevel === 'Diocese' && user.role === 'System Administrator') {
    set.add('users.manage');
    set.add('config.manage');
  }
  return [...set];
}

export function buildRoleMatrix(roleDocs = []) {
  const map = new Map(roleDocs.map((d) => [d.role, d.permissions]));
  const out = {};
  for (const role of ROLES) {
    out[role] = map.has(role) ? map.get(role) : (DEFAULT_ROLE_PERMISSIONS[role] || []);
  }
  return out;
}
