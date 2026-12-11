import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Mail,
  Play,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import type {
  Client,
  FirmSettings,
  GstAiAssistantResponse,
  GstAiChatTurn,
  GstItcAdjustment,
  GstItcClarification,
  GstItcReviewRecord,
  Gstr1ReconciliationResult,
  Gstr3bSnapshotRecord,
  GstReconciliationResult,
  GstReconciliationRun,
  GstReportBrandingProfile,
  GstSupplierFollowUpCase,
} from '../../types';
import { askGstAiAssistantApi } from '../../lib/api';
import { buildGstAiContextSnapshot } from '../../lib/gstAiContextBuilder';
import { extractSupplierGroupsFromRecon, fmtInr } from '../../lib/gstReportBuilder';

interface GstAiAssistantTabProps {
  clients: Client[];
  firmSettings: FirmSettings | null;
  reportProfile: GstReportBrandingProfile | null;
  selectedClientId: string;
  onSelectClientId: (clientId: string) => void;
  selectedFy: string;
  recon2b: GstReconciliationResult | null;
  reconGstr1: Gstr1ReconciliationResult | null;
  gstReconciliations: GstReconciliationRun[];
  gst3bSnapshots: Gstr3bSnapshotRecord[];
  gstItcAdjustments: GstItcAdjustment[];
  gstItcReviews: GstItcReviewRecord[];
  gstItcClarifications: GstItcClarification[];
  supplierCases: GstSupplierFollowUpCase[];
  runningQuickRecon: boolean;
  onRunQuickReconciliation: (forceSample: boolean) => Promise<void>;
}

interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  questionText?: string;
  response?: GstAiAssistantResponse;
  createdAt: string;
}

export const GstAiAssistantTab: React.FC<GstAiAssistantTabProps> = ({
  clients,
  firmSettings,
  reportProfile,
  selectedClientId,
  onSelectClientId,
  selectedFy,
  recon2b,
  reconGstr1,
  gstReconciliations,
  gst3bSnapshots,
  gstItcAdjustments,
  gstItcReviews,
  gstItcClarifications,
  supplierCases,
  runningQuickRecon,
  onRunQuickReconciliation,
}) => {
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [inputQuestion, setInputQuestion] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Evidence focus selectors
  const [focusedInvoiceId, setFocusedInvoiceId] = useState<string>('');
  const [focusedSupplierName, setFocusedSupplierName] = useState<string>('');
  const [taxLabelA, setTaxLabelA] = useState<string>('Purchase Register Tax');
  const [taxAmountA, setTaxAmountA] = useState<string>('');
  const [taxLabelB, setTaxLabelB] = useState<string>('GSTR-2B Portal Tax');
  const [taxAmountB, setTaxAmountB] = useState<string>('');
  const [taxableBase, setTaxableBase] = useState<string>('');

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || clients[0] || null,
    [clients, selectedClientId]
  );

  // Exception invoices for focused inspection
  const selectableInvoices = useMemo(() => {
    const items = recon2b?.items || [];
    return [
      ...items.filter((i) => i.outcome === 'unmatched'),
      ...items.filter((i) => i.outcome === 'partial'),
      ...items.filter((i) => i.outcome === 'matched'),
    ];
  }, [recon2b]);

  const supplierOptions = useMemo(() => {
    const groups = extractSupplierGroupsFromRecon(recon2b);
    const names = new Set<string>();
    for (const g of groups) {
      if (g.supplierName) names.add(g.supplierName);
    }
    for (const c of supplierCases) {
      if ((!activeClient || c.clientId === activeClient.id) && c.supplierName) {
        names.add(c.supplierName);
      }
    }
    return Array.from(names);
  }, [recon2b, supplierCases, activeClient]);

  // Auto-select first unmatched/partial invoice when recon data loads
  useEffect(() => {
    if (!focusedInvoiceId && selectableInvoices.length > 0) {
      const firstException =
        selectableInvoices.find((i) => i.outcome !== 'matched') || selectableInvoices[0];
      if (firstException) {
        setFocusedInvoiceId(firstException.id);
        setTaxAmountA(String(firstException.booksTotalTax || 0));
        setTaxAmountB(String(firstException.portalTotalTax || 0));
        setTaxableBase(String(firstException.booksTaxable || firstException.portalTaxable || 0));
      }
    }
  }, [selectableInvoices, focusedInvoiceId]);

  useEffect(() => {
    if (!focusedSupplierName && supplierOptions.length > 0) {
      setFocusedSupplierName(supplierOptions[0]);
    }
  }, [supplierOptions, focusedSupplierName]);

  useEffect(() => {
    if (messages.length > 0) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, loading]);

  const handleSelectInvoice = (invId: string) => {
    setFocusedInvoiceId(invId);
    const inv = selectableInvoices.find((i) => i.id === invId);
    if (inv) {
      setTaxLabelA(`Books Tax (${inv.booksInvoiceLabel || 'PR'})`);
      setTaxAmountA(String(inv.booksTotalTax || 0));
      setTaxLabelB(`GSTR-2B Tax (${inv.portalInvoiceLabel || '2B'})`);
      setTaxAmountB(String(inv.portalTotalTax || 0));
      setTaxableBase(String(inv.booksTaxable || inv.portalTaxable || 0));
      if (inv.supplierName) {
        setFocusedSupplierName(inv.supplierName);
      }
    }
  };

  const quickPrompts = useMemo(() => {
    const partyLabel = focusedSupplierName || 'ABC Traders';
    return [
      {
        label: 'Why is this invoice unmatched?',
        question: focusedInvoiceId
          ? 'Why is this invoice unmatched?'
          : 'Why are the top unmatched invoices in this reconciliation unmatched?',
      },
      {
        label: 'Show suppliers with the highest ITC mismatch.',
        question: 'Show suppliers with the highest ITC mismatch.',
      },
      {
        label: 'Which invoices are missing from GSTR-2B?',
        question: 'Which invoices are missing from GSTR-2B?',
      },
      {
        label: 'Compare this month with the previous month.',
        question: 'Compare this month with the previous month.',
      },
      {
        label: `Summarize all exceptions for ${partyLabel}.`,
        question: `Summarize all exceptions for ${partyLabel}.`,
      },
      {
        label: 'Generate a supplier follow-up email.',
        question: focusedSupplierName
          ? `Generate a supplier follow-up email for ${focusedSupplierName} covering their open invoice exceptions.`
          : 'Generate a supplier follow-up email for the supplier with the highest ITC mismatch.',
      },
      {
        label: 'Explain the difference between these two tax amounts.',
        question: 'Explain the difference between these two tax amounts.',
      },
    ];
  }, [focusedInvoiceId, focusedSupplierName]);

  const handleAsk = async (questionOverride?: string) => {
    const q = (questionOverride ?? inputQuestion).trim();
    if (!q || loading) return;

    setErrorMsg(null);
    setLoading(true);
    if (!questionOverride) setInputQuestion('');

    const userMsg: AssistantMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      questionText: q,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    try {
      const parsedA = Number(taxAmountA);
      const parsedB = Number(taxAmountB);
      const parsedBase = Number(taxableBase);
      const hasTaxPair =
        taxAmountA.trim() !== '' &&
        taxAmountB.trim() !== '' &&
        Number.isFinite(parsedA) &&
        Number.isFinite(parsedB);

      const contextSnapshot = buildGstAiContextSnapshot({
        client: activeClient,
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
        focusedInvoiceId: focusedInvoiceId || undefined,
        focusedSupplierName: focusedSupplierName || undefined,
        taxComparisonPair: hasTaxPair
          ? {
              labelA: taxLabelA || 'Amount A',
              amountA: parsedA,
              labelB: taxLabelB || 'Amount B',
              amountB: parsedB,
              taxableBase:
                taxableBase.trim() !== '' && Number.isFinite(parsedBase) && parsedBase > 0
                  ? parsedBase
                  : undefined,
            }
          : null,
      });

      const conversationHistory: GstAiChatTurn[] = messages.slice(-6).map((m) => ({
        role: m.role,
        text:
          m.role === 'user'
            ? m.questionText || ''
            : `${m.response?.headline || ''}: ${m.response?.answerSummary || ''}`,
      }));

      const answer = await askGstAiAssistantApi({
        question: q,
        conversationHistory,
        contextSnapshot,
      });

      const assistantMsg: AssistantMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        response: answer,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to reach the GST AI assistant right now.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setErrorMsg('Could not copy to clipboard.');
    }
  };

  const clientSnapshotsCount = gst3bSnapshots.filter(
    (s) => !activeClient || s.clientId === activeClient.id
  ).length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Rail: Evidence Scope & Focus Controls */}
      <aside className="lg:col-span-4 space-y-5">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Evidence Context
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Answers are strictly grounded in loaded workspace records and arithmetic calculations.
            </p>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div>
              <label
                htmlFor="ai-client-select"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Active GST Client
              </label>
              <select
                id="ai-client-select"
                value={activeClient?.id || ''}
                onChange={(e) => onSelectClientId(e.target.value)}
                className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 cursor-pointer"
              >
                {clients.length === 0 ? (
                  <option value="">Sample GST Client</option>
                ) : (
                  clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.legalName || c.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="text-xs text-slate-600 space-y-1.5 pt-1">
              <div className="flex items-center justify-between">
                <span>GSTR-2B Reconciliation</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {recon2b ? `${recon2b.summary.totalInvoices} invoices` : 'Not loaded'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Unmatched / Partial</span>
                <span className="font-mono tabular-nums text-rose-700">
                  {recon2b
                    ? `${recon2b.summary.unmatchedCount} / ${recon2b.summary.partialCount}`
                    : '0 / 0'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>GSTR-3B Monthly Snapshots</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {clientSnapshotsCount} period{clientSnapshotsCount === 1 ? '' : 's'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Supplier Mismatch Groups</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {supplierOptions.length}
                </span>
              </div>
            </div>

            {!recon2b && (
              <div className="pt-2 flex flex-wrap gap-2">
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
                  Load Reconciliation Data
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Pin Specific Invoice, Supplier, or Tax Amounts */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Pin Record for Deep Explanation
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Select an invoice, supplier, or two tax amounts to inspect in detail.
            </p>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div>
              <label
                htmlFor="ai-focus-invoice"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Focused Invoice (for &ldquo;Why unmatched?&rdquo;)
              </label>
              <select
                id="ai-focus-invoice"
                value={focusedInvoiceId}
                onChange={(e) => handleSelectInvoice(e.target.value)}
                disabled={selectableInvoices.length === 0}
                className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 cursor-pointer disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
              >
                {selectableInvoices.length === 0 ? (
                  <option value="">Load reconciliation to select an invoice</option>
                ) : (
                  selectableInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      [{inv.outcome.toUpperCase()}] {inv.booksInvoiceLabel || inv.portalInvoiceLabel} —{' '}
                      {inv.supplierName} (Diff {fmtInr(inv.taxDiff)})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label
                htmlFor="ai-focus-supplier"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Focused Supplier (for summary / email)
              </label>
              <select
                id="ai-focus-supplier"
                value={focusedSupplierName}
                onChange={(e) => setFocusedSupplierName(e.target.value)}
                disabled={supplierOptions.length === 0}
                className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 cursor-pointer disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
              >
                {supplierOptions.length === 0 ? (
                  <option value="">No supplier exceptions loaded</option>
                ) : (
                  supplierOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              <div className="text-xs font-medium text-slate-700">
                Compare Two Tax Amounts (INR)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="ai-tax-a" className="block text-[11px] text-slate-500 mb-0.5">
                    Books / Amount A
                  </label>
                  <input
                    id="ai-tax-a"
                    type="number"
                    step="0.01"
                    value={taxAmountA}
                    onChange={(e) => setTaxAmountA(e.target.value)}
                    placeholder="e.g. 21600"
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="ai-tax-b" className="block text-[11px] text-slate-500 mb-0.5">
                    GSTR-2B / Amount B
                  </label>
                  <input
                    id="ai-tax-b"
                    type="number"
                    step="0.01"
                    value={taxAmountB}
                    onChange={(e) => setTaxAmountB(e.target.value)}
                    placeholder="e.g. 14400"
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="ai-taxable-base" className="block text-[11px] text-slate-500 mb-0.5">
                  Taxable Value (optional — for slab rate calculation)
                </label>
                <input
                  id="ai-taxable-base"
                  type="number"
                  step="0.01"
                  value={taxableBase}
                  onChange={(e) => setTaxableBase(e.target.value)}
                  placeholder="e.g. 120000"
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>
          </div>
        </section>
      </aside>

      {/* Main Column: Evidence-Based Q&A Console */}
      <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col min-h-[640px]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-semibold text-slate-900">
              AI-Powered GST Assistant
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Explains reconciliation evidence, tax math, supplier exposure, and draft notices without making unsupported legal conclusions.
            </p>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setErrorMsg(null);
              }}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Thread
            </button>
          )}
        </div>

        {/* Suggested CA Prompts Bar */}
        <div className="px-6 py-3.5 border-b border-slate-100 bg-slate-50/50">
          <div className="text-xs font-medium text-slate-600 mb-2">
            Quick CA Questions
          </div>
          <div className="flex flex-wrap gap-2">
            {quickPrompts.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => handleAsk(p.question)}
                disabled={loading}
                className="px-3 py-1.5 text-xs text-slate-700 bg-white border border-slate-200 hover:border-teal-600 hover:text-teal-900 rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed text-left"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Conversation Feed */}
        <div className="flex-1 px-6 py-5 space-y-6 overflow-y-auto max-h-[620px]">
          {messages.length === 0 ? (
            <div className="py-10 text-center max-w-lg mx-auto space-y-3">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Ask about any invoice, supplier, or monthly variance
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Pick one of the quick questions above or type your own query below. Every answer cites the exact records inspected, shows step-by-step arithmetic, and keeps legal ITC eligibility decisions with the Chartered Accountant.
              </p>
              {!recon2b && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onRunQuickReconciliation(true)}
                    disabled={runningQuickRecon}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                  >
                    {runningQuickRecon ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    Load sample GSTR-2B reconciliation first
                  </button>
                </div>
              )}
            </div>
          ) : (
            messages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-xl rounded-lg bg-slate-900 text-white px-4 py-2.5 text-sm">
                    {msg.questionText}
                  </div>
                </div>
              ) : msg.response ? (
                <article
                  key={msg.id}
                  className="border border-slate-200 rounded-xl p-5 space-y-4 bg-white"
                >
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-950">
                      {msg.response.headline}
                    </h3>
                    <p className="text-sm text-slate-700 leading-relaxed mt-1.5">
                      {msg.response.answerSummary}
                    </p>
                  </div>

                  {/* Calculations & Arithmetic */}
                  {msg.response.calculations.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2">
                      <div className="text-xs font-semibold text-slate-800">
                        Calculations &amp; Tax Breakdown
                      </div>
                      <div className="space-y-2">
                        {msg.response.calculations.map((calc, idx) => (
                          <div
                            key={`${msg.id}_calc_${idx}`}
                            className="bg-slate-50 rounded-md px-3.5 py-2.5 text-xs space-y-0.5"
                          >
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <span className="font-medium text-slate-900">{calc.formula}</span>
                              <span className="font-mono font-semibold tabular-nums text-teal-800">
                                {calc.result}
                              </span>
                            </div>
                            <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                              {calc.inputs}
                            </div>
                            {calc.note && (
                              <div className="text-[11px] text-slate-500">{calc.note}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Cited Evidence */}
                  {msg.response.evidencePoints.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2">
                      <div className="text-xs font-semibold text-slate-800">
                        Cited Workspace Evidence
                      </div>
                      <dl className="divide-y divide-slate-100 text-xs">
                        {msg.response.evidencePoints.map((ev, idx) => (
                          <div
                            key={`${msg.id}_ev_${idx}`}
                            className="py-1.5 flex flex-wrap items-baseline justify-between gap-3"
                          >
                            <dt className="text-slate-600">{ev.label}</dt>
                            <dd className="text-right">
                              <span className="font-mono tabular-nums font-medium text-slate-900">
                                {ev.value}
                              </span>
                              <span className="text-slate-400 mx-1.5">·</span>
                              <span className="text-slate-500">{ev.source}</span>
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}

                  {/* Structured Data Table */}
                  {msg.response.table && msg.response.table.rows.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2">
                      <div className="text-xs font-semibold text-slate-800">
                        {msg.response.table.title}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-500 text-left">
                              {msg.response.table.columns.map((col, idx) => (
                                <th key={idx} className="py-2 pr-4 font-medium whitespace-nowrap">
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {msg.response.table.rows.map((row, rIdx) => (
                              <tr key={rIdx} className="hover:bg-slate-50/70">
                                {row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="py-2 pr-4 text-slate-800 font-mono tabular-nums"
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Draft Supplier Follow-Up Email */}
                  {msg.response.draftEmail && (
                    <div className="pt-3 border-t border-slate-100 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-800">
                          Draft Supplier Follow-Up Email
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText(
                                `${msg.id}_email`,
                                `Subject: ${msg.response!.draftEmail!.subject}\n\n${msg.response!.draftEmail!.body}`
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {copiedId === `${msg.id}_email` ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-700" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                Copy Email
                              </>
                            )}
                          </button>
                          <a
                            href={`mailto:?subject=${encodeURIComponent(
                              msg.response.draftEmail.subject
                            )}&body=${encodeURIComponent(msg.response.draftEmail.body)}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            Open Mail App
                          </a>
                        </div>
                      </div>
                      <div className="bg-slate-50 rounded-md p-3.5 text-xs space-y-2">
                        {msg.response.draftEmail.recipientHint && (
                          <div className="text-slate-600">
                            <span className="font-medium text-slate-800">To: </span>
                            {msg.response.draftEmail.recipientHint}
                          </div>
                        )}
                        <div className="text-slate-600">
                          <span className="font-medium text-slate-800">Subject: </span>
                          {msg.response.draftEmail.subject}
                        </div>
                        <pre className="whitespace-pre-wrap font-sans text-xs text-slate-800 leading-relaxed pt-2 border-t border-slate-200">
                          {msg.response.draftEmail.body}
                        </pre>
                      </div>
                    </div>
                  )}

                  {/* Evidence Scope & Legal Disclaimer */}
                  <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 leading-relaxed">
                    <span className="font-medium text-slate-700">Evidence scope &amp; CA review note: </span>
                    {msg.response.limitationsAndCaveat}
                  </div>

                  {/* Suggested Follow-Ups */}
                  {msg.response.suggestedFollowUps.length > 0 && (
                    <div className="pt-2 flex flex-wrap gap-2">
                      {msg.response.suggestedFollowUps.map((q, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleAsk(q)}
                          disabled={loading}
                          className="px-2.5 py-1 text-xs text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              ) : null
            )
          )}

          {loading && (
            <div className="border border-slate-200 rounded-xl p-4 flex items-center gap-3 text-sm text-slate-600">
              <RefreshCw className="w-4 h-4 animate-spin text-teal-700 shrink-0" />
              <span>Analyzing loaded GST records and computing tax breakdown...</span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center justify-between gap-3">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="font-medium text-rose-700 hover:text-rose-900 cursor-pointer whitespace-nowrap shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Prompt Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk();
          }}
          className="px-6 py-4 border-t border-slate-200 flex items-center gap-3"
        >
          <input
            type="text"
            value={inputQuestion}
            onChange={(e) => setInputQuestion(e.target.value)}
            placeholder="Ask a GST question (e.g., Why is this invoice unmatched? or Summarize all exceptions for ABC Traders)"
            maxLength={1500}
            className="flex-1 px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
          />
          <button
            type="submit"
            disabled={loading || !inputQuestion.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            Ask
          </button>
        </form>
      </section>
    </div>
  );
};
