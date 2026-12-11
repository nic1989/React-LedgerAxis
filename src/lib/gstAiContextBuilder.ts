import type {
  Client,
  FirmSettings,
  GstAiContextInvoice,
  GstAiContextSnapshot,
  GstItcAdjustment,
  GstItcClarification,
  GstItcReviewRecord,
  Gstr1ReconciliationResult,
  Gstr3bSnapshotRecord,
  GstReconciliationResult,
  GstReconciliationRun,
  GstReportBrandingProfile,
  GstSupplierFollowUpCase,
} from '../types';
import { extractSupplierGroupsFromRecon } from './gstReportBuilder';

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export function buildGstAiContextSnapshot(params: {
  client: Client | null;
  selectedFy: string;
  firmSettings: FirmSettings | null;
  reportProfile: GstReportBrandingProfile | null;
  recon2b: GstReconciliationResult | null;
  reconGstr1: Gstr1ReconciliationResult | null;
  gstReconciliations: GstReconciliationRun[];
  gst3bSnapshots: Gstr3bSnapshotRecord[];
  gstItcAdjustments: GstItcAdjustment[];
  gstItcReviews: GstItcReviewRecord[];
  gstItcClarifications: GstItcClarification[];
  supplierCases: GstSupplierFollowUpCase[];
  focusedInvoiceId?: string;
  focusedSupplierName?: string;
  taxComparisonPair?: {
    labelA: string;
    amountA: number;
    labelB: string;
    amountB: number;
    taxableBase?: number;
  } | null;
}): GstAiContextSnapshot {
  const {
    client,
    selectedFy,
    firmSettings,
    reportProfile,
    recon2b,
    reconGstr1,
    gstReconciliations,
    gst3bSnapshots,
    gstItcAdjustments,
    gstItcReviews,
    gstItcClarifications,
    supplierCases,
    focusedInvoiceId,
    focusedSupplierName,
    taxComparisonPair,
  } = params;

  const clientCases = supplierCases.filter((c) => !client || c.clientId === client.id);
  const caseByGstin = new Map<string, GstSupplierFollowUpCase>();
  for (const c of clientCases) {
    caseByGstin.set((c.supplierGstin || c.supplierName).toUpperCase(), c);
  }

  const extractedSuppliers = extractSupplierGroupsFromRecon(recon2b);
  const supplierSummariesMap = new Map<
    string,
    GstAiContextSnapshot['supplierSummaries'][number]
  >();

  for (const g of extractedSuppliers) {
    const key = (g.supplierGstin || g.supplierName).toUpperCase();
    const linked = caseByGstin.get(key);
    supplierSummariesMap.set(key, {
      supplierGstin: g.supplierGstin,
      supplierName: g.supplierName,
      invoiceCount: g.invoiceCount,
      missingIn2bCount: g.missingIn2bCount,
      mismatchCount: g.mismatchCount,
      totalTaxableAmount: g.totalTaxableAmount,
      totalItcAtRisk: g.totalItcAtRisk,
      priority: g.priority,
      followUpStatus: linked ? linked.status : 'not_initiated',
      supplierEmail: linked?.supplierEmail || '',
    });
  }

  for (const c of clientCases) {
    const key = (c.supplierGstin || c.supplierName).toUpperCase();
    if (!supplierSummariesMap.has(key)) {
      supplierSummariesMap.set(key, {
        supplierGstin: c.supplierGstin,
        supplierName: c.supplierName,
        invoiceCount: Math.max(0, c.invoiceCount - c.reconciledInvoiceCount),
        missingIn2bCount: c.invoices.filter((i) => !i.reconciled && i.issueType.toLowerCase().includes('2b')).length,
        mismatchCount: c.invoices.filter((i) => !i.reconciled && !i.issueType.toLowerCase().includes('2b')).length,
        totalTaxableAmount: c.totalTaxableAmount,
        totalItcAtRisk: c.totalItcAtRisk,
        priority: c.priority,
        followUpStatus: c.status,
        supplierEmail: c.supplierEmail || '',
      });
    }
  }

  const supplierSummaries = Array.from(supplierSummariesMap.values())
    .sort((a, b) => b.totalItcAtRisk - a.totalItcAtRisk)
    .slice(0, 60);

  // Prioritize unmatched & partial items first, then matched items (capped at 120)
  const rawItems = recon2b?.items || [];
  const orderedItems = [
    ...rawItems.filter((i) => i.outcome === 'unmatched'),
    ...rawItems.filter((i) => i.outcome === 'partial'),
    ...rawItems.filter((i) => i.outcome === 'matched'),
  ].slice(0, 120);

  const invoices: GstAiContextInvoice[] = orderedItems.map((it) => ({
    id: it.id,
    outcome: it.outcome,
    relationType: it.relationType,
    supplierGstin: it.supplierGstin,
    supplierName: it.supplierName,
    booksInvoiceNo: it.booksInvoiceLabel || it.booksRows?.[0]?.documentNumber || '-',
    portalInvoiceNo: it.portalInvoiceLabel || it.portalRows?.[0]?.documentNumber || '-',
    booksDate: it.booksRows?.[0]?.documentDate || '-',
    portalDate: it.portalRows?.[0]?.documentDate || '-',
    docTypes: it.docTypes || 'INV',
    booksTaxable: round2(it.booksTaxable),
    portalTaxable: round2(it.portalTaxable),
    taxableDiff: round2(it.taxableDiff),
    booksIgst: round2(it.booksIgst),
    portalIgst: round2(it.portalIgst),
    booksCgst: round2(it.booksCgst),
    portalCgst: round2(it.portalCgst),
    booksSgst: round2(it.booksSgst),
    portalSgst: round2(it.portalSgst),
    booksCess: round2(it.booksCess),
    portalCess: round2(it.portalCess),
    booksTotalTax: round2(it.booksTotalTax),
    portalTotalTax: round2(it.portalTotalTax),
    taxDiff: round2(it.taxDiff),
    dateDiffDays: it.dateDiffDays,
    exceptionCategories: it.exceptionCategories || [],
    hasDuplicateWarning: Boolean(it.hasDuplicateWarning),
    matchStrategy: it.explanation?.strategyLabel || it.explanation?.strategy || 'unmatched',
    matchHeadline: it.explanation?.headline || '',
    toleratedDifferences: it.explanation?.toleratedDifferences || [],
    fieldComparisons: (it.explanation?.matchedFields || []).map((fc) => ({
      field: fc.field,
      portalValue: fc.portalValue,
      booksValue: fc.booksValue,
      status: fc.status,
      deltaLabel: fc.deltaLabel,
      reason: fc.reason,
    })),
  }));

  const clientSnapshots = gst3bSnapshots
    .filter((s) => !client || s.clientId === client.id)
    .sort((a, b) => b.returnPeriod.localeCompare(a.returnPeriod))
    .slice(0, 12)
    .map((s) => {
      const outwardTax3b = round2(
        (s.outwardIgst3b || 0) +
          (s.outwardCgst3b || 0) +
          (s.outwardSgst3b || 0) +
          (s.outwardCess3b || 0)
      );
      const grossItc =
        (s.itcGrossIgst3b || 0) +
        (s.itcGrossCgst3b || 0) +
        (s.itcGrossSgst3b || 0) +
        (s.itcGrossCess3b || 0);
      const revItc =
        (s.itcReversedIgst3b || 0) +
        (s.itcReversedCgst3b || 0) +
        (s.itcReversedSgst3b || 0) +
        (s.itcReversedCess3b || 0);
      return {
        returnPeriod: s.returnPeriod,
        status: s.status,
        outwardTax3b,
        gstr1TotalTax: round2(s.gstr1TotalTax || 0),
        salesBooksTotalTax: round2(s.salesBooksTotalTax || 0),
        netItc3b: round2(Math.max(0, grossItc - revItc)),
        gstr2bTotalItc: round2(s.gstr2bTotalItc || 0),
        purchaseBooksTotalItc: round2(s.purchaseBooksTotalItc || 0),
        rcmTax3b: round2(s.rcmTax3b || 0),
        interestAndLateFee: round2((s.interestPaid || 0) + (s.lateFeePaid || 0)),
      };
    });

  const savedReconHistory = gstReconciliations
    .filter((r) => !client || r.clientId === client.id)
    .sort((a, b) => b.returnPeriod.localeCompare(a.returnPeriod))
    .slice(0, 16)
    .map((r) => ({
      returnPeriod: r.returnPeriod,
      reconciliationType: r.reconciliationType,
      matchedCount: r.matchedCount,
      mismatchedCount: r.mismatchedCount,
      missingInPortalCount: r.missingInPortalCount,
      missingInBooksCount: r.missingInBooksCount,
      itcVariance: round2(r.itcVariance),
      status: r.status,
    }));

  const pendingAdj = gstItcAdjustments.filter(
    (a) => (!client || a.clientId === client.id) && a.status === 'draft'
  );
  const blockedReviews = gstItcReviews.filter(
    (r) =>
      (!client || r.clientId === client.id) &&
      (r.legalStatus === 'blocked_17_5' ||
        r.legalStatus === 'potentially_ineligible' ||
        r.checklistStatus === 'blocked_credit_identified')
  );
  const openClarifications = gstItcClarifications.filter(
    (c) =>
      (!client || c.clientId === client.id) &&
      (c.status === 'open' || c.status === 'awaiting_client')
  );

  return {
    client: {
      id: client?.id || '',
      name: client?.name || 'Sample GST Client',
      legalName: client?.legalName || client?.name || 'Sample GST Client Pvt Ltd',
      gstin: client?.gstRegistrations?.[0]?.gstin || recon2b?.gstin || '',
      state: client?.state || '',
      financialYear: selectedFy,
      returnPeriod: recon2b?.returnPeriod || clientSnapshots[0]?.returnPeriod || '2026-04',
    },
    firm: {
      firmName: reportProfile?.firmName || firmSettings?.firmName || 'LedgerAxis Chartered Accountants',
      signatoryName: reportProfile?.signatoryName || 'Chartered Accountant',
      firmEmail: reportProfile?.firmEmail || firmSettings?.firmEmail || '',
      firmPhone: reportProfile?.firmPhone || firmSettings?.firmPhone || '',
    },
    recon2bSummary: {
      hasLiveRun: Boolean(recon2b),
      returnPeriod: recon2b?.returnPeriod || '',
      totalInvoices: recon2b?.summary.totalInvoices || 0,
      matchedCount: recon2b?.summary.matchedCount || 0,
      partialCount: recon2b?.summary.partialCount || 0,
      unmatchedCount: recon2b?.summary.unmatchedCount || 0,
      booksTaxableTotal: round2(recon2b?.summary.booksTaxableTotal || 0),
      portalTaxableTotal: round2(recon2b?.summary.portalTaxableTotal || 0),
      booksItcTotal: round2(recon2b?.summary.booksItcTotal || 0),
      portalItcTotal: round2(recon2b?.summary.portalItcTotal || 0),
      itcVariance: round2(recon2b?.summary.itcVariance || 0),
      exceptionCounts: (recon2b?.summary.exceptionCounts || {}) as Record<string, number>,
    },
    invoices,
    supplierSummaries,
    gstr1Summary: {
      hasLiveRun: Boolean(reconGstr1),
      returnPeriod: reconGstr1?.returnPeriod || '',
      totalRecords: reconGstr1?.summary.totalRecords || 0,
      matchedCount: reconGstr1?.summary.matchedCount || 0,
      unmatchedCount: reconGstr1?.summary.unmatchedCount || 0,
      salesTotalTax: round2(reconGstr1?.summary.salesTotalTax || 0),
      gstr1TotalTax: round2(reconGstr1?.summary.gstr1TotalTax || 0),
      taxVariance: round2(reconGstr1?.summary.taxVariance || 0),
    },
    monthlySnapshots: clientSnapshots,
    savedReconHistory,
    itcHighlights: {
      pendingAdjustmentsCount: pendingAdj.length,
      pendingAdjustmentsAmount: round2(pendingAdj.reduce((s, a) => s + (a.totalAmount || 0), 0)),
      blockedReviewsCount: blockedReviews.length,
      blockedReviewsAmount: round2(blockedReviews.reduce((s, r) => s + (r.blockedAmount || 0), 0)),
      openClarificationsCount: openClarifications.length,
      openClarificationsAmount: round2(openClarifications.reduce((s, c) => s + (c.itcOnHold || 0), 0)),
    },
    focusedInvoiceId,
    focusedSupplierName,
    taxComparisonPair: taxComparisonPair || null,
  };
}
