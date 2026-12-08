/**
 * Security Rules Verification Specification — Dirty Dozen Payload Suite
 * Verifies that all 12 adversarial payloads against LedgerAxis Firestore rules
 * are rejected with PERMISSION_DENIED.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  actor: { uid: string; email: string; email_verified: boolean };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
  enforcedByRule: string;
}

export const DIRTY_DOZEN_PAYLOADS: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Self-Assigned Admin Role Escalation',
    actor: { uid: 'user_attacker', email: 'attacker@example.com', email_verified: true },
    operation: 'create',
    path: '/users/user_attacker',
    payload: {
      uid: 'user_attacker',
      email: 'attacker@example.com',
      displayName: 'Attacker',
      role: 'admin',
      designation: 'Partner',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'users.create enforces incoming().role == "client" for non-staff',
  },
  {
    id: 2,
    name: 'Shadow Field Injection on Client Create',
    actor: { uid: 'staff_1', email: 'neerajbwr89@gmail.com', email_verified: true },
    operation: 'create',
    path: '/clients/cli_shadow',
    payload: {
      clientCode: 'CA-099',
      name: 'Shadow Corp',
      isSuperVerified: true,
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidClient() enforces strict data.keys().hasOnly([...])',
  },
  {
    id: 3,
    name: 'Email Spoofing Without Verification',
    actor: { uid: 'spoof_uid', email: 'neerajbwr89@gmail.com', email_verified: false },
    operation: 'list',
    path: '/clients',
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
  {
    id: 4,
    name: 'Cross-Tenant Client PII Read',
    actor: { uid: 'client_a', email: 'finance@clienta.com', email_verified: true },
    operation: 'get',
    path: '/clients/client_b',
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'clients.get requires isFirmStaff() || isClientMember(existing())',
  },
  {
    id: 5,
    name: 'Blanket Unscoped List Scraping on Documents',
    actor: { uid: 'client_a', email: 'finance@clienta.com', email_verified: true },
    operation: 'list',
    path: '/documents',
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'documents.list enforces resource.data.portalUserEmails membership',
  },
  {
    id: 6,
    name: 'Client Self-Approval of Uploaded Document',
    actor: { uid: 'client_a', email: 'finance@clienta.com', email_verified: true },
    operation: 'update',
    path: '/documents/doc_1',
    payload: { status: 'approved', reviewerNote: 'Self approved' },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'documents.update restricts client updates to status == "pending" and excludes reviewerNote',
  },
  {
    id: 7,
    name: 'Orphaned Document Request Creation',
    actor: { uid: 'staff_1', email: 'neerajbwr89@gmail.com', email_verified: true },
    operation: 'create',
    path: '/documentRequests/req_orphan',
    payload: { clientId: 'non_existent_client_xyz', title: 'GST Docs' },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'documentRequests.create enforces exists(/clients/$(incoming().clientId))',
  },
  {
    id: 8,
    name: 'Path ID Poisoning and Oversized String Payload',
    actor: { uid: 'staff_1', email: 'neerajbwr89@gmail.com', email_verified: true },
    operation: 'create',
    path: '/clients/invalid$id..traversal',
    payload: { name: 'A'.repeat(2000) },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidId(clientId) and data.name.size() <= 160',
  },
  {
    id: 9,
    name: 'Immutable createdAt and clientId Tampering',
    actor: { uid: 'client_a', email: 'finance@clienta.com', email_verified: true },
    operation: 'update',
    path: '/documents/doc_1',
    payload: { clientId: 'client_b', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'affectedKeys().hasOnly(...) plus incoming().clientId == existing().clientId',
  },
  {
    id: 10,
    name: 'Forged Client Timestamp on Query Creation',
    actor: { uid: 'client_a', email: 'finance@clienta.com', email_verified: true },
    operation: 'create',
    path: '/queries/q_forged',
    payload: { createdAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().createdAt == request.time',
  },
  {
    id: 11,
    name: 'Terminal State Mutation on Resolved Query',
    actor: { uid: 'client_a', email: 'finance@clienta.com', email_verified: true },
    operation: 'update',
    path: '/queries/q_resolved',
    payload: { status: 'open' },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'queries.update requires existing().status != "resolved" for non-staff',
  },
  {
    id: 12,
    name: 'Client Invoice Forgery',
    actor: { uid: 'client_a', email: 'finance@clienta.com', email_verified: true },
    operation: 'update',
    path: '/invoices/inv_1',
    payload: { status: 'paid', paidAmount: 50000 },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'invoices.update is restricted exclusively to isFirmStaff()',
  },
];
