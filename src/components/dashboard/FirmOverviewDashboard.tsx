import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Download,
  FileCheck2,
  CalendarClock,
  CheckSquare,
  ReceiptIndianRupee,
  Users,
  UploadCloud,
} from 'lucide-react';
import {
  daysUntil,
  formatCurrencyINR,
  formatDateShort,
  formatDateTimeShort,
  formatStatusLabel,
  getStatusTextClass,
} from '../../lib/formatters';
import {
  FINANCIAL_YEARS,
  type Client,
  type ClientDocument,
  type ComplianceItem,
  type DocumentRequest,
  type Invoice,
  type PracticeTask,
  type StaffMember,
} from '../../types';

export type QuickInsightKey =
  | 'clients_awaiting_docs'
  | 'upcoming_compliance'
  | 'pending_approvals'
  | 'outstanding_fees'
  | 'tasks_by_employee'
  | 'recent_uploads';

interface FirmOverviewDashboardProps {
  clients: Client[];
  documents: ClientDocument[];
  requests: DocumentRequest[];
  complianceItems: ComplianceItem[];
  invoices: Invoice[];
  tasks: PracticeTask[];
  staffMembers: StaffMember[];
  onNavigate: (
    target: 'clients' | 'documents' | 'compliance' | 'billing' | 'tasks' | 'queries' | 'admin'
  ) => void;
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>) {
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

export function FirmOverviewDashboard({
  clients,
  documents,
  requests,
  complianceItems,
  invoices,
  tasks,
  staffMembers,
  onNavigate,
}: FirmOverviewDashboardProps) {
  const [selectedFy, setSelectedFy] = useState<string>('ALL');
  const [activeInsight, setActiveInsight] = useState<QuickInsightKey>('clients_awaiting_docs');

  const fyFilter = <T extends { financialYear?: string }>(arr: T[]) =>
    selectedFy === 'ALL' ? arr : arr.filter((x) => x.financialYear === selectedFy);

  const filteredDocs = useMemo(() => fyFilter(documents), [documents, selectedFy]);
  const filteredReqs = useMemo(() => fyFilter(requests), [requests, selectedFy]);
  const filteredCompliance = useMemo(() => fyFilter(complianceItems), [complianceItems, selectedFy]);
  const filteredInvoices = useMemo(() => fyFilter(invoices), [invoices, selectedFy]);
  const filteredTasks = useMemo(() => fyFilter(tasks), [tasks, selectedFy]);

  const activeClients = useMemo(
    () => clients.filter((c) => c.status === 'active'),
    [clients]
  );

  // Top 4 hero metrics (matching reference CA Firm Overview layout)
  const totalClientsCount = activeClients.length;
  const documentsCompletedCount = useMemo(
    () => filteredDocs.filter((d) => d.status === 'approved').length,
    [filteredDocs]
  );
  const pendingRequestsCount = useMemo(
    () =>
      filteredReqs.filter((r) => r.status !== 'approved').length,
    [filteredReqs]
  );
  const overdueTasksList = useMemo(
    () =>
      filteredTasks.filter(
        (t) =>
          t.status !== 'completed' &&
          t.status !== 'approved' &&
          Boolean(t.dueDate) &&
          daysUntil(t.dueDate) < 0
      ),
    [filteredTasks]
  );

  // 1. Clients awaiting documents
  const clientsAwaitingDocs = useMemo(() => {
    const map = new Map<
      string,
      {
        clientId: string;
        clientName: string;
        openRequests: number;
        missingItems: number;
        earliestDue: string;
      }
    >();
    for (const req of filteredReqs) {
      if (req.status === 'approved') continue;
      const missingCount = (req.requiredItems || []).filter(
        (it) => it.status === 'missing' || it.status === 'rejected' || it.status === 'additional_requested'
      ).length;
      const existing = map.get(req.clientId);
      if (!existing) {
        map.set(req.clientId, {
          clientId: req.clientId,
          clientName: req.clientName,
          openRequests: 1,
          missingItems: missingCount,
          earliestDue: req.dueDate || '',
        });
      } else {
        existing.openRequests += 1;
        existing.missingItems += missingCount;
        if (req.dueDate && (!existing.earliestDue || req.dueDate < existing.earliestDue)) {
          existing.earliestDue = req.dueDate;
        }
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      (a.earliestDue || '9999').localeCompare(b.earliestDue || '9999')
    );
  }, [filteredReqs]);

  // 2. Upcoming compliance deadlines
  const upcomingCompliance = useMemo(
    () =>
      filteredCompliance
        .filter((c) => c.status !== 'filed')
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [filteredCompliance]
  );

  // 3. Pending team approvals
  const pendingTeamApprovals = useMemo(
    () =>
      filteredTasks.filter(
        (t) =>
          t.status === 'pending_approval' ||
          (t.requiresApproval && t.approvalStatus === 'pending' && t.status !== 'completed')
      ),
    [filteredTasks]
  );

  // 4. Outstanding fees
  const outstandingInvoices = useMemo(
    () =>
      filteredInvoices
        .map((inv) => {
          const credit = inv.creditAdjusted || 0;
          const balance = Math.max(0, inv.totalAmount - credit - inv.paidAmount);
          return { ...inv, balance };
        })
        .filter((inv) => inv.balance > 0.01)
        .sort((a, b) => b.balance - a.balance),
    [filteredInvoices]
  );
  const totalOutstandingAmount = useMemo(
    () => outstandingInvoices.reduce((sum, inv) => sum + inv.balance, 0),
    [outstandingInvoices]
  );

  // 5. Tasks assigned to each employee
  const employeeTaskSummary = useMemo(() => {
    const byEmail = new Map<
      string,
      {
        name: string;
        email: string;
        role: string;
        total: number;
        inProgress: number;
        overdue: number;
        completed: number;
        loggedHours: number;
      }
    >();

    for (const s of staffMembers.filter((m) => m.active)) {
      byEmail.set(s.email.toLowerCase(), {
        name: s.name,
        email: s.email.toLowerCase(),
        role: s.role,
        total: 0,
        inProgress: 0,
        overdue: 0,
        completed: 0,
        loggedHours: 0,
      });
    }

    for (const task of filteredTasks) {
      const assignees = task.assignees || [];
      const isDone = task.status === 'completed' || task.status === 'approved';
      const isOverdue = !isDone && Boolean(task.dueDate) && daysUntil(task.dueDate) < 0;
      for (const a of assignees) {
        const key = a.email.toLowerCase();
        const curr = byEmail.get(key) || {
          name: a.name,
          email: key,
          role: a.role || 'Staff',
          total: 0,
          inProgress: 0,
          overdue: 0,
          completed: 0,
          loggedHours: 0,
        };
        curr.total += 1;
        if (isDone) curr.completed += 1;
        else curr.inProgress += 1;
        if (isOverdue) curr.overdue += 1;
        curr.loggedHours += Number(task.loggedHours || 0);
        byEmail.set(key, curr);
      }
    }

    return Array.from(byEmail.values()).sort((a, b) => b.inProgress - a.inProgress || b.total - a.total);
  }, [filteredTasks, staffMembers]);

  // 6. Recently uploaded documents
  const recentUploads = useMemo(
    () =>
      [...filteredDocs]
        .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0))
        .slice(0, 12),
    [filteredDocs]
  );

  // Practice Report Summaries
  const billingSummary = useMemo(() => {
    const billed = filteredInvoices.reduce((s, i) => s + i.totalAmount, 0);
    const credits = filteredInvoices.reduce((s, i) => s + (i.creditAdjusted || 0), 0);
    const collected = filteredInvoices.reduce((s, i) => s + i.paidAmount, 0);
    const netBilled = Math.max(0, billed - credits);
    const rate = netBilled > 0 ? Math.round((collected / netBilled) * 100) : 0;
    return { billed, credits, collected, netBilled, rate };
  }, [filteredInvoices]);

  const complianceSummary = useMemo(() => {
    const total = filteredCompliance.length;
    const filed = filteredCompliance.filter((c) => c.status === 'filed').length;
    const overdue = filteredCompliance.filter(
      (c) => c.status === 'overdue' || (c.status !== 'filed' && daysUntil(c.dueDate) < 0)
    ).length;
    const pct = total > 0 ? Math.round((filed / total) * 100) : 0;
    return { total, filed, overdue, pct };
  }, [filteredCompliance]);

  const handleExportPracticeReport = () => {
    downloadCsvFile(
      `LedgerAxis_Practice_Overview_${selectedFy}_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Metric', 'Value', 'Financial Year'],
      [
        ['Total Clients (Active)', totalClientsCount, selectedFy],
        ['Documents Completed (Approved)', documentsCompletedCount, selectedFy],
        ['Pending Document Requests', pendingRequestsCount, selectedFy],
        ['Overdue Tasks', overdueTasksList.length, selectedFy],
        ['Clients Awaiting Documents', clientsAwaitingDocs.length, selectedFy],
        ['Upcoming Compliance Deadlines', upcomingCompliance.length, selectedFy],
        ['Pending Team Approvals', pendingTeamApprovals.length, selectedFy],
        ['Outstanding Fees (INR)', totalOutstandingAmount, selectedFy],
        ['Total Billed (INR)', billingSummary.billed, selectedFy],
        ['Total Collected (INR)', billingSummary.collected, selectedFy],
        ['Collection Rate (%)', billingSummary.rate, selectedFy],
        ['Compliance Filed Rate (%)', complianceSummary.pct, selectedFy],
      ]
    );
  };

  const quickInsightsList: Array<{
    key: QuickInsightKey;
    label: string;
    meta: string;
  }> = [
    {
      key: 'clients_awaiting_docs',
      label: 'Clients awaiting documents',
      meta: `${clientsAwaitingDocs.length} client${clientsAwaitingDocs.length === 1 ? '' : 's'}`,
    },
    {
      key: 'upcoming_compliance',
      label: 'Upcoming compliance deadlines',
      meta: `${upcomingCompliance.length} filing${upcomingCompliance.length === 1 ? '' : 's'}`,
    },
    {
      key: 'pending_approvals',
      label: 'Pending team approvals',
      meta: `${pendingTeamApprovals.length} task${pendingTeamApprovals.length === 1 ? '' : 's'}`,
    },
    {
      key: 'outstanding_fees',
      label: 'Outstanding fees',
      meta: formatCurrencyINR(totalOutstandingAmount),
    },
    {
      key: 'tasks_by_employee',
      label: 'Tasks assigned to each employee',
      meta: `${employeeTaskSummary.length} staff`,
    },
    {
      key: 'recent_uploads',
      label: 'Recently uploaded documents',
      meta: `${recentUploads.length} file${recentUploads.length === 1 ? '' : 's'}`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Main Reference Hero Card: CA Firm Overview */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-xl font-semibold text-slate-900 tracking-tight">
            CA Firm Overview
          </h1>
          <div className="flex items-center gap-2.5">
            <select
              aria-label="Filter dashboard by financial year"
              value={selectedFy}
              onChange={(e) => setSelectedFy(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 cursor-pointer"
            >
              <option value="ALL">All Financial Years</option>
              {FINANCIAL_YEARS.map((fy) => (
                <option key={fy} value={fy}>
                  FY {fy}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleExportPracticeReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {/* 2x2 Prominent Metric Grid matching reference layout */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-8 gap-x-12 mt-7 mb-9">
          <button
            type="button"
            onClick={() => onNavigate('clients')}
            className="text-left group cursor-pointer focus:outline-none"
          >
            <div className="font-display text-3xl sm:text-4xl font-semibold tabular-nums text-slate-950 group-hover:text-teal-800 transition-colors">
              {totalClientsCount}
            </div>
            <div className="text-sm text-slate-500 mt-1.5">Total clients</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="text-left group cursor-pointer focus:outline-none"
          >
            <div className="font-display text-3xl sm:text-4xl font-semibold tabular-nums text-emerald-700 group-hover:text-emerald-800 transition-colors">
              {documentsCompletedCount}
            </div>
            <div className="text-sm text-slate-500 mt-1.5">Documents completed</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="text-left group cursor-pointer focus:outline-none"
          >
            <div className="font-display text-3xl sm:text-4xl font-semibold tabular-nums text-amber-800 group-hover:text-amber-900 transition-colors">
              {pendingRequestsCount}
            </div>
            <div className="text-sm text-slate-500 mt-1.5">Pending requests</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('tasks')}
            className="text-left group cursor-pointer focus:outline-none"
          >
            <div className="font-display text-3xl sm:text-4xl font-semibold tabular-nums text-slate-950 group-hover:text-red-700 transition-colors">
              {overdueTasksList.length}
            </div>
            <div className="text-sm text-slate-500 mt-1.5">Overdue tasks</div>
          </button>
        </div>

        {/* Quick insights bulleted section inside CA Firm Overview card */}
        <div className="pt-2">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-3">
            Quick insights
          </h2>
          <ul className="space-y-1">
            {quickInsightsList.map((item) => {
              const isSelected = activeInsight === item.key;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => setActiveInsight(item.key)}
                    className={`w-full flex items-center justify-between gap-4 px-3 py-2 rounded-md text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-slate-100 text-slate-950 font-medium'
                        : 'text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-3 text-sm sm:text-[15px]">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          isSelected ? 'bg-teal-700' : 'bg-slate-900'
                        }`}
                      />
                      <span>{item.label}</span>
                    </span>
                    <span className="font-mono tabular-nums text-xs text-slate-500 shrink-0">
                      {item.meta}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* Interactive Drilldown Panel for Selected Quick Insight */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {activeInsight === 'clients_awaiting_docs' && (
          <>
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Clients Awaiting Documents
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('documents')}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer whitespace-nowrap"
              >
                Open Document Requests <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {clientsAwaitingDocs.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                All active document requests have been fulfilled and approved.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-6">Client</th>
                      <th className="py-2.5 px-4 text-right">Open Requests</th>
                      <th className="py-2.5 px-4 text-right">Missing Items</th>
                      <th className="py-2.5 px-6 text-right">Earliest Due Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {clientsAwaitingDocs.slice(0, 10).map((row) => {
                      const dLeft = row.earliestDue ? daysUntil(row.earliestDue) : 99;
                      return (
                        <tr key={row.clientId} className="hover:bg-slate-50/60">
                          <td className="py-3 px-6 font-medium text-slate-900">{row.clientName}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {row.openRequests}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-800 font-medium">
                            {row.missingItems}
                          </td>
                          <td className="py-3 px-6 text-right font-mono tabular-nums text-xs">
                            <span className={dLeft < 0 ? 'text-red-700 font-semibold' : 'text-slate-600'}>
                              {row.earliestDue ? formatDateShort(row.earliestDue) : '—'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {activeInsight === 'upcoming_compliance' && (
          <>
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-teal-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Upcoming Compliance Deadlines
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('compliance')}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer whitespace-nowrap"
              >
                Open Compliance Calendar <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {upcomingCompliance.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No pending compliance filings for the selected period.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-6">Filing &amp; Client</th>
                      <th className="py-2.5 px-4">Type · Period</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-6 text-right">Due Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {upcomingCompliance.slice(0, 10).map((item) => {
                      const d = daysUntil(item.dueDate);
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/60">
                          <td className="py-3 px-6">
                            <div className="font-medium text-slate-900">{item.title}</div>
                            <div className="text-xs text-slate-500">{item.clientName}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">
                            {item.complianceType}
                            {item.returnSubType ? ` · ${item.returnSubType}` : ''} · {item.period}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <span className={getStatusTextClass(item.status)}>
                              {formatStatusLabel(item.status)}
                            </span>
                          </td>
                          <td className="py-3 px-6 text-right font-mono tabular-nums text-xs">
                            <span className={d < 0 ? 'text-red-700 font-semibold' : d <= 5 ? 'text-amber-800 font-medium' : 'text-slate-700'}>
                              {formatDateShort(item.dueDate)}
                              {d < 0 ? ` (${Math.abs(d)}d overdue)` : ` (${d}d)`}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {activeInsight === 'pending_approvals' && (
          <>
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-teal-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Pending Team Approvals
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer whitespace-nowrap"
              >
                Review in Tasks &amp; Team <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {pendingTeamApprovals.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No tasks currently waiting for manager sign-off.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-6">Task &amp; Client</th>
                      <th className="py-2.5 px-4">Assignees</th>
                      <th className="py-2.5 px-4">Priority</th>
                      <th className="py-2.5 px-6 text-right">Due Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pendingTeamApprovals.slice(0, 10).map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-6">
                          <div className="font-medium text-slate-900">{t.title}</div>
                          <div className="text-xs text-slate-500">
                            {t.clientName} · {t.category}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {t.assignees.map((a) => a.name).join(', ') || 'Unassigned'}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium capitalize text-slate-700">
                          {t.priority}
                        </td>
                        <td className="py-3 px-6 text-right font-mono tabular-nums text-xs text-slate-600">
                          {formatDateShort(t.dueDate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {activeInsight === 'outstanding_fees' && (
          <>
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ReceiptIndianRupee className="w-4 h-4 text-teal-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Outstanding Fees ({formatCurrencyINR(totalOutstandingAmount)})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('billing')}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer whitespace-nowrap"
              >
                Open Fees &amp; Collections <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {outstandingInvoices.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                All issued invoices are settled with zero outstanding balance.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-6">Invoice &amp; Client</th>
                      <th className="py-2.5 px-4">Due Date</th>
                      <th className="py-2.5 px-4 text-right">Billed</th>
                      <th className="py-2.5 px-6 text-right">Balance Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {outstandingInvoices.slice(0, 10).map((inv) => {
                      const d = daysUntil(inv.dueDate);
                      return (
                        <tr key={inv.id} className="hover:bg-slate-50/60">
                          <td className="py-3 px-6">
                            <div className="font-medium text-slate-900">
                              <span className="font-mono text-xs mr-2">{inv.invoiceNumber}</span>
                              {inv.clientName}
                            </div>
                            <div className="text-xs text-slate-500">{inv.serviceDescription}</div>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-xs">
                            <span className={d < 0 ? 'text-red-700 font-semibold' : 'text-slate-600'}>
                              {formatDateShort(inv.dueDate)}
                              {d < 0 ? ` (${Math.abs(d)}d overdue)` : ''}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                            {formatCurrencyINR(inv.totalAmount)}
                          </td>
                          <td className="py-3 px-6 text-right font-mono tabular-nums text-sm font-semibold text-amber-800">
                            {formatCurrencyINR(inv.balance)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {activeInsight === 'tasks_by_employee' && (
          <>
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Tasks Assigned to Each Employee
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer whitespace-nowrap"
              >
                Open Workload Dashboard <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {employeeTaskSummary.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No staff assignments recorded yet. Add team members under Tasks &amp; Team.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-6">Team Member</th>
                      <th className="py-2.5 px-4 text-right">Active Tasks</th>
                      <th className="py-2.5 px-4 text-right">Overdue</th>
                      <th className="py-2.5 px-4 text-right">Completed</th>
                      <th className="py-2.5 px-6 text-right">Logged Hours</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {employeeTaskSummary.map((emp) => (
                      <tr key={emp.email} className="hover:bg-slate-50/60">
                        <td className="py-3 px-6">
                          <div className="font-medium text-slate-900">{emp.name}</div>
                          <div className="text-xs text-slate-500">
                            {emp.role} · {emp.email}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                          {emp.inProgress}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          <span className={emp.overdue > 0 ? 'text-red-700 font-semibold' : 'text-slate-400'}>
                            {emp.overdue}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                          {emp.completed}
                        </td>
                        <td className="py-3 px-6 text-right font-mono tabular-nums text-xs text-slate-600">
                          {emp.loggedHours.toFixed(1)}h
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {activeInsight === 'recent_uploads' && (
          <>
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UploadCloud className="w-4 h-4 text-teal-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Recently Uploaded Documents
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('documents')}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer whitespace-nowrap"
              >
                Open Document Vault <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {recentUploads.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No documents uploaded for the selected period yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-6">Document &amp; Client</th>
                      <th className="py-2.5 px-4">Category · FY</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-6 text-right">Uploaded</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentUploads.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-6">
                          <div className="font-medium text-slate-900">{d.fileName}</div>
                          <div className="text-xs text-slate-500">
                            {d.clientName} · by {d.uploadedByName}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {d.category} · FY {d.financialYear} · v{d.version}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <span className={getStatusTextClass(d.status)}>
                            {formatStatusLabel(d.status)}
                          </span>
                        </td>
                        <td className="py-3 px-6 text-right font-mono tabular-nums text-xs text-slate-500">
                          {formatDateTimeShort(d.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      {/* Practice Reports Summary Row */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Fee Collections Report</span>
            <ReceiptIndianRupee className="w-4 h-4 text-slate-400" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-slate-950">
            {formatCurrencyINR(billingSummary.collected)}
          </div>
          <div className="text-xs text-slate-500">
            Collected of {formatCurrencyINR(billingSummary.netBilled)} net billed ·{' '}
            <span className="font-medium text-emerald-700">{billingSummary.rate}% collection rate</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('billing')}
            className="pt-1 inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
          >
            View Revenue &amp; Client Fee Reports <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Compliance Filing Rate</span>
            <CalendarClock className="w-4 h-4 text-slate-400" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-slate-950">
            {complianceSummary.pct}%
          </div>
          <div className="text-xs text-slate-500">
            {complianceSummary.filed} of {complianceSummary.total} filings completed ·{' '}
            <span className={complianceSummary.overdue > 0 ? 'text-red-700 font-medium' : 'text-slate-600'}>
              {complianceSummary.overdue} overdue
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('compliance')}
            className="pt-1 inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
          >
            Open Compliance Status Report <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Document Review Queue</span>
            <FileCheck2 className="w-4 h-4 text-slate-400" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-slate-950">
            {filteredDocs.filter((d) => d.status === 'pending').length}
          </div>
          <div className="text-xs text-slate-500">
            Awaiting CA verification · {filteredDocs.length} total files stored
          </div>
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="pt-1 inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
          >
            Open Document &amp; AI OCR Queue <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>
    </div>
  );
}
