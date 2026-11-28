import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import * as M from './models/index.js';
import { als } from './utils/tenant.js';
import { REFERENCE } from './utils/constants.js';
import { DEANERIES_AND_PARISHES, OFFICIAL_SCHOOLS, OFFICIAL_HOSPITALS, OFFICIAL_DEPARTMENTS, FINANCE_STAFF } from './utils/configList.js';
import { OFFICIAL_DEANERIES, OFFICIAL_NURSERY_PRIMARY_SCHOOLS, OFFICIAL_SECONDARY_SCHOOLS, OFFICIAL_HOSPITALS, OFFICIAL_FINANCE_STAFF } from './utils/dioceseConfigData.js';

await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dms');
await mongoose.connection.dropDatabase();
await Promise.all(Object.values(M).map((m) => m.syncIndexes?.()));
const diocese = await M.Diocese.create({ name: 'Catholic Diocese of Ikot Ekpene', code: 'IKE', currency: '₦' });
const d = String(diocese._id);

await als.run({ dioceseId: d }, async () => {
  const pw = await bcrypt.hash('Password123!', 10);
  const day = (n) => new Date(Date.now() + n * 86400000);

  for (const [key, values] of Object.entries(REFERENCE)) await M.RefData.create({ key, values });
  await M.DioceseSettings.create({}); // safe default: delegation OFF
  await M.Counter.create({ key: 'member', seq: 5 });
  await M.Counter.create({ key: 'deanery', seq: OFFICIAL_DEANERIES.length });

  // Official Deaneries & Parishes from Catholic Diocese of Ikot Ekpene Configuration List
  const deaneries = await M.Deanery.insertMany(OFFICIAL_DEANERIES.map((x) => ({ name: x.name, code: x.code })));
  const parishes = await M.Parish.insertMany(
    OFFICIAL_DEANERIES.flatMap((dItem, di) =>
      dItem.parishes.map((p, k) => ({
        name: p.name,
        deaneryId: deaneries[di]._id,
        type: p.type,
        families: 120 + ((di * 7 + k) % 10) * 15,
        population: 900 + ((di * 7 + k) % 10) * 120,
      }))
    )
  );
  const stations = await M.Station.insertMany(parishes.slice(0, 6).flatMap((p, i) => [1, 2].map((n) => ({ name: `${p.name.split(',')[0].replace(/ Parish| Pro-Cathedral| Cathedral| Chaplaincy/g, '')} Station ${n}`, parishId: p._id, leader: `Catechist ${i}${n}`, families: 30 + n * 8 }))));
  const societies = await M.Society.insertMany(stations.flatMap((s) => [['Catholic Men Organisation', 'CMO'], ['Catholic Women Organisation', 'CWO']].map(([name, code]) => ({ name, code, stationId: s._id }))));
  const [names, last] = [['Emmanuel', 'Grace', 'Ime', 'Blessing', 'Uduak', 'Mfon', 'Nsikak', 'Affiong'], ['Akpan', 'Udoh', 'Ekanem', 'Okon', 'Inyang', 'Essien']];
  let seq = 100;
  const members = await M.Member.insertMany(stations.slice(0, 6).flatMap((s, si) => Array.from({ length: 5 }, (_, k) => {
    const soc = societies.filter((x) => String(x.stationId) === String(s._id));
    return { memberCode: `MEM-${String(++seq).padStart(6, '0')}`, firstName: names[(si + k) % 8], lastName: last[(si * 2 + k) % 6], gender: k % 2 ? 'Female' : 'Male', phone: `0803${String(1000000 + si * 5 + k)}`, stationId: s._id, societyIds: k < 4 ? [soc[k % 2]._id] : [], dateJoined: day(-400 + k * 20) };
  })));
  await M.Counter.updateOne({ key: 'member' }, { seq: seq - 100 });
  const schools = await M.School.insertMany([
    ...OFFICIAL_NURSERY_PRIMARY_SCHOOLS.map((name) => ({ name, levelType: 'Nursery/Primary' })),
    ...OFFICIAL_SECONDARY_SCHOOLS.map((name) => ({ name, levelType: 'Secondary' })),
  ]);
  const hospitals = await M.Hospital.insertMany(OFFICIAL_HOSPITALS.map((name) => ({ name })));
  await M.Department.insertMany([{ name: 'Diocesan Finance Office', head: 'Rev. Fr. Gerald Akata' }, { name: 'Pastoral Office', head: 'Vicar General' }]);

  // Users - Official Finance Office Staff + one demo login per level (all use Password123!)
  const mk = (name, email, role, unitLevel, u, extra = {}) => ({ name, email, role, unitLevel, unitId: u?._id, unitName: u?.name || 'Diocese', passwordHash: pw, dioceseId: diocese._id, position: extra.position || role, phone: extra.phone });
  await M.User.insertMany([
    ...OFFICIAL_FINANCE_STAFF.map((st) => mk(st.name, st.email, st.role, 'Diocese', null, { position: st.position, phone: st.phone })),
    mk('Diocesan Administrator', 'admin@dms.test', 'System Administrator', 'Diocese'),
    mk('Mrs. Grace Ephraim Affiah', 'accountant@dms.test', 'Accountant', 'Diocese', null, { phone: '08037294345' }),
    mk('Dean of Abak', 'deanery@dms.test', 'Dean', 'Deanery', deaneries[0]),
    mk('Parish Finance Officer', 'parish@dms.test', 'Parish Finance Officer', 'Parish', parishes[0]),
    mk('Station Officer', 'station@dms.test', 'Station Data Entry Officer', 'Station', stations[0]),
    mk('Society Treasurer', 'society@dms.test', 'Society Treasurer', 'Society', societies[0]),
    mk('School Administrator', 'school@dms.test', 'School Administrator', 'School', schools[0]),
    mk('Hospital Administrator', 'hospital@dms.test', 'Hospital Administrator', 'Hospital', hospitals[0]),
  ]);

  // Finance sample on first 6 parishes
  const rnd = (a, b) => Math.round((a + ((b - a) * ((seq++ * 9301 + 49297) % 233280)) / 233280) / 1000) * 1000;
  for (const p of parishes.slice(0, 6)) {
    await M.BishopTray.create({ parishId: p._id, date: day(-20), amount: rnd(40000, 180000), reference: 'BT-' + p.name.slice(0, 3).toUpperCase() });
    await M.Statutory.create({ parishId: p._id, collectionType: 'Seminary Collection', date: day(-12), amount: rnd(20000, 90000) });
    await M.Statutory.create({ parishId: p._id, collectionType: 'Mission Sunday Collection', date: day(-6), amount: rnd(20000, 90000) });
    await M.OtherIncome.create({ parishId: p._id, incomeType: 'Cathedraticum', date: day(-9), amount: rnd(30000, 120000) });
    const src = rnd(300000, 900000);
    await M.Percentage.create({ parishId: p._id, collectionType: '40% Tithes', date: day(-15), sourceAmount: src, rate: 0.4, due: src * 0.4, remitted: src * 0.25, outstanding: src * 0.15 });
  }
  await M.SchoolIncome.insertMany([{ schoolId: schools[0]._id, incomeType: 'Tuition Fees', date: day(-30), amount: 1250000 }, { schoolId: schools[1]._id, incomeType: 'Boarding Fees', date: day(-25), amount: 2100000 }]);
  await M.VoluntaryContribution.insertMany([{ contributionType: 'Donation', payerName: 'Chief E. Etuk', unitLevel: 'Diocese', unitName: 'Diocese', amount: 500000, date: day(-8), method: 'Bank Transfer' }, { contributionType: 'Thanksgiving', payerName: '', unitLevel: 'Parish', unitId: parishes[0]._id, unitName: parishes[0].name, amount: 75000, date: day(-3), method: 'Cash' }]);

  // Member collections + one remittance (drill-down demo)
  const st0 = stations[0], soc0 = societies.find((x) => String(x.stationId) === String(st0._id));
  const mem0 = members.filter((m) => m.societyIds.map(String).includes(String(soc0._id))).slice(0, 2);
  const pays = await M.MemberPayment.insertMany(mem0.map((m) => ({ memberId: m._id, societyId: soc0._id, stationId: st0._id, amount: 5000, category: 'Society Dues', date: day(-5) })));
  const rem = await M.SocietyRemittance.create({ societyId: soc0._id, stationId: st0._id, period: 'This month', amount: 10000, paymentIds: pays.map((p) => p._id), remittedBy: 'Society Treasurer' });
  await M.MemberPayment.updateMany({ _id: { $in: pays.map((p) => p._id) } }, { remittanceId: rem._id });

  // Assessment -> obligations
  const a = await M.Assessment.create({ title: '2026 Diocesan Development Levy', assessmentType: 'Fixed Levy', targetLevel: 'Deanery', distributionMethod: 'Equal Distribution', totalAmount: 3000000, reportingPeriod: '2026', dueDate: day(30), status: 'Published', publishedAt: new Date() });
  const obs = await M.Obligation.insertMany(deaneries.map((x) => ({ assessmentId: a._id, title: a.title, unitLevel: 'Deanery', unitId: x._id, unitName: x.name, assessedAmount: 1000000, dueDate: day(30), createdByLevel: 'Diocese', createdByName: 'Diocese' })));
  const a2 = await M.Assessment.create({ title: 'Seminary Support Levy', targetLevel: 'Parish', distributionMethod: 'Fixed Amount per Unit', unitValue: 50000, totalAmount: 300000, dueDate: day(-10), status: 'Published', publishedAt: new Date() });
  const obs2 = await M.Obligation.insertMany(parishes.map((x) => ({ assessmentId: a2._id, title: a2.title, unitLevel: 'Parish', unitId: x._id, unitName: x.name, assessedAmount: 50000, dueDate: day(-10), createdByLevel: 'Diocese', createdByName: 'Diocese' })));
  await M.ObligationPayment.insertMany([
    { obligationId: obs[0]._id, amount: 400000, date: day(-2), method: 'Bank Transfer', reference: 'TRF-2201', verificationStatus: 'Verified', recordedBy: 'Dean of Abak', verifiedBy: 'Diocesan Accountant' },
    { obligationId: obs[0]._id, amount: 100000, date: day(-1), method: 'Cash', reference: 'RCPT-77', verificationStatus: 'Pending Verification', recordedBy: 'Dean of Abak' },
    { obligationId: obs[1]._id, amount: 1000000, date: day(-3), method: 'Bank Transfer', verificationStatus: 'Verified', verifiedBy: 'Diocesan Accountant' },
    { obligationId: obs2[0]._id, amount: 20000, date: day(-4), method: 'Mobile Money', verificationStatus: 'Pending Verification', recordedBy: 'Parish Finance Officer' },
  ]);

  await M.Report.insertMany([
    { level: 'station', unitId: st0._id, unitName: st0.name, period: 'September 2026', narrative: 'Steady attendance; Easter-season outreach held.', amount: 85000, parentLevel: 'parish', parentId: parishes[0]._id, parentName: parishes[0].name, history: [{ status: 'Submitted', by: 'Station Officer' }] },
    { level: 'parish', unitId: parishes[3]._id, unitName: parishes[3].name, period: 'September 2026', narrative: 'All stations reported; youth week concluded.', amount: 640000, parentLevel: 'deanery', parentId: deaneries[1]._id, parentName: deaneries[1].name, history: [{ status: 'Submitted', by: 'Parish officer' }] },
    { level: 'hospital', unitId: hospitals[0]._id, unitName: hospitals[0].name, period: 'September 2026', narrative: 'Outpatient volumes up 8%.', amount: 3200000, parentLevel: 'diocese', parentName: 'Diocese', history: [{ status: 'Submitted', by: 'Hospital Administrator' }] },
  ]);
  await M.InventoryItem.insertMany([
    { name: 'Roman Missal', category: 'Church Books', sku: 'BK-001', unit: 'pcs', price: 18000, stock: 12, reorder: 5 }, { name: 'Rosary (wooden)', category: 'Sacramentals', sku: 'SC-010', price: 1500, stock: 4, reorder: 10 },
    { name: 'Altar candles (box)', category: 'Candles & Wax', sku: 'CW-004', unit: 'box', price: 9500, stock: 30, reorder: 8 }, { name: 'Chasuble (green)', category: 'Vestments', sku: 'VS-002', price: 65000, stock: 3, reorder: 2 },
    { name: 'Divine Mercy picture', category: 'Devotional Items', sku: 'DV-007', price: 2500, stock: 40, reorder: 10 },
  ]);
  await M.AuditLog.create({ actor: 'System', action: 'seeded demo data', detail: 'Initial setup', module: 'System' });
});
console.log('\nSeed complete. Sign in with (password for all: Password123!):');
for (const e of ['admin', 'accountant', 'deanery', 'parish', 'station', 'society', 'school', 'hospital']) console.log(`  ${e}@dms.test`);
await mongoose.disconnect();
