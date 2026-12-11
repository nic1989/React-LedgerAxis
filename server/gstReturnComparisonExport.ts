import ExcelJS from 'exceljs';
import type {
  Gstr1ReconciliationResult,
  Gstr3bExceptionItem,
  GstValueProvenance,
} from '../src/types';

function styleHeaderRow(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  row.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  row.height = 24;
}

function autoSizeColumns(sheet: ExcelJS.Worksheet) {
  sheet.columns.forEach((col) => {
    let maxLen = 12;
    col.eachCell?.({ includeEmpty: true }, (cell) => {
      const val = cell.value === null || cell.value === undefined ? '' : String(cell.value);
      maxLen = Math.max(maxLen, Math.min(44, val.length + 3));
    });
    col.width = maxLen;
  });
}

export async function buildGstr1ReconciliationExcelBuffer(params: {
  clientName: string;
  result: Gstr1ReconciliationResult;
}): Promise<Buffer> {
  const { clientName, result } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LedgerAxis CA Practice Suite';
  wb.created = new Date();

  // Sheet 1: Executive Summary & Tax Head Comparison
  const s1 = wb.addWorksheet('Summary & Tax Liability');
  s1.addRow(['GSTR-1 vs Sales Register Reconciliation Report']);
  s1.getRow(1).font = { bold: true, size: 13 };
  s1.addRow(['Client', clientName, 'GSTIN', result.gstin || 'N/A']);
  s1.addRow(['Financial Year', result.financialYear, 'Return Period', result.returnPeriod]);
  s1.addRow([]);

  const h1 = s1.addRow(['Tax Head', 'Sales Register (Books) ₹', 'GSTR-1 Filed ₹', 'Variance (Books - 1) ₹', 'Status']);
  styleHeaderRow(h1);
  for (const row of result.taxHeadSummary) {
    s1.addRow([row.head, row.salesRegister, row.gstr1, row.variance, row.status]);
  }
  s1.addRow([]);

  const hb = s1.addRow(['Supply Bucket', 'Sales Register Count', 'GSTR-1 Count', 'Sales Register Tax ₹', 'GSTR-1 Tax ₹', 'Tax Variance ₹']);
  styleHeaderRow(hb);
  for (const [bucket, stat] of Object.entries(result.summary.bucketCounts)) {
    s1.addRow([bucket, stat.salesCount, stat.gstr1Count, stat.salesTax, stat.gstr1Tax, stat.variance]);
  }
  autoSizeColumns(s1);

  // Sheet 2: Full Invoice Ledger (B2B / CDNR / Exports)
  const s2 = wb.addWorksheet('Invoice Reconciliation');
  const h2 = s2.addRow([
    'Bucket',
    'Outcome',
    'Customer GSTIN',
    'Customer Name',
    'Sales Inv No',
    'GSTR-1 Inv No',
    'Invoice Date',
    'HSN',
    'Sales Rate %',
    'GSTR-1 Rate %',
    'Sales Taxable ₹',
    'GSTR-1 Taxable ₹',
    'Taxable Diff ₹',
    'Sales Tax ₹',
    'GSTR-1 Tax ₹',
    'Tax Diff ₹',
    'Exceptions',
    'Suggested Action',
  ]);
  styleHeaderRow(h2);
  for (const item of result.items) {
    s2.addRow([
      item.bucket,
      item.outcome,
      item.customerGstin,
      item.customerName,
      item.salesInvoiceNo,
      item.gstr1InvoiceNo,
      item.invoiceDate,
      item.hsnCode,
      item.salesRate,
      item.gstr1Rate,
      item.salesTaxable,
      item.gstr1Taxable,
      item.taxableDiff,
      item.salesTotalTax,
      item.gstr1TotalTax,
      item.taxDiff,
      item.exceptions.join(', '),
      item.suggestedAction,
    ]);
  }
  autoSizeColumns(s2);

  // Sheet 3: B2C Summary
  const s3 = wb.addWorksheet('B2C Summary');
  const h3 = s3.addRow([
    'Place of Supply',
    'Tax Rate %',
    'Sales Entries',
    'GSTR-1 Entries',
    'Sales Taxable ₹',
    'GSTR-1 Taxable ₹',
    'Taxable Diff ₹',
    'Sales Tax ₹',
    'GSTR-1 Tax ₹',
    'Tax Diff ₹',
    'Status',
  ]);
  styleHeaderRow(h3);
  for (const b of result.b2cSummary) {
    s3.addRow([
      b.placeOfSupply,
      b.rateSlab,
      b.salesCount,
      b.gstr1Count,
      b.salesTaxable,
      b.gstr1Taxable,
      b.taxableDiff,
      b.salesTax,
      b.gstr1Tax,
      b.taxDiff,
      b.status,
    ]);
  }
  autoSizeColumns(s3);

  // Sheet 4: HSN Summary
  const s4 = wb.addWorksheet('HSN Summary');
  const h4 = s4.addRow([
    'HSN / SAC',
    'Sales Entries',
    'GSTR-1 Entries',
    'Sales Taxable ₹',
    'GSTR-1 Taxable ₹',
    'Taxable Diff ₹',
    'Sales Tax ₹',
    'GSTR-1 Tax ₹',
    'Tax Diff ₹',
    'Status',
  ]);
  styleHeaderRow(h4);
  for (const hsn of result.hsnSummary) {
    s4.addRow([
      hsn.hsnCode,
      hsn.salesCount,
      hsn.gstr1Count,
      hsn.salesTaxable,
      hsn.gstr1Taxable,
      hsn.taxableDiff,
      hsn.salesTotalTax,
      hsn.gstr1TotalTax,
      hsn.taxDiff,
      hsn.status,
    ]);
  }
  autoSizeColumns(s4);

  // Sheet 5: Month-wise Sales Comparison
  const s5 = wb.addWorksheet('Month-wise Sales');
  const h5 = s5.addRow([
    'Month',
    'Sales Count',
    'GSTR-1 Count',
    'Sales Taxable ₹',
    'GSTR-1 Taxable ₹',
    'Taxable Diff ₹',
    'Sales Tax ₹',
    'GSTR-1 Tax ₹',
    'Tax Diff ₹',
    'Missing Invoices',
    'Rate Mismatches',
  ]);
  styleHeaderRow(h5);
  for (const m of result.monthSummary) {
    s5.addRow([
      m.monthKey,
      m.salesCount,
      m.gstr1Count,
      m.salesTaxable,
      m.gstr1Taxable,
      m.taxableDiff,
      m.salesTax,
      m.gstr1Tax,
      m.taxDiff,
      m.missingCount,
      m.rateMismatchCount,
    ]);
  }
  autoSizeColumns(s5);

  const rawBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(rawBuf);
}

export interface Gstr3bExportPayload {
  clientName: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  outwardComparisonRows: Array<{
    head: string;
    salesBooks: number;
    salesBooksProv: GstValueProvenance;
    gstr1: number;
    gstr1Prov: GstValueProvenance;
    gstr3b: number;
    gstr3bProv: GstValueProvenance;
    diff1vs3b: number;
    diffBooksVs3b: number;
  }>;
  itcComparisonRows: Array<{
    head: string;
    purchaseBooks: number;
    purchaseBooksProv: GstValueProvenance;
    gstr2b: number;
    gstr2bProv: GstValueProvenance;
    gstr3bGross: number;
    gstr3bReversed: number;
    gstr3bNet: number;
    gstr3bProv: GstValueProvenance;
    diff3bVs2b: number;
    diffBooksVs3b: number;
  }>;
  utilizationRows: Array<{
    head: string;
    liability: number;
    paidByIgstItc: number;
    paidByCgstItc: number;
    paidBySgstItc: number;
    paidByCessItc: number;
    totalItcUtilized: number;
    cashTaxPayable: number;
    interestAndLateFee: number;
    totalCashOutflow: number;
    closingCreditBalance: number;
    provenance: GstValueProvenance;
  }>;
  previousMonthRows: Array<{
    metric: string;
    previousPeriod: string;
    previousValue: number;
    previousProv: GstValueProvenance;
    currentValue: number;
    currentProv: GstValueProvenance;
    deltaAmount: number;
    deltaPct: string;
  }>;
  exceptions: Gstr3bExceptionItem[];
}

export async function buildGstr3bComparisonExcelBuffer(
  payload: Gstr3bExportPayload
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LedgerAxis CA Practice Suite';
  wb.created = new Date();

  // Sheet 1: Outward Liability (Books vs GSTR-1 vs GSTR-3B)
  const s1 = wb.addWorksheet('GSTR-1 vs 3B & Books');
  s1.addRow(['GSTR-3B Comprehensive Comparison & Exception Pack']);
  s1.getRow(1).font = { bold: true, size: 13 };
  s1.addRow(['Client', payload.clientName, 'GSTIN', payload.gstin || 'N/A']);
  s1.addRow(['Financial Year', payload.financialYear, 'Return Period', payload.returnPeriod]);
  s1.addRow([
    'Provenance Key',
    'Imported = From uploaded GST/Books batch; Calculated = Auto-computed formula; Manual = Entered/overridden by CA',
  ]);
  s1.addRow([]);

  const h1 = s1.addRow([
    'Tax Head / Metric',
    'Sales Register (Books) ₹',
    'Books Source',
    'GSTR-1 Filed ₹',
    'GSTR-1 Source',
    'GSTR-3B Table 3.1 ₹',
    'GSTR-3B Source',
    'Diff (GSTR-1 - 3B) ₹ [Calculated]',
    'Diff (Books - 3B) ₹ [Calculated]',
  ]);
  styleHeaderRow(h1);
  for (const r of payload.outwardComparisonRows) {
    s1.addRow([
      r.head,
      r.salesBooks,
      r.salesBooksProv.toUpperCase(),
      r.gstr1,
      r.gstr1Prov.toUpperCase(),
      r.gstr3b,
      r.gstr3bProv.toUpperCase(),
      r.diff1vs3b,
      r.diffBooksVs3b,
    ]);
  }
  autoSizeColumns(s1);

  // Sheet 2: GSTR-2B vs ITC Claimed in GSTR-3B
  const s2 = wb.addWorksheet('GSTR-2B vs 3B ITC');
  const h2 = s2.addRow([
    'Tax Head',
    'Purchase Register (Books) ₹',
    'Books Source',
    'GSTR-2B Available ₹',
    '2B Source',
    'GSTR-3B Gross ITC ₹',
    'GSTR-3B Reversals ₹',
    'GSTR-3B Net ITC ₹',
    '3B Source',
    'Excess / Short Claim (3B - 2B) ₹ [Calculated]',
    'Books vs 3B Diff ₹ [Calculated]',
  ]);
  styleHeaderRow(h2);
  for (const r of payload.itcComparisonRows) {
    s2.addRow([
      r.head,
      r.purchaseBooks,
      r.purchaseBooksProv.toUpperCase(),
      r.gstr2b,
      r.gstr2bProv.toUpperCase(),
      r.gstr3bGross,
      r.gstr3bReversed,
      r.gstr3bNet,
      r.gstr3bProv.toUpperCase(),
      r.diff3bVs2b,
      r.diffBooksVs3b,
    ]);
  }
  autoSizeColumns(s2);

  // Sheet 3: ITC Utilization & Tax Payment Summary
  const s3 = wb.addWorksheet('ITC Utilization & Payment');
  const h3 = s3.addRow([
    'Tax Head',
    'Output + RCM Liability ₹',
    'Paid via IGST ITC ₹',
    'Paid via CGST ITC ₹',
    'Paid via SGST ITC ₹',
    'Paid via Cess ITC ₹',
    'Total ITC Utilized ₹',
    'Cash Tax Payable ₹',
    'Interest & Late Fee ₹',
    'Total Cash Outflow ₹',
    'Closing Credit Balance ₹',
    'Payment Source',
  ]);
  styleHeaderRow(h3);
  for (const u of payload.utilizationRows) {
    s3.addRow([
      u.head,
      u.liability,
      u.paidByIgstItc,
      u.paidByCgstItc,
      u.paidBySgstItc,
      u.paidByCessItc,
      u.totalItcUtilized,
      u.cashTaxPayable,
      u.interestAndLateFee,
      u.totalCashOutflow,
      u.closingCreditBalance,
      u.provenance.toUpperCase(),
    ]);
  }
  autoSizeColumns(s3);

  // Sheet 4: Previous Month Comparison
  const s4 = wb.addWorksheet('Previous Month Comparison');
  const h4 = s4.addRow([
    'Metric',
    'Previous Period',
    'Previous Month ₹',
    'Prev Source',
    'Current Month ₹',
    'Current Source',
    'MoM Change ₹ [Calculated]',
    'MoM Change % [Calculated]',
  ]);
  styleHeaderRow(h4);
  for (const pm of payload.previousMonthRows) {
    s4.addRow([
      pm.metric,
      pm.previousPeriod,
      pm.previousValue,
      pm.previousProv.toUpperCase(),
      pm.currentValue,
      pm.currentProv.toUpperCase(),
      pm.deltaAmount,
      pm.deltaPct,
    ]);
  }
  autoSizeColumns(s4);

  // Sheet 5: Exception Report
  const s5 = wb.addWorksheet('Exception Report');
  const h5 = s5.addRow([
    'Severity',
    'Exception Title',
    'Comparison Pair',
    'Amount Impact ₹',
    'Data Provenance Context',
    'Suggested CA Action',
  ]);
  styleHeaderRow(h5);
  for (const ex of payload.exceptions) {
    s5.addRow([
      ex.severity.toUpperCase(),
      ex.title,
      ex.comparisonPair,
      ex.amountImpact,
      ex.provenanceNote,
      ex.suggestedAction,
    ]);
  }
  autoSizeColumns(s5);

  const rawBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(rawBuf);
}
