# Security Specification (Phase 0)

## Data Invariants
1. Every document under `/users/{userId}` belongs strictly to `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. Users cannot list `/users` across accounts (`allow list: if false` on `/users/{userId}`).
3. Subcollections `/users/{userId}/addressBook/{entryId}` and `/users/{userId}/transactions/{txId}` enforce the Master Gate (`exists` / `get(/databases/$(database)/documents/users/$(userId)).data.uid == request.auth.uid`) on `create`/`update`/`delete` and strictly evaluate `resource.data.uid == request.auth.uid` on `list`.
4. `uid`, `email`, and `createdAt` are immutable after document creation (`incoming().uid == existing().uid`, `incoming().createdAt == existing().createdAt`).
5. Transactions are append-only (`allow update: if false;` once status is `COMPLETED` or terminal).
6. All string fields enforce explicit `.size()` bounds and ID fields match `^[a-zA-Z0-9_\\-]+$`.
7. No ghost/shadow fields allowed (`keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on every action-based update).

## Adversarial Payloads Checked
1. Unauthenticated read/write to `/users/{uid}` -> `PERMISSION_DENIED`.
2. Cross-user read (`User B` reading `/users/{userA}`) -> `PERMISSION_DENIED`.
3. Cross-user subcollection read/write (`User B` writing `/users/{userA}/transactions/{tx}`) -> `PERMISSION_DENIED`.
4. Unverified email (`email_verified == false`) attempting create/update -> `PERMISSION_DENIED`.
5. Identity spoofing (`uid: otherUid` inside body) -> `PERMISSION_DENIED`.
6. Ghost/shadow field (`isAdmin: true`, `role: 'admin'`) on create or update -> `PERMISSION_DENIED`.
7. Client timestamp tampering (`createdAt` != `request.time`) -> `PERMISSION_DENIED`.
8. Immutable field overwrite (`changing createdAt or uid on update`) -> `PERMISSION_DENIED`.
9. Oversized ID / resource poisoning (`> 128` chars or special chars in `{userId}`/`{txId}`) -> `PERMISSION_DENIED`.
10. Oversized `vaultCiphertext` (`> 4096` bytes) -> `PERMISSION_DENIED`.
11. Mutating a completed transaction (`update` on `/users/{uid}/transactions/{txId}`) -> `PERMISSION_DENIED`.
12. Enum tampering (`walletMode: "ADMIN"`, `priority: "ALL"`) -> `PERMISSION_DENIED`.
