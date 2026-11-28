import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import * as M from '../models/index.js';
import { als } from './tenant.js';
import { REFERENCE } from './constants.js';

export const FINANCE_STAFF = [
  { name: 'Rev. Fr. Gerald Akata', role: 'Finance Administrator', phone: '07089558100', email: 'finance.admin@dms.org' },
  { name: 'Mrs. Grace Ephraim Affiah', role: 'Accountant', phone: '08037294345', email: 'accountant@dms.org' },
  { name: 'Mr. Imoh Clarence Abara', role: 'Assistant Accountant', phone: '08061387271', email: 'asst.accountant@dms.org' },
  { name: 'Mr. Saviour Benedict Umoren', role: 'Office Assistant I', phone: '07037664930', email: 'office.assistant1@dms.org' },
  { name: 'Mrs. Catherine Charles Effiong', role: 'Office Assistant II', phone: '08035657072', email: 'office.assistant2@dms.org' },
];

export const DEANERIES_AND_PARISHES = [
  {
    name: 'Abak Deanery',
    code: 'DN-01',
    parishes: [
      { name: 'St. John Pro-Cathedral, Abak', type: 'Parish' },
      { name: 'St. Michael Parish, Midim', type: 'Parish' },
      { name: 'Immaculate Conception Parish, Afaha Obong', type: 'Parish' },
      { name: 'St. Anthony Parish, Nkwot', type: 'Parish' },
      { name: 'St. Anthony Parish, Obong', type: 'Parish' },
      { name: 'St. Theresa Parish, Afaha Obong', type: 'Parish' },
      { name: 'St. Patrick Parish, Midim', type: 'Parish' },
      { name: 'St. Paul, Utu Etim Ekpo', type: 'Parish' },
      { name: 'St. Patrick, Obio Ndot', type: 'Parish' },
      { name: 'Our Lady of Mercy Chaplaincy, Abak', type: 'Chaplaincy' },
      { name: 'St. Bernard Chaplaincy, Ibagwa', type: 'Chaplaincy' },
      { name: 'Pope John Paul II Chaplaincy, Obio Akpa', type: 'Chaplaincy' },
    ],
  },
  {
    name: 'Ifuho Deanery',
    code: 'DN-02',
    parishes: [
      { name: 'St. Anne Cathedral Parish, Ifuho', type: 'Parish' },
      { name: 'St. Theresa Parish, Abak Oko', type: 'Parish' },
      { name: 'St. Peter Parish, Ifa Nkari', type: 'Parish' },
      { name: 'St. Joseph Parish, Abiakpo Ntak Inyang', type: 'Parish' },
      { name: 'St. Mary Catholic Parish, Ikot Atasung/Ikot Obong Otoro', type: 'Parish' },
      { name: 'Immaculate Conception Parish, Ikot Ekpene', type: 'Parish' },
      { name: 'St. Michael Parish, Ikot Etok Udo', type: 'Parish' },
      { name: 'St. Vincent De Paul Parish, Ikot Obong Edong', type: 'Parish' },
      { name: 'St. Francis Xavier Parish, Ikot Osurua', type: 'Parish' },
      { name: 'Holy Rosary Parish, Ikpe Ikot Nkon', type: 'Parish' },
      { name: 'St. Dominic Parish, G.R.A, Ikot Ekpene', type: 'Parish' },
      { name: 'St. Anne Parish, Abiakpo Ikot Essien', type: 'Parish' },
      { name: 'St. Mary Parish, Ikot Inyang', type: 'Parish' },
      { name: 'St. Mary Parish, Atan', type: 'Parish' },
    ],
  },
  {
    name: 'Ika Deanery',
    code: 'DN-03',
    parishes: [
      { name: 'St. Patrick Parish, Ika', type: 'Parish' },
      { name: 'St. Bernard Parish, Ikot Udom', type: 'Parish' },
      { name: 'St. James Parish, Ikot Osukpong', type: 'Parish' },
      { name: 'St. Bernard Parish, Nto Udo Enwan', type: 'Parish' },
    ],
  },
  {
    name: 'Inen Deanery',
    code: 'DN-04',
    parishes: [
      { name: 'St. Alban Parish, Inen', type: 'Parish' },
      { name: 'St. Joseph Catholic Parish, Asakpa', type: 'Parish' },
      { name: 'St. Michael Parish, Ikot Etim', type: 'Parish' },
      { name: 'St. Paul Catholic Parish, Ekparakwa', type: 'Parish' },
      { name: 'St. Joseph Catholic Parish, Iwukem', type: 'Parish' },
    ],
  },
  {
    name: 'Nto Edino Deanery',
    code: 'DN-05',
    parishes: [
      { name: 'St. Andrew Parish, Nto Edino', type: 'Parish' },
      { name: 'St. Joseph Catholic Parish, Mbat Esifon', type: 'Parish' },
      { name: 'St. Peter Parish, Ikot Ukpong', type: 'Parish' },
      { name: 'Sacred Heart Parish, Ikwen', type: 'Parish' },
      { name: 'St. Theresa Parish, Nko', type: 'Parish' },
      { name: 'Immaculate Conception Parish, Abiakpo Nkap', type: 'Parish' },
      { name: 'St. Mary Catholic Parish, Nto Edino I', type: 'Parish' },
    ],
  },
  {
    name: 'Ukana Deanery',
    code: 'DN-06',
    parishes: [
      { name: 'Parish of Assumption, Ukana', type: 'Parish' },
      { name: 'St. Peter Parish, Adiasim', type: 'Parish' },
      { name: 'Assumption Parish, Ikpe Annang', type: 'Parish' },
      { name: 'Most Holy Rosary, Akpa Utong', type: 'Parish' },
      { name: 'Holy Trinity Parish, Ikpe Annang', type: 'Parish' },
    ],
  },
  {
    name: 'Urua Akpan Deanery',
    code: 'DN-07',
    parishes: [
      { name: 'St. Brigid Parish, Urua Akpan', type: 'Parish' },
      { name: 'St. Anthony Parish, Ekpeyong Atai', type: 'Parish' },
      { name: 'St. Joseph Parish, Okon', type: 'Parish' },
      { name: 'St. Peter Parish, Urua Edet Obo', type: 'Parish' },
      { name: 'St. Anne Catholic Parish, Ibiakpan', type: 'Parish' },
      { name: 'St. Charles Parish, Ukana Uwa West', type: 'Parish' },
      { name: 'Christ the King Parish, Odoro Ikot', type: 'Parish' },
      { name: 'St. Mary Catholic Parish, Okon', type: 'Parish' },
    ],
  },
];

export const OFFICIAL_SCHOOLS = [
  ...[
    'Holy Child International Nursery/Primary School, Ikot Ekpene',
    'St. Brigid Nursery/Primary School, Urua Akpan',
    'St. Joseph Nursery/Primary School, Okon',
    'Cardinal Ekandem Nursery/Primary School, Abak',
    'Divine Love Nursery/Primary School, Utu. Etim Ekpo',
    'Immaculate Conception Nursery/Primary School, Afaha Obong',
    'Holy Family Nursery/Primary School, Urua Edet Obo',
    'Holy Child International Nursery/Primary School, Ukana Iba',
    'Holy Child International Nursery/Primary School, Ik Etim',
    'St. Vincent De Paul Nursery/Primary School, Ikot Obong',
    'Trinity Model Nursery/Primary School, Utu Edem Usung',
    'Holy Innocent Nursery/Primary School, Midim',
    'Ave Maria Nursery/Primary School, Ikwen',
    'Assumption Nursery/Primary School, Ikpe Annang',
    'Christ The King Nursery/Primary School, Odoro Ikot',
    'St. Joseph Ideal Nursery/Primary School, Abiakpo Ntak Inyang',
    'Infant Jesus Nursery/Primary School, Ibiakpan',
    'Mother of Christ Nursery/Primary School, Urua Inyang, Ika LGA',
    'Notre Dame Nursery/Primary School, Ikot Etok Udo',
    'Holy Family Nursery/Primary School, Ikpe Ikot Nkon',
    'St. Andrew Nursery/Primary School, Nto Edino',
    'All Saints Nursery/Primary School, Ukana Uwa West',
    'Our Lady of Fatima Nursery/Primary School, Ikot Atasung',
    'Marianum Nursery/Primary School, Obong Nkwot Ikono',
    'Marian Infant Jesus Nursery/Primary School, Ifa Nkari',
  ].map((name) => ({ name, levelType: 'Nursery/Primary' })),
  ...[
    'Holy Family College, Oku Abak',
    "Holy Child Girls' Secondary School, Ifuho Ikot Ekpene",
    "Notre Dame Girls' Secondary School, Urua Edet Obo",
    'St. Columbanus Secondary School, Ikwen',
  ].map((name) => ({ name, levelType: 'Secondary' })),
];

export const OFFICIAL_HOSPITALS = [
  { name: 'Mercy Hospital, Abak' },
  { name: 'Divine Love Hospital, Utu Ikot Imonte' },
  { name: 'St. Joseph Hospital, Ukana Iba' },
  { name: 'St. Mary Hospital, Urua Akpan' },
];

export const OFFICIAL_DEPARTMENTS = [
  { name: 'Diocesan Finance Office', head: 'Rev. Fr. Gerald Akata', description: 'Central diocesan finance, accounting, and collections secretariat.' },
  { name: 'Pastoral Office', head: 'Vicar General', description: 'Diocesan pastoral coordination.' },
];

/**
 * Idempotently imports any missing official Deaneries, Parishes/Chaplaincies,
 * Schools, Hospitals, Departments, and Finance Office staff into the current tenant.
 */
export async function importOfficialConfigList({ dioceseId, staffPassword = null } = {}) {
  const counts = { deaneries: 0, parishes: 0, schools: 0, hospitals: 0, departments: 0, staff: 0 };

  for (const d of DEANERIES_AND_PARISHES) {
    let deanery = await M.Deanery.findOne({ name: d.name });
    if (!deanery) {
      deanery = await M.Deanery.create({ name: d.name, code: d.code });
      counts.deaneries++;
    }
    for (const p of d.parishes) {
      const exists = await M.Parish.exists({ name: p.name, deaneryId: deanery._id });
      if (!exists) {
        await M.Parish.create({ name: p.name, type: p.type, deaneryId: deanery._id });
        counts.parishes++;
      }
    }
  }

  const dnCounter = await M.Counter.findOne({ key: 'deanery' });
  if (!dnCounter || dnCounter.seq < DEANERIES_AND_PARISHES.length) {
    await M.Counter.findOneAndUpdate({ key: 'deanery' }, { $set: { seq: DEANERIES_AND_PARISHES.length } }, { upsert: true });
  }

  for (const s of OFFICIAL_SCHOOLS) {
    if (!(await M.School.exists({ name: s.name }))) {
      await M.School.create(s);
      counts.schools++;
    }
  }
  for (const h of OFFICIAL_HOSPITALS) {
    if (!(await M.Hospital.exists({ name: h.name }))) {
      await M.Hospital.create(h);
      counts.hospitals++;
    }
  }
  for (const dep of OFFICIAL_DEPARTMENTS) {
    if (!(await M.Department.exists({ name: dep.name }))) {
      await M.Department.create(dep);
      counts.departments++;
    }
  }

  const defaultHash = await bcrypt.hash(staffPassword || crypto.randomBytes(12).toString('base64url'), 10);
  for (const st of FINANCE_STAFF) {
    if (!(await M.User.exists({ email: st.email }))) {
      await M.User.create({
        name: st.name,
        email: st.email,
        role: st.role,
        position: st.role,
        phone: st.phone,
        unitLevel: 'Diocese',
        unitName: 'Diocese',
        passwordHash: defaultHash,
        dioceseId,
      });
      counts.staff++;
    }
  }

  return counts;
}

export async function ensureOfficialDioceseConfig({ defaultStaffPassword = 'Password123!' } = {}) {
  let diocese = await M.Diocese.findOne();
  if (!diocese) {
    diocese = await M.Diocese.create({
      name: process.env.DIOCESE_NAME || 'Catholic Diocese of Ikot Ekpene',
      code: process.env.DIOCESE_CODE || 'IKE',
      currency: process.env.DIOCESE_CURRENCY || '₦',
    });
  }
  const dId = String(diocese._id);
  let summary = {};
  await als.run({ dioceseId: dId }, async () => {
    for (const [key, values] of Object.entries(REFERENCE)) {
      if (!(await M.RefData.exists({ key }))) await M.RefData.create({ key, values });
    }
    if (!(await M.DioceseSettings.exists({}))) await M.DioceseSettings.create({});
    summary = await importOfficialConfigList({ dioceseId: diocese._id, staffPassword: defaultStaffPassword });
  });
  return { diocese, summary };
}
