# Security Specification — Cerebus Payment & Compliance Ledger

## 1. Data Invariants

1. **Authenticated Identity**: Reads and writes require an authenticated Firebase user (`request.auth != null`). Self-service agent matching by email requires `request.auth.token.email_verified == true`, while agent portal logins created via onboarding match via `ownerUid == request.auth.uid`.
2. **Default Deny Safety Net**: Any collection or path not explicitly declared is denied by `match /{document=**} { allow read, write: if false; }`.
3. **Self-Assigned Role Prevention & Super User Role Control**: Users registering in `/users/{uid}` may only create their own record (`uid == request.auth.uid`) with `role == 'agent'`, unless they are a bootstrapped super user (`sikhosana.ts@gmail.com` or `admin@cerebus.co.za`) OR they atomically claim an active, unexhausted `/signup_invites/{inviteId}` whose authoritative `role` matches the incoming profile and increments `usedCount` in the same batch. Only Super Users (`super_user`) can assign/change roles, modify user account statuses, or delete user/agent accounts. Regular `admin` accounts cannot assign roles or delete users/agents.
4. **PII & Banking Isolation**: Agents may only read, create, and update their own `/agents/{agentId}` dossier (`ownerUid == request.auth.uid` or verified `emailAddress == request.auth.token.email`). Active Team Leaders may read, create, and update their assigned team's agent dossiers and monthly confirmations (while Admin and Super User two-step verification remains strictly gated by role). Regular Admins (`admin`) can view dossiers/documents, confirm banking, verify Step-1 documents/payments, and submit Change Requests, but cannot edit agent personal identity/contact/assignment fields or delete records. `signup_invites` stores zero PII and restricts `list` queries to Admins/Super Users.
5. **Action-Scoped Updates & Protected Verification State**:
   - Agents updating their own `/agents/{agentId}` record cannot overwrite `ownerUid`, `createdByUid`, `timestamp`, or `status`.
   - Regular Admins updating `/agents/{agentId}` may ONLY modify banking confirmation keys or Step-1 document verification keys (`docsAdminConfirmed*`, `docsVerificationNotes`, `updatedAt`) and may never set `docsSuperConfirmed == true`.
   - Agents submitting `/monthly_confirmations/{confirmationId}` cannot self-set `verificationStatus` to `'verified'` or `'rejected'`, nor tamper with `verifiedByUid` / `verifiedAt`. Regular Admins cannot set `verificationStatus` to `'verified'` (Super User Step-2 final sign-off only).
6. **Immutable Audit Paper Trail**: `/audit_logs/{logId}` is append-only for non-super-users (`allow update: if false;`, `allow delete: if isSuperUser()`). `actorUid` must equal `request.auth.uid` and `timestamp` must equal `request.time`.
7. **Strict Temporal & Boundary Enforcement**: Creation timestamps (`timestamp`, `createdAt`, `submittedAt`, `uploadedAt`) and update timestamps (`updatedAt`) must equal `request.time`. Every string field has strict `.size()` caps, IDs match `^[a-zA-Z0-9_\-]+$`, and `changes` arrays are bounded (`<= 30`).
8. **Scoped Signup Details Visibility**: `/signup_details/{agentId}` is strictly readable (`get` and `list`) only by Super Users (`super_user`) for all agents or by Team Leaders (`team_leader`) for agents matching their assigned `teamLeaderName`. Regular `admin` and `agent` accounts are denied read access.
9. **Change Requests Workflow**: `/change_requests/{requestId}` allows Admins and Super Users to submit `pending` change requests (`requestedByUid == request.auth.uid`). Only Super Users (`super_user`) can resolve (`approved` / `rejected`) or delete change requests.
10. **MTN EBU Prepaid Onboarding Applications Isolation**: `/mtn_applications/{applicationId}` binds every draft and submission to `ownerUid == request.auth.uid`, records the linked `cerebusAgentCode` and `cerebusTeamLeader`, rejects base64 document blobs inside the document, enforces server timestamps (`request.time`), locks non-super-user edits once `status == 'submitted'`, and restricts `delete` to `super_user` or the owning creator while still in `'draft'`.

## 2. Dirty Dozen Adversarial Payloads

1. **Privilege Escalation on Signup**: User creates `/users/{uid}` with `role: 'admin'` or `role: 'super_user'` without a valid active `signup_invites/{inviteId}`. -> Expect `PERMISSION_DENIED`.
2. **Role Self-Promotion or Admin Role Assignment**: Agent or regular `admin` updates `/users/{uid}` changing `role` or `accountStatus`. -> Expect `PERMISSION_DENIED`.
3. **Unverified Email Spoofing**: Request with `email == 'sikhosana.ts@gmail.com'` and `email_verified == false`. -> Expect `PERMISSION_DENIED`.
4. **Cross-Agent PII Read**: Agent A attempts `get` on Agent B's `/agents/{agentBId}`. -> Expect `PERMISSION_DENIED`.
5. **Blanket List Scraping**: Agent attempts unauthenticated or non-owner `list` on `/agents` or `/signup_invites` without matching ownership. -> Expect `PERMISSION_DENIED`.
6. **Admin Personal Info Edit / Ghost Field Injection**: Regular `admin` updates `/agents/{id}` changing `firstName`, `idPassportNumber`, `cellphoneNumber`, or undeclared field `isSuperVerified: true`. -> Expect `PERMISSION_DENIED`.
7. **Self-Verification & Admin Step-2 Bypass**: Agent or regular `admin` creates/updates `/monthly_confirmations/{id}` with `verificationStatus: 'verified'`. -> Expect `PERMISSION_DENIED`.
8. **Backdated Timestamp Spoofing**: User submits confirmation with `submittedAt` set to a past date before the 2nd cutoff instead of `request.time`. -> Expect `PERMISSION_DENIED`.
9. **Audit Log Tampering**: User or regular `admin` attempts `update` or `delete` on `/audit_logs/{logId}`. -> Expect `PERMISSION_DENIED`.
10. **Actor Impersonation in Audit Log**: User creates `/audit_logs/{logId}` with `actorUid` set to another user's UID. -> Expect `PERMISSION_DENIED`.
11. **Oversized ID Poisoning**: User attempts write to `/agents/AAAA...` (>140 chars or invalid characters). -> Expect `PERMISSION_DENIED`.
12. **Unbounded Array Exhaustion**: User creates `/audit_logs/{logId}` with `changes` array exceeding 30 items. -> Expect `PERMISSION_DENIED`.
13. **Exhausted / Revoked Invite Replay**: User attempts to claim a `signup_invites/{inviteId}` with `active: false` or `usedCount >= maxUses`, or mismatches `role`. -> Expect `PERMISSION_DENIED`.
14. **Cross-Team / Unauthorized Signup Details Read**: Regular `admin`, `agent`, or another team's `team_leader` attempts `get` or `list` on `/signup_details/{agentId}`. -> Expect `PERMISSION_DENIED`.
15. **Unauthorized User/Agent Deletion or Request Resolution**: Regular `admin` attempts `delete` on `/users/{uid}` or `/agents/{agentId}`, or `update` on `/change_requests/{requestId}` to `'approved'`. -> Expect `PERMISSION_DENIED`.
16. **Submitted MTN Onboarding Tampering**: Agent attempts to `update` or `delete` an `/mtn_applications/{id}` record after `status == 'submitted'`. -> Expect `PERMISSION_DENIED`.
17. **Cross-Agent MTN Application Hijack**: Agent A attempts to read or list Agent B's `/mtn_applications/{id}` or set `ownerUid` to Agent B's UID. -> Expect `PERMISSION_DENIED`.



