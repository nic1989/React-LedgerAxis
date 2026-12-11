import ExcelJS from 'exceljs';

function styleHeaderRow(row: ExcelJS.Row, bgArgb = 'FF0F766E') {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 22;
}

export interface ExceptionExportPayload {
  clientName: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  classificationSummary: Array<{
    label: string;
    suggestedAction: string;
    severity: string;
    count: number;
    portalTaxable: number;
    booksTaxable: number;
    portalItc: number;
    booksItc: number;
    itcAtRisk: number;
  }>;
  supplierSummary: Array<{
    supplierGstin: string;
    supplierName: string;
    exceptionCount: number;
    absentIn2bCount: number;
    absentInBooksCount: number;
    taxDiffCount: number;
    gstinMismatchCount: number;
    duplicateCount: number;
    cnMismatchCount: number;
    portalItc: number;
    booksItc: number;
    itcAtRisk: number;
    primarySuggestedAction: string;
  }>;
  invoiceExceptions: Array<{
    exceptionLabel: string;
    suggestedAction: string;
    supplierGstin: string;
    supplierName: string;
    portalInvoiceNo: string;
    booksInvoiceNo: string;
    docType: string;
    invoiceDate: string;
    monthKey: string;
    taxRateSlab: string;
    portalTaxable: number;
    booksTaxable: number;
    portalTotalTax: number;
    booksTotalTax: number;
    itcAtRisk: number;
    reasonSummary: string;
  }>;
  monthSummary: Array<{
    monthKey: string;
    exceptionCount: number;
    absentIn2bCount: number;
    absentInBooksCount: number;
    taxDiffCount: number;
    otherCount: number;
    portalItc: number;
    booksItc: number;
    itcAtRisk: number;
  }>;
  taxRateSummary: Array<{
    rateSlab: string;
    invoiceCount: number;
    exceptionCount: number;
    portalTaxable: number;
    booksTaxable: number;
    taxableDiff: number;
    portalItc: number;
    booksItc: number;
    itcDiff: number;
  }>;
  taxHeadSummary: Array<{
    head: string;
    portalAmount: number;
    booksAmount: number;
    variance: number;
    mismatchLineCount: number;
    note: string;
  }>;
  followUps: Array<{
    returnPeriod: string;
    supplierName: string;
    supplierGstin: string;
    invoiceNumber: string;
    exceptionCode: string;
    suggestedAction: string;
    itcAtRisk: number;
    status: string;
    expectedResolutionPeriod: string;
    followUpCount: number;
    notes: string;
  }>;
}

export async function buildExceptionAnalysisExcelBuffer(
  payload: ExceptionExportPayload
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LedgerAxis CA Practice Suite';
  wb.created = new Date();

  // Sheet 1: Exception Classification & Suggested Actions
  const s1 = wb.addWorksheet('Exception Classification');
  s1.addRow([
    `GSTR-2B Exception Analysis — ${payload.clientName}`,
    `GSTIN: ${payload.gstin}`,
    `FY ${payload.financialYear}`,
    `Period: ${payload.returnPeriod}`,
  ]).font = { bold: true, size: 12 };
  s1.addRow([]);
  const h1 = s1.addRow([
    'Exception Category',
    'Suggested Action',
    'Severity',
    'Count',
    'GSTR-2B Taxable (₹)',
    'Books Taxable (₹)',
    'GSTR-2B ITC (₹)',
    'Books ITC (₹)',
    'ITC At Risk (₹)',
  ]);
  styleHeaderRow(h1);
  for (const row of payload.classificationSummary || []) {
    s1.addRow([
      row.label,
      row.suggestedAction,
      row.severity,
      row.count,
      row.portalTaxable,
      row.booksTaxable,
      row.portalItc,
      row.booksItc,
      row.itcAtRisk,
    ]);
  }
  s1.columns.forEach((c) => { c.width = 22; });

  // Sheet 2: Supplier-wise Exceptions
  const s2 = wb.addWorksheet('Supplier-wise Exceptions');
  const h2 = s2.addRow([
    'Supplier GSTIN',
    'Supplier Name',
    'Exceptions',
    'Absent in 2B',
    'Absent in Books',
    'Tax Differs',
    'GSTIN Mismatch',
    'Duplicate',
    'CN Mismatch',
    '2B ITC (₹)',
    'Books ITC (₹)',
    'ITC At Risk (₹)',
    'Primary Suggested Action',
  ]);
  styleHeaderRow(h2);
  for (const r of payload.supplierSummary || []) {
    s2.addRow([
      r.supplierGstin,
      r.supplierName,
      r.exceptionCount,
      r.absentIn2bCount,
      r.absentInBooksCount,
      r.taxDiffCount,
      r.gstinMismatchCount,
      r.duplicateCount,
      r.cnMismatchCount,
      r.portalItc,
      r.booksItc,
      r.itcAtRisk,
      r.primarySuggestedAction,
    ]);
  }
  s2.columns.forEach((c) => { c.width = 20; });

  // Sheet 3: Invoice-wise Exceptions
  const s3 = wb.addWorksheet('Invoice-wise Exceptions');
  const h3 = s3.addRow([
    'Exception',
    'Suggested Action',
    'Supplier GSTIN',
    'Supplier Name',
    'GSTR-2B Invoice',
    'Books Invoice',
    'Doc Type',
    'Invoice Date',
    'Month',
    'Tax Slab',
    '2B Taxable (₹)',
    'Books Taxable (₹)',
    '2B ITC (₹)',
    'Books ITC (₹)',
    'ITC At Risk (₹)',
    'Reason',
  ]);
  styleHeaderRow(h3);
  for (const r of payload.invoiceExceptions || []) {
    s3.addRow([
      r.exceptionLabel,
      r.suggestedAction,
      r.supplierGstin,
      r.supplierName,
      r.portalInvoiceNo,
      r.booksInvoiceNo,
      r.docType,
      r.invoiceDate,
      r.monthKey,
      r.taxRateSlab,
      r.portalTaxable,
      r.booksTaxable,
      r.portalTotalTax,
      r.booksTotalTax,
      r.itcAtRisk,
      r.reasonSummary,
    ]);
  }
  s3.columns.forEach((c) => { c.width = 20; });

  // Sheet 4: Month-wise Exceptions
  const s4 = wb.addWorksheet('Month-wise Exceptions');
  const h4 = s4.addRow([
    'Month',
    'Total Exceptions',
    'Absent in 2B',
    'Absent in Books',
    'Tax Differs',
    'GSTIN / Dup / CN',
    '2B ITC (₹)',
    'Books ITC (₹)',
    'ITC At Risk (₹)',
  ]);
  styleHeaderRow(h4);
  for (const r of payload.monthSummary || []) {
    s4.addRow([
      r.monthKey,
      r.exceptionCount,
      r.absentIn2bCount,
      r.absentInBooksCount,
      r.taxDiffCount,
      r.otherCount,
      r.portalItc,
      r.booksItc,
      r.itcAtRisk,
    ]);
  }
  s4.columns.forEach((c) => { c.width = 18; });

  // Sheet 5: Tax-Rate Summary
  const s5 = wb.addWorksheet('Tax-rate Summary');
  const h5 = s5.addRow([
    'GST Rate Slab',
    'Invoices',
    'Exceptions',
    '2B Taxable (₹)',
    'Books Taxable (₹)',
    'Taxable Diff (₹)',
    '2B ITC (₹)',
    'Books ITC (₹)',
    'ITC Diff (₹)',
  ]);
  styleHeaderRow(h5);
  for (const r of payload.taxRateSummary || []) {
    s5.addRow([
      r.rateSlab,
      r.invoiceCount,
      r.exceptionCount,
      r.portalTaxable,
      r.booksTaxable,
      r.taxableDiff,
      r.portalItc,
      r.booksItc,
      r.itcDiff,
    ]);
  }
  s5.columns.forEach((c) => { c.width = 18; });

  // Sheet 6: Tax-Head Summary
  const s6 = wb.addWorksheet('Tax-head Summary');
  const h6 = s6.addRow([
    'Tax Head',
    'GSTR-2B (₹)',
    'Purchase Register (₹)',
    'Variance (Books - 2B)',
    'Mismatch Lines',
    'Audit Observation',
  ]);
  styleHeaderRow(h6);
  for (const r of payload.taxHeadSummary || []) {
    s6.addRow([
      r.head,
      r.portalAmount,
      r.booksAmount,
      r.variance,
      r.mismatchLineCount,
      r.note,
    ]);
  }
  s6.columns.forEach((c) => { c.width = 24; });

  // Sheet 7: Pending Supplier Follow-ups
  const s7 = wb.addWorksheet('Supplier Follow-ups');
  const h7 = s7.addRow([
    'Return Period',
    'Supplier Name',
    'Supplier GSTIN',
    'Invoice #',
    'Exception',
    'Suggested Action',
    'ITC At Risk (₹)',
    'Status',
    'Expected Resolution',
    'Follow-ups Sent',
    'Notes',
  ]);
  styleHeaderRow(h7);
  for (const r of payload.followUps || []) {
    s7.addRow([
      r.returnPeriod,
      r.supplierName,
      r.supplierGstin,
      r.invoiceNumber,
      r.exceptionCode,
      r.suggestedAction,
      r.itcAtRisk,
      r.status,
      r.expectedResolutionPeriod,
      r.followUpCount,
      r.notes,
    ]);
  }
  s7.columns.forEach((c) => { c.width = 20; });

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

export interface ItcExportPayload {
  clientName: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  totals: Record<string, number>;
  categorizedRows: Array<{
    supplierGstin: string;
    supplierName: string;
    portalInvoiceNo: string;
    booksInvoiceNo: string;
    invoiceDate: string;
    hsnCode: string;
    dataMatchStatus: string;
    legalStatus: string;
    portalItc: number;
    booksItc: number;
    itcDifference: number;
    statutoryBasis: string;
    reviewerNote: string;
  }>;
  supplierItcSummary: Array<{
    supplierGstin: string;
    supplierName: string;
    invoiceCount: number;
    portalItc: number;
    booksItc: number;
    itcDifference: number;
    verifiedEligibleItc: number;
    pendingReviewItc: number;
    potentiallyIneligibleItc: number;
    blockedItc: number;
    openClarificationsCount: number;
  }>;
  monthlyMovement: Array<{
    period: string;
    portalItc: number;
    booksItc: number;
    reversals: number;
    reclaims: number;
    blockedOrDeferred: number;
    netClaimableItc: number;
    variance: number;
  }>;
  adjustments: Array<{
    returnPeriod: string;
    entryKind: string;
    adjustmentType: string;
    gstr3bTableRef: string;
    supplierName: string;
    invoiceNumber: string;
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
    totalAmount: number;
    status: string;
    reason: string;
  }>;
  clarifications: Array<{
    returnPeriod: string;
    supplierName: string;
    invoiceNumber: string;
    category: string;
    priority: string;
    itcOnHold: number;
    question: string;
    assignedTo: string;
    status: string;
    resolutionNote: string;
  }>;
}

export async function buildItcAnalysisExcelBuffer(
  payload: ItcExportPayload
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LedgerAxis CA Practice Suite';
  wb.created = new Date();

  // Sheet 1: ITC Summary & Legal Notice
  const s1 = wb.addWorksheet('ITC Summary & Bridge');
  s1.addRow([
    `ITC Tracking & Legal Eligibility Analysis — ${payload.clientName}`,
    `GSTIN: ${payload.gstin}`,
    `FY ${payload.financialYear}`,
    `Period: ${payload.returnPeriod}`,
  ]).font = { bold: true, size: 12 };
  s1.addRow([
    'STATUTORY NOTICE: Data matching between GSTR-2B and Purchase Register does NOT automatically establish legal entitlement to ITC under Sections 16 & 17 of the CGST Act, 2017.',
  ]).font = { italic: true, color: { argb: 'FF92400E' } };
  s1.addRow([]);
  const h1 = s1.addRow(['ITC Metric', 'Amount (₹)']);
  styleHeaderRow(h1);
  const t = payload.totals || {};
  const summaryRows: Array<[string, number]> = [
    ['ITC Available as per GSTR-2B (Imported Source Data)', t.portalItcTotal || 0],
    ['ITC Recorded in Purchase Register (Books)', t.booksItcTotal || 0],
    ['Gross ITC Difference (Books - 2B)', t.grossDifference || 0],
    ['Legally Verified Eligible ITC (CA Signed Off)', t.verifiedEligibleItc || 0],
    ['Matched ITC Pending Legal Review (Sec 16/17)', t.pendingLegalReviewItc || 0],
    ['Potentially Ineligible / Flagged ITC', t.potentiallyIneligibleItc || 0],
    ['Blocked Credit u/s 17(5) (Invoices + Checklist)', (t.blocked17_5Itc || 0) + (t.checklistBlockedItc || 0)],
    ['Deferred ITC u/r 36(4) (Absent in 2B)', t.deferredRule36_4Itc || 0],
    ['ITC Reversals Logged (Rule 37 / 42 / 43 / 17(5))', t.totalReversals || 0],
    ['ITC Reclaims Logged', t.totalReclaims || 0],
    ['ITC on Hold (Open Clarifications)', t.openClarificationsItc || 0],
    ['Estimated Net Claimable ITC (GSTR-3B Table 4)', t.netClaimableEstimate || 0],
  ];
  for (const sr of summaryRows) s1.addRow(sr);
  s1.getColumn(1).width = 50;
  s1.getColumn(2).width = 22;

  // Sheet 2: Legal Eligibility vs Data Match Ledger
  const s2 = wb.addWorksheet('Eligibility Categorization');
  const h2 = s2.addRow([
    'Supplier GSTIN',
    'Supplier Name',
    '2B Invoice',
    'Books Invoice',
    'Date',
    'HSN/SAC',
    'Data Match Status',
    'Legal Eligibility Status',
    '2B ITC (₹)',
    'Books ITC (₹)',
    'ITC Difference (₹)',
    'Statutory Basis',
    'Reviewer Note',
  ]);
  styleHeaderRow(h2);
  for (const r of payload.categorizedRows || []) {
    s2.addRow([
      r.supplierGstin,
      r.supplierName,
      r.portalInvoiceNo,
      r.booksInvoiceNo,
      r.invoiceDate,
      r.hsnCode,
      r.dataMatchStatus,
      r.legalStatus,
      r.portalItc,
      r.booksItc,
      r.itcDifference,
      r.statutoryBasis,
      r.reviewerNote,
    ]);
  }
  s2.columns.forEach((c) => { c.width = 20; });

  // Sheet 3: Supplier-wise ITC Summary
  const s3 = wb.addWorksheet('Supplier-wise ITC');
  const h3 = s3.addRow([
    'Supplier GSTIN',
    'Supplier Name',
    'Invoices',
    '2B ITC (₹)',
    'Books ITC (₹)',
    'Difference (₹)',
    'Verified Eligible (₹)',
    'Pending Legal Review (₹)',
    'Potentially Ineligible (₹)',
    'Blocked 17(5) (₹)',
    'Open Clarifications',
  ]);
  styleHeaderRow(h3);
  for (const r of payload.supplierItcSummary || []) {
    s3.addRow([
      r.supplierGstin,
      r.supplierName,
      r.invoiceCount,
      r.portalItc,
      r.booksItc,
      r.itcDifference,
      r.verifiedEligibleItc,
      r.pendingReviewItc,
      r.potentiallyIneligibleItc,
      r.blockedItc,
      r.openClarificationsCount,
    ]);
  }
  s3.columns.forEach((c) => { c.width = 20; });

  // Sheet 4: Month-wise ITC Movement
  const s4 = wb.addWorksheet('Month-wise ITC Movement');
  const h4 = s4.addRow([
    'Period',
    '2B ITC (₹)',
    'Books ITC (₹)',
    'Reversals (₹)',
    'Reclaims (₹)',
    'Blocked / Deferred (₹)',
    'Net Claimable ITC (₹)',
    'Variance (₹)',
  ]);
  styleHeaderRow(h4);
  for (const r of payload.monthlyMovement || []) {
    s4.addRow([
      r.period,
      r.portalItc,
      r.booksItc,
      r.reversals,
      r.reclaims,
      r.blockedOrDeferred,
      r.netClaimableItc,
      r.variance,
    ]);
  }
  s4.columns.forEach((c) => { c.width = 18; });

  // Sheet 5: Reversals & Reclaims
  const s5 = wb.addWorksheet('Reversals & Reclaims');
  const h5 = s5.addRow([
    'Period',
    'Kind',
    'Rule / Type',
    'GSTR-3B Table',
    'Supplier',
    'Invoice #',
    'IGST',
    'CGST',
    'SGST',
    'Cess',
    'Total (₹)',
    'Status',
    'Reason',
  ]);
  styleHeaderRow(h5);
  for (const r of payload.adjustments || []) {
    s5.addRow([
      r.returnPeriod,
      r.entryKind,
      r.adjustmentType,
      r.gstr3bTableRef,
      r.supplierName,
      r.invoiceNumber,
      r.igst,
      r.cgst,
      r.sgst,
      r.cess,
      r.totalAmount,
      r.status,
      r.reason,
    ]);
  }
  s5.columns.forEach((c) => { c.width = 18; });

  // Sheet 6: Pending Clarifications
  const s6 = wb.addWorksheet('Pending Clarifications');
  const h6 = s6.addRow([
    'Period',
    'Supplier',
    'Invoice #',
    'Category',
    'Priority',
    'ITC on Hold (₹)',
    'Question',
    'Assigned To',
    'Status',
    'Resolution Note',
  ]);
  styleHeaderRow(h6);
  for (const r of payload.clarifications || []) {
    s6.addRow([
      r.returnPeriod,
      r.supplierName,
      r.invoiceNumber,
      r.category,
      r.priority,
      r.itcOnHold,
      r.question,
      r.assignedTo,
      r.status,
      r.resolutionNote,
    ]);
  }
  s6.columns.forEach((c) => { c.width = 22; });

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}
