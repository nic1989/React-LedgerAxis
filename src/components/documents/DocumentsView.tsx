import React, { useMemo, useState } from 'react';
import {
  Plus,
  Upload,
  FolderArchive,
  Search,
  Sparkles,
  Download,
  AlertTriangle,
  Trash2,
  ClipboardList,
  Layers,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../ui/DataTable';
import { CreateRequestModal } from './CreateRequestModal';
import { TemplateModal } from './TemplateModal';
import { UploadDocumentModal } from './UploadDocumentModal';
import { DocumentReviewDrawer } from './DocumentReviewDrawer';
import { downloadStoredFile, exportDocumentsAsZip } from '../../lib/api';
import { SYSTEM_TEMPLATE_PRESETS } from '../../services/seedService';
import {
  FINANCIAL_YEARS,
  MONTHS,
  type AiDocumentAnalysis,
  type Client,
  type ClientDocument,
  type DocumentDirection,
  type DocumentRequest,
  type DocumentStatus,
  type RequestCategory,
  type RequestChecklistItem,
  type RequestTemplate,
  type TemplateChecklistItem,
} from '../../types';
import {
  formatDateShort,
  formatFileSize,
  formatStatusLabel,
  getStatusTextClass,
} from '../../lib/formatters';

interface DocumentsViewProps {
  clients: Client[];
  documents: ClientDocument[];
  requests: DocumentRequest[];
  templates: RequestTemplate[];
  loading: boolean;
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
  onCreateTemplate: (payload: {
    name: string;
    category: RequestCategory;
    description: string;
    isSystem: boolean;
    items: TemplateChecklistItem[];
  }) => Promise<void>;
  onDeleteTemplate: (templateId: string) => Promise<void>;
  onUploadComplete: Parameters<typeof UploadDocumentModal>[0]['onComplete'];
  onReviewDecision: (doc: ClientDocument, status: DocumentStatus, note: string) => Promise<void>;
  onRequestAdditionalDoc: (doc: ClientDocument, itemTitle: string) => Promise<void>;
  onSaveAiAnalysis: (doc: ClientDocument, analysis: AiDocumentAnalysis) => Promise<void>;
}

type DocTab = 'vault' | 'requests' | 'templates';

export function DocumentsView({
  clients,
  documents,
  requests,
  templates,
  loading,
  onCreateRequests,
  onCreateTemplate,
  onDeleteTemplate,
  onUploadComplete,
  onReviewDecision,
  onRequestAdditionalDoc,
  onSaveAiAnalysis,
}: DocumentsViewProps) {
  const [activeTab, setActiveTab] = useState<DocTab>('vault');

  // Filters
  const [search, setSearch] = useState('');
  const [clientFilter, setClientFilter] = useState('all');
  const [fyFilter, setFyFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [flagFilter, setFlagFilter] = useState<'all' | 'flagged'>('all');

  // Multi-select for Bulk ZIP Download
  const [selectedDocIds, setSelectedDocIds] = useState<Set<string>>(new Set());
  const [exportingZip, setExportingZip] = useState(false);

  // Modals / Drawers
  const [showCreateRequest, setShowCreateRequest] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadTargetRequest, setUploadTargetRequest] = useState<DocumentRequest | null>(null);
  const [uploadTargetItemId, setUploadTargetItemId] = useState<string>('');
  const [replaceVersionDoc, setReplaceVersionDoc] = useState<ClientDocument | null>(null);
  const [activeDoc, setActiveDoc] = useState<ClientDocument | null>(null);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((d) => {
      if (clientFilter !== 'all' && d.clientId !== clientFilter) return false;
      if (fyFilter !== 'all' && d.financialYear !== fyFilter) return false;
      if (monthFilter !== 'all' && d.month !== monthFilter) return false;
      if (categoryFilter !== 'all' && d.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (flagFilter === 'flagged') {
        const ai = d.aiAnalysis;
        const flagged = Boolean(
          ai && (ai.mismatchDetected || ai.isDuplicate || ai.isBlurred || ai.isIncomplete || ai.missingPagesSuspected)
        );
        if (!flagged) return false;
      }
      if (q) {
        const hay = [
          d.fileName,
          d.clientName,
          d.documentType,
          d.category,
          d.financialYear,
          d.month,
          d.aiAnalysis?.extractedPan,
          d.aiAnalysis?.extractedGstin,
          d.aiAnalysis?.extractedInvoiceNumber,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [documents, search, clientFilter, fyFilter, monthFilter, categoryFilter, statusFilter, flagFilter]);

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (clientFilter !== 'all' && r.clientId !== clientFilter) return false;
      if (fyFilter !== 'all' && r.financialYear !== fyFilter) return false;
      if (monthFilter !== 'all' && r.month !== monthFilter) return false;
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      if (q) {
        const hay = `${r.title} ${r.clientName} ${r.category} ${r.financialYear} ${r.month}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [requests, search, clientFilter, fyFilter, monthFilter, categoryFilter]);

  const displayTemplates = useMemo(() => {
    if (templates.length > 0) return templates;
    return SYSTEM_TEMPLATE_PRESETS.map((t, idx) => ({
      ...t,
      id: `preset_${idx}`,
      createdBy: 'system',
      createdAt: null,
      updatedAt: null,
    }));
  }, [templates]);

  const toggleSelectDoc = (id: string) => {
    setSelectedDocIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllDocs = (pageIds: string[]) => {
    setSelectedDocIds((prev) => {
      const allSelected = pageIds.every((id) => prev.has(id));
      const next = new Set(prev);
      for (const id of pageIds) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const handleBulkZipExport = async (mode: 'selected' | 'filtered') => {
    const targetDocs =
      mode === 'selected'
        ? documents.filter((d) => selectedDocIds.has(d.id))
        : filteredDocs;
    if (targetDocs.length === 0) return;

    const labelParts = ['LedgerAxis'];
    if (clientFilter !== 'all') {
      const c = clients.find((x) => x.id === clientFilter);
      if (c) labelParts.push(c.clientCode);
    }
    if (fyFilter !== 'all') labelParts.push(`FY_${fyFilter}`);
    labelParts.push(mode === 'selected' ? `Selected_${targetDocs.length}` : `Export_${targetDocs.length}`);

    setExportingZip(true);
    try {
      await exportDocumentsAsZip(
        `${labelParts.join('_')}.zip`,
        targetDocs.map((d) => ({
          storagePath: d.storagePath,
          folderPath: `${d.clientName}/${d.financialYear}/${d.month}/${d.category}`,
          fileName: d.fileName,
        }))
      );
    } finally {
      setExportingZip(false);
    }
  };

  const pendingReviewCount = documents.filter((d) => d.status === 'pending').length;
  const flaggedAiCount = documents.filter((d) => {
    const a = d.aiAnalysis;
    return Boolean(a && (a.mismatchDetected || a.isDuplicate || a.isBlurred || a.missingPagesSuspected));
  }).length;
  const missingItemsTotal = requests.reduce(
    (sum, r) => sum + r.requiredItems.filter((i) => i.status === 'missing' || i.status === 'rejected').length,
    0
  );

  const docColumns: ColumnDef<ClientDocument>[] = [
    {
      key: 'fileName',
      header: 'Document',
      sortable: true,
      sortValue: (d) => d.fileName,
      render: (d) => {
        const a = d.aiAnalysis;
        const hasFlag = Boolean(
          a && (a.mismatchDetected || a.isDuplicate || a.isBlurred || a.missingPagesSuspected)
        );
        return (
          <div className="max-w-[280px]">
            <div className="font-medium text-slate-900 truncate">{d.fileName}</div>
            <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span>{d.documentType}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">v{d.version}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{formatFileSize(d.fileSize)}</span>
              {hasFlag && (
                <span className="inline-flex items-center gap-0.5 text-amber-700 font-medium">
                  <AlertTriangle className="w-3 h-3" />
                  Flagged
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'client',
      header: 'Client',
      sortable: true,
      sortValue: (d) => d.clientName,
      render: (d) => (
        <div>
          <div className="text-sm text-slate-800">{d.clientName}</div>
          <div className="text-xs text-slate-500">
            {d.direction === 'firm_report' ? 'CA Deliverable' : 'Client Upload'}
          </div>
        </div>
      ),
    },
    {
      key: 'period',
      header: 'FY / Period',
      sortable: true,
      sortValue: (d) => `${d.financialYear} ${d.month}`,
      render: (d) => (
        <div className="text-xs">
          <div className="font-mono text-slate-900">FY {d.financialYear}</div>
          <div className="text-slate-500">{d.month} · {d.category}</div>
        </div>
      ),
    },
    {
      key: 'ocr',
      header: 'AI Extraction',
      sortable: true,
      sortValue: (d) => d.aiAnalysis?.completenessScore || 0,
      render: (d) => {
        const a = d.aiAnalysis;
        if (!a || a.status !== 'completed') {
          return <span className="text-xs text-slate-400">Not scanned</span>;
        }
        return (
          <div className="text-xs">
            <div className="font-mono text-slate-800">
              {a.extractedInvoiceNumber || a.extractedGstin || a.extractedPan || a.detectedType}
            </div>
            <div className="text-slate-500 font-mono tabular-nums">
              Score {a.completenessScore}%
              {a.mismatchDetected ? ' · Mismatch' : a.isDuplicate ? ' · Duplicate' : ''}
            </div>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (d) => d.status,
      render: (d) => (
        <span className={`text-xs ${getStatusTextClass(d.status)}`}>
          {formatStatusLabel(d.status)}
        </span>
      ),
    },
    {
      key: 'date',
      header: 'Uploaded',
      align: 'right',
      sortable: true,
      sortValue: (d) => d.createdAt?.toMillis() || 0,
      render: (d) => (
        <span className="font-mono tabular-nums text-xs text-slate-500">
          {formatDateShort(d.createdAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (d) => (
        <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            title="Download file"
            onClick={() => downloadStoredFile(d.storagePath, d.fileName)}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Inspect AI OCR & Review"
            onClick={() => setActiveDoc(d)}
            className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
          </button>
        </div>
      ),
    },
  ];

  const requestColumns: ColumnDef<DocumentRequest>[] = [
    {
      key: 'title',
      header: 'Request & Period',
      sortable: true,
      sortValue: (r) => r.title,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.title}</div>
          <div className="text-xs text-slate-500 mt-0.5">
            {r.category} · FY {r.financialYear} · {r.month}
          </div>
        </div>
      ),
    },
    {
      key: 'client',
      header: 'Client',
      sortable: true,
      sortValue: (r) => r.clientName,
      render: (r) => <span className="text-sm text-slate-800">{r.clientName}</span>,
    },
    {
      key: 'missing',
      header: 'Missing Documents',
      sortable: true,
      sortValue: (r) => r.requiredItems.filter((i) => i.status === 'missing' || i.status === 'rejected').length,
      render: (r) => {
        const missing = r.requiredItems.filter((i) => i.status === 'missing' || i.status === 'rejected');
        if (missing.length === 0) {
          return <span className="text-xs text-emerald-700 font-medium">All items received</span>;
        }
        return (
          <div className="text-xs">
            <span className="text-red-700 font-medium">{missing.length} missing</span>
            <p className="text-slate-500 truncate max-w-[240px]">
              {missing.map((m) => m.title).join(', ')}
            </p>
          </div>
        );
      },
    },
    {
      key: 'completeness',
      header: 'Completeness',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.completenessScore,
      render: (r) => (
        <div className="inline-flex items-center gap-2">
          <div className="w-16 h-1.5 bg-slate-200 rounded-full overflow-hidden">
            <div
              className={`h-full ${r.completenessScore >= 100 ? 'bg-emerald-600' : 'bg-teal-600'}`}
              style={{ width: `${r.completenessScore}%` }}
            />
          </div>
          <span className="font-mono tabular-nums text-xs text-slate-800 w-9 text-right">
            {r.completenessScore}%
          </span>
        </div>
      ),
    },
    {
      key: 'dueDate',
      header: 'Due Date',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.dueDate,
      render: (r) => (
        <span className="font-mono tabular-nums text-xs text-slate-700">{formatDateShort(r.dueDate)}</span>
      ),
    },
    {
      key: 'upload',
      header: 'Action',
      align: 'right',
      render: (r) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setUploadTargetRequest(r);
            setUploadTargetItemId(r.requiredItems.find((i) => i.status === 'missing')?.id || '');
            setReplaceVersionDoc(null);
            setShowUploadModal(true);
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Upload className="w-3.5 h-3.5" />
          Upload Files
        </button>
      ),
    },
  ];

  const liveActiveDoc = activeDoc ? documents.find((d) => d.id === activeDoc.id) || activeDoc : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Document Collection & AI OCR Hub
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Request client checklists in bulk, verify uploads with Gemini OCR, track versions, and export client/FY ZIP archives.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={clients.length === 0}
            onClick={() => {
              setUploadTargetRequest(null);
              setUploadTargetItemId('');
              setReplaceVersionDoc(null);
              setShowUploadModal(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4" />
            Upload Files
          </button>
          <button
            type="button"
            disabled={clients.length === 0}
            onClick={() => setShowCreateRequest(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            New Request
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Stored Documents</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">{documents.length}</p>
          <p className="text-xs text-slate-500 mt-1">{pendingReviewCount} pending CA review</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Missing Checklist Items</p>
          <p className={`font-mono tabular-nums text-2xl font-semibold mt-1 ${missingItemsTotal > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            {missingItemsTotal}
          </p>
          <p className="text-xs text-slate-500 mt-1">Across {requests.length} active requests</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">AI Verification Alerts</p>
          <p className={`font-mono tabular-nums text-2xl font-semibold mt-1 ${flaggedAiCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {flaggedAiCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">Mismatch, blur, duplicate, or missing pages</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Request Templates</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">{displayTemplates.length}</p>
          <p className="text-xs text-slate-500 mt-1">GST, ITR, TDS, Audit, ROC & Custom</p>
        </div>
      </div>

      {/* Sub-Tabs & ZIP Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
        <div className="flex items-center gap-1">
          {[
            { id: 'vault', label: `Document Vault (${documents.length})`, icon: Layers },
            { id: 'requests', label: `Document Requests (${requests.length})`, icon: ClipboardList },
            { id: 'templates', label: `Templates (${displayTemplates.length})`, icon: Plus },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id as DocTab)}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === t.id
                  ? 'border-teal-700 text-teal-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {activeTab === 'vault' && (
          <div className="flex items-center gap-2 pb-2">
            {selectedDocIds.size > 0 && (
              <button
                type="button"
                disabled={exportingZip}
                onClick={() => handleBulkZipExport('selected')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <FolderArchive className="w-3.5 h-3.5" />
                {exportingZip ? 'Exporting...' : `Download Selected ZIP (${selectedDocIds.size})`}
              </button>
            )}
            <button
              type="button"
              disabled={filteredDocs.length === 0 || exportingZip}
              onClick={() => handleBulkZipExport('filtered')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FolderArchive className="w-3.5 h-3.5" />
              Export Filtered ZIP ({filteredDocs.length})
            </button>
          </div>
        )}
      </div>

      {/* Shared Filter Bar for Vault & Requests */}
      {activeTab !== 'templates' && (
        <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search filename, client, PAN, GSTIN, invoice number..."
              className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-700 max-w-[200px]"
          >
            <option value="all">All Clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            value={fyFilter}
            onChange={(e) => setFyFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white text-slate-700"
          >
            <option value="all">All FYs</option>
            {FINANCIAL_YEARS.map((fy) => (
              <option key={fy} value={fy}>FY {fy}</option>
            ))}
          </select>

          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
          >
            <option value="all">All Periods</option>
            {MONTHS.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
          >
            <option value="all">All Categories</option>
            {['GST', 'ITR', 'TDS', 'Audit', 'ROC', 'KYC', 'Bank', 'Report', 'Other'].map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          {activeTab === 'vault' && (
            <>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending Review</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="additional_requested">Additional Requested</option>
              </select>
              <button
                type="button"
                onClick={() => setFlagFilter((f) => (f === 'all' ? 'flagged' : 'all'))}
                className={`px-3 py-1.5 text-xs font-medium border rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  flagFilter === 'flagged'
                    ? 'bg-amber-100 border-amber-300 text-amber-900'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                AI Flagged Only ({flaggedAiCount})
              </button>
            </>
          )}
        </div>
      )}

      {/* Tab Content */}
      {activeTab === 'vault' && (
        <DataTable
          data={filteredDocs}
          columns={docColumns}
          defaultSortKey="date"
          defaultSortDir="desc"
          selectable
          selectedIds={selectedDocIds}
          onToggleSelect={toggleSelectDoc}
          onToggleSelectAll={toggleSelectAllDocs}
          loading={loading}
          onRowClick={(d) => setActiveDoc(d)}
          emptyTitle="No documents match your filters"
          emptyDescription="Upload PDFs, scanned invoices, Excel sheets, or Word files to organize by FY and run automated AI OCR."
        />
      )}

      {activeTab === 'requests' && (
        <DataTable
          data={filteredRequests}
          columns={requestColumns}
          defaultSortKey="dueDate"
          loading={loading}
          emptyTitle="No document requests created yet"
          emptyDescription="Create an individual or bulk checklist request using predefined GST, ITR, TDS, Audit, or ROC templates."
          emptyAction={
            clients.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowCreateRequest(true)}
                className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Create First Document Request
              </button>
            ) : undefined
          }
        />
      )}

      {activeTab === 'templates' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-600">
              Standardized GST, ITR, TDS, Audit, and ROC templates plus custom firm checklists.
            </p>
            <button
              type="button"
              onClick={() => setShowTemplateModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Custom Template
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {displayTemplates.map((tpl) => (
              <div key={tpl.id} className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1.5">
                    <span>
                      {tpl.category} · {tpl.isSystem ? 'Predefined Template' : 'Custom Template'}
                    </span>
                    {!tpl.isSystem && !tpl.id.startsWith('preset_') && (
                      <button
                        type="button"
                        onClick={() => onDeleteTemplate(tpl.id)}
                        title="Delete custom template"
                        className="text-slate-400 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-slate-900">{tpl.name}</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{tpl.description}</p>
                  <ul className="mt-4 pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-700">
                    {tpl.items.map((it, idx) => (
                      <li key={idx} className="flex items-center justify-between gap-2">
                        <span className="truncate">{idx + 1}. {it.title}</span>
                        <span className="text-slate-400 shrink-0">{it.required ? 'Required' : 'Optional'}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modals & Drawers */}
      {showCreateRequest && (
        <CreateRequestModal
          clients={clients}
          templates={templates}
          onClose={() => setShowCreateRequest(false)}
          onCreateRequests={onCreateRequests}
        />
      )}

      {showTemplateModal && (
        <TemplateModal
          onClose={() => setShowTemplateModal(false)}
          onSave={onCreateTemplate}
        />
      )}

      {showUploadModal && (
        <UploadDocumentModal
          clients={clients}
          requests={requests}
          existingDocuments={documents}
          preselectedRequest={uploadTargetRequest}
          preselectedItemId={uploadTargetItemId}
          replaceVersionDoc={replaceVersionDoc}
          actorRole="ca"
          onClose={() => {
            setShowUploadModal(false);
            setReplaceVersionDoc(null);
          }}
          onComplete={onUploadComplete}
        />
      )}

      {liveActiveDoc && (
        <DocumentReviewDrawer
          docRecord={liveActiveDoc}
          client={clients.find((c) => c.id === liveActiveDoc.clientId)}
          allClientDocs={documents.filter((d) => d.clientId === liveActiveDoc.clientId)}
          isFirmStaff={true}
          onClose={() => setActiveDoc(null)}
          onReviewDecision={onReviewDecision}
          onRequestAdditionalDoc={onRequestAdditionalDoc}
          onSaveAiAnalysis={onSaveAiAnalysis}
          onOpenVersionUpload={(docToReplace) => {
            setReplaceVersionDoc(docToReplace);
            setShowUploadModal(true);
          }}
        />
      )}
    </div>
  );
}
