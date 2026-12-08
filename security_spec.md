# Security Specification — LedgerAxis CA Practice & Client Portal

## 1. Data Invariants

1. **Identity & Role Verification**: All authenticated operations require `request.auth != null && request.auth.token.email_verified == true`. Firm staff (`admin` / `ca`) status is derived solely from the bootstrapped admin email (`neerajbwr89@gmail.com`) with `email_verified == true` or existence in `/admins/{uid}`. Users cannot self-assign `admin` or `ca` roles on `/users/{userId}` creation or updates.
2. **Client Data Isolation (PII & Multi-Tenant Boundary)**: A client user can read/list only records in `clients`, `documentRequests`, `documents`, `complianceItems`, `invoices`, `queries`, and `activityLogs` where their verified email is explicitly listed in `resource.data.portalUserEmails`. Blanket `allow list: if isSignedIn()` is strictly prohibited.
3. **Referential Integrity**: Creating a `documentRequest`, `document`, `complianceItem`, `invoice`, `query`, or `activityLog` requires that the referenced `/clients/{clientId}` document exists (`exists()`).
4. **Master Gate on Subcollections**: Access to `/queries/{queryId}/messages/{messageId}` is governed by fetching the parent `/queries/{queryId}` document with `get()` and verifying firm staff status or client membership in `parent.portalUserEmails`.
5. **Approval & Billing Integrity**: Client users cannot approve their own documents, mark their own document requests as `approved`, create/edit `invoices` or `complianceItems`, or upload documents with `direction: 'firm_report'`.
6. **Immutability & Terminal State Locking**: `createdAt`, `createdBy`, and `clientId` are immutable on update. `activityLogs` and `messages` are append-only (no update/delete). Resolved queries (`status == 'resolved'`) and paid invoices (`status == 'paid'`) lock against non-admin mutations.
7. **Volumetric & Path Guarding**: Every single-doc operation validates document IDs via `isValidId()` (`^[a-zA-Z0-9_\-]+$`, max 128 chars). Every string enforces a `.size()` ceiling; every array enforces `.size() <= MAX` and first-element type checks when non-empty.

## 2. The "Dirty Dozen" Adversarial Payloads (All MUST Return PERMISSION_DENIED)

1. **Self-Assigned Admin Privilege Escalation**: Non-admin creates `/users/{uid}` with `{ "role": "admin", ... }`.
2. **Shadow Field Injection on Client Create**: Firm staff creates `/clients/cli_1` with valid fields plus ghost key `"isSuperVerified": true`.
3. **Unverified Email Spoofing**: Caller with `email: "neerajbwr89@gmail.com"` and `email_verified: false` attempts to list `/clients`.
4. **Cross-Tenant Client PII Read**: Client A (`a@corp.com`) attempts `get` on `/clients/clientB` where `portalUserEmails` only contains `["b@other.com"]`.
5. **Blanket List Query Scraping**: Client A attempts unscoped `list` on `/documents` without matching `portalUserEmails`.
6. **Client Self-Approval of Document**: Client A updates `/documents/doc_1` changing `status` from `"pending"` to `"approved"`.
7. **Orphaned Document Request Creation**: Staff creates `/documentRequests/req_1` pointing to non-existent `clientId: "missing_client_999"`.
8. **ID Poisoning / Resource Exhaustion**: Caller creates `/clients/bad$id..with..spaces` or passes a 2000-char `name` field.
9. **Immutable Field Tampering**: Caller updates `/documents/doc_1` attempting to rewrite `createdAt` or `clientId`.
10. **Client-Forged Timestamp**: Caller creates `/queries/q_1` with `createdAt` set to a past timestamp instead of `request.time`.
11. **Terminal State Mutation**: Client attempts to post/update a `/queries/q_resolved` whose `status` is already `"resolved"`.
12. **Client Invoice Forgery**: Client attempts to create or update `/invoices/inv_1` to set `status: "paid"` and `paidAmount: 0`.

## Expansion Invariants (A4 Communications, A5 Compliance Rules, A6 Tasks & Team)
- **Communication Consent & Logs**: Only verified firm staff can create or update `communicationTemplates` and `communicationLogs`; logs require a valid existing `clientId` (`clientExists`), immutable `sentByUid`, and strict enum checks on `channel`, `language`, `providerMode`, and `deliveryStatus`.
- **Notifications Isolation**: Client portal users may only read and mark `isRead` on `notifications` where `recipientScope == 'client'` and their verified email is in `portalUserEmails`.
- **Compliance Configuration**: Only firm staff may manage `complianceConfigs` (official due-date rules, holiday calendar, custom compliance types).
- **Tasks & Master Gate Comments**: Only verified firm staff may create, assign, approve, or comment on `tasks` and `staffMembers`. Task comments under `/tasks/{taskId}/comments/{commentId}` enforce parent task existence via `exists(...)` and immutable author identity (`authorUid == request.auth.uid`).
