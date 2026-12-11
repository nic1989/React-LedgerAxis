import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  FileCheck2,
  CalendarClock,
  MessageSquare,
  ExternalLink,
  LogOut,
  Menu,
  X,
  Database,
  ArrowRight,
  Bell,
  CheckSquare,
  MailCheck,
  RefreshCw,
  Briefcase,
  Building2,
  ShieldCheck,
  ReceiptIndianRupee,
  FileSpreadsheet,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { LoginView } from './components/auth/LoginView';
import { ClientsView } from './components/clients/ClientsView';
import { DocumentsView } from './components/documents/DocumentsView';
import { ComplianceBillingView } from './components/practice/ComplianceBillingView';
import { QueriesView } from './components/practice/QueriesView';
import { ClientPortalView } from './components/portal/ClientPortalView';
import { TasksTeamView } from './components/tasks/TasksTeamView';
import { FirmOverviewDashboard } from './components/dashboard/FirmOverviewDashboard';
import { FeesBillingView } from './components/billing/FeesBillingView';
import { AdminSecurityView } from './components/admin/AdminSecurityView';
import { GstHubView } from './components/gst/GstHubView';
import {
  approveUserAsFirmStaff,
  createClient,
  createClientDocumentRecord,
  createClientQuery,
  createComplianceConfig,
  createComplianceItem,
  createCreditNote,
  createDocumentRequest,
  createFeeStructure,
  createGstExceptionFollowUp,
  createGstImportBatch,
  createGstImportTemplate,
  createGstItcAdjustment,
  createGstItcClarification,
  createGstMatchCorrection,
  createGstReconciliation,
  createInvoice,
  createNotification,
  createRequestTemplate,
  createStaffMember,
  createTask,
  declineFirmStaffRequest,
  deleteAdminAccessRecord,
  deleteComplianceConfig,
  deleteComplianceItem,
  deleteFeeStructure,
  deleteGstExceptionFollowUp,
  deleteGstImportBatch,
  deleteGstImportTemplate,
  deleteGstItcAdjustment,
  deleteGstItcClarification,
  deleteGstMatchCorrection,
  deleteGstReconciliation,
  deleteGst3bSnapshot,
  deleteInvoice,
  deleteRequestTemplate,
  deleteStaffMember,
  deleteTask,
  fetchAdminAccessRecords,
  fetchClients,
  fetchComplianceConfigs,
  fetchComplianceItems,
  createSupplierFollowUpCase,
  deleteSupplierFollowUpCase,
  fetchCreditNotes,
  fetchDocumentRequests,
  fetchDocuments,
  fetchFeeStructures,
  fetchFirmSettings,
  fetchGstExceptionFollowUps,
  fetchGstImportBatches,
  fetchGstImportTemplates,
  fetchGstItcAdjustments,
  fetchGstItcClarifications,
  fetchGstItcReviews,
  fetchGstMatchCorrections,
  fetchGstReconciliations,
  fetchGstReportProfile,
  fetchGst3bSnapshots,
  fetchInvoices,
  fetchLoginSessions,
  fetchNotifications,
  fetchQueries,
  fetchRegisteredUsers,
  fetchRequestTemplates,
  fetchSecurityAuditLogs,
  fetchStaffMembers,
  fetchSupplierFollowUpCases,
  fetchTasks,
  logSecurityAudit,
  markInvoicePaid,
  markNotificationRead,
  recordInvoicePayment,
  reviewDocument,
  revokeLoginSession,
  saveDocumentAiAnalysis,
  saveFirmSettings,
  saveGstReportProfile,
  sendInvoicePaymentReminder,
  sendQueryReply,
  updateClient,
  updateClientPortalUsers,
  updateComplianceConfig,
  updateComplianceStatus,
  updateDocumentAccessLevel,
  updateDocumentRequestProgress,
  updateFeeStructure,
  updateGstExceptionFollowUp,
  updateGstItcAdjustment,
  updateGstItcClarification,
  updateGstReconciliationStatus,
  updateQueryStatus,
  updateStaffMember,
  updateSupplierFollowUpCase,
  updateTask,
  uploadNewDocumentVersion,
  upsertAdminAccessRecord,
  upsertGst3bSnapshot,
  upsertGstItcReview,
} from './services/firestoreService';
import { seedExtendedPracticeModules, seedSamplePracticeData } from './services/seedService';
import {
  daysUntil,
  formatDateTimeShort,
  formatStatusLabel,
  generateSafeId,
} from './lib/formatters';
import type {
  AdminAccessRecord,
  AiDocumentAnalysis,
  AppNotification,
  Client,
  ClientDocument,
  ClientFeeStructure,
  ClientQuery,
  ComplianceConfig,
  ComplianceItem,
  ComplianceStatus,
  CreditNote,
  DocumentAccessLevel,
  DocumentPermissions,
  DocumentRequest,
  DocumentStatus,
  FirmAccessRole,
  FirmSettings,
  GstExceptionFollowUp,
  GstImportBatch,
  GstImportTemplate,
  GstItcAdjustment,
  GstItcClarification,
  GstItcReviewRecord,
  GstMatchCorrection,
  Gstr3bSnapshotRecord,
  GstReconciliationRun,
  GstReportBrandingProfile,
  GstSupplierFollowUpCase,
  Invoice,
  LoginSession,
  PracticeTask,
  QueryStatus,
  RequestCategory,
  RequestChecklistItem,
  RequestTemplate,
  SecurityAuditLog,
  StaffMember,
  StaffRole,
  TemplateChecklistItem,
  UserProfile,
} from './types';
import type { UploadDocumentModal } from './components/documents/UploadDocumentModal';

type PracticeNav =
  | 'dashboard'
  | 'clients'
  | 'gst'
  | 'documents'
  | 'compliance'
  | 'billing'
  | 'tasks'
  | 'queries'
  | 'admin';

function WorkspaceApp() {
  const {
    user,
    authReady,
    role,
    requestedRole,
    userProfile,
    adminAccessRecord,
    firmId,
    currentSessionId,
    isFirmStaff,
    isFirmAdmin,
    isBootstrapAdmin,
    signingIn,
    authError,
    authNotice,
    resendVerificationEmail,
    reloadUser,
    switchRequestedAccountType,
    logout,
  } = useAuth();
  const [nav, setNav] = useState<PracticeNav>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [clients, setClients] = useState<Client[]>([]);
  const [documents, setDocuments] = useState<ClientDocument[]>([]);
  const [requests, setRequests] = useState<DocumentRequest[]>([]);
  const [templates, setTemplates] = useState<RequestTemplate[]>([]);
  const [complianceItems, setComplianceItems] = useState<ComplianceItem[]>([]);
  const [complianceConfigs, setComplianceConfigs] = useState<ComplianceConfig[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [feeStructures, setFeeStructures] = useState<ClientFeeStructure[]>([]);
  const [creditNotes, setCreditNotes] = useState<CreditNote[]>([]);
  const [queries, setQueries] = useState<ClientQuery[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [tasks, setTasks] = useState<PracticeTask[]>([]);
  const [registeredUsers, setRegisteredUsers] = useState<UserProfile[]>([]);
  const [adminRecords, setAdminRecords] = useState<AdminAccessRecord[]>([]);
  const [firmSettings, setFirmSettings] = useState<FirmSettings | null>(null);
  const [auditLogs, setAuditLogs] = useState<SecurityAuditLog[]>([]);
  const [loginSessions, setLoginSessions] = useState<LoginSession[]>([]);
  const [gstBatches, setGstBatches] = useState<GstImportBatch[]>([]);
  const [gstTemplates, setGstTemplates] = useState<GstImportTemplate[]>([]);
  const [gstReconciliations, setGstReconciliations] = useState<GstReconciliationRun[]>([]);
  const [gstMatchCorrections, setGstMatchCorrections] = useState<GstMatchCorrection[]>([]);
  const [gstExceptionFollowUps, setGstExceptionFollowUps] = useState<GstExceptionFollowUp[]>([]);
  const [gstItcAdjustments, setGstItcAdjustments] = useState<GstItcAdjustment[]>([]);
  const [gstItcReviews, setGstItcReviews] = useState<GstItcReviewRecord[]>([]);
  const [gstItcClarifications, setGstItcClarifications] = useState<GstItcClarification[]>([]);
  const [gst3bSnapshots, setGst3bSnapshots] = useState<Gstr3bSnapshotRecord[]>([]);
  const [gstReportProfile, setGstReportProfile] = useState<GstReportBrandingProfile | null>(null);
  const [gstSupplierFollowUps, setGstSupplierFollowUps] = useState<GstSupplierFollowUpCase[]>([]);

  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [toast, setToast] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [showNotifPopover, setShowNotifPopover] = useState(false);

  // Client Self-Service Portal mode (for CA Preview OR logged-in client users)
  const [portalClientId, setPortalClientId] = useState<string | null>(null);

  const showToast = useCallback((text: string, type: 'info' | 'error' = 'info') => {
    setToast({ text, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const refreshAllData = useCallback(async () => {
    if (!user || !user.email || !user.emailVerified) return;
    setLoading(true);
    try {
      const email = user.email.toLowerCase();
      const [
        cli,
        docs,
        reqs,
        cmp,
        invs,
        qrys,
        tpls,
        notifs,
        cmpCfgs,
        staff,
        taskList,
        regUsers,
        fees,
        cNotes,
        admins,
        settings,
        audits,
        sessions,
        gBatches,
        gTemplates,
        gRecons,
        gCorrections,
        gFollowUps,
        gItcAdj,
        gItcRevs,
        gItcClars,
        g3bSnaps,
        gRepProfile,
        gSupFollowUps,
      ] = await Promise.all([
        fetchClients(isFirmStaff, email),
        fetchDocuments(isFirmStaff, email),
        fetchDocumentRequests(isFirmStaff, email),
        fetchComplianceItems(isFirmStaff, email),
        fetchInvoices(isFirmStaff, email),
        fetchQueries(isFirmStaff, email),
        isFirmStaff ? fetchRequestTemplates() : Promise.resolve([]),
        fetchNotifications(isFirmStaff, email),
        isFirmStaff ? fetchComplianceConfigs() : Promise.resolve([]),
        isFirmStaff ? fetchStaffMembers() : Promise.resolve([]),
        isFirmStaff ? fetchTasks() : Promise.resolve([]),
        isFirmStaff ? fetchRegisteredUsers().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchFeeStructures().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchCreditNotes().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchAdminAccessRecords().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchFirmSettings(firmId).catch(() => null) : Promise.resolve(null),
        isFirmStaff ? fetchSecurityAuditLogs(200).catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchLoginSessions(isFirmAdmin, user.uid).catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchGstImportBatches().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchGstImportTemplates().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchGstReconciliations().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchGstMatchCorrections().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchGstExceptionFollowUps().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchGstItcAdjustments().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchGstItcReviews().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchGstItcClarifications().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchGst3bSnapshots().catch(() => []) : Promise.resolve([]),
        isFirmStaff ? fetchGstReportProfile(firmId).catch(() => null) : Promise.resolve(null),
        isFirmStaff ? fetchSupplierFollowUpCases().catch(() => []) : Promise.resolve([]),
      ]);
      setClients(cli);
      setDocuments(docs);
      setRequests(reqs);
      setComplianceItems(cmp);
      setInvoices(invs);
      setQueries(qrys);
      setTemplates(tpls);
      setNotifications(notifs);
      setComplianceConfigs(cmpCfgs);
      setStaffMembers(staff);
      setTasks(taskList);
      setRegisteredUsers(regUsers);
      setFeeStructures(fees);
      setCreditNotes(cNotes);
      setAdminRecords(admins);
      setFirmSettings(settings);
      setAuditLogs(audits);
      setLoginSessions(sessions);
      setGstBatches(gBatches);
      setGstTemplates(gTemplates);
      setGstReconciliations(gRecons);
      setGstMatchCorrections(gCorrections);
      setGstExceptionFollowUps(gFollowUps);
      setGstItcAdjustments(gItcAdj);
      setGstItcReviews(gItcRevs);
      setGstItcClarifications(gItcClars);
      setGst3bSnapshots(g3bSnaps);
      setGstReportProfile(gRepProfile);
      setGstSupplierFollowUps(gSupFollowUps);

      // Check URL ?portal=<token> to auto-open matching client portal
      const params = new URLSearchParams(window.location.search);
      const tokenParam = params.get('portal');
      if (tokenParam) {
        const matched = cli.find((c) => c.portalAccessToken === tokenParam);
        if (matched) setPortalClientId(matched.id);
      } else if (!isFirmStaff && cli.length > 0) {
        setPortalClientId((prev) => prev || cli[0].id);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load workspace data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, isFirmStaff, isFirmAdmin, firmId, showToast]);

  useEffect(() => {
    if (authReady && user && user.emailVerified) {
      refreshAllData();
    }
  }, [authReady, user, refreshAllData]);

  // Handlers
  const handleSeedSampleData = async () => {
    if (!user?.email) return;
    setSeeding(true);
    try {
      await seedSamplePracticeData(user.email.toLowerCase());
      await refreshAllData();
      showToast('Sample CA practice data loaded with templates, due-date rules, team & tasks.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to seed sample data.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleSeedExtendedModules = async () => {
    if (!user?.email) return;
    setSeeding(true);
    try {
      await seedExtendedPracticeModules(user.email.toLowerCase(), clients);
      await refreshAllData();
      showToast('Loaded multilingual templates, official due-date rules, holidays, staff & tasks.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load defaults.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleCreateClient = async (
    payload: Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'portalAccessToken' | 'portalUserEmails'>
  ) => {
    await createClient(payload);
    await refreshAllData();
    showToast(`Added client "${payload.name}".`);
  };

  const handleUpdateClient = async (
    clientId: string,
    payload: Partial<Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>>
  ) => {
    await updateClient(clientId, payload);
    await refreshAllData();
    showToast('Client profile updated.');
  };

  const handleCreateRequests = async (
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
  ) => {
    for (const target of targets) {
      await createDocumentRequest({
        client: target,
        ...config,
      });
    }
    await refreshAllData();
    showToast(`Sent document request to ${targets.length} client${targets.length === 1 ? '' : 's'}.`);
  };

  const handleCreateTemplate = async (payload: {
    name: string;
    category: RequestCategory;
    description: string;
    isSystem: boolean;
    items: TemplateChecklistItem[];
  }) => {
    await createRequestTemplate(payload);
    await refreshAllData();
    showToast(`Saved custom template "${payload.name}".`);
  };

  const handleDeleteTemplate = async (templateId: string) => {
    await deleteRequestTemplate(templateId);
    await refreshAllData();
    showToast('Custom template deleted.');
  };

  const handleUploadComplete: Parameters<typeof UploadDocumentModal>[0]['onComplete'] = async ({
    client,
    request,
    requestItemId,
    replaceDoc,
    direction,
    category,
    documentType,
    financialYear,
    month,
    uploadedFiles,
  }) => {
    const actorRole: 'ca' | 'client' = isFirmStaff && !portalClientId ? 'ca' : 'client';

    if (replaceDoc && uploadedFiles[0]) {
      const f = uploadedFiles[0];
      await uploadNewDocumentVersion(
        replaceDoc,
        {
          fileName: f.fileName,
          originalName: f.originalName,
          mimeType: f.mimeType,
          fileSize: f.fileSize,
          storagePath: f.storagePath,
          sha256: f.sha256,
          aiAnalysis: f.aiAnalysis,
        },
        actorRole
      );
      await refreshAllData();
      showToast(`Uploaded v${replaceDoc.version + 1} for ${replaceDoc.fileName}.`);
      return;
    }

    let lastDocId = '';
    for (const f of uploadedFiles) {
      const resolvedCat =
        f.aiAnalysis?.status === 'completed' && f.aiAnalysis.suggestedCategory && direction !== 'firm_report'
          ? f.aiAnalysis.suggestedCategory
          : category;
      const resolvedType =
        f.aiAnalysis?.status === 'completed' && f.aiAnalysis.detectedType
          ? f.aiAnalysis.detectedType
          : documentType;

      lastDocId = await createClientDocumentRecord({
        client,
        requestId: request?.id || '',
        requestItemId: requestItemId || '',
        fileName: f.fileName,
        originalName: f.originalName,
        mimeType: f.mimeType,
        fileSize: f.fileSize,
        storagePath: f.storagePath,
        sha256: f.sha256,
        category: resolvedCat,
        documentType: resolvedType,
        direction,
        financialYear,
        month,
        aiAnalysis: f.aiAnalysis,
        actorRole,
      });
    }

    // Update linked checklist item status if uploaded against a request
    if (request && requestItemId && lastDocId) {
      const updatedItems = request.requiredItems.map((it) =>
        it.id === requestItemId
          ? { ...it, status: 'uploaded' as const, latestDocumentId: lastDocId }
          : it
      );
      const allUploaded = updatedItems.every((it) => !it.required || it.status === 'uploaded' || it.status === 'approved');
      await updateDocumentRequestProgress(
        request,
        updatedItems,
        allUploaded ? 'submitted' : 'partial'
      );
    }

    await refreshAllData();
    showToast(`Uploaded ${uploadedFiles.length} document${uploadedFiles.length === 1 ? '' : 's'}.`);
  };

  const handleReviewDecision = async (docItem: ClientDocument, status: DocumentStatus, note: string) => {
    await reviewDocument(docItem, status, note);
    // Sync linked request item if present
    if (docItem.requestId && docItem.requestItemId) {
      const parentReq = requests.find((r) => r.id === docItem.requestId);
      if (parentReq) {
        const nextItems = parentReq.requiredItems.map((it) =>
          it.id === docItem.requestItemId
            ? {
                ...it,
                status:
                  status === 'approved'
                    ? ('approved' as const)
                    : status === 'rejected'
                      ? ('rejected' as const)
                      : ('additional_requested' as const),
                reviewerNote: note,
              }
            : it
        );
        const allApproved = nextItems.every((i) => !i.required || i.status === 'approved');
        await updateDocumentRequestProgress(
          parentReq,
          nextItems,
          allApproved ? 'approved' : status === 'rejected' ? 'rejected' : 'in_review'
        );
      }
    }
    if (status === 'rejected' || status === 'additional_requested') {
      const matchedClient = clients.find((c) => c.id === docItem.clientId);
      if (matchedClient) {
        await createNotification({
          recipientScope: 'client',
          client: matchedClient,
          category: 'document',
          severity: 'warning',
          title: `Re-upload Required: ${docItem.fileName}`,
          body: note || 'Your uploaded document needs a clearer scan or correction in your portal.',
        });
      }
    }
    await refreshAllData();
    showToast(`Document marked as ${formatStatusLabel(status)}.`);
  };

  const handleRequestAdditionalDoc = async (docItem: ClientDocument, itemTitle: string) => {
    const parentReq = requests.find((r) => r.id === docItem.requestId);
    if (parentReq) {
      const nextItems: RequestChecklistItem[] = [
        ...parentReq.requiredItems,
        {
          id: generateSafeId('itm'),
          title: itemTitle,
          docType: 'Additional Supporting Document',
          required: true,
          status: 'missing',
          latestDocumentId: '',
          reviewerNote: `Requested in follow-up to ${docItem.fileName}`,
        },
      ];
      await updateDocumentRequestProgress(parentReq, nextItems, 'partial');
    } else {
      const targetClient = clients.find((c) => c.id === docItem.clientId);
      if (targetClient) {
        const due = new Date();
        due.setDate(due.getDate() + 5);
        await createDocumentRequest({
          client: targetClient,
          title: `Additional Document Request — ${docItem.fileName}`,
          category: 'Custom',
          templateId: '',
          financialYear: docItem.financialYear,
          month: docItem.month,
          dueDate: due.toISOString().slice(0, 10),
          instructions: `Additional supporting file required alongside ${docItem.fileName}.`,
          requiredItems: [
            {
              id: generateSafeId('itm'),
              title: itemTitle,
              docType: 'Additional Document',
              required: true,
              status: 'missing',
              latestDocumentId: '',
              reviewerNote: '',
            },
          ],
        });
      }
    }
    await refreshAllData();
    showToast(`Requested additional document "${itemTitle}".`);
  };

  const handleSaveAiAnalysis = async (docItem: ClientDocument, analysis: AiDocumentAnalysis) => {
    await saveDocumentAiAnalysis(docItem, analysis);
    await refreshAllData();
    showToast('AI OCR & document verification completed.');
  };

  // A9: Enforce client-specific and document-level access permissions for restricted firm staff
  const hasClientRestriction =
    isFirmStaff &&
    !isFirmAdmin &&
    Boolean(adminAccessRecord?.allowedClientIds && adminAccessRecord.allowedClientIds.length > 0);

  const allowedClientIdSet = useMemo(
    () => new Set(adminAccessRecord?.allowedClientIds || []),
    [adminAccessRecord?.allowedClientIds]
  );

  const scopedClients = useMemo(
    () => (hasClientRestriction ? clients.filter((c) => allowedClientIdSet.has(c.id)) : clients),
    [clients, hasClientRestriction, allowedClientIdSet]
  );

  const scopedDocuments = useMemo(() => {
    const canViewSensitive = Boolean(adminAccessRecord?.documentPermissions?.canViewSensitive);
    return documents.filter((d) => {
      if (hasClientRestriction && !allowedClientIdSet.has(d.clientId)) return false;
      const lvl = d.accessLevel || 'all_staff';
      if (lvl === 'owner_only') return isFirmAdmin || canViewSensitive;
      if (lvl === 'managers_only') return isFirmAdmin || role === 'manager' || canViewSensitive;
      return true;
    });
  }, [
    documents,
    hasClientRestriction,
    allowedClientIdSet,
    isFirmAdmin,
    role,
    adminAccessRecord?.documentPermissions?.canViewSensitive,
  ]);

  const scopedRequests = useMemo(
    () => (hasClientRestriction ? requests.filter((r) => allowedClientIdSet.has(r.clientId)) : requests),
    [requests, hasClientRestriction, allowedClientIdSet]
  );

  const scopedCompliance = useMemo(
    () => (hasClientRestriction ? complianceItems.filter((c) => allowedClientIdSet.has(c.clientId)) : complianceItems),
    [complianceItems, hasClientRestriction, allowedClientIdSet]
  );

  const scopedInvoices = useMemo(
    () => (hasClientRestriction ? invoices.filter((i) => allowedClientIdSet.has(i.clientId)) : invoices),
    [invoices, hasClientRestriction, allowedClientIdSet]
  );

  const scopedFeeStructures = useMemo(
    () => (hasClientRestriction ? feeStructures.filter((f) => allowedClientIdSet.has(f.clientId)) : feeStructures),
    [feeStructures, hasClientRestriction, allowedClientIdSet]
  );

  const scopedCreditNotes = useMemo(
    () => (hasClientRestriction ? creditNotes.filter((cn) => allowedClientIdSet.has(cn.clientId)) : creditNotes),
    [creditNotes, hasClientRestriction, allowedClientIdSet]
  );

  const scopedQueries = useMemo(
    () => (hasClientRestriction ? queries.filter((q) => allowedClientIdSet.has(q.clientId)) : queries),
    [queries, hasClientRestriction, allowedClientIdSet]
  );

  const scopedTasks = useMemo(
    () =>
      hasClientRestriction
        ? tasks.filter((t) => !t.clientId || allowedClientIdSet.has(t.clientId))
        : tasks,
    [tasks, hasClientRestriction, allowedClientIdSet]
  );

  const scopedGstBatches = useMemo(
    () =>
      hasClientRestriction
        ? gstBatches.filter((b) => allowedClientIdSet.has(b.clientId))
        : gstBatches,
    [gstBatches, hasClientRestriction, allowedClientIdSet]
  );

  const scopedGstReconciliations = useMemo(
    () =>
      hasClientRestriction
        ? gstReconciliations.filter((r) => allowedClientIdSet.has(r.clientId))
        : gstReconciliations,
    [gstReconciliations, hasClientRestriction, allowedClientIdSet]
  );

  const scopedGstMatchCorrections = useMemo(
    () =>
      hasClientRestriction
        ? gstMatchCorrections.filter((c) => allowedClientIdSet.has(c.clientId))
        : gstMatchCorrections,
    [gstMatchCorrections, hasClientRestriction, allowedClientIdSet]
  );

  const scopedGstExceptionFollowUps = useMemo(
    () =>
      hasClientRestriction
        ? gstExceptionFollowUps.filter((f) => allowedClientIdSet.has(f.clientId))
        : gstExceptionFollowUps,
    [gstExceptionFollowUps, hasClientRestriction, allowedClientIdSet]
  );

  const scopedGstItcAdjustments = useMemo(
    () =>
      hasClientRestriction
        ? gstItcAdjustments.filter((a) => allowedClientIdSet.has(a.clientId))
        : gstItcAdjustments,
    [gstItcAdjustments, hasClientRestriction, allowedClientIdSet]
  );

  const scopedGstItcReviews = useMemo(
    () =>
      hasClientRestriction
        ? gstItcReviews.filter((r) => allowedClientIdSet.has(r.clientId))
        : gstItcReviews,
    [gstItcReviews, hasClientRestriction, allowedClientIdSet]
  );

  const scopedGstItcClarifications = useMemo(
    () =>
      hasClientRestriction
        ? gstItcClarifications.filter((c) => allowedClientIdSet.has(c.clientId))
        : gstItcClarifications,
    [gstItcClarifications, hasClientRestriction, allowedClientIdSet]
  );

  const scopedGst3bSnapshots = useMemo(
    () =>
      hasClientRestriction
        ? gst3bSnapshots.filter((s) => allowedClientIdSet.has(s.clientId))
        : gst3bSnapshots,
    [gst3bSnapshots, hasClientRestriction, allowedClientIdSet]
  );

  const scopedGstSupplierFollowUps = useMemo(
    () =>
      hasClientRestriction
        ? gstSupplierFollowUps.filter((c) => allowedClientIdSet.has(c.clientId))
        : gstSupplierFollowUps,
    [gstSupplierFollowUps, hasClientRestriction, allowedClientIdSet]
  );

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Loading LedgerAxis workspace...</div>
      </div>
    );
  }

  if (!user) {
    return <LoginView />;
  }

  // Require email verification for Email/Password accounts before loading protected Firestore records
  if (!user.emailVerified) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-7 text-center space-y-4">
          <div className="w-11 h-11 rounded-full bg-teal-50 border border-teal-200 flex items-center justify-center mx-auto">
            <MailCheck className="w-5 h-5 text-teal-700" />
          </div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 text-xs font-medium text-slate-700 mx-auto">
            {requestedRole === 'ca' ? (
              <>
                <Briefcase className="w-3.5 h-3.5 text-teal-700" />
                CA Firm Staff Account
              </>
            ) : (
              <>
                <Building2 className="w-3.5 h-3.5 text-teal-700" />
                Client Portal Account
              </>
            )}
          </div>
          <h1 className="font-display text-xl font-semibold text-slate-900">Verify your email address</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            We sent a verification link to <span className="font-mono text-xs text-slate-900">{user.email}</span>.
            {requestedRole === 'ca'
              ? ' Verify your email to submit your CA Firm Staff access request for Managing Partner approval.'
              : ' Verify your email to unlock secure access to your Client Portal.'}
          </p>
          {authError && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 text-left">
              {authError}
            </div>
          )}
          {authNotice && (
            <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 text-left">
              {authNotice}
            </div>
          )}
          <div className="flex flex-col gap-2.5 pt-2">
            <button
              type="button"
              disabled={signingIn}
              onClick={async () => {
                const verified = await reloadUser();
                if (!verified) {
                  showToast('Email is not verified yet. Please click the link in your inbox first.', 'error');
                }
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              {signingIn ? 'Checking...' : "I've verified my email — Continue"}
            </button>
            <button
              type="button"
              disabled={signingIn}
              onClick={resendVerificationEmail}
              className="w-full px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              Resend verification email
            </button>
            <button
              type="button"
              onClick={logout}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out & switch account
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Render Mobile-Friendly Client Self-Service Portal (A2) for Client Users OR CA Portal Preview
  const activePortalClient = portalClientId ? clients.find((c) => c.id === portalClientId) || null : null;

  if (!isFirmStaff || activePortalClient) {
    if (!activePortalClient) {
      const isPendingFirmStaff = requestedRole === 'ca';
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-lg p-7 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
                {isPendingFirmStaff ? (
                  <Briefcase className="w-5 h-5 text-teal-700" />
                ) : (
                  <Building2 className="w-5 h-5 text-teal-700" />
                )}
              </div>
              <div>
                <p className="text-xs font-medium text-teal-800">
                  {isPendingFirmStaff ? 'CA Firm Staff Request' : 'Client Self-Service Portal'}
                </p>
                <h1 className="font-display text-lg font-semibold text-slate-900 mt-0.5">
                  {isPendingFirmStaff
                    ? 'Firm Staff Access Pending Admin Approval'
                    : 'Client Portal Account Not Linked Yet'}
                </h1>
              </div>
            </div>

            <div className="rounded-md bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Signed in email</span>
                <span className="font-mono text-slate-900">{user.email}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Requested workspace</span>
                <span className="font-medium text-slate-900">
                  {isPendingFirmStaff
                    ? `CA Firm Staff (${userProfile?.designation || 'Senior CA'})`
                    : 'Client Portal'}
                </span>
              </div>
            </div>

            {isPendingFirmStaff ? (
              <p className="text-sm text-slate-600 leading-relaxed">
                Your verified account has been submitted for <strong>CA Firm Staff</strong> access.
                To keep client records secure, your Managing Partner must approve your request under{' '}
                <strong>Tasks &amp; Team → Pending Staff Requests</strong>. Once approved, click{' '}
                <em>Check Approval Status</em> below.
              </p>
            ) : (
              <p className="text-sm text-slate-600 leading-relaxed">
                Your account is verified for the <strong>Client Portal</strong>, but your CA firm has
                not linked <span className="font-mono text-xs text-slate-900">{user.email}</span> to a
                client profile yet. Ask your CA firm to add this email under{' '}
                <strong>Clients → Portal Users</strong>, then click <em>Check Access Again</em>.
              </p>
            )}

            {authError && (
              <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                {authError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={signingIn}
                onClick={async () => {
                  await reloadUser();
                  await refreshAllData();
                  showToast('Checked latest access permissions.');
                }}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                {isPendingFirmStaff ? 'Check Approval Status' : 'Check Access Again'}
              </button>
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">
                {isPendingFirmStaff
                  ? 'Registered here as a business client instead?'
                  : 'Are you a CA or team member of the firm?'}
              </span>
              <button
                type="button"
                disabled={signingIn}
                onClick={async () => {
                  const nextRole = isPendingFirmStaff ? 'client' : 'ca';
                  await switchRequestedAccountType(
                    nextRole,
                    nextRole === 'ca' ? 'Senior CA' : 'Client Portal User'
                  );
                  showToast(
                    nextRole === 'ca'
                      ? 'Switched to CA Firm Staff request — visible to Managing Partner for approval.'
                      : 'Switched to Client Portal access mode.'
                  );
                }}
                className="font-medium text-teal-700 hover:text-teal-900 hover:underline disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isPendingFirmStaff
                  ? 'Switch to Client Portal'
                  : 'Request CA Firm Staff Access'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <>
        <ClientPortalView
          client={activePortalClient}
          availableClients={clients}
          onSwitchClient={(c) => setPortalClientId(c.id)}
          isPreviewMode={isFirmStaff}
          onExitPreview={isFirmStaff ? () => setPortalClientId(null) : undefined}
          documents={documents}
          requests={requests}
          complianceItems={complianceItems}
          invoices={invoices}
          queries={queries}
          onUploadComplete={handleUploadComplete}
          onSaveAiAnalysis={handleSaveAiAnalysis}
          onCreateQuery={async (params) => {
            await createClientQuery(params);
            await refreshAllData();
            showToast('Query submitted to your CA team.');
          }}
          onSendQueryReply={async (qRec, body, role) => {
            await sendQueryReply({ queryRecord: qRec, body, actorRole: role });
            await refreshAllData();
          }}
          onUpdatePortalUsers={async (c, users, role) => {
            await updateClientPortalUsers(c, users, role);
            await refreshAllData();
            showToast('Authorized business portal users updated.');
          }}
          notifications={notifications}
          onMarkNotificationRead={async (notifId) => {
            await markNotificationRead(notifId);
            await refreshAllData();
          }}
        />
        {toast && (
          <div className={`fixed bottom-16 md:bottom-5 right-5 z-50 px-4 py-2.5 rounded-md text-xs font-medium shadow-lg ${
            toast.type === 'error' ? 'bg-red-700 text-white' : 'bg-slate-900 text-white'
          }`}>
            {toast.text}
          </div>
        )}
      </>
    );
  }

  // Practice Management Dashboard Metrics
  const pendingReviewDocs = scopedDocuments.filter((d) => d.status === 'pending');
  const upcomingFilings = scopedCompliance.filter((c) => c.status !== 'filed');
  const openQueries = scopedQueries.filter((q) => q.status !== 'resolved');
  const openInvoicesCount = scopedInvoices.filter(
    (i) => i.status !== 'paid' && Math.max(0, i.totalAmount - (i.creditAdjusted || 0) - i.paidAmount) > 0.01
  ).length;
  const openTasks = scopedTasks.filter((t) => t.status !== 'completed' && t.status !== 'approved');
  const overdueTasksCount = openTasks.filter((t) => t.dueDate && daysUntil(t.dueDate) < 0).length;
  const pendingApprovalTasksCount = scopedTasks.filter((t) => t.status === 'pending_approval').length;
  const firmNotifications = notifications.filter((n) => n.recipientScope === 'firm');
  const unreadFirmNotifs = firmNotifications.filter((n) => !n.isRead).length;
  const pendingStaffRequests = registeredUsers.filter(
    (u) => u.role === 'client' && u.requestedRole === 'ca'
  );

  const roleBadgeLabel =
    role === 'owner'
      ? 'Firm Owner'
      : role === 'admin'
        ? 'Administrator'
        : role === 'manager'
          ? 'Manager'
          : role === 'employee'
            ? 'Employee'
            : 'Chartered Accountant';

  const sidebarItems: Array<{ id: PracticeNav; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }> = [
    { id: 'dashboard', label: 'Practice Overview', icon: LayoutDashboard },
    { id: 'clients', label: 'Clients', icon: Users, count: scopedClients.length },
    { id: 'gst', label: 'GST Profiles & Import', icon: FileSpreadsheet, count: scopedGstBatches.length },
    { id: 'documents', label: 'Documents & AI OCR', icon: FileCheck2, count: pendingReviewDocs.length },
    { id: 'compliance', label: 'Compliance', icon: CalendarClock, count: upcomingFilings.length },
    { id: 'billing', label: 'Fees & Billing', icon: ReceiptIndianRupee, count: openInvoicesCount },
    { id: 'tasks', label: 'Tasks & Team', icon: CheckSquare, count: openTasks.length + pendingStaffRequests.length },
    { id: 'queries', label: 'Client Queries', icon: MessageSquare, count: openQueries.length },
    { id: 'admin', label: 'Admin & Security', icon: ShieldCheck },
  ];

  const pageLabels: Record<PracticeNav, string> = {
    dashboard: 'Practice Overview & Reports',
    clients: 'Client Directory',
    gst: 'GST Profiles & Data Import',
    documents: 'Document Collection & AI OCR',
    compliance: 'Compliance Calendar & Rules',
    billing: 'Fees, Invoices & Collections',
    tasks: 'Tasks, Team Workload & Productivity',
    queries: 'Client Queries',
    admin: 'Admin, Permissions & Security',
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-slate-950 text-slate-200 border-r border-slate-900">
        <div className="h-16 px-6 flex items-center border-b border-slate-800/80">
          <span className="font-display text-lg font-bold tracking-tight text-white">LedgerAxis</span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = nav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setNav(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                  active
                    ? 'bg-teal-700/20 text-white'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`w-4 h-4 ${active ? 'text-teal-400' : 'text-slate-500'}`} />
                  <span>{item.label}</span>
                </span>
                {item.count !== undefined && item.count > 0 && (
                  <span className="font-mono tabular-nums text-xs text-slate-400">{item.count}</span>
                )}
              </button>
            );
          })}

          {clients.length > 0 && (
            <div className="pt-5 mt-5 border-t border-slate-800/80 px-3">
              <p className="text-[11px] font-medium text-slate-500 mb-2">Client Self-Service Preview</p>
              <button
                type="button"
                onClick={() => setPortalClientId(clients[0].id)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-teal-300 bg-slate-900 border border-slate-800 rounded-md hover:border-teal-700 transition-colors cursor-pointer"
              >
                <span className="truncate">Open Client Portal</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          )}
        </nav>

        <div className="p-4 border-t border-slate-800/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {!avatarFailed ? (
              <img
                src="/src/assets/images/avatar_ca_partner_1796449084248.jpg"
                alt="CA Partner portrait"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-8 h-8 rounded-full object-cover shrink-0 border border-slate-700"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-teal-800 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                {(user.displayName || 'CA').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-white truncate">{user.displayName || 'Managing Partner'}</p>
              <p className="text-[11px] text-teal-400 truncate">{roleBadgeLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            title="Sign out"
            className="p-1.5 text-slate-400 hover:text-white rounded cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Nav */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-slate-950/60 flex">
          <div className="w-64 bg-slate-950 text-slate-200 h-full flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-800">
              <span className="font-display text-base font-bold text-white">LedgerAxis</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1.5 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {sidebarItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md ${
                      nav === item.id ? 'bg-teal-700/20 text-white' : 'text-slate-400'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={logout}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-md"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar (Contextual Breadcrumb + 1 Primary Utility) */}
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 truncate">
              <span className="hidden sm:inline">Practice</span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <span className="font-medium text-slate-900 truncate">{pageLabels[nav]}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* In-App Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifPopover((v) => !v)}
                aria-label="Practice notifications"
                className="relative p-2 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md bg-white cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {(unreadFirmNotifs > 0 || overdueTasksCount > 0) && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-teal-700 text-white text-[10px] font-mono flex items-center justify-center">
                    {unreadFirmNotifs + overdueTasksCount}
                  </span>
                )}
              </button>
              {showNotifPopover && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-lg shadow-lg z-40 overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-800">
                    <span>In-App Alerts & Notifications</span>
                    <button
                      type="button"
                      onClick={() => setShowNotifPopover(false)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {overdueTasksCount > 0 && (
                      <div
                        onClick={() => {
                          setShowNotifPopover(false);
                          setNav('tasks');
                        }}
                        className="p-3 text-xs bg-red-50/70 hover:bg-red-50 cursor-pointer"
                      >
                        <div className="font-semibold text-red-800">
                          {overdueTasksCount} Overdue Team Task{overdueTasksCount > 1 ? 's' : ''}
                        </div>
                        <p className="text-red-700 mt-0.5">
                          Open Tasks & Team to reassign or escalate past-due engagements.
                        </p>
                      </div>
                    )}
                    {pendingApprovalTasksCount > 0 && (
                      <div
                        onClick={() => {
                          setShowNotifPopover(false);
                          setNav('tasks');
                        }}
                        className="p-3 text-xs bg-amber-50/60 hover:bg-amber-50 cursor-pointer"
                      >
                        <div className="font-semibold text-amber-900">
                          {pendingApprovalTasksCount} Task{pendingApprovalTasksCount > 1 ? 's' : ''} Awaiting Manager Approval
                        </div>
                        <p className="text-amber-800 mt-0.5">
                          Review submitted workpapers in the Manager Approval Queue.
                        </p>
                      </div>
                    )}
                    {firmNotifications.length === 0 && overdueTasksCount === 0 && pendingApprovalTasksCount === 0 ? (
                      <p className="p-5 text-xs text-slate-500 text-center">No unread alerts.</p>
                    ) : (
                      firmNotifications.slice(0, 15).map((n) => (
                        <div
                          key={n.id}
                          onClick={async () => {
                            if (!n.isRead) {
                              await markNotificationRead(n.id);
                              await refreshAllData();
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

            {clients.length === 0 && !loading && (
              <button
                type="button"
                disabled={seeding}
                onClick={handleSeedSampleData}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Database className="w-3.5 h-3.5" />
                {seeding ? 'Loading Sample Data...' : 'Load Sample Practice'}
              </button>
            )}
            {clients.length > 0 && (
              <button
                type="button"
                onClick={() => setPortalClientId(clients[0].id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Client Portal
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1400px] w-full mx-auto">
          {nav === 'dashboard' && (
            <div className="space-y-6">
              {pendingStaffRequests.length > 0 && (
                <div className="bg-teal-50 border border-teal-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-sm text-teal-950">
                    <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                    <span>
                      <strong>
                        {pendingStaffRequests.length} CA Firm Staff access request
                        {pendingStaffRequests.length > 1 ? 's' : ''}
                      </strong>{' '}
                      awaiting review ({pendingStaffRequests.map((u) => u.email).slice(0, 2).join(', ')}
                      {pendingStaffRequests.length > 2 ? ` +${pendingStaffRequests.length - 2} more` : ''}).
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setNav('tasks')}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Review in Tasks &amp; Team
                  </button>
                </div>
              )}

              {scopedClients.length === 0 && !loading ? (
                <div className="bg-white border border-slate-200 rounded-lg p-10 text-center max-w-2xl mx-auto">
                  <h2 className="font-display text-lg font-semibold text-slate-900 mb-2">
                    Your CA practice workspace is ready
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed mb-6">
                    Start by adding your first client, importing an Excel directory, or loading a curated set of 5 realistic Indian CA clients (multi-GSTIN Company, Startup LLP, Partnership, Proprietorship, NRI) with predefined GST/ITR/TDS/Audit/ROC templates and sample files.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      disabled={seeding}
                      onClick={handleSeedSampleData}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                    >
                      <Database className="w-4 h-4" />
                      {seeding ? 'Populating Practice Data...' : 'Load Sample Practice Data'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setNav('clients')}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      Go to Client Directory
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <FirmOverviewDashboard
                  clients={scopedClients}
                  documents={scopedDocuments}
                  requests={scopedRequests}
                  complianceItems={scopedCompliance}
                  invoices={scopedInvoices}
                  tasks={scopedTasks}
                  staffMembers={staffMembers}
                  onNavigate={(target) => setNav(target)}
                />
              )}
            </div>
          )}

          {nav === 'clients' && (
            <ClientsView
              clients={scopedClients}
              documents={scopedDocuments}
              loading={loading}
              onCreateClient={handleCreateClient}
              onUpdateClient={handleUpdateClient}
              onOpenClientPortal={(c) => setPortalClientId(c.id)}
              onSeedSampleData={handleSeedSampleData}
              seeding={seeding}
            />
          )}

          {nav === 'gst' && (
            <GstHubView
              clients={scopedClients}
              firmSettings={firmSettings}
              gstReportProfile={gstReportProfile}
              gstSupplierFollowUps={scopedGstSupplierFollowUps}
              currentActorName={user.displayName || user.email?.split('@')[0] || 'CA Staff'}
              gstBatches={scopedGstBatches}
              gstTemplates={gstTemplates}
              gstReconciliations={scopedGstReconciliations}
              gstMatchCorrections={scopedGstMatchCorrections}
              gstExceptionFollowUps={scopedGstExceptionFollowUps}
              gstItcAdjustments={scopedGstItcAdjustments}
              gstItcReviews={scopedGstItcReviews}
              gstItcClarifications={scopedGstItcClarifications}
              gst3bSnapshots={scopedGst3bSnapshots}
              onCreateClient={handleCreateClient}
              onUpdateClient={handleUpdateClient}
              onCreateGstBatch={async (client, payload) => {
                const batchId = await createGstImportBatch(client, payload);
                await logSecurityAudit({
                  firmId,
                  category: 'export',
                  action: 'GST Data Batch Imported',
                  severity: payload.failedRowsCount > 0 ? 'warning' : 'info',
                  targetType: 'gstImportBatch',
                  targetId: batchId,
                  description: `Imported ${payload.datasetType} (${payload.fileName}) for ${client.name} (${payload.validRows}/${payload.totalRows} valid rows).`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast(`Saved GST import "${payload.fileName}" (${payload.validRows} valid rows).`);
              }}
              onDeleteGstBatch={async (batchId) => {
                await deleteGstImportBatch(batchId);
                await refreshAllData();
                showToast('GST import batch removed.');
              }}
              onCreateGstTemplate={async (payload) => {
                await createGstImportTemplate(payload);
                await refreshAllData();
                showToast(`Saved reusable import template "${payload.name}".`);
              }}
              onDeleteGstTemplate={async (templateId) => {
                await deleteGstImportTemplate(templateId);
                await refreshAllData();
                showToast('Import template deleted.');
              }}
              onCreateReconciliation={async (client, payload) => {
                const reconId = await createGstReconciliation(client, payload);
                await logSecurityAudit({
                  firmId,
                  category: 'client',
                  action: 'GST Reconciliation Logged',
                  severity: 'info',
                  targetType: 'gstReconciliation',
                  targetId: reconId,
                  description: `Logged ${payload.reconciliationType} for ${client.name} (${payload.returnPeriod} FY ${payload.financialYear}).`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast(`Reconciliation logged for ${client.name}.`);
              }}
              onUpdateReconciliationStatus={async (reconId, status, summaryNote) => {
                await updateGstReconciliationStatus(reconId, status, summaryNote);
                await refreshAllData();
                showToast(`Reconciliation marked ${formatStatusLabel(status)}.`);
              }}
              onDeleteReconciliation={async (reconId) => {
                await deleteGstReconciliation(reconId);
                await refreshAllData();
                showToast('Reconciliation log deleted.');
              }}
              onCreateMatchCorrection={async (client, payload) => {
                const corrId = await createGstMatchCorrection(client, payload);
                await logSecurityAudit({
                  firmId,
                  category: 'client',
                  action: 'GST Match Correction Saved',
                  severity: 'info',
                  targetType: 'gstMatchCorrection',
                  targetId: corrId,
                  description: `Saved ${payload.ruleScope} correction (${payload.portalInvoiceNo} ↔ ${payload.booksInvoiceNo}) for ${client.name}.`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast('Saved match correction for future suggestions.');
              }}
              onDeleteMatchCorrection={async (correctionId) => {
                await deleteGstMatchCorrection(correctionId);
                await refreshAllData();
                showToast('Match correction removed.');
              }}
              onCreateExceptionFollowUp={async (client, payload) => {
                const followUpId = await createGstExceptionFollowUp(client, payload);
                await logSecurityAudit({
                  firmId,
                  category: 'client',
                  action: 'Supplier Exception Follow-up Created',
                  severity: 'info',
                  targetType: 'gstExceptionFollowUp',
                  targetId: followUpId,
                  description: `Logged supplier follow-up for ${payload.supplierName} (${payload.supplierGstin}) on ${client.name}.`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast(`Supplier follow-up logged for ${payload.supplierName}.`);
              }}
              onUpdateExceptionFollowUp={async (followUpId, updates) => {
                await updateGstExceptionFollowUp(followUpId, updates);
                await refreshAllData();
                showToast('Supplier follow-up updated.');
              }}
              onDeleteExceptionFollowUp={async (followUpId) => {
                await deleteGstExceptionFollowUp(followUpId);
                await refreshAllData();
                showToast('Supplier follow-up removed.');
              }}
              onCreateItcAdjustment={async (client, payload) => {
                const adjId = await createGstItcAdjustment(client, payload);
                await logSecurityAudit({
                  firmId,
                  category: 'client',
                  action: 'ITC Reversal/Reclaim Logged',
                  severity: 'info',
                  targetType: 'gstItcAdjustment',
                  targetId: adjId,
                  description: `Logged ${payload.adjustmentType} (${payload.returnPeriod} FY ${payload.financialYear}) for ${client.name}.`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast('ITC adjustment entry saved.');
              }}
              onUpdateItcAdjustment={async (adjustmentId, updates) => {
                await updateGstItcAdjustment(adjustmentId, updates);
                await refreshAllData();
                showToast('ITC adjustment updated.');
              }}
              onDeleteItcAdjustment={async (adjustmentId) => {
                await deleteGstItcAdjustment(adjustmentId);
                await refreshAllData();
                showToast('ITC adjustment removed.');
              }}
              onUpsertItcReview={async (client, existingReviewId, payload) => {
                const revId = await upsertGstItcReview(client, existingReviewId, payload);
                await logSecurityAudit({
                  firmId,
                  category: 'client',
                  action: 'ITC Legal Eligibility Reviewed',
                  severity: 'info',
                  targetType: 'gstItcReview',
                  targetId: revId,
                  description: `Updated ${payload.reviewKind} review (${payload.invoiceNumber || payload.checklistSection}) to ${payload.legalStatus || payload.checklistStatus} for ${client.name}.`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast('ITC legal review saved.');
              }}
              onCreateItcClarification={async (client, payload) => {
                const clarId = await createGstItcClarification(client, payload);
                await logSecurityAudit({
                  firmId,
                  category: 'client',
                  action: 'ITC Clarification Raised',
                  severity: 'info',
                  targetType: 'gstItcClarification',
                  targetId: clarId,
                  description: `Raised ITC clarification "${payload.question.slice(0, 80)}" for ${client.name}.`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast('Pending ITC clarification logged.');
              }}
              onUpdateItcClarification={async (clarificationId, updates) => {
                await updateGstItcClarification(clarificationId, updates);
                await refreshAllData();
                showToast('ITC clarification updated.');
              }}
              onDeleteItcClarification={async (clarificationId) => {
                await deleteGstItcClarification(clarificationId);
                await refreshAllData();
                showToast('ITC clarification removed.');
              }}
              onUpsertGst3bSnapshot={async (client, existingSnapshotId, payload) => {
                const snapId = await upsertGst3bSnapshot(client, existingSnapshotId, payload);
                await logSecurityAudit({
                  firmId,
                  category: 'client',
                  action: 'GSTR-3B Comparison Snapshot Saved',
                  severity: 'info',
                  targetType: 'gst3bSnapshot',
                  targetId: snapId,
                  description: `Saved GSTR-3B working sheet (${payload.returnPeriod} FY ${payload.financialYear}, status: ${payload.status}) for ${client.name}.`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast(`GSTR-3B snapshot saved for ${payload.returnPeriod}.`);
              }}
              onDeleteGst3bSnapshot={async (snapshotId) => {
                await deleteGst3bSnapshot(snapshotId);
                await refreshAllData();
                showToast('GSTR-3B snapshot removed.');
              }}
              onSaveGstReportProfile={async (payload) => {
                const profileId = await saveGstReportProfile(firmId, payload);
                await logSecurityAudit({
                  firmId,
                  category: 'export',
                  action: 'GST Report Branding Profile Saved',
                  severity: 'info',
                  targetType: 'gstReportProfile',
                  targetId: profileId,
                  description: `Updated CA firm letterhead, logo/signature references, and client report branding for ${payload.firmName}.`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast('CA firm report branding & signature profile saved.');
              }}
              onCreateSupplierFollowUpCase={async (client, payload) => {
                const caseId = await createSupplierFollowUpCase(client, payload);
                await logSecurityAudit({
                  firmId,
                  category: 'client',
                  action: 'Supplier Follow-Up Case Created',
                  severity: 'info',
                  targetType: 'gstSupplierFollowUp',
                  targetId: caseId,
                  description: `Created supplier follow-up case for ${payload.supplierName} (${payload.supplierGstin || 'N/A'}) on ${client.name} with ${payload.invoiceCount} invoice(s).`,
                  actorRole: role,
                });
                await refreshAllData();
                return caseId;
              }}
              onUpdateSupplierFollowUpCase={async (caseId, updates) => {
                await updateSupplierFollowUpCase(caseId, updates);
                await refreshAllData();
              }}
              onDeleteSupplierFollowUpCase={async (caseId) => {
                await deleteSupplierFollowUpCase(caseId);
                await refreshAllData();
                showToast('Supplier follow-up case deleted.');
              }}
            />
          )}

          {nav === 'documents' && (
            <DocumentsView
              clients={scopedClients}
              documents={scopedDocuments}
              requests={scopedRequests}
              templates={templates}
              loading={loading}
              onCreateRequests={handleCreateRequests}
              onCreateTemplate={handleCreateTemplate}
              onDeleteTemplate={handleDeleteTemplate}
              onUploadComplete={handleUploadComplete}
              onReviewDecision={handleReviewDecision}
              onRequestAdditionalDoc={handleRequestAdditionalDoc}
              onSaveAiAnalysis={handleSaveAiAnalysis}
            />
          )}

          {nav === 'compliance' && (
            <ComplianceBillingView
              clients={scopedClients}
              complianceItems={scopedCompliance}
              complianceConfigs={complianceConfigs}
              invoices={scopedInvoices}
              loading={loading}
              onCreateCompliance={async (client, payload, alsoCreateTask) => {
                const cmpId = await createComplianceItem(client, payload);
                if (alsoCreateTask) {
                  const defaultStaff = staffMembers.find(
                    (s) => s.active && s.name === payload.assignedTo
                  ) || staffMembers.find((s) => s.active);
                  await createTask({
                    clientId: client.id,
                    clientName: client.name,
                    title: `${payload.title} (${payload.period})`,
                    description: payload.notes || `Statutory filing linked to ${payload.complianceType} ${payload.returnSubType || ''}.`,
                    category:
                      payload.complianceType === 'Custom' ? 'Advisory' : payload.complianceType,
                    financialYear: payload.financialYear,
                    priority: 'high',
                    status: 'todo',
                    dueDate: payload.dueDate,
                    assignees: defaultStaff
                      ? [
                          {
                            staffId: defaultStaff.id,
                            name: defaultStaff.name,
                            email: defaultStaff.email,
                            role: defaultStaff.role,
                          },
                        ]
                      : [],
                    checklist: [
                      {
                        id: generateSafeId('chk'),
                        title: 'Collect & verify client source data',
                        completed: false,
                        completedBy: '',
                        completedAt: '',
                      },
                      {
                        id: generateSafeId('chk'),
                        title: 'Prepare return computation & reconcile',
                        completed: false,
                        completedBy: '',
                        completedAt: '',
                      },
                      {
                        id: generateSafeId('chk'),
                        title: 'File return & upload acknowledgement/ARN',
                        completed: false,
                        completedBy: '',
                        completedAt: '',
                      },
                    ],
                    attachments: [],
                    dependsOnTaskIds: [],
                    recurrence:
                      payload.recurrence === 'half_yearly'
                        ? 'quarterly'
                        : payload.recurrence || 'none',
                    requiresApproval: true,
                    approvalStatus: 'pending',
                    approvedByName: '',
                    approvedAt: '',
                    approvalNote: '',
                    estimatedHours: 3,
                    loggedHours: 0,
                    completedAt: '',
                    linkedComplianceId: cmpId,
                  });
                }
                await refreshAllData();
                showToast(
                  alsoCreateTask
                    ? `Scheduled "${payload.title}" and created linked team task.`
                    : `Scheduled "${payload.title}".`
                );
              }}
              onUpdateComplianceStatus={async (item, status: ComplianceStatus, ackNo) => {
                await updateComplianceStatus(item, status, ackNo);
                if (status === 'filed') {
                  const matchedClient = clients.find((c) => c.id === item.clientId);
                  if (matchedClient) {
                    await createNotification({
                      recipientScope: 'client',
                      client: matchedClient,
                      category: 'compliance',
                      severity: 'success',
                      title: `Filing Completed: ${item.title}`,
                      body: `${item.title} (${item.period}) has been filed.${ackNo ? ` ARN: ${ackNo}` : ''}`,
                    });
                  }
                }
                await refreshAllData();
                showToast(`Compliance updated to ${formatStatusLabel(status)}.`);
              }}
              onDeleteCompliance={async (itemId) => {
                await deleteComplianceItem(itemId);
                await refreshAllData();
                showToast('Compliance entry deleted.');
              }}
              onCreateConfig={async (payload) => {
                await createComplianceConfig(payload);
                await refreshAllData();
                showToast(`Saved configuration "${payload.name}".`);
              }}
              onUpdateConfig={async (configId, updates) => {
                await updateComplianceConfig(configId, updates);
                await refreshAllData();
                showToast('Compliance configuration updated.');
              }}
              onDeleteConfig={async (configId) => {
                await deleteComplianceConfig(configId);
                await refreshAllData();
                showToast('Configuration removed.');
              }}
              onCreateInvoice={async (client, payload) => {
                await createInvoice(client, payload);
                await refreshAllData();
                showToast(`Issued invoice ${payload.invoiceNumber}.`);
              }}
              onMarkInvoicePaid={async (inv, method) => {
                await markInvoicePaid(inv, method);
                await refreshAllData();
                showToast(`Invoice ${inv.invoiceNumber} marked as paid.`);
              }}
              onSeedDefaults={handleSeedExtendedModules}
            />
          )}

          {nav === 'billing' && (
            <FeesBillingView
              clients={scopedClients}
              invoices={scopedInvoices}
              feeStructures={scopedFeeStructures}
              creditNotes={scopedCreditNotes}
              firmSettings={firmSettings}
              onCreateInvoice={async (client, payload) => {
                const invId = await createInvoice(client, payload);
                await logSecurityAudit({
                  firmId,
                  category: 'billing',
                  action: 'Invoice Issued',
                  severity: 'info',
                  targetType: 'invoice',
                  targetId: invId,
                  description: `Issued GST invoice ${payload.invoiceNumber} to ${client.name} for ₹${payload.totalAmount.toLocaleString('en-IN')}.`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast(`Issued invoice ${payload.invoiceNumber}.`);
              }}
              onRecordPayment={async (invoice, payment) => {
                await recordInvoicePayment(invoice, payment);
                await logSecurityAudit({
                  firmId,
                  category: 'billing',
                  action: 'Payment Recorded',
                  severity: 'info',
                  targetType: 'invoice',
                  targetId: invoice.id,
                  description: `Recorded ₹${payment.amount.toLocaleString('en-IN')} payment on ${invoice.invoiceNumber} via ${payment.method}.`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast(`Recorded payment of ₹${payment.amount.toLocaleString('en-IN')} for ${invoice.invoiceNumber}.`);
              }}
              onSendReminder={async (invoice, client) => {
                await sendInvoicePaymentReminder(invoice, client);
                await logSecurityAudit({
                  firmId,
                  category: 'billing',
                  action: 'Payment Reminder Sent',
                  severity: 'info',
                  targetType: 'invoice',
                  targetId: invoice.id,
                  description: `Sent payment reminder for ${invoice.invoiceNumber} (${invoice.clientName}).`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast(`Payment reminder sent for ${invoice.invoiceNumber}.`);
              }}
              onDeleteInvoice={async (invoiceId) => {
                const inv = invoices.find((i) => i.id === invoiceId);
                await deleteInvoice(invoiceId);
                await logSecurityAudit({
                  firmId,
                  category: 'billing',
                  action: 'Invoice Deleted',
                  severity: 'warning',
                  targetType: 'invoice',
                  targetId: invoiceId,
                  description: `Deleted invoice ${inv?.invoiceNumber || invoiceId}.`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast('Invoice deleted.');
              }}
              onCreateFeeStructure={async (client, payload) => {
                await createFeeStructure(client, payload);
                await refreshAllData();
                showToast(`Saved fee structure "${payload.title}" for ${client.name}.`);
              }}
              onUpdateFeeStructure={async (structureId, updates) => {
                await updateFeeStructure(structureId, updates);
                await refreshAllData();
                showToast('Fee structure updated.');
              }}
              onDeleteFeeStructure={async (structureId) => {
                await deleteFeeStructure(structureId);
                await refreshAllData();
                showToast('Fee structure removed.');
              }}
              onCreateCreditNote={async (params) => {
                const cnId = await createCreditNote(params);
                await logSecurityAudit({
                  firmId,
                  category: 'billing',
                  action: 'Credit Note Issued',
                  severity: 'info',
                  targetType: 'creditNote',
                  targetId: cnId,
                  description: `Issued credit note ${params.creditNoteNumber} for ${params.client.name} (₹${(params.baseAmount + params.gstAmount).toLocaleString('en-IN')}).`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast(`Issued credit note ${params.creditNoteNumber}.`);
              }}
              onNotify={showToast}
            />
          )}

          {nav === 'tasks' && (
            <TasksTeamView
              clients={scopedClients}
              staffMembers={staffMembers}
              tasks={scopedTasks}
              pendingStaffRequests={pendingStaffRequests}
              isBootstrapAdmin={isFirmAdmin}
              currentUserName={user.displayName || user.email?.split('@')[0] || 'Managing Partner'}
              currentUserEmail={user.email || ''}
              onApproveStaffRequest={async (targetUser: UserProfile, staffRole: StaffRole) => {
                await approveUserAsFirmStaff(targetUser, staffRole);
                const existsInStaff = staffMembers.some(
                  (s) => s.email.toLowerCase() === targetUser.email.toLowerCase()
                );
                if (!existsInStaff) {
                  await createStaffMember({
                    name: targetUser.displayName || targetUser.email.split('@')[0],
                    email: targetUser.email.toLowerCase(),
                    role: staffRole,
                    department: 'GST',
                    weeklyCapacityHours: 40,
                    canApprove: staffRole === 'Partner' || staffRole === 'Manager',
                    active: true,
                  });
                }
                await logSecurityAudit({
                  firmId,
                  category: 'rbac',
                  action: 'Staff Request Approved',
                  severity: 'info',
                  targetType: 'user',
                  targetId: targetUser.uid,
                  description: `Approved ${targetUser.email} for CA Firm Staff workspace as ${staffRole}.`,
                  actorRole: role,
                });
                await refreshAllData();
                showToast(`Approved ${targetUser.displayName || targetUser.email} as ${staffRole}.`);
              }}
              onDeclineStaffRequest={async (targetUser: UserProfile) => {
                await declineFirmStaffRequest(targetUser.uid);
                await refreshAllData();
                showToast(`Moved ${targetUser.email} back to Client Portal access.`);
              }}
              onCreateTask={async (input) => {
                await createTask(input);
                await refreshAllData();
              }}
              onUpdateTask={async (taskId, updates) => {
                await updateTask(taskId, updates);
                await refreshAllData();
              }}
              onDeleteTask={async (taskId) => {
                await deleteTask(taskId);
                await refreshAllData();
              }}
              onCreateStaff={async (input) => {
                await createStaffMember(input);
                await refreshAllData();
              }}
              onUpdateStaff={async (staffId, updates) => {
                await updateStaffMember(staffId, updates);
                await refreshAllData();
              }}
              onDeleteStaff={async (staffId) => {
                await deleteStaffMember(staffId);
                await refreshAllData();
              }}
              onSeedDefaults={handleSeedExtendedModules}
              onRefreshTasks={refreshAllData}
            />
          )}

          {nav === 'queries' && (
            <QueriesView
              queries={scopedQueries}
              onSendReply={async (qRec, body) => {
                await sendQueryReply({ queryRecord: qRec, body, actorRole: 'ca' });
                await refreshAllData();
              }}
              onUpdateStatus={async (qRec, status: QueryStatus) => {
                await updateQueryStatus(qRec, status);
                await refreshAllData();
                showToast(`Query marked ${formatStatusLabel(status)}.`);
              }}
            />
          )}

          {nav === 'admin' && (
            <AdminSecurityView
              currentUserUid={user.uid}
              currentSessionId={currentSessionId}
              firmId={firmId}
              isFirmAdmin={isFirmAdmin}
              isBootstrapAdmin={isBootstrapAdmin}
              clients={isFirmAdmin ? clients : scopedClients}
              documents={isFirmAdmin ? documents : scopedDocuments}
              requests={isFirmAdmin ? requests : scopedRequests}
              complianceItems={isFirmAdmin ? complianceItems : scopedCompliance}
              invoices={isFirmAdmin ? invoices : scopedInvoices}
              queries={isFirmAdmin ? queries : scopedQueries}
              adminRecords={adminRecords}
              registeredUsers={registeredUsers}
              firmSettings={firmSettings}
              auditLogs={auditLogs}
              loginSessions={loginSessions}
              onUpsertAdminAccess={async (params: {
                uid: string;
                email: string;
                name: string;
                role: FirmAccessRole;
                firmId: string;
                allowedClientIds: string[];
                documentPermissions: DocumentPermissions;
                isExisting: boolean;
              }) => {
                await upsertAdminAccessRecord(params);
                await logSecurityAudit({
                  firmId: params.firmId,
                  category: 'rbac',
                  action: params.isExisting ? 'Role & Permissions Updated' : 'Firm Role Assigned',
                  severity: 'warning',
                  targetType: 'admin',
                  targetId: params.uid,
                  description: `Set ${params.email} to role "${params.role}" (${params.allowedClientIds.length === 0 ? 'all clients' : `${params.allowedClientIds.length} assigned clients`}, firm ${params.firmId}).`,
                  actorRole: role,
                });
                await refreshAllData();
              }}
              onDeleteAdminAccess={async (uid: string) => {
                const rec = adminRecords.find((a) => a.uid === uid);
                await deleteAdminAccessRecord(uid);
                await logSecurityAudit({
                  firmId,
                  category: 'rbac',
                  action: 'Firm Access Revoked',
                  severity: 'critical',
                  targetType: 'admin',
                  targetId: uid,
                  description: `Revoked CA firm access for ${rec?.email || uid}.`,
                  actorRole: role,
                });
                await refreshAllData();
              }}
              onUpdateDocumentAccessLevel={async (docId: string, level: DocumentAccessLevel) => {
                const docRec = documents.find((d) => d.id === docId);
                await updateDocumentAccessLevel(docId, level);
                await logSecurityAudit({
                  firmId,
                  category: 'document',
                  action: 'Document Access Level Changed',
                  severity: 'warning',
                  targetType: 'document',
                  targetId: docId,
                  description: `Changed access policy for "${docRec?.fileName || docId}" to ${level}.`,
                  actorRole: role,
                });
                await refreshAllData();
              }}
              onSaveFirmSettings={async (targetFirmId, settingsPayload) => {
                await saveFirmSettings(targetFirmId, settingsPayload);
                await logSecurityAudit({
                  firmId: targetFirmId,
                  category: 'security',
                  action: 'Firm Policy & Isolation Updated',
                  severity: 'info',
                  targetType: 'firmSettings',
                  targetId: targetFirmId,
                  description: `Updated firm profile, retention (${settingsPayload.dataRetentionYears}y), backup cadence (${settingsPayload.backupFrequency}), and 2FA enforcement.`,
                  actorRole: role,
                });
                await refreshAllData();
              }}
              onRevokeSession={async (sessionId: string) => {
                await revokeLoginSession(sessionId);
                await logSecurityAudit({
                  firmId,
                  category: 'security',
                  action: 'Session Revoked',
                  severity: 'warning',
                  targetType: 'loginSession',
                  targetId: sessionId,
                  description: `Revoked login session ${sessionId}.`,
                  actorRole: role,
                });
                await refreshAllData();
              }}
              onLogAudit={async (params) => {
                await logSecurityAudit({
                  firmId,
                  ...params,
                  actorRole: role,
                });
                await refreshAllData();
              }}
              onNotify={showToast}
            />
          )}
        </main>
      </div>

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-md text-xs font-medium shadow-lg ${
            toast.type === 'error' ? 'bg-red-700 text-white' : 'bg-slate-900 text-white'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <WorkspaceApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}
