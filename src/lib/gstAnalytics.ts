import {
  GST_EXCEPTION_CLASSIFICATION_MAP,
  type GstExceptionClassCode,
  type GstExceptionFollowUp,
  type GstItcAdjustment,
  type GstItcClarification,
  type GstItcLegalStatus,
  type GstItcReviewRecord,
  type GstReconciledItem,
  type GstReconciliationResult,
  type GstReconciliationRun,
} from '../types';

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function inferGstRateSlab(taxable: number, totalTax: number): string {
  const absTaxable = Math.abs(taxable);
  const absTax = Math.abs(totalTax);
  if (absTaxable < 0.01) return '0% / Nil';
  const pct = (absTax / absTaxable) * 100;
  if (pct < 0.5) return '0% / Nil';
  if (Math.abs(pct - 3) <= 0.8) return '3%';
  if (Math.abs(pct - 5) <= 1.2) return '5%';
  if (Math.abs(pct - 12) <= 1.5) return '12%';
  if (Math.abs(pct - 18) <= 1.5) return '18%';
  if (Math.abs(pct - 28) <= 1.8) return '28%';
  return `${round2(pct)}% (Mixed/Other)`;
}

export function extractMonthKey(dateStr: string, fallbackPeriod: string): string {
  const raw = String(dateStr || '').trim();
  const iso = raw.match(/^(\d{4})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const dmy = raw.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2]}`;
  return fallbackPeriod || 'Unknown';
}

export interface ClassifiedInvoiceException {
  id: string;
  itemId: string;
  exceptionCode: GstExceptionClassCode;
  exceptionLabel: string;
  suggestedAction: string;
  severity: 'high' | 'medium' | 'low';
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
  portalIgst: number;
  booksIgst: number;
  portalCgst: number;
  booksCgst: number;
  portalSgst: number;
  booksSgst: number;
  portalCess: number;
  booksCess: number;
  portalTotalTax: number;
  booksTotalTax: number;
  taxDiff: number;
  itcAtRisk: number;
  reasonSummary: string;
}

export interface ExceptionClassificationSummaryRow {
  code: GstExceptionClassCode;
  label: string;
  suggestedAction: string;
  severity: 'high' | 'medium' | 'low';
  count: number;
  portalTaxable: number;
  booksTaxable: number;
  portalItc: number;
  booksItc: number;
  itcAtRisk: number;
}

export interface SupplierExceptionSummaryRow {
  id: string;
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
  primaryExceptionCode: GstExceptionClassCode;
  primarySuggestedAction: string;
}

export interface MonthExceptionSummaryRow {
  monthKey: string;
  exceptionCount: number;
  absentIn2bCount: number;
  absentInBooksCount: number;
  taxDiffCount: number;
  otherCount: number;
  portalItc: number;
  booksItc: number;
  itcAtRisk: number;
}

export interface TaxRateSummaryRow {
  rateSlab: string;
  invoiceCount: number;
  exceptionCount: number;
  portalTaxable: number;
  booksTaxable: number;
  taxableDiff: number;
  portalItc: number;
  booksItc: number;
  itcDiff: number;
}

export interface TaxHeadSummaryRow {
  head: 'IGST' | 'CGST' | 'SGST' | 'Cess' | 'Total ITC';
  portalAmount: number;
  booksAmount: number;
  variance: number;
  mismatchLineCount: number;
  note: string;
}

export function classifyItemExceptions(
  item: GstReconciledItem,
  returnPeriod: string
): ClassifiedInvoiceException[] {
  const codes = new Set<GstExceptionClassCode>();
  const isCreditOrDebitNote =
    item.docTypes.includes('CN') ||
    item.docTypes.includes('DN') ||
    item.relationType === 'CN_ADJ' ||
    item.portalRows.some((r) => r.documentType === 'CN' || r.documentType === 'DN') ||
    item.booksRows.some((r) => r.documentType === 'CN' || r.documentType === 'DN');

  if (item.exceptionCategories.includes('missing_in_2b')) {
    codes.add(isCreditOrDebitNote ? 'credit_note_mismatch' : 'invoice_absent_in_2b');
  }
  if (item.exceptionCategories.includes('missing_in_pr')) {
    codes.add(isCreditOrDebitNote ? 'credit_note_mismatch' : 'invoice_absent_in_books');
  }
  if (item.exceptionCategories.includes('tax_mismatch')) {
    codes.add(isCreditOrDebitNote ? 'credit_note_mismatch' : 'tax_amount_differs');
  }
  if (item.exceptionCategories.includes('gstin_mismatch')) {
    codes.add('gstin_mismatch');
  }
  if (item.exceptionCategories.includes('duplicate_invoice') || item.hasDuplicateWarning) {
    codes.add('duplicate_invoice');
  }
  if (
    isCreditOrDebitNote &&
    (item.outcome !== 'matched' || Math.abs(item.taxDiff) > 0.01) &&
    codes.size === 0
  ) {
    codes.add('credit_note_mismatch');
  }

  // Fallback for partial items that only differed by date/taxable
  if (codes.size === 0 && item.outcome !== 'matched') {
    if (item.portalRows.length === 0) codes.add('invoice_absent_in_2b');
    else if (item.booksRows.length === 0) codes.add('invoice_absent_in_books');
    else codes.add('tax_amount_differs');
  }

  const refDate =
    item.booksRows[0]?.documentDate || item.portalRows[0]?.documentDate || '';
  const monthKey = extractMonthKey(refDate, returnPeriod);
  const taxableRef = Math.abs(item.booksTaxable) > 0.01 ? item.booksTaxable : item.portalTaxable;
  const taxRef = Math.abs(item.booksTotalTax) > 0.01 ? item.booksTotalTax : item.portalTotalTax;
  const taxRateSlab = inferGstRateSlab(taxableRef, taxRef);

  const out: ClassifiedInvoiceException[] = [];
  for (const code of codes) {
    const meta = GST_EXCEPTION_CLASSIFICATION_MAP.find((m) => m.code === code)!;
    let itcAtRisk = 0;
    if (code === 'invoice_absent_in_2b') {
      itcAtRisk = Math.max(0, round2(item.booksTotalTax));
    } else if (code === 'invoice_absent_in_books') {
      itcAtRisk = Math.max(0, round2(item.portalTotalTax));
    } else if (code === 'duplicate_invoice') {
      itcAtRisk = round2(Math.max(Math.abs(item.booksTotalTax), Math.abs(item.portalTotalTax)));
    } else {
      itcAtRisk = round2(Math.max(Math.abs(item.taxDiff), Math.abs(item.booksTotalTax - item.portalTotalTax)));
    }

    out.push({
      id: `${item.id}_${code}`,
      itemId: item.id,
      exceptionCode: code,
      exceptionLabel: meta.label,
      suggestedAction: meta.suggestedAction,
      severity: meta.severity,
      supplierGstin: item.supplierGstin || '—',
      supplierName: item.supplierName || item.supplierGstin || 'Unknown Supplier',
      portalInvoiceNo: item.portalInvoiceLabel,
      booksInvoiceNo: item.booksInvoiceLabel,
      docType: item.docTypes,
      invoiceDate: refDate || '—',
      monthKey,
      taxRateSlab,
      portalTaxable: item.portalTaxable,
      booksTaxable: item.booksTaxable,
      portalIgst: item.portalIgst,
      booksIgst: item.booksIgst,
      portalCgst: item.portalCgst,
      booksCgst: item.booksCgst,
      portalSgst: item.portalSgst,
      booksSgst: item.booksSgst,
      portalCess: item.portalCess,
      booksCess: item.booksCess,
      portalTotalTax: item.portalTotalTax,
      booksTotalTax: item.booksTotalTax,
      taxDiff: item.taxDiff,
      itcAtRisk,
      reasonSummary: item.explanation.headline,
    });
  }
  return out;
}

export function buildExceptionAnalytics(result: GstReconciliationResult) {
  const invoiceExceptions: ClassifiedInvoiceException[] = [];
  for (const item of result.items) {
    invoiceExceptions.push(...classifyItemExceptions(item, result.returnPeriod));
  }

  // 1. Classification Matrix (all 6 categories always present)
  const classificationSummary: ExceptionClassificationSummaryRow[] =
    GST_EXCEPTION_CLASSIFICATION_MAP.map((meta) => {
      const matching = invoiceExceptions.filter((e) => e.exceptionCode === meta.code);
      return {
        code: meta.code,
        label: meta.label,
        suggestedAction: meta.suggestedAction,
        severity: meta.severity,
        count: matching.length,
        portalTaxable: round2(matching.reduce((s, e) => s + e.portalTaxable, 0)),
        booksTaxable: round2(matching.reduce((s, e) => s + e.booksTaxable, 0)),
        portalItc: round2(matching.reduce((s, e) => s + e.portalTotalTax, 0)),
        booksItc: round2(matching.reduce((s, e) => s + e.booksTotalTax, 0)),
        itcAtRisk: round2(matching.reduce((s, e) => s + e.itcAtRisk, 0)),
      };
    });

  // 2. Supplier-wise Exception Report
  const supplierMap = new Map<string, ClassifiedInvoiceException[]>();
  for (const ex of invoiceExceptions) {
    const key = ex.supplierGstin !== '—' ? ex.supplierGstin : ex.supplierName;
    const arr = supplierMap.get(key) || [];
    arr.push(ex);
    supplierMap.set(key, arr);
  }
  const supplierSummary: SupplierExceptionSummaryRow[] = Array.from(supplierMap.entries())
    .map(([key, rows]) => {
      const codeCounts = new Map<GstExceptionClassCode, number>();
      for (const r of rows) {
        codeCounts.set(r.exceptionCode, (codeCounts.get(r.exceptionCode) || 0) + 1);
      }
      const primaryCode = Array.from(codeCounts.entries()).sort((a, b) => b[1] - a[1])[0][0];
      const primaryMeta = GST_EXCEPTION_CLASSIFICATION_MAP.find((m) => m.code === primaryCode)!;
      return {
        id: key,
        supplierGstin: rows[0].supplierGstin,
        supplierName: rows[0].supplierName,
        exceptionCount: rows.length,
        absentIn2bCount: rows.filter((r) => r.exceptionCode === 'invoice_absent_in_2b').length,
        absentInBooksCount: rows.filter((r) => r.exceptionCode === 'invoice_absent_in_books').length,
        taxDiffCount: rows.filter((r) => r.exceptionCode === 'tax_amount_differs').length,
        gstinMismatchCount: rows.filter((r) => r.exceptionCode === 'gstin_mismatch').length,
        duplicateCount: rows.filter((r) => r.exceptionCode === 'duplicate_invoice').length,
        cnMismatchCount: rows.filter((r) => r.exceptionCode === 'credit_note_mismatch').length,
        portalItc: round2(rows.reduce((s, r) => s + r.portalTotalTax, 0)),
        booksItc: round2(rows.reduce((s, r) => s + r.booksTotalTax, 0)),
        itcAtRisk: round2(rows.reduce((s, r) => s + r.itcAtRisk, 0)),
        primaryExceptionCode: primaryCode,
        primarySuggestedAction: primaryMeta.suggestedAction,
      };
    })
    .sort((a, b) => b.itcAtRisk - a.itcAtRisk);

  // 3. Month-wise Exception Report
  const monthMap = new Map<string, ClassifiedInvoiceException[]>();
  for (const ex of invoiceExceptions) {
    const arr = monthMap.get(ex.monthKey) || [];
    arr.push(ex);
    monthMap.set(ex.monthKey, arr);
  }
  const monthSummary: MonthExceptionSummaryRow[] = Array.from(monthMap.entries())
    .map(([monthKey, rows]) => ({
      monthKey,
      exceptionCount: rows.length,
      absentIn2bCount: rows.filter((r) => r.exceptionCode === 'invoice_absent_in_2b').length,
      absentInBooksCount: rows.filter((r) => r.exceptionCode === 'invoice_absent_in_books').length,
      taxDiffCount: rows.filter((r) => r.exceptionCode === 'tax_amount_differs').length,
      otherCount: rows.filter(
        (r) =>
          r.exceptionCode === 'gstin_mismatch' ||
          r.exceptionCode === 'duplicate_invoice' ||
          r.exceptionCode === 'credit_note_mismatch'
      ).length,
      portalItc: round2(rows.reduce((s, r) => s + r.portalTotalTax, 0)),
      booksItc: round2(rows.reduce((s, r) => s + r.booksTotalTax, 0)),
      itcAtRisk: round2(rows.reduce((s, r) => s + r.itcAtRisk, 0)),
    }))
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey));

  // 4. Tax-rate-wise Summary (across ALL reconciled items)
  const rateMap = new Map<
    string,
    {
      invoiceCount: number;
      exceptionCount: number;
      portalTaxable: number;
      booksTaxable: number;
      portalItc: number;
      booksItc: number;
    }
  >();
  for (const item of result.items) {
    const taxableRef = Math.abs(item.booksTaxable) > 0.01 ? item.booksTaxable : item.portalTaxable;
    const taxRef = Math.abs(item.booksTotalTax) > 0.01 ? item.booksTotalTax : item.portalTotalTax;
    const slab = inferGstRateSlab(taxableRef, taxRef);
    const cur = rateMap.get(slab) || {
      invoiceCount: 0,
      exceptionCount: 0,
      portalTaxable: 0,
      booksTaxable: 0,
      portalItc: 0,
      booksItc: 0,
    };
    cur.invoiceCount += 1;
    if (item.outcome !== 'matched' || item.hasDuplicateWarning) cur.exceptionCount += 1;
    cur.portalTaxable = round2(cur.portalTaxable + item.portalTaxable);
    cur.booksTaxable = round2(cur.booksTaxable + item.booksTaxable);
    cur.portalItc = round2(cur.portalItc + item.portalTotalTax);
    cur.booksItc = round2(cur.booksItc + item.booksTotalTax);
    rateMap.set(slab, cur);
  }
  const rateOrder = ['0% / Nil', '3%', '5%', '12%', '18%', '28%'];
  const taxRateSummary: TaxRateSummaryRow[] = Array.from(rateMap.entries())
    .map(([rateSlab, agg]) => ({
      rateSlab,
      invoiceCount: agg.invoiceCount,
      exceptionCount: agg.exceptionCount,
      portalTaxable: agg.portalTaxable,
      booksTaxable: agg.booksTaxable,
      taxableDiff: round2(agg.booksTaxable - agg.portalTaxable),
      portalItc: agg.portalItc,
      booksItc: agg.booksItc,
      itcDiff: round2(agg.booksItc - agg.portalItc),
    }))
    .sort((a, b) => {
      const ia = rateOrder.indexOf(a.rateSlab);
      const ib = rateOrder.indexOf(b.rateSlab);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.rateSlab.localeCompare(b.rateSlab);
    });

  // 5. Tax-head-wise Summary (IGST, CGST, SGST, Cess, Total)
  const tol = result.rulesUsed.taxTolerance;
  const igstPortal = round2(result.items.reduce((s, i) => s + i.portalIgst, 0));
  const igstBooks = round2(result.items.reduce((s, i) => s + i.booksIgst, 0));
  const cgstPortal = round2(result.items.reduce((s, i) => s + i.portalCgst, 0));
  const cgstBooks = round2(result.items.reduce((s, i) => s + i.booksCgst, 0));
  const sgstPortal = round2(result.items.reduce((s, i) => s + i.portalSgst, 0));
  const sgstBooks = round2(result.items.reduce((s, i) => s + i.booksSgst, 0));
  const cessPortal = round2(result.items.reduce((s, i) => s + i.portalCess, 0));
  const cessBooks = round2(result.items.reduce((s, i) => s + i.booksCess, 0));

  const igstDiffCount = result.items.filter((i) => Math.abs(i.booksIgst - i.portalIgst) > tol).length;
  const cgstDiffCount = result.items.filter((i) => Math.abs(i.booksCgst - i.portalCgst) > tol).length;
  const sgstDiffCount = result.items.filter((i) => Math.abs(i.booksSgst - i.portalSgst) > tol).length;
  const cessDiffCount = result.items.filter((i) => Math.abs(i.booksCess - i.portalCess) > tol).length;
  const totalDiffCount = result.items.filter((i) => Math.abs(i.taxDiff) > tol).length;

  const headSwapDetected = result.items.some(
    (i) =>
      (i.portalIgst > 0 && i.booksIgst === 0 && i.booksCgst + i.booksSgst > 0) ||
      (i.booksIgst > 0 && i.portalIgst === 0 && i.portalCgst + i.portalSgst > 0)
  );

  const taxHeadSummary: TaxHeadSummaryRow[] = [
    {
      head: 'IGST',
      portalAmount: igstPortal,
      booksAmount: igstBooks,
      variance: round2(igstBooks - igstPortal),
      mismatchLineCount: igstDiffCount,
      note: headSwapDetected
        ? 'Check for inter-state IGST booked under intra-state CGST/SGST'
        : igstDiffCount > 0
          ? 'Review inter-state invoices with IGST variance'
          : 'Within configured tax tolerance',
    },
    {
      head: 'CGST',
      portalAmount: cgstPortal,
      booksAmount: cgstBooks,
      variance: round2(cgstBooks - cgstPortal),
      mismatchLineCount: cgstDiffCount,
      note: cgstDiffCount > 0 ? 'Verify intra-state CGST rate & supplier filing' : 'Within configured tax tolerance',
    },
    {
      head: 'SGST',
      portalAmount: sgstPortal,
      booksAmount: sgstBooks,
      variance: round2(sgstBooks - sgstPortal),
      mismatchLineCount: sgstDiffCount,
      note: sgstDiffCount > 0 ? 'Verify SGST / UTGST split matches CGST' : 'Within configured tax tolerance',
    },
    {
      head: 'Cess',
      portalAmount: cessPortal,
      booksAmount: cessBooks,
      variance: round2(cessBooks - cessPortal),
      mismatchLineCount: cessDiffCount,
      note: cessDiffCount > 0 ? 'Review GST Compensation Cess lines' : 'No Cess discrepancies',
    },
    {
      head: 'Total ITC',
      portalAmount: round2(igstPortal + cgstPortal + sgstPortal + cessPortal),
      booksAmount: round2(igstBooks + cgstBooks + sgstBooks + cessBooks),
      variance: round2(
        igstBooks + cgstBooks + sgstBooks + cessBooks - (igstPortal + cgstPortal + sgstPortal + cessPortal)
      ),
      mismatchLineCount: totalDiffCount,
      note: 'Combined GSTR-2B vs Purchase Register tax impact',
    },
  ];

  return {
    invoiceExceptions,
    classificationSummary,
    supplierSummary,
    monthSummary,
    taxRateSummary,
    taxHeadSummary,
    totalItcAtRisk: round2(invoiceExceptions.reduce((s, e) => s + e.itcAtRisk, 0)),
  };
}

// ============================================================================
// B6: ITC TRACKING & LEGAL ELIGIBILITY ANALYTICS
// ============================================================================

const BLOCKED_17_5_KEYWORDS = [
  'cater',
  'food',
  'restaurant',
  'hotel',
  'club',
  'fitness',
  'gym',
  'motor',
  'car ',
  'automobile',
  'insurance',
  'travel',
  'holiday',
  'gift',
  'personal',
  'salon',
  'beauty',
  'construction',
  'civil work',
];

const BLOCKED_HSN_PREFIXES = ['9963', '9971', '8703', '9997', '9954'];

export interface ItcCategorizedRow {
  id: string;
  itemKey: string;
  supplierGstin: string;
  supplierName: string;
  portalInvoiceNo: string;
  booksInvoiceNo: string;
  invoiceDate: string;
  monthKey: string;
  hsnCode: string;
  dataMatchStatus: 'Matched' | 'Partial match' | 'Unmatched';
  portalItc: number;
  booksItc: number;
  itcDifference: number;
  portalIgst: number;
  portalCgst: number;
  portalSgst: number;
  portalCess: number;
  autoFlagReason: string;
  legalStatus: GstItcLegalStatus;
  statutoryBasis: string;
  reviewerNote: string;
  savedReviewId?: string;
}

export interface SupplierItcSummaryRow {
  id: string;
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
}

export interface MonthlyItcMovementRow {
  period: string;
  portalItc: number;
  booksItc: number;
  reversals: number;
  reclaims: number;
  blockedOrDeferred: number;
  netClaimableItc: number;
  variance: number;
  source: 'active_reconciliation' | 'saved_history' | 'baseline_projection';
}

export function buildItcAnalytics(params: {
  result: GstReconciliationResult;
  savedReviews: GstItcReviewRecord[];
  adjustments: GstItcAdjustment[];
  clarifications: GstItcClarification[];
  historicalRuns: GstReconciliationRun[];
}) {
  const { result, savedReviews, adjustments, clarifications, historicalRuns } = params;

  const reviewByItemKey = new Map<string, GstItcReviewRecord>();
  for (const rev of savedReviews) {
    if (rev.reviewKind === 'invoice_eligibility') {
      reviewByItemKey.set(rev.itemKey, rev);
    }
  }

  const categorizedRows: ItcCategorizedRow[] = result.items.map((item) => {
    const primaryInv =
      item.booksInvoiceLabel !== '—' ? item.booksInvoiceLabel : item.portalInvoiceLabel;
    const itemKey = `${item.supplierGstin || 'NA'}::${primaryInv}`.slice(0, 120);
    const saved = reviewByItemKey.get(itemKey);

    const hsn =
      item.booksRows[0]?.hsnCode || item.portalRows[0]?.hsnCode || '';
    const refDate =
      item.booksRows[0]?.documentDate || item.portalRows[0]?.documentDate || '';
    const monthKey = extractMonthKey(refDate, result.returnPeriod);
    const dataMatchStatus: ItcCategorizedRow['dataMatchStatus'] =
      item.outcome === 'matched'
        ? 'Matched'
        : item.outcome === 'partial'
          ? 'Partial match'
          : 'Unmatched';

    // Automatic risk/ineligibility heuristics (NEVER auto-approving legal entitlement!)
    const portalFlaggedNo = item.portalRows.some(
      (r) => String(r.itcEligible || '').trim().toUpperCase().startsWith('N')
    );
    const lowerName = `${item.supplierName} ${item.explanation.headline}`.toLowerCase();
    const keywordHit = BLOCKED_17_5_KEYWORDS.find((kw) => lowerName.includes(kw));
    const hsnHit = BLOCKED_HSN_PREFIXES.find((p) => hsn.startsWith(p));

    let autoFlagReason = '';
    let defaultLegalStatus: GstItcLegalStatus = 'pending_legal_review';
    let defaultBasis = 'Data matched — requires CA Sec 16(2) & 17(5) sign-off';

    if (portalFlaggedNo) {
      autoFlagReason = 'Marked ITC Ineligible in GSTR-2B source data';
      defaultLegalStatus = 'potentially_ineligible';
      defaultBasis = 'GSTR-2B ITC Availability = No (Review Sec 17(5) / POS)';
    } else if (keywordHit || hsnHit) {
      autoFlagReason = keywordHit
        ? `Potential Section 17(5) blocked category keyword ("${keywordHit.trim()}")`
        : `HSN/SAC ${hsn} requires Section 17(5) blocked-credit screening`;
      defaultLegalStatus = 'potentially_ineligible';
      defaultBasis = 'Section 17(5) screening flagged — verify business exemption';
    } else if (item.portalRows.length === 0) {
      autoFlagReason = 'Absent in GSTR-2B (Rule 36(4) / Sec 16(2)(aa) restriction)';
      defaultLegalStatus = 'deferred_rule_36_4';
      defaultBasis = 'Deferred until supplier files GSTR-1 / appears in GSTR-2B';
    } else if (item.booksRows.length === 0) {
      autoFlagReason = 'Present in GSTR-2B but unbooked in Purchase Register';
      defaultLegalStatus = 'pending_clarification';
      defaultBasis = 'Verify physical receipt of goods/services u/s 16(2)(b)';
    } else if (item.hasDuplicateWarning) {
      autoFlagReason = 'Duplicate invoice warning — prevent double ITC availment';
      defaultLegalStatus = 'potentially_ineligible';
      defaultBasis = 'Investigate duplicate entry before claiming ITC';
    } else if (item.outcome === 'partial') {
      autoFlagReason = 'Partial data match — verify exact eligible tax quantum';
      defaultLegalStatus = 'pending_clarification';
      defaultBasis = 'Resolve tax/GSTIN/date variance before GSTR-3B claim';
    }

    const legalStatus = saved ? saved.legalStatus : defaultLegalStatus;
    const statutoryBasis = saved?.statutoryBasis || defaultBasis;

    return {
      id: item.id,
      itemKey,
      supplierGstin: item.supplierGstin || '—',
      supplierName: item.supplierName || item.supplierGstin || 'Unknown Supplier',
      portalInvoiceNo: item.portalInvoiceLabel,
      booksInvoiceNo: item.booksInvoiceLabel,
      invoiceDate: refDate || '—',
      monthKey,
      hsnCode: hsn || '—',
      dataMatchStatus,
      portalItc: item.portalTotalTax,
      booksItc: item.booksTotalTax,
      itcDifference: item.taxDiff,
      portalIgst: item.portalIgst,
      portalCgst: item.portalCgst,
      portalSgst: item.portalSgst,
      portalCess: item.portalCess,
      autoFlagReason,
      legalStatus,
      statutoryBasis,
      reviewerNote: saved?.reviewerNote || '',
      savedReviewId: saved?.id,
    };
  });

  // Core Totals
  const portalItcTotal = round2(result.summary.portalItcTotal);
  const booksItcTotal = round2(result.summary.booksItcTotal);
  const grossDifference = round2(booksItcTotal - portalItcTotal);

  const verifiedEligibleItc = round2(
    categorizedRows
      .filter((r) => r.legalStatus === 'verified_eligible')
      .reduce((s, r) => s + Math.min(Math.max(0, r.portalItc), Math.max(0, r.booksItc) || Math.max(0, r.portalItc)), 0)
  );
  const pendingLegalReviewItc = round2(
    categorizedRows
      .filter((r) => r.legalStatus === 'pending_legal_review')
      .reduce((s, r) => s + Math.max(0, r.portalItc), 0)
  );
  const potentiallyIneligibleItc = round2(
    categorizedRows
      .filter((r) => r.legalStatus === 'potentially_ineligible' || r.legalStatus === 'pending_clarification')
      .reduce((s, r) => s + Math.max(Math.abs(r.booksItc), Math.abs(r.portalItc)), 0)
  );
  const blocked17_5Itc = round2(
    categorizedRows
      .filter((r) => r.legalStatus === 'blocked_17_5')
      .reduce((s, r) => s + Math.max(Math.abs(r.booksItc), Math.abs(r.portalItc)), 0)
  );
  const deferredRule36_4Itc = round2(
    categorizedRows
      .filter((r) => r.legalStatus === 'deferred_rule_36_4')
      .reduce((s, r) => s + Math.max(0, r.booksItc), 0)
  );

  // Checklist identified blocked credit (additional items identified in Sec 17(5) checklist)
  const checklistBlockedItc = round2(
    savedReviews
      .filter((r) => r.reviewKind === 'blocked_checklist' && r.checklistStatus === 'blocked_credit_identified')
      .reduce((s, r) => s + (r.blockedAmount || 0), 0)
  );

  // Reversals & Reclaims for current period and overall
  const totalReversals = round2(
    adjustments
      .filter((a) => a.entryKind === 'reversal')
      .reduce((s, a) => s + (a.totalAmount || 0), 0)
  );
  const totalReclaims = round2(
    adjustments
      .filter((a) => a.entryKind === 'reclaim')
      .reduce((s, a) => s + (a.totalAmount || 0), 0)
  );

  const openClarificationsItc = round2(
    clarifications
      .filter((c) => c.status === 'open' || c.status === 'awaiting_client')
      .reduce((s, c) => s + (c.itcOnHold || 0), 0)
  );

  // Net Claimable Bridge (Books -> GSTR-3B Table 4)
  const totalBlockedAndReversals = round2(blocked17_5Itc + checklistBlockedItc + totalReversals);
  const netClaimableEstimate = round2(
    Math.max(0, portalItcTotal - blocked17_5Itc - checklistBlockedItc - totalReversals + totalReclaims)
  );

  // Supplier-wise ITC Summary
  const supMap = new Map<string, ItcCategorizedRow[]>();
  for (const row of categorizedRows) {
    const key = row.supplierGstin !== '—' ? row.supplierGstin : row.supplierName;
    const arr = supMap.get(key) || [];
    arr.push(row);
    supMap.set(key, arr);
  }
  const supplierItcSummary: SupplierItcSummaryRow[] = Array.from(supMap.entries())
    .map(([key, rows]) => {
      const openClars = clarifications.filter(
        (c) =>
          (c.status === 'open' || c.status === 'awaiting_client') &&
          ((c.supplierGstin && c.supplierGstin === rows[0].supplierGstin) ||
            c.supplierName === rows[0].supplierName)
      ).length;
      return {
        id: key,
        supplierGstin: rows[0].supplierGstin,
        supplierName: rows[0].supplierName,
        invoiceCount: rows.length,
        portalItc: round2(rows.reduce((s, r) => s + r.portalItc, 0)),
        booksItc: round2(rows.reduce((s, r) => s + r.booksItc, 0)),
        itcDifference: round2(rows.reduce((s, r) => s + r.itcDifference, 0)),
        verifiedEligibleItc: round2(
          rows
            .filter((r) => r.legalStatus === 'verified_eligible')
            .reduce((s, r) => s + Math.max(0, r.portalItc), 0)
        ),
        pendingReviewItc: round2(
          rows
            .filter((r) => r.legalStatus === 'pending_legal_review')
            .reduce((s, r) => s + Math.max(0, r.portalItc), 0)
        ),
        potentiallyIneligibleItc: round2(
          rows
            .filter(
              (r) =>
                r.legalStatus === 'potentially_ineligible' ||
                r.legalStatus === 'deferred_rule_36_4' ||
                r.legalStatus === 'pending_clarification'
            )
            .reduce((s, r) => s + Math.max(Math.abs(r.booksItc), Math.abs(r.portalItc)), 0)
        ),
        blockedItc: round2(
          rows
            .filter((r) => r.legalStatus === 'blocked_17_5')
            .reduce((s, r) => s + Math.max(Math.abs(r.booksItc), Math.abs(r.portalItc)), 0)
        ),
        openClarificationsCount: openClars,
      };
    })
    .sort((a, b) => Math.max(b.portalItc, b.booksItc) - Math.max(a.portalItc, a.booksItc));

  // Month-wise ITC Movement & Trend Analysis
  const periodMap = new Map<string, MonthlyItcMovementRow>();

  // 1) Include historical saved runs
  for (const run of historicalRuns) {
    if (!run.returnPeriod) continue;
    const revForPeriod = round2(
      adjustments
        .filter((a) => a.returnPeriod === run.returnPeriod && a.entryKind === 'reversal')
        .reduce((s, a) => s + a.totalAmount, 0)
    );
    const recForPeriod = round2(
      adjustments
        .filter((a) => a.returnPeriod === run.returnPeriod && a.entryKind === 'reclaim')
        .reduce((s, a) => s + a.totalAmount, 0)
    );
    // Estimate portal & books from taxableVariance/itcVariance if run didn't store raw totals
    const estPortal = Math.max(0, round2(Math.abs(run.taxableVariance) * 0.18 + Math.max(0, run.matchedCount * 4200)));
    const estBooks = round2(estPortal + run.itcVariance);
    periodMap.set(run.returnPeriod, {
      period: run.returnPeriod,
      portalItc: estPortal,
      booksItc: estBooks,
      reversals: revForPeriod,
      reclaims: recForPeriod,
      blockedOrDeferred: Math.max(0, round2(estBooks - estPortal)),
      netClaimableItc: Math.max(0, round2(estPortal - revForPeriod + recForPeriod)),
      variance: round2(run.itcVariance),
      source: 'saved_history',
    });
  }

  // 2) Include invoice-month breakdown from active reconciliation result
  const activeMonthBuckets = new Map<string, ItcCategorizedRow[]>();
  for (const row of categorizedRows) {
    const arr = activeMonthBuckets.get(row.monthKey) || [];
    arr.push(row);
    activeMonthBuckets.set(row.monthKey, arr);
  }
  for (const [mKey, rows] of activeMonthBuckets.entries()) {
    const pItc = round2(rows.reduce((s, r) => s + r.portalItc, 0));
    const bItc = round2(rows.reduce((s, r) => s + r.booksItc, 0));
    const revAmt = round2(
      adjustments
        .filter((a) => a.returnPeriod === mKey && a.entryKind === 'reversal')
        .reduce((s, a) => s + a.totalAmount, 0)
    );
    const recAmt = round2(
      adjustments
        .filter((a) => a.returnPeriod === mKey && a.entryKind === 'reclaim')
        .reduce((s, a) => s + a.totalAmount, 0)
    );
    const blockedDef = round2(
      rows
        .filter((r) => r.legalStatus === 'blocked_17_5' || r.legalStatus === 'deferred_rule_36_4')
        .reduce((s, r) => s + Math.max(0, r.booksItc), 0)
    );
    periodMap.set(mKey, {
      period: mKey,
      portalItc: pItc,
      booksItc: bItc,
      reversals: revAmt,
      reclaims: recAmt,
      blockedOrDeferred: blockedDef,
      netClaimableItc: Math.max(0, round2(pItc - revAmt + recAmt - (mKey === result.returnPeriod ? blocked17_5Itc + checklistBlockedItc : 0))),
      variance: round2(bItc - pItc),
      source: 'active_reconciliation',
    });
  }

  // Ensure the active returnPeriod itself is always plotted cleanly
  if (!periodMap.has(result.returnPeriod)) {
    periodMap.set(result.returnPeriod, {
      period: result.returnPeriod,
      portalItc: portalItcTotal,
      booksItc: booksItcTotal,
      reversals: totalReversals,
      reclaims: totalReclaims,
      blockedOrDeferred: round2(blocked17_5Itc + deferredRule36_4Itc + checklistBlockedItc),
      netClaimableItc: netClaimableEstimate,
      variance: grossDifference,
      source: 'active_reconciliation',
    });
  }

  const monthlyMovement = Array.from(periodMap.values()).sort((a, b) =>
    a.period.localeCompare(b.period)
  );

  return {
    categorizedRows,
    supplierItcSummary,
    monthlyMovement,
    totals: {
      portalItcTotal,
      booksItcTotal,
      grossDifference,
      verifiedEligibleItc,
      pendingLegalReviewItc,
      potentiallyIneligibleItc,
      blocked17_5Itc,
      checklistBlockedItc,
      deferredRule36_4Itc,
      totalReversals,
      totalReclaims,
      totalBlockedAndReversals,
      openClarificationsItc,
      netClaimableEstimate,
    },
  };
}
