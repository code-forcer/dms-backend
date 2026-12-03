export const LEVELS = ['Diocese', 'Deanery', 'Parish', 'Station', 'Society', 'School', 'Hospital'];
export const DENOMINATIONS = ['Catholic', 'Anglican', 'Methodist', 'Baptist', 'Pentecostal', 'Presbyterian', 'Lutheran', 'Evangelical', 'Other'];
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

export const DEFAULT_FINANCIAL_ENTRY_POINTS = [
  { key: 'bishop-tray', name: "Bishop's Tray Collection", scope: 'Parish → Diocese', category: 'Diocesan Finance', route: '/finance/bishop-tray', active: true, description: 'Special diocesan tray collections recorded per parish.' },
  { key: 'statutory', name: 'Statutory Collections', scope: 'Parish → Diocese', category: 'Diocesan Finance', route: '/finance/statutory', active: true, description: 'Configurable statutory collections (AMC, Seminary, Mission Sunday, etc.).' },
  { key: 'percentage', name: 'Percentage Collections', scope: 'Parish → Diocese', category: 'Diocesan Finance', route: '/finance/percentage', active: true, description: 'Formula-computed diocesan remittances using configurable rates per collection type.' },
  { key: 'other-income', name: 'Other Sources of Income', scope: 'Parish → Diocese', category: 'Diocesan Finance', route: '/finance/other-income', active: true, description: 'Cathedraticum, harvest, calendars, sacramental cards, rent, and custom sources.' },
  { key: 'school-income', name: 'Income from Schools', scope: 'School → Diocese', category: 'Institutional Finance', route: '/finance/school-income', active: true, description: 'Direct institutional income recorded per school across configurable fee categories.' },
  { key: 'member-collections', name: 'Member & Society Collections', scope: 'Member → Society → Station', category: 'Membership', route: '/collections', active: true, description: 'Individual member dues and single-counted society remittances to stations.' },
  { key: 'assessments', name: 'Assessments & Obligations', scope: 'Diocese / Delegated Units', category: 'Levies', route: '/obligations', active: true, description: 'Formal levies tracked through assessed, verified paid, and outstanding balances.' },
  { key: 'voluntary', name: 'Voluntary Contributions', scope: 'All Levels', category: 'Voluntary', route: '/voluntary', active: true, description: 'Donations, tithes, and offerings kept strictly separate from obligated dues.' },
  { key: 'church-store-pos', name: 'Church Store & Point of Sale (POS)', scope: 'Permission-Assigned Units & Individuals', category: 'Point of Sale', route: '/store', active: true, description: 'Bookshop and sacramental inventory management with atomic POS checkout and receipts.' },
];

export const DEFAULT_HIERARCHY_SEGMENTS = [
  { key: 'diocese', name: 'Diocese (Chancery)', parent: 'Top Level', reportsTo: '—', financialFlow: 'Oversight, verification, assessments, store & central ledger', active: true },
  { key: 'deanery', name: 'Deanery', parent: 'Diocese', reportsTo: 'Diocese', financialFlow: 'Receives parish reports; pays & optionally distributes deanery obligations', active: true },
  { key: 'parish', name: 'Parish / Chaplaincy', parent: 'Deanery', reportsTo: 'Deanery', financialFlow: 'Records Bishop’s Tray, Statutory, Percentage & Other Income; pays obligations', active: true },
  { key: 'station', name: 'Station (Outstation)', parent: 'Parish', reportsTo: 'Parish', financialFlow: 'Registers members & societies; receives society remittances & direct member dues', active: true },
  { key: 'society', name: 'Society', parent: 'Station', reportsTo: 'Station', financialFlow: 'Collects member dues and remits consolidated lump sums to its station', active: true },
  { key: 'member', name: 'Member', parent: 'Station (+ Societies)', reportsTo: 'Station / Society', financialFlow: 'Auto-coded (MEM-000xxx); all dues remain individually traceable', active: true },
  { key: 'school', name: 'School', parent: 'Diocese (Direct)', reportsTo: 'Diocese', financialFlow: 'Reports & logs institutional school income directly to the Diocese', active: true },
  { key: 'hospital', name: 'Hospital', parent: 'Diocese (Direct)', reportsTo: 'Diocese', financialFlow: 'Submits financial & narrative operational reports directly to the Diocese', active: true },
  { key: 'department', name: 'Department / Office', parent: 'Diocese (Internal)', reportsTo: 'Diocese', financialFlow: 'Internal diocesan administrative office', active: true },
  { key: 'store', name: 'Church Store / POS', parent: 'Diocese (Delegable)', reportsTo: 'Diocese / Assigned Unit', financialFlow: 'Inventory & POS sales accessible to any role or individual granted Store permissions', active: true },
];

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
  memberPay: MEMBER_PAY_CATEGORIES,
  financialEntryPoints: DEFAULT_FINANCIAL_ENTRY_POINTS,
  hierarchySegments: DEFAULT_HIERARCHY_SEGMENTS,
};
