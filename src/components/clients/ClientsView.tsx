import React, { useMemo, useState } from 'react';
import {
  Plus,
  Upload,
  Search,
  ExternalLink,
  Archive,
  RotateCcw,
  Edit3,
  AlertCircle,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../ui/DataTable';
import { ClientFormModal } from './ClientFormModal';
import { ExcelImportModal } from './ExcelImportModal';
import { ClientDetailDrawer } from './ClientDetailDrawer';
import {
  CA_MANAGERS,
  CLIENT_CATEGORIES,
  ENTITY_TYPES,
  FINANCIAL_YEARS,
  type Client,
  type ClientDocument,
} from '../../types';
import { formatStatusLabel, getStatusTextClass } from '../../lib/formatters';

interface ClientsViewProps {
  clients: Client[];
  documents: ClientDocument[];
  loading: boolean;
  onCreateClient: (
    payload: Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'portalAccessToken' | 'portalUserEmails'>
  ) => Promise<void>;
  onUpdateClient: (
    clientId: string,
    payload: Partial<Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onOpenClientPortal: (client: Client) => void;
  onSeedSampleData?: () => Promise<void>;
  seeding?: boolean;
}

export function ClientsView({
  clients,
  documents,
  loading,
  onCreateClient,
  onUpdateClient,
  onOpenClientPortal,
  onSeedSampleData,
  seeding,
}: ClientsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [entityFilter, setEntityFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [caFilter, setCaFilter] = useState('all');
  const [fyFilter, setFyFilter] = useState<string>('2026-27');

  const [showAddModal, setShowAddModal] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (entityFilter !== 'all' && c.entityType !== entityFilter) return false;
      if (categoryFilter !== 'all' && c.category !== categoryFilter) return false;
      if (caFilter !== 'all' && c.responsibleCaName !== caFilter) return false;
      if (q) {
        const hay = [
          c.name,
          c.clientCode,
          c.pan,
          c.tan,
          c.cin,
          c.primaryEmail,
          c.responsibleCaName,
          ...c.gstRegistrations.map((g) => g.gstin),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [clients, search, statusFilter, entityFilter, categoryFilter, caFilter]);

  const activeCount = clients.filter((c) => c.status === 'active').length;
  const totalGstins = clients.reduce((sum, c) => sum + c.gstRegistrations.length, 0);
  const auditClients = clients.filter((c) =>
    c.fyRecords.some((r) => r.fy === fyFilter && r.auditApplicable)
  ).length;

  // Duplicate check across current directory for health banner
  const duplicatePanCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of clients) {
      if (!c.pan) continue;
      counts.set(c.pan, (counts.get(c.pan) || 0) + 1);
    }
    return Array.from(counts.values()).filter((v) => v > 1).length;
  }, [clients]);

  const handleSaveClient = async (
    payload: Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'portalAccessToken' | 'portalUserEmails'>,
    editingId?: string
  ) => {
    if (editingId) {
      await onUpdateClient(editingId, payload);
    } else {
      await onCreateClient(payload);
    }
  };

  const handleBulkImport = async (
    batch: Array<
      Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'portalAccessToken' | 'portalUserEmails'>
    >
  ) => {
    for (const item of batch) {
      await onCreateClient(item);
    }
  };

  const handleToggleArchive = async (client: Client) => {
    const nextStatus = client.status === 'active' ? 'archived' : 'active';
    await onUpdateClient(client.id, { status: nextStatus });
    if (selectedClient?.id === client.id) {
      setSelectedClient({ ...client, status: nextStatus });
    }
  };

  const columns: ColumnDef<Client>[] = [
    {
      key: 'name',
      header: 'Client & Structure',
      sortable: true,
      sortValue: (c) => c.name,
      render: (c) => (
        <div>
          <div className="font-medium text-slate-900">{c.name}</div>
          <div className="text-xs text-slate-500 mt-0.5">
            <span className="font-mono">{c.clientCode}</span>
            <span aria-hidden="true"> · </span>
            <span>{c.entityType}</span>
            <span aria-hidden="true"> · </span>
            <span>{c.category}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'statutory',
      header: 'PAN / GSTINs',
      sortable: true,
      sortValue: (c) => c.pan || '',
      render: (c) => (
        <div className="font-mono text-xs">
          <div className="text-slate-900">{c.pan || 'PAN Pending'}</div>
          <div className="text-slate-500 mt-0.5">
            {c.gstRegistrations.length === 0
              ? 'Unregistered'
              : c.gstRegistrations.length === 1
                ? c.gstRegistrations[0].gstin
                : `${c.gstRegistrations[0].gstin} (+${c.gstRegistrations.length - 1} more)`}
          </div>
        </div>
      ),
    },
    {
      key: 'ca',
      header: 'Responsible CA',
      sortable: true,
      sortValue: (c) => c.responsibleCaName,
      render: (c) => (
        <div>
          <div className="text-sm text-slate-800">{c.responsibleCaName}</div>
          <div className="text-xs text-slate-500">{c.city || c.state || '—'}</div>
        </div>
      ),
    },
    {
      key: 'fyStatus',
      header: `FY ${fyFilter}`,
      sortable: true,
      sortValue: (c) => c.fyRecords.find((r) => r.fy === fyFilter)?.itrStatus || 'Z',
      render: (c) => {
        const rec = c.fyRecords.find((r) => r.fy === fyFilter);
        if (!rec) return <span className="text-xs text-slate-400">No record</span>;
        return (
          <div className="text-xs">
            <div className="text-slate-800">
              ITR: <span className={getStatusTextClass(rec.itrStatus.toLowerCase())}>{rec.itrStatus}</span>
            </div>
            <div className="text-slate-500 mt-0.5">
              GST: {rec.gstStatus}
              {rec.auditApplicable ? ' · Audit' : ''}
            </div>
          </div>
        );
      },
    },
    {
      key: 'portalUsers',
      header: 'Portal Users',
      align: 'right',
      sortable: true,
      sortValue: (c) => c.portalUsers.length,
      render: (c) => (
        <span className="font-mono tabular-nums text-xs text-slate-700">{c.portalUsers.length}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (c) => c.status,
      render: (c) => (
        <span className={`text-xs ${getStatusTextClass(c.status)}`}>{formatStatusLabel(c.status)}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (c) => (
        <div
          className="inline-flex items-center justify-end gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            title="Open Client Portal Preview"
            onClick={() => onOpenClientPortal(c)}
            className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded transition-colors cursor-pointer"
          >
            <ExternalLink className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Edit Client"
            onClick={() => {
              setEditingClient(c);
              setShowAddModal(true);
            }}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
          >
            <Edit3 className="w-4 h-4" />
          </button>
          <button
            type="button"
            title={c.status === 'active' ? 'Archive Client' : 'Restore Client'}
            onClick={() => handleToggleArchive(c)}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
          >
            {c.status === 'active' ? <Archive className="w-4 h-4" /> : <RotateCcw className="w-4 h-4" />}
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Client Directory
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage entity profiles, multi-state GSTIN registrations, FY statutory status, and portal access.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4" />
            Import Excel
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingClient(null);
              setShowAddModal(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Client
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Active Clients</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">{activeCount}</p>
          <p className="text-xs text-slate-500 mt-1">{clients.length - activeCount} archived</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Registered GSTINs</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">{totalGstins}</p>
          <p className="text-xs text-slate-500 mt-1">Across multi-state units</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Audit Engagements (FY {fyFilter})</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">{auditClients}</p>
          <p className="text-xs text-slate-500 mt-1">Statutory & Tax Audit</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Duplicate PAN Check</p>
          <p className={`font-mono tabular-nums text-2xl font-semibold mt-1 ${duplicatePanCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {duplicatePanCount === 0 ? 'Clean' : `${duplicatePanCount} Flagged`}
          </p>
          <p className="text-xs text-slate-500 mt-1">Live PAN / GSTIN / CIN guard</p>
        </div>
      </div>

      {duplicatePanCount > 0 && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2.5 text-xs text-amber-900">
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>{duplicatePanCount} duplicate PAN number(s) found across client profiles. Review and archive redundant records.</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by client name, PAN, GSTIN, CIN, email..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(['active', 'archived', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                statusFilter === st
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'active' ? 'Active' : st === 'archived' ? 'Archived' : 'All'}
            </button>
          ))}
        </div>

        <select
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
          aria-label="Filter by Entity Type"
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
        >
          <option value="all">All Entities</option>
          {ENTITY_TYPES.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by Category"
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
        >
          <option value="all">All Categories</option>
          {CLIENT_CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        <select
          value={caFilter}
          onChange={(e) => setCaFilter(e.target.value)}
          aria-label="Filter by Responsible CA"
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
        >
          <option value="all">All Responsible CAs</option>
          {CA_MANAGERS.map((m) => (
            <option key={m.name} value={m.name}>{m.name}</option>
          ))}
        </select>

        <select
          value={fyFilter}
          onChange={(e) => setFyFilter(e.target.value)}
          aria-label="Select Financial Year"
          className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white text-slate-700"
        >
          {FINANCIAL_YEARS.map((fy) => (
            <option key={fy} value={fy}>FY {fy}</option>
          ))}
        </select>
      </div>

      {/* Clients Table */}
      <DataTable
        data={filteredClients}
        columns={columns}
        defaultSortKey="name"
        loading={loading}
        onRowClick={(c) => setSelectedClient(c)}
        emptyTitle={clients.length === 0 ? 'No clients in your practice yet' : 'No matching clients'}
        emptyDescription={
          clients.length === 0
            ? 'Add your first client manually, import an Excel directory, or load sample practice records to explore all features.'
            : 'Try clearing one or more filters or adjusting your search query.'
        }
        emptyAction={
          clients.length === 0 ? (
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Add First Client
              </button>
              {onSeedSampleData && (
                <button
                  type="button"
                  disabled={seeding}
                  onClick={onSeedSampleData}
                  className="px-4 py-2 text-sm font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50 cursor-pointer"
                >
                  {seeding ? 'Loading Sample Practice...' : 'Load Sample Practice Data'}
                </button>
              )}
            </div>
          ) : undefined
        }
      />

      {showAddModal && (
        <ClientFormModal
          existingClients={clients}
          initialClient={editingClient}
          onClose={() => {
            setShowAddModal(false);
            setEditingClient(null);
          }}
          onSave={handleSaveClient}
        />
      )}

      {showImportModal && (
        <ExcelImportModal
          existingClients={clients}
          onClose={() => setShowImportModal(false)}
          onImportClients={handleBulkImport}
        />
      )}

      {selectedClient && (
        <ClientDetailDrawer
          client={clients.find((c) => c.id === selectedClient.id) || selectedClient}
          documents={documents}
          onClose={() => setSelectedClient(null)}
          onEdit={(c) => {
            setSelectedClient(null);
            setEditingClient(c);
            setShowAddModal(true);
          }}
          onToggleArchive={handleToggleArchive}
          onRotatePortalToken={async (c, nextToken) => {
            await onUpdateClient(c.id, { portalAccessToken: nextToken });
          }}
          onOpenClientPortal={(c) => {
            setSelectedClient(null);
            onOpenClientPortal(c);
          }}
        />
      )}
    </div>
  );
}
