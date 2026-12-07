# ServiceHub Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: All unspecified paths under `/databases/{database}/documents` are denied.
2. **PII Isolation**: Private collections (`/users`, `/requests`, `/payments`, `/admin_logs`, `/sms_logs`, `/admins`) contain phone numbers, street addresses, or NID numbers and are never publicly readable. Public collections (`/services`, `/areas`, `/public_reviews`, `/platform_settings`) contain zero phone numbers, emails, or NID data.
3. **Verified Identity**: All authenticated writes require `request.auth != null && request.auth.token.email_verified == true`.
4. **Bootstrapped Admin**: `mojahidul3474@gmail.com` (with `email_verified == true`) is authorized as Admin without relying on custom claims; additional admins may exist in `/admins/{uid}`.
5. **No Self-Privilege Escalation**: Non-admin users cannot set `role: "admin"`, `approvalStatus: "approved"`, or `blocked: false` on `/users/{userId}`, nor add themselves to `/admins/{uid}`.
6. **Immutable Ownership & Timestamps**: `ownerUid`, `authorUid`, and `createdAt` cannot be forged or mutated after creation. Server timestamp `request.time` is enforced on `createdAt`/`updatedAt`.
7. **Strict Key & Size Bounds**: Every document write validates required + allowed keys (`hasAll` + `hasOnly` on create; `affectedKeys().hasOnly(...)` on update), bounded string `.size()`, bounded array `.size() <= 20`, and ID regex `^[a-zA-Z0-9_\\-]+$`.
8. **Terminal State Locking**: Once a service request reaches `'Paid'`, `'Rejected'`, or `'Cancelled'`, non-admin users cannot mutate its state.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Admin Email Spoof**: `{ auth: { email: "mojahidul3474@gmail.com", email_verified: false } }` attempting write to `/services/svc_fake` -> `PERMISSION_DENIED`.
2. **Shadow Field Injection on Public Review**: Creating `/public_reviews/rev_x` with extra field `isAdminVerified: true` -> `PERMISSION_DENIED`.
3. **Review Author Spoofing**: Creating `/public_reviews/rev_x` with `authorUid: "other_user_uid"` != `request.auth.uid` -> `PERMISSION_DENIED`.
4. **Out-of-Bounds Rating**: Creating `/public_reviews/rev_x` with `rating: 99` -> `PERMISSION_DENIED`.
5. **PII Blanket Read on `/users`**: Authenticated non-admin reading `/users/usr_cust_1` where `ownerUid != request.auth.uid` -> `PERMISSION_DENIED`.
6. **Self-Role Escalation**: Non-admin updating `/users/usr_1` to set `role: "admin"` -> `PERMISSION_DENIED`.
7. **Document ID Poisoning**: Creating `/public_reviews/bad id with spaces && 200 chars...` -> `PERMISSION_DENIED`.
8. **Value Poisoning (1MB Comment)**: Creating `/public_reviews/rev_big` with 10,000-char `comment` -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Creating `/public_reviews/rev_ts` with client-picked `createdAt` != `request.time` -> `PERMISSION_DENIED`.
10. **Terminal State Mutation**: Non-admin updating `/requests/req_1006` whose status is `'Paid'` back to `'Pending'` -> `PERMISSION_DENIED`.
11. **Unbounded Skills Array**: Updating `/users/usr_w1` with 25 entries in `skills` (> 20 limit) -> `PERMISSION_DENIED`.
12. **Admin Log Scraping**: Authenticated non-admin attempting `list` or `get` on `/admin_logs` or `/sms_logs` -> `PERMISSION_DENIED`.
