import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  FileBarChart2,
  FileCheck2,
  FileSpreadsheet,
  GitCompareArrows,
  LayoutDashboard,
  MessageSquareText,
  Scale,
  Send,
  UploadCloud,
} from 'lucide-react';
import {
  DEFAULT_GSTR1_RULES,
  DEFAULT_RECONCILIATION_RULES,
  type Client,
  type FirmSettings,
  type GstExceptionFollowUp,
  type GstImportBatch,
  type GstImportTemplate,
  type GstItcAdjustment,
  type GstItcClarification,
  type GstItcReviewRecord,
  type GstMatchCorrection,
  type Gstr1ReconciliationResult,
  type Gstr3bSnapshotRecord,
  type GstReconciliationResult,
  type GstReconciliationRun,
  type GstReportBrandingProfile,
  type GstSupplierFollowUpCase,
} from '../../types';
import { runGstr1ReconciliationApi, runGstReconciliationApi } from '../../lib/api';
import { GstProfilesTab } from './GstProfilesTab';
import { GstDataImportTab } from './GstDataImportTab';
import { GstReconciliationTab } from './GstReconciliationTab';
import { GstExceptionAnalysisTab } from './GstExceptionAnalysisTab';
import { GstItcAnalysisTab } from './GstItcAnalysisTab';
import { Gstr1ReconciliationTab } from './Gstr1ReconciliationTab';
import { Gstr3bComparisonTab } from './Gstr3bComparisonTab';
import { GstDashboardTab } from './GstDashboardTab';
import { GstAiAssistantTab } from './GstAiAssistantTab';
import { GstReportsExportTab } from './GstReportsExportTab';
import { GstSupplierFollowUpTab } from './GstSupplierFollowUpTab';

interface GstHubViewProps {
  clients: Client[];
  firmSettings: FirmSettings | null;
  gstReportProfile: GstReportBrandingProfile | null;
  gstSupplierFollowUps: GstSupplierFollowUpCase[];
  currentActorName: string;
  gstBatches: GstImportBatch[];
  gstTemplates: GstImportTemplate[];
  gstReconciliations: GstReconciliationRun[];
  gstMatchCorrections: GstMatchCorrection[];
  gstExceptionFollowUps: GstExceptionFollowUp[];
  gstItcAdjustments: GstItcAdjustment[];
  gstItcReviews: GstItcReviewRecord[];
  gstItcClarifications: GstItcClarification[];
  gst3bSnapshots: Gstr3bSnapshotRecord[];
  onCreateClient: (
    input: Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'portalAccessToken' | 'portalUserEmails'>
  ) => Promise<void>;
  onUpdateClient: (
    clientId: string,
    updates: Partial<Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onCreateGstBatch: (
    client: Client,
    input: Omit<
      GstImportBatch,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onDeleteGstBatch: (batchId: string) => Promise<void>;
  onCreateGstTemplate: (
    input: Omit<
      GstImportTemplate,
      'id' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onDeleteGstTemplate: (templateId: string) => Promise<void>;
  onCreateReconciliation: (
    client: Client,
    input: Omit<
      GstReconciliationRun,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onUpdateReconciliationStatus: (
    reconId: string,
    status: GstReconciliationRun['status'],
    summaryNote: string
  ) => Promise<void>;
  onDeleteReconciliation: (reconId: string) => Promise<void>;
  onCreateMatchCorrection: (
    client: Client,
    input: Omit<
      GstMatchCorrection,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onDeleteMatchCorrection: (correctionId: string) => Promise<void>;
  onCreateExceptionFollowUp: (
    client: Client,
    input: Omit<
      GstExceptionFollowUp,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onUpdateExceptionFollowUp: (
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
  onDeleteExceptionFollowUp: (followUpId: string) => Promise<void>;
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
  onUpsertGst3bSnapshot: (
    client: Client,
    existingSnapshotId: string | undefined,
    input: Omit<
      Gstr3bSnapshotRecord,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onDeleteGst3bSnapshot: (snapshotId: string) => Promise<void>;
  onSaveGstReportProfile: (
    input: Omit<
      GstReportBrandingProfile,
      'id' | 'firmId' | 'updatedBy' | 'updatedByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onCreateSupplierFollowUpCase: (
    client: Client,
    input: Omit<
      GstSupplierFollowUpCase,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<string>;
  onUpdateSupplierFollowUpCase: (
    caseId: string,
    updates: Partial<
      Pick<
        GstSupplierFollowUpCase,
        | 'supplierName'
        | 'supplierEmail'
        | 'supplierPhone'
        | 'supplierContactPerson'
        | 'whatsappOptIn'
        | 'status'
        | 'priority'
        | 'expectedResolutionPeriod'
        | 'totalTaxableAmount'
        | 'totalItcAtRisk'
        | 'recoveredItcAmount'
        | 'invoiceCount'
        | 'reconciledInvoiceCount'
        | 'lastContactedAt'
        | 'lastChannel'
        | 'supplierResponseSummary'
        | 'invoices'
        | 'revisedDocuments'
        | 'history'
      >
    >
  ) => Promise<void>;
  onDeleteSupplierFollowUpCase: (caseId: string) => Promise<void>;
}

type GstHubTab =
  | 'dashboard'
  | 'ai_assistant'
  | 'reconcile'
  | 'exceptions'
  | 'itc'
  | 'gstr1'
  | 'gstr3b'
  | 'reports'
  | 'followup'
  | 'import'
  | 'profiles';

export const GstHubView: React.FC<GstHubViewProps> = ({
  clients,
  firmSettings,
  gstReportProfile,
  gstSupplierFollowUps,
  currentActorName,
  gstBatches,
  gstTemplates,
  gstReconciliations,
  gstMatchCorrections,
  gstExceptionFollowUps,
  gstItcAdjustments,
  gstItcReviews,
  gstItcClarifications,
  gst3bSnapshots,
  onCreateClient,
  onUpdateClient,
  onCreateGstBatch,
  onDeleteGstBatch,
  onCreateGstTemplate,
  onDeleteGstTemplate,
  onCreateReconciliation,
  onUpdateReconciliationStatus,
  onDeleteReconciliation,
  onCreateMatchCorrection,
  onDeleteMatchCorrection,
  onCreateExceptionFollowUp,
  onUpdateExceptionFollowUp,
  onDeleteExceptionFollowUp,
  onCreateItcAdjustment,
  onUpdateItcAdjustment,
  onDeleteItcAdjustment,
  onUpsertItcReview,
  onCreateItcClarification,
  onUpdateItcClarification,
  onDeleteItcClarification,
  onUpsertGst3bSnapshot,
  onDeleteGst3bSnapshot,
  onSaveGstReportProfile,
  onCreateSupplierFollowUpCase,
  onUpdateSupplierFollowUpCase,
  onDeleteSupplierFollowUpCase,
}) => {
  const [activeTab, setActiveTab] = useState<GstHubTab>('dashboard');
  const [selectedFy, setSelectedFy] = useState<string>('2026-27');
  const [preselectedClientId, setPreselectedClientId] = useState<string>(clients[0]?.id || '');
  const [preselectedGstin, setPreselectedGstin] = useState<string>('');
  const [sharedReconResult, setSharedReconResult] = useState<GstReconciliationResult | null>(null);
  const [sharedGstr1Result, setSharedGstr1Result] = useState<Gstr1ReconciliationResult | null>(null);
  const [runningQuickRecon, setRunningQuickRecon] = useState<boolean>(false);
  const [runningQuickGstr1, setRunningQuickGstr1] = useState<boolean>(false);
  const [quickError, setQuickError] = useState<string | null>(null);

  useEffect(() => {
    if (!preselectedClientId && clients.length > 0) {
      setPreselectedClientId(clients[0].id);
    }
  }, [clients, preselectedClientId]);

  const handleNavigateToImport = (clientId: string, gstin?: string) => {
    setPreselectedClientId(clientId);
    setPreselectedGstin(gstin || '');
    setActiveTab('import');
  };

  const handleRunQuickReconciliation = async (forceSample: boolean) => {
    setRunningQuickRecon(true);
    setQuickError(null);
    try {
      const targetClient =
        clients.find((c) => c.id === preselectedClientId) || clients[0] || null;
      const clientPortalBatches = targetClient
        ? gstBatches.filter(
            (b) =>
              b.clientId === targetClient.id &&
              (b.datasetType === 'gstr_2b' || b.datasetType === 'gstr_2a')
          )
        : [];
      const clientBooksBatches = targetClient
        ? gstBatches.filter(
            (b) =>
              b.clientId === targetClient.id &&
              (b.datasetType === 'purchase_register' || b.datasetType === 'cdn_notes')
          )
        : [];

      const useSample =
        forceSample || clientPortalBatches.length === 0 || clientBooksBatches.length === 0;
      const clientCorrections = targetClient
        ? gstMatchCorrections.filter((c) => c.clientId === targetClient.id)
        : [];

      const response = await runGstReconciliationApi({
        clientId: targetClient?.id || 'sample',
        gstin: preselectedGstin || targetClient?.gstRegistrations?.[0]?.gstin || '',
        financialYear: selectedFy,
        returnPeriod: '2026-04',
        portalBatchIds: useSample ? [] : clientPortalBatches.map((b) => b.id),
        booksBatchIds: useSample ? [] : clientBooksBatches.map((b) => b.id),
        portalJobIds: useSample ? [] : clientPortalBatches.map((b) => b.jobId).filter(Boolean),
        booksJobIds: useSample ? [] : clientBooksBatches.map((b) => b.jobId).filter(Boolean),
        portalFallbackRows: useSample
          ? []
          : clientPortalBatches.flatMap((b) => b.validRowSamples || []),
        booksFallbackRows: useSample
          ? []
          : clientBooksBatches.flatMap((b) => b.validRowSamples || []),
        useSampleDataset: useSample,
        rules: DEFAULT_RECONCILIATION_RULES,
        savedCorrections: clientCorrections,
      });

      setSharedReconResult(response);
    } catch (err) {
      setQuickError(
        err instanceof Error ? err.message : 'Unable to run GSTR-2B reconciliation analysis.'
      );
    } finally {
      setRunningQuickRecon(false);
    }
  };

  const handleRunQuickGstr1Reconciliation = async (forceSample: boolean) => {
    setRunningQuickGstr1(true);
    setQuickError(null);
    try {
      const targetClient =
        clients.find((c) => c.id === preselectedClientId) || clients[0] || null;
      const g1Batches = targetClient
        ? gstBatches.filter((b) => b.clientId === targetClient.id && b.datasetType === 'gstr_1')
        : [];
      const srBatches = targetClient
        ? gstBatches.filter((b) => b.clientId === targetClient.id && b.datasetType === 'sales_register')
        : [];
      const useSample = forceSample || g1Batches.length === 0 || srBatches.length === 0;
      const response = await runGstr1ReconciliationApi({
        clientId: targetClient?.id || 'sample',
        gstin: preselectedGstin || targetClient?.gstRegistrations?.[0]?.gstin || '',
        financialYear: selectedFy,
        returnPeriod: '2026-04',
        gstr1BatchIds: useSample ? [] : g1Batches.map((b) => b.id),
        salesBatchIds: useSample ? [] : srBatches.map((b) => b.id),
        gstr1JobIds: useSample ? [] : g1Batches.map((b) => b.jobId).filter(Boolean),
        salesJobIds: useSample ? [] : srBatches.map((b) => b.jobId).filter(Boolean),
        gstr1FallbackRows: useSample ? [] : g1Batches.flatMap((b) => b.validRowSamples || []),
        salesFallbackRows: useSample ? [] : srBatches.flatMap((b) => b.validRowSamples || []),
        useSampleDataset: useSample,
        rules: DEFAULT_GSTR1_RULES,
      });
      setSharedGstr1Result(response);
    } catch (err) {
      setQuickError(
        err instanceof Error ? err.message : 'Unable to run GSTR-1 reconciliation analysis.'
      );
    } finally {
      setRunningQuickGstr1(false);
    }
  };

  const handleMarkReconInvoiceResolved = (invoiceId: string, note: string) => {
    setSharedReconResult((prev) => {
      if (!prev) return prev;
      const updatedItems = prev.items.map((it) => {
        if (it.id !== invoiceId) return it;
        return {
          ...it,
          outcome: 'matched' as const,
          exceptionCategories: [],
          explanation: {
            ...it.explanation,
            headline: `Reconciled via Supplier Follow-Up: ${note}`,
          },
        };
      });
      const matchedCount = updatedItems.filter((i) => i.outcome === 'matched').length;
      const partialCount = updatedItems.filter((i) => i.outcome === 'partial').length;
      const unmatchedCount = updatedItems.filter((i) => i.outcome === 'unmatched').length;
      return {
        ...prev,
        items: updatedItems,
        summary: {
          ...prev.summary,
          matchedCount,
          partialCount,
          unmatchedCount,
        },
      };
    });
  };

  const openFollowUpCount = gstExceptionFollowUps.filter(
    (f) => f.status !== 'resolved' && f.status !== 'written_off'
  ).length;
  const openSupplierCasesCount = gstSupplierFollowUps.filter(
    (c) => c.status !== 'reconciled'
  ).length;
  const openClarificationCount = gstItcClarifications.filter(
    (c) => c.status === 'open' || c.status === 'awaiting_client'
  ).length;

  return (
    <div className="space-y-5">
      {/* Workspace Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
        <div className="flex items-center gap-5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className={`pb-3 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'dashboard'
                ? 'border-teal-700 text-teal-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <LayoutDashboard className="w-4 h-4" />
            GST Dashboard
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ai_assistant')}
            className={`pb-3 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'ai_assistant'
                ? 'border-teal-700 text-teal-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <MessageSquareText className="w-4 h-4" />
            AI GST Assistant
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('reconcile')}
            className={`pb-3 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'reconcile'
                ? 'border-teal-700 text-teal-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <GitCompareArrows className="w-4 h-4" />
            GSTR-2B Recon
            <span className="text-xs font-mono text-slate-500">({gstReconciliations.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('exceptions')}
            className={`pb-3 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'exceptions'
                ? 'border-teal-700 text-teal-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <AlertTriangle className="w-4 h-4" />
            Exception Analysis
            {openFollowUpCount > 0 && (
              <span className="text-xs font-mono text-amber-700">({openFollowUpCount})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('itc')}
            className={`pb-3 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'itc'
                ? 'border-teal-700 text-teal-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Scale className="w-4 h-4" />
            ITC Tracking
            {openClarificationCount > 0 && (
              <span className="text-xs font-mono text-rose-700">({openClarificationCount})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('gstr1')}
            className={`pb-3 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'gstr1'
                ? 'border-teal-700 text-teal-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            GSTR-1 &amp; Sales
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('gstr3b')}
            className={`pb-3 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'gstr3b'
                ? 'border-teal-700 text-teal-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileCheck2 className="w-4 h-4" />
            GSTR-3B Comparison
            {gst3bSnapshots.length > 0 && (
              <span className="text-xs font-mono text-slate-500">({gst3bSnapshots.length})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('reports')}
            className={`pb-3 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'reports'
                ? 'border-teal-700 text-teal-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileBarChart2 className="w-4 h-4" />
            Reports &amp; Exports
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('followup')}
            className={`pb-3 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'followup'
                ? 'border-teal-700 text-teal-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Send className="w-4 h-4" />
            Supplier Follow-Up
            {openSupplierCasesCount > 0 && (
              <span className="text-xs font-mono text-amber-700">({openSupplierCasesCount})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('import')}
            className={`pb-3 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'import'
                ? 'border-teal-700 text-teal-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <UploadCloud className="w-4 h-4" />
            Data Import
            <span className="text-xs font-mono text-slate-500">({gstBatches.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('profiles')}
            className={`pb-3 text-sm font-medium border-b-2 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'profiles'
                ? 'border-teal-700 text-teal-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Building2 className="w-4 h-4" />
            GST Profiles
          </button>
        </div>
      </div>

      {quickError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800 flex items-center justify-between gap-3">
          <span>{quickError}</span>
          <button
            type="button"
            onClick={() => setQuickError(null)}
            className="text-xs font-medium text-rose-700 hover:text-rose-900 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {activeTab === 'dashboard' ? (
        <GstDashboardTab
          clients={clients}
          selectedClientId={preselectedClientId}
          onSelectClientId={setPreselectedClientId}
          selectedFy={selectedFy}
          onSelectFy={setSelectedFy}
          recon2b={sharedReconResult}
          reconGstr1={sharedGstr1Result}
          gstBatches={gstBatches}
          gstReconciliations={gstReconciliations}
          gstExceptionFollowUps={gstExceptionFollowUps}
          gstItcAdjustments={gstItcAdjustments}
          gstItcReviews={gstItcReviews}
          gstItcClarifications={gstItcClarifications}
          gst3bSnapshots={gst3bSnapshots}
          gstSupplierFollowUps={gstSupplierFollowUps}
          runningQuickRecon={runningQuickRecon}
          onRunQuickReconciliation={handleRunQuickReconciliation}
          onNavigateTab={(tab) => setActiveTab(tab)}
        />
      ) : activeTab === 'ai_assistant' ? (
        <GstAiAssistantTab
          clients={clients}
          firmSettings={firmSettings}
          reportProfile={gstReportProfile}
          selectedClientId={preselectedClientId}
          onSelectClientId={setPreselectedClientId}
          selectedFy={selectedFy}
          recon2b={sharedReconResult}
          reconGstr1={sharedGstr1Result}
          gstReconciliations={gstReconciliations}
          gst3bSnapshots={gst3bSnapshots}
          gstItcAdjustments={gstItcAdjustments}
          gstItcReviews={gstItcReviews}
          gstItcClarifications={gstItcClarifications}
          supplierCases={gstSupplierFollowUps}
          runningQuickRecon={runningQuickRecon}
          onRunQuickReconciliation={handleRunQuickReconciliation}
        />
      ) : activeTab === 'reconcile' ? (
        <GstReconciliationTab
          clients={clients}
          gstBatches={gstBatches}
          gstMatchCorrections={gstMatchCorrections}
          selectedFy={selectedFy}
          onSelectFy={setSelectedFy}
          preselectedClientId={preselectedClientId}
          preselectedGstin={preselectedGstin}
          onCreateReconciliation={onCreateReconciliation}
          onCreateMatchCorrection={onCreateMatchCorrection}
          onDeleteMatchCorrection={onDeleteMatchCorrection}
          onNavigateToImport={handleNavigateToImport}
          sharedResult={sharedReconResult}
          onSharedResultChange={setSharedReconResult}
          onSelectClientId={setPreselectedClientId}
        />
      ) : activeTab === 'exceptions' ? (
        <GstExceptionAnalysisTab
          clients={clients}
          selectedClientId={preselectedClientId}
          onSelectClientId={setPreselectedClientId}
          selectedFy={selectedFy}
          reconciliationResult={sharedReconResult}
          runningSample={runningQuickRecon}
          onRunQuickReconciliation={handleRunQuickReconciliation}
          gstReconciliations={gstReconciliations}
          followUps={gstExceptionFollowUps}
          onCreateFollowUp={onCreateExceptionFollowUp}
          onUpdateFollowUp={onUpdateExceptionFollowUp}
          onDeleteFollowUp={onDeleteExceptionFollowUp}
        />
      ) : activeTab === 'itc' ? (
        <GstItcAnalysisTab
          clients={clients}
          selectedClientId={preselectedClientId}
          onSelectClientId={setPreselectedClientId}
          selectedFy={selectedFy}
          reconciliationResult={sharedReconResult}
          runningSample={runningQuickRecon}
          onRunQuickReconciliation={handleRunQuickReconciliation}
          gstReconciliations={gstReconciliations}
          itcAdjustments={gstItcAdjustments}
          itcReviews={gstItcReviews}
          itcClarifications={gstItcClarifications}
          onCreateItcAdjustment={onCreateItcAdjustment}
          onUpdateItcAdjustment={onUpdateItcAdjustment}
          onDeleteItcAdjustment={onDeleteItcAdjustment}
          onUpsertItcReview={onUpsertItcReview}
          onCreateItcClarification={onCreateItcClarification}
          onUpdateItcClarification={onUpdateItcClarification}
          onDeleteItcClarification={onDeleteItcClarification}
        />
      ) : activeTab === 'gstr1' ? (
        <Gstr1ReconciliationTab
          clients={clients}
          gstBatches={gstBatches}
          selectedFy={selectedFy}
          onSelectFy={setSelectedFy}
          selectedClientId={preselectedClientId}
          onSelectClientId={setPreselectedClientId}
          sharedResult={sharedGstr1Result}
          onSharedResultChange={setSharedGstr1Result}
          onCreateReconciliation={onCreateReconciliation}
          onNavigateToImport={handleNavigateToImport}
        />
      ) : activeTab === 'gstr3b' ? (
        <Gstr3bComparisonTab
          clients={clients}
          gstBatches={gstBatches}
          selectedFy={selectedFy}
          onSelectFy={setSelectedFy}
          selectedClientId={preselectedClientId}
          onSelectClientId={setPreselectedClientId}
          gstr1Result={sharedGstr1Result}
          gstr2bResult={sharedReconResult}
          gst3bSnapshots={gst3bSnapshots}
          onUpsertSnapshot={onUpsertGst3bSnapshot}
          onDeleteSnapshot={onDeleteGst3bSnapshot}
        />
      ) : activeTab === 'reports' ? (
        <GstReportsExportTab
          clients={clients}
          firmSettings={firmSettings}
          reportProfile={gstReportProfile}
          selectedClientId={preselectedClientId}
          onSelectClientId={setPreselectedClientId}
          selectedFy={selectedFy}
          onSelectFy={setSelectedFy}
          recon2b={sharedReconResult}
          reconGstr1={sharedGstr1Result}
          gstBatches={gstBatches}
          gst3bSnapshots={gst3bSnapshots}
          itcAdjustments={gstItcAdjustments}
          itcReviews={gstItcReviews}
          itcClarifications={gstItcClarifications}
          supplierCases={gstSupplierFollowUps}
          runningQuickRecon={runningQuickRecon}
          onRunQuickReconciliation={handleRunQuickReconciliation}
          runningQuickGstr1={runningQuickGstr1}
          onRunQuickGstr1Reconciliation={handleRunQuickGstr1Reconciliation}
          onSaveReportProfile={onSaveGstReportProfile}
        />
      ) : activeTab === 'followup' ? (
        <GstSupplierFollowUpTab
          clients={clients}
          firmSettings={firmSettings}
          reportProfile={gstReportProfile}
          selectedClientId={preselectedClientId}
          onSelectClientId={setPreselectedClientId}
          selectedFy={selectedFy}
          recon2b={sharedReconResult}
          runningQuickRecon={runningQuickRecon}
          onRunQuickReconciliation={handleRunQuickReconciliation}
          supplierCases={gstSupplierFollowUps}
          onCreateCase={onCreateSupplierFollowUpCase}
          onUpdateCase={onUpdateSupplierFollowUpCase}
          onDeleteCase={onDeleteSupplierFollowUpCase}
          onMarkReconInvoiceResolved={handleMarkReconInvoiceResolved}
          currentActorName={currentActorName}
        />
      ) : activeTab === 'profiles' ? (
        <GstProfilesTab
          clients={clients}
          gstBatches={gstBatches}
          gstReconciliations={gstReconciliations}
          selectedFy={selectedFy}
          onSelectFy={setSelectedFy}
          onCreateClient={onCreateClient}
          onUpdateClient={onUpdateClient}
          onCreateReconciliation={onCreateReconciliation}
          onUpdateReconciliationStatus={onUpdateReconciliationStatus}
          onDeleteReconciliation={onDeleteReconciliation}
          onNavigateToImport={handleNavigateToImport}
        />
      ) : (
        <GstDataImportTab
          clients={clients}
          gstBatches={gstBatches}
          gstTemplates={gstTemplates}
          selectedFy={selectedFy}
          onSelectFy={setSelectedFy}
          preselectedClientId={preselectedClientId}
          preselectedGstin={preselectedGstin}
          onCreateGstBatch={onCreateGstBatch}
          onDeleteGstBatch={onDeleteGstBatch}
          onCreateGstTemplate={onCreateGstTemplate}
          onDeleteGstTemplate={onDeleteGstTemplate}
        />
      )}
    </div>
  );
};
