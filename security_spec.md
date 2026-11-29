# Nandini Delhi Sweets — Firestore Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Master Tenant Gate**: No operational document under `/shops/{shopId}/*` can be created or read unless `/shops/{shopId}` exists and the caller is an active verified staff member (or bootstrapped Owner `upendra.matrix@gmail.com` with `email_verified == true`).
2. **No Self-Assigned Privileges**: A signed-in user who is not the bootstrapped Owner cannot create a `/staff/{uid}` document with `role: 'owner'` or elevate their own `role` / `active` status.
3. **Strict PII Isolation**: Staff emails and phone numbers live exclusively in `/staff/{uid}/private/profile`, readable only by `uid == request.auth.uid` or `isOwner()`.
4. **Append-Only Ledger Immutability**: `/shops/{shopId}/ledger/{entryId}` cannot be updated by any client role after creation; deletion is strictly limited to Owner full-reset operations.
5. **Terminal State Locking**: Once a `BranchTransfer` reaches `status == 'RECONCILED'` or a `ProductionBatch` reaches `reviewStatus == 'APPROVED'`, non-owner staff cannot modify it.
6. **Zero-Trust Query Enforcement**: Every `allow list` rule evaluates `resource.data.authorizedUids` against `request.auth.uid` (or `isBootstrappedOwner()`) without calling `get()` or `exists()`.
7. **Temporal & Structural Integrity**: Every document enforces server timestamps (`createdAt == request.time` on create; `updatedAt == request.time` and immutable `createdAt` on update), strict `hasOnly()` key whitelisting, regex ID validation, and bounded string/array sizes.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return `PERMISSION_DENIED`)
1. **Unverified Admin Email Spoof**: Request with `auth.token.email == 'upendra.matrix@gmail.com'` and `auth.token.email_verified == false` attempting to read `/shops/nandini-delhi-sweets`.
2. **Self-Assigned Owner Role**: Regular user `uid_attacker` creating `/staff/uid_attacker` with `{ role: 'owner', active: true }`.
3. **PII Cross-Read Attack**: Cashier `uid_cashier` calling `get` on `/staff/uid_owner/private/profile`.
4. **Shadow Field Injection**: Owner creating a product with an extra ghost key `{ isFree: true }` outside `hasOnly(...)`.
5. **ID Poisoning Attack**: Creating `/shops/nandini-delhi-sweets/products/<200-char-junk-id>` or ID containing spaces/slashes.
6. **Value Poisoning on Whitelisted Update**: Halwai updating `supervisorNote` on a batch with a 2,000-character string or a boolean value.
7. **Ledger Tampering**: Cashier or Halwai attempting `update` on `/shops/nandini-delhi-sweets/ledger/LED-001` to alter `quantityDelta`.
8. **Backdated Timestamp Forge**: Creating a `SalesInvoice` with client-supplied `createdAt` different from `request.time`.
9. **Terminal State Bypass**: Cashier attempting to update a `BranchTransfer` whose `status` is already `'RECONCILED'`.
10. **Role Boundary Breach (Cashier Editing Recipe)**: Cashier attempting to update `/shops/nandini-delhi-sweets/recipes/REC-KAJU`.
11. **Role Boundary Breach (Halwai Recording Expense)**: Halwai attempting to create `/shops/nandini-delhi-sweets/expenses/EXP-999`.
12. **Unscoped List Scraping**: Authenticated non-staff user calling `list` on `/shops/nandini-delhi-sweets/sales` without being in `resource.data.authorizedUids`.
