import React, { useMemo, useState } from 'react';
import { X, Plus, Trash2, Users } from 'lucide-react';
import {
  CLIENT_CATEGORIES,
  FINANCIAL_YEARS,
  MONTHS,
  REQUEST_CATEGORIES,
  type Client,
  type RequestCategory,
  type RequestChecklistItem,
  type RequestTemplate,
} from '../../types';
import { SYSTEM_TEMPLATE_PRESETS } from '../../services/seedService';
import { generateSafeId } from '../../lib/formatters';

interface CreateRequestModalProps {
  clients: Client[];
  templates: RequestTemplate[];
  preselectedClientId?: string;
  onClose: () => void;
  onCreateRequests: (
    targets: Client[],
    config: {
      title: string;
      category: RequestCategory;
      templateId: string;
      financialYear: string;
      month: string;
      dueDate: string;
      instructions: string;
      requiredItems: RequestChecklistItem[];
    }
  ) => Promise<void>;
}

export function CreateRequestModal({
  clients,
  templates,
  preselectedClientId,
  onClose,
  onCreateRequests,
}: CreateRequestModalProps) {
  const activeClients = useMemo(() => clients.filter((c) => c.status === 'active'), [clients]);

  // Combine saved Firestore templates with built-in presets if none saved yet
  const availableTemplates = useMemo(() => {
    if (templates.length > 0) return templates;
    return SYSTEM_TEMPLATE_PRESETS.map((t, idx) => ({
      ...t,
      id: `preset_${idx}`,
      createdBy: 'system',
      createdAt: null,
      updatedAt: null,
    }));
  }, [templates]);

  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [selectedClientId, setSelectedClientId] = useState(
    preselectedClientId || activeClients[0]?.id || ''
  );
  const [bulkCategoryFilter, setBulkCategoryFilter] = useState('all');
  const [bulkSelectedIds, setBulkSelectedIds] = useState<Set<string>>(new Set());

  const [selectedTemplateId, setSelectedTemplateId] = useState(availableTemplates[0]?.id || '');
  const [title, setTitle] = useState(
    availableTemplates[0]?.name || 'Monthly GST Document Collection'
  );
  const [category, setCategory] = useState<RequestCategory>(
    availableTemplates[0]?.category || 'GST'
  );
  const [financialYear, setFinancialYear] = useState<string>('2026-27');
  const [month, setMonth] = useState<string>('December');
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });
  const [instructions, setInstructions] = useState(availableTemplates[0]?.description || '');
  const [items, setItems] = useState<
    Array<{ id: string; title: string; docType: string; required: boolean }>
  >(() =>
    (availableTemplates[0]?.items || []).map((it) => ({
      id: generateSafeId('itm'),
      title: it.title,
      docType: it.docType,
      required: it.required,
    }))
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const filteredBulkClients = useMemo(
    () =>
      activeClients.filter(
        (c) => bulkCategoryFilter === 'all' || c.category === bulkCategoryFilter
      ),
    [activeClients, bulkCategoryFilter]
  );

  const applyTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = availableTemplates.find((t) => t.id === tplId);
    if (!tpl) return;
    setTitle(`${tpl.name} — ${month} (${financialYear})`);
    setCategory(tpl.category);
    setInstructions(tpl.description);
    setItems(
      tpl.items.map((it) => ({
        id: generateSafeId('itm'),
        title: it.title,
        docType: it.docType,
        required: it.required,
      }))
    );
  };

  const toggleBulkClient = (id: string) => {
    setBulkSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisibleBulk = () => {
    setBulkSelectedIds(new Set(filteredBulkClients.map((c) => c.id)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const targets =
      mode === 'single'
        ? activeClients.filter((c) => c.id === selectedClientId)
        : activeClients.filter((c) => bulkSelectedIds.has(c.id));

    if (targets.length === 0) {
      setError(
        mode === 'single'
          ? 'Please select a client.'
          : 'Please select at least one client for the bulk request.'
      );
      return;
    }

    const cleanItems: RequestChecklistItem[] = items
      .filter((i) => i.title.trim().length > 0)
      .map((i) => ({
        id: i.id,
        title: i.title.trim(),
        docType: i.docType.trim() || 'Financial Document',
        required: i.required,
        status: 'missing',
        latestDocumentId: '',
        reviewerNote: '',
      }));

    if (cleanItems.length === 0) {
      setError('Add at least one required document checklist item.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateRequests(targets, {
        title: title.trim() || `${category} Document Request`,
        category,
        templateId: selectedTemplateId,
        financialYear,
        month,
        dueDate,
        instructions: instructions.trim(),
        requiredItems: cleanItems,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create document request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Create Document Request</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Send individual or bulk checklist requests using GST, ITR, TDS, Audit, ROC, or custom templates.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">
              {error}
            </div>
          )}

          {/* Mode Switcher */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setMode('single')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  mode === 'single' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Single Client
              </button>
              <button
                type="button"
                onClick={() => setMode('bulk')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  mode === 'bulk' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Bulk Request ({bulkSelectedIds.size})
              </button>
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-600">Template:</label>
              <select
                value={selectedTemplateId}
                onChange={(e) => applyTemplate(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white max-w-[240px]"
              >
                {availableTemplates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    [{tpl.category}] {tpl.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Client Target Selection */}
          {mode === 'single' ? (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Select Client *</label>
              <select
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                {activeClients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.clientCode} · {c.entityType})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-md p-3.5 space-y-3 bg-slate-50/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-700">Filter by Category:</span>
                  <select
                    value={bulkCategoryFilter}
                    onChange={(e) => setBulkCategoryFilter(e.target.value)}
                    className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                  >
                    <option value="all">All Active Clients ({activeClients.length})</option>
                    {CLIENT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={selectAllVisibleBulk}
                    className="text-teal-700 hover:underline font-medium cursor-pointer"
                  >
                    Select Visible ({filteredBulkClients.length})
                  </button>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => setBulkSelectedIds(new Set())}
                    className="text-slate-500 hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto">
                {filteredBulkClients.map((c) => (
                  <label
                    key={c.id}
                    className="flex items-center gap-2 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded cursor-pointer hover:border-teal-500"
                  >
                    <input
                      type="checkbox"
                      checked={bulkSelectedIds.has(c.id)}
                      onChange={() => toggleBulkClient(c.id)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    <span className="truncate font-medium text-slate-800">{c.name}</span>
                    <span className="text-slate-400 ml-auto shrink-0">{c.category}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Request Metadata */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Request Title *</label>
              <input
                type="text"
                required
                maxLength={180}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as RequestCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                {REQUEST_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Financial Year</label>
                <select
                  value={financialYear}
                  onChange={(e) => setFinancialYear(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-md bg-white"
                >
                  {FINANCIAL_YEARS.map((fy) => (
                    <option key={fy} value={fy}>{fy}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Month / Period</label>
                <select
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {MONTHS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Due Date *</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Instructions for Client</label>
              <input
                type="text"
                maxLength={600}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Format notes or cut-off instructions..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

          {/* Checklist Items */}
          <div className="pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Required Document Checklist ({items.length})</h3>
                <p className="text-xs text-slate-500">Used to identify missing documents and compute completeness score.</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setItems([
                    ...items,
                    { id: generateSafeId('itm'), title: '', docType: 'Supporting Document', required: true },
                  ])
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 border border-teal-200 bg-teal-50/60 rounded-md hover:bg-teal-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Item
              </button>
            </div>

            <div className="space-y-2">
              {items.map((item, idx) => (
                <div key={item.id} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, title: e.target.value };
                      setItems(next);
                    }}
                    placeholder="Document checklist title"
                    className="col-span-6 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                  />
                  <input
                    type="text"
                    value={item.docType}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, docType: e.target.value };
                      setItems(next);
                    }}
                    placeholder="Document type"
                    className="col-span-3 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                  />
                  <label className="col-span-2 flex items-center gap-1 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={item.required}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx] = { ...item, required: e.target.checked };
                        setItems(next);
                      }}
                    />
                    Required
                  </label>
                  <button
                    type="button"
                    onClick={() => setItems(items.filter((_, i) => i !== idx))}
                    className="col-span-1 p-1.5 text-slate-400 hover:text-red-700 justify-self-end cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </form>

        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-200 bg-slate-50/70">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {submitting
              ? 'Sending...'
              : mode === 'bulk'
                ? `Send Bulk Request (${bulkSelectedIds.size} Clients)`
                : 'Send Document Request'}
          </button>
        </div>
      </div>
    </div>
  );
}
