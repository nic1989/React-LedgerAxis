import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  History,
  Loader2,
  MailCheck,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  GST_EXCEPTION_CLASSIFICATION_MAP,
  type Client,
  type GstExceptionClassCode,
  type GstExceptionFollowUp,
  type GstFollowUpStatus,
  type GstReconciliationResult,
  type GstReconciliationRun,
} from '../../types';
import {
  buildExceptionAnalytics,
  type ClassifiedInvoiceException,
  type SupplierExceptionSummaryRow,
} from '../../lib/gstAnalytics';
import { exportGstExceptionAnalysisExcel } from '../../lib/api';
import { DataTable, type ColumnDef } from '../ui/DataTable';

interface GstExceptionAnalysisTabProps {
  clients: Client[];
  selectedClientId: string;
  onSelectClientId: (clientId: string) => void;
  selectedFy: string;
  reconciliationResult: GstReconciliationResult | null;
  runningSample: boolean;
  onRunQuickReconciliation: (forceSample: boolean) => Promise<void>;
  gstReconciliations: GstReconciliationRun[];
  followUps: GstExceptionFollowUp[];
  onCreateFollowUp: (
    client: Client,
    input: Omit<
      GstExceptionFollowUp,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onUpdateFollowUp: (
    followUpId: string,
    updates: Partial<
      Pick<
        GstExceptionFollowUp,
        | 'supplierContact'
        | 'status'
        | 'expectedResolutionPeriod'
        | 'followUpCount'
        | 'lastContactedDate'
        | 'notes'
      >
    >
  ) => Promise<void>;
  onDeleteFollowUp: (followUpId: string) => Promise<void>;
}

type ExceptionReportTab =
  | 'invoices'
  | 'suppliers'
  | 'months'
  | 'tax_summary'
  | 'followups'
  | 'history';

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function fmtInr(n: number): string {
  const val = round2(n);
  const sign = val < 0 ? '-' : '';
  return `${sign}₹${Math.abs(val).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtSignedInr(n: number): string {
  const val = round2(n);
  if (val === 0) return '₹0.00';
  return `${val > 0 ? '+' : '-'}₹${Math.abs(val).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const FOLLOWUP_STATUS_LABELS: Record<GstFollowUpStatus, string> = {
  pending: 'Pending outreach',
  supplier_contacted: 'Supplier contacted',
  promised_next_gstr1: 'Promised next GSTR-1',
  resolved: 'Resolved in 2B',
  written_off: 'Written off / Closed',
};

export const GstExceptionAnalysisTab: React.FC<GstExceptionAnalysisTabProps> = ({
  clients,
  selectedClientId,
  onSelectClientId,
  selectedFy,
  reconciliationResult,
  runningSample,
  onRunQuickReconciliation,
  gstReconciliations,
  followUps,
  onCreateFollowUp,
  onUpdateFollowUp,
  onDeleteFollowUp,
}) => {
  const [reportTab, setReportTab] = useState<ExceptionReportTab>('invoices');
  const [selectedExceptionFilter, setSelectedExceptionFilter] = useState<'all' | GstExceptionClassCode>('all');
  const [invoiceSearch, setInvoiceSearch] = useState<string>('');
  const [slabFilter, setSlabFilter] = useState<string>('all');
  const [followUpStatusFilter, setFollowUpStatusFilter] = useState<'all' | GstFollowUpStatus>('all');
  const [exporting, setExporting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busyFollowUpId, setBusyFollowUpId] = useState<string | null>(null);

  // Add Follow-up Modal state
  const [showAddFollowUp, setShowAddFollowUp] = useState<boolean>(false);
  const [formSupplierName, setFormSupplierName] = useState<string>('');
  const [formSupplierGstin, setFormSupplierGstin] = useState<string>('');
  const [formSupplierContact, setFormSupplierContact] = useState<string>('');
  const [formInvoiceNo, setFormInvoiceNo] = useState<string>('');
  const [formInvoiceDate, setFormInvoiceDate] = useState<string>('');
  const [formExceptionCode, setFormExceptionCode] = useState<GstExceptionClassCode>('invoice_absent_in_2b');
  const [formItcAtRisk, setFormItcAtRisk] = useState<string>('');
  const [formTaxableAmt, setFormTaxableAmt] = useState<string>('');
  const [formExpectedPeriod, setFormExpectedPeriod] = useState<string>('2026-05');
  const [formNotes, setFormNotes] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [submittingFollowUp, setSubmittingFollowUp] = useState<boolean>(false);

  const activeClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || clients[0] || null,
    [clients, selectedClientId]
  );

  const analytics = useMemo(
    () => (reconciliationResult ? buildExceptionAnalytics(reconciliationResult) : null),
    [reconciliationResult]
  );

  const clientFollowUps = useMemo(
    () => followUps.filter((f) => !activeClient || f.clientId === activeClient.id),
    [followUps, activeClient]
  );

  const clientHistoryRuns = useMemo(
    () =>
      gstReconciliations
        .filter((r) => !activeClient || r.clientId === activeClient.id)
        .sort((a, b) => a.returnPeriod.localeCompare(b.returnPeriod)),
    [gstReconciliations, activeClient]
  );

  const filteredInvoiceExceptions = useMemo(() => {
    if (!analytics) return [];
    const q = invoiceSearch.trim().toLowerCase();
    return analytics.invoiceExceptions.filter((ex) => {
      if (selectedExceptionFilter !== 'all' && ex.exceptionCode !== selectedExceptionFilter) return false;
      if (slabFilter !== 'all' && ex.taxRateSlab !== slabFilter) return false;
      if (!q) return true;
      return (
        ex.supplierName.toLowerCase().includes(q) ||
        ex.supplierGstin.toLowerCase().includes(q) ||
        ex.portalInvoiceNo.toLowerCase().includes(q) ||
        ex.booksInvoiceNo.toLowerCase().includes(q) ||
        ex.exceptionLabel.toLowerCase().includes(q) ||
        ex.suggestedAction.toLowerCase().includes(q)
      );
    });
  }, [analytics, selectedExceptionFilter, slabFilter, invoiceSearch]);

  const filteredFollowUps = useMemo(() => {
    return clientFollowUps.filter(
      (f) => followUpStatusFilter === 'all' || f.status === followUpStatusFilter
    );
  }, [clientFollowUps, followUpStatusFilter]);

  const openFollowUpsCount = useMemo(
    () => clientFollowUps.filter((f) => f.status !== 'resolved' && f.status !== 'written_off').length,
    [clientFollowUps]
  );

  const openFollowUpsItc = useMemo(
    () =>
      round2(
        clientFollowUps
          .filter((f) => f.status !== 'resolved' && f.status !== 'written_off')
          .reduce((s, f) => s + (f.itcAtRisk || 0), 0)
      ),
    [clientFollowUps]
  );

  // Recurring mismatch suppliers across persisted follow-ups
  const recurringSuppliers = useMemo(() => {
    const map = new Map<
      string,
      {
        supplierGstin: string;
        supplierName: string;
        periods: Set<string>;
        totalItems: number;
        openItems: number;
        resolvedItems: number;
        totalItc: number;
      }
    >();
    for (const f of clientFollowUps) {
      const key = f.supplierGstin || f.supplierName;
      const entry = map.get(key) || {
        supplierGstin: f.supplierGstin || '—',
        supplierName: f.supplierName,
        periods: new Set<string>(),
        totalItems: 0,
        openItems: 0,
        resolvedItems: 0,
        totalItc: 0,
      };
      entry.periods.add(f.returnPeriod);
      entry.totalItems += 1;
      if (f.status === 'resolved' || f.status === 'written_off') entry.resolvedItems += 1;
      else entry.openItems += 1;
      entry.totalItc = round2(entry.totalItc + (f.itcAtRisk || 0));
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.totalItc - a.totalItc);
  }, [clientFollowUps]);

  const openPrefilledFollowUp = (ex: {
    supplierName: string;
    supplierGstin: string;
    invoiceNumber: string;
    invoiceDate: string;
    exceptionCode: GstExceptionClassCode;
    itcAtRisk: number;
    taxableAmount: number;
    notes: string;
  }) => {
    setFormSupplierName(ex.supplierName);
    setFormSupplierGstin(ex.supplierGstin === '—' ? '' : ex.supplierGstin);
    setFormSupplierContact('');
    setFormInvoiceNo(ex.invoiceNumber === '—' ? '' : ex.invoiceNumber);
    setFormInvoiceDate(ex.invoiceDate === '—' ? '' : ex.invoiceDate);
    setFormExceptionCode(ex.exceptionCode);
    setFormItcAtRisk(String(round2(ex.itcAtRisk)));
    setFormTaxableAmt(String(round2(ex.taxableAmount)));
    setFormExpectedPeriod('2026-05');
    setFormNotes(ex.notes);
    setFormError('');
    setShowAddFollowUp(true);
  };

  const handleSubmitFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!activeClient) {
      setFormError('Select a client profile before creating a supplier follow-up.');
      return;
    }
    if (!formSupplierName.trim()) {
      setFormError('Supplier legal/trade name is required.');
      return;
    }
    const itcVal = Number(formItcAtRisk);
    if (Number.isNaN(itcVal)) {
      setFormError('Enter a valid numeric ITC at risk value.');
      return;
    }
    const meta = GST_EXCEPTION_CLASSIFICATION_MAP.find((m) => m.code === formExceptionCode)!;
    setSubmittingFollowUp(true);
    try {
      await onCreateFollowUp(activeClient, {
        gstin: reconciliationResult?.gstin || activeClient.gstRegistrations?.[0]?.gstin || '',
        financialYear: reconciliationResult?.financialYear || selectedFy,
        returnPeriod: reconciliationResult?.returnPeriod || '2026-04',
        supplierGstin: formSupplierGstin.trim().toUpperCase(),
        supplierName: formSupplierName.trim(),
        supplierContact: formSupplierContact.trim(),
        invoiceNumber: formInvoiceNo.trim(),
        invoiceDate: formInvoiceDate.trim(),
        exceptionCode: formExceptionCode,
        suggestedAction: meta.suggestedAction,
        itcAtRisk: round2(itcVal),
        taxableAmount: round2(Number(formTaxableAmt) || 0),
        status: 'pending',
        expectedResolutionPeriod: formExpectedPeriod.trim(),
        followUpCount: 0,
        lastContactedDate: '',
        notes: formNotes.trim(),
      });
      setShowAddFollowUp(false);
      setReportTab('followups');
      setFeedback({
        type: 'success',
        text: `Added "${formSupplierName.trim()}" (${meta.label}) to the Pending Supplier Follow-up list.`,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save supplier follow-up.');
    } finally {
      setSubmittingFollowUp(false);
    }
  };

  const handleCopyFollowUpBrief = async (f: GstExceptionFollowUp) => {
    const meta = GST_EXCEPTION_CLASSIFICATION_MAP.find((m) => m.code === f.exceptionCode);
    const text = `GST GSTR-2B Reconciliation Follow-up (${f.returnPeriod})\nClient: ${f.clientName} (${f.gstin || 'GSTIN'})\nSupplier: ${f.supplierName} (${f.supplierGstin || 'N/A'})\nInvoice: ${f.invoiceNumber || 'Multiple'} (${f.invoiceDate || 'N/A'})\nException: ${meta?.label || f.exceptionCode}\nAction Requested: ${f.suggestedAction}\nITC Impact: ${fmtInr(f.itcAtRisk)}\nPlease verify and report/amend in GSTR-1 for ${f.expectedResolutionPeriod || 'upcoming period'}.`;
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ type: 'success', text: `Copied supplier follow-up message for ${f.supplierName}.` });
    } catch {
      setFeedback({ type: 'error', text: 'Clipboard copy is unavailable in this browser context.' });
    }
  };

  const handleExportWorkbook = async () => {
    if (!analytics || !reconciliationResult) return;
    setExporting(true);
    setFeedback(null);
    try {
      await exportGstExceptionAnalysisExcel(
        {
          clientName: activeClient?.name || 'Sample Client',
          gstin: reconciliationResult.gstin,
          financialYear: reconciliationResult.financialYear,
          returnPeriod: reconciliationResult.returnPeriod,
          classificationSummary: analytics.classificationSummary,
          supplierSummary: analytics.supplierSummary,
          invoiceExceptions: analytics.invoiceExceptions,
          monthSummary: analytics.monthSummary,
          taxRateSummary: analytics.taxRateSummary,
          taxHeadSummary: analytics.taxHeadSummary,
          followUps: clientFollowUps,
        },
        activeClient?.name || 'Sample_Client',
        reconciliationResult.returnPeriod
      );
      setFeedback({ type: 'success', text: 'Downloaded 7-sheet GSTR-2B Exception Analysis Excel workbook.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to export exception workbook.',
      });
    } finally {
      setExporting(false);
    }
  };

  const invoiceColumns: ColumnDef<ClassifiedInvoiceException>[] = useMemo(
    () => [
      {
        key: 'exception',
        header: 'Exception & Suggested Action',
        sortable: true,
        sortValue: (row) => row.exceptionLabel,
        render: (row) => (
          <div className="min-w-[200px]">
            <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <span className={row.severity === 'high' ? 'text-rose-700' : 'text-amber-700'}>
                {row.exceptionLabel}
              </span>
            </div>
            <div className="text-[11px] text-teal-800 mt-0.5 font-medium">
              Action: {row.suggestedAction}
            </div>
          </div>
        ),
      },
      {
        key: 'supplier',
        header: 'Supplier & GSTIN',
        sortable: true,
        sortValue: (row) => row.supplierName,
        render: (row) => (
          <div className="min-w-[175px]">
            <div className="text-xs font-medium text-slate-900 truncate max-w-[210px]">
              {row.supplierName}
            </div>
            <div className="text-[11px] font-mono text-slate-500">{row.supplierGstin}</div>
          </div>
        ),
      },
      {
        key: 'invoice',
        header: 'Invoice & Period',
        sortable: true,
        sortValue: (row) => row.booksInvoiceNo || row.portalInvoiceNo,
        render: (row) => (
          <div className="min-w-[170px] font-mono text-xs">
            <div className="text-slate-800">2B: {row.portalInvoiceNo}</div>
            <div className="text-slate-600">PR: {row.booksInvoiceNo}</div>
            <div className="text-[11px] text-slate-400 font-sans">
              {row.docType} · {row.monthKey} · {row.taxRateSlab}
            </div>
          </div>
        ),
      },
      {
        key: 'taxBreakup',
        header: '2B vs Books ITC',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.itcAtRisk,
        render: (row) => (
          <div className="font-mono tabular-nums text-xs whitespace-nowrap">
            <div className="text-slate-700">2B {fmtInr(row.portalTotalTax)}</div>
            <div className="text-slate-500">PR {fmtInr(row.booksTotalTax)}</div>
            <div className="text-[11px] font-semibold text-rose-700">
              Risk {fmtInr(row.itcAtRisk)}
            </div>
          </div>
        ),
      },
      {
        key: 'action',
        header: 'Follow-up',
        align: 'right',
        render: (row) => (
          <button
            type="button"
            disabled={!activeClient}
            onClick={(e) => {
              e.stopPropagation();
              openPrefilledFollowUp({
                supplierName: row.supplierName,
                supplierGstin: row.supplierGstin,
                invoiceNumber: row.booksInvoiceNo !== '—' ? row.booksInvoiceNo : row.portalInvoiceNo,
                invoiceDate: row.invoiceDate,
                exceptionCode: row.exceptionCode,
                itcAtRisk: row.itcAtRisk,
                taxableAmount: Math.max(Math.abs(row.booksTaxable), Math.abs(row.portalTaxable)),
                notes: row.reasonSummary,
              });
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 border border-slate-200 hover:border-teal-300 rounded-md bg-white disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Queue Follow-up
          </button>
        ),
      },
    ],
    [activeClient]
  );

  const supplierColumns: ColumnDef<SupplierExceptionSummaryRow>[] = useMemo(
    () => [
      {
        key: 'supplier',
        header: 'Supplier & GSTIN',
        sortable: true,
        sortValue: (r) => r.supplierName,
        render: (r) => (
          <div className="min-w-[190px]">
            <div className="font-medium text-slate-900">{r.supplierName}</div>
            <div className="text-xs font-mono text-slate-500">{r.supplierGstin}</div>
          </div>
        ),
      },
      {
        key: 'counts',
        header: 'Exception Breakdown',
        sortable: true,
        sortValue: (r) => r.exceptionCount,
        render: (r) => (
          <div className="text-xs text-slate-600 tabular-nums space-y-0.5">
            <div className="font-semibold text-slate-900">{r.exceptionCount} exceptions</div>
            <div className="text-[11px] text-slate-500">
              {[
                r.absentIn2bCount > 0 ? `${r.absentIn2bCount} absent in 2B` : '',
                r.absentInBooksCount > 0 ? `${r.absentInBooksCount} absent in books` : '',
                r.taxDiffCount > 0 ? `${r.taxDiffCount} tax diff` : '',
                r.gstinMismatchCount > 0 ? `${r.gstinMismatchCount} GSTIN` : '',
                r.duplicateCount > 0 ? `${r.duplicateCount} duplicate` : '',
                r.cnMismatchCount > 0 ? `${r.cnMismatchCount} CN` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>
        ),
      },
      {
        key: 'suggested',
        header: 'Primary Suggested Action',
        render: (r) => <span className="text-xs font-medium text-teal-800">{r.primarySuggestedAction}</span>,
      },
      {
        key: 'itcRisk',
        header: 'ITC At Risk',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.itcAtRisk,
        render: (r) => (
          <span className="font-mono tabular-nums text-xs font-semibold text-rose-700 whitespace-nowrap">
            {fmtInr(r.itcAtRisk)}
          </span>
        ),
      },
      {
        key: 'followup',
        header: 'Action',
        align: 'right',
        render: (r) => (
          <button
            type="button"
            disabled={!activeClient}
            onClick={(e) => {
              e.stopPropagation();
              openPrefilledFollowUp({
                supplierName: r.supplierName,
                supplierGstin: r.supplierGstin,
                invoiceNumber: `${r.exceptionCount} exception(s)`,
                invoiceDate: '',
                exceptionCode: r.primaryExceptionCode,
                itcAtRisk: r.itcAtRisk,
                taxableAmount: 0,
                notes: `Supplier-level follow-up for ${r.exceptionCount} GSTR-2B exception(s).`,
              });
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md bg-white disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MailCheck className="w-3.5 h-3.5" />
            Follow Up
          </button>
        ),
      },
    ],
    [activeClient]
  );

  return (
    <div className="space-y-6">
      {/* Header Control Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              GSTR-2B Exception Analysis &amp; Supplier Follow-up
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Automatic exception classification with suggested CA actions, multi-dimensional summaries (supplier, invoice, month, tax rate, tax head), and historical mismatch tracking.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeClient?.id || ''}
              onChange={(e) => onSelectClientId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {clients.length === 0 ? (
                <option value="">No clients</option>
              ) : (
                clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>

            <button
              type="button"
              disabled={runningSample}
              onClick={() => onRunQuickReconciliation(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              {runningSample ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-teal-700" />
              )}
              {reconciliationResult ? 'Refresh Sample Data' : 'Analyze Sample GST Data'}
            </button>

            <button
              type="button"
              disabled={!analytics || exporting}
              onClick={handleExportWorkbook}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Export Exception Excel
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-lg px-3.5 py-2.5 text-xs flex items-center justify-between gap-3 border ${
              feedback.type === 'success'
                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                : 'bg-rose-50/70 border-rose-200 text-rose-900'
            }`}
          >
            <span className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-slate-500 hover:text-slate-800 cursor-pointer"
              aria-label="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {!analytics || !reconciliationResult ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h3 className="text-base font-semibold text-slate-900">
              No active GSTR-2B reconciliation loaded yet
            </h3>
            <p className="text-sm text-slate-500">
              Run a reconciliation in the GSTR-2B Reconciliation tab or load the sample dataset right here to automatically classify exceptions, generate supplier/month/tax-slab reports, and queue supplier follow-ups.
            </p>
          </div>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              disabled={runningSample}
              onClick={() => onRunQuickReconciliation(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {runningSample ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              Run Exception Analysis on Sample Data
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* AUTOMATIC EXCEPTION CLASSIFICATION MATRIX (EXACT 6 CATEGORIES + SUGGESTED ACTIONS) */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Automatic Exception Classification &amp; Suggested Actions
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Period {reconciliationResult.returnPeriod} · Total Classified Exceptions:{' '}
                  <strong className="font-mono text-slate-900">{analytics.invoiceExceptions.length}</strong> · Total ITC At Risk:{' '}
                  <strong className="font-mono text-rose-700">{fmtInr(analytics.totalItcAtRisk)}</strong> · Open Supplier Follow-ups:{' '}
                  <strong className="font-mono text-slate-900">{openFollowUpsCount}</strong>
                </p>
              </div>
              {selectedExceptionFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedExceptionFilter('all')}
                  className="text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                >
                  Show all exceptions
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                    <th className="py-2.5 px-4">Exception</th>
                    <th className="py-2.5 px-4">Suggested action</th>
                    <th className="py-2.5 px-4 text-right">Records</th>
                    <th className="py-2.5 px-4 text-right">GSTR-2B ITC</th>
                    <th className="py-2.5 px-4 text-right">Books ITC</th>
                    <th className="py-2.5 px-4 text-right">ITC at risk</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.classificationSummary.map((row) => {
                    const active = selectedExceptionFilter === row.code;
                    return (
                      <tr
                        key={row.code}
                        onClick={() => {
                          setSelectedExceptionFilter(active ? 'all' : row.code);
                          setReportTab('invoices');
                        }}
                        className={`cursor-pointer transition-colors ${
                          active ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                          {row.label}
                        </td>
                        <td className="py-3 px-4 text-teal-800 font-medium">{row.suggestedAction}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {row.count}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {fmtInr(row.portalItc)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {fmtInr(row.booksItc)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                            row.itcAtRisk > 0 ? 'text-rose-700' : 'text-slate-400'
                          }`}
                        >
                          {fmtInr(row.itcAtRisk)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* REPORT SUB-NAVIGATION */}
          <div className="space-y-4">
            <div className="flex items-center gap-5 border-b border-slate-200 overflow-x-auto">
              {(
                [
                  ['invoices', `Invoice-wise (${filteredInvoiceExceptions.length})`],
                  ['suppliers', `Supplier-wise (${analytics.supplierSummary.length})`],
                  ['months', `Month-wise (${analytics.monthSummary.length})`],
                  ['tax_summary', 'Tax-rate & Tax-head'],
                  ['followups', `Supplier Follow-ups (${openFollowUpsCount} open)`],
                  ['history', `Historical Tracking (${clientHistoryRuns.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setReportTab(key)}
                  className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    reportTab === key
                      ? 'border-teal-700 text-teal-900'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* 1. INVOICE-WISE EXCEPTION REPORT */}
            {reportTab === 'invoices' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={invoiceSearch}
                      onChange={(e) => setInvoiceSearch(e.target.value)}
                      placeholder="Search supplier, GSTIN, invoice number, or suggested action..."
                      className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <select
                    value={selectedExceptionFilter}
                    onChange={(e) =>
                      setSelectedExceptionFilter(e.target.value as 'all' | GstExceptionClassCode)
                    }
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="all">All 6 exception types</option>
                    {GST_EXCEPTION_CLASSIFICATION_MAP.map((m) => (
                      <option key={m.code} value={m.code}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={slabFilter}
                    onChange={(e) => setSlabFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="all">All GST slabs</option>
                    {analytics.taxRateSummary.map((r) => (
                      <option key={r.rateSlab} value={r.rateSlab}>
                        {r.rateSlab}
                      </option>
                    ))}
                  </select>
                </div>

                <DataTable
                  data={filteredInvoiceExceptions}
                  columns={invoiceColumns}
                  defaultPageSize={15}
                  emptyTitle="No invoice exceptions match your filter"
                  emptyDescription="Adjust the exception category or GST slab filter to view all classified discrepancies."
                />
              </div>
            )}

            {/* 2. SUPPLIER-WISE EXCEPTION REPORT */}
            {reportTab === 'suppliers' && (
              <DataTable
                data={analytics.supplierSummary}
                columns={supplierColumns}
                defaultPageSize={15}
                emptyTitle="No supplier exceptions found"
                emptyDescription="All suppliers in this reconciliation period matched within configured tolerances."
              />
            )}

            {/* 3. MONTH-WISE EXCEPTION REPORT */}
            {reportTab === 'months' && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Month-wise Exception Distribution &amp; ITC Exposure
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Grouped by invoice document month to identify spill-over invoices and recurring late filings.
                  </p>
                </div>

                {analytics.monthSummary.length > 0 && (
                  <div className="space-y-3">
                    {analytics.monthSummary.map((m) => {
                      const maxRisk = Math.max(
                        1,
                        ...analytics.monthSummary.map((x) => x.itcAtRisk)
                      );
                      const widthPct = Math.max(4, Math.round((m.itcAtRisk / maxRisk) * 100));
                      return (
                        <div key={m.monthKey} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono font-semibold text-slate-900">
                              {m.monthKey}{' '}
                              <span className="font-sans font-normal text-slate-500">
                                · {m.exceptionCount} exception{m.exceptionCount === 1 ? '' : 's'}
                              </span>
                            </span>
                            <span className="font-mono tabular-nums font-semibold text-rose-700">
                              {fmtInr(m.itcAtRisk)} ITC at risk
                            </span>
                          </div>
                          <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-teal-700 rounded-full"
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                        <th className="py-2.5 px-4">Invoice Month</th>
                        <th className="py-2.5 px-4 text-right">Total Exceptions</th>
                        <th className="py-2.5 px-4 text-right">Absent in 2B</th>
                        <th className="py-2.5 px-4 text-right">Absent in Books</th>
                        <th className="py-2.5 px-4 text-right">Tax Differs</th>
                        <th className="py-2.5 px-4 text-right">GSTIN / Dup / CN</th>
                        <th className="py-2.5 px-4 text-right">2B ITC</th>
                        <th className="py-2.5 px-4 text-right">Books ITC</th>
                        <th className="py-2.5 px-4 text-right">ITC At Risk</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {analytics.monthSummary.map((m) => (
                        <tr key={m.monthKey} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-semibold text-slate-900">{m.monthKey}</td>
                          <td className="py-2.5 px-4 text-right font-semibold">{m.exceptionCount}</td>
                          <td className="py-2.5 px-4 text-right">{m.absentIn2bCount}</td>
                          <td className="py-2.5 px-4 text-right">{m.absentInBooksCount}</td>
                          <td className="py-2.5 px-4 text-right">{m.taxDiffCount}</td>
                          <td className="py-2.5 px-4 text-right">{m.otherCount}</td>
                          <td className="py-2.5 px-4 text-right">{fmtInr(m.portalItc)}</td>
                          <td className="py-2.5 px-4 text-right">{fmtInr(m.booksItc)}</td>
                          <td className="py-2.5 px-4 text-right font-semibold text-rose-700">
                            {fmtInr(m.itcAtRisk)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 4. TAX-RATE-WISE & TAX-HEAD-WISE SUMMARIES */}
            {reportTab === 'tax_summary' && (
              <div className="space-y-5">
                {/* Tax-Head-Wise Summary */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Tax-head-wise Summary (IGST, CGST, SGST &amp; Cess)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Detects tax head mismatches including inter-state IGST vs intra-state CGST/SGST booking swaps.
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                          <th className="py-2.5 px-4">Tax Head</th>
                          <th className="py-2.5 px-4 text-right">GSTR-2B (₹)</th>
                          <th className="py-2.5 px-4 text-right">Purchase Register (₹)</th>
                          <th className="py-2.5 px-4 text-right">Variance (Books − 2B)</th>
                          <th className="py-2.5 px-4 text-right">Mismatch Lines</th>
                          <th className="py-2.5 px-4">Observation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {analytics.taxHeadSummary.map((h) => (
                          <tr
                            key={h.head}
                            className={h.head === 'Total ITC' ? 'bg-slate-50/80 font-semibold' : 'hover:bg-slate-50'}
                          >
                            <td className="py-2.5 px-4 font-semibold text-slate-900">{h.head}</td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                              {fmtInr(h.portalAmount)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                              {fmtInr(h.booksAmount)}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${
                                Math.abs(h.variance) <= reconciliationResult.rulesUsed.taxTolerance
                                  ? 'text-emerald-700'
                                  : 'text-rose-700'
                              }`}
                            >
                              {fmtSignedInr(h.variance)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                              {h.mismatchLineCount}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600">{h.note}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Tax-Rate-Wise Summary */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Tax-rate-wise Summary (GST Slab Breakdown)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Reconciles taxable value and ITC across GST rate slabs (0%, 5%, 12%, 18%, 28%).
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                          <th className="py-2.5 px-4">GST Rate Slab</th>
                          <th className="py-2.5 px-4 text-right">Invoices</th>
                          <th className="py-2.5 px-4 text-right">Exceptions</th>
                          <th className="py-2.5 px-4 text-right">2B Taxable</th>
                          <th className="py-2.5 px-4 text-right">Books Taxable</th>
                          <th className="py-2.5 px-4 text-right">2B ITC</th>
                          <th className="py-2.5 px-4 text-right">Books ITC</th>
                          <th className="py-2.5 px-4 text-right">ITC Variance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {analytics.taxRateSummary.map((r) => (
                          <tr key={r.rateSlab} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-sans font-semibold text-slate-900">
                              {r.rateSlab}
                            </td>
                            <td className="py-2.5 px-4 text-right">{r.invoiceCount}</td>
                            <td className="py-2.5 px-4 text-right text-amber-700 font-semibold">
                              {r.exceptionCount}
                            </td>
                            <td className="py-2.5 px-4 text-right">{fmtInr(r.portalTaxable)}</td>
                            <td className="py-2.5 px-4 text-right">{fmtInr(r.booksTaxable)}</td>
                            <td className="py-2.5 px-4 text-right">{fmtInr(r.portalItc)}</td>
                            <td className="py-2.5 px-4 text-right">{fmtInr(r.booksItc)}</td>
                            <td
                              className={`py-2.5 px-4 text-right font-semibold ${
                                Math.abs(r.itcDiff) <= reconciliationResult.rulesUsed.taxTolerance
                                  ? 'text-emerald-700'
                                  : 'text-rose-700'
                              }`}
                            >
                              {fmtSignedInr(r.itcDiff)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* 5. PENDING SUPPLIER FOLLOW-UP LIST */}
            {reportTab === 'followups' && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Pending Supplier Follow-up Tracker
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {openFollowUpsCount} open item{openFollowUpsCount === 1 ? '' : 's'} · Open ITC exposure:{' '}
                      <strong className="font-mono text-rose-700">{fmtInr(openFollowUpsItc)}</strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={followUpStatusFilter}
                      onChange={(e) =>
                        setFollowUpStatusFilter(e.target.value as 'all' | GstFollowUpStatus)
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                    >
                      <option value="all">All statuses ({clientFollowUps.length})</option>
                      {Object.entries(FOLLOWUP_STATUS_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!activeClient}
                      onClick={() =>
                        openPrefilledFollowUp({
                          supplierName: '',
                          supplierGstin: '',
                          invoiceNumber: '',
                          invoiceDate: '',
                          exceptionCode: 'invoice_absent_in_2b',
                          itcAtRisk: 0,
                          taxableAmount: 0,
                          notes: '',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Supplier Follow-up
                    </button>
                  </div>
                </div>

                {filteredFollowUps.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    No supplier follow-ups tracked yet. Use <strong>Queue Follow-up</strong> from the Invoice-wise or Supplier-wise exception report to add items here.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                          <th className="py-2.5 px-4">Supplier &amp; Invoice</th>
                          <th className="py-2.5 px-4">Exception &amp; Action</th>
                          <th className="py-2.5 px-4 text-right">ITC At Risk</th>
                          <th className="py-2.5 px-4">Status &amp; Outreach</th>
                          <th className="py-2.5 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredFollowUps.map((f) => {
                          const meta = GST_EXCEPTION_CLASSIFICATION_MAP.find(
                            (m) => m.code === f.exceptionCode
                          );
                          const isBusy = busyFollowUpId === f.id;
                          return (
                            <tr key={f.id} className="hover:bg-slate-50/70">
                              <td className="py-3 px-4">
                                <div className="font-semibold text-slate-900">{f.supplierName}</div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {f.supplierGstin || '—'} · Inv {f.invoiceNumber || '—'} · {f.returnPeriod}
                                </div>
                                {f.supplierContact && (
                                  <div className="text-[11px] text-slate-500">{f.supplierContact}</div>
                                )}
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-medium text-rose-700">{meta?.label || f.exceptionCode}</div>
                                <div className="text-[11px] text-teal-800">{f.suggestedAction}</div>
                                {f.notes && (
                                  <div className="text-[11px] text-slate-500 mt-0.5 max-w-xs truncate">
                                    {f.notes}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                                {fmtInr(f.itcAtRisk)}
                                {f.expectedResolutionPeriod && (
                                  <div className="text-[11px] font-sans font-normal text-slate-500">
                                    Target: {f.expectedResolutionPeriod}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4">
                                <select
                                  value={f.status}
                                  disabled={isBusy}
                                  onChange={async (e) => {
                                    setBusyFollowUpId(f.id);
                                    try {
                                      await onUpdateFollowUp(f.id, {
                                        status: e.target.value as GstFollowUpStatus,
                                      });
                                    } finally {
                                      setBusyFollowUpId(null);
                                    }
                                  }}
                                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 disabled:opacity-50"
                                >
                                  {Object.entries(FOLLOWUP_STATUS_LABELS).map(([val, lbl]) => (
                                    <option key={val} value={val}>
                                      {lbl}
                                    </option>
                                  ))}
                                </select>
                                <div className="text-[11px] text-slate-500 mt-1">
                                  {f.followUpCount} reminder{f.followUpCount === 1 ? '' : 's'}
                                  {f.lastContactedDate ? ` · Last: ${f.lastContactedDate}` : ''}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setBusyFollowUpId(f.id);
                                    try {
                                      const today = new Date().toISOString().slice(0, 10);
                                      await onUpdateFollowUp(f.id, {
                                        followUpCount: (f.followUpCount || 0) + 1,
                                        lastContactedDate: today,
                                        status: f.status === 'pending' ? 'supplier_contacted' : f.status,
                                      });
                                    } finally {
                                      setBusyFollowUpId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 rounded text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                                  title="Log follow-up outreach"
                                >
                                  <ClipboardCheck className="w-3.5 h-3.5" />
                                  Log Sent
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyFollowUpBrief(f)}
                                  className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 rounded text-slate-700 hover:bg-slate-50 cursor-pointer"
                                  title="Copy supplier notice"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                  Copy
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setBusyFollowUpId(f.id);
                                    try {
                                      await onDeleteFollowUp(f.id);
                                    } finally {
                                      setBusyFollowUpId(null);
                                    }
                                  }}
                                  className="inline-flex items-center px-1.5 py-1 text-rose-600 hover:text-rose-800 disabled:opacity-50 cursor-pointer"
                                  title="Delete follow-up"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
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
            )}

            {/* 6. HISTORICAL MISMATCH TRACKING */}
            {reportTab === 'history' && (
              <div className="space-y-5">
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
                    <History className="w-4 h-4 text-teal-700" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Period-over-Period Reconciliation Mismatch History
                      </h3>
                      <p className="text-xs text-slate-500">
                        Tracks mismatch resolution progress and ITC variance across saved GST return periods.
                      </p>
                    </div>
                  </div>
                  {clientHistoryRuns.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      No historical reconciliation runs saved for this client yet. Use{' '}
                      <strong>Save to Client History</strong> in the GSTR-2B Reconciliation tab after each monthly run to build multi-period history.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                            <th className="py-2.5 px-4">Return Period</th>
                            <th className="py-2.5 px-4">Type</th>
                            <th className="py-2.5 px-4 text-right">Matched</th>
                            <th className="py-2.5 px-4 text-right">Partial / Mismatched</th>
                            <th className="py-2.5 px-4 text-right">Absent in 2B</th>
                            <th className="py-2.5 px-4 text-right">Absent in Books</th>
                            <th className="py-2.5 px-4 text-right">ITC Variance</th>
                            <th className="py-2.5 px-4">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                          {clientHistoryRuns.map((run) => (
                            <tr key={run.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-4 font-semibold text-slate-900">
                                {run.returnPeriod} (FY {run.financialYear})
                              </td>
                              <td className="py-2.5 px-4 font-sans text-slate-700">
                                {run.reconciliationType}
                              </td>
                              <td className="py-2.5 px-4 text-right text-emerald-700 font-semibold">
                                {run.matchedCount}
                              </td>
                              <td className="py-2.5 px-4 text-right text-amber-700 font-semibold">
                                {run.mismatchedCount}
                              </td>
                              <td className="py-2.5 px-4 text-right text-rose-700">
                                {run.missingInPortalCount}
                              </td>
                              <td className="py-2.5 px-4 text-right text-slate-700">
                                {run.missingInBooksCount}
                              </td>
                              <td className="py-2.5 px-4 text-right font-semibold">
                                {fmtSignedInr(run.itcVariance)}
                              </td>
                              <td className="py-2.5 px-4 font-sans text-slate-700 capitalize">
                                {run.status.replace(/_/g, ' ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Recurring Mismatch Suppliers */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Recurring Mismatch Suppliers (Follow-up Resolution Log)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Identifies suppliers with repeated reporting gaps across periods and tracks closure rates.
                    </p>
                  </div>
                  {recurringSuppliers.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      Add supplier follow-ups to track recurring mismatch vendors across months.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                            <th className="py-2.5 px-4">Supplier</th>
                            <th className="py-2.5 px-4">Affected Periods</th>
                            <th className="py-2.5 px-4 text-right">Open</th>
                            <th className="py-2.5 px-4 text-right">Resolved</th>
                            <th className="py-2.5 px-4 text-right">Cumulative ITC Impact</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {recurringSuppliers.map((sup) => (
                            <tr key={sup.supplierGstin + sup.supplierName} className="hover:bg-slate-50">
                              <td className="py-2.5 px-4">
                                <div className="font-semibold text-slate-900">{sup.supplierName}</div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {sup.supplierGstin}
                                </div>
                              </td>
                              <td className="py-2.5 px-4 font-mono text-slate-700">
                                {Array.from(sup.periods).sort().join(', ')}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono font-semibold text-rose-700">
                                {sup.openItems}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono font-semibold text-emerald-700">
                                {sup.resolvedItems}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                                {fmtInr(sup.totalItc)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* ADD SUPPLIER FOLLOW-UP MODAL */}
      {showAddFollowUp && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => setShowAddFollowUp(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Queue Supplier Exception Follow-up</h3>
              <button
                type="button"
                onClick={() => setShowAddFollowUp(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form noValidate onSubmit={handleSubmitFollowUp} className="p-5 space-y-3.5 text-xs">
              {formError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Supplier Name *</label>
                  <input
                    type="text"
                    value={formSupplierName}
                    onChange={(e) => setFormSupplierName(e.target.value)}
                    placeholder="e.g. Bharat Logistics Pvt Ltd"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Supplier GSTIN</label>
                  <input
                    type="text"
                    value={formSupplierGstin}
                    onChange={(e) => setFormSupplierGstin(e.target.value.toUpperCase())}
                    placeholder="27AABCB1234F1Z5"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Exception Classification *</label>
                  <select
                    value={formExceptionCode}
                    onChange={(e) => setFormExceptionCode(e.target.value as GstExceptionClassCode)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {GST_EXCEPTION_CLASSIFICATION_MAP.map((m) => (
                      <option key={m.code} value={m.code}>
                        {m.label} — {m.suggestedAction}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Supplier Email / Phone</label>
                  <input
                    type="text"
                    value={formSupplierContact}
                    onChange={(e) => setFormSupplierContact(e.target.value)}
                    placeholder="accounts@supplier.in"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Invoice #</label>
                  <input
                    type="text"
                    value={formInvoiceNo}
                    onChange={(e) => setFormInvoiceNo(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">ITC At Risk (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={formItcAtRisk}
                    onChange={(e) => setFormItcAtRisk(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Expected Period</label>
                  <input
                    type="text"
                    value={formExpectedPeriod}
                    onChange={(e) => setFormExpectedPeriod(e.target.value)}
                    placeholder="2026-05"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Follow-up Notes</label>
                <textarea
                  rows={3}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Details of mismatch or communication with vendor..."
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowAddFollowUp(false)}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingFollowUp}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {submittingFollowUp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save Follow-up
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
