import {
  GST_REPORT_CATALOG,
  type Client,
  type FirmSettings,
  type GstImportBatch,
  type GstItcAdjustment,
  type GstItcClarification,
  type GstItcReviewRecord,
  type Gstr1ReconciliationResult,
  type Gstr3bSnapshotRecord,
  type GstReconciledItem,
  type GstReconciliationResult,
  type GstReportBrandingProfile,
  type GstReportExportPayload,
  type GstReportKind,
  type GstReportTableSection,
  type GstSupplierFollowUpCase,
  type SupplierFollowUpInvoice,
} from '../types';
import {
  buildDefault3bInputs,
  computeGstr3bComparison,
  resolveBaselineSources,
} from './gstr3bAnalytics';

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export function fmtInr(n: number): string {
  const val = Number(n || 0);
  const abs = Math.abs(val).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return val < 0 ? `-₹${abs}` : `₹${abs}`;
}

export function buildDefaultBrandingState(
  profile: GstReportBrandingProfile | null,
  firmSettings: FirmSettings | null
): GstReportExportPayload['branding'] {
  const today = new Date().toISOString().slice(0, 10);
  const defaultAddr = [
    firmSettings?.firmAddress || '704 Peninsula Business Park, Lower Parel',
    firmSettings?.firmCity || 'Mumbai',
    firmSettings?.firmState || 'Maharashtra',
  ]
    .filter(Boolean)
    .join(', ');

  return {
    firmName: profile?.firmName || firmSettings?.firmName || 'LedgerAxis Chartered Accountants',
    firmTagline: profile?.firmTagline || 'Chartered Accountants · GST & Advisory Practice',
    firmFrn: profile?.firmFrn || '128490W',
    firmAddress: profile?.firmAddress || defaultAddr,
    firmEmail: profile?.firmEmail || firmSettings?.firmEmail || 'gst.advisory@ledgeraxis.in',
    firmPhone: profile?.firmPhone || firmSettings?.firmPhone || '+91 22 4890 1200',
    logoStoragePath: profile?.logoStoragePath || '',
    signatureStoragePath: profile?.signatureStoragePath || '',
    signatoryName: profile?.signatoryName || 'CA Rajeshwar Deshmukh',
    signatoryDesignation: profile?.signatoryDesignation || 'Managing Partner, FCA',
    membershipNumber: profile?.membershipNumber || '142891',
    udin: profile?.udin || '',
    signingPlace: profile?.signingPlace || firmSettings?.firmCity || 'Mumbai',
    signingDate: today,
    accentColor: profile?.accentColor || '#0F766E',
    showClientBrandHeader: profile ? profile.showClientBrandHeader : true,
    clientBannerNote: profile?.clientBannerNote || '',
    footerDisclaimer:
      profile?.footerDisclaimer ||
      'Prepared from client-supplied books of accounts and GST portal returns. Data matching in GSTR-2B reconciliation does not automatically establish legal eligibility to claim Input Tax Credit under Sections 16 & 17 of the CGST Act, 2017.',
  };
}

function getItemSupplierGstin(item: GstReconciledItem): string {
  return (
    item.booksRows?.[0]?.counterpartyGstin ||
    item.portalRows?.[0]?.counterpartyGstin ||
    'UNREGISTERED'
  ).toUpperCase();
}

function getItemSupplierName(item: GstReconciledItem): string {
  return (
    item.booksRows?.[0]?.partyName ||
    item.portalRows?.[0]?.partyName ||
    getItemSupplierGstin(item)
  );
}

function getItemInvoiceNo(item: GstReconciledItem): string {
  return (
    item.booksRows?.[0]?.documentNumber ||
    item.portalRows?.[0]?.documentNumber ||
    '-'
  );
}

function getItemInvoiceDate(item: GstReconciledItem): string {
  return (
    item.booksRows?.[0]?.documentDate ||
    item.portalRows?.[0]?.documentDate ||
    '-'
  );
}

function getItemDocType(item: GstReconciledItem): string {
  return (
    item.booksRows?.[0]?.documentType ||
    item.portalRows?.[0]?.documentType ||
    'INV'
  );
}

function hasException(item: GstReconciledItem, cat: string): boolean {
  return Array.isArray(item.exceptionCategories) && item.exceptionCategories.includes(cat as any);
}

function humanizeStatus(item: GstReconciledItem): string {
  if (item.outcome === 'matched') return 'Matched';
  if (item.outcome === 'partial') return 'Partial Match';
  if (hasException(item, 'missing_in_2b')) return 'Missing in GSTR-2B';
  if (hasException(item, 'missing_in_pr')) return 'Missing in Books';
  if (hasException(item, 'tax_mismatch')) return 'Tax Mismatch';
  if (hasException(item, 'gstin_mismatch')) return 'GSTIN Mismatch';
  if (hasException(item, 'duplicate_invoice')) return 'Duplicate Invoice';
  if (hasException(item, 'date_mismatch')) return 'Date Mismatch';
  return 'Unmatched';
}

function isCreditOrDebitNote(docType: string): boolean {
  const t = String(docType || '').toUpperCase();
  return (
    t.includes('CN') ||
    t.includes('CDNR') ||
    t.includes('CDNUR') ||
    t.includes('CREDIT') ||
    t.includes('DN') ||
    t.includes('DEBIT')
  );
}

export interface SupplierExtractedGroup {
  supplierGstin: string;
  supplierName: string;
  invoiceCount: number;
  missingIn2bCount: number;
  mismatchCount: number;
  totalTaxableAmount: number;
  totalItcAtRisk: number;
  priority: 'high' | 'medium' | 'low';
  invoices: SupplierFollowUpInvoice[];
}

/**
 * Extracts supplier-wise missing & mismatched invoice lists from an active GSTR-2B reconciliation result.
 */
export function extractSupplierGroupsFromRecon(
  recon: GstReconciliationResult | null
): SupplierExtractedGroup[] {
  if (!recon || !Array.isArray(recon.items)) return [];

  const map = new Map<string, SupplierExtractedGroup>();

  for (const item of recon.items) {
    if (item.outcome === 'matched') continue;

    const supplierGstin = getItemSupplierGstin(item);
    const supplierName = getItemSupplierName(item);
    const key = supplierGstin || supplierName.toUpperCase();

    const booksTaxable = round2(item.booksTaxable || 0);
    const booksTax = round2(item.booksTotalTax || 0);
    const portalTax = round2(item.portalTotalTax || 0);
    const missingIn2b = hasException(item, 'missing_in_2b');
    const itcAtRisk = missingIn2b
      ? Math.max(0, booksTax)
      : round2(Math.abs(booksTax - portalTax));

    const issueType = humanizeStatus(item);
    const issueDescription = missingIn2b
      ? 'Invoice booked in Purchase Register but not reported by supplier in GSTR-1 / GSTR-2B.'
      : hasException(item, 'missing_in_pr')
      ? 'Appearing in GSTR-2B but absent in Purchase Register — verify receipt of goods/services.'
      : hasException(item, 'gstin_mismatch')
      ? 'Supplier GSTIN differs between Purchase Register and GSTR-2B.'
      : hasException(item, 'duplicate_invoice')
      ? 'Possible duplicate invoice detected across books / GSTR-2B.'
      : `Variance of ${fmtInr(booksTax - portalTax)} between Books tax and GSTR-2B tax.`;

    const invoiceRow: SupplierFollowUpInvoice = {
      id: item.id,
      invoiceNumber: getItemInvoiceNo(item),
      invoiceDate: getItemInvoiceDate(item),
      documentType: getItemDocType(item),
      booksTaxable,
      booksTax,
      portalTax,
      itcAtRisk,
      issueType,
      issueDescription,
      reconciled: false,
      resolutionAction: 'pending',
      revisedInvoiceNumber: '',
      revisedTaxAmount: portalTax,
      reconciledAt: '',
      reconciledNote: '',
    };

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        supplierGstin,
        supplierName,
        invoiceCount: 1,
        missingIn2bCount: missingIn2b ? 1 : 0,
        mismatchCount: missingIn2b ? 0 : 1,
        totalTaxableAmount: booksTaxable,
        totalItcAtRisk: itcAtRisk,
        priority: 'medium',
        invoices: [invoiceRow],
      });
    } else {
      existing.invoiceCount += 1;
      if (missingIn2b) existing.missingIn2bCount += 1;
      else existing.mismatchCount += 1;
      existing.totalTaxableAmount = round2(existing.totalTaxableAmount + booksTaxable);
      existing.totalItcAtRisk = round2(existing.totalItcAtRisk + itcAtRisk);
      existing.invoices.push(invoiceRow);
    }
  }

  return Array.from(map.values())
    .map((g) => ({
      ...g,
      priority: (g.totalItcAtRisk >= 25000 || g.missingIn2bCount >= 2
        ? 'high'
        : g.totalItcAtRisk >= 5000
        ? 'medium'
        : 'low') as 'high' | 'medium' | 'low',
    }))
    .sort((a, b) => b.totalItcAtRisk - a.totalItcAtRisk);
}

/**
 * Builds the structured branded report payload for all 12 GST reports (previewed in UI & exported to PDF/Excel).
 */
export function buildGstReportPayload(params: {
  reportKind: GstReportKind;
  client: Client | null;
  selectedGstin: string;
  financialYear: string;
  returnPeriod: string;
  branding: GstReportExportPayload['branding'];
  recon2b: GstReconciliationResult | null;
  reconGstr1: Gstr1ReconciliationResult | null;
  gstBatches: GstImportBatch[];
  gst3bSnapshots: Gstr3bSnapshotRecord[];
  itcAdjustments: GstItcAdjustment[];
  itcReviews: GstItcReviewRecord[];
  itcClarifications: GstItcClarification[];
  supplierCases: GstSupplierFollowUpCase[];
}): GstReportExportPayload {
  const {
    reportKind,
    client,
    selectedGstin,
    financialYear,
    returnPeriod,
    branding,
    recon2b,
    reconGstr1,
    gstBatches,
    gst3bSnapshots,
    itcAdjustments,
    itcReviews,
    itcClarifications,
    supplierCases,
  } = params;

  const catalog = GST_REPORT_CATALOG.find((c) => c.id === reportKind) || GST_REPORT_CATALOG[0];

  const clientInfo: GstReportExportPayload['client'] = {
    name: client?.name || 'Sample GST Client',
    legalName: client?.legalName || client?.name || 'Sample GST Client Pvt Ltd',
    gstin: selectedGstin || client?.gstRegistrations?.[0]?.gstin || '27AABCU9603R1ZM',
    pan: client?.pan || 'AABCU9603R',
    state: client?.state || 'Maharashtra',
    address: [client?.address, client?.city].filter(Boolean).join(', ') || 'Mumbai',
    email: client?.primaryEmail || '',
  };

  // Compute GSTR-3B live comparison for reports that need it (GSTR-3B, Tax Summary, Working Paper, Management Summary)
  const baselines3b = resolveBaselineSources({
    clientId: client?.id || '',
    returnPeriod,
    gstBatches,
    gstr1Result: reconGstr1,
    gstr2bResult: recon2b,
    useSampleMode: !reconGstr1 && !recon2b && gstBatches.length === 0,
  });
  const savedSnap =
    gst3bSnapshots.find(
      (s) =>
        (!client || s.clientId === client.id) &&
        s.returnPeriod === returnPeriod
    ) || null;
  const inputs3b = buildDefault3bInputs({
    savedSnapshot: savedSnap,
    baselines: baselines3b,
    useSampleVariance: !savedSnap,
  });
  const comp3b = computeGstr3bComparison({
    returnPeriod,
    baselines: baselines3b,
    inputs: inputs3b,
    previousSnapshot: null,
  });

  const all2bItems = recon2b?.items || [];
  const matchedItems = all2bItems.filter((i) => i.outcome === 'matched');
  const partialItems = all2bItems.filter((i) => i.outcome === 'partial');
  const unmatchedItems = all2bItems.filter((i) => i.outcome === 'unmatched');

  const mapReconItemRow = (item: GstReconciledItem) => ({
    supplierGstin: getItemSupplierGstin(item),
    supplierName: getItemSupplierName(item),
    invoiceNo: getItemInvoiceNo(item),
    invoiceDate: getItemInvoiceDate(item),
    docType: getItemDocType(item),
    status: humanizeStatus(item),
    strategy: (item.explanation?.strategyLabel || item.explanation?.strategy || 'unmatched').replace(/_/g, ' '),
    booksTaxable: round2(item.booksTaxable || 0),
    booksTax: round2(item.booksTotalTax || 0),
    portalTax: round2(item.portalTotalTax || 0),
    taxDiff: round2((item.booksTotalTax || 0) - (item.portalTotalTax || 0)),
  });

  const reconColumns: GstReportTableSection['columns'] = [
    { key: 'supplierGstin', label: 'Supplier GSTIN' },
    { key: 'supplierName', label: 'Supplier Name' },
    { key: 'invoiceNo', label: 'Invoice No.' },
    { key: 'invoiceDate', label: 'Date' },
    { key: 'status', label: 'Status' },
    { key: 'booksTaxable', label: 'Books Taxable', align: 'right', isCurrency: true },
    { key: 'booksTax', label: 'Books Tax', align: 'right', isCurrency: true },
    { key: 'portalTax', label: '2B Tax', align: 'right', isCurrency: true },
    { key: 'taxDiff', label: 'Variance', align: 'right', isCurrency: true },
  ];

  const supplierGroups = extractSupplierGroupsFromRecon(recon2b);
  const clientAdjustments = itcAdjustments.filter((a) => !client || a.clientId === client.id);
  const clientReviews = itcReviews.filter((r) => !client || r.clientId === client.id);
  const clientClarifications = itcClarifications.filter((c) => !client || c.clientId === client.id);
  const clientCases = supplierCases.filter((c) => !client || c.clientId === client.id);

  let kpis: GstReportExportPayload['kpis'] = [];
  let executiveNotes: string[] = [];
  let sections: GstReportTableSection[] = [];

  if (reportKind === 'complete_reconciliation') {
    const s = recon2b?.summary;
    kpis = [
      { label: 'Total Records', value: String(s?.totalInvoices || 0), hint: `${s?.matchedCount || 0} matched` },
      { label: 'Partial Matches', value: String(s?.partialCount || 0), hint: 'Tolerance / variance' },
      { label: 'Unmatched', value: String(s?.unmatchedCount || 0), hint: 'Action required' },
      { label: 'GSTR-2B ITC', value: fmtInr(s?.portalItcTotal || 0), hint: 'As per portal' },
      { label: 'ITC Variance', value: fmtInr(s?.itcVariance || 0), hint: 'Books minus 2B' },
    ];
    executiveNotes = [
      `Reconciled ${s?.totalInvoices || 0} inward invoice pairs across Purchase Register (${fmtInr(s?.booksItcTotal || 0)}) and GSTR-2B (${fmtInr(s?.portalItcTotal || 0)}).`,
      `Match breakdown: ${s?.matchedCount || 0} Matched, ${s?.partialCount || 0} Partial Matches, ${s?.unmatchedCount || 0} Unmatched.`,
      'Legal entitlement reminder: Data matching does not automatically establish eligibility to claim Input Tax Credit under Sections 16 & 17 of the CGST Act.',
    ];
    sections = [
      {
        title: 'Complete GSTR-2B vs Purchase Register Ledger',
        subtitle: 'All reconciled, partial, and unmatched inward documents with tax variances.',
        columns: reconColumns,
        rows: all2bItems.map(mapReconItemRow),
      },
      {
        title: 'Supplier-wise Exception Summary',
        subtitle: 'Aggregated vendor mismatches prioritized by ITC at risk.',
        columns: [
          { key: 'supplierGstin', label: 'Supplier GSTIN' },
          { key: 'supplierName', label: 'Supplier Name' },
          { key: 'invoiceCount', label: 'Exceptions', align: 'right' },
          { key: 'missingIn2bCount', label: 'Absent in 2B', align: 'right' },
          { key: 'totalTaxableAmount', label: 'Taxable Value', align: 'right', isCurrency: true },
          { key: 'totalItcAtRisk', label: 'ITC at Risk', align: 'right', isCurrency: true },
          { key: 'priority', label: 'Priority' },
        ],
        rows: supplierGroups.map((g) => ({
          supplierGstin: g.supplierGstin,
          supplierName: g.supplierName,
          invoiceCount: g.invoiceCount,
          missingIn2bCount: g.missingIn2bCount,
          totalTaxableAmount: g.totalTaxableAmount,
          totalItcAtRisk: g.totalItcAtRisk,
          priority: g.priority.toUpperCase(),
        })),
      },
    ];
  } else if (reportKind === 'matched_invoices') {
    const matchedBooksItc = round2(matchedItems.reduce((a, i) => a + (i.booksTotalTax || 0), 0));
    const matched2bItc = round2(matchedItems.reduce((a, i) => a + (i.portalTotalTax || 0), 0));
    kpis = [
      { label: 'Matched Invoices', value: String(matchedItems.length), hint: 'Exact + Intelligent rules' },
      { label: 'Books Tax Matched', value: fmtInr(matchedBooksItc), hint: 'Purchase Register' },
      { label: 'GSTR-2B ITC Matched', value: fmtInr(matched2bItc), hint: 'Portal verified' },
      { label: 'Net Rounding Diff', value: fmtInr(matchedBooksItc - matched2bItc), hint: 'Within tolerance' },
    ];
    executiveNotes = [
      `${matchedItems.length} invoices passed exact or normalized intelligent matching rules between Purchase Register and GSTR-2B.`,
      'Matched invoices must still pass Section 16(2) physical receipt, payment within 180 days (Rule 37), and Section 17(5) blocked-credit checks before final claim.',
    ];
    sections = [
      {
        title: 'Matched Invoice Register',
        subtitle: 'Verified invoices matched across GSTIN, invoice number, date, and tax values.',
        columns: reconColumns,
        rows: matchedItems.map(mapReconItemRow),
      },
    ];
  } else if (reportKind === 'unmatched_invoices') {
    const absent2b = unmatchedItems.filter((i) => hasException(i, 'missing_in_2b'));
    const absentPr = unmatchedItems.filter((i) => hasException(i, 'missing_in_pr'));
    const itcAtRisk = round2(absent2b.reduce((a, i) => a + (i.booksTotalTax || 0), 0));
    const unclaimed2b = round2(absentPr.reduce((a, i) => a + (i.portalTotalTax || 0), 0));
    kpis = [
      { label: 'Total Unmatched', value: String(unmatchedItems.length) },
      { label: 'Missing in GSTR-2B', value: String(absent2b.length), hint: fmtInr(itcAtRisk) },
      { label: 'Missing in Books', value: String(absentPr.length), hint: fmtInr(unclaimed2b) },
      { label: 'Total ITC Exposure', value: fmtInr(itcAtRisk), hint: 'Supplier follow-up needed' },
    ];
    executiveNotes = [
      `${absent2b.length} invoices (${fmtInr(itcAtRisk)} ITC) are recorded in books but missing in GSTR-2B — hold ITC claim under Rule 36(4) and initiate supplier follow-up.`,
      `${absentPr.length} invoices (${fmtInr(unclaimed2b)} ITC) appear in GSTR-2B but are missing in purchase books — verify goods receipt and accounting entry.`,
    ];
    sections = [
      {
        title: 'Unmatched Invoice Register (Missing in 2B & Missing in Books)',
        columns: reconColumns,
        rows: unmatchedItems.map(mapReconItemRow),
      },
    ];
  } else if (reportKind === 'partial_matches') {
    const partialVar = round2(
      partialItems.reduce((a, i) => a + Math.abs((i.booksTotalTax || 0) - (i.portalTotalTax || 0)), 0)
    );
    kpis = [
      { label: 'Partial Matches', value: String(partialItems.length), hint: 'Requires CA review' },
      { label: 'Gross Tax Variance', value: fmtInr(partialVar), hint: 'Absolute difference' },
      { label: 'Tax Mismatches', value: String(partialItems.filter((i) => hasException(i, 'tax_mismatch')).length) },
      { label: 'GSTIN / Date Diffs', value: String(partialItems.filter((i) => hasException(i, 'gstin_mismatch') || hasException(i, 'date_mismatch')).length) },
    ];
    executiveNotes = [
      `${partialItems.length} invoice pairs matched on core identity fields but carry tax amount, taxable value, date, or GSTIN variances beyond configured tolerance.`,
      'Review original supplier tax invoices before claiming excess tax or request supplier amendment in next GSTR-1.',
    ];
    sections = [
      {
        title: 'Partial Match Variance Schedule',
        columns: [
          ...reconColumns.slice(0, 5),
          { key: 'strategy', label: 'Match Rule' },
          { key: 'booksTax', label: 'Books Tax', align: 'right', isCurrency: true },
          { key: 'portalTax', label: '2B Tax', align: 'right', isCurrency: true },
          { key: 'taxDiff', label: 'Tax Variance', align: 'right', isCurrency: true },
        ],
        rows: partialItems.map(mapReconItemRow),
      },
    ];
  } else if (reportKind === 'supplier_mismatch') {
    const totalRisk = round2(supplierGroups.reduce((a, g) => a + g.totalItcAtRisk, 0));
    const highRiskCount = supplierGroups.filter((g) => g.priority === 'high').length;
    kpis = [
      { label: 'Suppliers with Mismatches', value: String(supplierGroups.length) },
      { label: 'High-Priority Suppliers', value: String(highRiskCount), hint: 'Immediate escalation' },
      { label: 'Total ITC at Risk', value: fmtInr(totalRisk) },
      { label: 'Active Follow-Up Cases', value: String(clientCases.length), hint: 'Tracked in Follow-Up Hub' },
    ];
    executiveNotes = [
      `${supplierGroups.length} suppliers account for ${fmtInr(totalRisk)} of unreconciled ITC exposure.`,
      'Use the Supplier Follow-Up Hub to dispatch invoice-level email/WhatsApp reminders and track revised supplier filings.',
    ];
    sections = [
      {
        title: 'Supplier-wise Mismatch & Exposure Ranking',
        columns: [
          { key: 'supplierGstin', label: 'Supplier GSTIN' },
          { key: 'supplierName', label: 'Supplier Name' },
          { key: 'invoiceCount', label: 'Exception Invoices', align: 'right' },
          { key: 'missingIn2bCount', label: 'Missing in 2B', align: 'right' },
          { key: 'mismatchCount', label: 'Other Mismatches', align: 'right' },
          { key: 'totalTaxableAmount', label: 'Taxable Value', align: 'right', isCurrency: true },
          { key: 'totalItcAtRisk', label: 'ITC at Risk', align: 'right', isCurrency: true },
          { key: 'priority', label: 'Priority' },
        ],
        rows: supplierGroups.map((g) => ({
          supplierGstin: g.supplierGstin,
          supplierName: g.supplierName,
          invoiceCount: g.invoiceCount,
          missingIn2bCount: g.missingIn2bCount,
          mismatchCount: g.mismatchCount,
          totalTaxableAmount: g.totalTaxableAmount,
          totalItcAtRisk: g.totalItcAtRisk,
          priority: g.priority.toUpperCase(),
        })),
      },
    ];
  } else if (reportKind === 'itc_difference') {
    const booksItc = recon2b?.summary.booksItcTotal ?? baselines3b.purchaseBooks.totalTax;
    const gstr2bItc = recon2b?.summary.portalItcTotal ?? baselines3b.gstr2b.totalTax;
    const blockedTotal = round2(
      clientReviews.reduce((a, r) => a + (r.blockedAmount || 0), 0) +
        clientAdjustments
          .filter((a) => a.entryKind === 'reversal')
          .reduce((acc, a) => acc + (a.totalAmount || 0), 0)
    );
    const reclaimTotal = round2(
      clientAdjustments
        .filter((a) => a.entryKind === 'reclaim')
        .reduce((acc, a) => acc + (a.totalAmount || 0), 0)
    );
    const netEligibleEst = round2(Math.max(0, gstr2bItc - blockedTotal + reclaimTotal));

    kpis = [
      { label: 'ITC per Purchase Books', value: fmtInr(booksItc) },
      { label: 'ITC per GSTR-2B', value: fmtInr(gstr2bItc) },
      { label: 'Books vs 2B Diff', value: fmtInr(booksItc - gstr2bItc) },
      { label: 'Blocked / Reversals', value: fmtInr(blockedTotal), hint: 'Sec 17(5) / Rule 37-43' },
      { label: 'Net Eligible Est.', value: fmtInr(netEligibleEst), hint: 'Subject to legal review' },
    ];
    executiveNotes = [
      'Data reconciliation match status is strictly separated from legal ITC eligibility under Sections 16 & 17 of the CGST Act.',
      `Open ITC clarifications pending client/supplier evidence: ${clientClarifications.filter((c) => c.status === 'open' || c.status === 'awaiting_client').length}.`,
    ];
    sections = [
      {
        title: 'ITC Head-wise Comparison (Purchase Books vs GSTR-2B vs GSTR-3B)',
        columns: [
          { key: 'head', label: 'Tax Head' },
          { key: 'purchaseBooks', label: 'Purchase Books', align: 'right', isCurrency: true },
          { key: 'gstr2b', label: 'GSTR-2B Available', align: 'right', isCurrency: true },
          { key: 'gstr3bGross', label: '3B Gross (4A)', align: 'right', isCurrency: true },
          { key: 'gstr3bReversed', label: '3B Reversed (4B)', align: 'right', isCurrency: true },
          { key: 'gstr3bNet', label: '3B Net ITC (4C)', align: 'right', isCurrency: true },
          { key: 'diff3bVs2b', label: '3B minus 2B', align: 'right', isCurrency: true },
        ],
        rows: comp3b.itcRows.map((r) => ({
          head: r.head,
          purchaseBooks: r.purchaseBooks,
          gstr2b: r.gstr2b,
          gstr3bGross: r.gstr3bGross,
          gstr3bReversed: r.gstr3bReversed,
          gstr3bNet: r.gstr3bNet,
          diff3bVs2b: r.diff3bVs2b,
        })),
      },
      {
        title: 'ITC Reversals & Reclaims Register',
        columns: [
          { key: 'entryKind', label: 'Type' },
          { key: 'adjustmentType', label: 'Statutory Rule' },
          { key: 'gstr3bTableRef', label: '3B Table' },
          { key: 'supplierName', label: 'Supplier' },
          { key: 'totalAmount', label: 'Amount', align: 'right', isCurrency: true },
          { key: 'status', label: 'Status' },
          { key: 'reason', label: 'Reason' },
        ],
        rows: clientAdjustments.map((a) => ({
          entryKind: a.entryKind.toUpperCase(),
          adjustmentType: a.adjustmentType.replace(/_/g, ' '),
          gstr3bTableRef: a.gstr3bTableRef || 'Table 4(B)',
          supplierName: a.supplierName || '-',
          totalAmount: a.totalAmount,
          status: a.status.replace(/_/g, ' '),
          reason: a.reason,
        })),
      },
    ];
  } else if (reportKind === 'gstr1_comparison') {
    const s1 = reconGstr1?.summary;
    kpis = [
      { label: 'Sales Register Tax', value: fmtInr(s1?.salesTotalTax ?? baselines3b.salesBooks.totalTax) },
      { label: 'GSTR-1 Filed Tax', value: fmtInr(s1?.gstr1TotalTax ?? baselines3b.gstr1.totalTax) },
      { label: 'Outward Tax Variance', value: fmtInr(s1?.taxVariance ?? (baselines3b.salesBooks.totalTax - baselines3b.gstr1.totalTax)) },
      { label: 'Matched Outward', value: String(s1?.matchedCount || 0), hint: `${s1?.unmatchedCount || 0} unmatched` },
      { label: 'Duplicates / Rate Diff', value: `${s1?.exceptionCounts.duplicate_invoice || 0} / ${s1?.exceptionCounts.tax_rate_mismatch || 0}` },
    ];
    executiveNotes = [
      reconGstr1
        ? `Compared ${s1?.totalRecords || 0} outward documents across B2B, B2C, Credit Notes, Debit Notes, Exports, and HSN summaries.`
        : 'Live GSTR-1 vs Sales Register run not yet triggered in this session; displaying baseline summary from imported batches / defaults.',
      'Reconcile missing sales invoices in GSTR-1 prior to filing GSTR-3B to avoid DRC-01B intimation differences.',
    ];
    sections = [
      {
        title: 'GSTR-1 vs Sales Register — Tax Head Summary',
        columns: [
          { key: 'head', label: 'Tax Head' },
          { key: 'salesRegister', label: 'Sales Register', align: 'right', isCurrency: true },
          { key: 'gstr1', label: 'GSTR-1 Filed', align: 'right', isCurrency: true },
          { key: 'variance', label: 'Variance (Books - 1)', align: 'right', isCurrency: true },
          { key: 'status', label: 'Status' },
        ],
        rows: reconGstr1
          ? reconGstr1.taxHeadSummary.map((t) => ({
              head: t.head,
              salesRegister: t.salesRegister,
              gstr1: t.gstr1,
              variance: t.variance,
              status: t.status,
            }))
          : [
              {
                head: 'Total Outward Tax',
                salesRegister: baselines3b.salesBooks.totalTax,
                gstr1: baselines3b.gstr1.totalTax,
                variance: round2(baselines3b.salesBooks.totalTax - baselines3b.gstr1.totalTax),
                status: Math.abs(baselines3b.salesBooks.totalTax - baselines3b.gstr1.totalTax) > 5 ? 'Variance' : 'Matched',
              },
            ],
      },
      ...(reconGstr1
        ? [
            {
              title: 'Outward Invoice Comparison (B2B, Exports, Credit/Debit Notes)',
              columns: [
                { key: 'bucket', label: 'Bucket' },
                { key: 'customer', label: 'Customer' },
                { key: 'invoiceNo', label: 'Invoice No.' },
                { key: 'outcome', label: 'Status' },
                { key: 'salesTax', label: 'Sales Tax', align: 'right' as const, isCurrency: true },
                { key: 'gstr1Tax', label: 'GSTR-1 Tax', align: 'right' as const, isCurrency: true },
                { key: 'taxVariance', label: 'Variance', align: 'right' as const, isCurrency: true },
              ],
              rows: reconGstr1.items.map((it) => ({
                bucket: it.bucket,
                customer: it.salesRow?.partyName || it.gstr1Row?.partyName || '-',
                invoiceNo: it.salesRow?.documentNumber || it.gstr1Row?.documentNumber || '-',
                outcome: it.outcome.replace(/_/g, ' '),
                salesTax: round2(it.salesTotalTax || 0),
                gstr1Tax: round2(it.gstr1TotalTax || 0),
                taxVariance: round2(it.taxDiff || 0),
              })),
            },
            {
              title: 'HSN Summary Comparison',
              columns: [
                { key: 'hsnCode', label: 'HSN Code' },
                { key: 'salesTaxable', label: 'Sales Taxable', align: 'right' as const, isCurrency: true },
                { key: 'gstr1Taxable', label: 'GSTR-1 Taxable', align: 'right' as const, isCurrency: true },
                { key: 'taxableDiff', label: 'Taxable Diff', align: 'right' as const, isCurrency: true },
                { key: 'salesTax', label: 'Sales Tax', align: 'right' as const, isCurrency: true },
                { key: 'gstr1Tax', label: 'GSTR-1 Tax', align: 'right' as const, isCurrency: true },
                { key: 'status', label: 'Status' },
              ],
              rows: reconGstr1.hsnSummary.map((h) => ({
                hsnCode: h.hsnCode,
                salesTaxable: h.salesTaxable,
                gstr1Taxable: h.gstr1Taxable,
                taxableDiff: h.taxableDiff,
                salesTax: h.salesTotalTax,
                gstr1Tax: h.gstr1TotalTax,
                status: h.status,
              })),
            },
          ]
        : []),
    ];
  } else if (reportKind === 'gstr3b_comparison') {
    kpis = [
      { label: 'GSTR-1 vs 3B Diff', value: fmtInr(comp3b.kpis.diff1vs3b), hint: 'Outward tax gap' },
      { label: '3B vs 2B ITC Diff', value: fmtInr(comp3b.kpis.diff3bVs2b), hint: 'ITC claim gap' },
      { label: 'Total ITC Utilized', value: fmtInr(comp3b.kpis.totalItcUtilized), hint: 'Rule 88A waterfall' },
      { label: 'Net Cash Payable', value: fmtInr(comp3b.kpis.totalCashOutflow), hint: 'Incl. RCM + Interest' },
      {
        label: 'Data Provenance',
        value: `${comp3b.provenanceCounts.imported}I · ${comp3b.provenanceCounts.calculated}C · ${comp3b.provenanceCounts.manual}M`,
        hint: 'Imported / Calc / Manual',
      },
    ];
    executiveNotes = [
      `Provenance transparency: ${comp3b.provenanceCounts.imported} Imported values, ${comp3b.provenanceCounts.calculated} Calculated values, and ${comp3b.provenanceCounts.manual} Manual entries.`,
      `Generated ${comp3b.exceptions.length} automated GSTR-3B compliance exceptions for CA verification prior to filing.`,
    ];
    sections = [
      {
        title: 'GSTR-1 vs GSTR-3B Outward Tax Comparison (with Provenance)',
        columns: [
          { key: 'head', label: 'Tax Head' },
          { key: 'salesBooks', label: 'Sales Books', align: 'right', isCurrency: true },
          { key: 'gstr1', label: 'GSTR-1', align: 'right', isCurrency: true },
          { key: 'gstr3b', label: 'GSTR-3B', align: 'right', isCurrency: true },
          { key: 'gstr3bProv', label: '3B Source' },
          { key: 'diff1vs3b', label: '1 minus 3B', align: 'right', isCurrency: true },
          { key: 'diffBooksVs3b', label: 'Books - 3B', align: 'right', isCurrency: true },
        ],
        rows: comp3b.outwardRows.map((r) => ({
          head: r.head,
          salesBooks: r.salesBooks,
          gstr1: r.gstr1,
          gstr3b: r.gstr3b,
          gstr3bProv: r.gstr3bProv.toUpperCase(),
          diff1vs3b: r.diff1vs3b,
          diffBooksVs3b: r.diffBooksVs3b,
        })),
      },
      {
        title: 'GSTR-2B vs ITC Claimed in GSTR-3B (with Provenance)',
        columns: [
          { key: 'head', label: 'Tax Head' },
          { key: 'purchaseBooks', label: 'Purchase Books', align: 'right', isCurrency: true },
          { key: 'gstr2b', label: 'GSTR-2B', align: 'right', isCurrency: true },
          { key: 'gstr3bNet', label: '3B Net ITC', align: 'right', isCurrency: true },
          { key: 'gstr3bProv', label: '3B Source' },
          { key: 'diff3bVs2b', label: '3B minus 2B', align: 'right', isCurrency: true },
        ],
        rows: comp3b.itcRows.map((r) => ({
          head: r.head,
          purchaseBooks: r.purchaseBooks,
          gstr2b: r.gstr2b,
          gstr3bNet: r.gstr3bNet,
          gstr3bProv: r.gstr3bProv.toUpperCase(),
          diff3bVs2b: r.diff3bVs2b,
        })),
      },
      {
        title: 'Section 49 / Rule 88A ITC Utilization & Cash Payment Summary',
        columns: [
          { key: 'head', label: 'Tax Head' },
          { key: 'liability', label: 'Tax Liability', align: 'right', isCurrency: true },
          { key: 'paidByIgstItc', label: 'IGST ITC', align: 'right', isCurrency: true },
          { key: 'paidByCgstItc', label: 'CGST ITC', align: 'right', isCurrency: true },
          { key: 'paidBySgstItc', label: 'SGST ITC', align: 'right', isCurrency: true },
          { key: 'netCashPayable', label: 'Net Cash', align: 'right', isCurrency: true },
          { key: 'closingItcBalance', label: 'Closing ITC', align: 'right', isCurrency: true },
        ],
        rows: comp3b.utilizationRows.map((u) => ({
          head: u.head,
          liability: u.liability,
          paidByIgstItc: u.paidByIgstItc,
          paidByCgstItc: u.paidByCgstItc,
          paidBySgstItc: u.paidBySgstItc,
          netCashPayable: u.totalCashOutflow,
          closingItcBalance: u.closingCreditBalance,
        })),
      },
    ];
  } else if (reportKind === 'credit_note_report') {
    const inwardCdn = all2bItems.filter((i) => isCreditOrDebitNote(getItemDocType(i)));
    const outwardCdn = (reconGstr1?.items || []).filter(
      (i) => i.bucket === 'CREDIT_NOTE' || i.bucket === 'DEBIT_NOTE'
    );
    const inwardVar = round2(
      inwardCdn.reduce((a, i) => a + ((i.booksTotalTax || 0) - (i.portalTotalTax || 0)), 0)
    );
    const outwardVar = round2(outwardCdn.reduce((a, i) => a + (i.taxDiff || 0), 0));

    kpis = [
      { label: 'Inward CN / DN', value: String(inwardCdn.length), hint: 'Purchase / GSTR-2B' },
      { label: 'Inward CDN Variance', value: fmtInr(inwardVar) },
      { label: 'Outward CN / DN', value: String(outwardCdn.length), hint: 'Sales / GSTR-1' },
      { label: 'Outward CDN Variance', value: fmtInr(outwardVar) },
    ];
    executiveNotes = [
      'Inward Credit Notes reduce eligible Input Tax Credit and must be reflected in Table 4(A)(5) / 4(B) of GSTR-3B.',
      'Outward Credit Notes reduce outward tax liability only when properly reported in GSTR-1 Table 9B and accepted by counterparty.',
    ];
    sections = [
      {
        title: 'Inward Credit & Debit Notes (GSTR-2B vs Purchase Register)',
        columns: reconColumns,
        rows: inwardCdn.map(mapReconItemRow),
      },
      {
        title: 'Outward Credit & Debit Notes (GSTR-1 vs Sales Register)',
        columns: [
          { key: 'bucket', label: 'Note Type' },
          { key: 'customer', label: 'Customer' },
          { key: 'invoiceNo', label: 'Note No.' },
          { key: 'outcome', label: 'Status' },
          { key: 'salesTax', label: 'Sales Register Tax', align: 'right', isCurrency: true },
          { key: 'gstr1Tax', label: 'GSTR-1 Tax', align: 'right', isCurrency: true },
          { key: 'taxDiff', label: 'Variance', align: 'right', isCurrency: true },
        ],
        rows: outwardCdn.map((it) => ({
          bucket: it.bucket.replace('_', ' '),
          customer: it.salesRow?.partyName || it.gstr1Row?.partyName || '-',
          invoiceNo: it.salesRow?.documentNumber || it.gstr1Row?.documentNumber || '-',
          outcome: it.outcome.replace(/_/g, ' '),
          salesTax: round2(it.salesTotalTax || 0),
          gstr1Tax: round2(it.gstr1TotalTax || 0),
          taxDiff: round2(it.taxDiff || 0),
        })),
      },
    ];
  } else if (reportKind === 'tax_summary') {
    const outTotal = comp3b.outwardRows.find((r) => r.head === 'Total Outward Tax')?.gstr3b || 0;
    const itcTotal = comp3b.itcRows.find((r) => r.head === 'Total ITC')?.gstr3bNet || 0;
    kpis = [
      { label: 'Total Outward Tax', value: fmtInr(outTotal), hint: 'Table 3.1(a)' },
      { label: 'RCM Cash Liability', value: fmtInr(inputs3b.rcmTax3b), hint: 'Table 3.1(d)' },
      { label: 'Net ITC Utilized', value: fmtInr(comp3b.kpis.totalItcUtilized), hint: 'Rule 88A offset' },
      { label: 'Total Cash Payable', value: fmtInr(comp3b.kpis.totalCashOutflow), hint: 'Incl. interest & late fee' },
      { label: 'Net ITC Available', value: fmtInr(itcTotal), hint: 'Table 4(C)' },
    ];
    executiveNotes = [
      'Tax summary consolidates IGST, CGST, SGST, and Cess positions across outward supply liability, eligible ITC set-off, and Electronic Cash Ledger challan requirements.',
      'Reverse Charge Mechanism (RCM) tax under Section 9(3)/9(4) is discharged strictly via cash ledger per Section 49(4).',
    ];
    sections = [
      {
        title: 'Consolidated Tax-Head Position (Liability, ITC Offset & Cash Outflow)',
        columns: [
          { key: 'head', label: 'Tax Head' },
          { key: 'liability', label: 'Gross Liability', align: 'right', isCurrency: true },
          { key: 'totalItcUsed', label: 'ITC Offset Used', align: 'right', isCurrency: true },
          { key: 'cashTaxPayable', label: 'Cash Tax', align: 'right', isCurrency: true },
          { key: 'interestLateFee', label: 'Interest / Fee', align: 'right', isCurrency: true },
          { key: 'netCashPayable', label: 'Total Cash Outflow', align: 'right', isCurrency: true },
          { key: 'closingItcBalance', label: 'Closing Credit', align: 'right', isCurrency: true },
        ],
        rows: comp3b.utilizationRows.map((u) => ({
          head: u.head,
          liability: u.liability,
          totalItcUsed: u.totalItcUtilized,
          cashTaxPayable: u.cashTaxPayable,
          interestLateFee: u.interestAndLateFee,
          netCashPayable: u.totalCashOutflow,
          closingItcBalance: u.closingCreditBalance,
        })),
      },
    ];
  } else if (reportKind === 'monthly_working_paper') {
    kpis = [
      { label: 'GSTR-1 Tax', value: fmtInr(baselines3b.gstr1.totalTax), hint: baselines3b.gstr1.provenance.toUpperCase() },
      { label: 'GSTR-2B ITC', value: fmtInr(baselines3b.gstr2b.totalTax), hint: baselines3b.gstr2b.provenance.toUpperCase() },
      { label: '3B Cash Payable', value: fmtInr(comp3b.kpis.totalCashOutflow) },
      { label: '2B Exceptions', value: String(partialItems.length + unmatchedItems.length), hint: 'Open items' },
      { label: '3B Alerts', value: String(comp3b.exceptions.length), hint: 'Review before filing' },
    ];
    executiveNotes = [
      `Monthly GST Working Paper for ${clientInfo.legalName} (${clientInfo.gstin}) — Period ${returnPeriod} (FY ${financialYear}).`,
      `Books-to-Return tie-out: Outward Books vs 3B diff = ${fmtInr(comp3b.kpis.booksVsReturnOutwardDiff)}; Purchase Books vs 2B diff = ${fmtInr(round2(baselines3b.purchaseBooks.totalTax - baselines3b.gstr2b.totalTax))}.`,
      `Supplier follow-up pipeline: ${clientCases.length} active cases (${clientCases.filter((c) => c.status === 'reconciled').length} closed).`,
    ];
    sections = [
      {
        title: 'Schedule A — Monthly GST Tie-Out (Books vs GSTR-1 vs GSTR-2B vs GSTR-3B)',
        columns: [
          { key: 'head', label: 'Tax Head' },
          { key: 'salesBooks', label: 'Sales Books', align: 'right', isCurrency: true },
          { key: 'gstr1', label: 'GSTR-1', align: 'right', isCurrency: true },
          { key: 'gstr3b', label: 'GSTR-3B Liability', align: 'right', isCurrency: true },
          { key: 'diff1vs3b', label: '1 minus 3B', align: 'right', isCurrency: true },
          { key: 'gstr3bProv', label: 'Provenance' },
        ],
        rows: comp3b.outwardRows.map((r) => ({
          head: r.head,
          salesBooks: r.salesBooks,
          gstr1: r.gstr1,
          gstr3b: r.gstr3b,
          diff1vs3b: r.diff1vs3b,
          gstr3bProv: r.gstr3bProv.toUpperCase(),
        })),
      },
      {
        title: 'Schedule B — ITC Reconciliation & Statutory Adjustments',
        columns: [
          { key: 'head', label: 'Tax Head' },
          { key: 'purchaseBooks', label: 'Purchase Books', align: 'right', isCurrency: true },
          { key: 'gstr2b', label: 'GSTR-2B', align: 'right', isCurrency: true },
          { key: 'gstr3bGross', label: '3B Gross (4A)', align: 'right', isCurrency: true },
          { key: 'gstr3bReversed', label: 'Reversals (4B)', align: 'right', isCurrency: true },
          { key: 'gstr3bNet', label: 'Net ITC (4C)', align: 'right', isCurrency: true },
        ],
        rows: comp3b.itcRows.map((r) => ({
          head: r.head,
          purchaseBooks: r.purchaseBooks,
          gstr2b: r.gstr2b,
          gstr3bGross: r.gstr3bGross,
          gstr3bReversed: r.gstr3bReversed,
          gstr3bNet: r.gstr3bNet,
        })),
      },
      {
        title: 'Schedule C — Rule 88A Tax Payment Working',
        columns: [
          { key: 'head', label: 'Tax Head' },
          { key: 'liability', label: 'Liability', align: 'right', isCurrency: true },
          { key: 'paidByIgstItc', label: 'IGST Credit', align: 'right', isCurrency: true },
          { key: 'paidByCgstItc', label: 'CGST Credit', align: 'right', isCurrency: true },
          { key: 'paidBySgstItc', label: 'SGST Credit', align: 'right', isCurrency: true },
          { key: 'netCashPayable', label: 'Cash Challan', align: 'right', isCurrency: true },
        ],
        rows: comp3b.utilizationRows.map((u) => ({
          head: u.head,
          liability: u.liability,
          paidByIgstItc: u.paidByIgstItc,
          paidByCgstItc: u.paidByCgstItc,
          paidBySgstItc: u.paidBySgstItc,
          netCashPayable: u.totalCashOutflow,
        })),
      },
      {
        title: 'Schedule D — Audit Review & Filing Exceptions Checklist',
        columns: [
          { key: 'severity', label: 'Severity' },
          { key: 'comparisonPair', label: 'Comparison' },
          { key: 'title', label: 'Observation' },
          { key: 'amountImpact', label: 'Impact', align: 'right', isCurrency: true },
          { key: 'suggestedAction', label: 'Action Required' },
        ],
        rows: comp3b.exceptions.map((e) => ({
          severity: e.severity.toUpperCase(),
          comparisonPair: e.comparisonPair,
          title: e.title,
          amountImpact: e.amountImpact,
          suggestedAction: e.suggestedAction,
        })),
      },
    ];
  } else {
    // management_summary
    const totalSupplierRisk = round2(supplierGroups.reduce((a, g) => a + g.totalItcAtRisk, 0));
    const recoveredViaFollowUp = round2(clientCases.reduce((a, c) => a + (c.recoveredItcAmount || 0), 0));
    const matchRate = recon2b?.summary.totalInvoices
      ? `${Math.round((recon2b.summary.matchedCount / recon2b.summary.totalInvoices) * 100)}%`
      : 'N/A';

    kpis = [
      { label: '2B Match Rate', value: matchRate, hint: `${recon2b?.summary.matchedCount || 0} of ${recon2b?.summary.totalInvoices || 0}` },
      { label: 'Monthly Cash Outflow', value: fmtInr(comp3b.kpis.totalCashPayable), hint: 'Estimated GST challan' },
      { label: 'ITC at Risk (Suppliers)', value: fmtInr(totalSupplierRisk), hint: `${supplierGroups.length} vendors` },
      { label: 'ITC Recovered', value: fmtInr(recoveredViaFollowUp), hint: 'Via supplier follow-up' },
      { label: 'Compliance Exceptions', value: String(comp3b.exceptions.length), hint: 'Pre-filing checks' },
    ];
    executiveNotes = [
      `Executive GST Health Briefing for ${clientInfo.legalName} — Period ${returnPeriod} (FY ${financialYear}).`,
      `Cash Outflow Optimization: Optimal Rule 88A ITC utilization offsets ${fmtInr(comp3b.kpis.totalItcUtilized)} of liability, leaving ${fmtInr(comp3b.kpis.totalCashPayable)} payable in cash.`,
      totalSupplierRisk > 0
        ? `Working Capital Protection: ${fmtInr(totalSupplierRisk)} in Input Tax Credit is currently held up across ${supplierGroups.length} non-compliant/mismatched suppliers. Prioritizing top 5 suppliers recovers the majority of blocked cash flow.`
        : 'All tracked supplier invoices for the current reconciliation run are clean with zero pending vendor ITC risk.',
    ];
    sections = [
      {
        title: 'Top Supplier Working-Capital Risks (ITC Held Up)',
        subtitle: 'Highest-impact suppliers requiring procurement / accounts escalation.',
        columns: [
          { key: 'supplierName', label: 'Supplier Name' },
          { key: 'supplierGstin', label: 'Supplier GSTIN' },
          { key: 'invoiceCount', label: 'Open Invoices', align: 'right' },
          { key: 'totalItcAtRisk', label: 'ITC at Risk', align: 'right', isCurrency: true },
          { key: 'priority', label: 'Escalation Tier' },
        ],
        rows: supplierGroups.slice(0, 10).map((g) => ({
          supplierName: g.supplierName,
          supplierGstin: g.supplierGstin,
          invoiceCount: g.invoiceCount,
          totalItcAtRisk: g.totalItcAtRisk,
          priority: g.priority.toUpperCase(),
        })),
      },
      {
        title: 'Executive Return & Cash Outflow Snapshot',
        columns: [
          { key: 'head', label: 'Tax Head' },
          { key: 'liability', label: 'Gross Tax Liability', align: 'right', isCurrency: true },
          { key: 'itcUsed', label: 'ITC Set-Off', align: 'right', isCurrency: true },
          { key: 'netCashPayable', label: 'Net Cash Outflow', align: 'right', isCurrency: true },
          { key: 'closingItcBalance', label: 'Carry-Forward ITC', align: 'right', isCurrency: true },
        ],
        rows: comp3b.utilizationRows.map((u) => ({
          head: u.head,
          liability: u.liability,
          itcUsed: u.totalItcUtilized,
          netCashPayable: u.totalCashOutflow,
          closingItcBalance: u.closingCreditBalance,
        })),
      },
    ];
  }

  return {
    reportKind,
    reportTitle: catalog.title,
    reportSubtitle: catalog.description,
    financialYear,
    returnPeriod,
    generatedAt: new Date().toISOString().slice(0, 10),
    client: clientInfo,
    branding,
    kpis,
    executiveNotes,
    sections,
  };
}

/**
 * Builds a single-supplier branded mismatch pack payload ready to share with the vendor via PDF or Excel.
 */
export function buildSupplierMismatchPackPayload(params: {
  followUpCase: GstSupplierFollowUpCase;
  client: Client | null;
  branding: GstReportExportPayload['branding'];
}): GstReportExportPayload {
  const { followUpCase, client, branding } = params;
  const openInvoices = followUpCase.invoices.filter((i) => !i.reconciled);
  const remainingRisk = round2(openInvoices.reduce((a, i) => a + (i.itcAtRisk || 0), 0));

  return {
    reportKind: 'supplier_mismatch',
    reportTitle: `Supplier GSTR-2B Mismatch Statement — ${followUpCase.supplierName}`,
    reportSubtitle: `Invoice-level reconciliation exceptions requiring GSTR-1 reporting / amendment for ${followUpCase.clientName} (${followUpCase.clientGstin || 'N/A'}).`,
    financialYear: followUpCase.financialYear,
    returnPeriod: followUpCase.returnPeriod,
    generatedAt: new Date().toISOString().slice(0, 10),
    client: {
      name: client?.name || followUpCase.clientName,
      legalName: client?.legalName || followUpCase.clientName,
      gstin: followUpCase.clientGstin || client?.gstRegistrations?.[0]?.gstin || '',
      pan: client?.pan || '',
      state: client?.state || '',
      address: [client?.address, client?.city].filter(Boolean).join(', '),
      email: client?.primaryEmail || '',
    },
    branding,
    kpis: [
      { label: 'Supplier GSTIN', value: followUpCase.supplierGstin || 'N/A' },
      { label: 'Open Invoices', value: `${openInvoices.length} of ${followUpCase.invoices.length}` },
      { label: 'ITC Pending', value: fmtInr(remainingRisk) },
      { label: 'ITC Recovered', value: fmtInr(followUpCase.recoveredItcAmount || 0) },
    ],
    executiveNotes: [
      `Supplier: ${followUpCase.supplierName} (GSTIN: ${followUpCase.supplierGstin || 'N/A'})`,
      'Kindly report missing invoices or file GSTR-1 amendments in the upcoming return period so Input Tax Credit reflects accurately in our GSTR-2B.',
      'Please share the revised tax invoice / amended GSTR-1 acknowledgment PDF in reply to this communication.',
    ],
    sections: [
      {
        title: 'Invoice-Level Mismatch Schedule',
        subtitle: 'Please verify each invoice below against your GSTR-1 filings.',
        columns: [
          { key: 'invoiceNumber', label: 'Invoice No.' },
          { key: 'invoiceDate', label: 'Date' },
          { key: 'documentType', label: 'Type' },
          { key: 'booksTaxable', label: 'Taxable Value', align: 'right', isCurrency: true },
          { key: 'booksTax', label: 'Books Tax', align: 'right', isCurrency: true },
          { key: 'portalTax', label: 'GSTR-2B Tax', align: 'right', isCurrency: true },
          { key: 'itcAtRisk', label: 'ITC Gap', align: 'right', isCurrency: true },
          { key: 'issueType', label: 'Exception' },
          { key: 'status', label: 'Resolution' },
        ],
        rows: followUpCase.invoices.map((inv) => ({
          invoiceNumber: inv.invoiceNumber,
          invoiceDate: inv.invoiceDate,
          documentType: inv.documentType,
          booksTaxable: inv.booksTaxable,
          booksTax: inv.booksTax,
          portalTax: inv.portalTax,
          itcAtRisk: inv.itcAtRisk,
          issueType: inv.issueType,
          status: inv.reconciled ? `Reconciled (${inv.resolutionAction.replace(/_/g, ' ')})` : 'Pending Supplier Action',
        })),
      },
    ],
  };
}
