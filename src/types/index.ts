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
  state: string;
  registrationType: 'Regular' | 'Composition' | 'ISD' | 'SEZ';
  frequency: 'Monthly' | 'Quarterly (QRMP)';
  active: boolean;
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
  entityType: EntityType;
  category: ClientCategory;
  status: ClientStatus;
  pan: string;
  tan: string;
  cin: string;
  otherRegistrations: string;
  gstRegistrations: GstRegistration[];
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

