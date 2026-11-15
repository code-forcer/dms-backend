export const LEVELS = ['Diocese', 'Deanery', 'Parish', 'Station', 'Society', 'School', 'Hospital'];
export const ROLES = [
  'Bishop', 'Curia / Diocesan Management', 'Finance Administrator', 'Accountant', 'Assistant Accountant',
  'Office Assistant I', 'Office Assistant II', 'Diocesan Office Staff', 'System Administrator',
  'Dean', 'Deanery Officer',
  'Parish Priest', 'Parish Administrator', 'Parish Finance Officer', 'Parish Data Entry Officer',
  'Station Data Entry Officer', 'Society Treasurer',
  'School Administrator', 'School Finance Officer', 'School Data Entry Officer',
  'Hospital Administrator', 'Hospital Finance Officer', 'Hospital Data Entry Officer',
];
export const VERIFIER_ROLES = ['Bishop', 'Curia / Diocesan Management', 'Finance Administrator', 'Accountant', 'Assistant Accountant', 'System Administrator'];
export const METHODS = ['Cash', 'Bank Transfer', 'POS Card', 'Mobile Money'];
export const CHILD_LEVEL = { Diocese: 'Deanery', Deanery: 'Parish', Parish: 'Station', Station: 'Society' };
export const MEMBER_PAY_CATEGORIES = ['Member Dues', 'Society Dues', 'Special Member Contribution', 'Station Member Contribution'];

export const REFERENCE = {
  statutory: ['AMC', 'Holy Childhood Collection', 'Religious Congregation Day Collection', 'Diocesan Development Fund', 'Lenten Fund Collection', 'For the Poor Collection', 'Holy Land Collection', 'Seminary Collection', 'World Communication Day Collection', 'Propagation of Faith', "Peter's Naira (SSP & Paul) Collection", 'Mission Sunday Collection', 'CIWA Collection', 'VUNA Collection', 'Designated Collection'],
  percentage: [
    { name: '10% 1st Tray Collection', rate: 0.1 }, { name: '10% 2nd Tray Collection', rate: 0.1 },
    { name: '10% Mass Stipends/Stole Fees', rate: 0.1 }, { name: '10% Net Salary', rate: 0.1 },
    { name: '40% Tithes', rate: 0.4 }, { name: '10% Thanksgiving', rate: 0.1 },
  ],
  otherIncome: ['Cathedraticum', 'Diocesan Harvest', 'Sales of Liturgical Calendar', 'Sales of Mass Wine', 'Diocesan Uniform', 'Sales of Work Cards', 'Sales of Baptism Card', 'Sales of Marriage Certificate', 'Condolences', 'Donations', 'Rent', 'Computer Office'],
  schoolIncome: ['Tuition Fees', 'Project/Development', 'Examination', 'Games and Sports', 'Medical Fees', 'Library Fee', 'Computer Fee', 'Registration', 'Assessment Records', 'P.T.A', 'Diocesan Development', 'Arrears', 'Boarding Fees', 'Uniform', 'File Jacket and Other Stationeries', 'Others'],
  voluntary: ['Donation', 'Tithe', 'Offering', 'Thanksgiving', 'Free-Will Contribution', 'Special Contribution', 'General Contribution', 'Other'],
  inventory: ['Church Books', 'Sacramentals', 'Vestments', 'Candles & Wax', 'Devotional Items', 'Other'],
};
