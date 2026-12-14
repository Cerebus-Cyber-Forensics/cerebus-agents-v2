# Security Specification & Threat Test Plan

## Data Invariants
1. Every `/applications/{applicationId}` document must have a valid `id` matching `^[a-zA-Z0-9_\-]+$` (<= 80 chars) and matching the path variable `{applicationId}`.
2. `ownerUid` must strictly equal `request.auth.uid` on creation and remain immutable forever on updates.
3. `createdAt` must equal `request.time` on creation and remain immutable on updates; `updatedAt` must equal `request.time` on both create and update.
4. `status` can only be `"draft"` or `"submitted"`. Once an application reaches `"submitted"`, non-admin users cannot mutate or delete it.
5. Customer PII (`personalEmail`, `phoneNumber`, `idNumber`) is readable (`get` and `list`) ONLY by the owning agent (`existing().ownerUid == request.auth.uid`) or a verified admin.
6. All string fields enforce explicit maximum lengths and allowed enum values; no shadow/unknown keys are accepted.

## Dirty Dozen Adversarial Payloads
1. **Unauthenticated read/write**: `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified email write**: `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
3. **ID poisoning**: Document ID longer than 128 chars or containing `../` -> `PERMISSION_DENIED`.
4. **Owner spoofing on create**: `ownerUid` set to another user's UID -> `PERMISSION_DENIED`.
5. **Owner hijack on update**: Modifying `ownerUid` in update -> `PERMISSION_DENIED`.
6. **Shadow field injection**: Adding `isApproved: true` or `adminOverride: true` -> `PERMISSION_DENIED`.
7. **Timestamp forgery**: Setting `createdAt` or `updatedAt` to a client timestamp instead of `request.time` -> `PERMISSION_DENIED`.
8. **Mutating terminal submitted record**: Non-admin updating an application whose `status == "submitted"` -> `PERMISSION_DENIED`.
9. **Cross-agent PII read**: Signed-in non-owner calling `get` on another agent's application -> `PERMISSION_DENIED`.
10. **Unscoped list query**: Querying `/applications` without `where('ownerUid', '==', uid)` -> `PERMISSION_DENIED`.
11. **Self-promoted admin**: Signed-in non-admin writing to `/admins/{uid}` -> `PERMISSION_DENIED`.
12. **Oversized field DoS**: Passing a 200KB base64 string into `idDocumentId` or `businessName` -> `PERMISSION_DENIED`.
