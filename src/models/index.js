import mongoose from 'mongoose';
import { tenantPlugin } from '../utils/tenant.js';
import { LEVELS, ROLES, METHODS, MEMBER_PAY_CATEGORIES } from '../utils/constants.js';

mongoose.plugin(tenantPlugin);
const { Schema } = mongoose;
const OID = Schema.Types.ObjectId;
const ref = (r, required = false) => ({ type: OID, ref: r, required });
const money = { type: Number, required: true, min: 0 };
const S = (def, opts = {}) => new Schema(def, { timestamps: true, ...opts });
const M = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

export const Diocese = M('Diocese', S({
  name: { type: String, required: true, trim: true },
  denomination: { type: String, default: 'Catholic', trim: true },
  code: { type: String, trim: true },
  currency: { type: String, default: '₦' },
  status: { type: String, enum: ['Active', 'Suspended'], default: 'Active' },
}, { noTenant: true }));

export const DioceseSettings = M('DioceseSettings', S({
  financialDelegationEnabled: { type: Boolean, default: false },
  delegationMode: { type: String, enum: ['Diocese Only', 'Diocese + Deaneries', 'Diocese + Deaneries + Parishes', 'Diocese + Deaneries + Parishes + Stations', 'Custom'], default: 'Diocese Only' },
  delegationMatrix: { Deanery: { type: Boolean, default: false }, Parish: { type: Boolean, default: false }, Station: { type: Boolean, default: false } },
  actOnBehalfMatrix: { Deanery: { type: Boolean, default: false }, Parish: { type: Boolean, default: false }, Station: { type: Boolean, default: false } },
  approvalRequired: { type: Boolean, default: false },
  paymentVerificationRequired: { type: Boolean, default: true },
  updatedBy: String,
}));

export const RefData = M('RefData', S({ key: { type: String, required: true }, values: [Schema.Types.Mixed] }));
export const Counter = M('Counter', S({ key: String, seq: { type: Number, default: 0 } }));

// ---- Organisation
export const Deanery = M('Deanery', S({ name: { type: String, required: true, trim: true }, dean: String, code: String, notes: String }));
export const Parish = M('Parish', S({ name: { type: String, required: true, trim: true }, deaneryId: ref('Deanery', true), type: { type: String, enum: ['Parish', 'Chaplaincy'], default: 'Parish' }, priest: String, families: { type: Number, min: 0 }, population: { type: Number, min: 0 } }));
export const Station = M('Station', S({ name: { type: String, required: true, trim: true }, parishId: ref('Parish', true), leader: String, families: { type: Number, min: 0 } }));
export const School = M('School', S({ name: { type: String, required: true, trim: true }, levelType: { type: String, enum: ['Nursery/Primary', 'Secondary'], default: 'Nursery/Primary' }, deaneryId: ref('Deanery'), head: String, students: { type: Number, min: 0 } }));
export const Hospital = M('Hospital', S({ name: { type: String, required: true, trim: true }, deaneryId: ref('Deanery'), admin: String, beds: { type: Number, min: 0 } }));
export const Department = M('Department', S({ name: { type: String, required: true, trim: true }, head: String, description: String }));

// ---- Membership
export const Society = M('Society', S({ name: { type: String, required: true, trim: true }, code: String, stationId: ref('Station', true), status: { type: String, enum: ['Active', 'Inactive'], default: 'Active' } }));
const memberSchema = S({
  memberCode: { type: String, required: true },
  firstName: { type: String, required: true, trim: true }, lastName: { type: String, required: true, trim: true },
  gender: { type: String, enum: ['Male', 'Female'], required: true }, phone: String,
  stationId: ref('Station', true), societyIds: [ref('Society')],
  status: { type: String, enum: ['Active', 'Inactive'], default: 'Active' }, dateJoined: Date,
});
memberSchema.index({ dioceseId: 1, memberCode: 1 }, { unique: true });
export const Member = M('Member', memberSchema);
export const MemberPayment = M('MemberPayment', S({
  memberId: ref('Member', true), societyId: ref('Society'), stationId: ref('Station', true),
  amount: money, date: { type: Date, default: Date.now },
  category: { type: String, default: 'Member Dues' },
  method: { type: String, enum: METHODS, default: 'Cash' }, reference: String, remittanceId: ref('SocietyRemittance'),
}));
export const SocietyRemittance = M('SocietyRemittance', S({
  societyId: ref('Society', true), stationId: ref('Station', true), period: String, amount: money,
  date: { type: Date, default: Date.now }, paymentIds: [ref('MemberPayment')], remittedBy: String,
}));

// ---- Reports
export const Report = M('Report', S({
  level: { type: String, enum: ['station', 'parish', 'deanery', 'society', 'school', 'hospital'], required: true },
  unitId: OID, unitName: String, period: { type: String, required: true }, narrative: String, amount: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['Submitted', 'Received', 'Approved', 'Returned'], default: 'Submitted' },
  parentLevel: String, parentId: OID, parentName: String, submittedAt: { type: Date, default: Date.now },
  history: [{ status: String, by: String, note: String, at: { type: Date, default: Date.now } }],
}));

// ---- Finance entries
const fin = (extra) => S({ date: { type: Date, required: true }, amount: money, reference: String, notes: String, ...extra });
export const BishopTray = M('BishopTray', fin({ parishId: ref('Parish', true) }));
export const Statutory = M('Statutory', fin({ parishId: ref('Parish', true), collectionType: { type: String, required: true } }));
export const OtherIncome = M('OtherIncome', fin({ parishId: ref('Parish', true), incomeType: { type: String, required: true } }));
export const SchoolIncome = M('SchoolIncome', fin({ schoolId: ref('School', true), incomeType: { type: String, required: true } }));
export const Percentage = M('Percentage', S({
  parishId: ref('Parish', true), collectionType: { type: String, required: true }, date: { type: Date, required: true },
  sourceAmount: money, rate: Number, due: Number, remitted: { type: Number, default: 0, min: 0 }, outstanding: Number, overpaid: Boolean,
  reference: String, notes: String,
}));

// ---- Assessments
export const Assessment = M('Assessment', S({
  title: { type: String, required: true },
  assessmentType: { type: String, enum: ['Fixed Levy', 'Percentage', 'Per Member', 'Per Society', 'Custom Allocation'], default: 'Fixed Levy' },
  targetLevel: { type: String, enum: ['Deanery', 'Parish', 'Station', 'Society'], required: true },
  distributionMethod: { type: String, enum: ['Equal Distribution', 'Fixed Amount per Unit', 'Percentage', 'Per Member', 'Per Society', 'Custom Allocation'], default: 'Equal Distribution' },
  totalAmount: { type: Number, default: 0, min: 0 }, unitValue: { type: Number, default: 0, min: 0 },
  reportingPeriod: String, dueDate: Date, description: String,
  status: { type: String, enum: ['Draft', 'Published', 'Closed', 'Pending Approval', 'Returned'], default: 'Draft' },
  issuingLevel: { type: String, default: 'Diocese' }, issuingUnitId: OID, issuingUnitName: String,
  targetUnitIds: [OID], allocations: [{ unitId: OID, amount: Number }], publishedAt: Date,
}));
export const Obligation = M('Obligation', S({
  assessmentId: ref('Assessment', true), title: String,
  unitLevel: { type: String, enum: ['Deanery', 'Parish', 'Station', 'Society'], required: true }, unitId: { type: OID, required: true }, unitName: String,
  assessedAmount: money, dueDate: Date,
  overrideStatus: { type: String, enum: ['', 'Waived', 'Cancelled'], default: '' },
  parentObligationId: ref('Obligation'), pendingApproval: { type: Boolean, default: false },
  approvalStatus: { type: String, enum: ['', 'Approved', 'Returned'], default: '' },
  createdByLevel: String, createdById: OID, createdByName: String,
}));
export const ObligationPayment = M('ObligationPayment', S({
  obligationId: ref('Obligation', true), amount: money, date: { type: Date, required: true },
  method: { type: String, enum: METHODS, default: 'Bank Transfer' }, reference: String, notes: String,
  verificationStatus: { type: String, enum: ['Pending Verification', 'Verified', 'Rejected'], default: 'Pending Verification' },
  flaggedForReview: Boolean, recordedBy: String, verifiedBy: String, verifiedAt: Date,
}));
export const VoluntaryContribution = M('VoluntaryContribution', S({
  contributionType: { type: String, required: true }, payerName: String,
  unitLevel: { type: String, enum: ['Diocese', 'Deanery', 'Parish', 'Station', 'Society'], required: true }, unitId: OID, unitName: String,
  amount: money, date: { type: Date, required: true }, method: { type: String, enum: METHODS, default: 'Cash' }, reference: String,
}));

// ---- Store
export const InventoryItem = M('InventoryItem', S({
  name: { type: String, required: true }, category: { type: String, default: 'Other' }, sku: String, unit: { type: String, default: 'pcs' },
  price: money, stock: { type: Number, required: true, min: 0 }, reorder: { type: Number, default: 0, min: 0 },
}));
export const Sale = M('Sale', S({
  time: { type: Date, default: Date.now }, customer: { type: String, default: 'Walk-in customer' },
  payment: { type: String, enum: ['Cash', 'POS Card', 'Bank Transfer'], default: 'Cash' },
  items: [{ _id: false, itemId: OID, name: String, price: Number, qty: Number }],
  subtotal: Number, discount: { type: Number, default: 0 }, total: Number, soldBy: String,
}));

// ---- Users & audit
const rolePermSchema = S({
  role: { type: String, enum: ROLES, required: true },
  permissions: { type: [String], default: [] },
  updatedBy: String,
});
rolePermSchema.index({ dioceseId: 1, role: 1 }, { unique: true });
export const RolePermission = M('RolePermission', rolePermSchema);

export const User = M('User', S({
  name: { type: String, required: true, trim: true }, email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false }, position: String, role: { type: String, enum: ROLES, required: true }, phone: String,
  status: { type: String, enum: ['Active', 'Inactive'], default: 'Active' },
  unitLevel: { type: String, enum: LEVELS, required: true }, unitId: OID, unitName: String,
  isPlatformAdmin: { type: Boolean, default: false },
  grantedPermissions: { type: [String], default: [] },
  revokedPermissions: { type: [String], default: [] },
}));
export const AuditLog = M('AuditLog', S({
  time: { type: Date, default: Date.now }, actor: String, actorId: OID, actorRole: String, unitLevel: String, unitId: OID,
  action: String, detail: String, module: String,
}, { timestamps: false }));
