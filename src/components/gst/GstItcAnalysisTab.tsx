import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  HelpCircle,
  Loader2,
  Plus,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  SECTION_17_5_CHECKLIST_ITEMS,
  type Client,
  type GstBlockedChecklistStatus,
  type GstItcAdjustment,
  type GstItcAdjustmentType,
  type GstItcClarification,
  type GstItcClarificationCategory,
  type GstItcClarificationStatus,
  type GstItcLegalStatus,
  type GstItcReviewRecord,
  type GstReconciliationResult,
  type GstReconciliationRun,
} from '../../types';
import {
  buildItcAnalytics,
  type ItcCategorizedRow,
  type SupplierItcSummaryRow,
} from '../../lib/gstAnalytics';
import { exportGstItcAnalysisExcel } from '../../lib/api';
import { DataTable, type ColumnDef } from '../ui/DataTable';

interface GstItcAnalysisTabProps {
  clients: Client[];
  selectedClientId: string;
  onSelectClientId: (clientId: string) => void;
  selectedFy: string;
  reconciliationResult: GstReconciliationResult | null;
  runningSample: boolean;
  onRunQuickReconciliation: (forceSample: boolean) => Promise<void>;
  gstReconciliations: GstReconciliationRun[];
  itcAdjustments: GstItcAdjustment[];
  itcReviews: GstItcReviewRecord[];
  itcClarifications: GstItcClarification[];
  onCreateItcAdjustment: (
    client: Client,
    input: Omit<
      GstItcAdjustment,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onUpdateItcAdjustment: (
    adjustmentId: string,
    updates: Partial<Pick<GstItcAdjustment, 'status' | 'reason' | 'dueDate' | 'gstr3bTableRef'>>
  ) => Promise<void>;
  onDeleteItcAdjustment: (adjustmentId: string) => Promise<void>;
  onUpsertItcReview: (
    client: Client,
    existingReviewId: string | undefined,
    input: Omit<
      GstItcReviewRecord,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onCreateItcClarification: (
    client: Client,
    input: Omit<
      GstItcClarification,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onUpdateItcClarification: (
    clarificationId: string,
    updates: Partial<
      Pick<
        GstItcClarification,
        'priority' | 'itcOnHold' | 'assignedTo' | 'dueDate' | 'status' | 'resolutionNote'
      >
    >
  ) => Promise<void>;
  onDeleteItcClarification: (clarificationId: string) => Promise<void>;
}

type ItcSubTab =
  | 'eligibility'
  | 'suppliers'
  | 'movement'
  | 'reversals'
  | 'checklist'
  | 'clarifications';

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

const LEGAL_STATUS_LABELS: Record<GstItcLegalStatus, string> = {
  pending_legal_review: 'Pending legal review',
  verified_eligible: 'Verified eligible (Sec 16)',
  potentially_ineligible: 'Potentially ineligible',
  blocked_17_5: 'Blocked u/s 17(5)',
  deferred_rule_36_4: 'Deferred u/r 36(4)',
  pending_clarification: 'Pending clarification',
};

const ADJUSTMENT_TYPE_META: Record<
  GstItcAdjustmentType,
  { label: string; kind: 'reversal' | 'reclaim'; defaultTable: string }
> = {
  reversal_rule_37: {
    label: 'Rule 37 — Non-payment within 180 days',
    kind: 'reversal',
    defaultTable: 'Table 4(B)(2)',
  },
  reversal_rule_42_43: {
    label: 'Rule 42 / 43 — Exempt / Non-business apportionment',
    kind: 'reversal',
    defaultTable: 'Table 4(B)(1)',
  },
  reversal_sec_17_5: {
    label: 'Section 17(5) — Blocked credit reversal',
    kind: 'reversal',
    defaultTable: 'Table 4(B)(1)',
  },
  reversal_excess_claim: {
    label: 'Excess ITC claimed in earlier period',
    kind: 'reversal',
    defaultTable: 'Table 4(B)(2)',
  },
  reclaim_rule_37_paid: {
    label: 'Rule 37 Reclaim — Supplier paid subsequently',
    kind: 'reclaim',
    defaultTable: 'Table 4(D)(1)',
  },
  reclaim_2b_appeared: {
    label: 'Deferred ITC Reclaim — Now reported in GSTR-2B',
    kind: 'reclaim',
    defaultTable: 'Table 4(D)(1)',
  },
  reclaim_other: {
    label: 'Other eligible ITC reclaim',
    kind: 'reclaim',
    defaultTable: 'Table 4(D)(1)',
  },
};

const CLARIFICATION_CATEGORY_LABELS: Record<GstItcClarificationCategory, string> = {
  legal_eligibility: 'Legal eligibility (Sec 16)',
  blocked_credit_17_5: 'Blocked credit (Sec 17(5))',
  rule_37_payment: '180-day payment (Rule 37)',
  hsn_classification: 'HSN / SAC classification',
  rcm_applicability: 'RCM applicability',
  document_evidence: 'Tax invoice / receipt proof',
};

const CLARIFICATION_STATUS_LABELS: Record<GstItcClarificationStatus, string> = {
  open: 'Open',
  awaiting_client: 'Awaiting client reply',
  clarified_eligible: 'Clarified — Eligible',
  confirmed_ineligible: 'Confirmed — Ineligible',
};

export const GstItcAnalysisTab: React.FC<GstItcAnalysisTabProps> = ({
  clients,
  selectedClientId,
  onSelectClientId,
  selectedFy,
  reconciliationResult,
  runningSample,
  onRunQuickReconciliation,
  gstReconciliations,
  itcAdjustments,
  itcReviews,
  itcClarifications,
  onCreateItcAdjustment,
  onUpdateItcAdjustment,
  onDeleteItcAdjustment,
  onUpsertItcReview,
  onCreateItcClarification,
  onUpdateItcClarification,
  onDeleteItcClarification,
}) => {
  const [subTab, setSubTab] = useState<ItcSubTab>('eligibility');
  const [legalFilter, setLegalFilter] = useState<'all' | GstItcLegalStatus>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [exporting, setExporting] = useState<boolean>(false);
  const [savingItemKey, setSavingItemKey] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [hoveredPeriodIdx, setHoveredPeriodIdx] = useState<number | null>(null);

  // Blocked-Credit Checklist local draft state per section key
  const [checklistDrafts, setChecklistDrafts] = useState<
    Record<string, { status: GstBlockedChecklistStatus; blockedAmount: string; note: string }>
  >({});

  // Reversal / Reclaim Modal state
  const [showAdjModal, setShowAdjModal] = useState<boolean>(false);
  const [adjType, setAdjType] = useState<GstItcAdjustmentType>('reversal_sec_17_5');
  const [adjTableRef, setAdjTableRef] = useState<string>('Table 4(B)(1)');
  const [adjPeriod, setAdjPeriod] = useState<string>('2026-04');
  const [adjSupplierName, setAdjSupplierName] = useState<string>('');
  const [adjSupplierGstin, setAdjSupplierGstin] = useState<string>('');
  const [adjInvoiceNo, setAdjInvoiceNo] = useState<string>('');
  const [adjIgst, setAdjIgst] = useState<string>('0');
  const [adjCgst, setAdjCgst] = useState<string>('0');
  const [adjSgst, setAdjSgst] = useState<string>('0');
  const [adjCess, setAdjCess] = useState<string>('0');
  const [adjReason, setAdjReason] = useState<string>('');
  const [adjDueDate, setAdjDueDate] = useState<string>('');
  const [adjError, setAdjError] = useState<string>('');
  const [submittingAdj, setSubmittingAdj] = useState<boolean>(false);

  // Clarification Modal state
  const [showClarModal, setShowClarModal] = useState<boolean>(false);
  const [clarSupplierName, setClarSupplierName] = useState<string>('');
  const [clarSupplierGstin, setClarSupplierGstin] = useState<string>('');
  const [clarInvoiceNo, setClarInvoiceNo] = useState<string>('');
  const [clarCategory, setClarCategory] = useState<GstItcClarificationCategory>('blocked_credit_17_5');
  const [clarPriority, setClarPriority] = useState<'high' | 'medium' | 'low'>('high');
  const [clarItcOnHold, setClarItcOnHold] = useState<string>('0');
  const [clarAssignedTo, setClarAssignedTo] = useState<string>('');
  const [clarDueDate, setClarDueDate] = useState<string>('');
  const [clarQuestion, setClarQuestion] = useState<string>('');
  const [clarError, setClarError] = useState<string>('');
  const [submittingClar, setSubmittingClar] = useState<boolean>(false);

  const activeClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || clients[0] || null,
    [clients, selectedClientId]
  );

  const clientReviews = useMemo(
    () => itcReviews.filter((r) => !activeClient || r.clientId === activeClient.id),
    [itcReviews, activeClient]
  );

  const clientAdjustments = useMemo(
    () => itcAdjustments.filter((a) => !activeClient || a.clientId === activeClient.id),
    [itcAdjustments, activeClient]
  );

  const clientClarifications = useMemo(
    () => itcClarifications.filter((c) => !activeClient || c.clientId === activeClient.id),
    [itcClarifications, activeClient]
  );

  const clientHistoryRuns = useMemo(
    () => gstReconciliations.filter((r) => !activeClient || r.clientId === activeClient.id),
    [gstReconciliations, activeClient]
  );

  const itcData = useMemo(() => {
    if (!reconciliationResult) return null;
    return buildItcAnalytics({
      result: reconciliationResult,
      savedReviews: clientReviews,
      adjustments: clientAdjustments,
      clarifications: clientClarifications,
      historicalRuns: clientHistoryRuns,
    });
  }, [reconciliationResult, clientReviews, clientAdjustments, clientClarifications, clientHistoryRuns]);

  const filteredCategorizedRows = useMemo(() => {
    if (!itcData) return [];
    const q = searchTerm.trim().toLowerCase();
    return itcData.categorizedRows.filter((row) => {
      if (legalFilter !== 'all' && row.legalStatus !== legalFilter) return false;
      if (!q) return true;
      return (
        row.supplierName.toLowerCase().includes(q) ||
        row.supplierGstin.toLowerCase().includes(q) ||
        row.portalInvoiceNo.toLowerCase().includes(q) ||
        row.booksInvoiceNo.toLowerCase().includes(q) ||
        row.statutoryBasis.toLowerCase().includes(q)
      );
    });
  }, [itcData, legalFilter, searchTerm]);

  const openClarificationsCount = useMemo(
    () =>
      clientClarifications.filter((c) => c.status === 'open' || c.status === 'awaiting_client')
        .length,
    [clientClarifications]
  );

  const checklistByKey = useMemo(() => {
    const map = new Map<string, GstItcReviewRecord>();
    for (const r of clientReviews) {
      if (r.reviewKind === 'blocked_checklist') {
        map.set(r.itemKey, r);
      }
    }
    return map;
  }, [clientReviews]);

  const reviewedChecklistCount = useMemo(
    () =>
      SECTION_17_5_CHECKLIST_ITEMS.filter((item) => {
        const rec = checklistByKey.get(item.key);
        return rec && rec.checklistStatus !== 'pending_review';
      }).length,
    [checklistByKey]
  );

  const handleChangeInvoiceLegalStatus = async (
    row: ItcCategorizedRow,
    nextStatus: GstItcLegalStatus
  ) => {
    if (!activeClient || !reconciliationResult) return;
    setSavingItemKey(row.itemKey);
    setFeedback(null);
    try {
      const basisByStatus: Record<GstItcLegalStatus, string> = {
        verified_eligible: 'CA verified under Sec 16(2) — invoice, receipt, 2B & non-blocked confirmed',
        pending_legal_review: 'Awaiting CA legal eligibility sign-off',
        potentially_ineligible: 'Flagged as potentially ineligible — documentary verification required',
        blocked_17_5: 'Blocked credit under Section 17(5) CGST Act — excluded from GSTR-3B claim',
        deferred_rule_36_4: 'Deferred under Rule 36(4) / Sec 16(2)(aa) pending supplier GSTR-1',
        pending_clarification: 'Placed on hold pending client/supplier clarification',
      };
      await onUpsertItcReview(activeClient, row.savedReviewId, {
        gstin: reconciliationResult.gstin,
        financialYear: reconciliationResult.financialYear,
        returnPeriod: reconciliationResult.returnPeriod,
        reviewKind: 'invoice_eligibility',
        itemKey: row.itemKey,
        supplierGstin: row.supplierGstin === '—' ? '' : row.supplierGstin,
        supplierName: row.supplierName,
        invoiceNumber: row.booksInvoiceNo !== '—' ? row.booksInvoiceNo : row.portalInvoiceNo,
        dataMatchStatus: row.dataMatchStatus,
        legalStatus: nextStatus,
        checklistSection: nextStatus === 'blocked_17_5' ? 'Sec 17(5)' : '',
        checklistStatus: nextStatus === 'blocked_17_5' ? 'blocked_credit_identified' : 'verified_clean',
        itcAmount: Math.max(Math.abs(row.portalItc), Math.abs(row.booksItc)),
        blockedAmount:
          nextStatus === 'blocked_17_5' ? Math.max(0, row.booksItc || row.portalItc) : 0,
        statutoryBasis: basisByStatus[nextStatus],
        reviewerNote: row.reviewerNote,
      });
      setFeedback({
        type: 'success',
        text: `Updated legal eligibility for ${row.supplierName} (${row.booksInvoiceNo !== '—' ? row.booksInvoiceNo : row.portalInvoiceNo}) to "${LEGAL_STATUS_LABELS[nextStatus]}".`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update ITC legal status.',
      });
    } finally {
      setSavingItemKey(null);
    }
  };

  const handleSaveChecklistClause = async (clause: (typeof SECTION_17_5_CHECKLIST_ITEMS)[number]) => {
    if (!activeClient) {
      setFeedback({ type: 'error', text: 'Select a client profile before saving checklist items.' });
      return;
    }
    const existing = checklistByKey.get(clause.key);
    const draft = checklistDrafts[clause.key] || {
      status: existing?.checklistStatus || 'verified_clean',
      blockedAmount: String(existing?.blockedAmount || 0),
      note: existing?.reviewerNote || '',
    };
    const blockedAmt = Math.max(0, Number(draft.blockedAmount) || 0);
    setSavingItemKey(clause.key);
    setFeedback(null);
    try {
      await onUpsertItcReview(activeClient, existing?.id, {
        gstin: reconciliationResult?.gstin || activeClient.gstRegistrations?.[0]?.gstin || '',
        financialYear: reconciliationResult?.financialYear || selectedFy,
        returnPeriod: reconciliationResult?.returnPeriod || '2026-04',
        reviewKind: 'blocked_checklist',
        itemKey: clause.key,
        supplierGstin: '',
        supplierName: clause.title,
        invoiceNumber: clause.section,
        dataMatchStatus: 'Statutory Audit',
        legalStatus:
          draft.status === 'blocked_credit_identified'
            ? 'blocked_17_5'
            : draft.status === 'verified_clean'
              ? 'verified_eligible'
              : 'pending_legal_review',
        checklistSection: clause.section,
        checklistStatus: draft.status,
        itcAmount: blockedAmt,
        blockedAmount: draft.status === 'blocked_credit_identified' ? blockedAmt : 0,
        statutoryBasis: clause.title,
        reviewerNote: draft.note.trim(),
      });
      setFeedback({
        type: 'success',
        text: `Saved ${clause.section} blocked-credit assessment for ${activeClient.name}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save checklist assessment.',
      });
    } finally {
      setSavingItemKey(null);
    }
  };

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdjError('');
    if (!activeClient) {
      setAdjError('Select a client profile first.');
      return;
    }
    const igst = Math.max(0, Number(adjIgst) || 0);
    const cgst = Math.max(0, Number(adjCgst) || 0);
    const sgst = Math.max(0, Number(adjSgst) || 0);
    const cess = Math.max(0, Number(adjCess) || 0);
    if (igst + cgst + sgst + cess <= 0) {
      setAdjError('Enter a positive IGST, CGST, SGST, or Cess amount.');
      return;
    }
    if (!adjReason.trim()) {
      setAdjError('Provide a statutory reason / audit note for this reversal or reclaim.');
      return;
    }
    const meta = ADJUSTMENT_TYPE_META[adjType];
    setSubmittingAdj(true);
    try {
      await onCreateItcAdjustment(activeClient, {
        gstin: reconciliationResult?.gstin || activeClient.gstRegistrations?.[0]?.gstin || '',
        financialYear: reconciliationResult?.financialYear || selectedFy,
        returnPeriod: adjPeriod.trim() || reconciliationResult?.returnPeriod || '2026-04',
        entryKind: meta.kind,
        adjustmentType: adjType,
        gstr3bTableRef: adjTableRef.trim() || meta.defaultTable,
        supplierGstin: adjSupplierGstin.trim().toUpperCase(),
        supplierName: adjSupplierName.trim(),
        invoiceNumber: adjInvoiceNo.trim(),
        igst,
        cgst,
        sgst,
        cess,
        totalAmount: round2(igst + cgst + sgst + cess),
        status: 'draft',
        reason: adjReason.trim(),
        dueDate: adjDueDate.trim(),
      });
      setShowAdjModal(false);
      setSubTab('reversals');
      setFeedback({
        type: 'success',
        text: `Logged ITC ${meta.kind} of ${fmtInr(igst + cgst + sgst + cess)} (${meta.defaultTable}).`,
      });
    } catch (err) {
      setAdjError(err instanceof Error ? err.message : 'Failed to save ITC adjustment.');
    } finally {
      setSubmittingAdj(false);
    }
  };

  const openPrefilledClarification = (prefill?: {
    supplierName: string;
    supplierGstin: string;
    invoiceNumber: string;
    itcOnHold: number;
    question: string;
    category?: GstItcClarificationCategory;
  }) => {
    setClarSupplierName(prefill?.supplierName || '');
    setClarSupplierGstin(
      prefill?.supplierGstin && prefill.supplierGstin !== '—' ? prefill.supplierGstin : ''
    );
    setClarInvoiceNo(
      prefill?.invoiceNumber && prefill.invoiceNumber !== '—' ? prefill.invoiceNumber : ''
    );
    setClarCategory(prefill?.category || 'legal_eligibility');
    setClarPriority('high');
    setClarItcOnHold(String(round2(prefill?.itcOnHold || 0)));
    setClarAssignedTo(activeClient?.responsibleCaName || '');
    setClarDueDate('');
    setClarQuestion(prefill?.question || '');
    setClarError('');
    setShowClarModal(true);
  };

  const handleSubmitClarification = async (e: React.FormEvent) => {
    e.preventDefault();
    setClarError('');
    if (!activeClient) {
      setClarError('Select a client profile first.');
      return;
    }
    if (!clarQuestion.trim()) {
      setClarError('Enter the clarification question for the client or team.');
      return;
    }
    setSubmittingClar(true);
    try {
      await onCreateItcClarification(activeClient, {
        gstin: reconciliationResult?.gstin || activeClient.gstRegistrations?.[0]?.gstin || '',
        financialYear: reconciliationResult?.financialYear || selectedFy,
        returnPeriod: reconciliationResult?.returnPeriod || '2026-04',
        supplierGstin: clarSupplierGstin.trim().toUpperCase(),
        supplierName: clarSupplierName.trim() || 'General ITC Review',
        invoiceNumber: clarInvoiceNo.trim(),
        category: clarCategory,
        priority: clarPriority,
        itcOnHold: Math.max(0, Number(clarItcOnHold) || 0),
        question: clarQuestion.trim(),
        assignedTo: clarAssignedTo.trim(),
        dueDate: clarDueDate.trim(),
        status: 'open',
        resolutionNote: '',
      });
      setShowClarModal(false);
      setSubTab('clarifications');
      setFeedback({ type: 'success', text: 'Added ITC clarification item to tracker.' });
    } catch (err) {
      setClarError(err instanceof Error ? err.message : 'Failed to save clarification.');
    } finally {
      setSubmittingClar(false);
    }
  };

  const handleExportItcExcel = async () => {
    if (!itcData || !reconciliationResult) return;
    setExporting(true);
    setFeedback(null);
    try {
      await exportGstItcAnalysisExcel(
        {
          clientName: activeClient?.name || 'Sample Client',
          gstin: reconciliationResult.gstin,
          financialYear: reconciliationResult.financialYear,
          returnPeriod: reconciliationResult.returnPeriod,
          totals: itcData.totals,
          categorizedRows: itcData.categorizedRows,
          supplierItcSummary: itcData.supplierItcSummary,
          monthlyMovement: itcData.monthlyMovement,
          adjustments: clientAdjustments,
          clarifications: clientClarifications,
        },
        activeClient?.name || 'Sample_Client',
        reconciliationResult.returnPeriod
      );
      setFeedback({ type: 'success', text: 'Downloaded multi-sheet ITC Tracking & Analysis Excel workbook.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to export ITC analysis workbook.',
      });
    } finally {
      setExporting(false);
    }
  };

  // Columns for Invoice Eligibility Categorization table (explicitly separating Data Match vs Legal Eligibility)
  const eligibilityColumns: ColumnDef<ItcCategorizedRow>[] = useMemo(
    () => [
      {
        key: 'supplier',
        header: 'Supplier & Invoice',
        sortable: true,
        sortValue: (r) => r.supplierName,
        render: (r) => (
          <div className="min-w-[190px]">
            <div className="text-xs font-semibold text-slate-900 truncate max-w-[220px]">
              {r.supplierName}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              {r.supplierGstin} · {r.booksInvoiceNo !== '—' ? r.booksInvoiceNo : r.portalInvoiceNo}
            </div>
            <div className="text-[11px] text-slate-400">
              {r.invoiceDate} · HSN {r.hsnCode}
            </div>
          </div>
        ),
      },
      {
        key: 'dataMatch',
        header: 'Data Match (2B vs PR)',
        sortable: true,
        sortValue: (r) => r.dataMatchStatus,
        render: (r) => (
          <div className="min-w-[140px]">
            <div
              className={`text-xs font-semibold ${
                r.dataMatchStatus === 'Matched'
                  ? 'text-emerald-700'
                  : r.dataMatchStatus === 'Partial match'
                    ? 'text-amber-700'
                    : 'text-rose-600'
              }`}
            >
              {r.dataMatchStatus}
            </div>
            <div className="text-[11px] text-slate-500">Data reconciliation only</div>
          </div>
        ),
      },
      {
        key: 'amounts',
        header: '2B ITC / Books ITC',
        align: 'right',
        sortable: true,
        sortValue: (r) => Math.max(Math.abs(r.portalItc), Math.abs(r.booksItc)),
        render: (r) => (
          <div className="font-mono tabular-nums text-xs whitespace-nowrap">
            <div className="text-slate-900 font-medium">2B {fmtInr(r.portalItc)}</div>
            <div className="text-slate-500">PR {fmtInr(r.booksItc)}</div>
            {r.itcDifference !== 0 && (
              <div className="text-[11px] text-amber-700">Δ {fmtSignedInr(r.itcDifference)}</div>
            )}
          </div>
        ),
      },
      {
        key: 'legalStatus',
        header: 'Legal Eligibility (Sec 16 & 17)',
        sortable: true,
        sortValue: (r) => r.legalStatus,
        render: (r) => (
          <div className="min-w-[220px] space-y-1">
            <select
              value={r.legalStatus}
              disabled={!activeClient || savingItemKey === r.itemKey}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) =>
                handleChangeInvoiceLegalStatus(r, e.target.value as GstItcLegalStatus)
              }
              className={`w-full rounded-md border px-2 py-1 text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:opacity-50 ${
                r.legalStatus === 'verified_eligible'
                  ? 'border-emerald-300 text-emerald-800'
                  : r.legalStatus === 'blocked_17_5'
                    ? 'border-rose-300 text-rose-800'
                    : r.legalStatus === 'potentially_ineligible'
                      ? 'border-amber-300 text-amber-800'
                      : 'border-slate-300 text-slate-800'
              }`}
            >
              {Object.entries(LEGAL_STATUS_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
            <div className="text-[11px] text-slate-500 line-clamp-1">
              {r.autoFlagReason || r.statutoryBasis}
            </div>
          </div>
        ),
      },
      {
        key: 'clarify',
        header: 'Clarify',
        align: 'right',
        render: (r) => (
          <button
            type="button"
            disabled={!activeClient}
            onClick={(e) => {
              e.stopPropagation();
              openPrefilledClarification({
                supplierName: r.supplierName,
                supplierGstin: r.supplierGstin,
                invoiceNumber: r.booksInvoiceNo !== '—' ? r.booksInvoiceNo : r.portalInvoiceNo,
                itcOnHold: Math.max(Math.abs(r.booksItc), Math.abs(r.portalItc)),
                category:
                  r.legalStatus === 'blocked_17_5' || r.legalStatus === 'potentially_ineligible'
                    ? 'blocked_credit_17_5'
                    : 'legal_eligibility',
                question: `Confirm business-use eligibility and Section 17(5) non-applicability for invoice ${
                  r.booksInvoiceNo !== '—' ? r.booksInvoiceNo : r.portalInvoiceNo
                } (${r.supplierName}).`,
              });
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md bg-white disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Ask Client
          </button>
        ),
      },
    ],
    [activeClient, savingItemKey]
  );

  const supplierItcColumns: ColumnDef<SupplierItcSummaryRow>[] = useMemo(
    () => [
      {
        key: 'supplier',
        header: 'Supplier & GSTIN',
        sortable: true,
        sortValue: (r) => r.supplierName,
        render: (r) => (
          <div className="min-w-[180px]">
            <div className="font-medium text-slate-900">{r.supplierName}</div>
            <div className="text-xs font-mono text-slate-500">
              {r.supplierGstin} · {r.invoiceCount} inv
            </div>
          </div>
        ),
      },
      {
        key: 'portalItc',
        header: 'GSTR-2B ITC',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.portalItc,
        render: (r) => <span className="font-mono tabular-nums text-xs">{fmtInr(r.portalItc)}</span>,
      },
      {
        key: 'booksItc',
        header: 'Books ITC',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.booksItc,
        render: (r) => <span className="font-mono tabular-nums text-xs">{fmtInr(r.booksItc)}</span>,
      },
      {
        key: 'diff',
        header: 'Difference',
        align: 'right',
        sortable: true,
        sortValue: (r) => Math.abs(r.itcDifference),
        render: (r) => (
          <span
            className={`font-mono tabular-nums text-xs font-semibold ${
              Math.abs(r.itcDifference) <= 5 ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {fmtSignedInr(r.itcDifference)}
          </span>
        ),
      },
      {
        key: 'verified',
        header: 'Verified Eligible',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.verifiedEligibleItc,
        render: (r) => (
          <span className="font-mono tabular-nums text-xs text-emerald-700 font-semibold">
            {fmtInr(r.verifiedEligibleItc)}
          </span>
        ),
      },
      {
        key: 'ineligible',
        header: 'Flagged / Blocked',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.potentiallyIneligibleItc + r.blockedItc,
        render: (r) => (
          <div className="font-mono tabular-nums text-xs">
            <div className="text-rose-700 font-semibold">
              {fmtInr(r.potentiallyIneligibleItc + r.blockedItc)}
            </div>
            {r.openClarificationsCount > 0 && (
              <div className="text-[11px] font-sans text-amber-700">
                {r.openClarificationsCount} open query
              </div>
            )}
          </div>
        ),
      },
    ],
    []
  );

  // SVG Trend Chart scaling
  const trendChartSpec = useMemo(() => {
    const series = itcData?.monthlyMovement || [];
    const maxVal = Math.max(
      1000,
      ...series.flatMap((m) => [m.portalItc, m.booksItc, m.netClaimableItc])
    );
    return { series, maxVal };
  }, [itcData]);

  return (
    <div className="space-y-6">
      {/* STATUTORY PRINCIPLE NOTICE: Data Matching != Legal ITC Entitlement */}
      <div className="rounded-xl border border-amber-200 bg-amber-50/75 px-5 py-3.5 flex items-start gap-3">
        <Scale className="w-5 h-5 text-amber-800 mt-0.5 shrink-0" />
        <div className="text-xs text-amber-950 leading-relaxed">
          <strong className="font-semibold">
            Legal Eligibility Distinction (CGST Act Sections 16 &amp; 17):
          </strong>{' '}
          Data matching between GSTR-2B and the Purchase Register verifies supplier reporting only — a match does <strong>not</strong> automatically establish legal entitlement to Input Tax Credit. Every invoice remains in <em>Pending legal review</em> until a CA verifies receipt of goods/services, business use, 180-day payment compliance (Rule 37), and non-applicability of Section 17(5) blocked credits.
        </div>
      </div>

      {/* Header Control Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              ITC Tracking, Legal Eligibility &amp; Trend Analysis
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Compare source GSTR-2B ITC against books, enforce Section 17(5) blocked-credit screening, track Rule 37/42/43 reversals &amp; reclaims, and manage pending client clarifications.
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
              disabled={!itcData || exporting}
              onClick={handleExportItcExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Export ITC Excel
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

      {!itcData || !reconciliationResult ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h3 className="text-base font-semibold text-slate-900">
              Load GSTR-2B reconciliation data to run ITC analysis
            </h3>
            <p className="text-sm text-slate-500">
              Run reconciliation on imported batches or click below to inspect eligible vs potentially ineligible ITC, Section 17(5) blocked-credit checks, reversals/reclaims, and trend charts.
            </p>
          </div>
          <button
            type="button"
            disabled={runningSample}
            onClick={() => onRunQuickReconciliation(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {runningSample ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Run ITC Analysis on Sample Data
          </button>
        </div>
      ) : (
        <>
          {/* ITC SUMMARY KPI STRIP */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">ITC as per Source Data (GSTR-2B)</div>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                {fmtInr(itcData.totals.portalItcTotal)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Books ITC: <span className="font-mono text-slate-800">{fmtInr(itcData.totals.booksItcTotal)}</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">ITC Difference (Books − 2B)</div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                  Math.abs(itcData.totals.grossDifference) <= 5 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {fmtSignedInr(itcData.totals.grossDifference)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Deferred u/r 36(4): <span className="font-mono text-rose-700">{fmtInr(itcData.totals.deferredRule36_4Itc)}</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Legally Verified Eligible ITC</div>
              <div className="text-2xl font-bold text-emerald-700 font-mono tabular-nums mt-1">
                {fmtInr(itcData.totals.verifiedEligibleItc)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Pending CA review: <span className="font-mono text-slate-800">{fmtInr(itcData.totals.pendingLegalReviewItc)}</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Flagged / Blocked / Reversals</div>
              <div className="text-2xl font-bold text-rose-700 font-mono tabular-nums mt-1">
                {fmtInr(
                  itcData.totals.potentiallyIneligibleItc + itcData.totals.totalBlockedAndReversals
                )}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Reclaims: <span className="font-mono text-emerald-700">+{fmtInr(itcData.totals.totalReclaims)}</span> · 17(5) checks: {reviewedChecklistCount}/8
              </div>
            </div>
          </div>

          {/* SUB-NAVIGATION */}
          <div className="space-y-4">
            <div className="flex items-center gap-5 border-b border-slate-200 overflow-x-auto">
              {(
                [
                  ['eligibility', 'Eligibility & Difference Report'],
                  ['suppliers', `Supplier-wise ITC (${itcData.supplierItcSummary.length})`],
                  ['movement', 'Month-wise Movement & Trends'],
                  ['reversals', `Reversals & Reclaims (${clientAdjustments.length})`],
                  ['checklist', `Blocked-Credit Checklist (${reviewedChecklistCount}/8)`],
                  ['clarifications', `Pending Clarifications (${openClarificationsCount} open)`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSubTab(key)}
                  className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    subTab === key
                      ? 'border-teal-700 text-teal-900'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* 1. ELIGIBILITY CATEGORIZATION & ITC DIFFERENCE BRIDGE */}
            {subTab === 'eligibility' && (
              <div className="space-y-5">
                {/* ITC Difference Bridge */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        ITC Difference Report &amp; GSTR-3B Table 4 Claimability Bridge
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Reconciles Purchase Register ITC to GSTR-2B source data, Section 17(5) blocked credits, and Rule 37/42/43 adjustments.
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <tbody className="divide-y divide-slate-100">
                        <tr>
                          <td className="py-2.5 px-5 font-medium text-slate-800">
                            A. ITC Recorded in Purchase Register (Books)
                          </td>
                          <td className="py-2.5 px-5 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {fmtInr(itcData.totals.booksItcTotal)}
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2.5 px-5 font-medium text-slate-800">
                            B. ITC Available as per Imported Source Data (GSTR-2B)
                          </td>
                          <td className="py-2.5 px-5 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {fmtInr(itcData.totals.portalItcTotal)}
                          </td>
                        </tr>
                        <tr className="bg-slate-50/70">
                          <td className="py-2.5 px-5 font-semibold text-slate-900">
                            Gross ITC Difference (A − B)
                          </td>
                          <td className="py-2.5 px-5 text-right font-mono tabular-nums font-bold text-amber-700">
                            {fmtSignedInr(itcData.totals.grossDifference)}
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2.5 px-5 text-slate-700">
                            Less: Deferred ITC u/r 36(4) (Absent in GSTR-2B)
                          </td>
                          <td className="py-2.5 px-5 text-right font-mono tabular-nums text-rose-700">
                            -{fmtInr(itcData.totals.deferredRule36_4Itc)}
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2.5 px-5 text-slate-700">
                            Less: Blocked Credit u/s 17(5) (Invoices + Section 17(5) Checklist)
                          </td>
                          <td className="py-2.5 px-5 text-right font-mono tabular-nums text-rose-700">
                            -{fmtInr(itcData.totals.blocked17_5Itc + itcData.totals.checklistBlockedItc)}
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2.5 px-5 text-slate-700">
                            Less: ITC Reversals Logged (Rule 37 / Rule 42-43 / Excess)
                          </td>
                          <td className="py-2.5 px-5 text-right font-mono tabular-nums text-rose-700">
                            -{fmtInr(itcData.totals.totalReversals)}
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2.5 px-5 text-slate-700">
                            Plus: Eligible ITC Reclaims Logged (Table 4(D)(1))
                          </td>
                          <td className="py-2.5 px-5 text-right font-mono tabular-nums text-emerald-700">
                            +{fmtInr(itcData.totals.totalReclaims)}
                          </td>
                        </tr>
                        <tr className="bg-teal-50/50">
                          <td className="py-3 px-5 font-bold text-slate-900">
                            Estimated Net Claimable ITC (Subject to Legal Review of{' '}
                            {fmtInr(itcData.totals.pendingLegalReviewItc)} Pending &amp;{' '}
                            {fmtInr(itcData.totals.openClarificationsItc)} On Hold)
                          </td>
                          <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-teal-900 text-sm">
                            {fmtInr(itcData.totals.netClaimableEstimate)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Invoice-level Eligible vs Potentially Ineligible Categorization */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative flex-1 min-w-[220px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Search supplier, GSTIN, invoice, or statutory basis..."
                        className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                    <select
                      value={legalFilter}
                      onChange={(e) =>
                        setLegalFilter(e.target.value as 'all' | GstItcLegalStatus)
                      }
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    >
                      <option value="all">All legal eligibility statuses</option>
                      {Object.entries(LEGAL_STATUS_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </div>

                  <DataTable
                    data={filteredCategorizedRows}
                    columns={eligibilityColumns}
                    defaultPageSize={15}
                    emptyTitle="No invoices match the selected legal eligibility filter"
                    emptyDescription="Switch the filter to view all reconciled invoices and sign off legal ITC eligibility."
                  />
                </div>
              </div>
            )}

            {/* 2. SUPPLIER-WISE ITC SUMMARY */}
            {subTab === 'suppliers' && (
              <DataTable
                data={itcData.supplierItcSummary}
                columns={supplierItcColumns}
                defaultPageSize={15}
                emptyTitle="No supplier ITC records found"
                emptyDescription="Run a GSTR-2B reconciliation to summarize ITC by supplier."
              />
            )}

            {/* 3. MONTH-WISE ITC MOVEMENT & TREND ANALYSIS */}
            {subTab === 'movement' && (
              <div className="space-y-5">
                {/* Interactive SVG Trend Analysis Chart */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        ITC Trend Analysis — GSTR-2B vs Books vs Net Claimable
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Multi-period comparison combining saved reconciliation history, active period invoice months, and logged reversals/reclaims.
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-teal-700 inline-block" />
                        GSTR-2B ITC
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-slate-400 inline-block" />
                        Books ITC
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600 inline-block" />
                        Net Claimable
                      </span>
                    </div>
                  </div>

                  {trendChartSpec.series.length > 0 && (
                    <div className="w-full overflow-x-auto">
                      <svg
                        viewBox={`0 0 ${Math.max(560, trendChartSpec.series.length * 130 + 80)} 220`}
                        className="w-full h-56"
                        role="img"
                        aria-label="Month-wise ITC trend chart"
                      >
                        {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
                          const y = 180 - pct * 150;
                          const val = Math.round(trendChartSpec.maxVal * pct);
                          return (
                            <g key={pct}>
                              <line
                                x1={64}
                                y1={y}
                                x2={Math.max(540, trendChartSpec.series.length * 130 + 60)}
                                y2={y}
                                stroke="#E2E8F0"
                                strokeWidth={1}
                              />
                              <text
                                x={58}
                                y={y + 4}
                                textAnchor="end"
                                fontSize="10"
                                fill="#64748B"
                                fontFamily="monospace"
                              >
                                {val >= 1000 ? `${Math.round(val / 1000)}k` : val}
                              </text>
                            </g>
                          );
                        })}

                        {trendChartSpec.series.map((m, idx) => {
                          const baseX = 84 + idx * 124;
                          const hPortal = Math.max(2, (Math.max(0, m.portalItc) / trendChartSpec.maxVal) * 150);
                          const hBooks = Math.max(2, (Math.max(0, m.booksItc) / trendChartSpec.maxVal) * 150);
                          const hNet = Math.max(2, (Math.max(0, m.netClaimableItc) / trendChartSpec.maxVal) * 150);
                          const isHover = hoveredPeriodIdx === idx;
                          return (
                            <g
                              key={m.period}
                              onMouseEnter={() => setHoveredPeriodIdx(idx)}
                              onMouseLeave={() => setHoveredPeriodIdx(null)}
                              className="cursor-pointer"
                            >
                              {isHover && (
                                <rect
                                  x={baseX - 8}
                                  y={20}
                                  width={96}
                                  height={165}
                                  rx={6}
                                  fill="#F8FAFC"
                                />
                              )}
                              <rect
                                x={baseX}
                                y={180 - hPortal}
                                width={22}
                                height={hPortal}
                                rx={3}
                                fill="#0F766E"
                              />
                              <rect
                                x={baseX + 26}
                                y={180 - hBooks}
                                width={22}
                                height={hBooks}
                                rx={3}
                                fill="#94A3B8"
                              />
                              <rect
                                x={baseX + 52}
                                y={180 - hNet}
                                width={22}
                                height={hNet}
                                rx={3}
                                fill="#16A34A"
                              />
                              <text
                                x={baseX + 37}
                                y={200}
                                textAnchor="middle"
                                fontSize="11"
                                fontWeight={isHover ? '700' : '500'}
                                fill="#334155"
                                fontFamily="monospace"
                              >
                                {m.period}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  )}

                  {hoveredPeriodIdx !== null && trendChartSpec.series[hoveredPeriodIdx] && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                      <span className="font-semibold text-slate-900">
                        Period {trendChartSpec.series[hoveredPeriodIdx].period}
                      </span>
                      <span>2B: {fmtInr(trendChartSpec.series[hoveredPeriodIdx].portalItc)}</span>
                      <span>Books: {fmtInr(trendChartSpec.series[hoveredPeriodIdx].booksItc)}</span>
                      <span className="text-rose-700">
                        Reversals: {fmtInr(trendChartSpec.series[hoveredPeriodIdx].reversals)}
                      </span>
                      <span className="text-emerald-700 font-semibold">
                        Net Claimable: {fmtInr(trendChartSpec.series[hoveredPeriodIdx].netClaimableItc)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Month-wise ITC Movement Ledger Table */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Month-wise ITC Movement Ledger
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                          <th className="py-2.5 px-4">Period</th>
                          <th className="py-2.5 px-4 text-right">GSTR-2B ITC</th>
                          <th className="py-2.5 px-4 text-right">Books ITC</th>
                          <th className="py-2.5 px-4 text-right">Reversals</th>
                          <th className="py-2.5 px-4 text-right">Reclaims</th>
                          <th className="py-2.5 px-4 text-right">Blocked / Deferred</th>
                          <th className="py-2.5 px-4 text-right">Net Claimable</th>
                          <th className="py-2.5 px-4 text-right">Variance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {itcData.monthlyMovement.map((m) => (
                          <tr key={m.period} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-semibold text-slate-900">{m.period}</td>
                            <td className="py-2.5 px-4 text-right">{fmtInr(m.portalItc)}</td>
                            <td className="py-2.5 px-4 text-right">{fmtInr(m.booksItc)}</td>
                            <td className="py-2.5 px-4 text-right text-rose-700">
                              {m.reversals > 0 ? `-${fmtInr(m.reversals)}` : '₹0.00'}
                            </td>
                            <td className="py-2.5 px-4 text-right text-emerald-700">
                              {m.reclaims > 0 ? `+${fmtInr(m.reclaims)}` : '₹0.00'}
                            </td>
                            <td className="py-2.5 px-4 text-right text-amber-700">
                              {fmtInr(m.blockedOrDeferred)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-semibold text-teal-900">
                              {fmtInr(m.netClaimableItc)}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              {fmtSignedInr(m.variance)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* 4. REVERSAL & RECLAIM TRACKING */}
            {subTab === 'reversals' && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      ITC Reversal &amp; Reclaim Register (Rule 37, Rule 42/43 &amp; Section 17(5))
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Total Reversals:{' '}
                      <strong className="font-mono text-rose-700">
                        {fmtInr(itcData.totals.totalReversals)}
                      </strong>{' '}
                      · Total Reclaims:{' '}
                      <strong className="font-mono text-emerald-700">
                        {fmtInr(itcData.totals.totalReclaims)}
                      </strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!activeClient}
                    onClick={() => {
                      setAdjPeriod(reconciliationResult.returnPeriod);
                      setAdjError('');
                      setShowAdjModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Log Reversal / Reclaim
                  </button>
                </div>

                {clientAdjustments.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    No ITC reversals or reclaims logged yet. Record Rule 37 (180-day non-payment), Rule 42/43 apportionment, Section 17(5) blocked credit reversals, or eligible reclaims here.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                          <th className="py-2.5 px-4">Period &amp; Kind</th>
                          <th className="py-2.5 px-4">Statutory Rule &amp; 3B Ref</th>
                          <th className="py-2.5 px-4">Supplier / Invoice</th>
                          <th className="py-2.5 px-4 text-right">Tax Breakup &amp; Total</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {clientAdjustments.map((adj) => {
                          const meta = ADJUSTMENT_TYPE_META[adj.adjustmentType];
                          return (
                            <tr key={adj.id} className="hover:bg-slate-50/70">
                              <td className="py-3 px-4 whitespace-nowrap">
                                <div
                                  className={`font-semibold capitalize ${
                                    adj.entryKind === 'reversal' ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                                >
                                  {adj.entryKind}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {adj.returnPeriod}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-medium text-slate-900">
                                  {meta?.label || adj.adjustmentType}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {adj.gstr3bTableRef} · {adj.reason}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="text-slate-800">{adj.supplierName || 'General'}</div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {adj.invoiceNumber || '—'}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                                <div className="font-semibold text-slate-900">
                                  {adj.entryKind === 'reversal' ? '-' : '+'}
                                  {fmtInr(adj.totalAmount)}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  I:{adj.igst} C:{adj.cgst} S:{adj.sgst}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <select
                                  value={adj.status}
                                  disabled={busyId === adj.id}
                                  onChange={async (e) => {
                                    setBusyId(adj.id);
                                    try {
                                      await onUpdateItcAdjustment(adj.id, {
                                        status: e.target.value as GstItcAdjustment['status'],
                                      });
                                    } finally {
                                      setBusyId(null);
                                    }
                                  }}
                                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
                                >
                                  <option value="draft">Draft</option>
                                  <option value="applied_in_3b">Applied in GSTR-3B</option>
                                  <option value="reclaimed">Reclaimed</option>
                                </select>
                              </td>
                              <td className="py-3 px-4 text-right">
                                <button
                                  type="button"
                                  disabled={busyId === adj.id}
                                  onClick={async () => {
                                    setBusyId(adj.id);
                                    try {
                                      await onDeleteItcAdjustment(adj.id);
                                    } finally {
                                      setBusyId(null);
                                    }
                                  }}
                                  className="text-rose-600 hover:text-rose-800 disabled:opacity-50 cursor-pointer"
                                  title="Delete entry"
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

            {/* 5. BLOCKED-CREDIT REVIEW CHECKLIST (SECTION 17(5)) */}
            {subTab === 'checklist' && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-amber-700" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Section 17(5) Blocked-Credit Review Checklist
                      </h3>
                      <p className="text-xs text-slate-500">
                        Mandatory pre-filing screening for ineligible inward supplies. Progress:{' '}
                        <strong className="font-mono text-slate-900">
                          {reviewedChecklistCount} / {SECTION_17_5_CHECKLIST_ITEMS.length}
                        </strong>{' '}
                        clauses reviewed · Blocked ITC identified:{' '}
                        <strong className="font-mono text-rose-700">
                          {fmtInr(itcData.totals.checklistBlockedItc)}
                        </strong>
                      </p>
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-slate-100">
                  {SECTION_17_5_CHECKLIST_ITEMS.map((clause) => {
                    const saved = checklistByKey.get(clause.key);
                    const draft = checklistDrafts[clause.key] || {
                      status: saved?.checklistStatus || 'pending_review',
                      blockedAmount: String(saved?.blockedAmount || 0),
                      note: saved?.reviewerNote || '',
                    };
                    const updateDraft = (patch: Partial<typeof draft>) => {
                      setChecklistDrafts((prev) => ({
                        ...prev,
                        [clause.key]: { ...draft, ...patch },
                      }));
                    };
                    const isSaving = savingItemKey === clause.key;
                    return (
                      <div
                        key={clause.key}
                        className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/50"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-semibold text-slate-900 flex items-center gap-2">
                            <span className="font-mono text-teal-800">{clause.section}</span>
                            <span className="text-slate-300">·</span>
                            <span>{clause.title}</span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">{clause.guidance}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <select
                            value={draft.status}
                            onChange={(e) =>
                              updateDraft({
                                status: e.target.value as GstBlockedChecklistStatus,
                              })
                            }
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                          >
                            <option value="pending_review">Pending review</option>
                            <option value="verified_clean">Verified clean (No blocked ITC)</option>
                            <option value="blocked_credit_identified">Blocked credit identified</option>
                            <option value="not_applicable">Not applicable</option>
                          </select>

                          {draft.status === 'blocked_credit_identified' && (
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={draft.blockedAmount}
                              onChange={(e) => updateDraft({ blockedAmount: e.target.value })}
                              placeholder="Blocked ₹"
                              className="w-28 rounded-md border border-rose-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
                            />
                          )}

                          <input
                            type="text"
                            value={draft.note}
                            onChange={(e) => updateDraft({ note: e.target.value })}
                            placeholder="CA audit note..."
                            className="w-44 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                          />

                          <button
                            type="button"
                            disabled={!activeClient || isSaving}
                            onClick={() => handleSaveChecklistClause(clause)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {isSaving ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ClipboardList className="w-3.5 h-3.5" />
                            )}
                            Save
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 6. PENDING CLARIFICATION TRACKER */}
            {subTab === 'clarifications' && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Pending ITC Clarification Tracker
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {openClarificationsCount} open item{openClarificationsCount === 1 ? '' : 's'} · ITC currently on hold:{' '}
                      <strong className="font-mono text-amber-700">
                        {fmtInr(itcData.totals.openClarificationsItc)}
                      </strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!activeClient}
                    onClick={() => openPrefilledClarification()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Raise Clarification
                  </button>
                </div>

                {clientClarifications.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    No pending ITC clarifications logged. Use <strong>Ask Client</strong> on any invoice in the Eligibility Report or click <strong>Raise Clarification</strong> above.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                          <th className="py-2.5 px-4">Supplier &amp; Invoice</th>
                          <th className="py-2.5 px-4">Category &amp; Question</th>
                          <th className="py-2.5 px-4 text-right">ITC On Hold</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {clientClarifications.map((clar) => (
                          <tr key={clar.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900">{clar.supplierName}</div>
                              <div className="text-[11px] font-mono text-slate-500">
                                {clar.invoiceNumber || 'General'} · {clar.returnPeriod}
                              </div>
                              {clar.assignedTo && (
                                <div className="text-[11px] text-slate-500">Owner: {clar.assignedTo}</div>
                              )}
                            </td>
                            <td className="py-3 px-4 max-w-md">
                              <div className="font-medium text-teal-800">
                                {CLARIFICATION_CATEGORY_LABELS[clar.category]} ·{' '}
                                <span
                                  className={
                                    clar.priority === 'high' ? 'text-rose-700' : 'text-slate-600'
                                  }
                                >
                                  {clar.priority} priority
                                </span>
                              </div>
                              <div className="text-slate-700 mt-0.5">{clar.question}</div>
                              {clar.resolutionNote && (
                                <div className="text-[11px] text-emerald-800 mt-0.5">
                                  Resolution: {clar.resolutionNote}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-amber-800 whitespace-nowrap">
                              {fmtInr(clar.itcOnHold)}
                            </td>
                            <td className="py-3 px-4">
                              <select
                                value={clar.status}
                                disabled={busyId === clar.id}
                                onChange={async (e) => {
                                  setBusyId(clar.id);
                                  try {
                                    await onUpdateItcClarification(clar.id, {
                                      status: e.target.value as GstItcClarificationStatus,
                                    });
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
                              >
                                {Object.entries(CLARIFICATION_STATUS_LABELS).map(([k, lbl]) => (
                                  <option key={k} value={k}>
                                    {lbl}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                disabled={busyId === clar.id}
                                onClick={async () => {
                                  setBusyId(clar.id);
                                  try {
                                    await onDeleteItcClarification(clar.id);
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="text-rose-600 hover:text-rose-800 disabled:opacity-50 cursor-pointer"
                                title="Delete clarification"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* LOG ITC REVERSAL / RECLAIM MODAL */}
      {showAdjModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => setShowAdjModal(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-teal-700" />
                <h3 className="text-sm font-bold text-slate-900">Log ITC Reversal or Reclaim</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAdjModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form noValidate onSubmit={handleSubmitAdjustment} className="p-5 space-y-3.5 text-xs">
              {adjError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2">
                  {adjError}
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-700 mb-1">Reversal / Reclaim Rule *</label>
                <select
                  value={adjType}
                  onChange={(e) => {
                    const next = e.target.value as GstItcAdjustmentType;
                    setAdjType(next);
                    setAdjTableRef(ADJUSTMENT_TYPE_META[next].defaultTable);
                  }}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  {Object.entries(ADJUSTMENT_TYPE_META).map(([k, meta]) => (
                    <option key={k} value={k}>
                      [{meta.kind.toUpperCase()}] {meta.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Return Period</label>
                  <input
                    type="text"
                    value={adjPeriod}
                    onChange={(e) => setAdjPeriod(e.target.value)}
                    placeholder="2026-04"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">GSTR-3B Table Ref</label>
                  <input
                    type="text"
                    value={adjTableRef}
                    onChange={(e) => setAdjTableRef(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Supplier Name</label>
                  <input
                    type="text"
                    value={adjSupplierName}
                    onChange={(e) => setAdjSupplierName(e.target.value)}
                    placeholder="Optional supplier name"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Invoice #</label>
                  <input
                    type="text"
                    value={adjInvoiceNo}
                    onChange={(e) => setAdjInvoiceNo(e.target.value)}
                    placeholder="Optional invoice no."
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2.5">
                {(
                  [
                    ['IGST (₹)', adjIgst, setAdjIgst],
                    ['CGST (₹)', adjCgst, setAdjCgst],
                    ['SGST (₹)', adjSgst, setAdjSgst],
                    ['Cess (₹)', adjCess, setAdjCess],
                  ] as const
                ).map(([lbl, val, setter]) => (
                  <div key={lbl}>
                    <label className="block font-medium text-slate-700 mb-1">{lbl}</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={val}
                      onChange={(e) => setter(e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs"
                    />
                  </div>
                ))}
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Statutory Reason / Working Note *</label>
                <textarea
                  rows={3}
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="e.g. Motor vehicle servicing invoice blocked u/s 17(5)(ab) or supplier payment delayed beyond 180 days..."
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowAdjModal(false)}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingAdj}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {submittingAdj && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RAISE PENDING CLARIFICATION MODAL */}
      {showClarModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => setShowClarModal(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Raise ITC Legal Clarification</h3>
              <button
                type="button"
                onClick={() => setShowClarModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form noValidate onSubmit={handleSubmitClarification} className="p-5 space-y-3.5 text-xs">
              {clarError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2">
                  {clarError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Supplier Name</label>
                  <input
                    type="text"
                    value={clarSupplierName}
                    onChange={(e) => setClarSupplierName(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Invoice #</label>
                  <input
                    type="text"
                    value={clarInvoiceNo}
                    onChange={(e) => setClarInvoiceNo(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={clarCategory}
                    onChange={(e) =>
                      setClarCategory(e.target.value as GstItcClarificationCategory)
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-xs"
                  >
                    {Object.entries(CLARIFICATION_CATEGORY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Priority</label>
                  <select
                    value={clarPriority}
                    onChange={(e) => setClarPriority(e.target.value as 'high' | 'medium' | 'low')}
                    className="w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-xs"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">ITC on Hold (₹)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={clarItcOnHold}
                    onChange={(e) => setClarItcOnHold(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2 py-2 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Assigned Reviewer</label>
                  <input
                    type="text"
                    value={clarAssignedTo}
                    onChange={(e) => setClarAssignedTo(e.target.value)}
                    placeholder="CA / Manager name"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Target Due Date</label>
                  <input
                    type="date"
                    value={clarDueDate}
                    onChange={(e) => setClarDueDate(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Clarification Question *</label>
                <textarea
                  rows={3}
                  value={clarQuestion}
                  onChange={(e) => setClarQuestion(e.target.value)}
                  placeholder="Describe the legal/factual confirmation needed before claiming ITC..."
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowClarModal(false)}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingClar}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {submittingClar && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save Clarification
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
