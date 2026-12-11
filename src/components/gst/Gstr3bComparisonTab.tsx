import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BookOpenCheck,
  CalendarRange,
  CheckCircle2,
  Download,
  FileWarning,
  Loader2,
  RotateCcw,
  Save,
  Scale,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  FINANCIAL_YEARS,
  type Client,
  type GstImportBatch,
  type Gstr1ReconciliationResult,
  type Gstr3bSnapshotRecord,
  type GstReconciliationResult,
  type GstValueProvenance,
} from '../../types';
import {
  buildDefault3bInputs,
  computeGstr3bComparison,
  getPreviousReturnPeriod,
  resolveBaselineSources,
  type Gstr3bEditableInputs,
} from '../../lib/gstr3bAnalytics';
import { exportGstr3bComparisonExcel } from '../../lib/api';

interface Gstr3bComparisonTabProps {
  clients: Client[];
  gstBatches: GstImportBatch[];
  selectedFy: string;
  onSelectFy: (fy: string) => void;
  selectedClientId: string;
  onSelectClientId: (clientId: string) => void;
  gstr1Result: Gstr1ReconciliationResult | null;
  gstr2bResult: GstReconciliationResult | null;
  gst3bSnapshots: Gstr3bSnapshotRecord[];
  onUpsertSnapshot: (
    client: Client,
    existingSnapshotId: string | undefined,
    input: Omit<
      Gstr3bSnapshotRecord,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onDeleteSnapshot: (snapshotId: string) => Promise<void>;
}

type Gstr3bSubTab =
  | 'gstr1_vs_3b'
  | 'gstr2b_vs_3b'
  | 'utilization_payment'
  | 'books_vs_returns'
  | 'previous_month'
  | 'exceptions';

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

/**
 * Unboxed, crisp typographic provenance label (zero static pills) clearly distinguishing
 * Imported vs Calculated vs Manual values everywhere in GSTR-3B comparison.
 */
const ProvenanceTag: React.FC<{ provenance: GstValueProvenance }> = ({ provenance }) => {
  if (provenance === 'imported') {
    return <span className="text-[11px] font-medium text-teal-700">Imported</span>;
  }
  if (provenance === 'manual') {
    return <span className="text-[11px] font-semibold text-amber-700">Manual</span>;
  }
  return <span className="text-[11px] font-medium text-slate-500">Calculated</span>;
};

export const Gstr3bComparisonTab: React.FC<Gstr3bComparisonTabProps> = ({
  clients,
  gstBatches,
  selectedFy,
  onSelectFy,
  selectedClientId,
  onSelectClientId,
  gstr1Result,
  gstr2bResult,
  gst3bSnapshots,
  onUpsertSnapshot,
  onDeleteSnapshot,
}) => {
  const [selectedGstin, setSelectedGstin] = useState<string>('');
  const [returnPeriod, setReturnPeriod] = useState<string>('2026-04');
  const [useSampleMode, setUseSampleMode] = useState<boolean>(false);
  const [subTab, setSubTab] = useState<Gstr3bSubTab>('gstr1_vs_3b');
  const [saving, setSaving] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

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

  const clientSnapshots = useMemo(
    () =>
      gst3bSnapshots.filter((s) => !activeClient || s.clientId === activeClient.id),
    [gst3bSnapshots, activeClient]
  );

  const currentSavedSnapshot = useMemo(
    () =>
      clientSnapshots.find(
        (s) => s.returnPeriod === returnPeriod && s.financialYear === selectedFy
      ) || null,
    [clientSnapshots, returnPeriod, selectedFy]
  );

  const prevPeriodKey = useMemo(() => getPreviousReturnPeriod(returnPeriod), [returnPeriod]);
  const previousSnapshot = useMemo(
    () => clientSnapshots.find((s) => s.returnPeriod === prevPeriodKey) || null,
    [clientSnapshots, prevPeriodKey]
  );

  const baselines = useMemo(
    () =>
      resolveBaselineSources({
        clientId: activeClient?.id || '',
        returnPeriod,
        gstBatches,
        gstr1Result,
        gstr2bResult,
        useSampleMode,
      }),
    [activeClient?.id, returnPeriod, gstBatches, gstr1Result, gstr2bResult, useSampleMode]
  );

  const [inputs, setInputs] = useState<Gstr3bEditableInputs>(() =>
    buildDefault3bInputs({
      savedSnapshot: currentSavedSnapshot,
      baselines,
      useSampleVariance: !currentSavedSnapshot && !baselines.gstr3bImported,
    })
  );

  // Re-initialize when client, period, saved snapshot, or baseline mode changes
  useEffect(() => {
    setInputs(
      buildDefault3bInputs({
        savedSnapshot: currentSavedSnapshot,
        baselines,
        useSampleVariance: !currentSavedSnapshot && !baselines.gstr3bImported,
      })
    );
  }, [activeClient?.id, returnPeriod, selectedFy, currentSavedSnapshot?.id, useSampleMode, gstr1Result?.generatedAt, gstr2bResult?.generatedAt]);

  const setManualNumber = (field: keyof Gstr3bEditableInputs, rawVal: string) => {
    const parsed = Number(rawVal);
    const clean = Number.isFinite(parsed) ? round2(parsed) : 0;
    setInputs((prev) => ({
      ...prev,
      [field]: clean,
      fieldProvenance: {
        ...prev.fieldProvenance,
        [field]: 'manual',
      },
    }));
  };

  const handleResetToAuto = () => {
    setInputs(
      buildDefault3bInputs({
        savedSnapshot: null,
        baselines,
        useSampleVariance: false,
      })
    );
    setFeedback({
      type: 'success',
      text: 'Reset GSTR-3B working figures to Imported / Calculated baselines.',
    });
  };

  const analytics = useMemo(
    () =>
      computeGstr3bComparison({
        returnPeriod,
        inputs,
        baselines,
        previousSnapshot,
      }),
    [returnPeriod, inputs, baselines, previousSnapshot]
  );

  const handleSaveSnapshot = async () => {
    if (!activeClient) {
      setFeedback({ type: 'error', text: 'Select a client profile before saving a GSTR-3B snapshot.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await onUpsertSnapshot(activeClient, currentSavedSnapshot?.id, {
        gstin: selectedGstin || activeClient.gstRegistrations?.[0]?.gstin || '',
        financialYear: selectedFy,
        returnPeriod,
        status: inputs.status,
        outwardTaxable3b: inputs.outwardTaxable3b,
        outwardIgst3b: inputs.outwardIgst3b,
        outwardCgst3b: inputs.outwardCgst3b,
        outwardSgst3b: inputs.outwardSgst3b,
        outwardCess3b: inputs.outwardCess3b,
        rcmTaxable3b: inputs.rcmTaxable3b,
        rcmTax3b: inputs.rcmTax3b,
        itcGrossIgst3b: inputs.itcGrossIgst3b,
        itcGrossCgst3b: inputs.itcGrossCgst3b,
        itcGrossSgst3b: inputs.itcGrossSgst3b,
        itcGrossCess3b: inputs.itcGrossCess3b,
        itcReversedIgst3b: inputs.itcReversedIgst3b,
        itcReversedCgst3b: inputs.itcReversedCgst3b,
        itcReversedSgst3b: inputs.itcReversedSgst3b,
        itcReversedCess3b: inputs.itcReversedCess3b,
        openingCreditIgst: inputs.openingCreditIgst,
        openingCreditCgst: inputs.openingCreditCgst,
        openingCreditSgst: inputs.openingCreditSgst,
        openingCreditCess: inputs.openingCreditCess,
        interestPaid: inputs.interestPaid,
        lateFeePaid: inputs.lateFeePaid,
        manualCashIgst: inputs.manualCashIgst,
        manualCashCgst: inputs.manualCashCgst,
        manualCashSgst: inputs.manualCashSgst,
        manualCashCess: inputs.manualCashCess,
        useManualCashPayment: inputs.useManualCashPayment,
        gstr1Taxable: baselines.gstr1.taxable,
        gstr1TotalTax: baselines.gstr1.totalTax,
        salesBooksTaxable: baselines.salesBooks.taxable,
        salesBooksTotalTax: baselines.salesBooks.totalTax,
        gstr2bTotalItc: baselines.gstr2b.totalTax,
        purchaseBooksTotalItc: baselines.purchaseBooks.totalTax,
        fieldProvenance: inputs.fieldProvenance,
        notes: inputs.notes,
      });
      setFeedback({
        type: 'success',
        text: `Saved GSTR-3B working sheet for ${returnPeriod} (available for future previous-month comparisons).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save GSTR-3B snapshot.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    setFeedback(null);
    try {
      await exportGstr3bComparisonExcel(
        {
          clientName: activeClient?.name || 'GST Client',
          gstin: selectedGstin || activeClient?.gstRegistrations?.[0]?.gstin || '',
          financialYear: selectedFy,
          returnPeriod,
          outwardComparisonRows: analytics.outwardRows,
          itcComparisonRows: analytics.itcRows,
          utilizationRows: analytics.utilizationRows,
          previousMonthRows: analytics.previousMonthRows,
          exceptions: analytics.exceptions,
        },
        activeClient?.name || 'GST_Client',
        returnPeriod
      );
      setFeedback({
        type: 'success',
        text: 'Downloaded GSTR-3B Comparison & Exception Report Excel pack with value provenance.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to export GSTR-3B Excel report.',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteSaved = async (snapId: string) => {
    setDeletingId(snapId);
    try {
      await onDeleteSnapshot(snapId);
    } finally {
      setDeletingId(null);
    }
  };

  const manualFieldCount = analytics.provenanceCounts.manual;
  const importedFieldCount = analytics.provenanceCounts.imported;
  const calculatedFieldCount = analytics.provenanceCounts.calculated;

  const maxMomVal = useMemo(
    () =>
      Math.max(
        1,
        ...analytics.previousMonthRows.map((r) => Math.max(Math.abs(r.previousValue), Math.abs(r.currentValue)))
      ),
    [analytics.previousMonthRows]
  );

  return (
    <div className="space-y-5">
      {/* Header & Provenance Governance Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              GSTR-3B Comparison, ITC Utilization &amp; Exception Report
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare GSTR-1 vs GSTR-3B, GSTR-2B vs ITC claimed, Books vs Returns, Section 49 / Rule 88A set-off, and month-over-month trends.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetToAuto}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Sync to Imported/Auto
            </button>
            <button
              type="button"
              onClick={handleSaveSnapshot}
              disabled={saving || !activeClient}
              className="px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              {currentSavedSnapshot ? 'Update Saved Period' : 'Save Period Snapshot'}
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exporting}
              className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              Export Exception Pack
            </button>
          </div>
        </div>

        {/* Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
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
                <option value="">Primary GSTIN</option>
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
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Filing Status</label>
            <select
              value={inputs.status}
              onChange={(e) =>
                setInputs((prev) => ({
                  ...prev,
                  status: e.target.value as Gstr3bEditableInputs['status'],
                }))
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="draft">Draft Working</option>
              <option value="reviewed">CA Reviewed</option>
              <option value="filed">Filed on Portal</option>
            </select>
          </div>
        </div>

        {/* Explicit Value Provenance Key (Imported / Calculated / Manual) */}
        <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-slate-700">
            <span className="font-semibold text-slate-900">Value Provenance:</span>
            <span>
              <strong className="text-teal-700">Imported</strong> — pulled from uploaded GST/Books batch ({importedFieldCount} fields)
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-slate-600">Calculated</strong> — auto-computed formula / Rule 88A ({calculatedFieldCount} fields)
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-amber-700">Manual</strong> — entered or overridden by CA ({manualFieldCount} fields)
            </span>
          </div>
          <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={useSampleMode}
              onChange={(e) => setUseSampleMode(e.target.checked)}
              className="rounded border-slate-300 text-teal-700"
            />
            Use sample baseline figures
          </label>
        </div>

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

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>GSTR-3B Output Tax</span>
            <ProvenanceTag provenance="calculated" />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            {fmtInr(analytics.kpis.outwardTax3b)}
          </div>
          <div className={`text-[11px] font-mono tabular-nums mt-0.5 ${Math.abs(analytics.kpis.diff1vs3b) > 5 ? 'text-rose-700' : 'text-emerald-700'}`}>
            vs GSTR-1: {fmtSignedInr(analytics.kpis.diff1vs3b)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Net ITC (Table 4C)</span>
            <ProvenanceTag provenance="calculated" />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            {fmtInr(analytics.kpis.netItc3b)}
          </div>
          <div className={`text-[11px] font-mono tabular-nums mt-0.5 ${analytics.kpis.diff3bVs2b > 5 ? 'text-rose-700' : 'text-slate-600'}`}>
            vs 2B: {fmtSignedInr(analytics.kpis.diff3bVs2b)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>ITC Utilized (Rule 88A)</span>
            <ProvenanceTag provenance={inputs.useManualCashPayment ? 'manual' : 'calculated'} />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-teal-800 mt-1">
            {fmtInr(analytics.kpis.totalItcUtilized)}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
            Closing Credit: {fmtInr(analytics.kpis.closingCreditTotal)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Cash Outflow</span>
            <ProvenanceTag provenance={inputs.useManualCashPayment ? 'manual' : 'calculated'} />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            {fmtInr(analytics.kpis.totalCashOutflow)}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
            Tax: {fmtInr(analytics.kpis.totalCashPayable)} + Int/Fee
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Exceptions Flagged</span>
            <ProvenanceTag provenance="calculated" />
          </div>
          <div
            className={`text-lg font-bold font-mono tabular-nums mt-1 ${
              analytics.exceptions.some((e) => e.severity === 'high')
                ? 'text-rose-700'
                : analytics.exceptions.length > 0
                ? 'text-amber-700'
                : 'text-emerald-700'
            }`}
          >
            {analytics.exceptions.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {analytics.exceptions.filter((e) => e.severity === 'high').length} high priority
          </div>
        </div>
      </div>

      {/* Main Comparison Card */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="px-5 pt-4 border-b border-slate-200 flex items-center gap-5 overflow-x-auto">
          {(
            [
              { id: 'gstr1_vs_3b', label: 'GSTR-1 vs GSTR-3B', icon: Scale },
              { id: 'gstr2b_vs_3b', label: 'GSTR-2B vs ITC Claimed', icon: ArrowUpDown },
              { id: 'utilization_payment', label: 'ITC Utilization & Payment', icon: Wallet },
              { id: 'books_vs_returns', label: 'Books vs Returns', icon: BookOpenCheck },
              { id: 'previous_month', label: 'Previous Month', icon: CalendarRange },
              { id: 'exceptions', label: `Exception Report (${analytics.exceptions.length})`, icon: FileWarning },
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

        <div className="p-5">
          {/* SUB-TAB 1: GSTR-1 vs GSTR-3B & Outward Tax Liability */}
          {subTab === 'gstr1_vs_3b' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Edit any GSTR-3B Table 3.1 value directly — edited figures are automatically marked <strong className="text-amber-700">Manual</strong>.
                </span>
                <span>
                  GSTR-1 source: <strong>{baselines.gstr1.sourceLabel}</strong>
                </span>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-3 py-2.5 font-medium">Outward Head (Table 3.1)</th>
                      <th className="text-right px-3 py-2.5 font-medium">Sales Books ₹</th>
                      <th className="text-right px-3 py-2.5 font-medium">GSTR-1 Filed ₹</th>
                      <th className="text-right px-3 py-2.5 font-medium">GSTR-3B Declared ₹ (Editable)</th>
                      <th className="text-left px-3 py-2.5 font-medium">3B Source</th>
                      <th className="text-right px-3 py-2.5 font-medium">Diff (GSTR-1 - 3B)</th>
                      <th className="text-right px-3 py-2.5 font-medium">Diff (Books - 3B)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.outwardRows.map((row) => {
                      const fieldMap: Partial<Record<typeof row.head, keyof Gstr3bEditableInputs>> = {
                        'Taxable Value': 'outwardTaxable3b',
                        IGST: 'outwardIgst3b',
                        CGST: 'outwardCgst3b',
                        SGST: 'outwardSgst3b',
                        Cess: 'outwardCess3b',
                      };
                      const editableKey = fieldMap[row.head];
                      const isTotal = row.head === 'Total Outward Tax';
                      return (
                        <tr key={row.head} className={isTotal ? 'bg-slate-50 font-semibold' : 'hover:bg-slate-50'}>
                          <td className="px-3 py-2.5 text-slate-900">{row.head}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            <div>{fmtInr(row.salesBooks)}</div>
                            <ProvenanceTag provenance={row.salesBooksProv} />
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            <div>{fmtInr(row.gstr1)}</div>
                            <ProvenanceTag provenance={row.gstr1Prov} />
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {editableKey ? (
                              <input
                                type="number"
                                step="0.01"
                                value={inputs[editableKey] as number}
                                onChange={(e) => setManualNumber(editableKey, e.target.value)}
                                className="w-32 text-right font-mono tabular-nums rounded-md border border-slate-300 bg-white px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-teal-600"
                              />
                            ) : (
                              <span>{fmtInr(row.gstr3b)}</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <ProvenanceTag provenance={row.gstr3bProv} />
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                              Math.abs(row.diff1vs3b) > 5 ? 'text-rose-700 font-semibold' : 'text-emerald-700'
                            }`}
                          >
                            <div>{fmtSignedInr(row.diff1vs3b)}</div>
                            <ProvenanceTag provenance="calculated" />
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                              Math.abs(row.diffBooksVs3b) > 5 ? 'text-amber-700 font-semibold' : 'text-emerald-700'
                            }`}
                          >
                            <div>{fmtSignedInr(row.diffBooksVs3b)}</div>
                            <ProvenanceTag provenance="calculated" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Reverse Charge Table 3.1(d) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div className="border border-slate-200 rounded-lg p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">
                      Inward Supplies Liable to Reverse Charge — Table 3.1(d)
                    </span>
                    <ProvenanceTag provenance={inputs.fieldProvenance.rcmTax3b || 'calculated'} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">RCM Taxable Value (₹)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={inputs.rcmTaxable3b}
                        onChange={(e) => setManualNumber('rcmTaxable3b', e.target.value)}
                        className="w-full font-mono text-xs rounded-md border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">RCM Tax Payable in Cash (₹)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={inputs.rcmTax3b}
                        onChange={(e) => setManualNumber('rcmTax3b', e.target.value)}
                        className="w-full font-mono text-xs rounded-md border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                </div>
                <div className="border border-slate-200 rounded-lg p-4 space-y-2">
                  <label className="block text-xs font-semibold text-slate-900">CA Working Notes</label>
                  <textarea
                    rows={2}
                    value={inputs.notes}
                    onChange={(e) => setInputs((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="Document reason for GSTR-1 vs 3B differences, DRC-03 payments, or credit adjustments..."
                    className="w-full text-xs rounded-md border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SUB-TAB 2: GSTR-2B vs ITC Claimed in GSTR-3B */}
          {subTab === 'gstr2b_vs_3b' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Compare GSTR-2B auto-populated credit against Gross ITC (Table 4A), Reversals (Table 4B), and Net ITC (Table 4C).
                </span>
                <span>
                  GSTR-2B source: <strong>{baselines.gstr2b.sourceLabel}</strong>
                </span>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-3 py-2.5 font-medium">Tax Head</th>
                      <th className="text-right px-3 py-2.5 font-medium">Purchase Books ₹</th>
                      <th className="text-right px-3 py-2.5 font-medium">GSTR-2B Available ₹</th>
                      <th className="text-right px-3 py-2.5 font-medium">3B Gross ITC (4A)</th>
                      <th className="text-right px-3 py-2.5 font-medium">3B Reversals (4B)</th>
                      <th className="text-right px-3 py-2.5 font-medium">3B Net ITC (4C)</th>
                      <th className="text-right px-3 py-2.5 font-medium">Diff (3B - 2B)</th>
                      <th className="text-right px-3 py-2.5 font-medium">Diff (Books - 3B)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.itcRows.map((row) => {
                      const grossKeyMap: Partial<Record<typeof row.head, keyof Gstr3bEditableInputs>> = {
                        IGST: 'itcGrossIgst3b',
                        CGST: 'itcGrossCgst3b',
                        SGST: 'itcGrossSgst3b',
                        Cess: 'itcGrossCess3b',
                      };
                      const revKeyMap: Partial<Record<typeof row.head, keyof Gstr3bEditableInputs>> = {
                        IGST: 'itcReversedIgst3b',
                        CGST: 'itcReversedCgst3b',
                        SGST: 'itcReversedSgst3b',
                        Cess: 'itcReversedCess3b',
                      };
                      const gKey = grossKeyMap[row.head];
                      const rKey = revKeyMap[row.head];
                      const isTotal = row.head === 'Total ITC';
                      return (
                        <tr key={row.head} className={isTotal ? 'bg-slate-50 font-semibold' : 'hover:bg-slate-50'}>
                          <td className="px-3 py-2.5 text-slate-900">{row.head}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            <div>{fmtInr(row.purchaseBooks)}</div>
                            <ProvenanceTag provenance={row.purchaseBooksProv} />
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            <div>{fmtInr(row.gstr2b)}</div>
                            <ProvenanceTag provenance={row.gstr2bProv} />
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {gKey ? (
                              <div className="space-y-0.5">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={inputs[gKey] as number}
                                  onChange={(e) => setManualNumber(gKey, e.target.value)}
                                  className="w-28 text-right font-mono rounded-md border border-slate-300 px-2 py-1 text-xs"
                                />
                                <div>
                                  <ProvenanceTag provenance={inputs.fieldProvenance[gKey] || row.gstr3bProv} />
                                </div>
                              </div>
                            ) : (
                              fmtInr(row.gstr3bGross)
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {rKey ? (
                              <div className="space-y-0.5">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={inputs[rKey] as number}
                                  onChange={(e) => setManualNumber(rKey, e.target.value)}
                                  className="w-24 text-right font-mono rounded-md border border-slate-300 px-2 py-1 text-xs"
                                />
                                <div>
                                  <ProvenanceTag provenance={inputs.fieldProvenance[rKey] || 'calculated'} />
                                </div>
                              </div>
                            ) : (
                              fmtInr(row.gstr3bReversed)
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            <div>{fmtInr(row.gstr3bNet)}</div>
                            <ProvenanceTag provenance="calculated" />
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                              row.diff3bVs2b > 5 ? 'text-rose-700 font-semibold' : 'text-emerald-700'
                            }`}
                          >
                            <div>{fmtSignedInr(row.diff3bVs2b)}</div>
                            <ProvenanceTag provenance="calculated" />
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                              Math.abs(row.diffBooksVs3b) > 5 ? 'text-amber-700 font-semibold' : 'text-emerald-700'
                            }`}
                          >
                            <div>{fmtSignedInr(row.diffBooksVs3b)}</div>
                            <ProvenanceTag provenance="calculated" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB 3: ITC Utilization Analysis & Tax Payment Summary */}
          {subTab === 'utilization_payment' && (
            <div className="space-y-5">
              {/* Opening Credit Ledger + Interest & Late Fee Inputs */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-slate-900">
                      Opening Electronic Credit Ledger Balance (Brought Forward)
                    </h4>
                    <ProvenanceTag provenance={inputs.fieldProvenance.openingCreditIgst || 'calculated'} />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {(
                      [
                        { label: 'IGST (₹)', key: 'openingCreditIgst' },
                        { label: 'CGST (₹)', key: 'openingCreditCgst' },
                        { label: 'SGST (₹)', key: 'openingCreditSgst' },
                        { label: 'Cess (₹)', key: 'openingCreditCess' },
                      ] as const
                    ).map((f) => (
                      <div key={f.key}>
                        <label className="block text-[11px] text-slate-600 mb-1">{f.label}</label>
                        <input
                          type="number"
                          step="0.01"
                          value={inputs[f.key]}
                          onChange={(e) => setManualNumber(f.key, e.target.value)}
                          className="w-full font-mono text-xs rounded-md border border-slate-300 px-2 py-1.5"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-slate-900">
                      Interest, Late Fee &amp; Cash Payment Mode
                    </h4>
                    <ProvenanceTag provenance={inputs.useManualCashPayment ? 'manual' : 'calculated'} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">Interest Sec 50 (₹)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={inputs.interestPaid}
                        onChange={(e) => setManualNumber('interestPaid', e.target.value)}
                        className="w-full font-mono text-xs rounded-md border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">Late Fee Total (₹)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={inputs.lateFeePaid}
                        onChange={(e) => setManualNumber('lateFeePaid', e.target.value)}
                        className="w-full font-mono text-xs rounded-md border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inputs.useManualCashPayment}
                      onChange={(e) =>
                        setInputs((prev) => ({
                          ...prev,
                          useManualCashPayment: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-teal-700"
                    />
                    Override calculated cash tax payable with manual challan entries
                  </label>
                  {inputs.useManualCashPayment && (
                    <div className="grid grid-cols-4 gap-2 pt-1">
                      {(
                        [
                          { label: 'Cash IGST', key: 'manualCashIgst' },
                          { label: 'Cash CGST', key: 'manualCashCgst' },
                          { label: 'Cash SGST', key: 'manualCashSgst' },
                          { label: 'Cash Cess', key: 'manualCashCess' },
                        ] as const
                      ).map((f) => (
                        <div key={f.key}>
                          <label className="block text-[10px] text-amber-700 mb-0.5">{f.label}</label>
                          <input
                            type="number"
                            step="0.01"
                            value={inputs[f.key]}
                            onChange={(e) => setManualNumber(f.key, e.target.value)}
                            className="w-full font-mono text-xs rounded-md border border-amber-300 bg-amber-50/40 px-2 py-1"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Statutory Rule 88A ITC Utilization & Table 6.1 Tax Payment Matrix */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900">
                    ITC Utilization Analysis &amp; Table 6.1 Tax Payment Summary (Section 49 / Rule 88A)
                  </h4>
                  <span className="text-xs text-slate-500">
                    IGST credit is exhausted first against IGST, then CGST &amp; SGST before domestic credits; RCM tax is paid in cash.
                  </span>
                </div>
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="text-left px-3 py-2.5 font-medium">Head</th>
                        <th className="text-right px-3 py-2.5 font-medium">Liability (incl. RCM)</th>
                        <th className="text-right px-3 py-2.5 font-medium">Avail. Credit</th>
                        <th className="text-right px-3 py-2.5 font-medium">Via IGST</th>
                        <th className="text-right px-3 py-2.5 font-medium">Via CGST</th>
                        <th className="text-right px-3 py-2.5 font-medium">Via SGST</th>
                        <th className="text-right px-3 py-2.5 font-medium">Total ITC Used</th>
                        <th className="text-right px-3 py-2.5 font-medium">Cash Tax</th>
                        <th className="text-right px-3 py-2.5 font-medium">Int. / Fee</th>
                        <th className="text-right px-3 py-2.5 font-medium">Total Cash</th>
                        <th className="text-right px-3 py-2.5 font-medium">Closing Credit</th>
                        <th className="text-left px-3 py-2.5 font-medium">Source</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {analytics.utilizationRows.map((u) => (
                        <tr
                          key={u.head}
                          className={u.head === 'Total' ? 'bg-slate-50 font-semibold' : 'hover:bg-slate-50'}
                        >
                          <td className="px-3 py-2.5 text-slate-900">{u.head}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(u.liability)}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">{fmtInr(u.availableCredit)}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(u.paidByIgstItc)}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(u.paidByCgstItc)}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(u.paidBySgstItc)}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-teal-800">{fmtInr(u.totalItcUtilized)}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fmtInr(u.cashTaxPayable)}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">{fmtInr(u.interestAndLateFee)}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 font-semibold">{fmtInr(u.totalCashOutflow)}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">{fmtInr(u.closingCreditBalance)}</td>
                          <td className="px-3 py-2.5">
                            <ProvenanceTag provenance={u.provenance} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SUB-TAB 4: Differences Between Books and Returns */}
          {subTab === 'books_vs_returns' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-500">
                Consolidated three-way reconciliation bridging Accounting Books (Sales &amp; Purchase Registers) to GST Portal Returns (GSTR-1, GSTR-2B, and GSTR-3B).
              </p>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-3 py-2.5 font-medium">Reconciliation Stream</th>
                      <th className="text-right px-3 py-2.5 font-medium">Accounting Books ₹</th>
                      <th className="text-right px-3 py-2.5 font-medium">GSTR-1 / GSTR-2B ₹</th>
                      <th className="text-right px-3 py-2.5 font-medium">GSTR-3B Return ₹</th>
                      <th className="text-right px-3 py-2.5 font-medium">Books vs GSTR-3B Diff</th>
                      <th className="text-right px-3 py-2.5 font-medium">Return vs Return Diff</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr className="hover:bg-slate-50">
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-900">Outward Taxable Turnover</div>
                        <div className="text-[11px] text-slate-500">Sales Register vs GSTR-1 vs GSTR-3B Table 3.1</div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div>{fmtInr(baselines.salesBooks.taxable)}</div>
                        <ProvenanceTag provenance={baselines.salesBooks.provenance} />
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div>{fmtInr(baselines.gstr1.taxable)}</div>
                        <ProvenanceTag provenance={baselines.gstr1.provenance} />
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div>{fmtInr(inputs.outwardTaxable3b)}</div>
                        <ProvenanceTag provenance={inputs.fieldProvenance.outwardTaxable3b || 'calculated'} />
                      </td>
                      <td className={`px-3 py-3 text-right font-mono tabular-nums font-semibold ${Math.abs(baselines.salesBooks.taxable - inputs.outwardTaxable3b) > 10 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {fmtSignedInr(baselines.salesBooks.taxable - inputs.outwardTaxable3b)}
                      </td>
                      <td className={`px-3 py-3 text-right font-mono tabular-nums font-semibold ${Math.abs(baselines.gstr1.taxable - inputs.outwardTaxable3b) > 10 ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {fmtSignedInr(baselines.gstr1.taxable - inputs.outwardTaxable3b)}
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-900">Outward GST Liability</div>
                        <div className="text-[11px] text-slate-500">Sales Register Tax vs GSTR-1 Tax vs GSTR-3B Tax</div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div>{fmtInr(analytics.kpis.outwardTaxBooks)}</div>
                        <ProvenanceTag provenance={baselines.salesBooks.provenance} />
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div>{fmtInr(analytics.kpis.outwardTax1)}</div>
                        <ProvenanceTag provenance={baselines.gstr1.provenance} />
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div>{fmtInr(analytics.kpis.outwardTax3b)}</div>
                        <ProvenanceTag provenance="calculated" />
                      </td>
                      <td className={`px-3 py-3 text-right font-mono tabular-nums font-semibold ${Math.abs(analytics.kpis.booksVsReturnOutwardDiff) > 5 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {fmtSignedInr(analytics.kpis.booksVsReturnOutwardDiff)}
                      </td>
                      <td className={`px-3 py-3 text-right font-mono tabular-nums font-semibold ${Math.abs(analytics.kpis.diff1vs3b) > 5 ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {fmtSignedInr(analytics.kpis.diff1vs3b)}
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-900">Input Tax Credit (Inward)</div>
                        <div className="text-[11px] text-slate-500">Purchase Register ITC vs GSTR-2B vs GSTR-3B Net Table 4C</div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div>{fmtInr(analytics.kpis.itcBooks)}</div>
                        <ProvenanceTag provenance={baselines.purchaseBooks.provenance} />
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div>{fmtInr(analytics.kpis.itc2b)}</div>
                        <ProvenanceTag provenance={baselines.gstr2b.provenance} />
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div>{fmtInr(analytics.kpis.netItc3b)}</div>
                        <ProvenanceTag provenance="calculated" />
                      </td>
                      <td className={`px-3 py-3 text-right font-mono tabular-nums font-semibold ${Math.abs(analytics.kpis.booksVsReturnItcDiff) > 5 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {fmtSignedInr(analytics.kpis.booksVsReturnItcDiff)}
                      </td>
                      <td className={`px-3 py-3 text-right font-mono tabular-nums font-semibold ${analytics.kpis.diff3bVs2b > 5 ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {fmtSignedInr(analytics.kpis.diff3bVs2b)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB 5: Previous Month Comparison & Saved Snapshots */}
          {subTab === 'previous_month' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Comparing <strong>{returnPeriod}</strong> against prior period <strong>{prevPeriodKey}</strong>{' '}
                  {previousSnapshot ? '(loaded from saved Firestore snapshot)' : '(calculated prior-month baseline — save prior period to lock actuals)'}.
                </span>
              </div>

              {/* Clean Horizontal Comparison Bars */}
              <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex items-center gap-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-2.5 rounded-xs bg-slate-400 inline-block" />
                    Previous Month ({prevPeriodKey})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-2.5 rounded-xs bg-teal-700 inline-block" />
                    Current Month ({returnPeriod})
                  </span>
                </div>
                <div className="space-y-3">
                  {analytics.previousMonthRows.map((pm) => {
                    const prevPct = Math.min(100, Math.round((Math.abs(pm.previousValue) / maxMomVal) * 100));
                    const curPct = Math.min(100, Math.round((Math.abs(pm.currentValue) / maxMomVal) * 100));
                    return (
                      <div key={pm.metric} className="grid grid-cols-12 items-center gap-3 text-xs">
                        <div className="col-span-4 font-medium text-slate-800">{pm.metric}</div>
                        <div className="col-span-5 space-y-1">
                          <div className="h-2.5 bg-slate-100 rounded-xs overflow-hidden">
                            <div className="h-full bg-slate-400" style={{ width: `${prevPct}%` }} />
                          </div>
                          <div className="h-2.5 bg-slate-100 rounded-xs overflow-hidden">
                            <div className="h-full bg-teal-700" style={{ width: `${curPct}%` }} />
                          </div>
                        </div>
                        <div className="col-span-3 text-right font-mono tabular-nums">
                          <div className="text-slate-900 font-semibold">{pm.deltaPct}</div>
                          <div className="text-[11px] text-slate-500">{fmtSignedInr(pm.deltaAmount)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-3 py-2.5 font-medium">Metric</th>
                      <th className="text-right px-3 py-2.5 font-medium">Previous ({prevPeriodKey})</th>
                      <th className="text-right px-3 py-2.5 font-medium">Current ({returnPeriod})</th>
                      <th className="text-right px-3 py-2.5 font-medium">Change (₹)</th>
                      <th className="text-right px-3 py-2.5 font-medium">Change (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.previousMonthRows.map((pm) => (
                      <tr key={pm.metric} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-medium text-slate-900">{pm.metric}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          <div>{fmtInr(pm.previousValue)}</div>
                          <ProvenanceTag provenance={pm.previousProv} />
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          <div>{fmtInr(pm.currentValue)}</div>
                          <ProvenanceTag provenance={pm.currentProv} />
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          <div>{fmtSignedInr(pm.deltaAmount)}</div>
                          <ProvenanceTag provenance="calculated" />
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold ${
                            pm.deltaPctNumeric !== null && Math.abs(pm.deltaPctNumeric) >= 25
                              ? 'text-amber-700'
                              : 'text-slate-700'
                          }`}
                        >
                          {pm.deltaPct}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Saved GSTR-3B Snapshots History */}
              <div className="space-y-2 pt-2">
                <h4 className="text-xs font-semibold text-slate-900">
                  Saved Monthly GSTR-3B Snapshots ({clientSnapshots.length})
                </h4>
                {clientSnapshots.length === 0 ? (
                  <div className="text-xs text-slate-500 border border-slate-200 rounded-lg p-4">
                    No monthly snapshots saved for this client yet. Click &quot;Save Period Snapshot&quot; above to lock figures for future month-over-month comparisons.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="text-left px-3 py-2 font-medium">Period</th>
                          <th className="text-left px-3 py-2 font-medium">Status</th>
                          <th className="text-right px-3 py-2 font-medium">Outward Tax</th>
                          <th className="text-right px-3 py-2 font-medium">Net ITC</th>
                          <th className="text-right px-3 py-2 font-medium">Manual Fields</th>
                          <th className="text-right px-3 py-2 font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {clientSnapshots.map((s) => {
                          const outTax = round2(s.outwardIgst3b + s.outwardCgst3b + s.outwardSgst3b + s.outwardCess3b);
                          const netItc = round2(
                            s.itcGrossIgst3b - s.itcReversedIgst3b +
                              (s.itcGrossCgst3b - s.itcReversedCgst3b) +
                              (s.itcGrossSgst3b - s.itcReversedSgst3b) +
                              (s.itcGrossCess3b - s.itcReversedCess3b)
                          );
                          const manualCount = Object.values(s.fieldProvenance || {}).filter((v) => v === 'manual').length;
                          return (
                            <tr key={s.id} className="hover:bg-slate-50">
                              <td className="px-3 py-2 font-mono font-medium text-slate-900">
                                {s.returnPeriod} · FY {s.financialYear}
                              </td>
                              <td className="px-3 py-2 capitalize text-slate-700">{s.status}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtInr(outTax)}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtInr(netItc)}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700">{manualCount}</td>
                              <td className="px-3 py-2 text-right space-x-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectFy(s.financialYear);
                                    setReturnPeriod(s.returnPeriod);
                                  }}
                                  className="text-teal-700 hover:text-teal-900 font-medium cursor-pointer"
                                >
                                  Load
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSaved(s.id)}
                                  disabled={deletingId === s.id}
                                  className="text-rose-700 hover:text-rose-900 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                  title="Delete snapshot"
                                >
                                  <Trash2 className="w-3.5 h-3.5 inline" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUB-TAB 6: Automated Exception Report */}
          {subTab === 'exceptions' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-600">
                  Prioritized compliance exceptions across GSTR-1, GSTR-2B, GSTR-3B, accounting books, and prior month trends.
                </p>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={exporting}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  Download Exception Excel Report
                </button>
              </div>

              {analytics.exceptions.length === 0 ? (
                <div className="border border-emerald-200 bg-emerald-50 rounded-lg p-6 text-center space-y-1">
                  <CheckCircle2 className="w-6 h-6 text-emerald-700 mx-auto" />
                  <div className="text-sm font-semibold text-emerald-900">
                    No GSTR-3B Compliance Exceptions Detected
                  </div>
                  <p className="text-xs text-emerald-700">
                    GSTR-1 outward liability, GSTR-2B ITC, books totals, and Rule 88A tax payment are aligned.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="text-left px-3 py-2.5 font-medium">Severity</th>
                        <th className="text-left px-3 py-2.5 font-medium">Exception &amp; Provenance Context</th>
                        <th className="text-left px-3 py-2.5 font-medium">Comparison Pair</th>
                        <th className="text-right px-3 py-2.5 font-medium">Amount Impact</th>
                        <th className="text-left px-3 py-2.5 font-medium">Suggested Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {analytics.exceptions.map((ex) => (
                        <tr key={ex.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5">
                            <span
                              className={`font-semibold uppercase text-[11px] ${
                                ex.severity === 'high'
                                  ? 'text-rose-700'
                                  : ex.severity === 'medium'
                                  ? 'text-amber-700'
                                  : 'text-slate-600'
                              }`}
                            >
                              {ex.severity}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-slate-900">{ex.title}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">{ex.provenanceNote}</div>
                          </td>
                          <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{ex.comparisonPair}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-rose-700 whitespace-nowrap">
                            {fmtInr(ex.amountImpact)}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 max-w-[280px]">{ex.suggestedAction}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
