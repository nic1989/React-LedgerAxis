import { seedSampleFileOnServer } from '../lib/api';
import {
  DEFAULT_COMPLIANCE_CONFIGS,
  SYSTEM_COMMUNICATION_TEMPLATES,
} from '../lib/communicationHelpers';
import {
  createClient,
  createClientDocumentRecord,
  createClientQuery,
  createCommunicationLog,
  createCommunicationTemplate,
  createComplianceConfig,
  createComplianceItem,
  createDocumentRequest,
  createInvoice,
  createNotification,
  createRequestTemplate,
  createStaffMember,
  createTask,
} from './firestoreService';
import type { Client, RequestTemplate, StaffMember } from '../types';

export const SYSTEM_TEMPLATE_PRESETS: Array<Omit<RequestTemplate, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>> = [
  {
    name: 'GST Monthly Filing Package (GSTR-1 & GSTR-3B)',
    category: 'GST',
    description: 'Standard monthly outward sales register, inward ITC purchase register, and e-way bill reconciliation pack.',
    isSystem: true,
    items: [
      { title: 'Sales Register & Tax Invoices (B2B / B2C)', docType: 'Tax Invoice', required: true, instructions: 'Upload Excel sales register or PDF tax invoices for the month.' },
      { title: 'Purchase Register for ITC Matching (GSTR-2B)', docType: 'Purchase Register', required: true, instructions: 'Include supplier GSTIN, invoice number, taxable value, and IGST/CGST/SGST.' },
      { title: 'Credit / Debit Notes & Export Shipping Bills', docType: 'Credit Note', required: false, instructions: 'Upload only if issued during the filing period.' },
      { title: 'Bank Statement Extract for RCM Payments', docType: 'Bank Statement', required: true, instructions: 'PDF statement highlighting GTA or legal reverse charge payments.' },
    ],
  },
  {
    name: 'Income Tax Return (ITR) Annual Compilation',
    category: 'ITR',
    description: 'Complete annual income tax document checklist for individuals, professionals, and businesses.',
    isSystem: true,
    items: [
      { title: 'Form 16 / Form 16A & AIS / TIS Statement', docType: 'Form 16', required: true, instructions: 'Download latest AIS/TIS PDF from the Income Tax e-Filing portal.' },
      { title: 'Bank Statements (All Operative Accounts — Full FY)', docType: 'Bank Statement', required: true, instructions: '01 April to 31 March consolidated PDF or Excel.' },
      { title: 'Capital Gains Statement (Broker / Mutual Fund)', docType: 'Capital Gains Report', required: false, instructions: 'Required if equity, mutual fund, or property transactions occurred.' },
      { title: 'Chapter VI-A Investment & Home Loan Certificates', docType: 'Tax Deduction Proof', required: false, instructions: '80C, 80D health insurance, and housing loan interest certificate.' },
    ],
  },
  {
    name: 'Quarterly TDS Compliance (Form 24Q / 26Q)',
    category: 'TDS',
    description: 'Quarterly deduction working, challan copies (ITNS 281), and vendor PAN verification list.',
    isSystem: true,
    items: [
      { title: 'Salary & Vendor TDS Deduction Register', docType: 'TDS Register', required: true, instructions: 'Include deductee PAN, section code (194C/194J/194I), and deduction date.' },
      { title: 'Paid TDS Challan Receipts (CIN / BSR Code)', docType: 'TDS Challan', required: true, instructions: 'Upload all ITNS 281 bank payment receipts for the quarter.' },
      { title: 'Lower / Nil Deduction Certificates (Form 13)', docType: 'Form 13 Certificate', required: false, instructions: 'Attach if any vendor provided a Section 197 certificate.' },
    ],
  },
  {
    name: 'Statutory & Tax Audit (Form 3CD / Companies Act)',
    category: 'Audit',
    description: 'Year-end trial balance, fixed asset schedule, statutory dues proof, and debtor/creditor confirmations.',
    isSystem: true,
    items: [
      { title: 'Audited / Provisional Trial Balance & Tally Backup', docType: 'Trial Balance', required: true, instructions: 'Provide closing Trial Balance as of 31 March.' },
      { title: 'Fixed Assets Register & Depreciation Schedule', docType: 'Fixed Asset Schedule', required: true, instructions: 'Include additions with invoice dates and GST credit status.' },
      { title: 'Closing Stock Valuation & Inventory Certificate', docType: 'Inventory Valuation', required: true, instructions: 'Signed by authorized director/partner.' },
      { title: 'PF, ESIC, PT & Statutory Dues Challans', docType: 'Statutory Challan', required: true, instructions: 'Proof of payment before due dates for Clause 26/20(b) verification.' },
    ],
  },
  {
    name: 'ROC / MCA Annual Filing (AOC-4 & MGT-7)',
    category: 'ROC',
    description: 'Annual corporate secretarial compliance package for Private Limited companies and LLPs.',
    isSystem: true,
    items: [
      { title: 'Signed Financial Statements & Directors Report', docType: 'Financial Statements', required: true, instructions: 'Digitally signed PDFs approved at AGM.' },
      { title: 'Shareholding Pattern & List of Directors (DIR-8 / MBP-1)', docType: 'MCA Form', required: true, instructions: 'Updated register of members and director disclosures.' },
      { title: 'Board Meeting & AGM Minutes Extract', docType: 'Board Resolution', required: true, instructions: 'Signed extract confirming AGM date and auditor appointment.' },
    ],
  },
];

export async function seedSamplePracticeData(currentUserEmail: string): Promise<void> {
  // 1. Seed system templates
  const templateIds: Record<string, string> = {};
  for (const tpl of SYSTEM_TEMPLATE_PRESETS) {
    const id = await createRequestTemplate(tpl);
    templateIds[tpl.category] = id;
  }

  // 2. Seed 5 realistic diverse CA clients (Company with multiple GSTINs, Startup LLP, Partnership, Proprietorship, NRI Individual)
  const sampleClientsInput: Array<Parameters<typeof createClient>[0]> = [
    {
      clientCode: 'LA-2026-001',
      name: 'Meridian Precision Engineering Pvt Ltd',
      entityType: 'Company',
      category: 'Company',
      status: 'active',
      pan: 'AABCM4821K',
      tan: 'MUMM29481C',
      cin: 'U28910MH2019PTC329481',
      otherRegistrations: 'UDYAM-MH-19-0048291 · IEC 0319048219',
      gstRegistrations: [
        { gstin: '27AABCM4821K1Z5', state: 'Maharashtra', registrationType: 'Regular', frequency: 'Monthly', active: true },
        { gstin: '29AABCM4821K1Z1', state: 'Karnataka', registrationType: 'Regular', frequency: 'Monthly', active: true },
        { gstin: '24AABCM4821K1Z9', state: 'Gujarat', registrationType: 'Regular', frequency: 'Monthly', active: true },
      ],
      primaryEmail: 'finance@meridianprecision.in',
      phone: '+91 98201 44125',
      whatsappNumber: '+91 98201 44125',
      whatsappOptIn: true,
      whatsappConsentDate: '2026-04-10',
      whatsappConsentSource: 'Signed Engagement Letter (FY 2026-27)',
      preferredLanguage: 'en',
      address: 'Plot C-42, MIDC Industrial Area, Andheri East',
      city: 'Mumbai',
      state: 'Maharashtra',
      responsibleCaName: 'CA Neeraj Sharma',
      responsibleCaEmail: currentUserEmail,
      authorizedReps: [
        { name: 'Rajeshwari Nair', designation: 'Managing Director', email: 'rajeshwari@meridianprecision.in', phone: '+91 98201 44120', din: '08419204' },
        { name: 'Siddharth Kulkarni', designation: 'VP Finance', email: 'finance@meridianprecision.in', phone: '+91 98201 44125', din: '' },
      ],
      portalUsers: [
        { name: 'Siddharth Kulkarni', email: 'finance@meridianprecision.in', role: 'Finance Manager', active: true },
        { name: 'Rajeshwari Nair', email: 'rajeshwari@meridianprecision.in', role: 'Director', active: true },
        { name: 'Karan Mehta', email: 'accounts@meridianprecision.in', role: 'Accountant', active: true },
      ],
      fyRecords: [
        { fy: '2026-27', itrStatus: 'Pending', gstStatus: 'Regular', tdsStatus: 'Filed', auditApplicable: true, rocStatus: 'Pending', turnoverBand: '₹42 Cr' },
        { fy: '2025-26', itrStatus: 'Filed', gstStatus: 'Reconciled', tdsStatus: 'Filed', auditApplicable: true, rocStatus: 'Filed', turnoverBand: '₹36.4 Cr' },
        { fy: '2024-25', itrStatus: 'Filed', gstStatus: 'Reconciled', tdsStatus: 'Filed', auditApplicable: true, rocStatus: 'Filed', turnoverBand: '₹28.9 Cr' },
      ],
      notes: 'Multi-state GST reconciliation required across MH, KA, and GJ units before 11th of every month.',
      instructions: 'Always verify HSN 8481 export LUT invoices and share ITC GSTR-2B mismatch sheet with VP Finance before filing GSTR-3B.',
    },
    {
      clientCode: 'LA-2026-002',
      name: 'Kinetix Cloud Labs LLP',
      entityType: 'LLP',
      category: 'Startup',
      status: 'active',
      pan: 'AALFK7192P',
      tan: 'BLRK44810E',
      cin: 'AAZ-8942',
      otherRegistrations: 'DPIIT Startup Recognition DIPP94821',
      gstRegistrations: [
        { gstin: '29AALFK7192P1Z8', state: 'Karnataka', registrationType: 'Regular', frequency: 'Monthly', active: true },
      ],
      primaryEmail: 'founders@kinetixcloud.io',
      phone: '+91 98450 88211',
      whatsappNumber: '+91 98450 88211',
      whatsappOptIn: true,
      whatsappConsentDate: '2026-05-02',
      whatsappConsentSource: 'Client Portal Consent Toggle',
      preferredLanguage: 'en',
      address: '4th Floor, Prestige Tech Park, Outer Ring Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      responsibleCaName: 'CA Ritu Verma',
      responsibleCaEmail: 'ritu.verma@ledgeraxis.in',
      authorizedReps: [
        { name: 'Arjun Malhotra', designation: 'Designated Partner', email: 'arjun@kinetixcloud.io', phone: '+91 98450 88211', din: '09118240' },
      ],
      portalUsers: [
        { name: 'Arjun Malhotra', email: 'founders@kinetixcloud.io', role: 'Primary Owner', active: true },
        { name: 'Sneha Rao', email: 'finance@kinetixcloud.io', role: 'Accountant', active: true },
      ],
      fyRecords: [
        { fy: '2026-27', itrStatus: 'Pending', gstStatus: 'Regular', tdsStatus: 'Pending', auditApplicable: true, rocStatus: 'Pending', turnoverBand: '₹9.8 Cr' },
        { fy: '2025-26', itrStatus: 'Filed', gstStatus: 'Reconciled', tdsStatus: 'Filed', auditApplicable: false, rocStatus: 'Filed', turnoverBand: '₹4.2 Cr' },
      ],
      notes: 'SaaS export of services under LUT; quarterly FIRC tracking required for zero-rated GST refunds.',
      instructions: 'Remind client on 5th of each month for Stripe/Wire FIRC advices and AWS/GCP RCM invoices.',
    },
    {
      clientCode: 'LA-2026-003',
      name: 'Desai & Sons Agro Traders',
      entityType: 'Partnership',
      category: 'Business',
      status: 'active',
      pan: 'AAIFD5520R',
      tan: 'AHMD11294G',
      cin: '',
      otherRegistrations: 'APMC License GJ-24091 · FSSAI 10721004000812',
      gstRegistrations: [
        { gstin: '24AAIFD5520R1Z2', state: 'Gujarat', registrationType: 'Regular', frequency: 'Quarterly (QRMP)', active: true },
        { gstin: '27AAIFD5520R1Z7', state: 'Maharashtra', registrationType: 'Regular', frequency: 'Quarterly (QRMP)', active: true },
      ],
      primaryEmail: 'accounts@desaiagro.in',
      phone: '+91 98250 19822',
      whatsappNumber: '+91 98250 19822',
      whatsappOptIn: true,
      whatsappConsentDate: '2026-04-15',
      whatsappConsentSource: 'WhatsApp Opt-in Confirmation',
      preferredLanguage: 'gu',
      address: '14 Grain Market Complex, Kalupur',
      city: 'Ahmedabad',
      state: 'Gujarat',
      responsibleCaName: 'CA Vikramaditya Iyer',
      responsibleCaEmail: 'vikram.iyer@ledgeraxis.in',
      authorizedReps: [
        { name: 'Harshadbhai Desai', designation: 'Managing Partner', email: 'harshad@desaiagro.in', phone: '+91 98250 19822', din: '' },
      ],
      portalUsers: [
        { name: 'Harshadbhai Desai', email: 'accounts@desaiagro.in', role: 'Primary Owner', active: true },
      ],
      fyRecords: [
        { fy: '2026-27', itrStatus: 'Pending', gstStatus: 'Pending', tdsStatus: 'Pending', auditApplicable: true, rocStatus: 'Not Applicable', turnoverBand: '₹14.5 Cr' },
        { fy: '2025-26', itrStatus: 'Filed', gstStatus: 'Reconciled', tdsStatus: 'Filed', auditApplicable: true, rocStatus: 'Not Applicable', turnoverBand: '₹12.1 Cr' },
      ],
      notes: 'Tax audit under Sec 44AB applicable. Quarterly QRMP IFF filing opted.',
      instructions: 'Confirm Mandi tax and GTA freight RCM ledger entries before finalizing quarterly returns.',
    },
    {
      clientCode: 'LA-2026-004',
      name: 'Vanguard Retail Studio (Prop. Meenakshi Joshi)',
      entityType: 'Proprietorship',
      category: 'Business',
      status: 'active',
      pan: 'AFVPJ8841M',
      tan: '',
      cin: '',
      otherRegistrations: 'Shop & Establishment License DL/2022/48190',
      gstRegistrations: [
        { gstin: '07AFVPJ8841M1Z4', state: 'Delhi', registrationType: 'Regular', frequency: 'Quarterly (QRMP)', active: true },
      ],
      primaryEmail: 'meenakshi@vanguardstudio.in',
      phone: '+91 98111 72045',
      whatsappNumber: '+91 98111 72045',
      whatsappOptIn: true,
      whatsappConsentDate: '2026-06-01',
      whatsappConsentSource: 'Client Onboarding Form',
      preferredLanguage: 'hi',
      address: 'M-28 Greater Kailash Part II',
      city: 'New Delhi',
      state: 'Delhi',
      responsibleCaName: 'CA Ananya Deshmukh',
      responsibleCaEmail: 'ananya.d@ledgeraxis.in',
      authorizedReps: [
        { name: 'Meenakshi Joshi', designation: 'Proprietor', email: 'meenakshi@vanguardstudio.in', phone: '+91 98111 72045', din: '' },
      ],
      portalUsers: [
        { name: 'Meenakshi Joshi', email: 'meenakshi@vanguardstudio.in', role: 'Primary Owner', active: true },
      ],
      fyRecords: [
        { fy: '2026-27', itrStatus: 'Pending', gstStatus: 'Regular', tdsStatus: 'Not Applicable', auditApplicable: false, rocStatus: 'Not Applicable', turnoverBand: '₹1.8 Cr' },
        { fy: '2025-26', itrStatus: 'Filed', gstStatus: 'Reconciled', tdsStatus: 'Not Applicable', auditApplicable: false, rocStatus: 'Not Applicable', turnoverBand: '₹1.4 Cr' },
      ],
      notes: 'E-commerce TCS reconciliation via Amazon/Shopify required quarterly.',
      instructions: 'Reconcile POS card settlements against HDFC current account monthly.',
    },
    {
      clientCode: 'LA-2026-005',
      name: 'Dr. Rohan Deshpande (NRI)',
      entityType: 'Individual',
      category: 'NRI',
      status: 'active',
      pan: 'BCPPD3319N',
      tan: '',
      cin: '',
      otherRegistrations: 'OCI Card · UAE Tax Residency Certificate',
      gstRegistrations: [],
      primaryEmail: 'rohan.deshpande@example.com',
      phone: '+971 50 482 9910',
      whatsappNumber: '+971 50 482 9910',
      whatsappOptIn: false,
      whatsappConsentDate: '',
      whatsappConsentSource: 'Pending Client Opt-In',
      preferredLanguage: 'en',
      address: 'Villa 18, Emirates Hills, Dubai (India Ref: Pune)',
      city: 'Pune',
      state: 'Maharashtra',
      responsibleCaName: 'CA Neeraj Sharma',
      responsibleCaEmail: currentUserEmail,
      authorizedReps: [
        { name: 'Dr. Rohan Deshpande', designation: 'Self', email: 'rohan.deshpande@example.com', phone: '+971 50 482 9910', din: '' },
      ],
      portalUsers: [
        { name: 'Dr. Rohan Deshpande', email: 'rohan.deshpande@example.com', role: 'Primary Owner', active: true },
      ],
      fyRecords: [
        { fy: '2026-27', itrStatus: 'Pending', gstStatus: 'Not Applicable', tdsStatus: 'Not Applicable', auditApplicable: false, rocStatus: 'Not Applicable', turnoverBand: '₹68 L' },
        { fy: '2025-26', itrStatus: 'Filed', gstStatus: 'Not Applicable', tdsStatus: 'Not Applicable', auditApplicable: false, rocStatus: 'Not Applicable', turnoverBand: '₹54 L' },
      ],
      notes: 'NRO/NRE interest, Pune rental income, and India-UAE DTAA Form 10F filing.',
      instructions: 'Verify Lower TDS certificate for property sale and Form 15CA/15CB repatriation compliance.',
    },
  ];

  const createdClients: Client[] = [];
  for (const input of sampleClientsInput) {
    const id = await createClient(input);
    createdClients.push({
      ...input,
      id,
      portalAccessToken: 'seeded',
      portalUserEmails: [input.primaryEmail, ...input.portalUsers.map((u) => u.email)],
      createdBy: 'seed',
      createdAt: null,
      updatedAt: null,
    });
  }

  const meridian = createdClients[0];
  const kinetix = createdClients[1];
  const desai = createdClients[2];
  const rohan = createdClients[4];

  // 3. Create realistic sample physical files on Express server + Firestore documents
  const invoiceSampleText = [
    'TAX INVOICE — MERIDIAN PRECISION ENGINEERING PVT LTD',
    'Invoice No: MPE/2026-27/1148',
    'Invoice Date: 2026-11-24',
    'Seller GSTIN: 27AABCM4821K1Z5',
    'Seller PAN: AABCM4821K',
    'Buyer: Bharat Heavy Electricals Ltd (GSTIN: 27AAACB4146P1Z2)',
    'HSN 8481: CNC Machined Precision Valve Assembly — Qty 40',
    'Taxable Value: INR 12,40,000.00',
    'CGST @ 9%: INR 1,11,600.00',
    'SGST @ 9%: INR 1,11,600.00',
    'Total Invoice Value: INR 14,63,200.00',
    'Authorized Signatory — Meridian Precision Engineering Pvt Ltd (Page 1 of 1)',
  ].join('\n');

  const sampleFile1 = await seedSampleFileOnServer(
    meridian.id,
    'MPE_2026_1148_Tax_Invoice.txt',
    invoiceSampleText
  );

  const gstrAckText = [
    'FORM GSTR-3B FILING ACKNOWLEDGEMENT — FY 2026-27',
    'Legal Name: Meridian Precision Engineering Pvt Ltd',
    'GSTIN: 27AABCM4821K1Z5',
    'PAN: AABCM4821K',
    'Return Period: October 2026',
    'ARN: AA2711260489214',
    'Date of Filing: 2026-11-18',
    'Total Outward Taxable Supplies: INR 3,84,20,000.00',
    'Net Tax Paid via Electronic Credit & Cash Ledger: INR 69,15,600.00',
    'Prepared & Verified by LedgerAxis Chartered Accountants.',
  ].join('\n');

  const sampleFile2 = await seedSampleFileOnServer(
    meridian.id,
    'GSTR3B_Oct2026_Filed_Report.txt',
    gstrAckText
  );

  const fircSampleText = [
    'FOREIGN INWARD REMITTANCE CERTIFICATE (FIRC) SUMMARY',
    'Beneficiary: Kinetix Cloud Labs LLP',
    'PAN: AALFK7192P',
    'GSTIN: 29AALFK7192P1Z8',
    'Invoice Ref: KCL-EXP-2026-089',
    'Date: 2026-11-28',
    'Remitter: Acme Enterprise Software Inc (USA)',
    'Remitted Amount: USD 42,500 (INR 35,70,000)',
    'Purpose Code: P0802 Software Consultancy / SaaS Export under LUT',
  ].join('\n');

  const sampleFile3 = await seedSampleFileOnServer(
    kinetix.id,
    'KCL_Nov2026_FIRC_Summary.txt',
    fircSampleText
  );

  // 4. Create Document Requests
  const req1Id = await createDocumentRequest({
    client: meridian,
    title: 'November 2026 GST Monthly Filing Package',
    category: 'GST',
    templateId: templateIds.GST || '',
    financialYear: '2026-27',
    month: 'November',
    dueDate: '2026-12-09',
    instructions: 'Please upload MH, KA, and GJ sales & purchase registers along with bank RCM extract before 9 Dec.',
    requiredItems: [
      { id: 'itm_1', title: 'Sales Register & Tax Invoices (B2B / B2C)', docType: 'Tax Invoice', required: true, status: 'uploaded', latestDocumentId: '', reviewerNote: '' },
      { id: 'itm_2', title: 'Purchase Register for ITC Matching (GSTR-2B)', docType: 'Purchase Register', required: true, status: 'missing', latestDocumentId: '', reviewerNote: '' },
      { id: 'itm_3', title: 'Bank Statement Extract for RCM Payments', docType: 'Bank Statement', required: true, status: 'missing', latestDocumentId: '', reviewerNote: '' },
    ],
  });

  const req2Id = await createDocumentRequest({
    client: kinetix,
    title: 'Q3 FY 2026-27 TDS & Export LUT Documentation',
    category: 'TDS',
    templateId: templateIds.TDS || '',
    financialYear: '2026-27',
    month: 'Q3',
    dueDate: '2026-12-15',
    instructions: 'Include November FIRC summaries and ITNS 281 TDS challans for Q3 review.',
    requiredItems: [
      { id: 'itm_k1', title: 'Export Invoice & FIRC Advice Summary', docType: 'Export FIRC', required: true, status: 'uploaded', latestDocumentId: '', reviewerNote: '' },
      { id: 'itm_k2', title: 'Paid TDS Challan Receipts (ITNS 281)', docType: 'TDS Challan', required: true, status: 'missing', latestDocumentId: '', reviewerNote: '' },
    ],
  });

  await createDocumentRequest({
    client: desai,
    title: 'FY 2025-26 Tax Audit Working Papers (Form 3CD)',
    category: 'Audit',
    templateId: templateIds.Audit || '',
    financialYear: '2025-26',
    month: 'Annual',
    dueDate: '2026-12-20',
    instructions: 'Upload signed closing stock valuation and party confirmations for Clause 22 MSME check.',
    requiredItems: [
      { id: 'itm_d1', title: 'Closing Trial Balance & Tally Export', docType: 'Trial Balance', required: true, status: 'missing', latestDocumentId: '', reviewerNote: '' },
      { id: 'itm_d2', title: 'Closing Stock Valuation Certificate', docType: 'Inventory Valuation', required: true, status: 'missing', latestDocumentId: '', reviewerNote: '' },
    ],
  });

  // 5. Create Documents in Firestore
  await createClientDocumentRecord({
    client: meridian,
    requestId: req1Id,
    requestItemId: 'itm_1',
    fileName: 'MPE_2026_1148_Tax_Invoice.txt',
    originalName: 'MPE_2026_1148_Tax_Invoice.txt',
    mimeType: 'text/plain',
    fileSize: sampleFile1.fileSize,
    storagePath: sampleFile1.storagePath,
    sha256: sampleFile1.sha256,
    category: 'GST',
    documentType: 'Tax Invoice',
    direction: 'client_upload',
    financialYear: '2026-27',
    month: 'November',
    actorRole: 'ca',
  });

  await createClientDocumentRecord({
    client: meridian,
    fileName: 'GSTR3B_Oct2026_Filed_Report.txt',
    originalName: 'GSTR3B_Oct2026_Filed_Report.txt',
    mimeType: 'text/plain',
    fileSize: sampleFile2.fileSize,
    storagePath: sampleFile2.storagePath,
    sha256: sampleFile2.sha256,
    category: 'Report',
    documentType: 'GSTR-3B Filed Return',
    direction: 'firm_report',
    financialYear: '2026-27',
    month: 'October',
    actorRole: 'ca',
  });

  await createClientDocumentRecord({
    client: kinetix,
    requestId: req2Id,
    requestItemId: 'itm_k1',
    fileName: 'KCL_Nov2026_FIRC_Summary.txt',
    originalName: 'KCL_Nov2026_FIRC_Summary.txt',
    mimeType: 'text/plain',
    fileSize: sampleFile3.fileSize,
    storagePath: sampleFile3.storagePath,
    sha256: sampleFile3.sha256,
    category: 'GST',
    documentType: 'Export FIRC',
    direction: 'client_upload',
    financialYear: '2026-27',
    month: 'November',
    actorRole: 'ca',
  });

  // 6. Compliance Deadlines
  await createComplianceItem(meridian, {
    financialYear: '2026-27',
    period: 'November 2026',
    complianceType: 'GST',
    title: 'GSTR-1 Monthly Return (MH, KA, GJ)',
    dueDate: '2026-12-11',
    status: 'pending_docs',
    acknowledgementNo: '',
    filedDate: '',
    assignedTo: 'CA Neeraj Sharma',
  });

  await createComplianceItem(meridian, {
    financialYear: '2026-27',
    period: 'November 2026',
    complianceType: 'GST',
    title: 'GSTR-3B Monthly Tax Payment & Filing',
    dueDate: '2026-12-20',
    status: 'upcoming',
    acknowledgementNo: '',
    filedDate: '',
    assignedTo: 'CA Neeraj Sharma',
  });

  await createComplianceItem(meridian, {
    financialYear: '2026-27',
    period: 'October 2026',
    complianceType: 'GST',
    title: 'GSTR-3B Return — October 2026',
    dueDate: '2026-11-20',
    status: 'filed',
    acknowledgementNo: 'AA2711260489214',
    filedDate: '2026-11-18',
    assignedTo: 'CA Neeraj Sharma',
  });

  await createComplianceItem(kinetix, {
    financialYear: '2026-27',
    period: 'Q3 FY 2026-27',
    complianceType: 'Advance Tax',
    title: 'Advance Tax 3rd Installment (75%)',
    dueDate: '2026-12-15',
    status: 'in_progress',
    acknowledgementNo: '',
    filedDate: '',
    assignedTo: 'CA Ritu Verma',
  });

  await createComplianceItem(rohan, {
    financialYear: '2026-27',
    period: 'Annual',
    complianceType: 'ITR',
    title: 'Form 10F & India-UAE DTAA Residency Filing',
    dueDate: '2026-12-31',
    status: 'upcoming',
    acknowledgementNo: '',
    filedDate: '',
    assignedTo: 'CA Neeraj Sharma',
  });

  // 7. Invoices
  await createInvoice(meridian, {
    invoiceNumber: 'LA/26-27/0412',
    financialYear: '2026-27',
    issueDate: '2026-11-01',
    dueDate: '2026-11-15',
    serviceDescription: 'Monthly GST Retainer (3 States) & TDS Advisory — October 2026',
    subtotal: 45000,
    gstAmount: 8100,
    totalAmount: 53100,
    paidAmount: 53100,
    status: 'paid',
    paymentMethod: 'NEFT',
    paidDate: '2026-11-12',
  });

  await createInvoice(meridian, {
    invoiceNumber: 'LA/26-27/0489',
    financialYear: '2026-27',
    issueDate: '2026-12-01',
    dueDate: '2026-12-15',
    serviceDescription: 'Monthly GST Retainer (3 States) & Statutory Audit Interim Review',
    subtotal: 65000,
    gstAmount: 11700,
    totalAmount: 76700,
    paidAmount: 0,
    status: 'unpaid',
    paymentMethod: '',
    paidDate: '',
  });

  await createInvoice(kinetix, {
    invoiceNumber: 'LA/26-27/0495',
    financialYear: '2026-27',
    issueDate: '2026-11-20',
    dueDate: '2026-12-02',
    serviceDescription: 'SaaS Export LUT Renewal & Q3 Advance Tax Computation',
    subtotal: 28000,
    gstAmount: 5040,
    totalAmount: 33040,
    paidAmount: 0,
    status: 'overdue',
    paymentMethod: '',
    paidDate: '',
  });

  // 8. Client Queries
  await createClientQuery({
    client: meridian,
    subject: 'ITC eligibility on Gujarat factory solar panel installation',
    category: 'GST',
    priority: 'high',
    financialYear: '2026-27',
    initialMessage: 'Hi team, we received an invoice of ₹18.5L for rooftop solar panels at our Vadodara unit. Can we claim full IGST ITC in November GSTR-3B under Plant & Machinery?',
    actorRole: 'ca',
  });

  await createClientQuery({
    client: kinetix,
    subject: 'TDS rate applicability on US cloud security consultant',
    category: 'TDS',
    priority: 'normal',
    financialYear: '2026-27',
    initialMessage: 'Need confirmation on Section 195 withholding tax and Form 15CA/15CB requirement before remitting USD 6,200 to our US penetration testing vendor.',
    actorRole: 'ca',
  });

  // 9. Seed A4 Communications, A5 Official Rules/Holidays/GST-9/ROC/Audit, A6 Staff & Tasks
  await seedExtendedPracticeModules(currentUserEmail, createdClients);
}

export async function seedExtendedPracticeModules(
  currentUserEmail: string,
  clients: Client[]
): Promise<void> {
  // 1. Seed Multilingual Communication Templates (EN / HI / GU)
  for (const tpl of SYSTEM_COMMUNICATION_TEMPLATES) {
    await createCommunicationTemplate(tpl);
  }

  // 2. Seed Configurable Due-Date Rules, Holidays, and Custom Compliance Types
  for (const cfg of DEFAULT_COMPLIANCE_CONFIGS) {
    await createComplianceConfig(cfg);
  }

  // 3. Seed CA Firm Staff Roster
  const staffInputs: Array<Omit<StaffMember, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>> = [
    {
      name: 'CA Neeraj Sharma',
      email: currentUserEmail,
      role: 'Partner',
      department: 'GST',
      weeklyCapacityHours: 40,
      canApprove: true,
      active: true,
    },
    {
      name: 'CA Ritu Verma',
      email: 'ritu.verma@ledgeraxis.in',
      role: 'Manager',
      department: 'Direct Tax',
      weeklyCapacityHours: 40,
      canApprove: true,
      active: true,
    },
    {
      name: 'CA Vikramaditya Iyer',
      email: 'vikram.iyer@ledgeraxis.in',
      role: 'Senior CA',
      department: 'Audit & Assurance',
      weeklyCapacityHours: 42,
      canApprove: true,
      active: true,
    },
    {
      name: 'Priya Nair',
      email: 'priya.nair@ledgeraxis.in',
      role: 'Article Assistant',
      department: 'GST',
      weeklyCapacityHours: 40,
      canApprove: false,
      active: true,
    },
    {
      name: 'Devansh Patel',
      email: 'devansh.patel@ledgeraxis.in',
      role: 'Tax Executive',
      department: 'ROC & Corporate',
      weeklyCapacityHours: 40,
      canApprove: false,
      active: true,
    },
  ];

  const createdStaff: Array<{ id: string; name: string; email: string; role: string }> = [];
  for (const s of staffInputs) {
    const id = await createStaffMember(s);
    createdStaff.push({ id, name: s.name, email: s.email, role: s.role });
  }

  if (clients.length === 0) return;
  const c0 = clients[0];
  const c1 = clients[1] || clients[0];
  const c2 = clients[2] || clients[0];

  // 4. Add rich GSTR-9 / GSTR-9C / TDS / ROC / Audit / Overdue Compliance Deadlines
  await createComplianceItem(c0, {
    financialYear: '2025-26',
    period: 'Annual FY 2025-26',
    complianceType: 'GST',
    returnSubType: 'GSTR-9',
    title: 'GSTR-9 Annual Return — FY 2025-26 (3 States)',
    dueDate: '2026-12-31',
    originalDueDate: '2026-12-31',
    holidayAdjusted: false,
    recurrence: 'yearly',
    officialCircularRef: 'Sec 44 CGST Act',
    status: 'in_progress',
    acknowledgementNo: '',
    filedDate: '',
    assignedTo: 'CA Neeraj Sharma',
  });

  await createComplianceItem(c0, {
    financialYear: '2025-26',
    period: 'Annual FY 2025-26',
    complianceType: 'GST',
    returnSubType: 'GSTR-9C',
    title: 'GSTR-9C Self-Certified Reconciliation Statement',
    dueDate: '2026-12-31',
    originalDueDate: '2026-12-31',
    holidayAdjusted: false,
    recurrence: 'yearly',
    officialCircularRef: 'Rule 80(3) CGST Rules',
    status: 'pending_docs',
    acknowledgementNo: '',
    filedDate: '',
    assignedTo: 'CA Neeraj Sharma',
  });

  await createComplianceItem(c1, {
    financialYear: '2026-27',
    period: 'November 2026',
    complianceType: 'TDS',
    returnSubType: 'TDS Challan ITNS 281',
    title: 'TDS Monthly Challan Deposit — Nov 2026',
    dueDate: '2026-12-07',
    originalDueDate: '2026-12-07',
    holidayAdjusted: false,
    recurrence: 'monthly',
    officialCircularRef: 'Rule 30 Income-tax Rules',
    status: 'upcoming',
    acknowledgementNo: '',
    filedDate: '',
    assignedTo: 'CA Ritu Verma',
  });

  await createComplianceItem(c2, {
    financialYear: '2025-26',
    period: 'Annual',
    complianceType: 'Audit',
    returnSubType: 'Tax Audit (Form 3CD)',
    title: 'Tax Audit Form 3CD Clause 22 MSME Review',
    dueDate: '2026-12-01',
    originalDueDate: '2026-12-01',
    holidayAdjusted: false,
    recurrence: 'yearly',
    officialCircularRef: 'Sec 44AB Income-tax Act',
    status: 'overdue',
    acknowledgementNo: '',
    filedDate: '',
    assignedTo: 'CA Vikramaditya Iyer',
  });

  await createComplianceItem(c0, {
    financialYear: '2025-26',
    period: 'Annual',
    complianceType: 'ROC',
    returnSubType: 'MGT-7 / 7A',
    title: 'ROC Form MGT-7 Annual Return (MCA V3)',
    dueDate: '2026-12-28',
    originalDueDate: '2026-12-28',
    holidayAdjusted: false,
    recurrence: 'yearly',
    officialCircularRef: 'Sec 92 Companies Act, 2013',
    status: 'upcoming',
    acknowledgementNo: '',
    filedDate: '',
    assignedTo: 'Devansh Patel',
  });

  // 5. Seed Practice Tasks (with dependencies, multi-assignees, manager approval, recurring, completed)
  const task1Id = await createTask({
    clientId: c0.id,
    clientName: c0.name,
    title: 'Reconcile GSTR-2B vs Purchase Register (MH, KA, GJ)',
    description: 'Cross-check supplier ITC credits across all 3 state GSTINs and flag ineligible Section 17(5) credits before GSTR-3B computation.',
    category: 'GST',
    financialYear: '2026-27',
    priority: 'urgent',
    status: 'in_progress',
    dueDate: '2026-12-10',
    assignees: [
      { staffId: createdStaff[3].id, name: createdStaff[3].name, email: createdStaff[3].email, role: createdStaff[3].role },
      { staffId: createdStaff[0].id, name: createdStaff[0].name, email: createdStaff[0].email, role: createdStaff[0].role },
    ],
    checklist: [
      { id: 'chk_1', title: 'Download GSTR-2B JSON for MH, KA, GJ GSTINs', completed: true, completedBy: 'Priya Nair', completedAt: '2026-12-03' },
      { id: 'chk_2', title: 'Match invoice numbers & taxable values with Tally register', completed: false, completedBy: '', completedAt: '' },
      { id: 'chk_3', title: 'Prepare supplier mismatch list for client VP Finance', completed: false, completedBy: '', completedAt: '' },
    ],
    attachments: [],
    dependsOnTaskIds: [],
    recurrence: 'monthly',
    requiresApproval: true,
    approvalStatus: 'pending',
    approvedByName: '',
    approvedAt: '',
    approvalNote: '',
    estimatedHours: 8,
    loggedHours: 4.5,
    completedAt: '',
    linkedComplianceId: '',
  });

  await createTask({
    clientId: c0.id,
    clientName: c0.name,
    title: 'Prepare & File GSTR-3B Summary Return (November 2026)',
    description: 'Finalize net GST liability after GSTR-2B ITC reconciliation and obtain partner sign-off prior to electronic ledger offset.',
    category: 'GST',
    financialYear: '2026-27',
    priority: 'high',
    status: 'todo',
    dueDate: '2026-12-18',
    assignees: [
      { staffId: createdStaff[3].id, name: createdStaff[3].name, email: createdStaff[3].email, role: createdStaff[3].role },
    ],
    checklist: [
      { id: 'chk_g1', title: 'Verify RCM liability on GTA & legal expenses', completed: false, completedBy: '', completedAt: '' },
      { id: 'chk_g2', title: 'Generate PMT-06 challan & share with client', completed: false, completedBy: '', completedAt: '' },
    ],
    attachments: [],
    dependsOnTaskIds: [task1Id],
    recurrence: 'monthly',
    requiresApproval: true,
    approvalStatus: 'pending',
    approvedByName: '',
    approvedAt: '',
    approvalNote: '',
    estimatedHours: 5,
    loggedHours: 0,
    completedAt: '',
    linkedComplianceId: '',
  });

  await createTask({
    clientId: c1.id,
    clientName: c1.name,
    title: 'Q3 Advance Tax Working & Challan Computation (75%)',
    description: 'Compute projected FY 2026-27 taxable profit for Kinetix Cloud Labs LLP and submit for Manager approval.',
    category: 'Advance Tax',
    financialYear: '2026-27',
    priority: 'high',
    status: 'pending_approval',
    dueDate: '2026-12-13',
    assignees: [
      { staffId: createdStaff[1].id, name: createdStaff[1].name, email: createdStaff[1].email, role: createdStaff[1].role },
      { staffId: createdStaff[4].id, name: createdStaff[4].name, email: createdStaff[4].email, role: createdStaff[4].role },
    ],
    checklist: [
      { id: 'chk_a1', title: 'Review provisional P&L up to 30 Nov 2026', completed: true, completedBy: 'Devansh Patel', completedAt: '2026-12-04' },
      { id: 'chk_a2', title: 'Adjust TDS credits per Form 26AS / AIS', completed: true, completedBy: 'Devansh Patel', completedAt: '2026-12-04' },
    ],
    attachments: [],
    dependsOnTaskIds: [],
    recurrence: 'quarterly',
    requiresApproval: true,
    approvalStatus: 'pending',
    approvedByName: '',
    approvedAt: '',
    approvalNote: '',
    estimatedHours: 6,
    loggedHours: 5.5,
    completedAt: '',
    linkedComplianceId: '',
  });

  await createTask({
    clientId: c2.id,
    clientName: c2.name,
    title: 'Tax Audit Stock Valuation & MSME 43B(h) Verification',
    description: 'Verify overdue MSME supplier payments and closing grain stock certificate for Desai & Sons Agro Traders.',
    category: 'Audit',
    financialYear: '2025-26',
    priority: 'urgent',
    status: 'in_progress',
    dueDate: '2026-12-02',
    assignees: [
      { staffId: createdStaff[2].id, name: createdStaff[2].name, email: createdStaff[2].email, role: createdStaff[2].role },
    ],
    checklist: [
      { id: 'chk_t1', title: 'Obtain Udyam registration confirmations from creditors', completed: false, completedBy: '', completedAt: '' },
    ],
    attachments: [],
    dependsOnTaskIds: [],
    recurrence: 'none',
    requiresApproval: true,
    approvalStatus: 'pending',
    approvedByName: '',
    approvedAt: '',
    approvalNote: '',
    estimatedHours: 10,
    loggedHours: 6,
    completedAt: '',
    linkedComplianceId: '',
  });

  await createTask({
    clientId: c0.id,
    clientName: c0.name,
    title: 'October 2026 GSTR-3B Final Filing & Portal Upload',
    description: 'Filed GSTR-3B across all 3 states and uploaded signed ARN acknowledgement to client portal.',
    category: 'GST',
    financialYear: '2026-27',
    priority: 'medium',
    status: 'approved',
    dueDate: '2026-11-20',
    assignees: [
      { staffId: createdStaff[3].id, name: createdStaff[3].name, email: createdStaff[3].email, role: createdStaff[3].role },
    ],
    checklist: [
      { id: 'chk_c1', title: 'Verify cash & credit ledger offset', completed: true, completedBy: 'Priya Nair', completedAt: '2026-11-18' },
      { id: 'chk_c2', title: 'Upload ARN acknowledgement PDF to portal', completed: true, completedBy: 'Priya Nair', completedAt: '2026-11-18' },
    ],
    attachments: [],
    dependsOnTaskIds: [],
    recurrence: 'monthly',
    requiresApproval: true,
    approvalStatus: 'approved',
    approvedByName: 'CA Neeraj Sharma',
    approvedAt: '2026-11-18T16:40:00.000Z',
    approvalNote: 'Verified ITC reconciliation and ARN AA2711260489214. Cleared.',
    estimatedHours: 6,
    loggedHours: 5.5,
    completedAt: '2026-11-18T16:40:00.000Z',
    linkedComplianceId: '',
  });

  // 6. Seed Sample Communication Logs & Notifications
  await createCommunicationLog({
    client: c0,
    channel: 'whatsapp',
    eventType: 'filing_completed',
    language: 'en',
    templateName: 'Statutory Filing Completed Notification',
    recipient: c0.whatsappNumber || c0.phone,
    subject: 'GSTR-3B Filed (October 2026)',
    messageBody: `Dear ${c0.name}, your GSTR-3B Return — October 2026 has been filed successfully. ARN: AA2711260489214.`,
    consentVerified: true,
    providerMode: 'sandbox_preview',
    providerMessageId: 'wa_demo_oct_gstr3b',
    deliveryStatus: 'read',
  });

  await createCommunicationLog({
    client: c2,
    channel: 'whatsapp',
    eventType: 'document_reminder',
    language: 'gu',
    templateName: 'Pending Document Request & Reminder',
    recipient: c2.whatsappNumber || c2.phone,
    subject: 'Pending Audit Working Papers',
    messageBody: `પ્રિય ${c2.name}, LedgerAxis Chartered Accountants તરફથી નમ્ર યાદગીરી: કૃપા કરીને તમારા બાકી દસ્તાવેજો (Closing Trial Balance, Stock Certificate) અપલોડ કરો.`,
    consentVerified: true,
    providerMode: 'sandbox_preview',
    providerMessageId: 'wa_demo_desai_gu',
    deliveryStatus: 'delivered',
  });

  await createNotification({
    recipientScope: 'firm',
    client: c2,
    category: 'compliance',
    severity: 'urgent',
    title: 'Overdue Audit Assignment — Desai & Sons Agro Traders',
    body: 'Tax Audit Form 3CD Clause 22 MSME Review passed its scheduled date (01 Dec 2026).',
  });

  await createNotification({
    recipientScope: 'client',
    client: c0,
    category: 'communication',
    severity: 'success',
    title: 'GSTR-3B Filed Successfully (October 2026)',
    body: 'Your October 2026 GSTR-3B return has been filed (ARN AA2711260489214). Download the report in your Documents tab.',
  });
}

