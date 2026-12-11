import { auth } from './firebase';
import type {
  AiDocumentAnalysis,
  GstDatasetType,
  GstFailedRowSummary,
  GstInvoiceRecord,
  GstMatchCorrection,
  GstNormalizedRowPreview,
  Gstr1ReconciliationResult,
  Gstr1ReconciliationRules,
  GstReconciledItem,
  GstReconciliationResult,
  GstReconciliationRules,
  GstAiAssistantResponse,
  GstAiChatTurn,
  GstAiContextSnapshot,
  GstRegistration,
  GstReportExportPayload,
} from '../types';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to perform this action.');
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
  };
}

export interface UploadedFileMeta {
  storagePath: string;
  originalName: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
}

export async function uploadFileToServer(file: File, clientId: string): Promise<UploadedFileMeta> {
  const headers = await getAuthHeaders();
  const formData = new FormData();
  formData.append('clientId', clientId);
  formData.append('file', file);

  const resp = await fetch('/api/files/upload', {
    method: 'POST',
    headers,
    body: formData,
  });

  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({ error: 'Upload failed' }));
    throw new Error(errBody.error || 'File upload failed.');
  }
  return (await resp.json()) as UploadedFileMeta;
}

export async function downloadStoredFile(storagePath: string, fileName: string, inline = false): Promise<void> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams({
    storagePath,
    fileName,
    inline: inline ? 'true' : 'false',
  });
  const resp = await fetch(`/api/files/download?${qs.toString()}`, { headers });
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({ error: 'Download failed' }));
    throw new Error(errBody.error || 'Failed to download file.');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function fetchStoredFileBlobUrl(storagePath: string, fileName: string): Promise<string> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams({ storagePath, fileName, inline: 'true' });
  const resp = await fetch(`/api/files/download?${qs.toString()}`, { headers });
  if (!resp.ok) throw new Error('Unable to preview document.');
  const blob = await resp.blob();
  return URL.createObjectURL(blob);
}

export async function exportDocumentsAsZip(
  archiveName: string,
  items: Array<{ storagePath: string; folderPath: string; fileName: string }>
): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/files/export-zip', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ archiveName, items }),
  });

  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({ error: 'ZIP export failed' }));
    throw new Error(errBody.error || 'Failed to export ZIP archive.');
  }

  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = archiveName.endsWith('.zip') ? archiveName : `${archiveName}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function downloadClientExcelTemplate(): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/clients/excel-template', { headers });
  if (!resp.ok) throw new Error('Failed to download Excel template.');
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'LedgerAxis_Client_Import_Template.xlsx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export interface ImportedExcelClientRow {
  rowNumber: number;
  name: string;
  entityType: 'Individual' | 'Proprietorship' | 'Partnership' | 'LLP' | 'Company';
  category: 'Individual' | 'Business' | 'Company' | 'Startup' | 'NRI' | 'Trust' | 'HUF';
  pan: string;
  tan: string;
  cin: string;
  gstin: string;
  state: string;
  primaryEmail: string;
  phone: string;
  city: string;
  responsibleCaName: string;
  notes: string;
}

export async function parseClientExcelImport(file: File): Promise<{ totalRows: number; rows: ImportedExcelClientRow[] }> {
  const headers = await getAuthHeaders();
  const formData = new FormData();
  formData.append('file', file);
  const resp = await fetch('/api/clients/import-excel', {
    method: 'POST',
    headers,
    body: formData,
  });
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({ error: 'Excel import failed' }));
    throw new Error(errBody.error || 'Failed to parse Excel spreadsheet.');
  }
  return (await resp.json()) as { totalRows: number; rows: ImportedExcelClientRow[] };
}

export async function analyzeDocumentWithAi(params: {
  storagePath: string;
  mimeType: string;
  fileName: string;
  expectedClient: { name: string; pan: string; gstins: string[] };
  existingInvoices: Array<{ docId: string; fileName: string; invoiceNumber?: string }>;
}): Promise<AiDocumentAnalysis> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/ai/analyze-document', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({ error: 'AI analysis failed' }));
    throw new Error(errBody.error || 'AI document verification failed.');
  }
  return (await resp.json()) as AiDocumentAnalysis;
}

export interface DocumentShareLink {
  token: string;
  shareUrl?: string;
  storagePath?: string;
  fileName?: string;
  expiresAt: string;
  allowDownload: boolean;
  createdAt?: string;
  revoked?: boolean;
}

export async function createDocumentShareLink(params: {
  storagePath: string;
  fileName: string;
  mimeType: string;
  clientId: string;
  documentId: string;
  expiresInHours: number;
  allowDownload: boolean;
}): Promise<DocumentShareLink> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/shares', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({ error: 'Failed to create share link' }));
    throw new Error(errBody.error || 'Failed to create share link.');
  }
  return (await resp.json()) as DocumentShareLink;
}

export async function listDocumentShareLinks(documentId: string): Promise<DocumentShareLink[]> {
  const headers = await getAuthHeaders();
  const resp = await fetch(`/api/shares/document/${encodeURIComponent(documentId)}`, { headers });
  if (!resp.ok) return [];
  const data = (await resp.json()) as { shares: DocumentShareLink[] };
  return data.shares || [];
}

export async function revokeDocumentShareLink(token: string): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch(`/api/shares/${encodeURIComponent(token)}/revoke`, {
    method: 'POST',
    headers,
  });
  if (!resp.ok) throw new Error('Failed to revoke share link.');
}

export async function seedSampleFileOnServer(
  clientId: string,
  fileName: string,
  content: string
): Promise<{ storagePath: string; fileSize: number; sha256: string }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/files/seed-sample', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ clientId, fileName, content }),
  });
  if (!resp.ok) {
    throw new Error('Failed to create sample file on server.');
  }
  return (await resp.json()) as { storagePath: string; fileSize: number; sha256: string };
}

export interface CommunicationIntegrationStatus {
  whatsappConfigured: boolean;
  emailConfigured: boolean;
  webhookConfigured: boolean;
  whatsappApiVersion: string;
}

export async function fetchCommunicationStatus(): Promise<CommunicationIntegrationStatus> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/communications/status', { headers });
  if (!resp.ok) {
    return {
      whatsappConfigured: false,
      emailConfigured: false,
      webhookConfigured: false,
      whatsappApiVersion: 'v21.0',
    };
  }
  return (await resp.json()) as CommunicationIntegrationStatus;
}

export interface OutboundDispatchPayload {
  clientId: string;
  clientName: string;
  channel: 'whatsapp' | 'email';
  recipient: string;
  subject?: string;
  messageBody: string;
  language: 'en' | 'hi' | 'gu';
  consentVerified: boolean;
  metaTemplateName?: string;
  templateParams?: string[];
}

export interface OutboundDispatchResult {
  clientId: string;
  channel: 'whatsapp' | 'email';
  providerMode: 'whatsapp_cloud_api' | 'resend_email' | 'sandbox_preview';
  providerMessageId: string;
  deliveryStatus: 'queued' | 'sent' | 'failed' | 'consent_skipped';
  errorMessage: string;
  waDeepLink?: string;
}

export async function dispatchCommunicationsBatch(
  messages: OutboundDispatchPayload[]
): Promise<OutboundDispatchResult[]> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/communications/send', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ messages }),
  });
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({ error: 'Dispatch failed' }));
    throw new Error(errBody.error || 'Failed to dispatch communications.');
  }
  const data = (await resp.json()) as { results: OutboundDispatchResult[] };
  return data.results || [];
}

export interface WhatsAppWebhookEventItem {
  id: string;
  type: 'status' | 'reply';
  providerMessageId: string;
  fromPhone: string;
  status?: 'sent' | 'delivered' | 'read' | 'failed';
  replyText?: string;
  timestamp: string;
}

export async function fetchWhatsAppWebhookEvents(): Promise<WhatsAppWebhookEventItem[]> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/communications/webhook-events', { headers });
  if (!resp.ok) return [];
  const data = (await resp.json()) as { events: WhatsAppWebhookEventItem[] };
  return data.events || [];
}

// ============================================================================
// A7: PDF INVOICE DOWNLOAD
// ============================================================================

export async function downloadInvoicePdf(params: {
  invoice: Record<string, unknown>;
  client?: Record<string, unknown> | null;
  firm?: Record<string, unknown> | null;
}): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/invoices/pdf', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({ error: 'PDF generation failed' }));
    throw new Error(errBody.error || 'Failed to generate invoice PDF.');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const invNum = String(params.invoice.invoiceNumber || 'Invoice').replace(/[/\\]/g, '-');
  const a = document.createElement('a');
  a.href = url;
  a.download = `Invoice_${invNum}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ============================================================================
// A9: TOTP 2FA, CLIENT DATA EXPORT & ENCRYPTED BACKUPS
// ============================================================================

export interface TotpStatus {
  enabled: boolean;
  verifiedAt: string;
  persistentKeyConfigured: boolean;
}

export interface TotpSetupPayload {
  secretBase32: string;
  otpauthUri: string;
  issuer: string;
  accountName: string;
}

export async function fetchTotpStatus(): Promise<TotpStatus> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/security/totp/status', { headers });
  if (!resp.ok) {
    return { enabled: false, verifiedAt: '', persistentKeyConfigured: false };
  }
  return (await resp.json()) as TotpStatus;
}

export async function startTotpSetup(): Promise<TotpSetupPayload> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/security/totp/setup', {
    method: 'POST',
    headers,
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Failed to initialize 2FA' }));
    throw new Error(err.error || 'Failed to initialize 2FA.');
  }
  return (await resp.json()) as TotpSetupPayload;
}

export async function verifyTotpSetupCode(code: string): Promise<{ verified: boolean; enabled: boolean; verifiedAt: string }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/security/totp/verify', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Verification failed' }));
    throw new Error(err.error || 'Invalid authenticator code.');
  }
  return (await resp.json()) as { verified: boolean; enabled: boolean; verifiedAt: string };
}

export async function disableTotp2fa(): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/security/totp/disable', {
    method: 'POST',
    headers,
  });
  if (!resp.ok) throw new Error('Failed to disable 2FA.');
}

export async function exportClientFullDataZip(payload: {
  client: Record<string, unknown>;
  documents: unknown[];
  requests: unknown[];
  complianceItems: unknown[];
  invoices: unknown[];
  queries: unknown[];
  fileItems: Array<{ storagePath: string; fileName: string; financialYear?: string }>;
}): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/admin/export-client-data', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Export failed' }));
    throw new Error(err.error || 'Client data export failed.');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const code = String(payload.client.clientCode || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_');
  const a = document.createElement('a');
  a.href = url;
  a.download = `ClientDataExport_${code}_${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export interface BackupSnapshotMeta {
  fileName: string;
  sizeBytes: number;
  sha256: string;
  encrypted: boolean;
  createdAt: string;
}

export async function createFirmBackupSnapshot(params: {
  firmId: string;
  firmName: string;
  encrypted: boolean;
  snapshot: Record<string, unknown>;
}): Promise<BackupSnapshotMeta> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/admin/backups/create', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Backup failed' }));
    throw new Error(err.error || 'Failed to create firm backup.');
  }
  return (await resp.json()) as BackupSnapshotMeta;
}

export async function listFirmBackups(): Promise<BackupSnapshotMeta[]> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/admin/backups/list', { headers });
  if (!resp.ok) return [];
  const data = (await resp.json()) as { backups: BackupSnapshotMeta[] };
  return data.backups || [];
}

export async function downloadFirmBackup(fileName: string): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch(`/api/admin/backups/download/${encodeURIComponent(fileName)}`, { headers });
  if (!resp.ok) throw new Error('Failed to download backup snapshot.');
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ============================================================================
// B1 & B2: GST CLIENT EXCEL & GST DATA IMPORT / BACKGROUND JOBS API
// ============================================================================


export interface ImportedGstClientExcelRow {
  rowNumber: number;
  legalName: string;
  tradeName: string;
  entityType: 'Individual' | 'Proprietorship' | 'Partnership' | 'LLP' | 'Company';
  pan: string;
  gstRegistrations: GstRegistration[];
  state: string;
  natureOfBusiness: string;
  primaryEmail: string;
  phone: string;
  city: string;
  responsibleCaName: string;
  validationErrors: string[];
}

export async function downloadGstClientExcelTemplate(): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/clients/excel-template', { headers });
  if (!resp.ok) throw new Error('Failed to download GST client Excel template.');
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'LedgerAxis_GST_Clients_Template.xlsx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function parseGstClientExcelImport(
  file: File
): Promise<{ totalRows: number; rows: ImportedGstClientExcelRow[] }> {
  const headers = await getAuthHeaders();
  const formData = new FormData();
  formData.append('file', file);
  const resp = await fetch('/api/gst/clients/import-excel', {
    method: 'POST',
    headers,
    body: formData,
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Excel import failed' }));
    throw new Error(err.error || 'Failed to parse GST client Excel file.');
  }
  return (await resp.json()) as { totalRows: number; rows: ImportedGstClientExcelRow[] };
}

export async function downloadSampleGstFile(datasetType: GstDatasetType): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch(`/api/gst/sample-file/${encodeURIComponent(datasetType)}`, { headers });
  if (!resp.ok) throw new Error('Failed to download sample GST file.');
  const cd = resp.headers.get('Content-Disposition') || '';
  const match = cd.match(/filename="([^"]+)"/);
  const fileName = match?.[1] || `Sample_${datasetType}.csv`;
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export interface StagedGstFilePreview {
  stagedId: string;
  fileName: string;
  fileFormat: 'xlsx' | 'csv' | 'json';
  fileSize: number;
  fileSha256: string;
  storagePath: string;
  detectedDatasetType: GstDatasetType;
  detectedGstin: string;
  detectedPeriod: string;
  headers: string[];
  autoColumnMapping: Record<string, string>;
  totalRows: number;
  validRows: number;
  failedRowsCount: number;
  duplicateRowsCount: number;
  totals: {
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
    totalValue: number;
  };
  sampleRawRows: Array<Record<string, string>>;
  previewValidRows: GstNormalizedRowPreview[];
  previewFailedRows: GstFailedRowSummary[];
  createdAt: string;
}

export async function uploadAndPreviewGstFiles(files: File[]): Promise<{
  files: StagedGstFilePreview[];
  errors: Array<{ fileName: string; error: string }>;
}> {
  const headers = await getAuthHeaders();
  const formData = new FormData();
  for (const f of files) {
    formData.append('files', f);
  }
  const resp = await fetch('/api/gst/preview', {
    method: 'POST',
    headers,
    body: formData,
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Preview failed' }));
    throw new Error(err.error || 'Failed to parse and preview uploaded GST files.');
  }
  return (await resp.json()) as {
    files: StagedGstFilePreview[];
    errors: Array<{ fileName: string; error: string }>;
  };
}

export async function revalidateStagedGstFile(params: {
  stagedId: string;
  columnMapping: Record<string, string>;
  datasetType: GstDatasetType;
}): Promise<StagedGstFilePreview> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/revalidate', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Revalidation failed' }));
    throw new Error(err.error || 'Failed to revalidate column mapping.');
  }
  return (await resp.json()) as StagedGstFilePreview;
}

export interface GstBackgroundJobState {
  jobId: string;
  stagedId: string;
  clientId: string;
  clientName: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  datasetType: GstDatasetType;
  fileName: string;
  fileFormat: 'xlsx' | 'csv' | 'json';
  fileSize: number;
  fileSha256: string;
  storagePath: string;
  templateName: string;
  columnMapping: Record<string, string>;
  stage: 'queued' | 'parsing' | 'validating' | 'finalizing' | 'completed' | 'completed_with_errors' | 'failed';
  progressPct: number;
  processedRows: number;
  totalRows: number;
  validRows: number;
  failedRowsCount: number;
  duplicateRowsCount: number;
  totals: {
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
    totalValue: number;
  };
  validRowSamples: GstNormalizedRowPreview[];
  failedRowSamples: GstFailedRowSummary[];
  failedCsvPath: string;
  normalizedJsonPath: string;
  errorMessage: string;
  createdAt: string;
  completedAt: string;
}

export async function startGstBackgroundJob(params: {
  stagedId: string;
  clientId: string;
  clientName: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  datasetType: GstDatasetType;
  columnMapping: Record<string, string>;
  templateName: string;
}): Promise<GstBackgroundJobState> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/jobs/start', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Job start failed' }));
    throw new Error(err.error || 'Failed to start GST background import job.');
  }
  return (await resp.json()) as GstBackgroundJobState;
}

export async function fetchGstBackgroundJob(jobId: string): Promise<GstBackgroundJobState> {
  const headers = await getAuthHeaders();
  const resp = await fetch(`/api/gst/jobs/${encodeURIComponent(jobId)}`, { headers });
  if (!resp.ok) throw new Error('Failed to fetch background job status.');
  return (await resp.json()) as GstBackgroundJobState;
}

export async function listGstBackgroundJobs(): Promise<GstBackgroundJobState[]> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/jobs', { headers });
  if (!resp.ok) return [];
  const data = (await resp.json()) as { jobs: GstBackgroundJobState[] };
  return data.jobs || [];
}

export async function downloadGstJobFailedCsv(jobId: string): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch(`/api/gst/jobs/${encodeURIComponent(jobId)}/failed-csv`, { headers });
  if (!resp.ok) throw new Error('Failed rows report not available for this import.');
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `FailedRows_${jobId}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function downloadGstJobNormalizedJson(jobId: string): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch(`/api/gst/jobs/${encodeURIComponent(jobId)}/normalized-json`, { headers });
  if (!resp.ok) throw new Error('Normalized dataset not available for this import.');
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Normalized_${jobId}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ============================================================================
// B3 & B4: GSTR-2B VS PURCHASE REGISTER RECONCILIATION API
// ============================================================================

export async function runGstReconciliationApi(params: {
  clientId: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  portalBatchIds: string[];
  booksBatchIds: string[];
  portalJobIds: string[];
  booksJobIds: string[];
  portalFallbackRows: GstNormalizedRowPreview[];
  booksFallbackRows: GstNormalizedRowPreview[];
  useSampleDataset?: boolean;
  rules: GstReconciliationRules;
  savedCorrections: GstMatchCorrection[];
}): Promise<GstReconciliationResult> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/reconcile', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Reconciliation failed' }));
    throw new Error(err.error || 'Failed to run GSTR-2B vs Purchase Register reconciliation.');
  }
  return (await resp.json()) as GstReconciliationResult;
}

export async function buildManualGstMatchApi(params: {
  portalRows: GstInvoiceRecord[];
  booksRows: GstInvoiceRecord[];
  rules: GstReconciliationRules;
  note?: string;
}): Promise<GstReconciledItem> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/reconcile/manual-match', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Manual match failed' }));
    throw new Error(err.error || 'Failed to evaluate manual invoice match.');
  }
  const data = (await resp.json()) as { item: GstReconciledItem };
  return data.item;
}

export async function exportGstReconciliationExcel(
  result: GstReconciliationResult,
  clientName: string
): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/reconcile/export-excel', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ result, clientName }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Export failed' }));
    throw new Error(err.error || 'Failed to export reconciliation workbook.');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `GSTR2B_Reconciliation_${clientName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${result.returnPeriod}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportGstExceptionAnalysisExcel(
  payload: Record<string, unknown>,
  clientName: string,
  returnPeriod: string
): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/exceptions/export-excel', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Export failed' }));
    throw new Error(err.error || 'Failed to export exception analysis workbook.');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `GSTR2B_Exceptions_${clientName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${returnPeriod}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportGstItcAnalysisExcel(
  payload: Record<string, unknown>,
  clientName: string,
  returnPeriod: string
): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/itc/export-excel', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Export failed' }));
    throw new Error(err.error || 'Failed to export ITC analysis workbook.');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `GST_ITC_Analysis_${clientName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${returnPeriod}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function runGstr1ReconciliationApi(payload: {
  clientId: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  gstr1BatchIds: string[];
  salesBatchIds: string[];
  gstr1JobIds: string[];
  salesJobIds: string[];
  gstr1FallbackRows: GstNormalizedRowPreview[];
  salesFallbackRows: GstNormalizedRowPreview[];
  useSampleDataset?: boolean;
  rules?: Partial<Gstr1ReconciliationRules>;
}): Promise<Gstr1ReconciliationResult> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/gstr1/reconcile', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'GSTR-1 reconciliation failed' }));
    throw new Error(err.error || 'Failed to run GSTR-1 vs Sales Register reconciliation.');
  }
  return (await resp.json()) as Gstr1ReconciliationResult;
}

export async function exportGstr1ReconciliationExcel(
  result: Gstr1ReconciliationResult,
  clientName: string
): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/gstr1/export-excel', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ result, clientName }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Export failed' }));
    throw new Error(err.error || 'Failed to export GSTR-1 reconciliation workbook.');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `GSTR1_Sales_Recon_${clientName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${result.returnPeriod}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportGstr3bComparisonExcel(
  payload: Record<string, unknown>,
  clientName: string,
  returnPeriod: string
): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/gstr3b/export-excel', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Export failed' }));
    throw new Error(err.error || 'Failed to export GSTR-3B comparison workbook.');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `GSTR3B_Comparison_${clientName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${returnPeriod}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportBrandedGstReportPdf(
  payload: GstReportExportPayload
): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/reports/export-pdf', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'PDF export failed' }));
    throw new Error(err.error || 'Failed to export GST PDF report.');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeClient = (payload.client.name || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_');
  a.download = `GST_${payload.reportKind}_${safeClient}_${payload.returnPeriod}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportBrandedGstReportExcel(
  payload: GstReportExportPayload
): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/reports/export-excel', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Excel export failed' }));
    throw new Error(err.error || 'Failed to export GST Excel report.');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeClient = (payload.client.name || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_');
  a.download = `GST_${payload.reportKind}_${safeClient}_${payload.returnPeriod}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportSupplierMismatchPack(
  format: 'pdf' | 'excel',
  supplierName: string,
  payload: GstReportExportPayload
): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/supplier-followup/export-pack', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ format, supplierName, payload }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Export failed' }));
    throw new Error(err.error || 'Failed to export supplier mismatch pack.');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeSup = (supplierName || 'Supplier').replace(/[^a-zA-Z0-9_-]/g, '_');
  a.download = `Supplier_Mismatch_Pack_${safeSup}_${payload.returnPeriod}.${format === 'excel' ? 'xlsx' : 'pdf'}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function askGstAiAssistantApi(params: {
  question: string;
  conversationHistory: GstAiChatTurn[];
  contextSnapshot: GstAiContextSnapshot;
}): Promise<GstAiAssistantResponse> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/gst/ai-assistant', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'GST AI assistant request failed.' }));
    throw new Error(err.error || 'Failed to get response from GST AI assistant.');
  }
  return (await resp.json()) as GstAiAssistantResponse;
}






