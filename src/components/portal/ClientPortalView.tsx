import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Upload,
  Download,
  FileText,
  CalendarClock,
  Receipt,
  MessageSquare,
  Building2,
  Users,
  FolderArchive,
  Send,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Bell,
} from 'lucide-react';
import { UploadDocumentModal } from '../documents/UploadDocumentModal';
import { DocumentReviewDrawer } from '../documents/DocumentReviewDrawer';
import { downloadStoredFile, exportDocumentsAsZip } from '../../lib/api';
import { fetchQueryMessages } from '../../services/firestoreService';
import {
  FINANCIAL_YEARS,
  type AiDocumentAnalysis,
  type AppNotification,
  type Client,
  type ClientDocument,
  type ClientQuery,
  type ComplianceItem,
  type DocumentRequest,
  type Invoice,
  type PortalUser,
  type QueryCategory,
  type QueryMessage,
  type QueryPriority,
} from '../../types';
import { validateEmail, validateFullName } from '../../lib/validators';
import {
  daysUntil,
  formatCurrencyINR,
  formatDateShort,
  formatDateTimeShort,
  formatFileSize,
  formatStatusLabel,
  getStatusTextClass,
} from '../../lib/formatters';

interface ClientPortalViewProps {
  client: Client;
  availableClients?: Client[];
  onSwitchClient?: (client: Client) => void;
  isPreviewMode: boolean;
  onExitPreview?: () => void;
  documents: ClientDocument[];
  requests: DocumentRequest[];
  complianceItems: ComplianceItem[];
  invoices: Invoice[];
  queries: ClientQuery[];
  onUploadComplete: Parameters<typeof UploadDocumentModal>[0]['onComplete'];
  onSaveAiAnalysis: (doc: ClientDocument, analysis: AiDocumentAnalysis) => Promise<void>;
  onCreateQuery: (params: {
    client: Client;
    subject: string;
    category: QueryCategory;
    priority: QueryPriority;
    financialYear: string;
    initialMessage: string;
    actorRole: 'ca' | 'client';
  }) => Promise<void>;
  onSendQueryReply: (queryRecord: ClientQuery, body: string, role: 'ca' | 'client') => Promise<void>;
  onUpdatePortalUsers: (client: Client, users: PortalUser[], role: 'ca' | 'client') => Promise<void>;
  notifications?: AppNotification[];
  onMarkNotificationRead?: (notificationId: string) => Promise<void>;
}

type PortalTab = 'overview' | 'documents' | 'compliance' | 'invoices' | 'queries' | 'profile';

export function ClientPortalView({
  client,
  availableClients = [],
  onSwitchClient,
  isPreviewMode,
  onExitPreview,
  documents,
  requests,
  complianceItems,
  invoices,
  queries,
  onUploadComplete,
  onSaveAiAnalysis,
  onCreateQuery,
  onSendQueryReply,
  onUpdatePortalUsers,
  notifications = [],
  onMarkNotificationRead,
}: ClientPortalViewProps) {
  const [activeTab, setActiveTab] = useState<PortalTab>('overview');
  const [selectedFy, setSelectedFy] = useState<string>('2026-27');
  const [docDirectionFilter, setDocDirectionFilter] = useState<'all' | 'firm_report' | 'client_upload'>('all');

  // Upload & Inspector State
  const [showUpload, setShowUpload] = useState(false);
  const [uploadRequest, setUploadRequest] = useState<DocumentRequest | null>(null);
  const [uploadItemId, setUploadItemId] = useState('');
  const [replaceDoc, setReplaceDoc] = useState<ClientDocument | null>(null);
  const [inspectDoc, setInspectDoc] = useState<ClientDocument | null>(null);
  const [exportingZip, setExportingZip] = useState(false);

  // Query Composer & Thread State
  const [showNewQuery, setShowNewQuery] = useState(false);
  const [qSubject, setQSubject] = useState('');
  const [qCategory, setQCategory] = useState<QueryCategory>('GST');
  const [qPriority, setQPriority] = useState<QueryPriority>('normal');
  const [qMessage, setQMessage] = useState('');
  const [qError, setQError] = useState('');
  const [submittingQuery, setSubmittingQuery] = useState(false);

  const [selectedQueryId, setSelectedQueryId] = useState<string>('');
  const [threadMessages, setThreadMessages] = useState<QueryMessage[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  // Team Member Form (Multiple users for one business client)
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserRole, setNewUserRole] = useState<PortalUser['role']>('Accountant');
  const [teamUserError, setTeamUserError] = useState('');
  const [savingUsers, setSavingUsers] = useState(false);

  // Notifications
  const [showNotifPopover, setShowNotifPopover] = useState(false);

  const myNotifications = useMemo(
    () => notifications.filter((n) => n.recipientScope === 'client' && n.clientId === client.id),
    [notifications, client.id]
  );
  const unreadNotifCount = myNotifications.filter((n) => !n.isRead).length;

  // Scoped data for this client
  const myDocs = useMemo(() => documents.filter((d) => d.clientId === client.id), [documents, client.id]);
  const myFyDocs = useMemo(
    () =>
      myDocs.filter((d) => {
        if (selectedFy !== 'all' && d.financialYear !== selectedFy) return false;
        if (docDirectionFilter !== 'all' && d.direction !== docDirectionFilter) return false;
        return true;
      }),
    [myDocs, selectedFy, docDirectionFilter]
  );
  const myReports = useMemo(() => myDocs.filter((d) => d.direction === 'firm_report'), [myDocs]);
  const myRequests = useMemo(() => requests.filter((r) => r.clientId === client.id), [requests, client.id]);
  const myPendingRequests = useMemo(
    () => myRequests.filter((r) => r.status !== 'approved' && r.completenessScore < 100),
    [myRequests]
  );
  const myCompliance = useMemo(
    () => complianceItems.filter((c) => c.clientId === client.id && (selectedFy === 'all' || c.financialYear === selectedFy)),
    [complianceItems, client.id, selectedFy]
  );
  const upcomingDeadlines = useMemo(
    () => complianceItems.filter((c) => c.clientId === client.id && c.status !== 'filed').slice(0, 5),
    [complianceItems, client.id]
  );
  const myInvoices = useMemo(() => invoices.filter((i) => i.clientId === client.id), [invoices, client.id]);
  const myQueries = useMemo(() => queries.filter((q) => q.clientId === client.id), [queries, client.id]);

  const activeQuery = myQueries.find((q) => q.id === selectedQueryId) || myQueries[0] || null;
  const actorRole: 'ca' | 'client' = isPreviewMode ? 'ca' : 'client';

  useEffect(() => {
    if (!activeQuery) {
      setThreadMessages([]);
      return;
    }
    let mounted = true;
    fetchQueryMessages(activeQuery.id)
      .then((msgs) => {
        if (mounted) setThreadMessages(msgs);
      })
      .catch(console.error);
    return () => {
      mounted = false;
    };
  }, [activeQuery?.id, activeQuery?.messageCount]);

  const handleDownloadFyZip = async () => {
    const pool = selectedFy === 'all' ? myDocs : myDocs.filter((d) => d.financialYear === selectedFy);
    if (pool.length === 0) return;
    setExportingZip(true);
    try {
      await exportDocumentsAsZip(
        `${client.clientCode}_FY_${selectedFy}_Documents.zip`,
        pool.map((d) => ({
          storagePath: d.storagePath,
          folderPath: `${d.financialYear}/${d.category}`,
          fileName: d.fileName,
        }))
      );
    } finally {
      setExportingZip(false);
    }
  };

  const handleRaiseQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    setQError('');
    if (qSubject.trim().length < 4) {
      setQError('Query subject must be at least 4 characters.');
      return;
    }
    if (qMessage.trim().length < 10) {
      setQError('Please provide at least 10 characters describing your query.');
      return;
    }
    setSubmittingQuery(true);
    try {
      await onCreateQuery({
        client,
        subject: qSubject.trim(),
        category: qCategory,
        priority: qPriority,
        financialYear: selectedFy === 'all' ? '2026-27' : selectedFy,
        initialMessage: qMessage.trim(),
        actorRole,
      });
      setQSubject('');
      setQMessage('');
      setShowNewQuery(false);
    } finally {
      setSubmittingQuery(false);
    }
  };

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuery || !replyText.trim()) return;
    setSendingReply(true);
    try {
      await onSendQueryReply(activeQuery, replyText.trim(), actorRole);
      setReplyText('');
      const refreshed = await fetchQueryMessages(activeQuery.id);
      setThreadMessages(refreshed);
    } finally {
      setSendingReply(false);
    }
  };

  const handleAddTeamUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeamUserError('');
    const nameErr = validateFullName(newUserName);
    if (nameErr) {
      setTeamUserError(nameErr);
      return;
    }
    const emailErr = validateEmail(newUserEmail);
    if (emailErr) {
      setTeamUserError(emailErr);
      return;
    }
    const emailClean = newUserEmail.trim().toLowerCase();
    if (client.portalUsers.some((u) => u.email.toLowerCase() === emailClean)) {
      setTeamUserError('This email is already an authorized portal user.');
      return;
    }
    setSavingUsers(true);
    try {
      const nextUsers: PortalUser[] = [
        ...client.portalUsers,
        { name: newUserName.trim(), email: emailClean, role: newUserRole, active: true },
      ];
      await onUpdatePortalUsers(client, nextUsers, actorRole);
      setNewUserName('');
      setNewUserEmail('');
    } finally {
      setSavingUsers(false);
    }
  };

  const handleRemoveTeamUser = async (emailToRemove: string) => {
    if (emailToRemove.toLowerCase() === client.primaryEmail.toLowerCase()) return;
    setSavingUsers(true);
    try {
      const nextUsers = client.portalUsers.filter((u) => u.email.toLowerCase() !== emailToRemove.toLowerCase());
      await onUpdatePortalUsers(client, nextUsers, actorRole);
    } finally {
      setSavingUsers(false);
    }
  };

  const unpaidBalance = myInvoices.reduce((sum, i) => sum + Math.max(0, i.totalAmount - i.paidAmount), 0);

  const navItems: Array<{ id: PortalTab; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', shortLabel: 'Home', icon: Building2 },
    { id: 'documents', label: 'Documents & Reports', shortLabel: 'Docs', icon: FileText },
    { id: 'compliance', label: 'Compliance & Due Dates', shortLabel: 'Due Dates', icon: CalendarClock },
    { id: 'invoices', label: 'Invoices & Payments', shortLabel: 'Billing', icon: Receipt },
    { id: 'queries', label: 'Queries & Messages', shortLabel: 'Queries', icon: MessageSquare },
    { id: 'profile', label: 'Profile & Team', shortLabel: 'Profile', icon: Users },
  ];

  return (
    <div className="min-h-screen bg-slate-50 pb-20 md:pb-10">
      {/* Compact Sticky Header (strictly <= 15% mobile viewport height) */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {isPreviewMode && onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Firm
              </button>
            )}
            <span className="font-display text-base font-bold text-slate-900 whitespace-nowrap shrink-0">
              LedgerAxis
            </span>
            <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
            {availableClients.length > 1 && onSwitchClient ? (
              <select
                value={client.id}
                onChange={(e) => {
                  const found = availableClients.find((c) => c.id === e.target.value);
                  if (found) onSwitchClient(found);
                }}
                className="text-sm font-medium text-slate-800 bg-transparent border border-slate-200 rounded px-2 py-1 truncate max-w-[200px]"
              >
                {availableClients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            ) : (
              <span className="hidden sm:inline text-sm font-medium text-slate-700 truncate max-w-[240px]">
                {client.name}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              value={selectedFy}
              onChange={(e) => setSelectedFy(e.target.value)}
              aria-label="Select Financial Year"
              className="px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white text-slate-800"
            >
              <option value="all">All FYs</option>
              {FINANCIAL_YEARS.map((fy) => (
                <option key={fy} value={fy}>FY {fy}</option>
              ))}
            </select>
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifPopover((v) => !v)}
                aria-label="In-app notifications"
                className="relative p-1.5 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md bg-white cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-teal-700 text-white text-[10px] font-mono flex items-center justify-center">
                    {unreadNotifCount}
                  </span>
                )}
              </button>
              {showNotifPopover && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-lg shadow-lg z-40 overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-800">
                    <span>Notifications ({unreadNotifCount} unread)</span>
                    <button
                      type="button"
                      onClick={() => setShowNotifPopover(false)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {myNotifications.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500 text-center">No notifications yet.</p>
                    ) : (
                      myNotifications.slice(0, 15).map((n) => (
                        <div
                          key={n.id}
                          onClick={() => {
                            if (!n.isRead && onMarkNotificationRead) {
                              onMarkNotificationRead(n.id);
                            }
                          }}
                          className={`p-3 text-xs cursor-pointer ${n.isRead ? 'bg-white' : 'bg-teal-50/40'}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">{n.title}</span>
                            {!n.isRead && <span className="w-2 h-2 rounded-full bg-teal-600 shrink-0" />}
                          </div>
                          <p className="text-slate-600 mt-0.5 leading-relaxed">{n.body}</p>
                          <p className="text-[11px] text-slate-400 mt-1 font-mono">
                            {formatDateTimeShort(n.createdAt)}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setUploadRequest(null);
                setUploadItemId('');
                setReplaceDoc(null);
                setShowUpload(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Upload Document</span>
              <span className="sm:hidden">Upload</span>
            </button>
          </div>
        </div>

        {/* Desktop Sub-Nav */}
        <div className="hidden md:block border-t border-slate-100 bg-white">
          <div className="max-w-6xl mx-auto px-6 flex items-center gap-6 overflow-x-auto">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === item.id
                    ? 'border-teal-700 text-teal-800'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Mobile Client Title */}
        <div className="sm:hidden">
          <p className="text-xs text-slate-500">
            {client.entityType} · PAN <span className="font-mono">{client.pan || '—'}</span>
          </p>
          <h1 className="font-display text-xl font-semibold text-slate-900 mt-0.5">{client.name}</h1>
        </div>

        {/* TAB: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* Summary Metrics */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <button
                type="button"
                onClick={() => setActiveTab('documents')}
                className="text-left bg-white border border-slate-200 rounded-lg p-4 hover:border-slate-300 transition-colors cursor-pointer"
              >
                <p className="text-xs text-slate-500">Pending Doc Requests</p>
                <p className={`font-mono tabular-nums text-2xl font-semibold mt-1 ${myPendingRequests.length > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {myPendingRequests.length}
                </p>
                <p className="text-xs text-slate-500 mt-1">{myReports.length} CA reports ready</p>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('compliance')}
                className="text-left bg-white border border-slate-200 rounded-lg p-4 hover:border-slate-300 transition-colors cursor-pointer"
              >
                <p className="text-xs text-slate-500">Upcoming Due Dates</p>
                <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
                  {upcomingDeadlines.length}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {upcomingDeadlines[0] ? `Next: ${formatDateShort(upcomingDeadlines[0].dueDate)}` : 'All filings current'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('invoices')}
                className="text-left bg-white border border-slate-200 rounded-lg p-4 hover:border-slate-300 transition-colors cursor-pointer"
              >
                <p className="text-xs text-slate-500">Balance Due</p>
                <p className={`font-mono tabular-nums text-2xl font-semibold mt-1 ${unpaidBalance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {formatCurrencyINR(unpaidBalance)}
                </p>
                <p className="text-xs text-slate-500 mt-1">{myInvoices.length} total invoices</p>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('queries')}
                className="text-left bg-white border border-slate-200 rounded-lg p-4 hover:border-slate-300 transition-colors cursor-pointer"
              >
                <p className="text-xs text-slate-500">Open Queries</p>
                <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
                  {myQueries.filter((q) => q.status !== 'resolved').length}
                </p>
                <p className="text-xs text-slate-500 mt-1">Assigned: {client.responsibleCaName}</p>
              </button>
            </div>

            {/* Pending Document Checklists */}
            <section className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="flex items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Pending Document Requests</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tap any required item to upload PDFs, photos, Excel, or Word files directly from your phone or computer.
                  </p>
                </div>
              </div>

              {myRequests.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">No active document requests from your CA team.</p>
              ) : (
                <div className="space-y-4">
                  {myRequests.map((req) => (
                    <div key={req.id} className="border-t border-slate-100 pt-4 first:border-t-0 first:pt-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">{req.title}</h3>
                          <p className="text-xs text-slate-500">
                            {req.category} · FY {req.financialYear} · {req.month} · Due{' '}
                            <span className="font-mono">{formatDateShort(req.dueDate)}</span>
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-xs font-medium text-teal-800">
                          {req.completenessScore}% Complete
                        </span>
                      </div>

                      <div className="divide-y divide-slate-100">
                        {req.requiredItems.map((item) => (
                          <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm text-slate-800">{item.title}</p>
                              <p className="text-xs text-slate-500">
                                {item.docType} ·{' '}
                                <span className={getStatusTextClass(item.status)}>
                                  {formatStatusLabel(item.status)}
                                </span>
                                {item.reviewerNote ? ` — ${item.reviewerNote}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setUploadRequest(req);
                                setUploadItemId(item.id);
                                setReplaceDoc(null);
                                setShowUpload(true);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Upload className="w-3.5 h-3.5" />
                              {item.status === 'missing' || item.status === 'rejected' ? 'Upload' : 'Add File'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Two-Column Split: Upcoming Due Dates & Latest CA Reports */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <section className="bg-white border border-slate-200 rounded-lg p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-base font-semibold text-slate-900">Upcoming Due Dates</h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('compliance')}
                    className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                  >
                    View all
                  </button>
                </div>
                {upcomingDeadlines.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">All scheduled returns have been filed.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {upcomingDeadlines.map((c) => {
                      const d = daysUntil(c.dueDate);
                      return (
                        <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-medium text-slate-900">{c.title}</p>
                            <p className="text-xs text-slate-500">
                              {c.complianceType} · {c.period} ·{' '}
                              <span className={getStatusTextClass(c.status)}>{formatStatusLabel(c.status)}</span>
                            </p>
                          </div>
                          <div className="text-right font-mono tabular-nums text-xs shrink-0">
                            <div className="text-slate-900">{formatDateShort(c.dueDate)}</div>
                            <div className={d < 0 ? 'text-red-700' : d <= 5 ? 'text-amber-700' : 'text-slate-500'}>
                              {d < 0 ? `${Math.abs(d)}d overdue` : `In ${d}d`}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="bg-white border border-slate-200 rounded-lg p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-base font-semibold text-slate-900">Reports & Shared Files</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setDocDirectionFilter('firm_report');
                      setActiveTab('documents');
                    }}
                    className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                  >
                    All reports
                  </button>
                </div>
                {myReports.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">
                    Filed returns and CA-generated reports will appear here for download.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {myReports.slice(0, 5).map((docItem) => (
                      <div key={docItem.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">{docItem.fileName}</p>
                          <p className="text-xs text-slate-500">
                            {docItem.documentType} · FY {docItem.financialYear} · {formatFileSize(docItem.fileSize)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => downloadStoredFile(docItem.storagePath, docItem.fileName)}
                          className="inline-flex items-center gap-1 px-3 py-2 min-h-[40px] text-xs font-medium text-slate-800 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* TAB: DOCUMENTS & PREVIOUS FY ARCHIVE */}
        {activeTab === 'documents' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
                {[
                  { id: 'all', label: `All Files (${myDocs.length})` },
                  { id: 'firm_report', label: `CA Reports (${myReports.length})` },
                  { id: 'client_upload', label: `My Uploads (${myDocs.length - myReports.length})` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDocDirectionFilter(opt.id as typeof docDirectionFilter)}
                    className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap shrink-0 ${
                      docDirectionFilter === opt.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={myFyDocs.length === 0 || exportingZip}
                onClick={handleDownloadFyZip}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              >
                <FolderArchive className="w-3.5 h-3.5" />
                {exportingZip ? 'Preparing ZIP...' : `Download FY ${selectedFy} ZIP`}
              </button>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
              {myFyDocs.length === 0 ? (
                <div className="py-12 px-4 text-center">
                  <p className="text-sm font-medium text-slate-900">No documents found for FY {selectedFy}</p>
                  <p className="text-xs text-slate-500 mt-1">Switch the Financial Year selector above to view earlier years or upload a new file.</p>
                </div>
              ) : (
                myFyDocs.map((d) => {
                  const hasWarning = Boolean(
                    d.aiAnalysis && (d.aiAnalysis.mismatchDetected || d.aiAnalysis.isBlurred || d.aiAnalysis.missingPagesSuspected)
                  );
                  return (
                    <div
                      key={d.id}
                      onClick={() => setInspectDoc(d)}
                      className="p-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 break-all">{d.fileName}</p>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>{d.documentType}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">FY {d.financialYear}</span>
                          <span aria-hidden="true">·</span>
                          <span>{d.month}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">v{d.version}</span>
                          <span aria-hidden="true">·</span>
                          <span className={getStatusTextClass(d.status)}>{formatStatusLabel(d.status)}</span>
                          {hasWarning && (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                              <AlertTriangle className="w-3 h-3" />
                              Review quality note
                            </span>
                          )}
                        </div>
                        {d.reviewerNote && (
                          <p className="text-xs text-slate-600 mt-1">CA Note: {d.reviewerNote}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => downloadStoredFile(d.storagePath, d.fileName)}
                          className="inline-flex items-center gap-1 px-3 py-2 min-h-[40px] text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB: COMPLIANCE STATUS */}
        {activeTab === 'compliance' && (
          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            {myCompliance.length === 0 ? (
              <p className="text-sm text-slate-500 py-12 text-center">No compliance filings listed for FY {selectedFy}.</p>
            ) : (
              myCompliance.map((c) => (
                <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{c.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {c.complianceType} · FY {c.financialYear} · {c.period} · Assigned: {c.assignedTo}
                    </p>
                    {c.acknowledgementNo && (
                      <p className="text-xs font-mono text-emerald-700 mt-1">
                        Acknowledgement / ARN: {c.acknowledgementNo} (Filed {formatDateShort(c.filedDate)})
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <div className={`text-xs ${getStatusTextClass(c.status)}`}>{formatStatusLabel(c.status)}</div>
                    <div className="font-mono tabular-nums text-xs text-slate-500 mt-0.5">
                      Due {formatDateShort(c.dueDate)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB: INVOICES & PAYMENT STATUS */}
        {activeTab === 'invoices' && (
          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            {myInvoices.length === 0 ? (
              <p className="text-sm text-slate-500 py-12 text-center">No invoices issued yet.</p>
            ) : (
              myInvoices.map((inv) => (
                <div key={inv.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-900">{inv.invoiceNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>FY {inv.financialYear}</span>
                      <span aria-hidden="true">·</span>
                      <span>Issued {formatDateShort(inv.issueDate)}</span>
                    </div>
                    <p className="text-sm text-slate-800 mt-1">{inv.serviceDescription}</p>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono">
                      Fee {formatCurrencyINR(inv.subtotal)} + GST {formatCurrencyINR(inv.gstAmount)} · Due {formatDateShort(inv.dueDate)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono tabular-nums text-base font-semibold text-slate-900">
                      {formatCurrencyINR(inv.totalAmount)}
                    </p>
                    <p className={`text-xs mt-0.5 ${getStatusTextClass(inv.status)}`}>
                      {formatStatusLabel(inv.status)}
                      {inv.paidDate ? ` (${formatDateShort(inv.paidDate)})` : ''}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB: QUERIES & COMMUNICATION HISTORY */}
        {activeTab === 'queries' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Queries & Communication History</h2>
              <button
                type="button"
                onClick={() => setShowNewQuery((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Raise New Query
              </button>
            </div>

            {showNewQuery && (
              <form onSubmit={handleRaiseQuery} noValidate className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                {qError && (
                  <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                    {qError}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    required
                    maxLength={200}
                    value={qSubject}
                    onChange={(e) => {
                      setQSubject(e.target.value);
                      if (qError) setQError('');
                    }}
                    placeholder="Query subject (e.g. GSTR-2B credit clarification)"
                    className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select value={qCategory} onChange={(e) => setQCategory(e.target.value as QueryCategory)} className="px-2 py-2 text-xs border border-slate-300 rounded-md bg-white">
                      {(['GST', 'ITR', 'TDS', 'Audit', 'ROC', 'Billing', 'General'] as QueryCategory[]).map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <select value={qPriority} onChange={(e) => setQPriority(e.target.value as QueryPriority)} className="px-2 py-2 text-xs border border-slate-300 rounded-md bg-white">
                      <option value="low">Low</option>
                      <option value="normal">Normal</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                </div>
                <textarea
                  rows={3}
                  required
                  maxLength={3000}
                  value={qMessage}
                  onChange={(e) => {
                    setQMessage(e.target.value);
                    if (qError) setQError('');
                  }}
                  placeholder="Describe your question for the CA team (at least 10 characters)..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setShowNewQuery(false)} className="px-3.5 py-1.5 text-xs border border-slate-300 rounded-md cursor-pointer">Cancel</button>
                  <button type="submit" disabled={submittingQuery} className="px-4 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">
                    {submittingQuery ? 'Sending...' : 'Submit Query'}
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                {myQueries.length === 0 ? (
                  <p className="text-xs text-slate-500 p-6 text-center">No queries raised yet.</p>
                ) : (
                  myQueries.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setSelectedQueryId(q.id)}
                      className={`w-full text-left p-3.5 cursor-pointer ${
                        activeQuery?.id === q.id ? 'bg-teal-50/50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-500 mb-0.5">
                        <span>{q.category} · FY {q.financialYear}</span>
                        <span className={getStatusTextClass(q.status)}>{formatStatusLabel(q.status)}</span>
                      </div>
                      <p className="text-sm font-medium text-slate-900 line-clamp-1">{q.subject}</p>
                      <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">{q.lastMessagePreview}</p>
                    </button>
                  ))
                )}
              </div>

              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg flex flex-col min-h-[380px]">
                {!activeQuery ? (
                  <div className="flex-1 flex items-center justify-center p-6 text-xs text-slate-500">
                    Select a query thread or raise a new query to message your CA firm.
                  </div>
                ) : (
                  <>
                    <div className="px-4 py-3 border-b border-slate-200">
                      <h3 className="text-sm font-semibold text-slate-900">{activeQuery.subject}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Status: <span className={getStatusTextClass(activeQuery.status)}>{formatStatusLabel(activeQuery.status)}</span>
                      </p>
                    </div>
                    <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40 max-h-80">
                      {threadMessages.map((m) => (
                        <div
                          key={m.id}
                          className={`max-w-[85%] rounded-lg p-3 border text-sm ${
                            m.senderRole === 'client'
                              ? 'ml-auto bg-teal-700 text-white border-teal-700'
                              : 'bg-white text-slate-800 border-slate-200'
                          }`}
                        >
                          <div className={`text-[11px] mb-1 flex justify-between gap-3 ${m.senderRole === 'client' ? 'text-teal-100' : 'text-slate-500'}`}>
                            <span className="font-medium">{m.senderName}</span>
                            <span className="font-mono">{formatDateTimeShort(m.createdAt)}</span>
                          </div>
                          <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                        </div>
                      ))}
                    </div>
                    {activeQuery.status !== 'resolved' ? (
                      <form onSubmit={handleReplySubmit} className="p-3 border-t border-slate-200 flex gap-2">
                        <input
                          type="text"
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="Write a reply..."
                          className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md"
                        />
                        <button
                          type="submit"
                          disabled={sendingReply || !replyText.trim()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Send
                        </button>
                      </form>
                    ) : (
                      <div className="p-3 border-t border-slate-200 text-xs text-emerald-700 flex items-center gap-1.5 bg-emerald-50/40">
                        <CheckCircle2 className="w-4 h-4" />
                        This query has been marked resolved by your CA team.
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB: PROFILE & MULTIPLE BUSINESS USERS */}
        {activeTab === 'profile' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Entity & Registration Profile</h2>
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div className="col-span-2">
                  <dt className="text-xs text-slate-500">Legal Name</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{client.name}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Entity Type</dt>
                  <dd className="text-slate-800 mt-0.5">{client.entityType}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Category</dt>
                  <dd className="text-slate-800 mt-0.5">{client.category}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">PAN</dt>
                  <dd className="font-mono font-medium text-slate-900 mt-0.5">{client.pan || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">TAN</dt>
                  <dd className="font-mono text-slate-900 mt-0.5">{client.tan || '—'}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-slate-500">CIN / LLPIN</dt>
                  <dd className="font-mono text-slate-900 mt-0.5">{client.cin || '—'}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-slate-500">Relationship Manager / Responsible CA</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {client.responsibleCaName} ({client.responsibleCaEmail})
                  </dd>
                </div>
              </dl>

              {client.gstRegistrations.length > 0 && (
                <div className="pt-4 border-t border-slate-100">
                  <h3 className="text-xs font-semibold text-slate-500 mb-2">Registered GSTINs</h3>
                  <div className="space-y-2">
                    {client.gstRegistrations.map((g, i) => (
                      <div key={i} className="flex items-center justify-between text-xs">
                        <span className="font-mono font-medium text-slate-900">{g.gstin}</span>
                        <span className="text-slate-500">{g.state} · {g.frequency}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Authorized Business Users</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Add multiple finance managers, directors, or accountants to share access to {client.name}&apos;s portal.
                </p>
              </div>

              <div className="divide-y divide-slate-100">
                {client.portalUsers.map((pu, idx) => (
                  <div key={idx} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 truncate">{pu.name}</p>
                      <p className="text-xs text-slate-500 truncate">{pu.email} · {pu.role}</p>
                    </div>
                    {pu.email.toLowerCase() !== client.primaryEmail.toLowerCase() && (
                      <button
                        type="button"
                        disabled={savingUsers}
                        onClick={() => handleRemoveTeamUser(pu.email)}
                        aria-label="Remove portal user"
                        className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddTeamUser} noValidate className="pt-4 border-t border-slate-200 space-y-2.5">
                <p className="text-xs font-medium text-slate-700">Invite Team Member</p>
                {teamUserError && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                    {teamUserError}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    required
                    value={newUserName}
                    onChange={(e) => {
                      setNewUserName(e.target.value);
                      if (teamUserError) setTeamUserError('');
                    }}
                    placeholder="Full Name"
                    className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value as PortalUser['role'])}
                    className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="Accountant">Accountant</option>
                    <option value="Finance Manager">Finance Manager</option>
                    <option value="Director">Director</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <input
                    type="email"
                    required
                    value={newUserEmail}
                    onChange={(e) => {
                      setNewUserEmail(e.target.value);
                      if (teamUserError) setTeamUserError('');
                    }}
                    placeholder="team.member@company.com"
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  <button
                    type="submit"
                    disabled={savingUsers}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {savingUsers ? 'Adding...' : 'Add User'}
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (56px height, >= 44px touch targets) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-6 h-14">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                active ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Upload Modal */}
      {showUpload && (
        <UploadDocumentModal
          clients={[client]}
          requests={myRequests}
          existingDocuments={myDocs}
          lockedClient={client}
          preselectedRequest={uploadRequest}
          preselectedItemId={uploadItemId}
          replaceVersionDoc={replaceDoc}
          actorRole={actorRole}
          onClose={() => {
            setShowUpload(false);
            setReplaceDoc(null);
          }}
          onComplete={onUploadComplete}
        />
      )}

      {/* Document Inspector Drawer */}
      {inspectDoc && (
        <DocumentReviewDrawer
          docRecord={myDocs.find((d) => d.id === inspectDoc.id) || inspectDoc}
          client={client}
          allClientDocs={myDocs}
          isFirmStaff={false}
          onClose={() => setInspectDoc(null)}
          onReviewDecision={async () => {}}
          onRequestAdditionalDoc={async () => {}}
          onSaveAiAnalysis={onSaveAiAnalysis}
          onOpenVersionUpload={(docToReplace) => {
            setReplaceDoc(docToReplace);
            setShowUpload(true);
          }}
        />
      )}
    </div>
  );
}
