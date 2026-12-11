import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  type QueryConstraint,
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, generateAccessToken, generateSafeId, normalizeEmailList } from '../lib/formatters';
import {
  DEFAULT_GST_TAX_CONFIG,
  EMPTY_AI_ANALYSIS,
  type ActivityLog,
  type AdminAccessRecord,
  type AiDocumentAnalysis,
  type AppNotification,
  type Client,
  type ClientDocument,
  type ClientFeeStructure,
  type ClientQuery,
  type CommunicationLog,
  type CommunicationTemplate,
  type ComplianceConfig,
  type ComplianceItem,
  type CreditNote,
  type DocumentAccessLevel,
  type DocumentPermissions,
  type DocumentRequest,
  type DocumentStatus,
  type FirmAccessRole,
  type FirmSettings,
  type GstExceptionFollowUp,
  type GstImportBatch,
  type GstImportTemplate,
  type GstItcAdjustment,
  type GstItcClarification,
  type GstItcReviewRecord,
  type GstMatchCorrection,
  type Gstr3bSnapshotRecord,
  type GstReconciliationRun,
  type GstReportBrandingProfile,
  type GstSupplierFollowUpCase,
  type Invoice,
  type InvoicePaymentRecord,
  type LoginSession,
  type PortalUser,
  type PracticeTask,
  type QueryMessage,
  type RequestChecklistItem,
  type RequestTemplate,
  type RequestedAccountRole,
  type SecurityAuditLog,
  type StaffMember,
  type StaffRole,
  type TaskComment,
  type UserProfile,
} from '../types';

function currentActor() {
  const user = auth.currentUser;
  if (!user) throw new Error('User must be authenticated.');
  return {
    uid: user.uid,
    email: (user.email || '').toLowerCase(),
    name: clampStr(user.displayName || user.email?.split('@')[0] || 'User', 120),
  };
}

// ============================================================================
// ACTIVITY LOGGING
// ============================================================================

export async function logClientActivity(params: {
  clientId: string;
  clientName: string;
  portalUserEmails: string[];
  action: string;
  category: ActivityLog['category'];
  description: string;
  actorRole: 'ca' | 'client';
}): Promise<void> {
  const actor = currentActor();
  const id = generateSafeId('act');
  const path = `activityLogs/${id}`;
  try {
    await setDoc(doc(db, 'activityLogs', id), {
      clientId: clampStr(params.clientId, 128),
      clientName: clampStr(params.clientName, 160),
      portalUserEmails: normalizeEmailList(params.portalUserEmails),
      action: clampStr(params.action, 80),
      category: params.category,
      description: clampStr(params.description, 600),
      actorUid: actor.uid,
      actorName: actor.name,
      actorRole: params.actorRole,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchActivityLogs(options: {
  isStaff: boolean;
  userEmail: string;
  clientId?: string;
  max?: number;
}): Promise<ActivityLog[]> {
  const path = 'activityLogs';
  try {
    const constraints: QueryConstraint[] = [];
    if (!options.isStaff) {
      constraints.push(where('portalUserEmails', 'array-contains', options.userEmail.toLowerCase()));
    }
    if (options.clientId) {
      constraints.push(where('clientId', '==', options.clientId));
    }
    constraints.push(limit(options.max || 100));
    const snap = await getDocs(query(collection(db, path), ...constraints));
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLog, 'id'>) }));
    return items.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ============================================================================
// CLIENTS (A1)
// ============================================================================

export async function fetchClients(isStaff: boolean, userEmail: string): Promise<Client[]> {
  const path = 'clients';
  try {
    const q = isStaff
      ? query(collection(db, path), limit(200))
      : query(
          collection(db, path),
          where('portalUserEmails', 'array-contains', userEmail.toLowerCase()),
          limit(50)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Client, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createClient(
  input: Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'portalAccessToken' | 'portalUserEmails'> & {
    portalAccessToken?: string;
  }
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('cli');
  const path = `clients/${id}`;

  const portalUsers = (input.portalUsers || []).slice(0, 20);
  const portalUserEmails = normalizeEmailList([
    input.primaryEmail,
    ...portalUsers.filter((u) => u.active).map((u) => u.email),
  ]);

  const payload = {
    clientCode: clampStr(input.clientCode || `CL-${Math.floor(1000 + Math.random() * 9000)}`, 32),
    name: clampStr(input.name, 160),
    legalName: clampStr(input.legalName ?? input.name, 180),
    tradeName: clampStr(input.tradeName ?? '', 180),
    natureOfBusiness: clampStr(input.natureOfBusiness ?? '', 160),
    entityType: input.entityType,
    category: input.category,
    status: input.status || 'active',
    pan: clampStr(input.pan, 20).toUpperCase(),
    tan: clampStr(input.tan, 20).toUpperCase(),
    cin: clampStr(input.cin, 32).toUpperCase(),
    otherRegistrations: clampStr(input.otherRegistrations, 300),
    gstRegistrations: (input.gstRegistrations || []).slice(0, 20),
    gstTaxConfig: input.gstTaxConfig || { ...DEFAULT_GST_TAX_CONFIG },
    primaryEmail: clampStr(input.primaryEmail, 160).toLowerCase(),
    phone: clampStr(input.phone, 32),
    whatsappNumber: clampStr(input.whatsappNumber ?? input.phone, 32),
    whatsappOptIn: Boolean(input.whatsappOptIn),
    whatsappConsentDate: clampStr(input.whatsappConsentDate || (input.whatsappOptIn ? new Date().toISOString().slice(0, 10) : ''), 32),
    whatsappConsentSource: clampStr(input.whatsappConsentSource || (input.whatsappOptIn ? 'Client Onboarding Form' : ''), 120),
    preferredLanguage: input.preferredLanguage || 'en',
    address: clampStr(input.address, 400),
    city: clampStr(input.city, 80),
    state: clampStr(input.state, 80),
    responsibleCaName: clampStr(input.responsibleCaName || 'CA Neeraj Sharma', 120),
    responsibleCaEmail: clampStr(input.responsibleCaEmail || 'neerajbwr89@gmail.com', 160).toLowerCase(),
    authorizedReps: (input.authorizedReps || []).slice(0, 15),
    portalUserEmails,
    portalUsers,
    fyRecords: (input.fyRecords || []).slice(0, 10),
    notes: clampStr(input.notes, 2000),
    instructions: clampStr(input.instructions, 2000),
    portalAccessToken: clampStr(input.portalAccessToken || generateAccessToken(), 128),
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'clients', id), payload);
    await logClientActivity({
      clientId: id,
      clientName: payload.name,
      portalUserEmails,
      action: 'Client Created',
      category: 'client',
      description: `Added ${payload.entityType} client ${payload.name} (${payload.pan || 'PAN pending'}) assigned to ${payload.responsibleCaName}.`,
      actorRole: 'ca',
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateClient(
  clientId: string,
  updates: Partial<Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = `clients/${clientId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.clientCode !== undefined) clean.clientCode = clampStr(updates.clientCode, 32);
    if (updates.name !== undefined) clean.name = clampStr(updates.name, 160);
    if (updates.legalName !== undefined) clean.legalName = clampStr(updates.legalName, 180);
    if (updates.tradeName !== undefined) clean.tradeName = clampStr(updates.tradeName, 180);
    if (updates.natureOfBusiness !== undefined) clean.natureOfBusiness = clampStr(updates.natureOfBusiness, 160);
    if (updates.entityType !== undefined) clean.entityType = updates.entityType;
    if (updates.category !== undefined) clean.category = updates.category;
    if (updates.status !== undefined) clean.status = updates.status;
    if (updates.pan !== undefined) clean.pan = clampStr(updates.pan, 20).toUpperCase();
    if (updates.tan !== undefined) clean.tan = clampStr(updates.tan, 20).toUpperCase();
    if (updates.cin !== undefined) clean.cin = clampStr(updates.cin, 32).toUpperCase();
    if (updates.otherRegistrations !== undefined) clean.otherRegistrations = clampStr(updates.otherRegistrations, 300);
    if (updates.gstRegistrations !== undefined) clean.gstRegistrations = updates.gstRegistrations.slice(0, 20);
    if (updates.gstTaxConfig !== undefined) clean.gstTaxConfig = updates.gstTaxConfig;
    if (updates.primaryEmail !== undefined) clean.primaryEmail = clampStr(updates.primaryEmail, 160).toLowerCase();
    if (updates.phone !== undefined) clean.phone = clampStr(updates.phone, 32);
    if (updates.whatsappNumber !== undefined) clean.whatsappNumber = clampStr(updates.whatsappNumber, 32);
    if (updates.whatsappOptIn !== undefined) clean.whatsappOptIn = Boolean(updates.whatsappOptIn);
    if (updates.whatsappConsentDate !== undefined) clean.whatsappConsentDate = clampStr(updates.whatsappConsentDate, 32);
    if (updates.whatsappConsentSource !== undefined) clean.whatsappConsentSource = clampStr(updates.whatsappConsentSource, 120);
    if (updates.preferredLanguage !== undefined) clean.preferredLanguage = updates.preferredLanguage;
    if (updates.address !== undefined) clean.address = clampStr(updates.address, 400);
    if (updates.city !== undefined) clean.city = clampStr(updates.city, 80);
    if (updates.state !== undefined) clean.state = clampStr(updates.state, 80);
    if (updates.responsibleCaName !== undefined) clean.responsibleCaName = clampStr(updates.responsibleCaName, 120);
    if (updates.responsibleCaEmail !== undefined) clean.responsibleCaEmail = clampStr(updates.responsibleCaEmail, 160).toLowerCase();
    if (updates.authorizedReps !== undefined) clean.authorizedReps = updates.authorizedReps.slice(0, 15);
    if (updates.portalUsers !== undefined) {
      clean.portalUsers = updates.portalUsers.slice(0, 20);
      const emailSeed = [
        ...(updates.primaryEmail ? [updates.primaryEmail] : []),
        ...updates.portalUsers.filter((u) => u.active).map((u) => u.email),
      ];
      if (updates.portalUserEmails) emailSeed.push(...updates.portalUserEmails);
      clean.portalUserEmails = normalizeEmailList(emailSeed);
    } else if (updates.portalUserEmails !== undefined) {
      clean.portalUserEmails = normalizeEmailList(updates.portalUserEmails);
    }
    if (updates.fyRecords !== undefined) clean.fyRecords = updates.fyRecords.slice(0, 10);
    if (updates.notes !== undefined) clean.notes = clampStr(updates.notes, 2000);
    if (updates.instructions !== undefined) clean.instructions = clampStr(updates.instructions, 2000);
    if (updates.portalAccessToken !== undefined) clean.portalAccessToken = clampStr(updates.portalAccessToken, 128);

    await updateDoc(doc(db, 'clients', clientId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateClientPortalUsers(
  client: Client,
  portalUsers: PortalUser[],
  actorRole: 'ca' | 'client'
): Promise<void> {
  const path = `clients/${client.id}`;
  const emails = normalizeEmailList([
    client.primaryEmail,
    ...portalUsers.filter((u) => u.active).map((u) => u.email),
  ]);
  try {
    await updateDoc(doc(db, 'clients', client.id), {
      portalUsers: portalUsers.slice(0, 20),
      portalUserEmails: emails,
      updatedAt: serverTimestamp(),
    });
    await logClientActivity({
      clientId: client.id,
      clientName: client.name,
      portalUserEmails: emails,
      action: 'Portal Team Updated',
      category: 'client',
      description: `Updated authorized business portal users (${portalUsers.length} members).`,
      actorRole,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ============================================================================
// REQUEST TEMPLATES (A3)
// ============================================================================

export async function fetchRequestTemplates(): Promise<RequestTemplate[]> {
  const path = 'requestTemplates';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<RequestTemplate, 'id'>) }))
      .sort((a, b) => Number(b.isSystem) - Number(a.isSystem) || a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createRequestTemplate(
  input: Omit<RequestTemplate, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('tpl');
  const path = `requestTemplates/${id}`;
  try {
    await setDoc(doc(db, 'requestTemplates', id), {
      name: clampStr(input.name, 160),
      category: input.category,
      description: clampStr(input.description, 600),
      isSystem: Boolean(input.isSystem),
      items: input.items.slice(0, 30),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteRequestTemplate(templateId: string): Promise<void> {
  const path = `requestTemplates/${templateId}`;
  try {
    await deleteDoc(doc(db, 'requestTemplates', templateId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// DOCUMENT REQUESTS (A3 & A2)
// ============================================================================

export function calculateRequestCompleteness(items: RequestChecklistItem[]): number {
  if (!items.length) return 100;
  const required = items.filter((i) => i.required);
  const pool = required.length > 0 ? required : items;
  let points = 0;
  for (const item of pool) {
    if (item.status === 'approved') points += 1;
    else if (item.status === 'uploaded') points += 0.75;
  }
  return Math.round((points / pool.length) * 100);
}

export async function fetchDocumentRequests(isStaff: boolean, userEmail: string): Promise<DocumentRequest[]> {
  const path = 'documentRequests';
  try {
    const q = isStaff
      ? query(collection(db, path), limit(200))
      : query(
          collection(db, path),
          where('portalUserEmails', 'array-contains', userEmail.toLowerCase()),
          limit(100)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<DocumentRequest, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createDocumentRequest(params: {
  client: Client;
  title: string;
  category: DocumentRequest['category'];
  templateId: string;
  financialYear: string;
  month: string;
  dueDate: string;
  instructions: string;
  requiredItems: RequestChecklistItem[];
}): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('req');
  const path = `documentRequests/${id}`;
  const items = params.requiredItems.slice(0, 30);
  const completenessScore = calculateRequestCompleteness(items);

  try {
    await setDoc(doc(db, 'documentRequests', id), {
      clientId: params.client.id,
      clientName: clampStr(params.client.name, 160),
      portalUserEmails: normalizeEmailList(params.client.portalUserEmails),
      title: clampStr(params.title, 180),
      category: params.category,
      templateId: clampStr(params.templateId, 128),
      financialYear: clampStr(params.financialYear, 16),
      month: clampStr(params.month, 32),
      dueDate: clampStr(params.dueDate, 32),
      status: 'pending',
      instructions: clampStr(params.instructions, 2000),
      requiredItems: items,
      completenessScore,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await logClientActivity({
      clientId: params.client.id,
      clientName: params.client.name,
      portalUserEmails: params.client.portalUserEmails,
      action: 'Document Request Created',
      category: 'request',
      description: `Requested "${params.title}" (${params.financialYear} · ${params.month}) with ${items.length} checklist items due ${params.dueDate}.`,
      actorRole: 'ca',
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateDocumentRequestProgress(
  request: DocumentRequest,
  requiredItems: RequestChecklistItem[],
  status: DocumentRequest['status']
): Promise<void> {
  const path = `documentRequests/${request.id}`;
  const completenessScore = calculateRequestCompleteness(requiredItems);
  try {
    await updateDoc(doc(db, 'documentRequests', request.id), {
      requiredItems: requiredItems.slice(0, 30),
      status,
      completenessScore,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ============================================================================
// DOCUMENTS & VERSION HISTORY (A3 & A2)
// ============================================================================

export async function fetchDocuments(isStaff: boolean, userEmail: string): Promise<ClientDocument[]> {
  const path = 'documents';
  try {
    const q = isStaff
      ? query(collection(db, path), limit(250))
      : query(
          collection(db, path),
          where('portalUserEmails', 'array-contains', userEmail.toLowerCase()),
          limit(150)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ClientDocument, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createClientDocumentRecord(params: {
  client: Client;
  requestId?: string;
  requestItemId?: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  storagePath: string;
  sha256: string;
  category: string;
  documentType: string;
  direction: ClientDocument['direction'];
  financialYear: string;
  month: string;
  aiAnalysis?: AiDocumentAnalysis;
  actorRole: 'ca' | 'client';
}): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('doc');
  const path = `documents/${id}`;

  const versionEntry = {
    version: 1,
    storagePath: clampStr(params.storagePath, 400),
    fileName: clampStr(params.fileName, 260),
    fileSize: params.fileSize,
    sha256: clampStr(params.sha256, 128),
    uploadedAt: new Date().toISOString(),
    uploadedByName: actor.name,
  };

  try {
    await setDoc(doc(db, 'documents', id), {
      clientId: params.client.id,
      clientName: clampStr(params.client.name, 160),
      portalUserEmails: normalizeEmailList(params.client.portalUserEmails),
      requestId: clampStr(params.requestId || '', 128),
      requestItemId: clampStr(params.requestItemId || '', 128),
      fileName: clampStr(params.fileName, 260),
      originalName: clampStr(params.originalName, 260),
      mimeType: clampStr(params.mimeType, 120),
      fileSize: params.fileSize,
      storagePath: clampStr(params.storagePath, 400),
      sha256: clampStr(params.sha256, 128),
      category: clampStr(params.category, 64),
      documentType: clampStr(params.documentType, 100),
      direction: params.direction,
      financialYear: clampStr(params.financialYear, 16),
      month: clampStr(params.month, 32),
      status: params.direction === 'firm_report' ? 'approved' : 'pending',
      reviewerNote: '',
      version: 1,
      versionHistory: [versionEntry],
      aiAnalysis: params.aiAnalysis || EMPTY_AI_ANALYSIS,
      uploadedBy: actor.uid,
      uploadedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await logClientActivity({
      clientId: params.client.id,
      clientName: params.client.name,
      portalUserEmails: params.client.portalUserEmails,
      action: params.direction === 'firm_report' ? 'Report Published' : 'Document Uploaded',
      category: 'document',
      description: `${actor.name} uploaded "${params.fileName}" (${params.category} · FY ${params.financialYear}).`,
      actorRole: params.actorRole,
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function uploadNewDocumentVersion(
  existingDoc: ClientDocument,
  meta: {
    fileName: string;
    originalName: string;
    mimeType: string;
    fileSize: number;
    storagePath: string;
    sha256: string;
    aiAnalysis?: AiDocumentAnalysis;
  },
  actorRole: 'ca' | 'client'
): Promise<void> {
  const actor = currentActor();
  const path = `documents/${existingDoc.id}`;
  const nextVersion = (existingDoc.version || 1) + 1;
  const newHistory = [
    ...(existingDoc.versionHistory || []),
    {
      version: nextVersion,
      storagePath: clampStr(meta.storagePath, 400),
      fileName: clampStr(meta.fileName, 260),
      fileSize: meta.fileSize,
      sha256: clampStr(meta.sha256, 128),
      uploadedAt: new Date().toISOString(),
      uploadedByName: actor.name,
    },
  ].slice(-20);

  try {
    await updateDoc(doc(db, 'documents', existingDoc.id), {
      fileName: clampStr(meta.fileName, 260),
      originalName: clampStr(meta.originalName, 260),
      mimeType: clampStr(meta.mimeType, 120),
      fileSize: meta.fileSize,
      storagePath: clampStr(meta.storagePath, 400),
      sha256: clampStr(meta.sha256, 128),
      status: 'pending',
      version: nextVersion,
      versionHistory: newHistory,
      aiAnalysis: meta.aiAnalysis || EMPTY_AI_ANALYSIS,
      updatedAt: serverTimestamp(),
    });

    await logClientActivity({
      clientId: existingDoc.clientId,
      clientName: existingDoc.clientName,
      portalUserEmails: existingDoc.portalUserEmails,
      action: 'Document Version Updated',
      category: 'document',
      description: `Uploaded v${nextVersion} ("${meta.fileName}") replacing "${existingDoc.fileName}".`,
      actorRole,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function reviewDocument(
  docRecord: ClientDocument,
  status: DocumentStatus,
  reviewerNote: string
): Promise<void> {
  const path = `documents/${docRecord.id}`;
  try {
    await updateDoc(doc(db, 'documents', docRecord.id), {
      status,
      reviewerNote: clampStr(reviewerNote, 1000),
      updatedAt: serverTimestamp(),
    });

    await logClientActivity({
      clientId: docRecord.clientId,
      clientName: docRecord.clientName,
      portalUserEmails: docRecord.portalUserEmails,
      action: `Document ${status.replace('_', ' ')}`,
      category: 'document',
      description: `Marked "${docRecord.fileName}" as ${status.replace('_', ' ')}${reviewerNote ? ` — ${reviewerNote}` : ''}.`,
      actorRole: 'ca',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveDocumentAiAnalysis(
  docRecord: ClientDocument,
  analysis: AiDocumentAnalysis
): Promise<void> {
  const path = `documents/${docRecord.id}`;
  try {
    await updateDoc(doc(db, 'documents', docRecord.id), {
      aiAnalysis: analysis,
      category: clampStr(analysis.suggestedCategory || docRecord.category, 64),
      documentType: clampStr(analysis.detectedType || docRecord.documentType, 100),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ============================================================================
// COMPLIANCE ITEMS (A2 & PRACTICE)
// ============================================================================

export async function fetchComplianceItems(isStaff: boolean, userEmail: string): Promise<ComplianceItem[]> {
  const path = 'complianceItems';
  try {
    const q = isStaff
      ? query(collection(db, path), limit(200))
      : query(
          collection(db, path),
          where('portalUserEmails', 'array-contains', userEmail.toLowerCase()),
          limit(100)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ComplianceItem, 'id'>) }))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createComplianceItem(
  client: Client,
  input: Omit<ComplianceItem, 'id' | 'clientId' | 'clientName' | 'portalUserEmails' | 'createdBy' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('cmp');
  const path = `complianceItems/${id}`;
  try {
    await setDoc(doc(db, 'complianceItems', id), {
      clientId: client.id,
      clientName: clampStr(client.name, 160),
      portalUserEmails: normalizeEmailList(client.portalUserEmails),
      financialYear: clampStr(input.financialYear, 16),
      period: clampStr(input.period, 32),
      complianceType: input.complianceType,
      returnSubType: clampStr(input.returnSubType || '', 64),
      customTypeName: clampStr(input.customTypeName || '', 80),
      title: clampStr(input.title, 180),
      dueDate: clampStr(input.dueDate, 32),
      originalDueDate: clampStr(input.originalDueDate || input.dueDate, 32),
      holidayAdjusted: Boolean(input.holidayAdjusted),
      recurrence: input.recurrence || 'none',
      officialCircularRef: clampStr(input.officialCircularRef || '', 160),
      linkedTaskId: clampStr(input.linkedTaskId || '', 128),
      notes: clampStr(input.notes || '', 1000),
      status: input.status,
      acknowledgementNo: clampStr(input.acknowledgementNo, 80),
      filedDate: clampStr(input.filedDate, 32),
      assignedTo: clampStr(input.assignedTo || client.responsibleCaName, 120),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateComplianceItem(
  itemId: string,
  updates: Partial<Omit<ComplianceItem, 'id' | 'clientId' | 'createdBy' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = `complianceItems/${itemId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) clean.title = clampStr(updates.title, 180);
    if (updates.period !== undefined) clean.period = clampStr(updates.period, 32);
    if (updates.financialYear !== undefined) clean.financialYear = clampStr(updates.financialYear, 16);
    if (updates.complianceType !== undefined) clean.complianceType = updates.complianceType;
    if (updates.returnSubType !== undefined) clean.returnSubType = clampStr(updates.returnSubType, 64);
    if (updates.customTypeName !== undefined) clean.customTypeName = clampStr(updates.customTypeName, 80);
    if (updates.dueDate !== undefined) clean.dueDate = clampStr(updates.dueDate, 32);
    if (updates.originalDueDate !== undefined) clean.originalDueDate = clampStr(updates.originalDueDate, 32);
    if (updates.holidayAdjusted !== undefined) clean.holidayAdjusted = Boolean(updates.holidayAdjusted);
    if (updates.recurrence !== undefined) clean.recurrence = updates.recurrence;
    if (updates.officialCircularRef !== undefined) clean.officialCircularRef = clampStr(updates.officialCircularRef, 160);
    if (updates.linkedTaskId !== undefined) clean.linkedTaskId = clampStr(updates.linkedTaskId, 128);
    if (updates.notes !== undefined) clean.notes = clampStr(updates.notes, 1000);
    if (updates.status !== undefined) clean.status = updates.status;
    if (updates.acknowledgementNo !== undefined) clean.acknowledgementNo = clampStr(updates.acknowledgementNo, 80);
    if (updates.filedDate !== undefined) clean.filedDate = clampStr(updates.filedDate, 32);
    if (updates.assignedTo !== undefined) clean.assignedTo = clampStr(updates.assignedTo, 120);
    await updateDoc(doc(db, 'complianceItems', itemId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteComplianceItem(itemId: string): Promise<void> {
  const path = `complianceItems/${itemId}`;
  try {
    await deleteDoc(doc(db, 'complianceItems', itemId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateComplianceStatus(
  item: ComplianceItem,
  status: ComplianceItem['status'],
  acknowledgementNo?: string
): Promise<void> {
  const path = `complianceItems/${item.id}`;
  try {
    await updateDoc(doc(db, 'complianceItems', item.id), {
      status,
      acknowledgementNo: clampStr(acknowledgementNo ?? item.acknowledgementNo, 80),
      filedDate: status === 'filed' ? new Date().toISOString().slice(0, 10) : item.filedDate,
      updatedAt: serverTimestamp(),
    });
    await logClientActivity({
      clientId: item.clientId,
      clientName: item.clientName,
      portalUserEmails: item.portalUserEmails,
      action: 'Compliance Updated',
      category: 'compliance',
      description: `Updated "${item.title}" (${item.period}) to ${status.replace('_', ' ')}.`,
      actorRole: 'ca',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ============================================================================
// INVOICES (A2 & PRACTICE)
// ============================================================================

export async function fetchInvoices(isStaff: boolean, userEmail: string): Promise<Invoice[]> {
  const path = 'invoices';
  try {
    const q = isStaff
      ? query(collection(db, path), limit(200))
      : query(
          collection(db, path),
          where('portalUserEmails', 'array-contains', userEmail.toLowerCase()),
          limit(100)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Invoice, 'id'>) }))
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createInvoice(
  client: Client,
  input: Omit<Invoice, 'id' | 'clientId' | 'clientName' | 'portalUserEmails' | 'createdBy' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('inv');
  const path = `invoices/${id}`;
  const subtotal = Math.max(0, Number(input.subtotal) || 0);
  const gstAmount = Math.max(0, Number(input.gstAmount) || 0);
  const totalAmount = Math.max(0, Number(input.totalAmount) || subtotal + gstAmount);
  const paidAmount = Math.max(0, Number(input.paidAmount) || 0);
  const gstType = input.gstType || (input.gstEnabled === false ? 'EXEMPT' : 'CGST_SGST');
  const cgstAmount =
    input.cgstAmount !== undefined
      ? Math.max(0, Number(input.cgstAmount) || 0)
      : gstType === 'CGST_SGST'
        ? Math.round((gstAmount / 2) * 100) / 100
        : 0;
  const sgstAmount =
    input.sgstAmount !== undefined
      ? Math.max(0, Number(input.sgstAmount) || 0)
      : gstType === 'CGST_SGST'
        ? Math.round((gstAmount - cgstAmount) * 100) / 100
        : 0;
  const igstAmount =
    input.igstAmount !== undefined
      ? Math.max(0, Number(input.igstAmount) || 0)
      : gstType === 'IGST'
        ? gstAmount
        : 0;

  try {
    await setDoc(doc(db, 'invoices', id), {
      clientId: client.id,
      clientName: clampStr(client.name, 160),
      portalUserEmails: normalizeEmailList(client.portalUserEmails),
      invoiceNumber: clampStr(input.invoiceNumber, 48),
      financialYear: clampStr(input.financialYear, 16),
      issueDate: clampStr(input.issueDate, 32),
      dueDate: clampStr(input.dueDate, 32),
      serviceDescription: clampStr(input.serviceDescription, 400),
      lineItems: (input.lineItems || []).slice(0, 25),
      gstEnabled: input.gstEnabled !== false && gstType !== 'EXEMPT',
      gstRate: Math.min(28, Math.max(0, Number(input.gstRate ?? (gstAmount > 0 ? 18 : 0)))),
      gstType,
      cgstAmount,
      sgstAmount,
      igstAmount,
      clientGstin: clampStr(input.clientGstin ?? client.gstRegistrations?.[0]?.gstin ?? '', 20),
      placeOfSupply: clampStr(input.placeOfSupply ?? client.state ?? 'Maharashtra', 80),
      billingCycle: input.billingCycle || 'one_time',
      feeStructureId: clampStr(input.feeStructureId || '', 128),
      subtotal,
      gstAmount,
      totalAmount,
      creditAdjusted: Math.max(0, Number(input.creditAdjusted) || 0),
      paidAmount,
      payments: (input.payments || []).slice(0, 50),
      reminderCount: Math.max(0, Number(input.reminderCount) || 0),
      lastReminderAt: clampStr(input.lastReminderAt || '', 40),
      notes: clampStr(input.notes || '', 1000),
      status: input.status,
      paymentMethod: clampStr(input.paymentMethod, 64),
      paidDate: clampStr(input.paidDate, 32),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logClientActivity({
      clientId: client.id,
      clientName: client.name,
      portalUserEmails: client.portalUserEmails,
      action: 'Invoice Issued',
      category: 'invoice',
      description: `Issued invoice ${input.invoiceNumber} (${input.serviceDescription}) for ₹${totalAmount.toLocaleString('en-IN')}.`,
      actorRole: 'ca',
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function recordInvoicePayment(
  invoice: Invoice,
  payment: {
    amount: number;
    date: string;
    method: string;
    referenceNo: string;
    note: string;
  }
): Promise<void> {
  const actor = currentActor();
  const path = `invoices/${invoice.id}`;
  const cleanAmount = Math.max(0, Math.round(Number(payment.amount) * 100) / 100);
  const netPayable = Math.max(0, invoice.totalAmount - (invoice.creditAdjusted || 0));
  const nextPaid = Math.min(netPayable, Math.round((invoice.paidAmount + cleanAmount) * 100) / 100);
  const nextStatus: Invoice['status'] =
    nextPaid >= netPayable - 0.01 ? 'paid' : nextPaid > 0 ? 'partially_paid' : invoice.status;

  const newEntry: InvoicePaymentRecord = {
    id: generateSafeId('pay'),
    amount: cleanAmount,
    date: clampStr(payment.date || new Date().toISOString().slice(0, 10), 32),
    method: clampStr(payment.method || 'NEFT / UPI', 64),
    referenceNo: clampStr(payment.referenceNo || '', 80),
    note: clampStr(payment.note || '', 300),
    recordedBy: actor.name,
  };
  const nextPayments = [...(invoice.payments || []), newEntry].slice(-50);

  try {
    await updateDoc(doc(db, 'invoices', invoice.id), {
      paidAmount: nextPaid,
      payments: nextPayments,
      status: nextStatus,
      paymentMethod: newEntry.method,
      paidDate: newEntry.date,
      updatedAt: serverTimestamp(),
    });
    await logClientActivity({
      clientId: invoice.clientId,
      clientName: invoice.clientName,
      portalUserEmails: invoice.portalUserEmails,
      action: nextStatus === 'paid' ? 'Invoice Paid' : 'Partial Payment Recorded',
      category: 'invoice',
      description: `Recorded ₹${cleanAmount.toLocaleString('en-IN')} payment for ${invoice.invoiceNumber} via ${newEntry.method}${newEntry.referenceNo ? ` (Ref: ${newEntry.referenceNo})` : ''}.`,
      actorRole: 'ca',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markInvoicePaid(invoice: Invoice, paymentMethod: string): Promise<void> {
  const netRemaining = Math.max(
    0,
    invoice.totalAmount - (invoice.creditAdjusted || 0) - invoice.paidAmount
  );
  await recordInvoicePayment(invoice, {
    amount: netRemaining > 0 ? netRemaining : invoice.totalAmount,
    date: new Date().toISOString().slice(0, 10),
    method: paymentMethod || 'NEFT / UPI',
    referenceNo: '',
    note: 'Marked paid in full',
  });
}

export async function sendInvoicePaymentReminder(invoice: Invoice, client?: Client | null): Promise<void> {
  const path = `invoices/${invoice.id}`;
  const nowIso = new Date().toISOString();
  const outstanding = Math.max(
    0,
    invoice.totalAmount - (invoice.creditAdjusted || 0) - invoice.paidAmount
  );
  try {
    await updateDoc(doc(db, 'invoices', invoice.id), {
      reminderCount: (invoice.reminderCount || 0) + 1,
      lastReminderAt: nowIso,
      updatedAt: serverTimestamp(),
    });
    if (client) {
      await createNotification({
        recipientScope: 'client',
        client,
        category: 'invoice',
        severity: 'warning',
        title: `Payment Reminder: Invoice ${invoice.invoiceNumber}`,
        body: `Outstanding fee balance of ₹${outstanding.toLocaleString('en-IN')} (due ${invoice.dueDate}) is pending. Kindly settle via NEFT/UPI and share payment reference.`,
      });
    }
    await logClientActivity({
      clientId: invoice.clientId,
      clientName: invoice.clientName,
      portalUserEmails: invoice.portalUserEmails,
      action: 'Payment Reminder Sent',
      category: 'invoice',
      description: `Sent payment reminder #${(invoice.reminderCount || 0) + 1} for ${invoice.invoiceNumber} (Outstanding: ₹${outstanding.toLocaleString('en-IN')}).`,
      actorRole: 'ca',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteInvoice(invoiceId: string): Promise<void> {
  const path = `invoices/${invoiceId}`;
  try {
    await deleteDoc(doc(db, 'invoices', invoiceId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// QUERIES & COMMUNICATION THREADS (A2 & PRACTICE)
// ============================================================================

export async function fetchQueries(isStaff: boolean, userEmail: string): Promise<ClientQuery[]> {
  const path = 'queries';
  try {
    const q = isStaff
      ? query(collection(db, path), limit(200))
      : query(
          collection(db, path),
          where('portalUserEmails', 'array-contains', userEmail.toLowerCase()),
          limit(100)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ClientQuery, 'id'>) }))
      .sort((a, b) => (b.updatedAt?.toMillis() || 0) - (a.updatedAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchQueryMessages(queryId: string): Promise<QueryMessage[]> {
  const path = `queries/${queryId}/messages`;
  try {
    const snap = await getDocs(
      query(collection(db, 'queries', queryId, 'messages'), orderBy('createdAt', 'asc'), limit(100))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QueryMessage, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createClientQuery(params: {
  client: Client;
  subject: string;
  category: ClientQuery['category'];
  priority: ClientQuery['priority'];
  financialYear: string;
  initialMessage: string;
  actorRole: 'ca' | 'client';
}): Promise<string> {
  const actor = currentActor();
  const qId = generateSafeId('qry');
  const mId = generateSafeId('msg');
  const path = `queries/${qId}`;

  try {
    await setDoc(doc(db, 'queries', qId), {
      clientId: params.client.id,
      clientName: clampStr(params.client.name, 160),
      portalUserEmails: normalizeEmailList(params.client.portalUserEmails),
      subject: clampStr(params.subject, 200),
      category: params.category,
      priority: params.priority,
      status: 'open',
      financialYear: clampStr(params.financialYear, 16),
      createdBy: actor.uid,
      createdByName: actor.name,
      createdByRole: params.actorRole,
      lastMessagePreview: clampStr(params.initialMessage, 300),
      messageCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'queries', qId, 'messages', mId), {
      senderUid: actor.uid,
      senderName: actor.name,
      senderRole: params.actorRole,
      body: clampStr(params.initialMessage, 3000),
      attachmentName: '',
      attachmentStoragePath: '',
      createdAt: serverTimestamp(),
    });

    await logClientActivity({
      clientId: params.client.id,
      clientName: params.client.name,
      portalUserEmails: params.client.portalUserEmails,
      action: 'Query Raised',
      category: 'query',
      description: `${actor.name} opened query "${params.subject}" (${params.category}).`,
      actorRole: params.actorRole,
    });

    return qId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function sendQueryReply(params: {
  queryRecord: ClientQuery;
  body: string;
  actorRole: 'ca' | 'client';
  attachmentName?: string;
  attachmentStoragePath?: string;
}): Promise<void> {
  const actor = currentActor();
  const mId = generateSafeId('msg');
  const msgPath = `queries/${params.queryRecord.id}/messages/${mId}`;

  try {
    await setDoc(doc(db, 'queries', params.queryRecord.id, 'messages', mId), {
      senderUid: actor.uid,
      senderName: actor.name,
      senderRole: params.actorRole,
      body: clampStr(params.body, 3000),
      attachmentName: clampStr(params.attachmentName || '', 260),
      attachmentStoragePath: clampStr(params.attachmentStoragePath || '', 400),
      createdAt: serverTimestamp(),
    });

    const nextCount = (params.queryRecord.messageCount || 0) + 1;
    const updatePayload: Record<string, unknown> = {
      lastMessagePreview: clampStr(params.body, 300),
      messageCount: nextCount,
      updatedAt: serverTimestamp(),
    };
    if (params.actorRole === 'ca' && params.queryRecord.status === 'open') {
      updatePayload.status = 'in_progress';
    }
    await updateDoc(doc(db, 'queries', params.queryRecord.id), updatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, msgPath);
  }
}

export async function updateQueryStatus(
  queryRecord: ClientQuery,
  status: ClientQuery['status']
): Promise<void> {
  const path = `queries/${queryRecord.id}`;
  try {
    await updateDoc(doc(db, 'queries', queryRecord.id), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function getAdminAccessRecord(uid: string): Promise<AdminAccessRecord | null> {
  const path = `admins/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Omit<AdminAccessRecord, 'uid'>;
    return { uid: snap.id, ...data };
  } catch {
    return null;
  }
}

export async function checkIsStaffAdmin(uid: string): Promise<boolean> {
  const rec = await getAdminAccessRecord(uid);
  return Boolean(rec);
}

export async function fetchRegisteredUsers(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateOwnRequestedRole(
  uid: string,
  requestedRole: RequestedAccountRole,
  designation: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      requestedRole,
      designation: clampStr(
        designation || (requestedRole === 'ca' ? 'Chartered Accountant' : 'Client Portal User'),
        100
      ),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function approveUserAsFirmStaff(
  targetUser: UserProfile,
  staffRole: StaffRole = 'Senior CA'
): Promise<void> {
  const adminPath = `admins/${targetUser.uid}`;
  const userPath = `users/${targetUser.uid}`;
  try {
    await setDoc(doc(db, 'admins', targetUser.uid), {
      email: clampStr(targetUser.email.toLowerCase(), 160),
      name: clampStr(targetUser.displayName || targetUser.email.split('@')[0], 120),
      role: 'ca',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, adminPath);
  }

  try {
    await updateDoc(doc(db, 'users', targetUser.uid), {
      role: 'ca',
      requestedRole: 'ca',
      designation: clampStr(staffRole, 100),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, userPath);
  }
}

export async function declineFirmStaffRequest(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      requestedRole: 'client',
      designation: 'Client Portal User',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ============================================================================
// A5: COMPLIANCE CONFIGS (OFFICIAL DUE-DATE RULES, HOLIDAYS & CUSTOM TYPES)
// ============================================================================

export async function fetchComplianceConfigs(): Promise<ComplianceConfig[]> {
  const path = 'complianceConfigs';
  try {
    const snap = await getDocs(query(collection(db, path), limit(150)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ComplianceConfig, 'id'>) }))
      .sort((a, b) => a.configType.localeCompare(b.configType) || a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createComplianceConfig(
  input: Omit<ComplianceConfig, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('cfg');
  const path = `complianceConfigs/${id}`;
  try {
    await setDoc(doc(db, 'complianceConfigs', id), {
      configType: input.configType,
      name: clampStr(input.name, 160),
      category: clampStr(input.category || 'Custom', 64),
      returnSubType: clampStr(input.returnSubType || '', 64),
      frequency: input.frequency || 'none',
      dueDay: Math.min(31, Math.max(0, Number(input.dueDay) || 0)),
      dueMonth: Math.min(12, Math.max(0, Number(input.dueMonth) || 0)),
      holidayDate: clampStr(input.holidayDate || '', 32),
      holidayScope: clampStr(input.holidayScope || 'All India', 64),
      shiftOnHoliday: input.shiftOnHoliday !== false,
      officialSourceRef: clampStr(input.officialSourceRef || '', 240),
      lastVerifiedDate: clampStr(input.lastVerifiedDate || new Date().toISOString().slice(0, 10), 32),
      description: clampStr(input.description || '', 600),
      active: input.active !== false,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateComplianceConfig(
  configId: string,
  updates: Partial<Omit<ComplianceConfig, 'id' | 'configType' | 'createdBy' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = `complianceConfigs/${configId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.name !== undefined) clean.name = clampStr(updates.name, 160);
    if (updates.category !== undefined) clean.category = clampStr(updates.category, 64);
    if (updates.returnSubType !== undefined) clean.returnSubType = clampStr(updates.returnSubType, 64);
    if (updates.frequency !== undefined) clean.frequency = updates.frequency;
    if (updates.dueDay !== undefined) clean.dueDay = Math.min(31, Math.max(0, Number(updates.dueDay) || 0));
    if (updates.dueMonth !== undefined) clean.dueMonth = Math.min(12, Math.max(0, Number(updates.dueMonth) || 0));
    if (updates.holidayDate !== undefined) clean.holidayDate = clampStr(updates.holidayDate, 32);
    if (updates.holidayScope !== undefined) clean.holidayScope = clampStr(updates.holidayScope, 64);
    if (updates.shiftOnHoliday !== undefined) clean.shiftOnHoliday = Boolean(updates.shiftOnHoliday);
    if (updates.officialSourceRef !== undefined) clean.officialSourceRef = clampStr(updates.officialSourceRef, 240);
    if (updates.lastVerifiedDate !== undefined) clean.lastVerifiedDate = clampStr(updates.lastVerifiedDate, 32);
    if (updates.description !== undefined) clean.description = clampStr(updates.description, 600);
    if (updates.active !== undefined) clean.active = Boolean(updates.active);
    await updateDoc(doc(db, 'complianceConfigs', configId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteComplianceConfig(configId: string): Promise<void> {
  const path = `complianceConfigs/${configId}`;
  try {
    await deleteDoc(doc(db, 'complianceConfigs', configId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// A4: COMMUNICATION TEMPLATES, LOGS & IN-APP NOTIFICATIONS
// ============================================================================

export async function fetchCommunicationTemplates(): Promise<CommunicationTemplate[]> {
  const path = 'communicationTemplates';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CommunicationTemplate, 'id'>) }))
      .sort((a, b) => Number(b.isSystem) - Number(a.isSystem) || a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createCommunicationTemplate(
  input: Omit<CommunicationTemplate, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('ctpl');
  const path = `communicationTemplates/${id}`;
  try {
    await setDoc(doc(db, 'communicationTemplates', id), {
      name: clampStr(input.name, 160),
      eventType: input.eventType,
      channel: input.channel,
      metaTemplateName: clampStr(input.metaTemplateName || '', 100),
      metaApprovalStatus: input.metaApprovalStatus || 'local_custom',
      subjectEn: clampStr(input.subjectEn || '', 200),
      bodyEn: clampStr(input.bodyEn, 2000),
      bodyHi: clampStr(input.bodyHi || '', 2000),
      bodyGu: clampStr(input.bodyGu || '', 2000),
      isSystem: Boolean(input.isSystem),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCommunicationTemplate(
  templateId: string,
  updates: Partial<Omit<CommunicationTemplate, 'id' | 'isSystem' | 'createdBy' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = `communicationTemplates/${templateId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.name !== undefined) clean.name = clampStr(updates.name, 160);
    if (updates.eventType !== undefined) clean.eventType = updates.eventType;
    if (updates.channel !== undefined) clean.channel = updates.channel;
    if (updates.metaTemplateName !== undefined) clean.metaTemplateName = clampStr(updates.metaTemplateName, 100);
    if (updates.metaApprovalStatus !== undefined) clean.metaApprovalStatus = updates.metaApprovalStatus;
    if (updates.subjectEn !== undefined) clean.subjectEn = clampStr(updates.subjectEn, 200);
    if (updates.bodyEn !== undefined) clean.bodyEn = clampStr(updates.bodyEn, 2000);
    if (updates.bodyHi !== undefined) clean.bodyHi = clampStr(updates.bodyHi, 2000);
    if (updates.bodyGu !== undefined) clean.bodyGu = clampStr(updates.bodyGu, 2000);
    await updateDoc(doc(db, 'communicationTemplates', templateId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCommunicationTemplate(templateId: string): Promise<void> {
  const path = `communicationTemplates/${templateId}`;
  try {
    await deleteDoc(doc(db, 'communicationTemplates', templateId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchCommunicationLogs(isStaff: boolean, userEmail: string, clientId?: string): Promise<CommunicationLog[]> {
  const path = 'communicationLogs';
  try {
    const constraints: QueryConstraint[] = [];
    if (!isStaff) {
      constraints.push(where('portalUserEmails', 'array-contains', userEmail.toLowerCase()));
    }
    if (clientId) {
      constraints.push(where('clientId', '==', clientId));
    }
    constraints.push(limit(250));
    const snap = await getDocs(query(collection(db, path), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CommunicationLog, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createCommunicationLog(params: {
  client: Client;
  channel: CommunicationLog['channel'];
  eventType: CommunicationLog['eventType'];
  language: CommunicationLog['language'];
  templateId?: string;
  templateName?: string;
  campaignId?: string;
  recipient: string;
  subject?: string;
  messageBody: string;
  consentVerified: boolean;
  providerMode: CommunicationLog['providerMode'];
  providerMessageId?: string;
  deliveryStatus: CommunicationLog['deliveryStatus'];
  errorMessage?: string;
}): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('comm');
  const path = `communicationLogs/${id}`;
  try {
    await setDoc(doc(db, 'communicationLogs', id), {
      clientId: params.client.id,
      clientName: clampStr(params.client.name, 160),
      portalUserEmails: normalizeEmailList(params.client.portalUserEmails),
      channel: params.channel,
      eventType: params.eventType,
      language: params.language,
      templateId: clampStr(params.templateId || '', 128),
      templateName: clampStr(params.templateName || 'Custom Message', 160),
      campaignId: clampStr(params.campaignId || '', 128),
      recipient: clampStr(params.recipient || params.client.primaryEmail, 160),
      subject: clampStr(params.subject || '', 200),
      messageBody: clampStr(params.messageBody, 2500),
      consentVerified: Boolean(params.consentVerified),
      providerMode: params.providerMode,
      providerMessageId: clampStr(params.providerMessageId || '', 160),
      deliveryStatus: params.deliveryStatus,
      clientResponse: '',
      errorMessage: clampStr(params.errorMessage || '', 400),
      sentByUid: actor.uid,
      sentByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCommunicationLogStatus(
  logId: string,
  updates: {
    deliveryStatus?: CommunicationLog['deliveryStatus'];
    clientResponse?: string;
    errorMessage?: string;
    providerMessageId?: string;
  }
): Promise<void> {
  const path = `communicationLogs/${logId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.deliveryStatus !== undefined) clean.deliveryStatus = updates.deliveryStatus;
    if (updates.clientResponse !== undefined) clean.clientResponse = clampStr(updates.clientResponse, 1000);
    if (updates.errorMessage !== undefined) clean.errorMessage = clampStr(updates.errorMessage, 400);
    if (updates.providerMessageId !== undefined) clean.providerMessageId = clampStr(updates.providerMessageId, 160);
    await updateDoc(doc(db, 'communicationLogs', logId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchNotifications(isStaff: boolean, userEmail: string): Promise<AppNotification[]> {
  const path = 'notifications';
  try {
    const q = isStaff
      ? query(collection(db, path), limit(120))
      : query(
          collection(db, path),
          where('recipientScope', '==', 'client'),
          where('portalUserEmails', 'array-contains', userEmail.toLowerCase()),
          limit(80)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createNotification(params: {
  recipientScope: 'firm' | 'client';
  client?: Client | null;
  category: AppNotification['category'];
  severity: AppNotification['severity'];
  title: string;
  body: string;
}): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('ntf');
  const path = `notifications/${id}`;
  try {
    await setDoc(doc(db, 'notifications', id), {
      recipientScope: params.recipientScope,
      clientId: params.client?.id || '',
      clientName: clampStr(params.client?.name || '', 160),
      portalUserEmails: params.client ? normalizeEmailList(params.client.portalUserEmails) : [],
      category: params.category,
      severity: params.severity,
      title: clampStr(params.title, 180),
      body: clampStr(params.body, 600),
      isRead: false,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      isRead: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ============================================================================
// A6: STAFF TEAM ROSTER, TASKS & TASK COMMENTS
// ============================================================================

export async function fetchStaffMembers(): Promise<StaffMember[]> {
  const path = 'staffMembers';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<StaffMember, 'id'>) }))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createStaffMember(
  input: Omit<StaffMember, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('stf');
  const path = `staffMembers/${id}`;
  try {
    await setDoc(doc(db, 'staffMembers', id), {
      name: clampStr(input.name, 120),
      email: clampStr(input.email, 160).toLowerCase(),
      role: input.role,
      department: input.department,
      weeklyCapacityHours: Math.min(100, Math.max(0, Number(input.weeklyCapacityHours) || 40)),
      canApprove: Boolean(input.canApprove),
      active: input.active !== false,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateStaffMember(
  staffId: string,
  updates: Partial<Omit<StaffMember, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = `staffMembers/${staffId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.name !== undefined) clean.name = clampStr(updates.name, 120);
    if (updates.email !== undefined) clean.email = clampStr(updates.email, 160).toLowerCase();
    if (updates.role !== undefined) clean.role = updates.role;
    if (updates.department !== undefined) clean.department = updates.department;
    if (updates.weeklyCapacityHours !== undefined) {
      clean.weeklyCapacityHours = Math.min(100, Math.max(0, Number(updates.weeklyCapacityHours) || 40));
    }
    if (updates.canApprove !== undefined) clean.canApprove = Boolean(updates.canApprove);
    if (updates.active !== undefined) clean.active = Boolean(updates.active);
    await updateDoc(doc(db, 'staffMembers', staffId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteStaffMember(staffId: string): Promise<void> {
  const path = `staffMembers/${staffId}`;
  try {
    await deleteDoc(doc(db, 'staffMembers', staffId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchTasks(): Promise<PracticeTask[]> {
  const path = 'tasks';
  try {
    const snap = await getDocs(query(collection(db, path), limit(250)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PracticeTask, 'id'>) }))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createTask(
  input: Omit<
    PracticeTask,
    'id' | 'assigneeEmails' | 'commentCount' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
  >
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('tsk');
  const path = `tasks/${id}`;
  const assignees = (input.assignees || []).slice(0, 15);
  const assigneeEmails = normalizeEmailList(assignees.map((a) => a.email)).slice(0, 15);

  try {
    await setDoc(doc(db, 'tasks', id), {
      clientId: clampStr(input.clientId || '', 128),
      clientName: clampStr(input.clientName || 'Internal Practice', 160),
      title: clampStr(input.title, 200),
      description: clampStr(input.description || '', 2000),
      category: input.category,
      financialYear: clampStr(input.financialYear || '2026-27', 16),
      priority: input.priority,
      status: input.status || 'todo',
      dueDate: clampStr(input.dueDate, 32),
      assignees,
      assigneeEmails,
      checklist: (input.checklist || []).slice(0, 30),
      attachments: (input.attachments || []).slice(0, 15),
      dependsOnTaskIds: (input.dependsOnTaskIds || []).slice(0, 10),
      recurrence: input.recurrence || 'none',
      requiresApproval: Boolean(input.requiresApproval),
      approvalStatus: input.requiresApproval ? (input.approvalStatus || 'pending') : 'not_required',
      approvedByName: clampStr(input.approvedByName || '', 120),
      approvedAt: clampStr(input.approvedAt || '', 40),
      approvalNote: clampStr(input.approvalNote || '', 600),
      estimatedHours: Math.min(1000, Math.max(0, Number(input.estimatedHours) || 0)),
      loggedHours: Math.min(1000, Math.max(0, Number(input.loggedHours) || 0)),
      completedAt: clampStr(input.completedAt || '', 40),
      linkedComplianceId: clampStr(input.linkedComplianceId || '', 128),
      commentCount: 0,
      createdBy: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTask(
  taskId: string,
  updates: Partial<Omit<PracticeTask, 'id' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = `tasks/${taskId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.clientId !== undefined) clean.clientId = clampStr(updates.clientId, 128);
    if (updates.clientName !== undefined) clean.clientName = clampStr(updates.clientName, 160);
    if (updates.title !== undefined) clean.title = clampStr(updates.title, 200);
    if (updates.description !== undefined) clean.description = clampStr(updates.description, 2000);
    if (updates.category !== undefined) clean.category = updates.category;
    if (updates.financialYear !== undefined) clean.financialYear = clampStr(updates.financialYear, 16);
    if (updates.priority !== undefined) clean.priority = updates.priority;
    if (updates.status !== undefined) clean.status = updates.status;
    if (updates.dueDate !== undefined) clean.dueDate = clampStr(updates.dueDate, 32);
    if (updates.assignees !== undefined) {
      const sliced = updates.assignees.slice(0, 15);
      clean.assignees = sliced;
      clean.assigneeEmails = normalizeEmailList(sliced.map((a) => a.email)).slice(0, 15);
    }
    if (updates.checklist !== undefined) clean.checklist = updates.checklist.slice(0, 30);
    if (updates.attachments !== undefined) clean.attachments = updates.attachments.slice(0, 15);
    if (updates.dependsOnTaskIds !== undefined) clean.dependsOnTaskIds = updates.dependsOnTaskIds.slice(0, 10);
    if (updates.recurrence !== undefined) clean.recurrence = updates.recurrence;
    if (updates.requiresApproval !== undefined) clean.requiresApproval = Boolean(updates.requiresApproval);
    if (updates.approvalStatus !== undefined) clean.approvalStatus = updates.approvalStatus;
    if (updates.approvedByName !== undefined) clean.approvedByName = clampStr(updates.approvedByName, 120);
    if (updates.approvedAt !== undefined) clean.approvedAt = clampStr(updates.approvedAt, 40);
    if (updates.approvalNote !== undefined) clean.approvalNote = clampStr(updates.approvalNote, 600);
    if (updates.estimatedHours !== undefined) clean.estimatedHours = Math.min(1000, Math.max(0, Number(updates.estimatedHours) || 0));
    if (updates.loggedHours !== undefined) clean.loggedHours = Math.min(1000, Math.max(0, Number(updates.loggedHours) || 0));
    if (updates.completedAt !== undefined) clean.completedAt = clampStr(updates.completedAt, 40);
    if (updates.linkedComplianceId !== undefined) clean.linkedComplianceId = clampStr(updates.linkedComplianceId, 128);
    if (updates.commentCount !== undefined) clean.commentCount = Math.max(0, Number(updates.commentCount) || 0);
    await updateDoc(doc(db, 'tasks', taskId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTask(taskId: string): Promise<void> {
  const path = `tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'tasks', taskId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchTaskComments(taskId: string): Promise<TaskComment[]> {
  const path = `tasks/${taskId}/comments`;
  try {
    const snap = await getDocs(
      query(collection(db, 'tasks', taskId, 'comments'), orderBy('createdAt', 'asc'), limit(100))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TaskComment, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addTaskComment(task: PracticeTask, body: string): Promise<void> {
  const actor = currentActor();
  const cId = generateSafeId('cmt');
  const path = `tasks/${task.id}/comments/${cId}`;
  try {
    await setDoc(doc(db, 'tasks', task.id, 'comments', cId), {
      authorUid: actor.uid,
      authorName: actor.name,
      body: clampStr(body, 2000),
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'tasks', task.id), {
      commentCount: (task.commentCount || 0) + 1,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// ============================================================================
// A7: CLIENT FEE STRUCTURES & CREDIT NOTES
// ============================================================================

export async function fetchFeeStructures(): Promise<ClientFeeStructure[]> {
  const path = 'feeStructures';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ClientFeeStructure, 'id'>) }))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.nextBillingDate.localeCompare(b.nextBillingDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createFeeStructure(
  client: Client,
  input: Omit<ClientFeeStructure, 'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('fee');
  const path = `feeStructures/${id}`;
  try {
    await setDoc(doc(db, 'feeStructures', id), {
      clientId: client.id,
      clientName: clampStr(client.name, 160),
      title: clampStr(input.title, 180),
      serviceCategory: input.serviceCategory,
      billingCycle: input.billingCycle,
      baseFee: Math.max(0, Number(input.baseFee) || 0),
      gstEnabled: Boolean(input.gstEnabled),
      gstRate: Math.min(28, Math.max(0, Number(input.gstRate) || 0)),
      gstType: input.gstType,
      sacCode: clampStr(input.sacCode || '998221', 16),
      nextBillingDate: clampStr(input.nextBillingDate, 32),
      autoGenerateReminder: Boolean(input.autoGenerateReminder),
      active: input.active !== false,
      notes: clampStr(input.notes || '', 600),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateFeeStructure(
  structureId: string,
  updates: Partial<Omit<ClientFeeStructure, 'id' | 'clientId' | 'createdBy' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = `feeStructures/${structureId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) clean.title = clampStr(updates.title, 180);
    if (updates.serviceCategory !== undefined) clean.serviceCategory = updates.serviceCategory;
    if (updates.billingCycle !== undefined) clean.billingCycle = updates.billingCycle;
    if (updates.baseFee !== undefined) clean.baseFee = Math.max(0, Number(updates.baseFee) || 0);
    if (updates.gstEnabled !== undefined) clean.gstEnabled = Boolean(updates.gstEnabled);
    if (updates.gstRate !== undefined) clean.gstRate = Math.min(28, Math.max(0, Number(updates.gstRate) || 0));
    if (updates.gstType !== undefined) clean.gstType = updates.gstType;
    if (updates.sacCode !== undefined) clean.sacCode = clampStr(updates.sacCode, 16);
    if (updates.nextBillingDate !== undefined) clean.nextBillingDate = clampStr(updates.nextBillingDate, 32);
    if (updates.autoGenerateReminder !== undefined) clean.autoGenerateReminder = Boolean(updates.autoGenerateReminder);
    if (updates.active !== undefined) clean.active = Boolean(updates.active);
    if (updates.notes !== undefined) clean.notes = clampStr(updates.notes, 600);
    await updateDoc(doc(db, 'feeStructures', structureId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFeeStructure(structureId: string): Promise<void> {
  const path = `feeStructures/${structureId}`;
  try {
    await deleteDoc(doc(db, 'feeStructures', structureId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchCreditNotes(): Promise<CreditNote[]> {
  const path = 'creditNotes';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CreditNote, 'id'>) }))
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createCreditNote(params: {
  client: Client;
  invoice?: Invoice | null;
  creditNoteNumber: string;
  financialYear: string;
  issueDate: string;
  reason: string;
  baseAmount: number;
  gstAmount: number;
  applyToInvoice: boolean;
}): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('cn');
  const path = `creditNotes/${id}`;
  const baseAmount = Math.max(0, Math.round(Number(params.baseAmount) * 100) / 100);
  const gstAmount = Math.max(0, Math.round(Number(params.gstAmount) * 100) / 100);
  const totalCredit = Math.round((baseAmount + gstAmount) * 100) / 100;
  const applied = Boolean(params.applyToInvoice && params.invoice);

  try {
    await setDoc(doc(db, 'creditNotes', id), {
      creditNoteNumber: clampStr(params.creditNoteNumber, 48),
      clientId: params.client.id,
      clientName: clampStr(params.client.name, 160),
      invoiceId: params.invoice?.id || '',
      invoiceNumber: clampStr(params.invoice?.invoiceNumber || '', 48),
      financialYear: clampStr(params.financialYear, 16),
      issueDate: clampStr(params.issueDate, 32),
      reason: clampStr(params.reason, 400),
      baseAmount,
      gstAmount,
      totalCredit,
      status: applied ? 'applied' : 'issued',
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (applied && params.invoice) {
      const nextCredit = Math.min(
        params.invoice.totalAmount,
        Math.round(((params.invoice.creditAdjusted || 0) + totalCredit) * 100) / 100
      );
      const netRemaining = Math.max(0, params.invoice.totalAmount - nextCredit - params.invoice.paidAmount);
      const nextStatus: Invoice['status'] =
        netRemaining <= 0.01 ? 'paid' : params.invoice.paidAmount > 0 ? 'partially_paid' : params.invoice.status;

      await updateDoc(doc(db, 'invoices', params.invoice.id), {
        creditAdjusted: nextCredit,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    }

    await logClientActivity({
      clientId: params.client.id,
      clientName: params.client.name,
      portalUserEmails: params.client.portalUserEmails,
      action: 'Credit Note Issued',
      category: 'invoice',
      description: `Issued credit note ${params.creditNoteNumber} for ₹${totalCredit.toLocaleString('en-IN')}${params.invoice ? ` against ${params.invoice.invoiceNumber}` : ''} — ${params.reason}.`,
      actorRole: 'ca',
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// ============================================================================
// A9: ADMIN ROLES, CLIENT/DOCUMENT ACCESS, FIRM ISOLATION, AUDIT & SESSIONS
// ============================================================================

export const DEFAULT_FIRM_ID = 'firm_ledgeraxis_primary';

export async function fetchAdminAccessRecords(): Promise<AdminAccessRecord[]> {
  const path = 'admins';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => ({ uid: d.id, ...(d.data() as Omit<AdminAccessRecord, 'uid'>) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertAdminAccessRecord(params: {
  uid: string;
  email: string;
  name: string;
  role: FirmAccessRole;
  firmId: string;
  allowedClientIds: string[];
  documentPermissions: DocumentPermissions;
  isExisting: boolean;
}): Promise<void> {
  const path = `admins/${params.uid}`;
  try {
    if (params.isExisting) {
      await updateDoc(doc(db, 'admins', params.uid), {
        name: clampStr(params.name, 120),
        role: params.role,
        firmId: clampStr(params.firmId || DEFAULT_FIRM_ID, 80),
        allowedClientIds: params.allowedClientIds.slice(0, 100),
        documentPermissions: params.documentPermissions,
      });
    } else {
      await setDoc(doc(db, 'admins', params.uid), {
        email: clampStr(params.email.toLowerCase(), 160),
        name: clampStr(params.name, 120),
        role: params.role,
        firmId: clampStr(params.firmId || DEFAULT_FIRM_ID, 80),
        allowedClientIds: params.allowedClientIds.slice(0, 100),
        documentPermissions: params.documentPermissions,
        createdAt: serverTimestamp(),
      });
    }
    // Sync user profile role if present
    try {
      await updateDoc(doc(db, 'users', params.uid), {
        role: params.role,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore if /users/{uid} does not exist yet
    }
  } catch (err) {
    handleFirestoreError(err, params.isExisting ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteAdminAccessRecord(uid: string): Promise<void> {
  const path = `admins/${uid}`;
  try {
    await deleteDoc(doc(db, 'admins', uid));
    try {
      await updateDoc(doc(db, 'users', uid), {
        role: 'client',
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore if profile missing
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateDocumentAccessLevel(
  docId: string,
  accessLevel: DocumentAccessLevel
): Promise<void> {
  const path = `documents/${docId}`;
  try {
    await updateDoc(doc(db, 'documents', docId), {
      accessLevel,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchFirmSettings(firmId: string = DEFAULT_FIRM_ID): Promise<FirmSettings | null> {
  const path = `firmSettings/${firmId}`;
  try {
    const snap = await getDoc(doc(db, 'firmSettings', firmId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<FirmSettings, 'id'>) };
  } catch {
    return null;
  }
}

export async function saveFirmSettings(
  firmId: string,
  input: Omit<FirmSettings, 'id' | 'firmId' | 'updatedBy' | 'updatedAt'>
): Promise<void> {
  const actor = currentActor();
  const safeFirmId = clampStr(firmId || DEFAULT_FIRM_ID, 80);
  const path = `firmSettings/${safeFirmId}`;
  try {
    await setDoc(doc(db, 'firmSettings', safeFirmId), {
      firmId: safeFirmId,
      firmName: clampStr(input.firmName || 'LedgerAxis Chartered Accountants', 160),
      firmGstin: clampStr(input.firmGstin || '', 20).toUpperCase(),
      firmPan: clampStr(input.firmPan || '', 20).toUpperCase(),
      firmAddress: clampStr(input.firmAddress || '', 400),
      firmCity: clampStr(input.firmCity || '', 80),
      firmState: clampStr(input.firmState || 'Maharashtra', 80),
      firmEmail: clampStr(input.firmEmail || actor.email, 160),
      firmPhone: clampStr(input.firmPhone || '', 32),
      bankDetails: clampStr(input.bankDetails || '', 400),
      invoicePrefix: clampStr(input.invoicePrefix || 'LA/26-27/', 24),
      defaultGstRate: Math.min(28, Math.max(0, Number(input.defaultGstRate) || 18)),
      require2faForStaff: Boolean(input.require2faForStaff),
      sessionTimeoutMinutes: Math.min(1440, Math.max(5, Number(input.sessionTimeoutMinutes) || 60)),
      dataRetentionYears: Math.min(20, Math.max(1, Number(input.dataRetentionYears) || 8)),
      autoDeleteArchivedAfterDays: Math.min(3650, Math.max(0, Number(input.autoDeleteArchivedAfterDays) || 365)),
      backupFrequency: input.backupFrequency || 'daily',
      lastBackupAt: clampStr(input.lastBackupAt || '', 40),
      encryptionMode: clampStr(input.encryptionMode || 'TLS 1.3 + AES-256-GCM', 80),
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function logSecurityAudit(params: {
  firmId?: string;
  category: SecurityAuditLog['category'];
  action: string;
  severity?: SecurityAuditLog['severity'];
  targetType?: string;
  targetId?: string;
  description: string;
  actorRole?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) return;
  const id = generateSafeId('aud');
  try {
    await setDoc(doc(db, 'securityAuditLogs', id), {
      firmId: clampStr(params.firmId || DEFAULT_FIRM_ID, 80),
      category: params.category,
      action: clampStr(params.action, 100),
      severity: params.severity || 'info',
      targetType: clampStr(params.targetType || '', 64),
      targetId: clampStr(params.targetId || '', 128),
      description: clampStr(params.description, 600),
      actorUid: user.uid,
      actorEmail: clampStr(user.email.toLowerCase(), 160),
      actorName: clampStr(user.displayName || user.email.split('@')[0], 120),
      actorRole: clampStr(params.actorRole || 'staff', 32),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Audit logging should not block primary user workflow
  }
}

export async function fetchSecurityAuditLogs(max = 200): Promise<SecurityAuditLog[]> {
  const path = 'securityAuditLogs';
  try {
    const snap = await getDocs(query(collection(db, path), limit(max)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SecurityAuditLog, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function recordLoginSession(params: {
  sessionId: string;
  role: string;
  firmId?: string;
  twoFactorVerified?: boolean;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) return;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'Web Browser';
  const browser = ua.includes('Edg')
    ? 'Microsoft Edge'
    : ua.includes('Chrome')
      ? 'Google Chrome'
      : ua.includes('Firefox')
        ? 'Mozilla Firefox'
        : ua.includes('Safari')
          ? 'Safari'
          : 'Web Browser';
  const deviceLabel = /Mobile|Android|iPhone/i.test(ua)
    ? 'Mobile Web'
    : /Mac OS/i.test(ua)
      ? 'macOS Desktop'
      : /Windows/i.test(ua)
        ? 'Windows Desktop'
        : 'Linux / Web Desktop';
  try {
    await setDoc(doc(db, 'loginSessions', params.sessionId), {
      uid: user.uid,
      email: clampStr(user.email.toLowerCase(), 160),
      displayName: clampStr(user.displayName || user.email.split('@')[0], 120),
      role: clampStr(params.role, 32),
      firmId: clampStr(params.firmId || DEFAULT_FIRM_ID, 80),
      deviceLabel,
      browser,
      twoFactorVerified: Boolean(params.twoFactorVerified),
      status: 'active',
      loginAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
      revokedAt: '',
    });
  } catch {
    // Do not block auth if session log fails
  }
}

export async function fetchLoginSessions(isAdmin: boolean, uid: string): Promise<LoginSession[]> {
  const path = 'loginSessions';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(150))
      : query(collection(db, path), where('uid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<LoginSession, 'id'>) }))
      .sort((a, b) => (b.loginAt?.toMillis() || 0) - (a.loginAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function revokeLoginSession(sessionId: string): Promise<void> {
  const path = `loginSessions/${sessionId}`;
  try {
    await updateDoc(doc(db, 'loginSessions', sessionId), {
      status: 'revoked',
      revokedAt: new Date().toISOString(),
      lastActiveAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markSessionSignedOut(sessionId: string): Promise<void> {
  if (!sessionId) return;
  try {
    await updateDoc(doc(db, 'loginSessions', sessionId), {
      status: 'signed_out',
      lastActiveAt: serverTimestamp(),
    });
  } catch {
    // Ignore on sign-out race
  }
}

// ============================================================================
// B1 & B2: GST IMPORT BATCHES, MAPPING TEMPLATES & RECONCILIATION HISTORY
// ============================================================================

export async function fetchGstImportBatches(): Promise<GstImportBatch[]> {
  const path = 'gstImportBatches';
  try {
    const snap = await getDocs(query(collection(db, path), limit(250)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<GstImportBatch, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createGstImportBatch(
  client: Client,
  input: Omit<
    GstImportBatch,
    'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
  >
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('gstb');
  const path = `gstImportBatches/${id}`;

  const safeMapping: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.columnMapping || {}).slice(0, 25)) {
    if (k && typeof v === 'string') {
      safeMapping[clampStr(k, 40)] = clampStr(v, 120);
    }
  }

  try {
    await setDoc(doc(db, 'gstImportBatches', id), {
      clientId: client.id,
      clientName: clampStr(client.name, 160),
      gstin: clampStr(input.gstin || '', 20).toUpperCase(),
      financialYear: clampStr(input.financialYear, 16),
      returnPeriod: clampStr(input.returnPeriod, 32),
      datasetType: input.datasetType,
      fileName: clampStr(input.fileName, 260),
      fileFormat: input.fileFormat,
      fileSize: Math.max(0, Math.min(52428800, Number(input.fileSize) || 0)),
      fileSha256: clampStr(input.fileSha256 || '', 128),
      storagePath: clampStr(input.storagePath || '', 400),
      jobId: clampStr(input.jobId || '', 128),
      templateName: clampStr(input.templateName || '', 160),
      status: input.status,
      isDuplicateFile: Boolean(input.isDuplicateFile),
      duplicateOfBatchId: clampStr(input.duplicateOfBatchId || '', 128),
      totalRows: Math.max(0, Number(input.totalRows) || 0),
      validRows: Math.max(0, Number(input.validRows) || 0),
      failedRowsCount: Math.max(0, Number(input.failedRowsCount) || 0),
      duplicateRowsCount: Math.max(0, Number(input.duplicateRowsCount) || 0),
      totalTaxableValue: Math.round((Number(input.totalTaxableValue) || 0) * 100) / 100,
      totalIgst: Math.round((Number(input.totalIgst) || 0) * 100) / 100,
      totalCgst: Math.round((Number(input.totalCgst) || 0) * 100) / 100,
      totalSgst: Math.round((Number(input.totalSgst) || 0) * 100) / 100,
      totalCess: Math.round((Number(input.totalCess) || 0) * 100) / 100,
      totalInvoiceValue: Math.round((Number(input.totalInvoiceValue) || 0) * 100) / 100,
      columnMapping: safeMapping,
      failedRowSamples: (input.failedRowSamples || []).slice(0, 60),
      validRowSamples: (input.validRowSamples || []).slice(0, 30),
      notes: clampStr(input.notes || '', 1000),
      createdBy: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await logClientActivity({
      clientId: client.id,
      clientName: client.name,
      portalUserEmails: client.portalUserEmails,
      action: 'GST Data Imported',
      category: 'compliance',
      description: `Imported ${input.datasetType.toUpperCase()} (${input.fileName}) for ${input.gstin || 'GST'} · ${input.returnPeriod} FY ${input.financialYear} (${input.validRows}/${input.totalRows} valid rows).`,
      actorRole: 'ca',
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteGstImportBatch(batchId: string): Promise<void> {
  const path = `gstImportBatches/${batchId}`;
  try {
    await deleteDoc(doc(db, 'gstImportBatches', batchId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchGstImportTemplates(): Promise<GstImportTemplate[]> {
  const path = 'gstImportTemplates';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<GstImportTemplate, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createGstImportTemplate(
  input: Omit<GstImportTemplate, 'id' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('gstt');
  const path = `gstImportTemplates/${id}`;

  const safeMapping: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.columnMapping || {}).slice(0, 25)) {
    if (k && typeof v === 'string') {
      safeMapping[clampStr(k, 40)] = clampStr(v, 120);
    }
  }

  try {
    await setDoc(doc(db, 'gstImportTemplates', id), {
      name: clampStr(input.name, 160),
      datasetType: input.datasetType,
      sourceSoftware: clampStr(input.sourceSoftware || 'Custom Excel/CSV', 80),
      description: clampStr(input.description || '', 500),
      columnMapping: safeMapping,
      createdBy: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteGstImportTemplate(templateId: string): Promise<void> {
  const path = `gstImportTemplates/${templateId}`;
  try {
    await deleteDoc(doc(db, 'gstImportTemplates', templateId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchGstReconciliations(): Promise<GstReconciliationRun[]> {
  const path = 'gstReconciliations';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<GstReconciliationRun, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createGstReconciliation(
  client: Client,
  input: Omit<
    GstReconciliationRun,
    'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
  >
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('gstr');
  const path = `gstReconciliations/${id}`;

  try {
    await setDoc(doc(db, 'gstReconciliations', id), {
      clientId: client.id,
      clientName: clampStr(client.name, 160),
      gstin: clampStr(input.gstin || '', 20).toUpperCase(),
      financialYear: clampStr(input.financialYear, 16),
      returnPeriod: clampStr(input.returnPeriod, 32),
      reconciliationType: input.reconciliationType,
      sourceBatchIds: (input.sourceBatchIds || []).slice(0, 20),
      matchedCount: Math.max(0, Number(input.matchedCount) || 0),
      mismatchedCount: Math.max(0, Number(input.mismatchedCount) || 0),
      missingInBooksCount: Math.max(0, Number(input.missingInBooksCount) || 0),
      missingInPortalCount: Math.max(0, Number(input.missingInPortalCount) || 0),
      taxableVariance: Math.round((Number(input.taxableVariance) || 0) * 100) / 100,
      itcVariance: Math.round((Number(input.itcVariance) || 0) * 100) / 100,
      status: input.status,
      summaryNote: clampStr(input.summaryNote || '', 1000),
      createdBy: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await logClientActivity({
      clientId: client.id,
      clientName: client.name,
      portalUserEmails: client.portalUserEmails,
      action: 'GST Reconciliation Logged',
      category: 'compliance',
      description: `${input.reconciliationType} for ${input.gstin || client.name} (${input.returnPeriod} FY ${input.financialYear}): ${input.matchedCount} matched, ${input.mismatchedCount} mismatched.`,
      actorRole: 'ca',
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateGstReconciliationStatus(
  reconId: string,
  status: GstReconciliationRun['status'],
  summaryNote: string
): Promise<void> {
  const path = `gstReconciliations/${reconId}`;
  try {
    await updateDoc(doc(db, 'gstReconciliations', reconId), {
      status,
      summaryNote: clampStr(summaryNote, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteGstReconciliation(reconId: string): Promise<void> {
  const path = `gstReconciliations/${reconId}`;
  try {
    await deleteDoc(doc(db, 'gstReconciliations', reconId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// B4: SAVED USER MATCH CORRECTIONS (LEARNED RECONCILIATION SUGGESTIONS)
// ============================================================================

export async function fetchGstMatchCorrections(): Promise<GstMatchCorrection[]> {
  const path = 'gstMatchCorrections';
  try {
    const snap = await getDocs(query(collection(db, path), limit(250)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<GstMatchCorrection, 'id'>) }))
      .sort((a, b) => (b.updatedAt?.toMillis() || 0) - (a.updatedAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createGstMatchCorrection(
  client: Client,
  input: Omit<
    GstMatchCorrection,
    'id' | 'clientId' | 'clientName' | 'usageCount' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
  >
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('gmc');
  const path = `gstMatchCorrections/${id}`;

  try {
    await setDoc(doc(db, 'gstMatchCorrections', id), {
      clientId: client.id,
      clientName: clampStr(client.name, 160),
      supplierGstin: clampStr(input.supplierGstin || '', 20).toUpperCase(),
      booksGstin: clampStr(input.booksGstin || '', 20).toUpperCase(),
      portalInvoiceNo: clampStr(input.portalInvoiceNo || '', 64),
      booksInvoiceNo: clampStr(input.booksInvoiceNo || '', 64),
      normalizedPortalNo: clampStr(input.normalizedPortalNo || '', 64),
      normalizedBooksNo: clampStr(input.normalizedBooksNo || '', 64),
      ruleScope: input.ruleScope,
      portalPrefix: clampStr(input.portalPrefix || '', 32),
      booksPrefix: clampStr(input.booksPrefix || '', 32),
      note: clampStr(input.note || '', 500),
      usageCount: 1,
      createdBy: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteGstMatchCorrection(correctionId: string): Promise<void> {
  const path = `gstMatchCorrections/${correctionId}`;
  try {
    await deleteDoc(doc(db, 'gstMatchCorrections', correctionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// B5: GSTR-2B EXCEPTION FOLLOW-UPS & HISTORICAL MISMATCH TRACKING
// ============================================================================

export async function fetchGstExceptionFollowUps(): Promise<GstExceptionFollowUp[]> {
  const path = 'gstExceptionFollowUps';
  try {
    const snap = await getDocs(query(collection(db, path), limit(300)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<GstExceptionFollowUp, 'id'>) }))
      .sort((a, b) => (b.updatedAt?.toMillis() || 0) - (a.updatedAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createGstExceptionFollowUp(
  client: Client,
  input: Omit<
    GstExceptionFollowUp,
    'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
  >
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('gfu');
  const path = `gstExceptionFollowUps/${id}`;

  try {
    await setDoc(doc(db, 'gstExceptionFollowUps', id), {
      clientId: client.id,
      clientName: clampStr(client.name, 160),
      gstin: clampStr(input.gstin || '', 20).toUpperCase(),
      financialYear: clampStr(input.financialYear || '2026-27', 16),
      returnPeriod: clampStr(input.returnPeriod || '2026-04', 32),
      supplierGstin: clampStr(input.supplierGstin || '', 20).toUpperCase(),
      supplierName: clampStr(input.supplierName || 'Supplier', 160),
      supplierContact: clampStr(input.supplierContact || '', 160),
      invoiceNumber: clampStr(input.invoiceNumber || '', 64),
      invoiceDate: clampStr(input.invoiceDate || '', 32),
      exceptionCode: input.exceptionCode,
      suggestedAction: clampStr(input.suggestedAction || 'Verify exception', 160),
      itcAtRisk: Number(input.itcAtRisk || 0),
      taxableAmount: Number(input.taxableAmount || 0),
      status: input.status || 'pending',
      expectedResolutionPeriod: clampStr(input.expectedResolutionPeriod || '', 32),
      followUpCount: Math.max(0, Math.min(1000, Number(input.followUpCount || 0))),
      lastContactedDate: clampStr(input.lastContactedDate || '', 32),
      notes: clampStr(input.notes || '', 1000),
      createdBy: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateGstExceptionFollowUp(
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
): Promise<void> {
  const path = `gstExceptionFollowUps/${followUpId}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.supplierContact !== undefined) payload.supplierContact = clampStr(updates.supplierContact, 160);
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.expectedResolutionPeriod !== undefined)
    payload.expectedResolutionPeriod = clampStr(updates.expectedResolutionPeriod, 32);
  if (updates.followUpCount !== undefined)
    payload.followUpCount = Math.max(0, Math.min(1000, Number(updates.followUpCount)));
  if (updates.lastContactedDate !== undefined)
    payload.lastContactedDate = clampStr(updates.lastContactedDate, 32);
  if (updates.notes !== undefined) payload.notes = clampStr(updates.notes, 1000);

  try {
    await updateDoc(doc(db, 'gstExceptionFollowUps', followUpId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteGstExceptionFollowUp(followUpId: string): Promise<void> {
  const path = `gstExceptionFollowUps/${followUpId}`;
  try {
    await deleteDoc(doc(db, 'gstExceptionFollowUps', followUpId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// B6: ITC REVERSALS & RECLAIMS, LEGAL ELIGIBILITY REVIEWS & CLARIFICATIONS
// ============================================================================

export async function fetchGstItcAdjustments(): Promise<GstItcAdjustment[]> {
  const path = 'gstItcAdjustments';
  try {
    const snap = await getDocs(query(collection(db, path), limit(300)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<GstItcAdjustment, 'id'>) }))
      .sort((a, b) => (b.updatedAt?.toMillis() || 0) - (a.updatedAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createGstItcAdjustment(
  client: Client,
  input: Omit<
    GstItcAdjustment,
    'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
  >
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('gia');
  const path = `gstItcAdjustments/${id}`;
  const igst = Math.max(0, Number(input.igst || 0));
  const cgst = Math.max(0, Number(input.cgst || 0));
  const sgst = Math.max(0, Number(input.sgst || 0));
  const cess = Math.max(0, Number(input.cess || 0));
  const totalAmount = Math.round((igst + cgst + sgst + cess) * 100) / 100;

  try {
    await setDoc(doc(db, 'gstItcAdjustments', id), {
      clientId: client.id,
      clientName: clampStr(client.name, 160),
      gstin: clampStr(input.gstin || '', 20).toUpperCase(),
      financialYear: clampStr(input.financialYear || '2026-27', 16),
      returnPeriod: clampStr(input.returnPeriod || '2026-04', 32),
      entryKind: input.entryKind,
      adjustmentType: input.adjustmentType,
      gstr3bTableRef: clampStr(input.gstr3bTableRef || '', 64),
      supplierGstin: clampStr(input.supplierGstin || '', 20).toUpperCase(),
      supplierName: clampStr(input.supplierName || '', 160),
      invoiceNumber: clampStr(input.invoiceNumber || '', 64),
      igst,
      cgst,
      sgst,
      cess,
      totalAmount,
      status: input.status || 'draft',
      reason: clampStr(input.reason || 'ITC adjustment', 1000),
      dueDate: clampStr(input.dueDate || '', 32),
      createdBy: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateGstItcAdjustment(
  adjustmentId: string,
  updates: Partial<Pick<GstItcAdjustment, 'status' | 'reason' | 'dueDate' | 'gstr3bTableRef'>>
): Promise<void> {
  const path = `gstItcAdjustments/${adjustmentId}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.reason !== undefined) payload.reason = clampStr(updates.reason, 1000);
  if (updates.dueDate !== undefined) payload.dueDate = clampStr(updates.dueDate, 32);
  if (updates.gstr3bTableRef !== undefined)
    payload.gstr3bTableRef = clampStr(updates.gstr3bTableRef, 64);

  try {
    await updateDoc(doc(db, 'gstItcAdjustments', adjustmentId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteGstItcAdjustment(adjustmentId: string): Promise<void> {
  const path = `gstItcAdjustments/${adjustmentId}`;
  try {
    await deleteDoc(doc(db, 'gstItcAdjustments', adjustmentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchGstItcReviews(): Promise<GstItcReviewRecord[]> {
  const path = 'gstItcReviews';
  try {
    const snap = await getDocs(query(collection(db, path), limit(400)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<GstItcReviewRecord, 'id'>) }))
      .sort((a, b) => (b.updatedAt?.toMillis() || 0) - (a.updatedAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertGstItcReview(
  client: Client,
  existingReviewId: string | undefined,
  input: Omit<
    GstItcReviewRecord,
    'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
  >
): Promise<string> {
  if (existingReviewId) {
    const path = `gstItcReviews/${existingReviewId}`;
    try {
      await updateDoc(doc(db, 'gstItcReviews', existingReviewId), {
        legalStatus: input.legalStatus,
        checklistStatus: input.checklistStatus,
        blockedAmount: Math.max(0, Number(input.blockedAmount || 0)),
        statutoryBasis: clampStr(input.statutoryBasis || '', 160),
        reviewerNote: clampStr(input.reviewerNote || '', 1000),
        updatedAt: serverTimestamp(),
      });
      return existingReviewId;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }

  const actor = currentActor();
  const id = generateSafeId('gir');
  const path = `gstItcReviews/${id}`;
  try {
    await setDoc(doc(db, 'gstItcReviews', id), {
      clientId: client.id,
      clientName: clampStr(client.name, 160),
      gstin: clampStr(input.gstin || '', 20).toUpperCase(),
      financialYear: clampStr(input.financialYear || '2026-27', 16),
      returnPeriod: clampStr(input.returnPeriod || '2026-04', 32),
      reviewKind: input.reviewKind,
      itemKey: clampStr(input.itemKey, 128),
      supplierGstin: clampStr(input.supplierGstin || '', 20).toUpperCase(),
      supplierName: clampStr(input.supplierName || '', 160),
      invoiceNumber: clampStr(input.invoiceNumber || '', 64),
      dataMatchStatus: clampStr(input.dataMatchStatus || '', 40),
      legalStatus: input.legalStatus,
      checklistSection: clampStr(input.checklistSection || '', 64),
      checklistStatus: input.checklistStatus,
      itcAmount: Number(input.itcAmount || 0),
      blockedAmount: Math.max(0, Number(input.blockedAmount || 0)),
      statutoryBasis: clampStr(input.statutoryBasis || '', 160),
      reviewerNote: clampStr(input.reviewerNote || '', 1000),
      createdBy: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteGstItcReview(reviewId: string): Promise<void> {
  const path = `gstItcReviews/${reviewId}`;
  try {
    await deleteDoc(doc(db, 'gstItcReviews', reviewId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchGstItcClarifications(): Promise<GstItcClarification[]> {
  const path = 'gstItcClarifications';
  try {
    const snap = await getDocs(query(collection(db, path), limit(300)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<GstItcClarification, 'id'>) }))
      .sort((a, b) => (b.updatedAt?.toMillis() || 0) - (a.updatedAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createGstItcClarification(
  client: Client,
  input: Omit<
    GstItcClarification,
    'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
  >
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('gic');
  const path = `gstItcClarifications/${id}`;
  try {
    await setDoc(doc(db, 'gstItcClarifications', id), {
      clientId: client.id,
      clientName: clampStr(client.name, 160),
      gstin: clampStr(input.gstin || '', 20).toUpperCase(),
      financialYear: clampStr(input.financialYear || '2026-27', 16),
      returnPeriod: clampStr(input.returnPeriod || '2026-04', 32),
      supplierGstin: clampStr(input.supplierGstin || '', 20).toUpperCase(),
      supplierName: clampStr(input.supplierName || '', 160),
      invoiceNumber: clampStr(input.invoiceNumber || '', 64),
      category: input.category,
      priority: input.priority || 'medium',
      itcOnHold: Math.max(0, Number(input.itcOnHold || 0)),
      question: clampStr(input.question || 'Confirm ITC eligibility', 1000),
      assignedTo: clampStr(input.assignedTo || '', 120),
      dueDate: clampStr(input.dueDate || '', 32),
      status: input.status || 'open',
      resolutionNote: clampStr(input.resolutionNote || '', 1000),
      createdBy: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateGstItcClarification(
  clarificationId: string,
  updates: Partial<
    Pick<
      GstItcClarification,
      'priority' | 'itcOnHold' | 'assignedTo' | 'dueDate' | 'status' | 'resolutionNote'
    >
  >
): Promise<void> {
  const path = `gstItcClarifications/${clarificationId}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.priority !== undefined) payload.priority = updates.priority;
  if (updates.itcOnHold !== undefined) payload.itcOnHold = Math.max(0, Number(updates.itcOnHold));
  if (updates.assignedTo !== undefined) payload.assignedTo = clampStr(updates.assignedTo, 120);
  if (updates.dueDate !== undefined) payload.dueDate = clampStr(updates.dueDate, 32);
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.resolutionNote !== undefined)
    payload.resolutionNote = clampStr(updates.resolutionNote, 1000);

  try {
    await updateDoc(doc(db, 'gstItcClarifications', clarificationId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteGstItcClarification(clarificationId: string): Promise<void> {
  const path = `gstItcClarifications/${clarificationId}`;
  try {
    await deleteDoc(doc(db, 'gstItcClarifications', clarificationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// B8: GSTR-3B SNAPSHOTS & COMPARISON BASELINES
// ============================================================================

export async function fetchGst3bSnapshots(): Promise<Gstr3bSnapshotRecord[]> {
  const path = 'gst3bSnapshots';
  try {
    const snap = await getDocs(query(collection(db, path), limit(250)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Gstr3bSnapshotRecord, 'id'>) }))
      .sort((a, b) => (b.returnPeriod || '').localeCompare(a.returnPeriod || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertGst3bSnapshot(
  client: Client,
  existingSnapshotId: string | undefined,
  input: Omit<
    Gstr3bSnapshotRecord,
    'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
  >
): Promise<string> {
  const num = (v: number) => Math.round((Number(v) || 0) * 100) / 100;
  const sanitizedProvenance: Record<string, 'imported' | 'calculated' | 'manual'> = {};
  const entries = Object.entries(input.fieldProvenance || {}).slice(0, 45);
  for (const [k, v] of entries) {
    if (v === 'imported' || v === 'calculated' || v === 'manual') {
      sanitizedProvenance[clampStr(k, 48)] = v;
    }
  }

  const mutableFields = {
    status: input.status || 'draft',
    outwardTaxable3b: num(input.outwardTaxable3b),
    outwardIgst3b: num(input.outwardIgst3b),
    outwardCgst3b: num(input.outwardCgst3b),
    outwardSgst3b: num(input.outwardSgst3b),
    outwardCess3b: num(input.outwardCess3b),
    rcmTaxable3b: num(input.rcmTaxable3b),
    rcmTax3b: num(input.rcmTax3b),
    itcGrossIgst3b: num(input.itcGrossIgst3b),
    itcGrossCgst3b: num(input.itcGrossCgst3b),
    itcGrossSgst3b: num(input.itcGrossSgst3b),
    itcGrossCess3b: num(input.itcGrossCess3b),
    itcReversedIgst3b: num(input.itcReversedIgst3b),
    itcReversedCgst3b: num(input.itcReversedCgst3b),
    itcReversedSgst3b: num(input.itcReversedSgst3b),
    itcReversedCess3b: num(input.itcReversedCess3b),
    openingCreditIgst: num(input.openingCreditIgst),
    openingCreditCgst: num(input.openingCreditCgst),
    openingCreditSgst: num(input.openingCreditSgst),
    openingCreditCess: num(input.openingCreditCess),
    interestPaid: num(input.interestPaid),
    lateFeePaid: num(input.lateFeePaid),
    manualCashIgst: num(input.manualCashIgst),
    manualCashCgst: num(input.manualCashCgst),
    manualCashSgst: num(input.manualCashSgst),
    manualCashCess: num(input.manualCashCess),
    useManualCashPayment: Boolean(input.useManualCashPayment),
    gstr1Taxable: num(input.gstr1Taxable),
    gstr1TotalTax: num(input.gstr1TotalTax),
    salesBooksTaxable: num(input.salesBooksTaxable),
    salesBooksTotalTax: num(input.salesBooksTotalTax),
    gstr2bTotalItc: num(input.gstr2bTotalItc),
    purchaseBooksTotalItc: num(input.purchaseBooksTotalItc),
    fieldProvenance: sanitizedProvenance,
    notes: clampStr(input.notes || '', 1000),
  };

  if (existingSnapshotId) {
    const path = `gst3bSnapshots/${existingSnapshotId}`;
    try {
      await updateDoc(doc(db, 'gst3bSnapshots', existingSnapshotId), {
        ...mutableFields,
        updatedAt: serverTimestamp(),
      });
      return existingSnapshotId;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }

  const actor = currentActor();
  const id = generateSafeId('g3b');
  const path = `gst3bSnapshots/${id}`;
  try {
    await setDoc(doc(db, 'gst3bSnapshots', id), {
      clientId: client.id,
      clientName: clampStr(client.name, 160),
      gstin: clampStr(input.gstin || '', 20).toUpperCase(),
      financialYear: clampStr(input.financialYear || '2026-27', 16),
      returnPeriod: clampStr(input.returnPeriod || '2026-04', 32),
      ...mutableFields,
      createdBy: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteGst3bSnapshot(snapshotId: string): Promise<void> {
  const path = `gst3bSnapshots/${snapshotId}`;
  try {
    await deleteDoc(doc(db, 'gst3bSnapshots', snapshotId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// FEATURE 9: GST REPORT BRANDING & CA SIGNATORY PROFILES
// ============================================================================

export async function fetchGstReportProfile(firmId: string): Promise<GstReportBrandingProfile | null> {
  const safeId = clampStr(firmId || 'firm_ledgeraxis_main', 64).replace(/[^a-zA-Z0-9_-]/g, '_');
  const path = `gstReportProfiles/${safeId}`;
  try {
    const snap = await getDoc(doc(db, 'gstReportProfiles', safeId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<GstReportBrandingProfile, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveGstReportProfile(
  firmId: string,
  input: Omit<GstReportBrandingProfile, 'id' | 'firmId' | 'updatedBy' | 'updatedByName' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const actor = currentActor();
  const safeId = clampStr(firmId || 'firm_ledgeraxis_main', 64).replace(/[^a-zA-Z0-9_-]/g, '_');
  const path = `gstReportProfiles/${safeId}`;
  const accentColor = /^#[0-9A-Fa-f]{6}$/.test(String(input.accentColor || '').trim())
    ? String(input.accentColor).trim()
    : '#0F766E';

  const mutableFields = {
    firmName: clampStr(input.firmName || 'LedgerAxis Chartered Accountants', 160),
    firmTagline: clampStr(input.firmTagline || 'Chartered Accountants', 160),
    firmFrn: clampStr(input.firmFrn || '', 40),
    firmAddress: clampStr(input.firmAddress || '', 300),
    firmEmail: clampStr(input.firmEmail || '', 160),
    firmPhone: clampStr(input.firmPhone || '', 40),
    logoStoragePath: clampStr(input.logoStoragePath || '', 260),
    logoFileName: clampStr(input.logoFileName || '', 160),
    signatureStoragePath: clampStr(input.signatureStoragePath || '', 260),
    signatureFileName: clampStr(input.signatureFileName || '', 160),
    signatoryName: clampStr(input.signatoryName || '', 120),
    signatoryDesignation: clampStr(input.signatoryDesignation || 'Partner, FCA', 120),
    membershipNumber: clampStr(input.membershipNumber || '', 40),
    udin: clampStr(input.udin || '', 40),
    signingPlace: clampStr(input.signingPlace || 'Mumbai', 80),
    accentColor,
    showClientBrandHeader: Boolean(input.showClientBrandHeader),
    clientBannerNote: clampStr(input.clientBannerNote || '', 300),
    footerDisclaimer: clampStr(input.footerDisclaimer || '', 600),
    updatedBy: actor.uid,
    updatedByName: actor.name,
  };

  try {
    const existing = await getDoc(doc(db, 'gstReportProfiles', safeId));
    if (existing.exists()) {
      await updateDoc(doc(db, 'gstReportProfiles', safeId), {
        ...mutableFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'gstReportProfiles', safeId), {
        firmId: safeId,
        ...mutableFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return safeId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ============================================================================
// FEATURE 10: SUPPLIER FOLLOW-UP SYSTEM CASES
// ============================================================================

export async function fetchSupplierFollowUpCases(): Promise<GstSupplierFollowUpCase[]> {
  const path = 'gstSupplierFollowUps';
  try {
    const snap = await getDocs(query(collection(db, path), limit(250)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<GstSupplierFollowUpCase, 'id'>) }))
      .sort((a, b) => (b.totalItcAtRisk || 0) - (a.totalItcAtRisk || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createSupplierFollowUpCase(
  client: Client,
  input: Omit<
    GstSupplierFollowUpCase,
    'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
  >
): Promise<string> {
  const actor = currentActor();
  const id = generateSafeId('sfu');
  const path = `gstSupplierFollowUps/${id}`;
  const num = (v: number) => Math.round((Number(v) || 0) * 100) / 100;
  const invoices = (input.invoices || []).slice(0, 100);
  const revisedDocuments = (input.revisedDocuments || []).slice(0, 25);
  const history = (input.history || []).slice(0, 60);

  try {
    await setDoc(doc(db, 'gstSupplierFollowUps', id), {
      clientId: client.id,
      clientName: clampStr(client.name, 160),
      clientGstin: clampStr(input.clientGstin || '', 20).toUpperCase(),
      financialYear: clampStr(input.financialYear || '2026-27', 16),
      returnPeriod: clampStr(input.returnPeriod || '2026-04', 32),
      supplierGstin: clampStr(input.supplierGstin || '', 20).toUpperCase(),
      supplierName: clampStr(input.supplierName || 'Unknown Supplier', 160),
      supplierEmail: clampStr(input.supplierEmail || '', 160),
      supplierPhone: clampStr(input.supplierPhone || '', 40),
      supplierContactPerson: clampStr(input.supplierContactPerson || '', 120),
      whatsappOptIn: Boolean(input.whatsappOptIn),
      status: input.status || 'pending',
      priority: input.priority || 'medium',
      expectedResolutionPeriod: clampStr(input.expectedResolutionPeriod || '', 32),
      totalTaxableAmount: num(input.totalTaxableAmount),
      totalItcAtRisk: num(input.totalItcAtRisk),
      recoveredItcAmount: num(input.recoveredItcAmount),
      invoiceCount: Math.min(100, Math.max(0, invoices.length)),
      reconciledInvoiceCount: Math.min(100, Math.max(0, invoices.filter((i) => i.reconciled).length)),
      lastContactedAt: clampStr(input.lastContactedAt || '', 40),
      lastChannel: input.lastChannel || 'none',
      supplierResponseSummary: clampStr(input.supplierResponseSummary || '', 1000),
      invoices,
      revisedDocuments,
      history,
      createdBy: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSupplierFollowUpCase(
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
): Promise<void> {
  const path = `gstSupplierFollowUps/${caseId}`;
  const num = (v: number) => Math.round((Number(v) || 0) * 100) / 100;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.supplierName !== undefined) clean.supplierName = clampStr(updates.supplierName, 160);
    if (updates.supplierEmail !== undefined) clean.supplierEmail = clampStr(updates.supplierEmail, 160);
    if (updates.supplierPhone !== undefined) clean.supplierPhone = clampStr(updates.supplierPhone, 40);
    if (updates.supplierContactPerson !== undefined) {
      clean.supplierContactPerson = clampStr(updates.supplierContactPerson, 120);
    }
    if (updates.whatsappOptIn !== undefined) clean.whatsappOptIn = Boolean(updates.whatsappOptIn);
    if (updates.status !== undefined) clean.status = updates.status;
    if (updates.priority !== undefined) clean.priority = updates.priority;
    if (updates.expectedResolutionPeriod !== undefined) {
      clean.expectedResolutionPeriod = clampStr(updates.expectedResolutionPeriod, 32);
    }
    if (updates.totalTaxableAmount !== undefined) clean.totalTaxableAmount = num(updates.totalTaxableAmount);
    if (updates.totalItcAtRisk !== undefined) clean.totalItcAtRisk = num(updates.totalItcAtRisk);
    if (updates.recoveredItcAmount !== undefined) clean.recoveredItcAmount = num(updates.recoveredItcAmount);
    if (updates.invoiceCount !== undefined) {
      clean.invoiceCount = Math.min(100, Math.max(0, Number(updates.invoiceCount) || 0));
    }
    if (updates.reconciledInvoiceCount !== undefined) {
      clean.reconciledInvoiceCount = Math.min(100, Math.max(0, Number(updates.reconciledInvoiceCount) || 0));
    }
    if (updates.lastContactedAt !== undefined) clean.lastContactedAt = clampStr(updates.lastContactedAt, 40);
    if (updates.lastChannel !== undefined) clean.lastChannel = updates.lastChannel;
    if (updates.supplierResponseSummary !== undefined) {
      clean.supplierResponseSummary = clampStr(updates.supplierResponseSummary, 1000);
    }
    if (updates.invoices !== undefined) clean.invoices = updates.invoices.slice(0, 100);
    if (updates.revisedDocuments !== undefined) {
      clean.revisedDocuments = updates.revisedDocuments.slice(0, 25);
    }
    if (updates.history !== undefined) clean.history = updates.history.slice(0, 60);

    await updateDoc(doc(db, 'gstSupplierFollowUps', caseId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteSupplierFollowUpCase(caseId: string): Promise<void> {
  const path = `gstSupplierFollowUps/${caseId}`;
  try {
    await deleteDoc(doc(db, 'gstSupplierFollowUps', caseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}






