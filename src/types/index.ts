import type { Timestamp } from 'firebase/firestore';

export type EntityType = 'Individual' | 'Proprietorship' | 'Partnership' | 'LLP' | 'Company';
export type ClientCategory = 'Individual' | 'Business' | 'Company' | 'Startup' | 'NRI' | 'Trust' | 'HUF';
export type ClientStatus = 'active' | 'archived';
export type UserRole = 'owner' | 'admin' | 'ca' | 'manager' | 'employee' | 'client';
export type FirmAccessRole = 'owner' | 'admin' | 'ca' | 'manager' | 'employee';
export type RequestedAccountRole = 'client' | 'ca';
export type RequestCategory = 'GST' | 'ITR' | 'TDS' | 'Audit' | 'ROC' | 'Custom';
export type DocumentRequestStatus = 'pending' | 'partial' | 'submitted' | 'in_review' | 'approved' | 'rejected';
export type DocumentStatus = 'pending' | 'approved' | 'rejected' | 'additional_requested';
export type DocumentDirection = 'client_upload' | 'firm_report';
export type DocumentAccessLevel = 'all_staff' | 'managers_only' | 'owner_only';
export type ComplianceType = 'GST' | 'ITR' | 'TDS' | 'Audit' | 'ROC' | 'Advance Tax' | 'Custom';
export type ComplianceStatus = 'upcoming' | 'in_progress' | 'pending_docs' | 'filed' | 'overdue';
export type ComplianceRecurrence = 'none' | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly';
export type InvoiceStatus = 'draft' | 'unpaid' | 'partially_paid' | 'paid' | 'overdue';
export type BillingCycle = 'one_time' | 'monthly' | 'quarterly' | 'yearly';
export type GstType = 'CGST_SGST' | 'IGST' | 'EXEMPT';
export type QueryCategory = 'GST' | 'ITR' | 'TDS' | 'Audit' | 'ROC' | 'Billing' | 'General';
export type QueryPriority = 'low' | 'normal' | 'high';
export type QueryStatus = 'open' | 'in_progress' | 'resolved';
export type CommunicationLanguage = 'en' | 'hi' | 'gu';
export type CommunicationChannel = 'whatsapp' | 'email' | 'in_app';
export type CommunicationEventType =
  | 'document_request'
  | 'document_reminder'
  | 'document_rejected'
  | 'filing_completed'
  | 'payment_reminder'
  | 'advance_tax_reminder'
  | 'custom';
export type DeliveryStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'replied' | 'failed' | 'consent_skipped';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in_progress' | 'pending_approval' | 'approved' | 'completed' | 'blocked';
export type TaskRecurrence = 'none' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export type TaskApprovalStatus = 'not_required' | 'pending' | 'approved' | 'changes_requested';
export type StaffRole = 'Partner' | 'Manager' | 'Senior CA' | 'Article Assistant' | 'Tax Executive' | 'Audit Executive';
export type StaffDepartment = 'GST' | 'Direct Tax' | 'Audit & Assurance' | 'ROC & Corporate' | 'Advisory' | 'Practice Admin';

export interface GstRegistration {
  gstin: string;
  legalName?: string;
  tradeName?: string;
  state: string;
  stateCode?: string;
  registrationType:
    | 'Regular'
    | 'Composition'
    | 'ISD'
    | 'SEZ'
    | 'Casual'
    | 'Non-Resident'
    | 'TDS'
    | 'TCS';
  frequency: 'Monthly' | 'Quarterly (QRMP)';
  registrationDate?: string;
  isPrimary?: boolean;
  active: boolean;
}

export interface GstTaxConfig {
  itcClaimRule: 'strict_2b' | 'provisional_allowed' | 'books_only';
  amountTolerance: number;
  dateToleranceDays: number;
  reverseChargeApplicable: boolean;
  eInvoiceMandatory: boolean;
  eInvoiceTurnoverBand: 'below_5cr' | '5cr_to_50cr' | 'above_50cr';
  eWayBillThreshold: number;
  flagBlockedCredit17_5: boolean;
  compositionRate: number;
  defaultHsnCodes: string;
  notes: string;
}

export interface AuthorizedRepresentative {
  name: string;
  designation: string;
  email: string;
  phone: string;
  din: string;
}

export interface PortalUser {
  name: string;
  email: string;
  role: 'Primary Owner' | 'Director' | 'Finance Manager' | 'Accountant';
  active: boolean;
}

export interface FinancialYearRecord {
  fy: string;
  itrStatus: 'Pending' | 'In Progress' | 'Filed' | 'Not Applicable';
  gstStatus: 'Regular' | 'Pending' | 'Reconciled' | 'Not Applicable';
  tdsStatus: 'Pending' | 'Filed' | 'Not Applicable';
  auditApplicable: boolean;
  rocStatus: 'Pending' | 'Filed' | 'Not Applicable';
  turnoverBand: string;
}

export interface Client {
  id: string;
  clientCode: string;
  name: string;
  legalName?: string;
  tradeName?: string;
  natureOfBusiness?: string;
  entityType: EntityType;
  category: ClientCategory;
  status: ClientStatus;
  pan: string;
  tan: string;
  cin: string;
  otherRegistrations: string;
  gstRegistrations: GstRegistration[];
  gstTaxConfig?: GstTaxConfig;
  primaryEmail: string;
  phone: string;
  whatsappNumber?: string;
  whatsappOptIn?: boolean;
  whatsappConsentDate?: string;
  whatsappConsentSource?: string;
  preferredLanguage?: CommunicationLanguage;
  address: string;
  city: string;
  state: string;
  responsibleCaName: string;
  responsibleCaEmail: string;
  authorizedReps: AuthorizedRepresentative[];
  portalUserEmails: string[];
  portalUsers: PortalUser[];
  fyRecords: FinancialYearRecord[];
  notes: string;
  instructions: string;
  portalAccessToken: string;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface TemplateChecklistItem {
  title: string;
  docType: string;
  required: boolean;
  instructions: string;
}

export interface RequestTemplate {
  id: string;
  name: string;
  category: RequestCategory;
  description: string;
  isSystem: boolean;
  items: TemplateChecklistItem[];
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface RequestChecklistItem {
  id: string;
  title: string;
  docType: string;
  required: boolean;
  status: 'missing' | 'uploaded' | 'approved' | 'rejected' | 'additional_requested';
  latestDocumentId: string;
  reviewerNote: string;
}

export interface DocumentRequest {
  id: string;
  clientId: string;
  clientName: string;
  portalUserEmails: string[];
  title: string;
  category: RequestCategory;
  templateId: string;
  financialYear: string;
  month: string;
  dueDate: string;
  status: DocumentRequestStatus;
  instructions: string;
  requiredItems: RequestChecklistItem[];
  completenessScore: number;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface DocumentVersionEntry {
  version: number;
  storagePath: string;
  fileName: string;
  fileSize: number;
  sha256: string;
  uploadedAt: string;
  uploadedByName: string;
}

export interface AiDocumentAnalysis {
  status: 'not_analyzed' | 'analyzing' | 'completed' | 'error';
  detectedType: string;
  suggestedCategory: string;
  extractedPan: string;
  extractedGstin: string;
  extractedInvoiceNumber: string;
  extractedDate: string;
  extractedAmount: string;
  extractedPartyName: string;
  summary: string;
  clarityScore: number;
  isBlurred: boolean;
  isIncomplete: boolean;
  missingPagesSuspected: boolean;
  missingPagesNote: string;
  mismatchDetected: boolean;
  mismatchDetails: string;
  isDuplicate: boolean;
  duplicateOfDocId: string;
  completenessScore: number;
  analyzedAt: string;
}

export interface ClientDocument {
  id: string;
  clientId: string;
  clientName: string;
  portalUserEmails: string[];
  requestId: string;
  requestItemId: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  storagePath: string;
  sha256: string;
  category: string;
  documentType: string;
  direction: DocumentDirection;
  financialYear: string;
  month: string;
  status: DocumentStatus;
  reviewerNote: string;
  version: number;
  versionHistory: DocumentVersionEntry[];
  aiAnalysis: AiDocumentAnalysis;
  accessLevel?: DocumentAccessLevel;
  uploadedBy: string;
  uploadedByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ComplianceItem {
  id: string;
  clientId: string;
  clientName: string;
  portalUserEmails: string[];
  financialYear: string;
  period: string;
  complianceType: ComplianceType;
  returnSubType?: string;
  customTypeName?: string;
  title: string;
  dueDate: string;
  originalDueDate?: string;
  holidayAdjusted?: boolean;
  recurrence?: ComplianceRecurrence;
  officialCircularRef?: string;
  linkedTaskId?: string;
  notes?: string;
  status: ComplianceStatus;
  acknowledgementNo: string;
  filedDate: string;
  assignedTo: string;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ComplianceConfig {
  id: string;
  configType: 'due_date_rule' | 'holiday' | 'custom_type';
  name: string;
  category: string;
  returnSubType?: string;
  frequency?: ComplianceRecurrence;
  dueDay?: number;
  dueMonth?: number;
  holidayDate?: string;
  holidayScope?: string;
  shiftOnHoliday?: boolean;
  officialSourceRef?: string;
  lastVerifiedDate?: string;
  description?: string;
  active: boolean;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface InvoiceLineItem {
  id: string;
  description: string;
  sacCode: string;
  quantity: number;
  rate: number;
  taxableAmount: number;
  gstRate: number;
}

export interface InvoicePaymentRecord {
  id: string;
  amount: number;
  date: string;
  method: string;
  referenceNo: string;
  note: string;
  recordedBy: string;
}

export interface Invoice {
  id: string;
  clientId: string;
  clientName: string;
  portalUserEmails: string[];
  invoiceNumber: string;
  financialYear: string;
  issueDate: string;
  dueDate: string;
  serviceDescription: string;
  lineItems?: InvoiceLineItem[];
  gstEnabled?: boolean;
  gstRate?: number;
  gstType?: GstType;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  clientGstin?: string;
  placeOfSupply?: string;
  billingCycle?: BillingCycle;
  feeStructureId?: string;
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
  creditAdjusted?: number;
  paidAmount: number;
  payments?: InvoicePaymentRecord[];
  reminderCount?: number;
  lastReminderAt?: string;
  notes?: string;
  status: InvoiceStatus;
  paymentMethod: string;
  paidDate: string;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ClientFeeStructure {
  id: string;
  clientId: string;
  clientName: string;
  title: string;
  serviceCategory: 'GST' | 'ITR' | 'TDS' | 'Audit' | 'ROC' | 'Retainer' | 'Advisory';
  billingCycle: BillingCycle;
  baseFee: number;
  gstEnabled: boolean;
  gstRate: number;
  gstType: GstType;
  sacCode: string;
  nextBillingDate: string;
  autoGenerateReminder: boolean;
  active: boolean;
  notes: string;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CreditNote {
  id: string;
  creditNoteNumber: string;
  clientId: string;
  clientName: string;
  invoiceId: string;
  invoiceNumber: string;
  financialYear: string;
  issueDate: string;
  reason: string;
  baseAmount: number;
  gstAmount: number;
  totalCredit: number;
  status: 'issued' | 'applied' | 'cancelled';
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface DocumentPermissions {
  canViewSensitive: boolean;
  canApprove: boolean;
  canDelete: boolean;
  canShare: boolean;
}

export interface AdminAccessRecord {
  uid: string;
  email: string;
  name: string;
  role: FirmAccessRole;
  firmId?: string;
  allowedClientIds?: string[];
  documentPermissions?: DocumentPermissions;
  createdAt: Timestamp | null;
}

export interface FirmSettings {
  id: string;
  firmId: string;
  firmName: string;
  firmGstin: string;
  firmPan: string;
  firmAddress: string;
  firmCity: string;
  firmState: string;
  firmEmail: string;
  firmPhone: string;
  bankDetails: string;
  invoicePrefix: string;
  defaultGstRate: number;
  require2faForStaff: boolean;
  sessionTimeoutMinutes: number;
  dataRetentionYears: number;
  autoDeleteArchivedAfterDays: number;
  backupFrequency: 'daily' | 'weekly' | 'manual';
  lastBackupAt: string;
  encryptionMode: string;
  updatedBy: string;
  updatedAt: Timestamp | null;
}

export interface SecurityAuditLog {
  id: string;
  firmId: string;
  category: 'auth' | 'rbac' | 'billing' | 'document' | 'client' | 'security' | 'backup' | 'export';
  action: string;
  severity: 'info' | 'warning' | 'critical';
  targetType: string;
  targetId: string;
  description: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  actorRole: string;
  createdAt: Timestamp | null;
}

export interface LoginSession {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: string;
  firmId: string;
  deviceLabel: string;
  browser: string;
  twoFactorVerified: boolean;
  status: 'active' | 'revoked' | 'signed_out';
  loginAt: Timestamp | null;
  lastActiveAt: Timestamp | null;
  revokedAt: string;
}

export interface ClientQuery {
  id: string;
  clientId: string;
  clientName: string;
  portalUserEmails: string[];
  subject: string;
  category: QueryCategory;
  priority: QueryPriority;
  status: QueryStatus;
  financialYear: string;
  createdBy: string;
  createdByName: string;
  createdByRole: 'ca' | 'client';
  lastMessagePreview: string;
  messageCount: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface QueryMessage {
  id: string;
  senderUid: string;
  senderName: string;
  senderRole: 'ca' | 'client';
  body: string;
  attachmentName: string;
  attachmentStoragePath: string;
  createdAt: Timestamp | null;
}

export interface ActivityLog {
  id: string;
  clientId: string;
  clientName: string;
  portalUserEmails: string[];
  action: string;
  category: 'client' | 'document' | 'request' | 'compliance' | 'invoice' | 'query' | 'share' | 'communication' | 'task';
  description: string;
  actorUid: string;
  actorName: string;
  actorRole: 'ca' | 'client';
  createdAt: Timestamp | null;
}

export interface CommunicationTemplate {
  id: string;
  name: string;
  eventType: CommunicationEventType;
  channel: CommunicationChannel | 'all';
  metaTemplateName: string;
  metaApprovalStatus: 'approved' | 'pending_review' | 'local_custom';
  subjectEn: string;
  bodyEn: string;
  bodyHi: string;
  bodyGu: string;
  isSystem: boolean;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CommunicationLog {
  id: string;
  clientId: string;
  clientName: string;
  portalUserEmails: string[];
  channel: CommunicationChannel;
  eventType: CommunicationEventType;
  language: CommunicationLanguage;
  templateId: string;
  templateName: string;
  campaignId: string;
  recipient: string;
  subject: string;
  messageBody: string;
  consentVerified: boolean;
  providerMode: 'whatsapp_cloud_api' | 'resend_email' | 'in_app_native' | 'sandbox_preview';
  providerMessageId: string;
  deliveryStatus: DeliveryStatus;
  clientResponse: string;
  errorMessage: string;
  sentByUid: string;
  sentByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AppNotification {
  id: string;
  recipientScope: 'firm' | 'client';
  clientId: string;
  clientName: string;
  portalUserEmails: string[];
  category: 'document' | 'compliance' | 'invoice' | 'task' | 'communication' | 'query';
  severity: 'info' | 'warning' | 'urgent' | 'success';
  title: string;
  body: string;
  isRead: boolean;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  department: StaffDepartment;
  weeklyCapacityHours: number;
  canApprove: boolean;
  active: boolean;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface TaskAssignee {
  staffId: string;
  name: string;
  email: string;
  role: string;
}

export interface TaskChecklistItem {
  id: string;
  title: string;
  completed: boolean;
  completedBy: string;
  completedAt: string;
}

export interface TaskAttachment {
  id: string;
  name: string;
  storagePath: string;
  fileSize: number;
  mimeType: string;
  uploadedByName: string;
  uploadedAt: string;
}

export interface PracticeTask {
  id: string;
  clientId: string;
  clientName: string;
  title: string;
  description: string;
  category: 'GST' | 'ITR' | 'TDS' | 'Audit' | 'ROC' | 'Advance Tax' | 'Billing' | 'Advisory' | 'Internal';
  financialYear: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string;
  assignees: TaskAssignee[];
  assigneeEmails: string[];
  checklist: TaskChecklistItem[];
  attachments: TaskAttachment[];
  dependsOnTaskIds: string[];
  recurrence: TaskRecurrence;
  requiresApproval: boolean;
  approvalStatus: TaskApprovalStatus;
  approvedByName: string;
  approvedAt: string;
  approvalNote: string;
  estimatedHours: number;
  loggedHours: number;
  completedAt: string;
  linkedComplianceId: string;
  commentCount: number;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface TaskComment {
  id: string;
  authorUid: string;
  authorName: string;
  body: string;
  createdAt: Timestamp | null;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  requestedRole?: RequestedAccountRole;
  designation: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export const FINANCIAL_YEARS = ['2026-27', '2025-26', '2024-25', '2023-24'] as const;
export const MONTHS = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March',
  'Q1', 'Q2', 'Q3', 'Q4', 'Annual',
] as const;

export const ENTITY_TYPES: EntityType[] = ['Individual', 'Proprietorship', 'Partnership', 'LLP', 'Company'];
export const CLIENT_CATEGORIES: ClientCategory[] = ['Individual', 'Business', 'Company', 'Startup', 'NRI', 'Trust', 'HUF'];
export const REQUEST_CATEGORIES: RequestCategory[] = ['GST', 'ITR', 'TDS', 'Audit', 'ROC', 'Custom'];
export const CA_MANAGERS = [
  { name: 'CA Neeraj Sharma', email: 'neerajbwr89@gmail.com' },
  { name: 'CA Ritu Verma', email: 'ritu.verma@ledgeraxis.in' },
  { name: 'CA Vikramaditya Iyer', email: 'vikram.iyer@ledgeraxis.in' },
  { name: 'CA Ananya Deshmukh', email: 'ananya.d@ledgeraxis.in' },
] as const;

export const EMPTY_AI_ANALYSIS: AiDocumentAnalysis = {
  status: 'not_analyzed',
  detectedType: '',
  suggestedCategory: '',
  extractedPan: '',
  extractedGstin: '',
  extractedInvoiceNumber: '',
  extractedDate: '',
  extractedAmount: '',
  extractedPartyName: '',
  summary: '',
  clarityScore: 0,
  isBlurred: false,
  isIncomplete: false,
  missingPagesSuspected: false,
  missingPagesNote: '',
  mismatchDetected: false,
  mismatchDetails: '',
  isDuplicate: false,
  duplicateOfDocId: '',
  completenessScore: 0,
  analyzedAt: '',
};

export const GST_SUBTYPES = ['GSTR-1', 'GSTR-3B', 'GSTR-9', 'GSTR-9C', 'GSTR-2B Recon', 'CMP-08'] as const;
export const TDS_SUBTYPES = ['Form 24Q', 'Form 26Q', 'Form 27Q', 'Form 27EQ', 'TDS Challan ITNS 281'] as const;
export const ROC_SUBTYPES = ['AOC-4', 'MGT-7 / 7A', 'DIR-3 KYC', 'LLP Form 8', 'LLP Form 11', 'ADT-1'] as const;
export const AUDIT_SUBTYPES = ['Tax Audit (Form 3CD)', 'Statutory Audit', 'GST Annual Audit', 'Internal Audit'] as const;
export const ADVANCE_TAX_SUBTYPES = ['Q1 Installment (15%)', 'Q2 Installment (45%)', 'Q3 Installment (75%)', 'Q4 Installment (100%)'] as const;
export const ITR_SUBTYPES = ['ITR-1 / ITR-2', 'ITR-3 / ITR-4', 'ITR-5 (LLP/Firm)', 'ITR-6 (Company)', 'Form 10F / DTAA'] as const;

export const LANGUAGE_LABELS: Record<CommunicationLanguage, string> = {
  en: 'English',
  hi: 'हिन्दी (Hindi)',
  gu: 'ગુજરાતી (Gujarati)',
};

// ============================================================================
// B1 & B2: GST PROFILE MANAGEMENT, DATA IMPORT & RECONCILIATION
// ============================================================================

export type GstDatasetType =
  | 'gstr_2b'
  | 'gstr_2a'
  | 'purchase_register'
  | 'sales_register'
  | 'gstr_1'
  | 'gstr_3b'
  | 'cdn_notes'
  | 'e_invoice'
  | 'other_export';

export type GstImportStatus =
  | 'queued'
  | 'processing'
  | 'completed'
  | 'completed_with_errors'
  | 'failed';

export interface GstFailedRowSummary {
  rowNumber: number;
  invoiceNumber: string;
  counterpartyGstin: string;
  errors: string[];
  rawSnippet: string;
}

export interface GstNormalizedRowPreview {
  rowNumber: number;
  counterpartyGstin: string;
  partyName: string;
  documentNumber: string;
  documentDate: string;
  documentType: string;
  placeOfSupply: string;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalValue: number;
  reverseCharge: string;
  irn: string;
  itcEligible: string;
  hsnCode: string;
}

export interface GstImportBatch {
  id: string;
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
  jobId: string;
  templateName: string;
  status: GstImportStatus;
  isDuplicateFile: boolean;
  duplicateOfBatchId: string;
  totalRows: number;
  validRows: number;
  failedRowsCount: number;
  duplicateRowsCount: number;
  totalTaxableValue: number;
  totalIgst: number;
  totalCgst: number;
  totalSgst: number;
  totalCess: number;
  totalInvoiceValue: number;
  columnMapping: Record<string, string>;
  failedRowSamples: GstFailedRowSummary[];
  validRowSamples: GstNormalizedRowPreview[];
  notes: string;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface GstImportTemplate {
  id: string;
  name: string;
  datasetType: GstDatasetType;
  sourceSoftware: string;
  description: string;
  columnMapping: Record<string, string>;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface GstReconciliationRun {
  id: string;
  clientId: string;
  clientName: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  reconciliationType:
    | 'GSTR-2B vs Purchase Register'
    | 'GSTR-2A vs Purchase Register'
    | 'GSTR-1 vs Sales Register'
    | 'GSTR-3B vs GSTR-1 & 2B'
    | 'E-Invoice vs GSTR-1';
  sourceBatchIds: string[];
  matchedCount: number;
  mismatchedCount: number;
  missingInBooksCount: number;
  missingInPortalCount: number;
  taxableVariance: number;
  itcVariance: number;
  status: 'reconciled' | 'action_required' | 'in_review';
  summaryNote: string;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export const DEFAULT_GST_TAX_CONFIG: GstTaxConfig = {
  itcClaimRule: 'strict_2b',
  amountTolerance: 10,
  dateToleranceDays: 5,
  reverseChargeApplicable: false,
  eInvoiceMandatory: false,
  eInvoiceTurnoverBand: 'below_5cr',
  eWayBillThreshold: 50000,
  flagBlockedCredit17_5: true,
  compositionRate: 1,
  defaultHsnCodes: '998221',
  notes: '',
};

export const INDIAN_GST_STATES: ReadonlyArray<{ code: string; name: string }> = [
  { code: '01', name: 'Jammu & Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman & Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
];

export const GST_DATASET_OPTIONS: ReadonlyArray<{
  id: GstDatasetType;
  label: string;
  shortLabel: string;
  formats: string;
  description: string;
}> = [
  {
    id: 'gstr_2b',
    label: 'GSTR-2B Data',
    shortLabel: 'GSTR-2B',
    formats: 'GSTN JSON / Excel / CSV',
    description: 'Auto-drafted static ITC statement from GST portal',
  },
  {
    id: 'gstr_2a',
    label: 'GSTR-2A Data',
    shortLabel: 'GSTR-2A',
    formats: 'GSTN JSON / Excel / CSV',
    description: 'Dynamic supplier-filed inward supply details',
  },
  {
    id: 'purchase_register',
    label: 'Purchase Register',
    shortLabel: 'Purchase Reg',
    formats: 'Excel / CSV / JSON',
    description: 'Inward supplies register from Tally, Zoho, Busy, or ERP',
  },
  {
    id: 'sales_register',
    label: 'Sales Register',
    shortLabel: 'Sales Reg',
    formats: 'Excel / CSV / JSON',
    description: 'Outward supplies ledger from accounting books',
  },
  {
    id: 'gstr_1',
    label: 'GSTR-1 Data',
    shortLabel: 'GSTR-1',
    formats: 'GSTN JSON / Excel / CSV',
    description: 'Outward supplies return filed on GST portal',
  },
  {
    id: 'gstr_3b',
    label: 'GSTR-3B Summaries',
    shortLabel: 'GSTR-3B',
    formats: 'GSTN JSON / Excel / CSV',
    description: 'Monthly/quarterly tax liability & ITC summary',
  },
  {
    id: 'cdn_notes',
    label: 'Credit & Debit Notes',
    shortLabel: 'CDNR / Notes',
    formats: 'Excel / CSV / JSON',
    description: 'Registered & unregistered credit/debit note details',
  },
  {
    id: 'e_invoice',
    label: 'E-Invoice Data (IRN)',
    shortLabel: 'E-Invoice',
    formats: 'NIC JSON / Excel / CSV',
    description: 'IRP-generated e-invoice register with IRN & Ack No.',
  },
  {
    id: 'other_export',
    label: 'Other Accounting Exports',
    shortLabel: 'Other Export',
    formats: 'Excel / CSV / JSON',
    description: 'Custom ERP ledger, RCM register, or ISD credit sheet',
  },
];

export const GST_CANONICAL_FIELDS: ReadonlyArray<{
  key: string;
  label: string;
  required: boolean;
}> = [
  { key: 'counterpartyGstin', label: 'Supplier / Customer GSTIN', required: false },
  { key: 'partyName', label: 'Legal / Trade Name', required: false },
  { key: 'documentNumber', label: 'Invoice / Note Number', required: true },
  { key: 'documentDate', label: 'Invoice / Note Date', required: true },
  { key: 'documentType', label: 'Doc Type (INV / CN / DN)', required: false },
  { key: 'placeOfSupply', label: 'Place of Supply (State)', required: false },
  { key: 'taxableValue', label: 'Taxable Value (₹)', required: true },
  { key: 'igst', label: 'IGST (₹)', required: false },
  { key: 'cgst', label: 'CGST (₹)', required: false },
  { key: 'sgst', label: 'SGST / UTGST (₹)', required: false },
  { key: 'cess', label: 'Cess (₹)', required: false },
  { key: 'totalValue', label: 'Total Invoice Value (₹)', required: false },
  { key: 'reverseCharge', label: 'Reverse Charge (Y/N)', required: false },
  { key: 'irn', label: 'IRN (E-Invoice)', required: false },
  { key: 'itcEligible', label: 'ITC Availability / Eligibility', required: false },
  { key: 'hsnCode', label: 'HSN / SAC Code', required: false },
];

// ============================================================================
// B3 & B4: GSTR-2B VS PURCHASE REGISTER RECONCILIATION & INTELLIGENT MATCHING
// ============================================================================

export type GstExceptionCategory =
  | 'missing_in_2b'
  | 'missing_in_pr'
  | 'tax_mismatch'
  | 'gstin_mismatch'
  | 'duplicate_invoice'
  | 'date_mismatch';

export type GstMatchOutcome = 'matched' | 'partial' | 'unmatched';

export type GstMatchStrategy =
  | 'exact'
  | 'normalized_invoice'
  | 'tolerance_match'
  | 'one_to_many'
  | 'many_to_one'
  | 'cn_dn_adjusted'
  | 'gstin_mismatch_fallback'
  | 'learned_correction'
  | 'manual_match'
  | 'unmatched_2b'
  | 'unmatched_pr';

export interface GstReconciliationRules {
  taxableTolerance: number;
  taxTolerance: number;
  dateToleranceDays: number;
  ignoreSpecialCharsAndSpaces: boolean;
  ignoreLeadingZeros: boolean;
  enableSupplierGstinFallback: boolean;
  enableOneToMany: boolean;
  enableManyToOne: boolean;
  enableCreditDebitNoteAdjustment: boolean;
  enableDuplicateDetection: boolean;
  applyLearnedCorrections: boolean;
}

export const DEFAULT_RECONCILIATION_RULES: GstReconciliationRules = {
  taxableTolerance: 10,
  taxTolerance: 5,
  dateToleranceDays: 5,
  ignoreSpecialCharsAndSpaces: true,
  ignoreLeadingZeros: true,
  enableSupplierGstinFallback: true,
  enableOneToMany: true,
  enableManyToOne: true,
  enableCreditDebitNoteAdjustment: true,
  enableDuplicateDetection: true,
  applyLearnedCorrections: true,
};

export interface GstFieldComparison {
  field:
    | 'GSTIN'
    | 'Invoice Number'
    | 'Document Type'
    | 'Invoice Date'
    | 'Taxable Value'
    | 'IGST'
    | 'CGST'
    | 'SGST'
    | 'Cess'
    | 'Total Tax';
  portalValue: string;
  booksValue: string;
  status: 'exact' | 'normalized' | 'tolerated' | 'mismatch';
  deltaLabel?: string;
  reason: string;
}

export interface GstMatchExplanation {
  strategy: GstMatchStrategy;
  strategyLabel: string;
  confidencePct: number;
  headline: string;
  matchedFields: GstFieldComparison[];
  toleratedDifferences: string[];
  appliedCorrectionId?: string;
}

export interface GstInvoiceRecord {
  uid: string;
  source: 'gstr_2b' | 'purchase_register';
  rowNumber: number;
  counterpartyGstin: string;
  partyName: string;
  documentNumber: string;
  documentDate: string;
  documentType: 'INV' | 'CN' | 'DN';
  placeOfSupply: string;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalValue: number;
  reverseCharge: string;
  irn: string;
  itcEligible: string;
  hsnCode: string;
  possibleDuplicateOf?: string;
}

export interface GstReconciledItem {
  id: string;
  outcome: GstMatchOutcome;
  relationType: '1:1' | '1:N' | 'N:1' | 'CN_ADJ' | 'ONLY_2B' | 'ONLY_PR';
  portalRows: GstInvoiceRecord[];
  booksRows: GstInvoiceRecord[];
  supplierGstin: string;
  supplierName: string;
  portalInvoiceLabel: string;
  booksInvoiceLabel: string;
  docTypes: string;
  portalTaxable: number;
  booksTaxable: number;
  taxableDiff: number;
  portalIgst: number;
  booksIgst: number;
  portalCgst: number;
  booksCgst: number;
  portalSgst: number;
  booksSgst: number;
  portalCess: number;
  booksCess: number;
  portalTotalTax: number;
  booksTotalTax: number;
  taxDiff: number;
  dateDiffDays: number | null;
  exceptionCategories: GstExceptionCategory[];
  hasDuplicateWarning: boolean;
  explanation: GstMatchExplanation;
}

export interface GstReconciliationSummaryStats {
  totalInvoices: number;
  matchedCount: number;
  partialCount: number;
  unmatchedCount: number;
  portalTotalCount: number;
  booksTotalCount: number;
  portalTaxableTotal: number;
  booksTaxableTotal: number;
  taxableVariance: number;
  portalItcTotal: number;
  booksItcTotal: number;
  itcVariance: number;
  exceptionCounts: Record<GstExceptionCategory, number>;
  strategyCounts: Record<string, number>;
  learnedCorrectionsApplied: number;
}

export interface GstReconciliationResult {
  clientId: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  portalBatchIds: string[];
  booksBatchIds: string[];
  rulesUsed: GstReconciliationRules;
  summary: GstReconciliationSummaryStats;
  items: GstReconciledItem[];
  generatedAt: string;
}

export interface GstMatchCorrection {
  id: string;
  clientId: string;
  clientName: string;
  supplierGstin: string;
  booksGstin: string;
  portalInvoiceNo: string;
  booksInvoiceNo: string;
  normalizedPortalNo: string;
  normalizedBooksNo: string;
  ruleScope: 'invoice_pair' | 'supplier_prefix_alias' | 'branch_gstin_alias';
  portalPrefix: string;
  booksPrefix: string;
  note: string;
  usageCount: number;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export const GST_EXCEPTION_LABELS: ReadonlyArray<{
  id: GstExceptionCategory;
  label: string;
  description: string;
}> = [
  {
    id: 'missing_in_2b',
    label: 'Missing in GSTR-2B',
    description: 'Booked in purchase register but not filed by supplier in GSTR-2B',
  },
  {
    id: 'missing_in_pr',
    label: 'Missing in purchase register',
    description: 'Appearing in GSTR-2B but not yet accounted in purchase books',
  },
  {
    id: 'tax_mismatch',
    label: 'Tax amount mismatch',
    description: 'Taxable value, IGST, CGST, SGST, or Cess differs beyond configured tolerance',
  },
  {
    id: 'gstin_mismatch',
    label: 'GSTIN mismatch',
    description: 'Supplier GSTIN differs (e.g. branch state GSTIN or data-entry typo)',
  },
  {
    id: 'duplicate_invoice',
    label: 'Duplicate invoices',
    description: 'Potential duplicate entry detected in purchase register or GSTR-2B',
  },
  {
    id: 'date_mismatch',
    label: 'Invoice date mismatch',
    description: 'Invoice date gap exceeds the configured day tolerance',
  },
];

// ============================================================================
// B5: GSTR-2B EXCEPTION ANALYSIS & SUPPLIER FOLLOW-UP TYPES
// ============================================================================

export type GstExceptionClassCode =
  | 'invoice_absent_in_2b'
  | 'invoice_absent_in_books'
  | 'tax_amount_differs'
  | 'gstin_mismatch'
  | 'duplicate_invoice'
  | 'credit_note_mismatch';

export interface GstExceptionClassMeta {
  code: GstExceptionClassCode;
  label: string;
  suggestedAction: string;
  severity: 'high' | 'medium' | 'low';
}

export const GST_EXCEPTION_CLASSIFICATION_MAP: ReadonlyArray<GstExceptionClassMeta> = [
  {
    code: 'invoice_absent_in_2b',
    label: 'Invoice absent in 2B',
    suggestedAction: 'Verify supplier reporting',
    severity: 'high',
  },
  {
    code: 'invoice_absent_in_books',
    label: 'Invoice absent in books',
    suggestedAction: 'Check accounting records',
    severity: 'medium',
  },
  {
    code: 'tax_amount_differs',
    label: 'Tax amount differs',
    suggestedAction: 'Review invoice and tax breakup',
    severity: 'high',
  },
  {
    code: 'gstin_mismatch',
    label: 'GSTIN mismatch',
    suggestedAction: 'Verify supplier registration',
    severity: 'high',
  },
  {
    code: 'duplicate_invoice',
    label: 'Duplicate invoice',
    suggestedAction: 'Investigate duplicate entry',
    severity: 'high',
  },
  {
    code: 'credit_note_mismatch',
    label: 'Credit note mismatch',
    suggestedAction: 'Verify adjustment',
    severity: 'medium',
  },
];

export type GstFollowUpStatus =
  | 'pending'
  | 'supplier_contacted'
  | 'promised_next_gstr1'
  | 'resolved'
  | 'written_off';

export interface GstExceptionFollowUp {
  id: string;
  clientId: string;
  clientName: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  supplierGstin: string;
  supplierName: string;
  supplierContact: string;
  invoiceNumber: string;
  invoiceDate: string;
  exceptionCode: GstExceptionClassCode;
  suggestedAction: string;
  itcAtRisk: number;
  taxableAmount: number;
  status: GstFollowUpStatus;
  expectedResolutionPeriod: string;
  followUpCount: number;
  lastContactedDate: string;
  notes: string;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

// ============================================================================
// B6: ITC TRACKING, LEGAL ELIGIBILITY, REVERSALS, BLOCKED CREDIT & CLARIFICATIONS
// ============================================================================

export type GstItcLegalStatus =
  | 'pending_legal_review'
  | 'verified_eligible'
  | 'potentially_ineligible'
  | 'blocked_17_5'
  | 'deferred_rule_36_4'
  | 'pending_clarification';

export type GstItcAdjustmentType =
  | 'reversal_rule_37'
  | 'reversal_rule_42_43'
  | 'reversal_sec_17_5'
  | 'reversal_excess_claim'
  | 'reclaim_rule_37_paid'
  | 'reclaim_2b_appeared'
  | 'reclaim_other';

export interface GstItcAdjustment {
  id: string;
  clientId: string;
  clientName: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  entryKind: 'reversal' | 'reclaim';
  adjustmentType: GstItcAdjustmentType;
  gstr3bTableRef: string;
  supplierGstin: string;
  supplierName: string;
  invoiceNumber: string;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalAmount: number;
  status: 'draft' | 'applied_in_3b' | 'reclaimed';
  reason: string;
  dueDate: string;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type GstBlockedChecklistStatus =
  | 'pending_review'
  | 'verified_clean'
  | 'blocked_credit_identified'
  | 'not_applicable';

export interface GstItcReviewRecord {
  id: string;
  clientId: string;
  clientName: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  reviewKind: 'invoice_eligibility' | 'blocked_checklist';
  itemKey: string;
  supplierGstin: string;
  supplierName: string;
  invoiceNumber: string;
  dataMatchStatus: string;
  legalStatus: GstItcLegalStatus;
  checklistSection: string;
  checklistStatus: GstBlockedChecklistStatus;
  itcAmount: number;
  blockedAmount: number;
  statutoryBasis: string;
  reviewerNote: string;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type GstItcClarificationCategory =
  | 'legal_eligibility'
  | 'blocked_credit_17_5'
  | 'rule_37_payment'
  | 'hsn_classification'
  | 'rcm_applicability'
  | 'document_evidence';

export type GstItcClarificationStatus =
  | 'open'
  | 'awaiting_client'
  | 'clarified_eligible'
  | 'confirmed_ineligible';

export interface GstItcClarification {
  id: string;
  clientId: string;
  clientName: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  supplierGstin: string;
  supplierName: string;
  invoiceNumber: string;
  category: GstItcClarificationCategory;
  priority: 'high' | 'medium' | 'low';
  itcOnHold: number;
  question: string;
  assignedTo: string;
  dueDate: string;
  status: GstItcClarificationStatus;
  resolutionNote: string;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export const SECTION_17_5_CHECKLIST_ITEMS: ReadonlyArray<{
  key: string;
  section: string;
  title: string;
  guidance: string;
}> = [
  {
    key: 'sec_17_5_a',
    section: 'Sec 17(5)(a)',
    title: 'Motor vehicles for passenger transport (≤ 13 seats)',
    guidance: 'Blocked unless used for further supply, passenger transport, or driving training.',
  },
  {
    key: 'sec_17_5_aa_ab',
    section: 'Sec 17(5)(aa)/(ab)',
    title: 'Vessels, aircraft, general insurance, servicing & repairs',
    guidance: 'Verify whether servicing/insurance relates to blocked passenger vehicles or exempt goods transport.',
  },
  {
    key: 'sec_17_5_b_i',
    section: 'Sec 17(5)(b)(i)',
    title: 'Food & beverages, outdoor catering, beauty & health services',
    guidance: 'Blocked unless mandatory under statutory law for employees or used for making outward supply of same category.',
  },
  {
    key: 'sec_17_5_b_ii',
    section: 'Sec 17(5)(b)(ii)',
    title: 'Club, health & fitness centre memberships',
    guidance: 'Strictly blocked unless statutorily obligatory for an employer to provide to employees.',
  },
  {
    key: 'sec_17_5_b_iii',
    section: 'Sec 17(5)(b)(iii)',
    title: 'Travel benefits extended to employees on vacation (LTA/LTC)',
    guidance: 'Verify hotel/travel bills to separate business travel from personal vacation perks.',
  },
  {
    key: 'sec_17_5_c_d',
    section: 'Sec 17(5)(c)/(d)',
    title: 'Works contract & construction of immovable property',
    guidance: 'Blocked if capitalized to building/immovable property (other than Plant & Machinery).',
  },
  {
    key: 'sec_17_5_g',
    section: 'Sec 17(5)(g)',
    title: 'Goods or services used for personal consumption',
    guidance: 'Confirm non-business / director personal expenses are excluded from ITC claim.',
  },
  {
    key: 'sec_17_5_h',
    section: 'Sec 17(5)(h)',
    title: 'Goods lost, stolen, destroyed, written off, gifts or free samples',
    guidance: 'Verify inventory write-offs, promotional gifts, and free samples have proportionate ITC reversed.',
  },
];

// ============================================================================
// B7: GSTR-1 AND SALES REGISTER RECONCILIATION
// ============================================================================

export type Gstr1SupplyBucket = 'B2B' | 'B2C' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'EXPORT';

export type Gstr1ExceptionCode =
  | 'missing_in_gstr1'
  | 'missing_in_sales_register'
  | 'tax_rate_mismatch'
  | 'tax_liability_mismatch'
  | 'taxable_value_mismatch'
  | 'gstin_mismatch'
  | 'duplicate_invoice'
  | 'date_mismatch';

export interface Gstr1ReconciliationRules {
  taxableTolerance: number;
  taxTolerance: number;
  dateToleranceDays: number;
  ignoreSpecialCharsAndSpaces: boolean;
  ignoreLeadingZeros: boolean;
  enableDuplicateDetection: boolean;
}

export const DEFAULT_GSTR1_RULES: Gstr1ReconciliationRules = {
  taxableTolerance: 10,
  taxTolerance: 5,
  dateToleranceDays: 5,
  ignoreSpecialCharsAndSpaces: true,
  ignoreLeadingZeros: true,
  enableDuplicateDetection: true,
};

export interface Gstr1InvoiceRow {
  uid: string;
  source: 'gstr_1' | 'sales_register';
  rowNumber: number;
  bucket: Gstr1SupplyBucket;
  counterpartyGstin: string;
  partyName: string;
  documentNumber: string;
  documentDate: string;
  documentType: 'INV' | 'CN' | 'DN';
  placeOfSupply: string;
  hsnCode: string;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalTax: number;
  totalValue: number;
  inferredRate: number;
  exportType?: 'WPAY' | 'WOPAY' | '';
  irn: string;
  possibleDuplicateOf?: string;
}

export interface Gstr1ReconciledItem {
  id: string;
  bucket: Gstr1SupplyBucket;
  outcome: 'matched' | 'partial' | 'unmatched';
  gstr1Row: Gstr1InvoiceRow | null;
  salesRow: Gstr1InvoiceRow | null;
  customerGstin: string;
  customerName: string;
  gstr1InvoiceNo: string;
  salesInvoiceNo: string;
  invoiceDate: string;
  monthKey: string;
  placeOfSupply: string;
  hsnCode: string;
  gstr1Rate: number;
  salesRate: number;
  gstr1Taxable: number;
  salesTaxable: number;
  taxableDiff: number;
  gstr1Igst: number;
  salesIgst: number;
  gstr1Cgst: number;
  salesCgst: number;
  gstr1Sgst: number;
  salesSgst: number;
  gstr1Cess: number;
  salesCess: number;
  gstr1TotalTax: number;
  salesTotalTax: number;
  taxDiff: number;
  exceptions: Gstr1ExceptionCode[];
  suggestedAction: string;
  hasDuplicateWarning: boolean;
}

export interface Gstr1B2cSummaryRow {
  key: string;
  placeOfSupply: string;
  rateSlab: number;
  gstr1Count: number;
  salesCount: number;
  gstr1Taxable: number;
  salesTaxable: number;
  taxableDiff: number;
  gstr1Tax: number;
  salesTax: number;
  taxDiff: number;
  status: 'matched' | 'variance';
}

export interface Gstr1HsnSummaryRow {
  hsnCode: string;
  gstr1Count: number;
  salesCount: number;
  gstr1Taxable: number;
  salesTaxable: number;
  taxableDiff: number;
  gstr1Igst: number;
  salesIgst: number;
  gstr1Cgst: number;
  salesCgst: number;
  gstr1Sgst: number;
  salesSgst: number;
  gstr1Cess: number;
  salesCess: number;
  gstr1TotalTax: number;
  salesTotalTax: number;
  taxDiff: number;
  status: 'matched' | 'variance';
}

export interface Gstr1MonthSummaryRow {
  monthKey: string;
  gstr1Count: number;
  salesCount: number;
  gstr1Taxable: number;
  salesTaxable: number;
  taxableDiff: number;
  gstr1Tax: number;
  salesTax: number;
  taxDiff: number;
  missingCount: number;
  rateMismatchCount: number;
}

export interface Gstr1TaxHeadComparisonRow {
  head: 'IGST' | 'CGST' | 'SGST' | 'Cess' | 'Total Tax';
  salesRegister: number;
  gstr1: number;
  variance: number;
  status: 'matched' | 'excess_in_books' | 'excess_in_gstr1';
}

export interface Gstr1ReconciliationSummary {
  totalRecords: number;
  matchedCount: number;
  partialCount: number;
  unmatchedCount: number;
  gstr1TotalTaxable: number;
  salesTotalTaxable: number;
  taxableVariance: number;
  gstr1TotalTax: number;
  salesTotalTax: number;
  taxVariance: number;
  bucketCounts: Record<
    Gstr1SupplyBucket,
    { gstr1Count: number; salesCount: number; gstr1Tax: number; salesTax: number; variance: number }
  >;
  exceptionCounts: Record<Gstr1ExceptionCode, number>;
}

export interface Gstr1ReconciliationResult {
  clientId: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  gstr1BatchIds: string[];
  salesBatchIds: string[];
  rulesUsed: Gstr1ReconciliationRules;
  summary: Gstr1ReconciliationSummary;
  items: Gstr1ReconciledItem[];
  b2cSummary: Gstr1B2cSummaryRow[];
  hsnSummary: Gstr1HsnSummaryRow[];
  monthSummary: Gstr1MonthSummaryRow[];
  taxHeadSummary: Gstr1TaxHeadComparisonRow[];
  generatedAt: string;
}

// ============================================================================
// B8: GSTR-3B COMPARISON & VALUE PROVENANCE TRACKING
// ============================================================================

export type GstValueProvenance = 'imported' | 'calculated' | 'manual';

export interface GstTaxHeads {
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface Gstr3bSnapshotRecord {
  id: string;
  clientId: string;
  clientName: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  status: 'draft' | 'reviewed' | 'filed';
  outwardTaxable3b: number;
  outwardIgst3b: number;
  outwardCgst3b: number;
  outwardSgst3b: number;
  outwardCess3b: number;
  rcmTaxable3b: number;
  rcmTax3b: number;
  itcGrossIgst3b: number;
  itcGrossCgst3b: number;
  itcGrossSgst3b: number;
  itcGrossCess3b: number;
  itcReversedIgst3b: number;
  itcReversedCgst3b: number;
  itcReversedSgst3b: number;
  itcReversedCess3b: number;
  openingCreditIgst: number;
  openingCreditCgst: number;
  openingCreditSgst: number;
  openingCreditCess: number;
  interestPaid: number;
  lateFeePaid: number;
  manualCashIgst: number;
  manualCashCgst: number;
  manualCashSgst: number;
  manualCashCess: number;
  useManualCashPayment: boolean;
  gstr1Taxable: number;
  gstr1TotalTax: number;
  salesBooksTaxable: number;
  salesBooksTotalTax: number;
  gstr2bTotalItc: number;
  purchaseBooksTotalItc: number;
  fieldProvenance: Record<string, GstValueProvenance>;
  notes: string;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Gstr3bExceptionItem {
  id: string;
  code:
    | 'gstr1_gt_3b_short_paid'
    | 'gstr3b_gt_gstr1_excess_reported'
    | 'itc_3b_gt_2b_excess_claim'
    | 'itc_2b_gt_3b_unclaimed'
    | 'books_vs_return_outward_gap'
    | 'books_vs_return_itc_gap'
    | 'mom_liability_spike'
    | 'mom_itc_spike'
    | 'suboptimal_cash_outflow';
  severity: 'high' | 'medium' | 'low';
  title: string;
  comparisonPair: string;
  amountImpact: number;
  provenanceNote: string;
  suggestedAction: string;
}

// ============================================================================
// FEATURE 9: GST REPORTS, CLIENT BRANDING & CA FIRM LOGO/SIGNATURE PROFILE
// ============================================================================

export type GstReportKind =
  | 'complete_reconciliation'
  | 'matched_invoices'
  | 'unmatched_invoices'
  | 'partial_matches'
  | 'supplier_mismatch'
  | 'itc_difference'
  | 'gstr1_comparison'
  | 'gstr3b_comparison'
  | 'credit_note_report'
  | 'tax_summary'
  | 'monthly_working_paper'
  | 'management_summary';

export interface GstReportCatalogItem {
  id: GstReportKind;
  title: string;
  shortTitle: string;
  category: 'Reconciliation' | 'ITC & Returns' | 'Working Papers';
  description: string;
  primarySource: 'GSTR-2B' | 'GSTR-1' | 'GSTR-3B' | 'Consolidated';
}

export const GST_REPORT_CATALOG: ReadonlyArray<GstReportCatalogItem> = [
  {
    id: 'complete_reconciliation',
    title: 'Complete Reconciliation Report',
    shortTitle: 'Complete Recon',
    category: 'Reconciliation',
    description: 'Full GSTR-2B vs Purchase Register ledger covering matched, partial, and unmatched invoices with match explanations.',
    primarySource: 'GSTR-2B',
  },
  {
    id: 'matched_invoices',
    title: 'Matched Invoice Report',
    shortTitle: 'Matched Invoices',
    category: 'Reconciliation',
    description: 'Verified exact and intelligent-rule matched invoices between GSTR-2B and accounting books.',
    primarySource: 'GSTR-2B',
  },
  {
    id: 'unmatched_invoices',
    title: 'Unmatched Invoice Report',
    shortTitle: 'Unmatched Invoices',
    category: 'Reconciliation',
    description: 'Invoices absent in GSTR-2B or absent in purchase books with ITC at risk and required action.',
    primarySource: 'GSTR-2B',
  },
  {
    id: 'partial_matches',
    title: 'Partial Match Report',
    shortTitle: 'Partial Matches',
    category: 'Reconciliation',
    description: 'Tax amount, taxable value, date, GSTIN, and tolerance-adjusted partial matches with field-level variances.',
    primarySource: 'GSTR-2B',
  },
  {
    id: 'supplier_mismatch',
    title: 'Supplier-wise Mismatch Report',
    shortTitle: 'Supplier Mismatches',
    category: 'Reconciliation',
    description: 'Vendor-level summary of missing invoices, tax differences, total ITC at risk, and follow-up priority.',
    primarySource: 'GSTR-2B',
  },
  {
    id: 'itc_difference',
    title: 'ITC Difference Report',
    shortTitle: 'ITC Difference',
    category: 'ITC & Returns',
    description: 'GSTR-2B available ITC vs Purchase Register booked ITC, legal eligibility review, blocked credit (Sec 17(5)), and reversals.',
    primarySource: 'GSTR-2B',
  },
  {
    id: 'gstr1_comparison',
    title: 'GSTR-1 Comparison Report',
    shortTitle: 'GSTR-1 Comparison',
    category: 'ITC & Returns',
    description: 'Sales Register vs GSTR-1 reconciliation across B2B, B2C, Credit/Debit Notes, Exports, HSN, and month-wise sales.',
    primarySource: 'GSTR-1',
  },
  {
    id: 'gstr3b_comparison',
    title: 'GSTR-3B Comparison Report',
    shortTitle: 'GSTR-3B Comparison',
    category: 'ITC & Returns',
    description: 'GSTR-1 vs 3B outward tax, GSTR-2B vs 3B ITC claimed, Rule 88A utilization, and provenance tags (Imported/Calculated/Manual).',
    primarySource: 'GSTR-3B',
  },
  {
    id: 'credit_note_report',
    title: 'Credit Note Report',
    shortTitle: 'Credit Notes',
    category: 'ITC & Returns',
    description: 'Consolidated Credit Note and Debit Note register across both Inward (GSTR-2B) and Outward (GSTR-1) supplies.',
    primarySource: 'Consolidated',
  },
  {
    id: 'tax_summary',
    title: 'Tax Summary',
    shortTitle: 'Tax Summary',
    category: 'Working Papers',
    description: 'Tax-head-wise (IGST, CGST, SGST, Cess) outward liability, eligible ITC, RCM cash, and net payable summary.',
    primarySource: 'Consolidated',
  },
  {
    id: 'monthly_working_paper',
    title: 'Monthly GST Working Paper',
    shortTitle: 'Monthly Working Paper',
    category: 'Working Papers',
    description: 'Audit-ready CA monthly working paper tying GSTR-1, GSTR-2B, Books, GSTR-3B, ITC adjustments, and partner sign-off.',
    primarySource: 'Consolidated',
  },
  {
    id: 'management_summary',
    title: 'Management Summary',
    shortTitle: 'Management Summary',
    category: 'Working Papers',
    description: 'Executive client briefing highlighting compliance health, ITC recovery opportunities, cash tax outflow, and top risks.',
    primarySource: 'Consolidated',
  },
];

export interface GstReportBrandingProfile {
  id: string;
  firmId: string;
  firmName: string;
  firmTagline: string;
  firmFrn: string;
  firmAddress: string;
  firmEmail: string;
  firmPhone: string;
  logoStoragePath: string;
  logoFileName: string;
  signatureStoragePath: string;
  signatureFileName: string;
  signatoryName: string;
  signatoryDesignation: string;
  membershipNumber: string;
  udin: string;
  signingPlace: string;
  accentColor: string;
  showClientBrandHeader: boolean;
  clientBannerNote: string;
  footerDisclaimer: string;
  updatedBy: string;
  updatedByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface GstReportTableSection {
  title: string;
  subtitle?: string;
  columns: Array<{
    key: string;
    label: string;
    align?: 'left' | 'right' | 'center';
    isCurrency?: boolean;
  }>;
  rows: Array<Record<string, string | number>>;
}

export interface GstReportExportPayload {
  reportKind: GstReportKind;
  reportTitle: string;
  reportSubtitle: string;
  financialYear: string;
  returnPeriod: string;
  generatedAt: string;
  client: {
    name: string;
    legalName: string;
    gstin: string;
    pan: string;
    state: string;
    address: string;
    email: string;
  };
  branding: {
    firmName: string;
    firmTagline: string;
    firmFrn: string;
    firmAddress: string;
    firmEmail: string;
    firmPhone: string;
    logoStoragePath: string;
    signatureStoragePath: string;
    signatoryName: string;
    signatoryDesignation: string;
    membershipNumber: string;
    udin: string;
    signingPlace: string;
    signingDate: string;
    accentColor: string;
    showClientBrandHeader: boolean;
    clientBannerNote: string;
    footerDisclaimer: string;
  };
  kpis: Array<{
    label: string;
    value: string;
    hint?: string;
  }>;
  executiveNotes: string[];
  sections: GstReportTableSection[];
}

// ============================================================================
// FEATURE 10: SUPPLIER FOLLOW-UP SYSTEM TYPES
// ============================================================================

export type SupplierFollowUpCaseStatus =
  | 'pending'
  | 'contacted'
  | 'awaiting_response'
  | 'committed_amendment'
  | 'revised_doc_received'
  | 'reconciled'
  | 'disputed';

export type SupplierFollowUpChannel = 'none' | 'email' | 'whatsapp' | 'phone' | 'portal';

export type SupplierInvoiceResolutionAction =
  | 'pending'
  | 'amended_in_gstr1'
  | 'revised_invoice_books_adjusted'
  | 'credit_note_received'
  | 'itc_reversed_written_off';

export interface SupplierFollowUpInvoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  documentType: string;
  booksTaxable: number;
  booksTax: number;
  portalTax: number;
  itcAtRisk: number;
  issueType: string;
  issueDescription: string;
  reconciled: boolean;
  resolutionAction: SupplierInvoiceResolutionAction;
  revisedInvoiceNumber: string;
  revisedTaxAmount: number;
  reconciledAt: string;
  reconciledNote: string;
}

export interface SupplierRevisedDocument {
  id: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  category: 'revised_invoice' | 'amended_cdn' | 'gstr1_filing_proof' | 'supplier_statement' | 'other';
  linkedInvoiceNumbers: string;
  note: string;
  uploadedAt: string;
  uploadedByName: string;
}

export interface SupplierFollowUpHistoryEntry {
  id: string;
  timestamp: string;
  actionType:
    | 'case_created'
    | 'email_prepared'
    | 'whatsapp_prepared'
    | 'response_logged'
    | 'document_uploaded'
    | 'record_reconciled'
    | 'status_changed';
  channel: SupplierFollowUpChannel;
  summary: string;
  details: string;
  actorName: string;
}

export interface GstSupplierFollowUpCase {
  id: string;
  clientId: string;
  clientName: string;
  clientGstin: string;
  financialYear: string;
  returnPeriod: string;
  supplierGstin: string;
  supplierName: string;
  supplierEmail: string;
  supplierPhone: string;
  supplierContactPerson: string;
  whatsappOptIn: boolean;
  status: SupplierFollowUpCaseStatus;
  priority: 'high' | 'medium' | 'low';
  expectedResolutionPeriod: string;
  totalTaxableAmount: number;
  totalItcAtRisk: number;
  recoveredItcAmount: number;
  invoiceCount: number;
  reconciledInvoiceCount: number;
  lastContactedAt: string;
  lastChannel: SupplierFollowUpChannel;
  supplierResponseSummary: string;
  invoices: SupplierFollowUpInvoice[];
  revisedDocuments: SupplierRevisedDocument[];
  history: SupplierFollowUpHistoryEntry[];
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

// ============================================================================
// FEATURE 11: AI-POWERED GST ASSISTANT (EVIDENCE & CALCULATION GROUNDED)
// ============================================================================

export interface GstAiEvidencePoint {
  label: string;
  value: string;
  source: string;
}

export interface GstAiCalculationStep {
  formula: string;
  inputs: string;
  result: string;
  note: string;
}

export interface GstAiResultTable {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface GstAiDraftEmail {
  subject: string;
  recipientHint: string;
  body: string;
}

export interface GstAiAssistantResponse {
  headline: string;
  answerSummary: string;
  evidencePoints: GstAiEvidencePoint[];
  calculations: GstAiCalculationStep[];
  table?: GstAiResultTable | null;
  draftEmail?: GstAiDraftEmail | null;
  limitationsAndCaveat: string;
  suggestedFollowUps: string[];
  modelUsed: string;
  generatedAt: string;
}

export interface GstAiContextInvoice {
  id: string;
  outcome: string;
  relationType: string;
  supplierGstin: string;
  supplierName: string;
  booksInvoiceNo: string;
  portalInvoiceNo: string;
  booksDate: string;
  portalDate: string;
  docTypes: string;
  booksTaxable: number;
  portalTaxable: number;
  taxableDiff: number;
  booksIgst: number;
  portalIgst: number;
  booksCgst: number;
  portalCgst: number;
  booksSgst: number;
  portalSgst: number;
  booksCess: number;
  portalCess: number;
  booksTotalTax: number;
  portalTotalTax: number;
  taxDiff: number;
  dateDiffDays: number | null;
  exceptionCategories: string[];
  hasDuplicateWarning: boolean;
  matchStrategy: string;
  matchHeadline: string;
  toleratedDifferences: string[];
  fieldComparisons: Array<{
    field: string;
    portalValue: string;
    booksValue: string;
    status: string;
    deltaLabel?: string;
    reason: string;
  }>;
}

export interface GstAiContextSnapshot {
  client: {
    id: string;
    name: string;
    legalName: string;
    gstin: string;
    state: string;
    financialYear: string;
    returnPeriod: string;
  };
  firm: {
    firmName: string;
    signatoryName: string;
    firmEmail: string;
    firmPhone: string;
  };
  recon2bSummary: {
    hasLiveRun: boolean;
    returnPeriod: string;
    totalInvoices: number;
    matchedCount: number;
    partialCount: number;
    unmatchedCount: number;
    booksTaxableTotal: number;
    portalTaxableTotal: number;
    booksItcTotal: number;
    portalItcTotal: number;
    itcVariance: number;
    exceptionCounts: Record<string, number>;
  };
  invoices: GstAiContextInvoice[];
  supplierSummaries: Array<{
    supplierGstin: string;
    supplierName: string;
    invoiceCount: number;
    missingIn2bCount: number;
    mismatchCount: number;
    totalTaxableAmount: number;
    totalItcAtRisk: number;
    priority: string;
    followUpStatus: string;
    supplierEmail: string;
  }>;
  gstr1Summary: {
    hasLiveRun: boolean;
    returnPeriod: string;
    totalRecords: number;
    matchedCount: number;
    unmatchedCount: number;
    salesTotalTax: number;
    gstr1TotalTax: number;
    taxVariance: number;
  };
  monthlySnapshots: Array<{
    returnPeriod: string;
    status: string;
    outwardTax3b: number;
    gstr1TotalTax: number;
    salesBooksTotalTax: number;
    netItc3b: number;
    gstr2bTotalItc: number;
    purchaseBooksTotalItc: number;
    rcmTax3b: number;
    interestAndLateFee: number;
  }>;
  savedReconHistory: Array<{
    returnPeriod: string;
    reconciliationType: string;
    matchedCount: number;
    mismatchedCount: number;
    missingInPortalCount: number;
    missingInBooksCount: number;
    itcVariance: number;
    status: string;
  }>;
  itcHighlights: {
    pendingAdjustmentsCount: number;
    pendingAdjustmentsAmount: number;
    blockedReviewsCount: number;
    blockedReviewsAmount: number;
    openClarificationsCount: number;
    openClarificationsAmount: number;
  };
  focusedInvoiceId?: string;
  focusedSupplierName?: string;
  taxComparisonPair?: {
    labelA: string;
    amountA: number;
    labelB: string;
    amountB: number;
    taxableBase?: number;
  } | null;
}

export interface GstAiChatTurn {
  role: 'user' | 'assistant';
  text: string;
}





