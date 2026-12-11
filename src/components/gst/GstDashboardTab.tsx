import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Download,
  FileBarChart2,
  Play,
  RefreshCw,
  UploadCloud,
} from 'lucide-react';
import {
  FINANCIAL_YEARS,
  type Client,
  type GstExceptionFollowUp,
  type GstImportBatch,
  type GstItcAdjustment,
  type GstItcClarification,
  type GstItcReviewRecord,
  type Gstr1ReconciliationResult,
  type Gstr3bSnapshotRecord,
  type GstReconciliationResult,
  type GstReconciliationRun,
  type GstSupplierFollowUpCase,
} from '../../types';
import { extractSupplierGroupsFromRecon, fmtInr } from '../../lib/gstReportBuilder';

export type GstDashboardTargetTab =
  | 'reconcile'
  | 'exceptions'
  | 'itc'
  | 'gstr1'
  | 'gstr3b'
  | 'reports'
  | 'followup'
  | 'import'
  | 'profiles';

type RecommendedActionKey =
  | 'unmatched_invoices'
  | 'supplier_followups'
  | 'tax_differences'
  | 'itc_adjustments';

interface GstDashboardTabProps {
  clients: Client[];
  selectedClientId: string;
  onSelectClientId: (clientId: string) => void;
  selectedFy: string;
  onSelectFy: (fy: string) => void;
  recon2b: GstReconciliationResult | null;
  reconGstr1: Gstr1ReconciliationResult | null;
  gstBatches: GstImportBatch[];
  gstReconciliations: GstReconciliationRun[];
  gstExceptionFollowUps: GstExceptionFollowUp[];
  gstItcAdjustments: GstItcAdjustment[];
  gstItcReviews: GstItcReviewRecord[];
  gstItcClarifications: GstItcClarification[];
  gst3bSnapshots: Gstr3bSnapshotRecord[];
  gstSupplierFollowUps: GstSupplierFollowUpCase[];
  runningQuickRecon: boolean;
  onRunQuickReconciliation: (forceSample: boolean) => Promise<void>;
  onNavigateTab: (tab: GstDashboardTargetTab) => void;
}

const MONTH_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '2026-04', label: 'April 2026' },
  { value: '2026-03', label: 'March 2026' },
  { value: '2026-02', label: 'February 2026' },
  { value: '2026-01', label: 'January 2026' },
  { value: '2025-12', label: 'December 2025' },
  { value: '2025-11', label: 'November 2025' },
  { value: '2025-10', label: 'October 2025' },
];

function formatPeriodLabel(period: string): string {
  const found = MONTH_OPTIONS.find((m) => m.value === period);
  if (found) return found.label;
  const match = String(period || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return period || 'March 2026';
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const monthNames = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  return `${monthNames[monthIdx] || 'March'} ${year}`;
}

function formatCompactINR(amount: number): string {
  const val = Number(amount || 0);
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 10000000) {
    return `${sign}₹${(abs / 10000000).toFixed(2).replace(/\.00$/, '')}Cr`;
  }
  if (abs >= 100000) {
    return `${sign}₹${(abs / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  }
  if (abs >= 1000) {
    return `${sign}₹${(abs / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const GstDashboardTab: React.FC<GstDashboardTabProps> = ({
  clients,
  selectedClientId,
  onSelectClientId,
  selectedFy,
  onSelectFy,
  recon2b,
  reconGstr1,
  gstBatches,
  gstReconciliations,
  gstExceptionFollowUps,
  gstItcAdjustments,
  gstItcReviews,
  gstItcClarifications,
  gst3bSnapshots,
  gstSupplierFollowUps,
  runningQuickRecon,
  onRunQuickReconciliation,
  onNavigateTab,
}) => {
  const [selectedPeriod, setSelectedPeriod] = useState<string>(
    recon2b?.returnPeriod || '2026-03'
  );
  const [activeAction, setActiveAction] = useState<RecommendedActionKey>('unmatched_invoices');

  const activeClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || clients[0] || null,
    [clients, selectedClientId]
  );

  const clientGstin = activeClient?.gstRegistrations?.[0]?.gstin || '';

  // Client-scoped persisted datasets
  const clientBatches = useMemo(
    () =>
      gstBatches.filter(
        (b) => (!activeClient || b.clientId === activeClient.id) && b.financialYear === selectedFy
      ),
    [gstBatches, activeClient, selectedFy]
  );

  const clientSavedRecons = useMemo(
    () =>
      gstReconciliations
        .filter((r) => !activeClient || r.clientId === activeClient.id)
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)),
    [gstReconciliations, activeClient]
  );

  const latestSavedRecon = useMemo(
    () =>
      clientSavedRecons.find((r) => r.returnPeriod === selectedPeriod) ||
      clientSavedRecons[0] ||
      null,
    [clientSavedRecons, selectedPeriod]
  );

  // Check if active live recon matches selected client (or is a sample run)
  const effectiveLiveRecon = useMemo(() => {
    if (!recon2b) return null;
    if (!activeClient || recon2b.clientId === activeClient.id || recon2b.clientId === 'sample') {
      return recon2b;
    }
    return recon2b;
  }, [recon2b, activeClient]);

  // Core 4 hero metrics (prioritizing live recon -> latest saved recon -> imported purchase batches)
  const heroMetrics = useMemo(() => {
    if (effectiveLiveRecon) {
      const s = effectiveLiveRecon.summary;
      const openExceptions = s.partialCount + s.unmatchedCount;
      const itcDiff = Math.abs(s.itcVariance || 0);
      return {
        source: 'live' as const,
        purchaseInvoices: s.booksTotalCount || s.totalInvoices,
        matchedInvoices: s.matchedCount,
        potentialItcDiff: itcDiff,
        openExceptions,
        unmatchedCount: s.unmatchedCount,
        partialCount: s.partialCount,
        totalPortalItc: s.portalItcTotal,
        totalBooksItc: s.booksItcTotal,
        periodLabel: formatPeriodLabel(effectiveLiveRecon.returnPeriod || selectedPeriod),
      };
    }

    if (latestSavedRecon) {
      const openExceptions =
        (latestSavedRecon.mismatchedCount || 0) +
        (latestSavedRecon.missingInPortalCount || 0) +
        (latestSavedRecon.missingInBooksCount || 0);
      const purchaseCount =
        (latestSavedRecon.matchedCount || 0) +
        (latestSavedRecon.mismatchedCount || 0) +
        (latestSavedRecon.missingInPortalCount || 0);
      return {
        source: 'saved' as const,
        purchaseInvoices: purchaseCount,
        matchedInvoices: latestSavedRecon.matchedCount || 0,
        potentialItcDiff: Math.abs(latestSavedRecon.itcVariance || 0),
        openExceptions,
        unmatchedCount:
          (latestSavedRecon.missingInPortalCount || 0) +
          (latestSavedRecon.missingInBooksCount || 0),
        partialCount: latestSavedRecon.mismatchedCount || 0,
        totalPortalItc: 0,
        totalBooksItc: 0,
        periodLabel: formatPeriodLabel(latestSavedRecon.returnPeriod || selectedPeriod),
      };
    }

    const prBatches = clientBatches.filter((b) => b.datasetType === 'purchase_register');
    const g2bBatches = clientBatches.filter(
      (b) => b.datasetType === 'gstr_2b' || b.datasetType === 'gstr_2a'
    );
    const prCount = prBatches.reduce((sum, b) => sum + (b.validRows || 0), 0);
    const prTax = prBatches.reduce(
      (sum, b) => sum + (b.totalIgst + b.totalCgst + b.totalSgst + b.totalCess),
      0
    );
    const g2bTax = g2bBatches.reduce(
      (sum, b) => sum + (b.totalIgst + b.totalCgst + b.totalSgst + b.totalCess),
      0
    );
    return {
      source: prCount > 0 ? ('batches' as const) : ('empty' as const),
      purchaseInvoices: prCount,
      matchedInvoices: 0,
      potentialItcDiff: Math.abs(prTax - g2bTax),
      openExceptions: prCount > 0 ? prCount : 0,
      unmatchedCount: 0,
      partialCount: 0,
      totalPortalItc: g2bTax,
      totalBooksItc: prTax,
      periodLabel: formatPeriodLabel(selectedPeriod),
    };
  }, [effectiveLiveRecon, latestSavedRecon, clientBatches, selectedPeriod]);

  // Action 1: Unmatched invoices
  const unmatchedItems = useMemo(
    () => (effectiveLiveRecon?.items || []).filter((i) => i.outcome === 'unmatched'),
    [effectiveLiveRecon]
  );

  // Action 2: Suppliers to follow up (live extracted groups + persisted supplier cases + legacy exception follow-ups)
  const extractedSupplierGroups = useMemo(
    () => extractSupplierGroupsFromRecon(effectiveLiveRecon),
    [effectiveLiveRecon]
  );

  const clientSupplierCases = useMemo(
    () =>
      gstSupplierFollowUps.filter(
        (c) => (!activeClient || c.clientId === activeClient.id) && c.status !== 'reconciled'
      ),
    [gstSupplierFollowUps, activeClient]
  );

  const clientExceptionFollowUps = useMemo(
    () =>
      gstExceptionFollowUps.filter(
        (f) =>
          (!activeClient || f.clientId === activeClient.id) &&
          f.status !== 'resolved' &&
          f.status !== 'written_off'
      ),
    [gstExceptionFollowUps, activeClient]
  );

  const suppliersToFollowUpCount = useMemo(() => {
    const gstinSet = new Set<string>();
    for (const g of extractedSupplierGroups) {
      gstinSet.add((g.supplierGstin || g.supplierName).toUpperCase());
    }
    for (const c of clientSupplierCases) {
      gstinSet.add((c.supplierGstin || c.supplierName).toUpperCase());
    }
    for (const f of clientExceptionFollowUps) {
      gstinSet.add((f.supplierGstin || f.supplierName).toUpperCase());
    }
    return gstinSet.size;
  }, [extractedSupplierGroups, clientSupplierCases, clientExceptionFollowUps]);

  // Action 3: Tax amount differences (partial matches / tax_mismatch items)
  const taxDiffItems = useMemo(
    () =>
      (effectiveLiveRecon?.items || []).filter(
        (i) =>
          i.outcome === 'partial' ||
          i.exceptionCategories.includes('tax_mismatch') ||
          Math.abs(i.taxDiff || 0) > 0.5
      ),
    [effectiveLiveRecon]
  );

  const totalTaxDiffValue = useMemo(
    () => taxDiffItems.reduce((sum, i) => sum + Math.abs(i.taxDiff || 0), 0),
    [taxDiffItems]
  );

  // Action 4: Potential ITC adjustments (reversals/reclaims + blocked reviews + open clarifications)
  const clientAdjustments = useMemo(
    () => gstItcAdjustments.filter((a) => !activeClient || a.clientId === activeClient.id),
    [gstItcAdjustments, activeClient]
  );

  const clientBlockedReviews = useMemo(
    () =>
      gstItcReviews.filter(
        (r) =>
          (!activeClient || r.clientId === activeClient.id) &&
          (r.legalStatus === 'blocked_17_5' ||
            r.legalStatus === 'potentially_ineligible' ||
            r.legalStatus === 'pending_clarification' ||
            r.checklistStatus === 'blocked_credit_identified')
      ),
    [gstItcReviews, activeClient]
  );

  const clientOpenClarifications = useMemo(
    () =>
      gstItcClarifications.filter(
        (c) =>
          (!activeClient || c.clientId === activeClient.id) &&
          (c.status === 'open' || c.status === 'awaiting_client')
      ),
    [gstItcClarifications, activeClient]
  );

  const pendingItcItemsCount =
    clientAdjustments.filter((a) => a.status === 'draft').length +
    clientBlockedReviews.length +
    clientOpenClarifications.length;

  const totalItcAdjustmentValue = useMemo(() => {
    const adjSum = clientAdjustments
      .filter((a) => a.status === 'draft')
      .reduce((s, a) => s + (a.totalAmount || 0), 0);
    const revSum = clientBlockedReviews.reduce((s, r) => s + (r.blockedAmount || 0), 0);
    const clarSum = clientOpenClarifications.reduce((s, c) => s + (c.itcOnHold || 0), 0);
    return adjSum + revSum + clarSum;
  }, [clientAdjustments, clientBlockedReviews, clientOpenClarifications]);

  // Secondary Return Readiness summary
  const client3bSnapshot = useMemo(
    () =>
      gst3bSnapshots.find(
        (s) => (!activeClient || s.clientId === activeClient.id) && s.returnPeriod === selectedPeriod
      ) ||
      gst3bSnapshots.find((s) => !activeClient || s.clientId === activeClient.id) ||
      null,
    [gst3bSnapshots, activeClient, selectedPeriod]
  );

  const matchRatePct =
    heroMetrics.purchaseInvoices > 0
      ? Math.round((heroMetrics.matchedInvoices / heroMetrics.purchaseInvoices) * 100)
      : 0;

  const recommendedActions: Array<{
    key: RecommendedActionKey;
    label: string;
    meta: string;
    targetTab: GstDashboardTargetTab;
  }> = [
    {
      key: 'unmatched_invoices',
      label: 'Review unmatched invoices.',
      meta:
        heroMetrics.unmatchedCount > 0
          ? `${heroMetrics.unmatchedCount} invoice${heroMetrics.unmatchedCount === 1 ? '' : 's'}`
          : '0 pending',
      targetTab: 'reconcile',
    },
    {
      key: 'supplier_followups',
      label:
        suppliersToFollowUpCount > 0
          ? `Follow up with ${suppliersToFollowUpCount} supplier${suppliersToFollowUpCount === 1 ? '' : 's'}.`
          : 'Follow up with suppliers on pending invoices.',
      meta:
        clientSupplierCases.length > 0
          ? `${clientSupplierCases.length} active case${clientSupplierCases.length === 1 ? '' : 's'}`
          : `${extractedSupplierGroups.length} flagged`,
      targetTab: 'followup',
    },
    {
      key: 'tax_differences',
      label: 'Check tax amount differences.',
      meta:
        taxDiffItems.length > 0
          ? `${taxDiffItems.length} item${taxDiffItems.length === 1 ? '' : 's'} · ${formatCompactINR(totalTaxDiffValue)}`
          : heroMetrics.partialCount > 0
          ? `${heroMetrics.partialCount} partial`
          : '0 variances',
      targetTab: 'exceptions',
    },
    {
      key: 'itc_adjustments',
      label: 'Review potential ITC adjustments.',
      meta:
        pendingItcItemsCount > 0
          ? `${pendingItcItemsCount} item${pendingItcItemsCount === 1 ? '' : 's'} · ${formatCompactINR(totalItcAdjustmentValue)}`
          : 'No open adjustments',
      targetTab: 'itc',
    },
  ];

  const handleExportSummaryCsv = () => {
    downloadCsv(
      `GST_Workspace_Summary_${(activeClient?.name || 'Client').replace(/\s+/g, '_')}_${selectedPeriod}.csv`,
      ['Metric', 'Value', 'Client', 'Period', 'Financial Year'],
      [
        ['Purchase invoices', heroMetrics.purchaseInvoices, activeClient?.name || 'All', heroMetrics.periodLabel, selectedFy],
        ['Matched invoices', heroMetrics.matchedInvoices, activeClient?.name || 'All', heroMetrics.periodLabel, selectedFy],
        ['Match rate (%)', matchRatePct, activeClient?.name || 'All', heroMetrics.periodLabel, selectedFy],
        ['Potential ITC difference (INR)', heroMetrics.potentialItcDiff, activeClient?.name || 'All', heroMetrics.periodLabel, selectedFy],
        ['Open exceptions', heroMetrics.openExceptions, activeClient?.name || 'All', heroMetrics.periodLabel, selectedFy],
        ['Unmatched invoices', heroMetrics.unmatchedCount, activeClient?.name || 'All', heroMetrics.periodLabel, selectedFy],
        ['Suppliers to follow up', suppliersToFollowUpCount, activeClient?.name || 'All', heroMetrics.periodLabel, selectedFy],
        ['Tax amount differences', taxDiffItems.length, activeClient?.name || 'All', heroMetrics.periodLabel, selectedFy],
        ['Pending ITC adjustments', pendingItcItemsCount, activeClient?.name || 'All', heroMetrics.periodLabel, selectedFy],
      ]
    );
  };

  return (
    <div className="space-y-6">
      {/* Primary GST Dashboard Card — faithfully aligned with B12 GST Workspace layout */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        {/* Card Header + Workspace Selectors */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-xl font-semibold text-slate-900 tracking-tight">
            GST Workspace
          </h1>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select GST client"
              value={activeClient?.id || ''}
              onChange={(e) => onSelectClientId(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 cursor-pointer max-w-[220px] truncate"
            >
              {clients.length === 0 ? (
                <option value="">No GST clients yet</option>
              ) : (
                clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.legalName || c.name}
                  </option>
                ))
              )}
            </select>

            <select
              aria-label="Select return period"
              value={selectedPeriod}
              onChange={(e) => setSelectedPeriod(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 cursor-pointer"
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Select financial year"
              value={selectedFy}
              onChange={(e) => onSelectFy(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 cursor-pointer"
            >
              {FINANCIAL_YEARS.map((fy) => (
                <option key={fy} value={fy}>
                  FY {fy}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => onRunQuickReconciliation(false)}
              disabled={runningQuickRecon}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              {runningQuickRecon ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {effectiveLiveRecon ? 'Refresh Recon' : 'Run Reconciliation'}
            </button>

            <button
              type="button"
              onClick={handleExportSummaryCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Client & Period Context Row */}
        <div className="flex flex-wrap items-start justify-between gap-6 mt-5 pb-5 border-b border-slate-100">
          <div>
            <div className="text-xs text-slate-500">Client</div>
            <div className="font-display text-lg sm:text-xl font-semibold text-slate-950 mt-0.5">
              {activeClient?.legalName || activeClient?.name || 'Select a GST Client'}
            </div>
            {clientGstin && (
              <div className="text-xs text-slate-500 font-mono mt-0.5">
                GSTIN {clientGstin} · FY {selectedFy}
              </div>
            )}
          </div>

          <div className="sm:text-right">
            <div className="text-xs text-slate-500">Period</div>
            <div className="font-display text-lg sm:text-xl font-semibold text-slate-950 mt-0.5">
              {heroMetrics.periodLabel}
            </div>
            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {heroMetrics.purchaseInvoices > 0
                ? `${matchRatePct}% matched`
                : 'Awaiting reconciliation run'}
            </div>
          </div>
        </div>

        {/* 2x2 Prominent Metric Grid matching reference layout */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-8 gap-x-12 py-7 border-b border-slate-100">
          <button
            type="button"
            onClick={() => onNavigateTab('reconcile')}
            className="text-left group cursor-pointer focus:outline-none"
          >
            <div className="text-sm text-slate-500">Purchase invoices</div>
            <div className="font-display text-3xl sm:text-4xl font-semibold tabular-nums text-slate-950 group-hover:text-teal-800 transition-colors mt-1.5">
              {heroMetrics.purchaseInvoices.toLocaleString('en-IN')}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('reconcile')}
            className="text-left group cursor-pointer focus:outline-none"
          >
            <div className="text-sm text-slate-500">Matched invoices</div>
            <div className="font-display text-3xl sm:text-4xl font-semibold tabular-nums text-emerald-700 group-hover:text-emerald-800 transition-colors mt-1.5">
              {heroMetrics.matchedInvoices.toLocaleString('en-IN')}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('itc')}
            className="text-left group cursor-pointer focus:outline-none"
          >
            <div className="text-sm text-slate-500">Potential ITC difference</div>
            <div className="font-display text-3xl sm:text-4xl font-semibold tabular-nums text-amber-800 group-hover:text-amber-900 transition-colors mt-1.5">
              {formatCompactINR(heroMetrics.potentialItcDiff)}
            </div>
            {heroMetrics.potentialItcDiff > 0 && (
              <div className="text-xs text-slate-500 font-mono tabular-nums mt-1">
                Exact variance: {fmtInr(heroMetrics.potentialItcDiff)}
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('exceptions')}
            className="text-left group cursor-pointer focus:outline-none"
          >
            <div className="text-sm text-slate-500">Open exceptions</div>
            <div className="font-display text-3xl sm:text-4xl font-semibold tabular-nums text-rose-600 group-hover:text-rose-700 transition-colors mt-1.5">
              {heroMetrics.openExceptions.toLocaleString('en-IN')}
            </div>
          </button>
        </div>

        {/* Recommended Next Actions inside GST Workspace card */}
        <div className="pt-6">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-3">
            Recommended next actions
          </h2>
          <ul className="space-y-1">
            {recommendedActions.map((item) => {
              const isSelected = activeAction === item.key;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => setActiveAction(item.key)}
                    className={`w-full flex items-center justify-between gap-4 px-3 py-2 rounded-md text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-slate-100 text-slate-950 font-medium'
                        : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                    }`}
                  >
                    <span className="flex items-center gap-3 text-sm">
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          isSelected ? 'bg-teal-700' : 'bg-slate-900'
                        }`}
                      />
                      <span>{item.label}</span>
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                      {item.meta}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Quiet Data Provenance Footnote */}
        <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>
            {heroMetrics.source === 'live'
              ? `Live figures from active GSTR-2B reconciliation run (${heroMetrics.periodLabel}). Matching status does not automatically confirm legal ITC eligibility.`
              : heroMetrics.source === 'saved'
              ? `Showing saved reconciliation summary for ${heroMetrics.periodLabel}. Click "Run Reconciliation" to inspect invoice-level breakdowns.`
              : heroMetrics.source === 'batches'
              ? `Calculated from ${clientBatches.length} imported GST data batch${clientBatches.length === 1 ? '' : 'es'}. Click "Run Reconciliation" to match invoices.`
              : 'No reconciliation run loaded for this client yet. Run reconciliation on imported data or sample dataset to populate live invoice exceptions.'}
          </span>
          {!effectiveLiveRecon && (
            <button
              type="button"
              onClick={() => onRunQuickReconciliation(true)}
              disabled={runningQuickRecon}
              className="text-teal-700 hover:text-teal-900 font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              Load sample reconciliation
            </button>
          )}
        </div>
      </section>

      {/* Interactive Action Drill-Down Panel */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        {activeAction === 'unmatched_invoices' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Unmatched Invoices Requiring Review
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Invoices absent in GSTR-2B or absent in the Purchase Register from the active run.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('reconcile')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Open GSTR-2B Recon
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {unmatchedItems.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500">
                {effectiveLiveRecon
                  ? 'All invoices in the active reconciliation run are either matched or partial matches.'
                  : 'Run reconciliation above to inspect invoice-level unmatched records.'}
              </div>
            ) : (
              <div className="overflow-x-auto mt-3">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                      <th className="py-2.5 pr-4 font-medium">Supplier</th>
                      <th className="py-2.5 pr-4 font-medium">Invoice No.</th>
                      <th className="py-2.5 pr-4 font-medium">Exception</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Books Tax</th>
                      <th className="py-2.5 font-medium text-right">2B Tax</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {unmatchedItems.slice(0, 8).map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-4">
                          <div className="font-medium text-slate-900">{item.supplierName}</div>
                          <div className="text-xs font-mono text-slate-500">{item.supplierGstin}</div>
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-slate-700">
                          {item.booksInvoiceLabel || item.portalInvoiceLabel || '-'}
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-rose-700">
                          {item.exceptionCategories.includes('missing_in_2b')
                            ? 'Missing in GSTR-2B'
                            : item.exceptionCategories.includes('missing_in_pr')
                            ? 'Missing in Purchase Register'
                            : 'Unmatched'}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-900">
                          {fmtInr(item.booksTotalTax)}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {fmtInr(item.portalTotalTax)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeAction === 'supplier_followups' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Suppliers Requiring Follow-Up
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Vendors ranked by ITC at risk across active mismatches and open follow-up cases.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('followup')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Open Supplier Follow-Up
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {extractedSupplierGroups.length === 0 && clientSupplierCases.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500">
                No pending supplier follow-ups right now. Run reconciliation to auto-identify non-reporting suppliers.
              </div>
            ) : (
              <div className="overflow-x-auto mt-3">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                      <th className="py-2.5 pr-4 font-medium">Supplier</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Open Invoices</th>
                      <th className="py-2.5 pr-4 font-medium text-right">ITC at Risk</th>
                      <th className="py-2.5 font-medium">Priority / Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(extractedSupplierGroups.length > 0
                      ? extractedSupplierGroups.slice(0, 8).map((g) => ({
                          key: g.supplierGstin,
                          name: g.supplierName,
                          gstin: g.supplierGstin,
                          count: g.invoiceCount,
                          risk: g.totalItcAtRisk,
                          status: `${g.priority.toUpperCase()} priority`,
                        }))
                      : clientSupplierCases.slice(0, 8).map((c) => ({
                          key: c.id,
                          name: c.supplierName,
                          gstin: c.supplierGstin,
                          count: Math.max(0, c.invoiceCount - c.reconciledInvoiceCount),
                          risk: c.totalItcAtRisk,
                          status: c.status.replace(/_/g, ' '),
                        }))
                    ).map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-4">
                          <div className="font-medium text-slate-900">{row.name}</div>
                          <div className="text-xs font-mono text-slate-500">{row.gstin}</div>
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-800">
                          {row.count}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-amber-800 font-medium">
                          {fmtInr(row.risk)}
                        </td>
                        <td className="py-2.5 text-xs text-slate-600 capitalize">{row.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeAction === 'tax_differences' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Tax Amount Differences &amp; Partial Matches
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Matched or partially matched invoices carrying IGST, CGST, SGST, or Cess variances.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('exceptions')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Open Exception Analysis
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {taxDiffItems.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500">
                {effectiveLiveRecon
                  ? 'No tax amount variances detected in the active reconciliation run.'
                  : 'Run reconciliation above to inspect invoice-level tax amount variances.'}
              </div>
            ) : (
              <div className="overflow-x-auto mt-3">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                      <th className="py-2.5 pr-4 font-medium">Supplier</th>
                      <th className="py-2.5 pr-4 font-medium">Invoice No.</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Books Tax</th>
                      <th className="py-2.5 pr-4 font-medium text-right">2B Tax</th>
                      <th className="py-2.5 font-medium text-right">Variance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {taxDiffItems.slice(0, 8).map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-4">
                          <div className="font-medium text-slate-900">{item.supplierName}</div>
                          <div className="text-xs font-mono text-slate-500">{item.supplierGstin}</div>
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-slate-700">
                          {item.booksInvoiceLabel || item.portalInvoiceLabel || '-'}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-800">
                          {fmtInr(item.booksTotalTax)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-800">
                          {fmtInr(item.portalTotalTax)}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-rose-700 font-medium">
                          {fmtInr(item.taxDiff)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeAction === 'itc_adjustments' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Potential ITC Adjustments &amp; Pending Clarifications
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Reversals, reclaims, Section 17(5) blocked credits, and items on hold pending client evidence.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('itc')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Open ITC Tracking
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {pendingItcItemsCount === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500">
                No pending ITC adjustments, blocked-credit flags, or open clarifications for this client.
              </div>
            ) : (
              <div className="overflow-x-auto mt-3">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                      <th className="py-2.5 pr-4 font-medium">Category</th>
                      <th className="py-2.5 pr-4 font-medium">Supplier / Reference</th>
                      <th className="py-2.5 pr-4 font-medium">Status</th>
                      <th className="py-2.5 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {clientAdjustments
                      .filter((a) => a.status === 'draft')
                      .slice(0, 4)
                      .map((a) => (
                        <tr key={a.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 pr-4 text-slate-900 font-medium capitalize">
                            {a.entryKind} · {a.adjustmentType.replace(/_/g, ' ')}
                          </td>
                          <td className="py-2.5 pr-4 text-xs text-slate-600">
                            {a.supplierName || a.reason}
                          </td>
                          <td className="py-2.5 pr-4 text-xs text-amber-800 capitalize">
                            {a.status.replace(/_/g, ' ')}
                          </td>
                          <td className="py-2.5 text-right font-mono tabular-nums text-slate-900">
                            {fmtInr(a.totalAmount)}
                          </td>
                        </tr>
                      ))}
                    {clientOpenClarifications.slice(0, 4).map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-4 text-slate-900 font-medium">
                          ITC Clarification
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-slate-600">
                          {c.supplierName} · {c.invoiceNumber}
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-rose-700 capitalize">
                          {c.status.replace(/_/g, ' ')}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-slate-900">
                          {fmtInr(c.itcOnHold)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Connected Return Readiness Strip (GSTR-1, GSTR-3B, Imports & Exports) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Monthly GST Return Readiness
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('import')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              Import GST Data
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('reports')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileBarChart2 className="w-3.5 h-3.5" />
              Export Reports
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={() => onNavigateTab('gstr1')}
            className="text-left group cursor-pointer"
          >
            <div className="text-xs text-slate-500">GSTR-1 vs Sales Register</div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900 group-hover:text-teal-800 mt-1">
              {reconGstr1
                ? `${reconGstr1.summary.matchedCount}/${reconGstr1.summary.totalRecords} matched`
                : 'Ready to compare'}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              {reconGstr1
                ? `Variance ${formatCompactINR(Math.abs(reconGstr1.summary.taxVariance))}`
                : 'Open GSTR-1 & Sales'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('gstr3b')}
            className="text-left group cursor-pointer"
          >
            <div className="text-xs text-slate-500">GSTR-3B Comparison</div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900 group-hover:text-teal-800 mt-1 capitalize">
              {client3bSnapshot ? client3bSnapshot.status : 'Draft pending'}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              {client3bSnapshot
                ? `Outward tax ${formatCompactINR(
                    (client3bSnapshot.outwardIgst3b || 0) +
                      (client3bSnapshot.outwardCgst3b || 0) +
                      (client3bSnapshot.outwardSgst3b || 0) +
                      (client3bSnapshot.outwardCess3b || 0)
                  )}`
                : 'Compare 1, 2B & 3B'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('import')}
            className="text-left group cursor-pointer"
          >
            <div className="text-xs text-slate-500">Imported Data Batches</div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900 group-hover:text-teal-800 mt-1">
              {clientBatches.length} batch{clientBatches.length === 1 ? '' : 'es'}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              FY {selectedFy} · Excel / CSV / JSON
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('reports')}
            className="text-left group cursor-pointer"
          >
            <div className="text-xs text-slate-500">Branded Working Papers</div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900 group-hover:text-teal-800 mt-1">
              12 report packs
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              PDF &amp; Excel with CA signature
            </div>
          </button>
        </div>
      </section>
    </div>
  );
};
