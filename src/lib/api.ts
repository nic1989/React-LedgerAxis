import { auth } from './firebase';
import type { AiDocumentAnalysis } from '../types';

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


