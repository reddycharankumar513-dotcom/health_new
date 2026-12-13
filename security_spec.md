# Bharat HealthConnect — Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **No Self-Assigned Privileged Roles**: During `/users/{userId}` creation, clients may only register with `role == 'patient'` and `status == 'active'`, unless verified as the bootstrapped Super Administrator.
2. **PII Isolation**: User email, phone number, city, and PIN code live strictly inside `/users/{userId}/private/{docId}` readable/writable only by `request.auth.uid == userId` or verified admin.
3. **Immutable Ownership & Timestamps**: `patientUid`, `ownerUid`, `applicantUid`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
4. **Strict Payload Boundaries**: Every `create` enforces `keys().hasAll(...)` and `keys().hasOnly(...)`; every `update` enforces action-based `affectedKeys().hasOnly(...)` and validates the full document via `isValid<Entity>()`.
5. **Terminal State Locking**: Completed or cancelled appointments, queue tokens, pharmacy orders, and paid-offline invoices cannot transition back to active states by non-admin users.
6. **Master Gate on Subcollections**: `/users/{userId}/private/{docId}` and `/patients/{patientId}/medicalRecords/{recordId}` check parent existence or path owner identity.
7. **Zero Unverified Email Admin Access**: Admin checks require `request.auth.token.email_verified == true`.
8. **Secure List Queries**: Every `allow list` validates `resource.data` ownership (`patientUid == request.auth.uid` or `ownerUid == request.auth.uid`) or `isAdmin()`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Role Escalation on Registration**: `POST /users/u1` with `{ uid: "u1", role: "super_admin", status: "active" }`.
2. **Role Escalation on Update**: `PATCH /users/u1` with `{ role: "doctor" }`.
3. **Cross-User PII Read**: Authenticated user `u2` reading `/users/u1/private/info`.
4. **Shadow Ghost Field Injection**: `POST /appointments/a1` adding `{ isVerifiedByAdmin: true }`.
5. **Unverified Admin Email Spoof**: Request with `email: "charankumarreddy149@gmail.com"` and `email_verified: false`.
6. **ID Poisoning**: Document ID > 128 chars or containing `../` or `$` (`isValidId` rejects).
7. **Client Timestamp Forgery**: `POST /appointments/a1` with `createdAt` != `request.time`.
8. **Ownership Hijack**: `POST /appointments/a1` by `u1` with `patientUid: "u2"`.
9. **Terminal State Reopen**: Updating an appointment from `status: "completed"` back to `"booked"`.
10. **Blanket List Scraping**: Listing `/appointments` without `where('patientUid', '==', uid)`.
11. **Oversized String Denial-of-Wallet**: `reason` field > 500 characters on `/appointments`.
12. **Self-Approval of Provider Application**: Applicant `u1` updating `/providerApplications/app1` `status` from `"pending"` to `"approved"`.

## 3. Emergency SOS & Ambulance Dispatch Invariants
1. **Idempotent SOS Requests**: `clientRequestId` prevents duplicate SOS incidents on double-tap or network retry.
2. **Atomic Assignment Locking**: `ambulanceAssignments/{requestId}` enforces single assignment per SOS request via Firestore `runTransaction` and server-side mutexes.
3. **Status vs. Confirmed Dispatch Integrity**: `providers_alerted` cannot be represented as `ambulance_assigned` without an active `ambulanceId` and provider confirmation record.
4. **Terminal Location Privacy**: Once an SOS trip reaches `completed` or `cancelled`, live GPS tracking sharing stops immediately (`locationSharingActive == false`).
5. **Minimal Exposure on Contact Shares**: `emergencyContacts` and `emergencyNotifications` share only non-clinical status, ETA, and authorized coordinates via time-limited tokens.

