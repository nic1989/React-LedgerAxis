import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  BookmarkCheck,
  Check,
  CheckCircle2,
  Download,
  Eye,
  GitCompareArrows,
  Link2,
  Loader2,
  Play,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlink2,
  X,
} from 'lucide-react';
import {
  DEFAULT_RECONCILIATION_RULES,
  FINANCIAL_YEARS,
  GST_EXCEPTION_LABELS,
  type Client,
  type GstExceptionCategory,
  type GstImportBatch,
  type GstInvoiceRecord,
  type GstMatchCorrection,
  type GstMatchOutcome,
  type GstReconciledItem,
  type GstReconciliationResult,
  type GstReconciliationRules,
  type GstReconciliationRun,
  type GstReconciliationSummaryStats,
} from '../../types';
import {
  buildManualGstMatchApi,
  exportGstReconciliationExcel,
  runGstReconciliationApi,
} from '../../lib/api';
import { DataTable, type ColumnDef } from '../ui/DataTable';

interface GstReconciliationTabProps {
  clients: Client[];
  gstBatches: GstImportBatch[];
  gstMatchCorrections: GstMatchCorrection[];
  selectedFy: string;
  onSelectFy: (fy: string) => void;
  preselectedClientId?: string;
  preselectedGstin?: string;
  onCreateReconciliation: (
    client: Client,
    input: Omit<
      GstReconciliationRun,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onCreateMatchCorrection: (
    client: Client,
    input: Omit<
      GstMatchCorrection,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onDeleteMatchCorrection: (correctionId: string) => Promise<void>;
  onNavigateToImport?: (clientId: string, gstin?: string) => void;
  sharedResult?: GstReconciliationResult | null;
  onSharedResultChange?: (next: GstReconciliationResult | null) => void;
  onSelectClientId?: (clientId: string) => void;
}

const RETURN_PERIOD_OPTIONS = [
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
  '2025-10',
  '2025-11',
  '2025-12',
  '2026-01',
  '2026-02',
  '2026-03',
];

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
  const sign = val > 0 ? '+' : '-';
  return `${sign}₹${Math.abs(val).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function normalizeInvClient(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^0+/, '');
}

function extractInvPrefix(raw: string): string {
  const upper = String(raw || '').trim().toUpperCase();
  const match = upper.match(/^([A-Z0-9/-]+?)(?:\d{3,})$/);
  if (match && match[1]) return match[1].replace(/[-/]+$/, '');
  const parts = upper.split(/[-/]/);
  return parts.length > 1 ? parts.slice(0, -1).join('/') : '';
}

function recomputeSummary(items: GstReconciledItem[]): GstReconciliationSummaryStats {
  let matchedCount = 0;
  let partialCount = 0;
  let unmatchedCount = 0;
  let portalTotalCount = 0;
  let booksTotalCount = 0;
  let portalTaxableTotal = 0;
  let booksTaxableTotal = 0;
  let portalItcTotal = 0;
  let booksItcTotal = 0;
  let learnedCorrectionsApplied = 0;

  const exceptionCounts: Record<GstExceptionCategory, number> = {
    missing_in_2b: 0,
    missing_in_pr: 0,
    tax_mismatch: 0,
    gstin_mismatch: 0,
    duplicate_invoice: 0,
    date_mismatch: 0,
  };
  const strategyCounts: Record<string, number> = {};

  for (const item of items) {
    if (item.outcome === 'matched') matchedCount += 1;
    else if (item.outcome === 'partial') partialCount += 1;
    else unmatchedCount += 1;

    portalTotalCount += item.portalRows.length;
    booksTotalCount += item.booksRows.length;
    portalTaxableTotal += item.portalTaxable;
    booksTaxableTotal += item.booksTaxable;
    portalItcTotal += item.portalTotalTax;
    booksItcTotal += item.booksTotalTax;

    for (const cat of item.exceptionCategories) {
      exceptionCounts[cat] = (exceptionCounts[cat] || 0) + 1;
    }

    const strat = item.explanation.strategy;
    strategyCounts[strat] = (strategyCounts[strat] || 0) + 1;
    if (strat === 'learned_correction') learnedCorrectionsApplied += 1;
  }

  return {
    totalInvoices: items.length,
    matchedCount,
    partialCount,
    unmatchedCount,
    portalTotalCount,
    booksTotalCount,
    portalTaxableTotal: round2(portalTaxableTotal),
    booksTaxableTotal: round2(booksTaxableTotal),
    taxableVariance: round2(booksTaxableTotal - portalTaxableTotal),
    portalItcTotal: round2(portalItcTotal),
    booksItcTotal: round2(booksItcTotal),
    itcVariance: round2(booksItcTotal - portalItcTotal),
    exceptionCounts,
    strategyCounts,
    learnedCorrectionsApplied,
  };
}

function buildStandaloneUnmatchedItem(
  row: GstInvoiceRecord,
  source: 'gstr_2b' | 'purchase_register'
): GstReconciledItem {
  const isPortal = source === 'gstr_2b';
  const sign = row.documentType === 'CN' ? -1 : 1;
  const taxable = round2(row.taxableValue * sign);
  const igst = round2(row.igst * sign);
  const cgst = round2(row.cgst * sign);
  const sgst = round2(row.sgst * sign);
  const cess = round2(row.cess * sign);
  const totalTax = round2(igst + cgst + sgst + cess);

  const exceptions: GstExceptionCategory[] = [isPortal ? 'missing_in_pr' : 'missing_in_2b'];
  if (row.possibleDuplicateOf) exceptions.push('duplicate_invoice');

  return {
    id: `unlinked_${row.uid}_${Date.now().toString(36)}`,
    outcome: 'unmatched',
    relationType: isPortal ? 'ONLY_2B' : 'ONLY_PR',
    portalRows: isPortal ? [row] : [],
    booksRows: isPortal ? [] : [row],
    supplierGstin: row.counterpartyGstin,
    supplierName: row.partyName || row.counterpartyGstin,
    portalInvoiceLabel: isPortal ? row.documentNumber : '—',
    booksInvoiceLabel: isPortal ? '—' : row.documentNumber,
    docTypes: row.documentType,
    portalTaxable: isPortal ? taxable : 0,
    booksTaxable: isPortal ? 0 : taxable,
    taxableDiff: isPortal ? round2(-taxable) : taxable,
    portalIgst: isPortal ? igst : 0,
    booksIgst: isPortal ? 0 : igst,
    portalCgst: isPortal ? cgst : 0,
    booksCgst: isPortal ? 0 : cgst,
    portalSgst: isPortal ? sgst : 0,
    booksSgst: isPortal ? 0 : sgst,
    portalCess: isPortal ? cess : 0,
    booksCess: isPortal ? 0 : cess,
    portalTotalTax: isPortal ? totalTax : 0,
    booksTotalTax: isPortal ? 0 : totalTax,
    taxDiff: isPortal ? round2(-totalTax) : totalTax,
    dateDiffDays: null,
    exceptionCategories: exceptions,
    hasDuplicateWarning: Boolean(row.possibleDuplicateOf),
    explanation: {
      strategy: isPortal ? 'unmatched_2b' : 'unmatched_pr',
      strategyLabel: isPortal ? 'Unmatched (Only in GSTR-2B)' : 'Unmatched (Only in Purchase Register)',
      confidencePct: 0,
      headline: isPortal
        ? 'Unlinked invoice — present in GSTR-2B, awaiting manual link or purchase booking.'
        : 'Unlinked invoice — present in Purchase Register, awaiting manual link or supplier filing.',
      matchedFields: [],
      toleratedDifferences: [],
    },
  };
}

function scoreManualCandidate(
  portalRow: GstInvoiceRecord,
  selectedBooks: GstInvoiceRecord[],
  corrections: GstMatchCorrection[]
): { score: number; reasons: string[] } {
  if (selectedBooks.length === 0) return { score: 0, reasons: [] };
  const reasons: string[] = [];
  let score = 0;

  const booksGstins = new Set(selectedBooks.map((r) => r.counterpartyGstin.toUpperCase()));
  const booksPans = new Set(selectedBooks.map((r) => r.counterpartyGstin.slice(2, 12).toUpperCase()));
  const pGstin = portalRow.counterpartyGstin.toUpperCase();
  const pPan = pGstin.slice(2, 12);

  if (booksGstins.has(pGstin)) {
    score += 40;
    reasons.push('Same supplier GSTIN');
  } else if (pPan.length === 10 && booksPans.has(pPan)) {
    score += 28;
    reasons.push('Same legal PAN (branch GSTIN)');
  }

  const booksTaxableSum = selectedBooks.reduce(
    (acc, r) => acc + (r.documentType === 'CN' ? -r.taxableValue : r.taxableValue),
    0
  );
  const pSignedTaxable = portalRow.documentType === 'CN' ? -portalRow.taxableValue : portalRow.taxableValue;
  const taxableGap = Math.abs(booksTaxableSum - pSignedTaxable);
  if (taxableGap <= 1) {
    score += 35;
    reasons.push('Exact taxable value');
  } else if (taxableGap <= Math.max(50, Math.abs(booksTaxableSum) * 0.02)) {
    score += 24;
    reasons.push(`Close taxable value (Δ ${fmtInr(taxableGap)})`);
  } else if (taxableGap <= Math.abs(booksTaxableSum) * 0.15) {
    score += 10;
    reasons.push('Similar taxable amount');
  }

  const pNorm = normalizeInvClient(portalRow.documentNumber);
  const pDigits = pNorm.replace(/[^0-9]/g, '');
  for (const b of selectedBooks) {
    const bNorm = normalizeInvClient(b.documentNumber);
    const bDigits = bNorm.replace(/[^0-9]/g, '');
    if (pNorm && pNorm === bNorm) {
      score += 25;
      reasons.push('Normalized invoice # matches');
      break;
    } else if (pDigits.length >= 3 && bDigits.length >= 3 && (pDigits.endsWith(bDigits) || bDigits.endsWith(pDigits))) {
      score += 16;
      reasons.push('Invoice numeric suffix matches');
      break;
    }
  }

  // Check learned corrections hint
  const hasSavedHint = corrections.some(
    (c) =>
      (c.supplierGstin === pGstin && selectedBooks.some((b) => c.booksGstin === b.counterpartyGstin.toUpperCase())) ||
      (c.normalizedPortalNo && c.normalizedPortalNo === pNorm)
  );
  if (hasSavedHint) {
    score += 20;
    reasons.push('Matches saved correction pattern');
  }

  return { score: Math.min(100, score), reasons };
}

export const GstReconciliationTab: React.FC<GstReconciliationTabProps> = ({
  clients,
  gstBatches,
  gstMatchCorrections,
  selectedFy,
  onSelectFy,
  preselectedClientId,
  preselectedGstin,
  onCreateReconciliation,
  onCreateMatchCorrection,
  onDeleteMatchCorrection,
  onNavigateToImport,
  sharedResult,
  onSharedResultChange,
  onSelectClientId,
}) => {
  const [selectedClientId, setSelectedClientId] = useState<string>(
    preselectedClientId || clients[0]?.id || ''
  );
  const [selectedGstin, setSelectedGstin] = useState<string>(preselectedGstin || '');
  const [returnPeriod, setReturnPeriod] = useState<string>('2026-04');

  const [selectedPortalBatchIds, setSelectedPortalBatchIds] = useState<string[]>([]);
  const [selectedBooksBatchIds, setSelectedBooksBatchIds] = useState<string[]>([]);

  const [rules, setRules] = useState<GstReconciliationRules>(DEFAULT_RECONCILIATION_RULES);
  const [showRulesPanel, setShowRulesPanel] = useState<boolean>(false);

  const [result, setResultState] = useState<GstReconciliationResult | null>(sharedResult ?? null);
  const setResult = (next: GstReconciliationResult | null) => {
    setResultState(next);
    onSharedResultChange?.(next);
  };
  useEffect(() => {
    if (sharedResult !== undefined) {
      setResultState(sharedResult);
    }
  }, [sharedResult]);
  const [usedSampleMode, setUsedSampleMode] = useState<boolean>(false);
  const [running, setRunning] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [savingRun, setSavingRun] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Sub-views below summary
  const [subView, setSubView] = useState<'ledger' | 'manual' | 'corrections'>('ledger');

  // Ledger filters
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | GstMatchOutcome>('all');
  const [exceptionFilter, setExceptionFilter] = useState<'all' | GstExceptionCategory>('all');
  const [strategyFilter, setStrategyFilter] = useState<string>('all');

  // Explainable Match Inspector modal
  const [inspectedItem, setInspectedItem] = useState<GstReconciledItem | null>(null);

  // Manual Matching Workbench state
  const [selectedManualBooksUids, setSelectedManualBooksUids] = useState<Set<string>>(new Set());
  const [selectedManualPortalUids, setSelectedManualPortalUids] = useState<Set<string>>(new Set());
  const [manualSearchBooks, setManualSearchBooks] = useState<string>('');
  const [manualSearchPortal, setManualSearchPortal] = useState<string>('');
  const [saveAsCorrection, setSaveAsCorrection] = useState<boolean>(true);
  const [correctionScope, setCorrectionScope] = useState<GstMatchCorrection['ruleScope']>('invoice_pair');
  const [manualNote, setManualNote] = useState<string>('');
  const [linkingManual, setLinkingManual] = useState<boolean>(false);
  const [deletingCorrectionId, setDeletingCorrectionId] = useState<string | null>(null);

  // Sync client selection
  useEffect(() => {
    if (preselectedClientId && clients.some((c) => c.id === preselectedClientId)) {
      setSelectedClientId(preselectedClientId);
    } else if (!selectedClientId && clients.length > 0) {
      setSelectedClientId(clients[0].id);
    }
  }, [preselectedClientId, clients, selectedClientId]);

  const activeClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || null,
    [clients, selectedClientId]
  );

  // Sync GSTIN and client-configured default tolerances when client changes
  useEffect(() => {
    if (!activeClient) return;
    const gstins = activeClient.gstRegistrations || [];
    if (preselectedGstin && gstins.some((g) => g.gstin === preselectedGstin)) {
      setSelectedGstin(preselectedGstin);
    } else if (gstins.length > 0 && !gstins.some((g) => g.gstin === selectedGstin)) {
      setSelectedGstin(gstins[0].gstin);
    } else if (gstins.length === 0) {
      setSelectedGstin('');
    }

    if (activeClient.gstTaxConfig) {
      setRules((prev) => ({
        ...prev,
        taxableTolerance: activeClient.gstTaxConfig?.amountTolerance ?? prev.taxableTolerance,
        taxTolerance: Math.min(
          prev.taxTolerance,
          activeClient.gstTaxConfig?.amountTolerance ?? prev.taxTolerance
        ),
        dateToleranceDays: activeClient.gstTaxConfig?.dateToleranceDays ?? prev.dateToleranceDays,
      }));
    }
  }, [activeClient, preselectedGstin]);

  // Filter imported batches for the active client
  const clientPortalBatches = useMemo(() => {
    return gstBatches.filter(
      (b) =>
        b.clientId === selectedClientId &&
        (b.datasetType === 'gstr_2b' || b.datasetType === 'gstr_2a' || b.datasetType === 'cdn_notes') &&
        (!selectedFy || b.financialYear === selectedFy)
    );
  }, [gstBatches, selectedClientId, selectedFy]);

  const clientBooksBatches = useMemo(() => {
    return gstBatches.filter(
      (b) =>
        b.clientId === selectedClientId &&
        (b.datasetType === 'purchase_register' || b.datasetType === 'cdn_notes' || b.datasetType === 'other_export') &&
        (!selectedFy || b.financialYear === selectedFy)
    );
  }, [gstBatches, selectedClientId, selectedFy]);

  // Auto-select latest GSTR-2B and Purchase Register batches when client/FY changes
  useEffect(() => {
    setSelectedPortalBatchIds(clientPortalBatches.length > 0 ? [clientPortalBatches[0].id] : []);
    setSelectedBooksBatchIds(clientBooksBatches.length > 0 ? [clientBooksBatches[0].id] : []);
  }, [selectedClientId, selectedFy, clientPortalBatches.length, clientBooksBatches.length]);

  const clientCorrections = useMemo(
    () => gstMatchCorrections.filter((c) => !selectedClientId || c.clientId === selectedClientId),
    [gstMatchCorrections, selectedClientId]
  );

  // Run reconciliation against server engine
  const handleRunReconciliation = async (forceSample: boolean) => {
    setFeedback(null);
    if (!activeClient && !forceSample) {
      setFeedback({ type: 'error', text: 'Please select a client profile first.' });
      return;
    }

    const portalSelected = clientPortalBatches.filter((b) => selectedPortalBatchIds.includes(b.id));
    const booksSelected = clientBooksBatches.filter((b) => selectedBooksBatchIds.includes(b.id));
    const shouldUseSample =
      forceSample || (portalSelected.length === 0 && booksSelected.length === 0);

    setRunning(true);
    try {
      const response = await runGstReconciliationApi({
        clientId: activeClient?.id || 'sample_client',
        gstin: selectedGstin || activeClient?.gstRegistrations?.[0]?.gstin || '27AABCS1429B1Z5',
        financialYear: selectedFy,
        returnPeriod,
        portalBatchIds: shouldUseSample ? [] : portalSelected.map((b) => b.id),
        booksBatchIds: shouldUseSample ? [] : booksSelected.map((b) => b.id),
        portalJobIds: shouldUseSample
          ? []
          : portalSelected.map((b) => b.jobId).filter(Boolean),
        booksJobIds: shouldUseSample
          ? []
          : booksSelected.map((b) => b.jobId).filter(Boolean),
        portalFallbackRows: shouldUseSample
          ? []
          : portalSelected.flatMap((b) => b.validRowSamples || []),
        booksFallbackRows: shouldUseSample
          ? []
          : booksSelected.flatMap((b) => b.validRowSamples || []),
        useSampleDataset: shouldUseSample,
        rules,
        savedCorrections: clientCorrections,
      });

      setResult(response);
      setUsedSampleMode(shouldUseSample);
      setOutcomeFilter('all');
      setExceptionFilter('all');
      setStrategyFilter('all');
      setSelectedManualBooksUids(new Set());
      setSelectedManualPortalUids(new Set());
      setFeedback({
        type: 'success',
        text: shouldUseSample
          ? `Reconciliation completed on realistic Indian GST sample data (${response.summary.totalInvoices} records analyzed across exact, normalized, tolerance, 1:N, N:1, and CN/DN strategies).`
          : `Reconciliation completed: ${response.summary.matchedCount} matched, ${response.summary.partialCount} partial, ${response.summary.unmatchedCount} unmatched.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to run reconciliation.',
      });
    } finally {
      setRunning(false);
    }
  };

  const handleSaveRunHistory = async () => {
    if (!result || !activeClient) {
      setFeedback({ type: 'error', text: 'Select a client and run reconciliation before saving to history.' });
      return;
    }
    setSavingRun(true);
    setFeedback(null);
    try {
      const status: GstReconciliationRun['status'] =
        result.summary.unmatchedCount === 0 && result.summary.partialCount === 0
          ? 'reconciled'
          : result.summary.unmatchedCount > 0
            ? 'action_required'
            : 'in_review';
      await onCreateReconciliation(activeClient, {
        gstin: result.gstin,
        financialYear: result.financialYear,
        returnPeriod: result.returnPeriod,
        reconciliationType: 'GSTR-2B vs Purchase Register',
        sourceBatchIds: [...result.portalBatchIds, ...result.booksBatchIds],
        status,
        matchedCount: result.summary.matchedCount,
        mismatchedCount: result.summary.partialCount,
        missingInPortalCount: result.summary.exceptionCounts.missing_in_2b,
        missingInBooksCount: result.summary.exceptionCounts.missing_in_pr,
        taxableVariance: result.summary.taxableVariance,
        itcVariance: result.summary.itcVariance,
        summaryNote: `Tolerance ₹${result.rulesUsed.taxableTolerance} taxable / ₹${result.rulesUsed.taxTolerance} tax / ${result.rulesUsed.dateToleranceDays}d. 2B ITC ${fmtInr(result.summary.portalItcTotal)} vs Books ITC ${fmtInr(result.summary.booksItcTotal)}. Learned rules applied: ${result.summary.learnedCorrectionsApplied}.`,
      });
      setFeedback({
        type: 'success',
        text: `Saved ${result.returnPeriod} reconciliation summary to ${activeClient.name}'s GST reconciliation history.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save reconciliation run.',
      });
    } finally {
      setSavingRun(false);
    }
  };

  const handleExportExcel = async () => {
    if (!result) return;
    setExporting(true);
    setFeedback(null);
    try {
      await exportGstReconciliationExcel(result, activeClient?.name || 'Sample_Client');
      setFeedback({ type: 'success', text: 'Downloaded multi-sheet GSTR-2B Reconciliation Excel workbook.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Excel export failed.',
      });
    } finally {
      setExporting(false);
    }
  };

  // Filtered ledger items
  const filteredItems = useMemo(() => {
    if (!result) return [];
    const q = searchTerm.trim().toLowerCase();
    return result.items.filter((item) => {
      if (outcomeFilter !== 'all' && item.outcome !== outcomeFilter) return false;
      if (exceptionFilter !== 'all' && !item.exceptionCategories.includes(exceptionFilter)) return false;
      if (strategyFilter !== 'all' && item.explanation.strategy !== strategyFilter) return false;
      if (!q) return true;
      return (
        item.supplierName.toLowerCase().includes(q) ||
        item.supplierGstin.toLowerCase().includes(q) ||
        item.portalInvoiceLabel.toLowerCase().includes(q) ||
        item.booksInvoiceLabel.toLowerCase().includes(q) ||
        item.explanation.strategyLabel.toLowerCase().includes(q) ||
        item.explanation.headline.toLowerCase().includes(q)
      );
    });
  }, [result, outcomeFilter, exceptionFilter, strategyFilter, searchTerm]);

  // Manual Matching Workbench pools: unmatched + partial items decomposed to selectable invoice rows
  const manualPools = useMemo(() => {
    if (!result) return { booksPool: [] as Array<{ row: GstInvoiceRecord; parentItemId: string; outcome: GstMatchOutcome }>, portalPool: [] as Array<{ row: GstInvoiceRecord; parentItemId: string; outcome: GstMatchOutcome }> };
    const booksPool: Array<{ row: GstInvoiceRecord; parentItemId: string; outcome: GstMatchOutcome }> = [];
    const portalPool: Array<{ row: GstInvoiceRecord; parentItemId: string; outcome: GstMatchOutcome }> = [];
    for (const item of result.items) {
      if (item.outcome === 'matched') continue;
      for (const b of item.booksRows) {
        booksPool.push({ row: b, parentItemId: item.id, outcome: item.outcome });
      }
      for (const p of item.portalRows) {
        portalPool.push({ row: p, parentItemId: item.id, outcome: item.outcome });
      }
    }
    return { booksPool, portalPool };
  }, [result]);

  const selectedBooksRecords = useMemo(
    () => manualPools.booksPool.filter((e) => selectedManualBooksUids.has(e.row.uid)).map((e) => e.row),
    [manualPools.booksPool, selectedManualBooksUids]
  );

  const selectedPortalRecords = useMemo(
    () => manualPools.portalPool.filter((e) => selectedManualPortalUids.has(e.row.uid)).map((e) => e.row),
    [manualPools.portalPool, selectedManualPortalUids]
  );

  const rankedPortalPool = useMemo(() => {
    const q = manualSearchPortal.trim().toLowerCase();
    const list = manualPools.portalPool
      .filter((entry) => {
        if (!q) return true;
        return (
          entry.row.documentNumber.toLowerCase().includes(q) ||
          entry.row.counterpartyGstin.toLowerCase().includes(q) ||
          entry.row.partyName.toLowerCase().includes(q)
        );
      })
      .map((entry) => {
        const matchInfo = scoreManualCandidate(entry.row, selectedBooksRecords, clientCorrections);
        return { ...entry, ...matchInfo };
      });
    if (selectedBooksRecords.length > 0) {
      list.sort((a, b) => b.score - a.score);
    }
    return list;
  }, [manualPools.portalPool, manualSearchPortal, selectedBooksRecords, clientCorrections]);

  const filteredBooksPool = useMemo(() => {
    const q = manualSearchBooks.trim().toLowerCase();
    return manualPools.booksPool.filter((entry) => {
      if (!q) return true;
      return (
        entry.row.documentNumber.toLowerCase().includes(q) ||
        entry.row.counterpartyGstin.toLowerCase().includes(q) ||
        entry.row.partyName.toLowerCase().includes(q)
      );
    });
  }, [manualPools.booksPool, manualSearchBooks]);

  const manualTotals = useMemo(() => {
    const sumSide = (rows: GstInvoiceRecord[]) =>
      rows.reduce(
        (acc, r) => {
          const sign = r.documentType === 'CN' ? -1 : 1;
          return {
            taxable: round2(acc.taxable + r.taxableValue * sign),
            tax: round2(acc.tax + (r.igst + r.cgst + r.sgst + r.cess) * sign),
          };
        },
        { taxable: 0, tax: 0 }
      );
    const books = sumSide(selectedBooksRecords);
    const portal = sumSide(selectedPortalRecords);
    return {
      books,
      portal,
      taxableDiff: round2(books.taxable - portal.taxable),
      taxDiff: round2(books.tax - portal.tax),
    };
  }, [selectedBooksRecords, selectedPortalRecords]);

  // Execute manual match linking via server engine + optionally save learned correction
  const handleLinkManualSelection = async () => {
    if (!result || selectedBooksRecords.length === 0 || selectedPortalRecords.length === 0) return;
    setLinkingManual(true);
    setFeedback(null);
    try {
      const manualItem = await buildManualGstMatchApi({
        portalRows: selectedPortalRecords,
        booksRows: selectedBooksRecords,
        rules,
        note: manualNote.trim() || undefined,
      });

      const usedPortalUids = new Set(selectedPortalRecords.map((r) => r.uid));
      const usedBooksUids = new Set(selectedBooksRecords.map((r) => r.uid));

      // Rebuild item list: remove consumed rows from prior unmatched/partial items, preserve leftovers
      const nextItems: GstReconciledItem[] = [];
      for (const existing of result.items) {
        const touchedPortal = existing.portalRows.some((r) => usedPortalUids.has(r.uid));
        const touchedBooks = existing.booksRows.some((r) => usedBooksUids.has(r.uid));
        if (!touchedPortal && !touchedBooks) {
          nextItems.push(existing);
          continue;
        }
        const remainingPortal = existing.portalRows.filter((r) => !usedPortalUids.has(r.uid));
        const remainingBooks = existing.booksRows.filter((r) => !usedBooksUids.has(r.uid));
        for (const p of remainingPortal) nextItems.push(buildStandaloneUnmatchedItem(p, 'gstr_2b'));
        for (const b of remainingBooks) nextItems.push(buildStandaloneUnmatchedItem(b, 'purchase_register'));
      }
      nextItems.unshift(manualItem);

      setResult({
        ...result,
        items: nextItems,
        summary: recomputeSummary(nextItems),
      });

      // Optionally persist correction for future runs
      let savedCorrectionMsg = '';
      if (saveAsCorrection && activeClient) {
        const primaryPortal = selectedPortalRecords[0];
        const primaryBooks = selectedBooksRecords[0];
        await onCreateMatchCorrection(activeClient, {
          supplierGstin: primaryPortal.counterpartyGstin.toUpperCase(),
          booksGstin: primaryBooks.counterpartyGstin.toUpperCase(),
          portalInvoiceNo: primaryPortal.documentNumber,
          booksInvoiceNo: primaryBooks.documentNumber,
          normalizedPortalNo: normalizeInvClient(primaryPortal.documentNumber),
          normalizedBooksNo: normalizeInvClient(primaryBooks.documentNumber),
          ruleScope: correctionScope,
          portalPrefix: extractInvPrefix(primaryPortal.documentNumber),
          booksPrefix: extractInvPrefix(primaryBooks.documentNumber),
          note:
            manualNote.trim() ||
            `Manual ${manualItem.relationType} match: ${primaryPortal.documentNumber} ↔ ${primaryBooks.documentNumber}`,
          usageCount: 1,
        });
        savedCorrectionMsg = ' Saved rule for future matching suggestions.';
      }

      setSelectedManualBooksUids(new Set());
      setSelectedManualPortalUids(new Set());
      setManualNote('');
      setFeedback({
        type: 'success',
        text: `Linked ${selectedPortalRecords.length} GSTR-2B row(s) with ${selectedBooksRecords.length} Purchase Register row(s) (${manualItem.relationType}).${savedCorrectionMsg}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Manual invoice link failed.',
      });
    } finally {
      setLinkingManual(false);
    }
  };

  // Unlink an existing matched/partial item back into separate unmatched rows
  const handleUnlinkItem = (item: GstReconciledItem) => {
    if (!result || item.portalRows.length === 0 || item.booksRows.length === 0) return;
    const nextItems: GstReconciledItem[] = [];
    for (const existing of result.items) {
      if (existing.id !== item.id) {
        nextItems.push(existing);
        continue;
      }
      for (const p of existing.portalRows) nextItems.push(buildStandaloneUnmatchedItem(p, 'gstr_2b'));
      for (const b of existing.booksRows) nextItems.push(buildStandaloneUnmatchedItem(b, 'purchase_register'));
    }
    setResult({
      ...result,
      items: nextItems,
      summary: recomputeSummary(nextItems),
    });
    setInspectedItem(null);
    setFeedback({
      type: 'success',
      text: `Unlinked ${item.portalInvoiceLabel} / ${item.booksInvoiceLabel}. Both sides moved to Manual Matching workbench.`,
    });
  };

  // Columns for the Detailed Match Ledger DataTable
  const ledgerColumns: ColumnDef<GstReconciledItem>[] = useMemo(
    () => [
      {
        key: 'supplier',
        header: 'Supplier & GSTIN',
        sortable: true,
        sortValue: (row) => row.supplierName,
        render: (row) => (
          <div className="min-w-[180px]">
            <div className="font-medium text-slate-900 truncate max-w-[230px]">{row.supplierName}</div>
            <div className="text-xs font-mono text-slate-500 mt-0.5 flex items-center gap-1.5">
              <span>{row.supplierGstin || '—'}</span>
              {row.hasDuplicateWarning && (
                <span className="text-rose-700 font-sans font-medium">· Possible duplicate</span>
              )}
            </div>
          </div>
        ),
      },
      {
        key: 'invoices',
        header: 'GSTR-2B ↔ Purchase Register',
        sortable: true,
        sortValue: (row) => `${row.portalInvoiceLabel} ${row.booksInvoiceLabel}`,
        render: (row) => (
          <div className="min-w-[210px] space-y-0.5">
            <div className="text-xs font-mono text-slate-800">
              <span className="text-slate-400 font-sans mr-1">2B:</span>
              {row.portalInvoiceLabel}
            </div>
            <div className="text-xs font-mono text-slate-800">
              <span className="text-slate-400 font-sans mr-1">PR:</span>
              {row.booksInvoiceLabel}
            </div>
            <div className="text-[11px] text-slate-500">
              {row.docTypes} · {row.relationType}
              {row.dateDiffDays !== null && row.dateDiffDays > 0 ? ` · Δ ${row.dateDiffDays}d` : ''}
            </div>
          </div>
        ),
      },
      {
        key: 'taxable',
        header: 'Taxable (2B / PR)',
        align: 'right',
        sortable: true,
        sortValue: (row) => Math.max(Math.abs(row.portalTaxable), Math.abs(row.booksTaxable)),
        render: (row) => (
          <div className="font-mono tabular-nums text-xs whitespace-nowrap">
            <div className="text-slate-800">{fmtInr(row.portalTaxable)}</div>
            <div className="text-slate-500">{fmtInr(row.booksTaxable)}</div>
            {row.taxableDiff !== 0 && (
              <div className="text-[11px] font-medium text-amber-700">{fmtSignedInr(row.taxableDiff)}</div>
            )}
          </div>
        ),
      },
      {
        key: 'itc',
        header: 'Total ITC (2B / PR)',
        align: 'right',
        sortable: true,
        sortValue: (row) => Math.abs(row.taxDiff),
        render: (row) => (
          <div className="font-mono tabular-nums text-xs whitespace-nowrap">
            <div className="text-slate-900 font-medium">{fmtInr(row.portalTotalTax)}</div>
            <div className="text-slate-500">{fmtInr(row.booksTotalTax)}</div>
            {row.taxDiff !== 0 && (
              <div className="text-[11px] font-medium text-rose-600">{fmtSignedInr(row.taxDiff)}</div>
            )}
          </div>
        ),
      },
      {
        key: 'outcome',
        header: 'Status & Matching Logic',
        sortable: true,
        sortValue: (row) => `${row.outcome}_${row.explanation.confidencePct}`,
        render: (row) => {
          const outcomeTone =
            row.outcome === 'matched'
              ? 'text-emerald-700'
              : row.outcome === 'partial'
                ? 'text-amber-700'
                : 'text-rose-600';
          const outcomeLabel =
            row.outcome === 'matched'
              ? 'Matched'
              : row.outcome === 'partial'
                ? 'Partial match'
                : 'Unmatched';
          return (
            <div className="min-w-[200px]">
              <div className="text-xs flex items-center gap-1.5">
                <span className={`font-semibold ${outcomeTone}`}>{outcomeLabel}</span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-700">{row.explanation.strategyLabel}</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                {row.explanation.toleratedDifferences.length > 0
                  ? `Tolerated: ${row.explanation.toleratedDifferences[0]}`
                  : row.exceptionCategories.length > 0
                    ? row.exceptionCategories
                        .map((c) => GST_EXCEPTION_LABELS.find((x) => x.id === c)?.label || c)
                        .join(' · ')
                    : row.explanation.headline}
              </div>
            </div>
          );
        },
      },
      {
        key: 'inspect',
        header: 'Explain',
        align: 'right',
        render: (row) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setInspectedItem(row);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-teal-800 hover:text-teal-950 border border-slate-200 hover:border-teal-300 rounded-md bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            Why matched
          </button>
        ),
      },
    ],
    []
  );

  const toggleBatchSelection = (
    batchId: string,
    current: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>
  ) => {
    if (current.includes(batchId)) {
      setter(current.filter((id) => id !== batchId));
    } else {
      setter([...current, batchId]);
    }
  };

  return (
    <div className="space-y-6">
      {/* Control Bar: Client, GSTIN, Period, Datasets, Run Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              GSTR-2B vs Purchase Register Reconciliation
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Automated 10-field matching engine with configurable tolerances, 1:N &amp; N:1 linking, CN/DN adjustments, and field-level match explainability.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowRulesPanel((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showRulesPanel
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Matching Rules
            </button>

            <button
              type="button"
              onClick={() => handleRunReconciliation(true)}
              disabled={running}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-teal-700" />
              Run Sample Reconciliation
            </button>

            <button
              type="button"
              onClick={() => handleRunReconciliation(false)}
              disabled={running || !activeClient}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {running ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {running ? 'Reconciling...' : 'Run Reconciliation'}
            </button>
          </div>
        </div>

        {/* Selector Row */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Client Profile</label>
            <select
              value={selectedClientId}
              onChange={(e) => {
                setSelectedClientId(e.target.value);
                onSelectClientId?.(e.target.value);
              }}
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
              {activeClient?.gstRegistrations && activeClient.gstRegistrations.length > 0 ? (
                activeClient.gstRegistrations.map((g) => (
                  <option key={g.gstin} value={g.gstin}>
                    {g.gstin} ({g.state})
                  </option>
                ))
              ) : (
                <option value="">Default / Unregistered</option>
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
              {RETURN_PERIOD_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Imported Dataset Pickers */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-800">
                GSTR-2B / 2A Imported Batches ({clientPortalBatches.length})
              </span>
              {clientPortalBatches.length === 0 && activeClient && onNavigateToImport && (
                <button
                  type="button"
                  onClick={() => onNavigateToImport(activeClient.id, selectedGstin)}
                  className="text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                >
                  Import GSTR-2B →
                </button>
              )}
            </div>
            {clientPortalBatches.length === 0 ? (
              <p className="text-xs text-slate-500">
                No GSTR-2B batch imported for FY {selectedFy}. Click <strong>Run Sample Reconciliation</strong> to preview the engine immediately or upload files in GST Data Import.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-28 overflow-y-auto">
                {clientPortalBatches.map((batch) => {
                  const checked = selectedPortalBatchIds.includes(batch.id);
                  return (
                    <label
                      key={batch.id}
                      className="flex items-center justify-between gap-2 text-xs bg-white border border-slate-200 rounded px-2.5 py-1.5 cursor-pointer hover:border-teal-300"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleBatchSelection(
                              batch.id,
                              selectedPortalBatchIds,
                              setSelectedPortalBatchIds
                            )
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                        />
                        <span className="font-medium text-slate-800 truncate">{batch.fileName}</span>
                      </span>
                      <span className="font-mono text-slate-500 whitespace-nowrap shrink-0">
                        {batch.validRows} rows · {batch.returnPeriod}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-800">
                Purchase Register Imported Batches ({clientBooksBatches.length})
              </span>
              {clientBooksBatches.length === 0 && activeClient && onNavigateToImport && (
                <button
                  type="button"
                  onClick={() => onNavigateToImport(activeClient.id, selectedGstin)}
                  className="text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                >
                  Import Purchase Register →
                </button>
              )}
            </div>
            {clientBooksBatches.length === 0 ? (
              <p className="text-xs text-slate-500">
                No Purchase Register batch imported for FY {selectedFy}. Upload Excel, CSV, or JSON in GST Data Import or run the sample dataset.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-28 overflow-y-auto">
                {clientBooksBatches.map((batch) => {
                  const checked = selectedBooksBatchIds.includes(batch.id);
                  return (
                    <label
                      key={batch.id}
                      className="flex items-center justify-between gap-2 text-xs bg-white border border-slate-200 rounded px-2.5 py-1.5 cursor-pointer hover:border-teal-300"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleBatchSelection(
                              batch.id,
                              selectedBooksBatchIds,
                              setSelectedBooksBatchIds
                            )
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                        />
                        <span className="font-medium text-slate-800 truncate">{batch.fileName}</span>
                      </span>
                      <span className="font-mono text-slate-500 whitespace-nowrap shrink-0">
                        {batch.validRows} rows · {batch.returnPeriod}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Configurable Matching Rules Drawer */}
        {showRulesPanel && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Intelligent Matching Rules &amp; Tolerances
                </h3>
                <p className="text-xs text-slate-500">
                  Tune value/date tolerances and multi-invoice matching heuristics. Re-run to see updated matches immediately.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRules(DEFAULT_RECONCILIATION_RULES)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-300 bg-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Defaults
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => handleRunReconciliation(usedSampleMode)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Apply &amp; Re-run
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Taxable Value Tolerance (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  step={1}
                  value={rules.taxableTolerance}
                  onChange={(e) =>
                    setRules((r) => ({ ...r, taxableTolerance: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tax Amount Tolerance (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  step={0.5}
                  value={rules.taxTolerance}
                  onChange={(e) =>
                    setRules((r) => ({ ...r, taxTolerance: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Invoice Date Tolerance (Days)
                </label>
                <input
                  type="number"
                  min={0}
                  max={90}
                  step={1}
                  value={rules.dateToleranceDays}
                  onChange={(e) =>
                    setRules((r) => ({ ...r, dateToleranceDays: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
              {(
                [
                  ['ignoreSpecialCharsAndSpaces', 'Ignore spaces, hyphens & symbols'],
                  ['ignoreLeadingZeros', 'Handle leading zeros (0042 = 42)'],
                  ['enableSupplierGstinFallback', 'Branch GSTIN / typo fallback'],
                  ['enableOneToMany', 'One-to-many (1:N) split matching'],
                  ['enableManyToOne', 'Many-to-one (N:1) consolidated'],
                  ['enableCreditDebitNoteAdjustment', 'Credit & Debit note adjustments'],
                  ['enableDuplicateDetection', 'Possible duplicate detection'],
                  [
                    'applyLearnedCorrections',
                    `Apply saved corrections (${clientCorrections.length})`,
                  ],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 text-xs text-slate-800 bg-white border border-slate-200 rounded-md px-2.5 py-2 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={rules[key]}
                    onChange={(e) => setRules((prev) => ({ ...prev, [key]: e.target.checked }))}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        )}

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
              aria-label="Dismiss message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Empty State before first run */}
      {!result ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
            <GitCompareArrows className="w-5 h-5" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h3 className="text-base font-semibold text-slate-900">
              Ready to reconcile GSTR-2B against Purchase Register
            </h3>
            <p className="text-sm text-slate-500">
              Compare supplier GSTIN, normalized invoice numbers, dates, taxable values, IGST, CGST, SGST, Cess, and Credit/Debit notes with full field-by-field explainability.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              disabled={running || !activeClient}
              onClick={() => handleRunReconciliation(false)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4" />
              Run Reconciliation
            </button>
            <button
              type="button"
              disabled={running}
              onClick={() => handleRunReconciliation(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-teal-700" />
              Explore with Sample GST Dataset
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* RECONCILIATION RESULTS SUMMARY CARD (Faithful to attached reference design) */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold tracking-tight text-slate-900">
                Reconciliation results
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={savingRun || !activeClient}
                  onClick={handleSaveRunHistory}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {savingRun ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Save to Client History
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleExportExcel}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {exporting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  Export Excel Report
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              {/* Card Title + Compact ITC Totals */}
              <div className="flex flex-wrap items-baseline justify-between gap-3 mb-6">
                <h3 className="text-base font-bold text-slate-900">GST Reconciliation Summary</h3>
                <div className="text-xs text-slate-500 font-mono tabular-nums flex flex-wrap items-center gap-2">
                  <span>2B ITC: <strong className="text-slate-900">{fmtInr(result.summary.portalItcTotal)}</strong></span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>Books ITC: <strong className="text-slate-900">{fmtInr(result.summary.booksItcTotal)}</strong></span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>
                    ITC Variance:{' '}
                    <strong
                      className={
                        Math.abs(result.summary.itcVariance) <= rules.taxTolerance
                          ? 'text-emerald-700'
                          : 'text-rose-600'
                      }
                    >
                      {fmtSignedInr(result.summary.itcVariance)}
                    </strong>
                  </span>
                </div>
              </div>

              {/* 2x2 Primary KPI Grid matching attached summary card */}
              <div className="grid grid-cols-2 gap-x-8 gap-y-6">
                <button
                  type="button"
                  onClick={() => {
                    setOutcomeFilter('all');
                    setExceptionFilter('all');
                    setSubView('ledger');
                  }}
                  className="text-left group cursor-pointer"
                >
                  <div className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums group-hover:underline">
                    {result.summary.totalInvoices.toLocaleString('en-IN')}
                  </div>
                  <div className="text-sm text-slate-500 mt-1">Total invoices</div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOutcomeFilter('matched');
                    setExceptionFilter('all');
                    setSubView('ledger');
                  }}
                  className="text-left group cursor-pointer"
                >
                  <div className="text-3xl font-bold tracking-tight text-emerald-700 tabular-nums group-hover:underline">
                    {result.summary.matchedCount.toLocaleString('en-IN')}
                  </div>
                  <div className="text-sm text-slate-500 mt-1">Matched</div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOutcomeFilter('partial');
                    setExceptionFilter('all');
                    setSubView('ledger');
                  }}
                  className="text-left group cursor-pointer"
                >
                  <div className="text-3xl font-bold tracking-tight text-amber-700 tabular-nums group-hover:underline">
                    {result.summary.partialCount.toLocaleString('en-IN')}
                  </div>
                  <div className="text-sm text-slate-500 mt-1">Partial matches</div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOutcomeFilter('unmatched');
                    setExceptionFilter('all');
                    setSubView('ledger');
                  }}
                  className="text-left group cursor-pointer"
                >
                  <div className="text-3xl font-bold tracking-tight text-rose-600 tabular-nums group-hover:underline">
                    {result.summary.unmatchedCount.toLocaleString('en-IN')}
                  </div>
                  <div className="text-sm text-slate-500 mt-1">Unmatched</div>
                </button>
              </div>

              <div className="border-t border-slate-200 my-6" />

              {/* Exception Categories (exact 6 categories from reference, interactive) */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-base font-bold text-slate-900">Exception categories</h4>
                  {exceptionFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setExceptionFilter('all')}
                      className="text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                    >
                      Clear category filter
                    </button>
                  )}
                </div>

                <ul className="space-y-1.5">
                  {GST_EXCEPTION_LABELS.map((cat) => {
                    const count = result.summary.exceptionCounts[cat.id] || 0;
                    const active = exceptionFilter === cat.id;
                    return (
                      <li key={cat.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setExceptionFilter(active ? 'all' : cat.id);
                            setOutcomeFilter('all');
                            setSubView('ledger');
                          }}
                          className={`w-full flex items-center justify-between gap-4 px-2.5 py-1.5 rounded-md text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-teal-50 text-teal-950 font-medium'
                              : 'hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 text-sm">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                count > 0 ? 'bg-slate-900' : 'bg-slate-300'
                              }`}
                            />
                            <span>{cat.label}</span>
                          </span>
                          <span
                            className={`text-sm font-mono tabular-nums ${
                              count > 0 ? 'font-semibold text-slate-900' : 'text-slate-400'
                            }`}
                          >
                            {count}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>

                <p className="text-xs text-slate-400 mt-4">
                  {usedSampleMode
                    ? `Sample GST reconciliation dataset · Return Period ${result.returnPeriod} · Click any metric or exception category to filter.`
                    : `${activeClient?.name || 'Client'} · GSTIN ${result.gstin} · Period ${result.returnPeriod} · Click any metric or exception category to filter.`}
                </p>
              </div>
            </div>
          </section>

          {/* Sub-Workspace Navigation: Detailed Ledger | Manual Matching | Saved Corrections */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
              <div className="flex items-center gap-6">
                <button
                  type="button"
                  onClick={() => setSubView('ledger')}
                  className={`pb-2.5 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    subView === 'ledger'
                      ? 'border-teal-700 text-teal-900'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <GitCompareArrows className="w-4 h-4" />
                  Detailed Match Ledger
                  <span className="text-xs font-mono text-slate-500">({filteredItems.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSubView('manual')}
                  className={`pb-2.5 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    subView === 'manual'
                      ? 'border-teal-700 text-teal-900'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ArrowRightLeft className="w-4 h-4" />
                  Manual Matching Workbench
                  <span className="text-xs font-mono text-slate-500">
                    ({manualPools.booksPool.length} PR · {manualPools.portalPool.length} 2B)
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSubView('corrections')}
                  className={`pb-2.5 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    subView === 'corrections'
                      ? 'border-teal-700 text-teal-900'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <BookmarkCheck className="w-4 h-4" />
                  Saved Match Corrections
                  <span className="text-xs font-mono text-slate-500">({clientCorrections.length})</span>
                </button>
              </div>
            </div>

            {/* SUB-VIEW A: DETAILED LEDGER & EXPLAINABILITY */}
            {subView === 'ledger' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search supplier, GSTIN, invoice number, or strategy..."
                      className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>

                  <select
                    value={outcomeFilter}
                    onChange={(e) => setOutcomeFilter(e.target.value as 'all' | GstMatchOutcome)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="all">All outcomes</option>
                    <option value="matched">Matched ({result.summary.matchedCount})</option>
                    <option value="partial">Partial matches ({result.summary.partialCount})</option>
                    <option value="unmatched">Unmatched ({result.summary.unmatchedCount})</option>
                  </select>

                  <select
                    value={exceptionFilter}
                    onChange={(e) =>
                      setExceptionFilter(e.target.value as 'all' | GstExceptionCategory)
                    }
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="all">All exception categories</option>
                    {GST_EXCEPTION_LABELS.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label} ({result.summary.exceptionCounts[cat.id] || 0})
                      </option>
                    ))}
                  </select>

                  <select
                    value={strategyFilter}
                    onChange={(e) => setStrategyFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="all">All matching strategies</option>
                    <option value="exact">Exact match</option>
                    <option value="normalized_invoice">Normalized invoice #</option>
                    <option value="tolerance_match">Tolerance match</option>
                    <option value="one_to_many">One-to-many (1:N)</option>
                    <option value="many_to_one">Many-to-one (N:1)</option>
                    <option value="cn_dn_adjusted">Credit / Debit note adjusted</option>
                    <option value="gstin_mismatch_fallback">GSTIN branch / typo fallback</option>
                    <option value="learned_correction">Saved correction match</option>
                    <option value="manual_match">Manual match</option>
                    <option value="unmatched_2b">Only in GSTR-2B</option>
                    <option value="unmatched_pr">Only in Purchase Register</option>
                  </select>
                </div>

                <DataTable
                  data={filteredItems}
                  columns={ledgerColumns}
                  defaultPageSize={25}
                  onRowClick={(row) => setInspectedItem(row)}
                  emptyTitle="No invoices match the active filters"
                  emptyDescription="Clear one of the outcome, exception category, or strategy filters to view all reconciliation records."
                />
              </div>
            )}

            {/* SUB-VIEW B: MANUAL MATCHING WORKBENCH (1:1, 1:N, N:1 + SMART SUGGESTIONS) */}
            {subView === 'manual' && (
              <div className="space-y-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Manual Matching Interface (1:1, 1:N, and N:1)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Select one or more Purchase Register entries on the left. GSTR-2B candidates on the right automatically rank by similarity score.
                      </p>
                    </div>
                    {(selectedManualBooksUids.size > 0 || selectedManualPortalUids.size > 0) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedManualBooksUids(new Set());
                          setSelectedManualPortalUids(new Set());
                        }}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Clear selection
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* LEFT: Purchase Register Unmatched/Partial Pool */}
                    <div className="border border-slate-200 rounded-lg overflow-hidden flex flex-col">
                      <div className="bg-slate-50 px-3 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800">
                          Purchase Register ({filteredBooksPool.length})
                        </span>
                        <input
                          type="text"
                          value={manualSearchBooks}
                          onChange={(e) => setManualSearchBooks(e.target.value)}
                          placeholder="Filter PR..."
                          className="w-44 rounded border border-slate-300 bg-white px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-teal-600"
                        />
                      </div>
                      <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                        {filteredBooksPool.length === 0 ? (
                          <div className="p-6 text-center text-xs text-slate-500">
                            All Purchase Register invoices are matched.
                          </div>
                        ) : (
                          filteredBooksPool.map(({ row, outcome }) => {
                            const selected = selectedManualBooksUids.has(row.uid);
                            const rowTax = round2(row.igst + row.cgst + row.sgst + row.cess);
                            return (
                              <label
                                key={row.uid}
                                className={`flex items-start gap-2.5 p-3 cursor-pointer transition-colors ${
                                  selected ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={() => {
                                    setSelectedManualBooksUids((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(row.uid)) next.delete(row.uid);
                                      else next.add(row.uid);
                                      return next;
                                    });
                                  }}
                                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-slate-900 truncate">
                                      {row.partyName || row.counterpartyGstin}
                                    </span>
                                    <span className="text-xs font-mono tabular-nums font-medium text-slate-900 shrink-0">
                                      {fmtInr(row.taxableValue)}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 mt-0.5 font-mono">
                                    <span className="truncate">
                                      {row.documentNumber} · {row.documentType} · {row.documentDate}
                                    </span>
                                    <span className="shrink-0">Tax {fmtInr(rowTax)}</span>
                                  </div>
                                  <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                                    {row.counterpartyGstin} ·{' '}
                                    <span className={outcome === 'partial' ? 'text-amber-700 font-sans' : 'text-rose-600 font-sans'}>
                                      {outcome === 'partial' ? 'Currently partial' : 'Unmatched'}
                                    </span>
                                  </div>
                                </div>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* RIGHT: GSTR-2B Candidate Pool Ranked by Similarity */}
                    <div className="border border-slate-200 rounded-lg overflow-hidden flex flex-col">
                      <div className="bg-slate-50 px-3 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800">
                          GSTR-2B Candidates ({rankedPortalPool.length})
                        </span>
                        <input
                          type="text"
                          value={manualSearchPortal}
                          onChange={(e) => setManualSearchPortal(e.target.value)}
                          placeholder="Filter GSTR-2B..."
                          className="w-44 rounded border border-slate-300 bg-white px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-teal-600"
                        />
                      </div>
                      <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                        {rankedPortalPool.length === 0 ? (
                          <div className="p-6 text-center text-xs text-slate-500">
                            All GSTR-2B invoices are matched.
                          </div>
                        ) : (
                          rankedPortalPool.map(({ row, outcome, score, reasons }) => {
                            const selected = selectedManualPortalUids.has(row.uid);
                            const rowTax = round2(row.igst + row.cgst + row.sgst + row.cess);
                            return (
                              <label
                                key={row.uid}
                                className={`flex items-start gap-2.5 p-3 cursor-pointer transition-colors ${
                                  selected ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={() => {
                                    setSelectedManualPortalUids((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(row.uid)) next.delete(row.uid);
                                      else next.add(row.uid);
                                      return next;
                                    });
                                  }}
                                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-slate-900 truncate">
                                      {row.partyName || row.counterpartyGstin}
                                    </span>
                                    <span className="text-xs font-mono tabular-nums font-medium text-slate-900 shrink-0">
                                      {fmtInr(row.taxableValue)}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 mt-0.5 font-mono">
                                    <span className="truncate">
                                      {row.documentNumber} · {row.documentType} · {row.documentDate}
                                    </span>
                                    <span className="shrink-0">Tax {fmtInr(rowTax)}</span>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] mt-0.5">
                                    <span className="text-slate-400 font-mono">
                                      {row.counterpartyGstin} ·{' '}
                                      <span className={outcome === 'partial' ? 'text-amber-700 font-sans' : 'text-rose-600 font-sans'}>
                                        {outcome === 'partial' ? 'Partial' : 'Unmatched'}
                                      </span>
                                    </span>
                                    {score > 0 && (
                                      <span className="text-teal-700 font-medium">
                                        {score}% fit · {reasons.slice(0, 2).join(', ')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Live Selection Comparison & Link Controls */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
                      <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                        <span>
                          PR Selected ({selectedBooksRecords.length}):{' '}
                          <strong className="text-slate-900">{fmtInr(manualTotals.books.taxable)}</strong>{' '}
                          (Tax {fmtInr(manualTotals.books.tax)})
                        </span>
                        <span className="text-slate-300">↔</span>
                        <span>
                          2B Selected ({selectedPortalRecords.length}):{' '}
                          <strong className="text-slate-900">{fmtInr(manualTotals.portal.taxable)}</strong>{' '}
                          (Tax {fmtInr(manualTotals.portal.tax)})
                        </span>
                      </div>
                      <div className="font-mono tabular-nums">
                        Δ Taxable:{' '}
                        <strong
                          className={
                            Math.abs(manualTotals.taxableDiff) <= rules.taxableTolerance
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }
                        >
                          {fmtSignedInr(manualTotals.taxableDiff)}
                        </strong>
                        <span className="mx-2 text-slate-300">·</span>
                        Δ Tax:{' '}
                        <strong
                          className={
                            Math.abs(manualTotals.taxDiff) <= rules.taxTolerance
                              ? 'text-emerald-700'
                              : 'text-rose-600'
                          }
                        >
                          {fmtSignedInr(manualTotals.taxDiff)}
                        </strong>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-slate-200">
                      <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={saveAsCorrection}
                            onChange={(e) => setSaveAsCorrection(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                          />
                          <span className="font-medium">Save correction for future matching suggestions</span>
                        </label>

                        {saveAsCorrection && (
                          <select
                            value={correctionScope}
                            onChange={(e) =>
                              setCorrectionScope(e.target.value as GstMatchCorrection['ruleScope'])
                            }
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                          >
                            <option value="invoice_pair">Specific invoice pair</option>
                            <option value="supplier_prefix_alias">Supplier invoice prefix alias</option>
                            <option value="branch_gstin_alias">Branch GSTIN alias</option>
                          </select>
                        )}

                        <input
                          type="text"
                          value={manualNote}
                          onChange={(e) => setManualNote(e.target.value)}
                          placeholder="Optional reviewer note (e.g. Branch billing GSTIN confirmed)"
                          className="flex-1 min-w-[200px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={
                          linkingManual ||
                          selectedBooksRecords.length === 0 ||
                          selectedPortalRecords.length === 0
                        }
                        onClick={handleLinkManualSelection}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {linkingManual ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                        Link Selected Invoices
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* SUB-VIEW C: SAVED MATCH CORRECTIONS */}
            {subView === 'corrections' && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Saved User Corrections &amp; Future Matching Rules
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Corrections saved from the Manual Matching Workbench automatically guide future reconciliations for this client.
                  </p>
                </div>

                {clientCorrections.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    No saved match corrections yet. Link invoices in the Manual Matching Workbench with{' '}
                    <strong>Save correction for future matching suggestions</strong> checked.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-medium">
                          <th className="py-2.5 px-4">Rule Scope</th>
                          <th className="py-2.5 px-4">GSTR-2B GSTIN ↔ Books GSTIN</th>
                          <th className="py-2.5 px-4">Invoice / Prefix Mapping</th>
                          <th className="py-2.5 px-4">Reviewer Note</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-800">
                        {clientCorrections.map((corr) => (
                          <tr key={corr.id} className="hover:bg-slate-50/80">
                            <td className="py-3 px-4 font-medium text-teal-800 whitespace-nowrap">
                              {corr.ruleScope === 'branch_gstin_alias'
                                ? 'Branch GSTIN Alias'
                                : corr.ruleScope === 'supplier_prefix_alias'
                                  ? 'Supplier Prefix Alias'
                                  : 'Invoice Pair'}
                            </td>
                            <td className="py-3 px-4 font-mono whitespace-nowrap">
                              {corr.supplierGstin} ↔ {corr.booksGstin}
                            </td>
                            <td className="py-3 px-4 font-mono">
                              <div>
                                {corr.portalInvoiceNo} ↔ {corr.booksInvoiceNo}
                              </div>
                              {(corr.portalPrefix || corr.booksPrefix) && (
                                <div className="text-[11px] text-slate-500">
                                  Prefix: {corr.portalPrefix || '—'} ↔ {corr.booksPrefix || '—'}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                              {corr.note || '—'}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                disabled={deletingCorrectionId === corr.id}
                                onClick={async () => {
                                  setDeletingCorrectionId(corr.id);
                                  try {
                                    await onDeleteMatchCorrection(corr.id);
                                  } finally {
                                    setDeletingCorrectionId(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-rose-600 hover:text-rose-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Remove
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

      {/* STANDOUT FEATURE: EXPLAINABLE MATCH INSPECTOR MODAL */}
      {inspectedItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => setInspectedItem(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                  <span
                    className={
                      inspectedItem.outcome === 'matched'
                        ? 'text-emerald-700 font-semibold'
                        : inspectedItem.outcome === 'partial'
                          ? 'text-amber-700 font-semibold'
                          : 'text-rose-600 font-semibold'
                    }
                  >
                    {inspectedItem.outcome === 'matched'
                      ? 'Matched'
                      : inspectedItem.outcome === 'partial'
                        ? 'Partial match'
                        : 'Unmatched'}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="text-slate-700">{inspectedItem.explanation.strategyLabel}</span>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono text-slate-600">
                    Confidence {inspectedItem.explanation.confidencePct}%
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono text-slate-600">{inspectedItem.relationType}</span>
                </div>
                <h3 className="text-base font-bold text-slate-900 mt-1">
                  Why These Invoices Were Matched — {inspectedItem.supplierName}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">{inspectedItem.explanation.headline}</p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedItem(null)}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Close match inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-5">
              {/* Tolerated Differences Callout */}
              {inspectedItem.explanation.toleratedDifferences.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5">
                  <div className="text-xs font-semibold text-amber-900 mb-1.5">
                    Differences Tolerated Under Active Rules
                  </div>
                  <ul className="space-y-1 text-xs text-amber-900">
                    {inspectedItem.explanation.toleratedDifferences.map((diff, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-amber-700 mt-0.5 shrink-0" />
                        <span>{diff}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 10-Field Side-by-Side Comparison Matrix */}
              {inspectedItem.explanation.matchedFields.length > 0 ? (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                        <th className="py-2.5 px-3">Field</th>
                        <th className="py-2.5 px-3">GSTR-2B Value</th>
                        <th className="py-2.5 px-3">Purchase Register</th>
                        <th className="py-2.5 px-3">Delta</th>
                        <th className="py-2.5 px-3">Evaluation</th>
                        <th className="py-2.5 px-3">Explanation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inspectedItem.explanation.matchedFields.map((fc) => {
                        const statusColor =
                          fc.status === 'exact'
                            ? 'text-emerald-700 font-semibold'
                            : fc.status === 'normalized'
                              ? 'text-teal-700 font-semibold'
                              : fc.status === 'tolerated'
                                ? 'text-amber-700 font-semibold'
                                : 'text-rose-600 font-semibold';
                        const statusText =
                          fc.status === 'exact'
                            ? 'Exact'
                            : fc.status === 'normalized'
                              ? 'Normalized'
                              : fc.status === 'tolerated'
                                ? 'Tolerated'
                                : 'Mismatch';
                        return (
                          <tr key={fc.field} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                              {fc.field}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800">
                              {fc.portalValue}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800">
                              {fc.booksValue}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {fc.deltaLabel || '—'}
                            </td>
                            <td className={`py-2.5 px-3 whitespace-nowrap ${statusColor}`}>
                              {statusText}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600">{fc.reason}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  This record is currently unmatched on the opposite side. Open the{' '}
                  <strong>Manual Matching Workbench</strong> to link it with a candidate invoice.
                </div>
              )}

              {/* Underlying Line Documents (for 1:N, N:1, CN/DN adjustments) */}
              {(inspectedItem.portalRows.length > 1 || inspectedItem.booksRows.length > 1) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="border border-slate-200 rounded-lg p-3">
                    <div className="text-xs font-semibold text-slate-800 mb-2">
                      GSTR-2B Documents Included ({inspectedItem.portalRows.length})
                    </div>
                    <div className="space-y-1.5 text-xs font-mono">
                      {inspectedItem.portalRows.map((r) => (
                        <div key={r.uid} className="flex justify-between gap-2 text-slate-700">
                          <span>
                            {r.documentNumber} ({r.documentType} · {r.documentDate})
                          </span>
                          <span>{fmtInr(r.taxableValue)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded-lg p-3">
                    <div className="text-xs font-semibold text-slate-800 mb-2">
                      Purchase Register Documents Included ({inspectedItem.booksRows.length})
                    </div>
                    <div className="space-y-1.5 text-xs font-mono">
                      {inspectedItem.booksRows.map((r) => (
                        <div key={r.uid} className="flex justify-between gap-2 text-slate-700">
                          <span>
                            {r.documentNumber} ({r.documentType} · {r.documentDate})
                          </span>
                          <span>{fmtInr(r.taxableValue)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <div>
                {inspectedItem.portalRows.length > 0 && inspectedItem.booksRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleUnlinkItem(inspectedItem)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-rose-700 border border-rose-200 bg-white hover:bg-rose-50 cursor-pointer"
                  >
                    <Unlink2 className="w-3.5 h-3.5" />
                    Unlink Pair for Manual Review
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInspectedItem(null)}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
              >
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
