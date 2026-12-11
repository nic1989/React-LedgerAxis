import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Globe2,
  Layers,
  Loader2,
  Play,
  ReceiptText,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import {
  DEFAULT_GSTR1_RULES,
  FINANCIAL_YEARS,
  type Client,
  type GstImportBatch,
  type Gstr1ExceptionCode,
  type Gstr1ReconciledItem,
  type Gstr1ReconciliationResult,
  type Gstr1ReconciliationRules,
  type Gstr1SupplyBucket,
  type GstReconciliationRun,
} from '../../types';
import {
  exportGstr1ReconciliationExcel,
  runGstr1ReconciliationApi,
} from '../../lib/api';
import { DataTable, type ColumnDef } from '../ui/DataTable';

interface Gstr1ReconciliationTabProps {
  clients: Client[];
  gstBatches: GstImportBatch[];
  selectedFy: string;
  onSelectFy: (fy: string) => void;
  selectedClientId: string;
  onSelectClientId: (clientId: string) => void;
  sharedResult: Gstr1ReconciliationResult | null;
  onSharedResultChange: (next: Gstr1ReconciliationResult | null) => void;
  onCreateReconciliation: (
    client: Client,
    input: Omit<
      GstReconciliationRun,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onNavigateToImport?: (clientId: string, gstin?: string) => void;
}

type Gstr1SubTab =
  | 'ledger'
  | 'b2c'
  | 'cdn'
  | 'exports'
  | 'hsn'
  | 'tax_monthly';

const RETURN_PERIODS = [
  '2026-04',
  '2026-05',
  '2026-06',
  '2026-07',
  '2026-08',
  '2026-09',
  '2026-10',
  '2026-11',
  '2026-12',
  '2027-01',
  '2027-02',
  '2027-03',
  '2026-01',
  '2026-02',
  '2026-03',
];

const EXCEPTION_LABELS: Record<Gstr1ExceptionCode, string> = {
  missing_in_gstr1: 'Missing in GSTR-1',
  missing_in_sales_register: 'Missing in Sales Register',
  tax_rate_mismatch: 'Tax rate mismatch',
  tax_liability_mismatch: 'Tax liability differs',
  taxable_value_mismatch: 'Taxable value differs',
  gstin_mismatch: 'Customer GSTIN mismatch',
  duplicate_invoice: 'Duplicate invoice',
  date_mismatch: 'Invoice date differs',
};

const BUCKET_LABELS: Record<Gstr1SupplyBucket, string> = {
  B2B: 'B2B',
  B2C: 'B2C',
  CREDIT_NOTE: 'Credit Note',
  DEBIT_NOTE: 'Debit Note',
  EXPORT: 'Export',
};

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function fmtInr(n: number): string {
  const v = round2(n);
  const sign = v < 0 ? '-' : '';
  return `${sign}₹${Math.abs(v).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtSignedInr(n: number): string {
  const v = round2(n);
  if (v === 0) return '₹0.00';
  return `${v > 0 ? '+' : '-'}₹${Math.abs(v).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const Gstr1ReconciliationTab: React.FC<Gstr1ReconciliationTabProps> = ({
  clients,
  gstBatches,
  selectedFy,
  onSelectFy,
  selectedClientId,
  onSelectClientId,
  sharedResult,
  onSharedResultChange,
  onCreateReconciliation,
  onNavigateToImport,
}) => {
  const [selectedGstin, setSelectedGstin] = useState<string>('');
  const [returnPeriod, setReturnPeriod] = useState<string>('2026-04');
  const [selectedG1BatchIds, setSelectedG1BatchIds] = useState<string[]>([]);
  const [selectedSalesBatchIds, setSelectedSalesBatchIds] = useState<string[]>([]);
  const [rules, setRules] = useState<Gstr1ReconciliationRules>(DEFAULT_GSTR1_RULES);
  const [showRules, setShowRules] = useState<boolean>(false);

  const [running, setRunning] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [savingRun, setSavingRun] = useState<boolean>(false);
  const [usedSampleMode, setUsedSampleMode] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [subTab, setSubTab] = useState<Gstr1SubTab>('ledger');
  const [bucketFilter, setBucketFilter] = useState<'ALL' | Gstr1SupplyBucket>('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'matched' | 'partial' | 'unmatched'>('all');
  const [exceptionFilter, setExceptionFilter] = useState<'all' | Gstr1ExceptionCode>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');

  const activeClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || clients[0] || null,
    [clients, selectedClientId]
  );

  useEffect(() => {
    if (!activeClient) return;
    const regs = activeClient.gstRegistrations || [];
    if (regs.length > 0 && !regs.some((r) => r.gstin === selectedGstin)) {
      setSelectedGstin(regs[0].gstin);
    } else if (regs.length === 0) {
      setSelectedGstin('');
    }
  }, [activeClient, selectedGstin]);

  const gstr1Batches = useMemo(
    () =>
      gstBatches.filter(
        (b) =>
          (!activeClient || b.clientId === activeClient.id) &&
          b.financialYear === selectedFy &&
          (b.datasetType === 'gstr_1' || b.datasetType === 'e_invoice')
      ),
    [gstBatches, activeClient, selectedFy]
  );

  const salesBatches = useMemo(
    () =>
      gstBatches.filter(
        (b) =>
          (!activeClient || b.clientId === activeClient.id) &&
          b.financialYear === selectedFy &&
          (b.datasetType === 'sales_register' || b.datasetType === 'cdn_notes')
      ),
    [gstBatches, activeClient, selectedFy]
  );

  useEffect(() => {
    setSelectedG1BatchIds(gstr1Batches.map((b) => b.id));
    setSelectedSalesBatchIds(salesBatches.map((b) => b.id));
  }, [activeClient?.id, selectedFy, gstr1Batches.length, salesBatches.length]);

  const handleRun = async (forceSample: boolean) => {
    setRunning(true);
    setFeedback(null);
    try {
      const g1Sel = gstr1Batches.filter((b) => selectedG1BatchIds.includes(b.id));
      const srSel = salesBatches.filter((b) => selectedSalesBatchIds.includes(b.id));
      const useSample = forceSample || (g1Sel.length === 0 && srSel.length === 0);

      const response = await runGstr1ReconciliationApi({
        clientId: activeClient?.id || 'sample',
        gstin: selectedGstin || activeClient?.gstRegistrations?.[0]?.gstin || '',
        financialYear: selectedFy,
        returnPeriod,
        gstr1BatchIds: useSample ? [] : g1Sel.map((b) => b.id),
        salesBatchIds: useSample ? [] : srSel.map((b) => b.id),
        gstr1JobIds: useSample ? [] : g1Sel.map((b) => b.jobId).filter(Boolean),
        salesJobIds: useSample ? [] : srSel.map((b) => b.jobId).filter(Boolean),
        gstr1FallbackRows: useSample ? [] : g1Sel.flatMap((b) => b.validRowSamples || []),
        salesFallbackRows: useSample ? [] : srSel.flatMap((b) => b.validRowSamples || []),
        useSampleDataset: useSample,
        rules,
      });

      onSharedResultChange(response);
      setUsedSampleMode(useSample);
      setBucketFilter('ALL');
      setOutcomeFilter('all');
      setExceptionFilter('all');
      setFeedback({
        type: 'success',
        text: useSample
          ? `Reconciled realistic GSTR-1 vs Sales Register sample (${response.summary.totalRecords} outward records across B2B, B2C, Credit/Debit Notes, Exports, and HSN codes).`
          : `Reconciled ${response.summary.totalRecords} outward records: ${response.summary.matchedCount} matched, ${response.summary.partialCount} partial, ${response.summary.unmatchedCount} unmatched.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to run GSTR-1 reconciliation.',
      });
    } finally {
      setRunning(false);
    }
  };

  const handleExportExcel = async () => {
    if (!sharedResult) return;
    setExporting(true);
    setFeedback(null);
    try {
      await exportGstr1ReconciliationExcel(sharedResult, activeClient?.name || 'GST_Client');
      setFeedback({ type: 'success', text: 'Downloaded multi-sheet GSTR-1 vs Sales Register Excel report.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Excel export failed.',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleSaveRun = async () => {
    if (!sharedResult || !activeClient) return;
    setSavingRun(true);
    setFeedback(null);
    try {
      const s = sharedResult.summary;
      await onCreateReconciliation(activeClient, {
        gstin: sharedResult.gstin || selectedGstin || '',
        financialYear: sharedResult.financialYear,
        returnPeriod: sharedResult.returnPeriod,
        reconciliationType: 'GSTR-1 vs Sales Register',
        sourceBatchIds: [...sharedResult.gstr1BatchIds, ...sharedResult.salesBatchIds].slice(0, 10),
        matchedCount: s.matchedCount,
        mismatchedCount: s.partialCount,
        missingInBooksCount: s.exceptionCounts.missing_in_sales_register,
        missingInPortalCount: s.exceptionCounts.missing_in_gstr1,
        taxableVariance: s.taxableVariance,
        itcVariance: s.taxVariance,
        status: s.partialCount > 0 || s.unmatchedCount > 0 ? 'action_required' : 'reconciled',
        summaryNote: `GSTR-1 vs Sales Register (${usedSampleMode ? 'Sample' : 'Imported'}): ${s.matchedCount} matched, ${s.partialCount} partial, ${s.unmatchedCount} unmatched, ${s.exceptionCounts.tax_rate_mismatch} rate mismatch(es), ${s.exceptionCounts.duplicate_invoice} duplicate(s).`,
      });
      setFeedback({ type: 'success', text: 'Saved GSTR-1 vs Sales Register reconciliation run to client history.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not save reconciliation history.',
      });
    } finally {
      setSavingRun(false);
    }
  };

  const filteredItems = useMemo(() => {
    if (!sharedResult) return [];
    const q = searchTerm.trim().toLowerCase();
    return sharedResult.items.filter((item) => {
      if (bucketFilter !== 'ALL' && item.bucket !== bucketFilter) return false;
      if (outcomeFilter !== 'all' && item.outcome !== outcomeFilter) return false;
      if (exceptionFilter !== 'all' && !item.exceptions.includes(exceptionFilter)) return false;
      if (q) {
        const hay = `${item.customerName} ${item.customerGstin} ${item.salesInvoiceNo} ${item.gstr1InvoiceNo} ${item.hsnCode} ${item.placeOfSupply}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sharedResult, bucketFilter, outcomeFilter, exceptionFilter, searchTerm]);

  const cdnItems = useMemo(
    () =>
      (sharedResult?.items || []).filter(
        (i) => i.bucket === 'CREDIT_NOTE' || i.bucket === 'DEBIT_NOTE'
      ),
    [sharedResult]
  );

  const exportItems = useMemo(
    () => (sharedResult?.items || []).filter((i) => i.bucket === 'EXPORT'),
    [sharedResult]
  );

  const ledgerColumns: ColumnDef<Gstr1ReconciledItem>[] = useMemo(
    () => [
      {
        key: 'bucket',
        header: 'Type & Status',
        sortable: true,
        sortValue: (r) => `${r.bucket}_${r.outcome}`,
        render: (r) => (
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-slate-900">{BUCKET_LABELS[r.bucket]}</div>
            <div
              className={`text-xs font-medium ${
                r.outcome === 'matched'
                  ? 'text-emerald-700'
                  : r.outcome === 'partial'
                  ? 'text-amber-700'
                  : 'text-rose-700'
              }`}
            >
              {r.outcome === 'matched'
                ? 'Matched'
                : r.outcome === 'partial'
                ? 'Partial / Variance'
                : 'Unmatched'}
            </div>
          </div>
        ),
      },
      {
        key: 'customer',
        header: 'Customer & GSTIN',
        sortable: true,
        sortValue: (r) => r.customerName,
        render: (r) => (
          <div className="min-w-[160px]">
            <div className="text-xs font-medium text-slate-900 truncate max-w-[210px]">{r.customerName}</div>
            <div className="text-[11px] font-mono text-slate-500">
              {r.customerGstin} · {r.placeOfSupply}
            </div>
          </div>
        ),
      },
      {
        key: 'invoices',
        header: 'Sales Reg vs GSTR-1 Inv',
        sortable: true,
        sortValue: (r) => r.salesInvoiceNo,
        render: (r) => (
          <div className="font-mono text-xs space-y-0.5">
            <div className="text-slate-900">SR: {r.salesInvoiceNo}</div>
            <div className="text-slate-500">1: {r.gstr1InvoiceNo}</div>
            <div className="text-[11px] text-slate-400">
              {r.invoiceDate || '—'} · HSN {r.hsnCode}
            </div>
          </div>
        ),
      },
      {
        key: 'rate',
        header: 'Rate %',
        align: 'right',
        sortable: true,
        sortValue: (r) => Math.abs(r.salesRate - r.gstr1Rate),
        render: (r) => {
          const mismatch = r.exceptions.includes('tax_rate_mismatch');
          return (
            <div className={`font-mono text-xs tabular-nums ${mismatch ? 'text-rose-700 font-semibold' : 'text-slate-700'}`}>
              <div>SR {r.salesRate}%</div>
              <div className="text-[11px] text-slate-500">1: {r.gstr1Rate}%</div>
            </div>
          );
        },
      },
      {
        key: 'taxable',
        header: 'Taxable (SR / 1)',
        align: 'right',
        sortable: true,
        sortValue: (r) => Math.abs(r.taxableDiff),
        render: (r) => (
          <div className="font-mono text-xs tabular-nums space-y-0.5">
            <div className="text-slate-900">{fmtInr(r.salesTaxable)}</div>
            <div className="text-slate-500">{fmtInr(r.gstr1Taxable)}</div>
            {Math.abs(r.taxableDiff) > 0.01 && (
              <div className="text-[11px] text-amber-700">{fmtSignedInr(r.taxableDiff)}</div>
            )}
          </div>
        ),
      },
      {
        key: 'tax',
        header: 'Tax Liability (SR / 1)',
        align: 'right',
        sortable: true,
        sortValue: (r) => Math.abs(r.taxDiff),
        render: (r) => (
          <div className="font-mono text-xs tabular-nums space-y-0.5">
            <div className="text-slate-900">{fmtInr(r.salesTotalTax)}</div>
            <div className="text-slate-500">{fmtInr(r.gstr1TotalTax)}</div>
            {Math.abs(r.taxDiff) > 0.01 && (
              <div className="text-[11px] font-semibold text-rose-700">{fmtSignedInr(r.taxDiff)}</div>
            )}
          </div>
        ),
      },
      {
        key: 'exceptions',
        header: 'Diagnostics & Action',
        render: (r) => (
          <div className="min-w-[190px] max-w-[260px] space-y-0.5">
            {r.exceptions.length === 0 ? (
              <span className="text-xs text-emerald-700">Reconciled within tolerance</span>
            ) : (
              <>
                <div className="text-xs font-medium text-rose-700">
                  {r.exceptions.map((e) => EXCEPTION_LABELS[e]).join(' · ')}
                </div>
                <div className="text-[11px] text-slate-600">{r.suggestedAction}</div>
              </>
            )}
          </div>
        ),
      },
    ],
    []
  );

  const maxMonthTaxable = useMemo(() => {
    if (!sharedResult || sharedResult.monthSummary.length === 0) return 1;
    return Math.max(
      1,
      ...sharedResult.monthSummary.map((m) => Math.max(Math.abs(m.salesTaxable), Math.abs(m.gstr1Taxable)))
    );
  }, [sharedResult]);

  return (
    <div className="space-y-5">
      {/* Control Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              GSTR-1 &amp; Sales Register Reconciliation
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare outward B2B, B2C, Credit/Debit Notes, Exports, HSN summary, tax rates, duplicates, and monthly liability against GSTR-1.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowRules((v) => !v)}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Tolerances
            </button>
            <button
              type="button"
              onClick={() => handleRun(true)}
              disabled={running}
              className="px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              Run Sample GSTR-1 Demo
            </button>
            <button
              type="button"
              onClick={() => handleRun(false)}
              disabled={running}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              {running ? 'Reconciling...' : 'Reconcile Sales vs GSTR-1'}
            </button>
          </div>
        </div>

        {/* Selector Row */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Client Profile</label>
            <select
              value={activeClient?.id || ''}
              onChange={(e) => onSelectClientId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {clients.length === 0 ? (
                <option value="">No clients available</option>
              ) : (
                clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Client GSTIN</label>
            <select
              value={selectedGstin}
              onChange={(e) => setSelectedGstin(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {(activeClient?.gstRegistrations || []).length === 0 ? (
                <option value="">All / Primary GSTIN</option>
              ) : (
                (activeClient?.gstRegistrations || []).map((g) => (
                  <option key={g.gstin} value={g.gstin}>
                    {g.gstin} ({g.state})
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Financial Year</label>
            <select
              value={selectedFy}
              onChange={(e) => onSelectFy(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {FINANCIAL_YEARS.map((fy) => (
                <option key={fy} value={fy}>
                  FY {fy}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Return Period</label>
            <select
              value={returnPeriod}
              onChange={(e) => setReturnPeriod(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {RETURN_PERIODS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Uploaded Batch Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              GSTR-1 / E-Invoice batches: <strong className="font-mono text-slate-900">{gstr1Batches.length}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Sales Register / CDNR batches: <strong className="font-mono text-slate-900">{salesBatches.length}</strong>
            </span>
            {gstr1Batches.length === 0 && salesBatches.length === 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-500">
                  No outward batches imported for FY {selectedFy} — click &quot;Run Sample GSTR-1 Demo&quot; or import files.
                </span>
              </>
            )}
          </div>
          {onNavigateToImport && activeClient && (
            <button
              type="button"
              onClick={() => onNavigateToImport(activeClient.id, selectedGstin)}
              className="text-xs font-medium text-teal-700 hover:text-teal-900 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              Import GSTR-1 / Sales Register
            </button>
          )}
        </div>

        {/* Configurable Rules */}
        {showRules && (
          <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Taxable Tolerance (₹)</label>
              <input
                type="number"
                min={0}
                value={rules.taxableTolerance}
                onChange={(e) => setRules((r) => ({ ...r, taxableTolerance: Math.max(0, Number(e.target.value) || 0) }))}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Tax Tolerance (₹)</label>
              <input
                type="number"
                min={0}
                value={rules.taxTolerance}
                onChange={(e) => setRules((r) => ({ ...r, taxTolerance: Math.max(0, Number(e.target.value) || 0) }))}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Date Tolerance (Days)</label>
              <input
                type="number"
                min={0}
                value={rules.dateToleranceDays}
                onChange={(e) => setRules((r) => ({ ...r, dateToleranceDays: Math.max(0, Number(e.target.value) || 0) }))}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 pt-4 cursor-pointer">
              <input
                type="checkbox"
                checked={rules.ignoreSpecialCharsAndSpaces}
                onChange={(e) => setRules((r) => ({ ...r, ignoreSpecialCharsAndSpaces: e.target.checked }))}
                className="rounded border-slate-300 text-teal-700"
              />
              Ignore hyphens/spaces
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 pt-4 cursor-pointer">
              <input
                type="checkbox"
                checked={rules.ignoreLeadingZeros}
                onChange={(e) => setRules((r) => ({ ...r, ignoreLeadingZeros: e.target.checked }))}
                className="rounded border-slate-300 text-teal-700"
              />
              Ignore leading zeros
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 pt-4 cursor-pointer">
              <input
                type="checkbox"
                checked={rules.enableDuplicateDetection}
                onChange={(e) => setRules((r) => ({ ...r, enableDuplicateDetection: e.target.checked }))}
                className="rounded border-slate-300 text-teal-700"
              />
              Detect duplicates
            </label>
          </div>
        )}

        {feedback && (
          <div
            className={`rounded-lg px-3.5 py-2.5 text-xs border flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      {/* Empty State */}
      {!sharedResult ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
          <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-900">
              Ready to Reconcile GSTR-1 vs Sales Register
            </h3>
            <p className="text-xs text-slate-500 max-w-lg mx-auto">
              Compare B2B invoices, B2C state-wise summaries, Credit &amp; Debit Notes, Export invoices, HSN totals, tax rates, and month-wise outward liability.
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => handleRun(true)}
              disabled={running}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              Run Sample Outward Reconciliation
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Sales Register Turnover</div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
                {fmtInr(sharedResult.summary.salesTotalTaxable)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                Tax: {fmtInr(sharedResult.summary.salesTotalTax)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">GSTR-1 Filed Turnover</div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
                {fmtInr(sharedResult.summary.gstr1TotalTaxable)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                Tax: {fmtInr(sharedResult.summary.gstr1TotalTax)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Tax Liability Variance</div>
              <div
                className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                  Math.abs(sharedResult.summary.taxVariance) > 5 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {fmtSignedInr(sharedResult.summary.taxVariance)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                Taxable: {fmtSignedInr(sharedResult.summary.taxableVariance)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Match Breakdown</div>
              <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {sharedResult.summary.matchedCount} / {sharedResult.summary.totalRecords}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                <span className="text-amber-700 font-mono">{sharedResult.summary.partialCount} partial</span>
                {' · '}
                <span className="text-rose-700 font-mono">{sharedResult.summary.unmatchedCount} unmatched</span>
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Key Risk Alerts</div>
              <div className="text-lg font-bold font-mono tabular-nums text-amber-700 mt-1">
                {sharedResult.summary.exceptionCounts.missing_in_gstr1 +
                  sharedResult.summary.exceptionCounts.tax_rate_mismatch +
                  sharedResult.summary.exceptionCounts.duplicate_invoice}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {sharedResult.summary.exceptionCounts.tax_rate_mismatch} rate ·{' '}
                {sharedResult.summary.exceptionCounts.duplicate_invoice} duplicate ·{' '}
                {sharedResult.summary.exceptionCounts.missing_in_gstr1} missing
              </div>
            </div>
          </div>

          {/* Action & Sub-Tab Toolbar */}
          <div className="bg-white border border-slate-200 rounded-lg">
            <div className="px-5 pt-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-5 overflow-x-auto">
                {(
                  [
                    { id: 'ledger', label: 'B2B & Invoice Matching', icon: ReceiptText },
                    { id: 'b2c', label: `B2C Summary (${sharedResult.b2cSummary.length})`, icon: Layers },
                    { id: 'cdn', label: `Credit & Debit Notes (${cdnItems.length})`, icon: FileSpreadsheet },
                    { id: 'exports', label: `Exports (${exportItems.length})`, icon: Globe2 },
                    { id: 'hsn', label: `HSN Summary (${sharedResult.hsnSummary.length})`, icon: BarChart3 },
                    { id: 'tax_monthly', label: 'Tax Liability & Monthly', icon: BarChart3 },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSubTab(t.id)}
                      className={`pb-3 text-xs font-medium border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                        subTab === t.id
                          ? 'border-teal-700 text-teal-900'
                          : 'border-transparent text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 pb-2">
                <button
                  type="button"
                  onClick={handleSaveRun}
                  disabled={savingRun || !activeClient}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {savingRun ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Save History
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={exporting}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  Export Excel
                </button>
              </div>
            </div>

            <div className="p-5">
              {/* SUB-TAB 1: B2B & All Invoices */}
              {subTab === 'ledger' && (
                <div className="space-y-4">
                  {/* Bucket + Exception Filters */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      {(['ALL', 'B2B', 'B2C', 'CREDIT_NOTE', 'DEBIT_NOTE', 'EXPORT'] as const).map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setBucketFilter(b)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            bucketFilter === b
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {b === 'ALL' ? 'All Supplies' : BUCKET_LABELS[b]}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={outcomeFilter}
                        onChange={(e) => setOutcomeFilter(e.target.value as typeof outcomeFilter)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                      >
                        <option value="all">All Outcomes</option>
                        <option value="matched">Matched Only</option>
                        <option value="partial">Partial / Variance</option>
                        <option value="unmatched">Unmatched / Missing</option>
                      </select>

                      <select
                        value={exceptionFilter}
                        onChange={(e) => setExceptionFilter(e.target.value as typeof exceptionFilter)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                      >
                        <option value="all">All Exception Types</option>
                        {(Object.keys(EXCEPTION_LABELS) as Gstr1ExceptionCode[]).map((code) => (
                          <option key={code} value={code}>
                            {EXCEPTION_LABELS[code]} ({sharedResult.summary.exceptionCounts[code]})
                          </option>
                        ))}
                      </select>

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                        <input
                          type="text"
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                          placeholder="Search customer, GSTIN, invoice, HSN..."
                          className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-56 focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                      </div>
                    </div>
                  </div>

                  <DataTable
                    data={filteredItems}
                    columns={ledgerColumns}
                    emptyTitle="No matching outward invoices"
                    emptyDescription="No outward supply invoices match the active filters."
                  />
                </div>
              )}

              {/* SUB-TAB 2: B2C Summary Comparison */}
              {subTab === 'b2c' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-500">
                    Unregistered B2C supplies grouped by Place of Supply and inferred GST rate slab.
                  </p>
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="text-left px-3 py-2.5 font-medium">Place of Supply</th>
                          <th className="text-right px-3 py-2.5 font-medium">GST Rate</th>
                          <th className="text-right px-3 py-2.5 font-medium">Sales Taxable</th>
                          <th className="text-right px-3 py-2.5 font-medium">GSTR-1 Taxable</th>
                          <th className="text-right px-3 py-2.5 font-medium">Taxable Diff</th>
                          <th className="text-right px-3 py-2.5 font-medium">Sales Tax</th>
                          <th className="text-right px-3 py-2.5 font-medium">GSTR-1 Tax</th>
                          <th className="text-right px-3 py-2.5 font-medium">Tax Diff</th>
                          <th className="text-left px-3 py-2.5 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sharedResult.b2cSummary.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                              No B2C supplies found in this reconciliation run.
                            </td>
                          </tr>
                        ) : (
                          sharedResult.b2cSummary.map((row) => (
                            <tr key={row.key} className="hover:bg-slate-50">
                              <td className="px-3 py-2.5 font-medium text-slate-900">{row.placeOfSupply}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{row.rateSlab}%</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(row.salesTaxable)}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(row.gstr1Taxable)}</td>
                              <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${Math.abs(row.taxableDiff) > 5 ? 'text-amber-700 font-semibold' : 'text-slate-600'}`}>
                                {fmtSignedInr(row.taxableDiff)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(row.salesTax)}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(row.gstr1Tax)}</td>
                              <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${Math.abs(row.taxDiff) > 5 ? 'text-rose-700 font-semibold' : 'text-slate-600'}`}>
                                {fmtSignedInr(row.taxDiff)}
                              </td>
                              <td className="px-3 py-2.5">
                                <span className={row.status === 'matched' ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'}>
                                  {row.status === 'matched' ? 'Matched' : 'Variance'}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* SUB-TAB 3: Credit & Debit Notes Comparison */}
              {subTab === 'cdn' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      Credit Notes reduce outward liability (shown negative); Debit Notes increase outward liability.
                    </span>
                    <span className="font-mono tabular-nums">
                      CN Variance: <strong>{fmtSignedInr(sharedResult.summary.bucketCounts.CREDIT_NOTE.variance)}</strong>
                      {' · '}
                      DN Variance: <strong>{fmtSignedInr(sharedResult.summary.bucketCounts.DEBIT_NOTE.variance)}</strong>
                    </span>
                  </div>
                  <DataTable
                    data={cdnItems}
                    columns={ledgerColumns}
                    emptyTitle="No credit or debit notes"
                    emptyDescription="No Credit Notes or Debit Notes in this dataset."
                  />
                </div>
              )}

              {/* SUB-TAB 4: Export Invoices Comparison */}
              {subTab === 'exports' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-500">
                    Export invoices categorized automatically into WPAY (with IGST payment) and WOPAY (under LUT, 0% tax).
                  </p>
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="text-left px-3 py-2.5 font-medium">Export Type</th>
                          <th className="text-left px-3 py-2.5 font-medium">Overseas Customer</th>
                          <th className="text-left px-3 py-2.5 font-medium">Sales / GSTR-1 Inv</th>
                          <th className="text-right px-3 py-2.5 font-medium">Sales Taxable</th>
                          <th className="text-right px-3 py-2.5 font-medium">GSTR-1 Taxable</th>
                          <th className="text-right px-3 py-2.5 font-medium">Sales IGST</th>
                          <th className="text-right px-3 py-2.5 font-medium">GSTR-1 IGST</th>
                          <th className="text-left px-3 py-2.5 font-medium">Outcome</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {exportItems.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                              No export invoices detected in this dataset.
                            </td>
                          </tr>
                        ) : (
                          exportItems.map((ex) => {
                            const expType = ex.salesRow?.exportType || ex.gstr1Row?.exportType || (ex.salesIgst > 0 || ex.gstr1Igst > 0 ? 'WPAY' : 'WOPAY');
                            return (
                              <tr key={ex.id} className="hover:bg-slate-50">
                                <td className="px-3 py-2.5 font-mono font-medium text-slate-900">
                                  {expType === 'WPAY' ? 'WPAY (With Tax)' : 'WOPAY (LUT)'}
                                </td>
                                <td className="px-3 py-2.5 text-slate-900">{ex.customerName}</td>
                                <td className="px-3 py-2.5 font-mono">
                                  {ex.salesInvoiceNo} / {ex.gstr1InvoiceNo}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(ex.salesTaxable)}</td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(ex.gstr1Taxable)}</td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(ex.salesIgst)}</td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(ex.gstr1Igst)}</td>
                                <td className="px-3 py-2.5">
                                  <span className={ex.outcome === 'matched' ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'}>
                                    {ex.outcome === 'matched' ? 'Matched' : ex.suggestedAction}
                                  </span>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* SUB-TAB 5: HSN Summary Comparison */}
              {subTab === 'hsn' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-500">
                    Table 12 HSN / SAC-wise outward summary comparing Sales Register against GSTR-1 totals.
                  </p>
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="text-left px-3 py-2.5 font-medium">HSN / SAC</th>
                          <th className="text-right px-3 py-2.5 font-medium">Count (SR / 1)</th>
                          <th className="text-right px-3 py-2.5 font-medium">Sales Taxable</th>
                          <th className="text-right px-3 py-2.5 font-medium">GSTR-1 Taxable</th>
                          <th className="text-right px-3 py-2.5 font-medium">Taxable Diff</th>
                          <th className="text-right px-3 py-2.5 font-medium">Sales Tax</th>
                          <th className="text-right px-3 py-2.5 font-medium">GSTR-1 Tax</th>
                          <th className="text-right px-3 py-2.5 font-medium">Tax Diff</th>
                          <th className="text-left px-3 py-2.5 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sharedResult.hsnSummary.map((h) => (
                          <tr key={h.hsnCode} className="hover:bg-slate-50">
                            <td className="px-3 py-2.5 font-mono font-semibold text-slate-900">{h.hsnCode}</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">
                              {h.salesCount} / {h.gstr1Count}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(h.salesTaxable)}</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(h.gstr1Taxable)}</td>
                            <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${Math.abs(h.taxableDiff) > 5 ? 'text-amber-700 font-semibold' : 'text-slate-600'}`}>
                              {fmtSignedInr(h.taxableDiff)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(h.salesTotalTax)}</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(h.gstr1TotalTax)}</td>
                            <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${Math.abs(h.taxDiff) > 5 ? 'text-rose-700 font-semibold' : 'text-slate-600'}`}>
                              {fmtSignedInr(h.taxDiff)}
                            </td>
                            <td className="px-3 py-2.5">
                              <span className={h.status === 'matched' ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'}>
                                {h.status === 'matched' ? 'Matched' : 'Variance'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* SUB-TAB 6: Tax Liability & Month-wise Comparison */}
              {subTab === 'tax_monthly' && (
                <div className="space-y-6">
                  {/* Tax Head Liability Table */}
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Tax Liability Comparison (Sales Register vs GSTR-1)
                    </h3>
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="text-left px-3 py-2.5 font-medium">Tax Head</th>
                            <th className="text-right px-3 py-2.5 font-medium">Sales Register (Books)</th>
                            <th className="text-right px-3 py-2.5 font-medium">GSTR-1 Filed</th>
                            <th className="text-right px-3 py-2.5 font-medium">Variance (Books - GSTR-1)</th>
                            <th className="text-left px-3 py-2.5 font-medium">Assessment</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sharedResult.taxHeadSummary.map((row) => (
                            <tr
                              key={row.head}
                              className={row.head === 'Total Tax' ? 'bg-slate-50 font-semibold' : 'hover:bg-slate-50'}
                            >
                              <td className="px-3 py-2.5 text-slate-900">{row.head}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(row.salesRegister)}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(row.gstr1)}</td>
                              <td
                                className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                                  Math.abs(row.variance) > 5 ? 'text-rose-700 font-semibold' : 'text-emerald-700'
                                }`}
                              >
                                {fmtSignedInr(row.variance)}
                              </td>
                              <td className="px-3 py-2.5 text-slate-600">
                                {row.status === 'matched'
                                  ? 'Reconciled'
                                  : row.status === 'excess_in_books'
                                  ? 'Higher in Books — check unreported sales in GSTR-1'
                                  : 'Higher in GSTR-1 — verify excess reporting or credit notes'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Month-wise Sales Comparison + Visual Bar Chart */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Month-wise Sales Comparison
                    </h3>
                    {sharedResult.monthSummary.length > 0 && (
                      <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                        <div className="flex items-center gap-4 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-3 h-2.5 rounded-xs bg-teal-700 inline-block" />
                            Sales Register Taxable
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-3 h-2.5 rounded-xs bg-slate-400 inline-block" />
                            GSTR-1 Taxable
                          </span>
                        </div>
                        <div className="space-y-2.5">
                          {sharedResult.monthSummary.map((m) => {
                            const srPct = Math.min(100, Math.round((Math.abs(m.salesTaxable) / maxMonthTaxable) * 100));
                            const g1Pct = Math.min(100, Math.round((Math.abs(m.gstr1Taxable) / maxMonthTaxable) * 100));
                            return (
                              <div key={m.monthKey} className="grid grid-cols-12 items-center gap-3 text-xs">
                                <div className="col-span-2 font-mono font-medium text-slate-800">{m.monthKey}</div>
                                <div className="col-span-7 space-y-1">
                                  <div className="h-2.5 bg-slate-100 rounded-xs overflow-hidden">
                                    <div className="h-full bg-teal-700" style={{ width: `${srPct}%` }} />
                                  </div>
                                  <div className="h-2.5 bg-slate-100 rounded-xs overflow-hidden">
                                    <div className="h-full bg-slate-400" style={{ width: `${g1Pct}%` }} />
                                  </div>
                                </div>
                                <div className="col-span-3 text-right font-mono tabular-nums">
                                  <div className="text-slate-900">{fmtInr(m.salesTaxable)}</div>
                                  <div className="text-[11px] text-slate-500">1: {fmtInr(m.gstr1Taxable)}</div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="text-left px-3 py-2.5 font-medium">Month</th>
                            <th className="text-right px-3 py-2.5 font-medium">Docs (SR / 1)</th>
                            <th className="text-right px-3 py-2.5 font-medium">Sales Taxable</th>
                            <th className="text-right px-3 py-2.5 font-medium">GSTR-1 Taxable</th>
                            <th className="text-right px-3 py-2.5 font-medium">Sales Tax</th>
                            <th className="text-right px-3 py-2.5 font-medium">GSTR-1 Tax</th>
                            <th className="text-right px-3 py-2.5 font-medium">Tax Variance</th>
                            <th className="text-right px-3 py-2.5 font-medium">Missing / Rate Diff</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sharedResult.monthSummary.map((m) => (
                            <tr key={m.monthKey} className="hover:bg-slate-50">
                              <td className="px-3 py-2.5 font-mono font-medium text-slate-900">{m.monthKey}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">
                                {m.salesCount} / {m.gstr1Count}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(m.salesTaxable)}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(m.gstr1Taxable)}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(m.salesTax)}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(m.gstr1Tax)}</td>
                              <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${Math.abs(m.taxDiff) > 5 ? 'text-rose-700 font-semibold' : 'text-emerald-700'}`}>
                                {fmtSignedInr(m.taxDiff)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">
                                {m.missingCount} / {m.rateMismatchCount}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
