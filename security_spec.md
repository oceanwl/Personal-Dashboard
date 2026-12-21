# Security Specification — Work Tracker Cloud Sync

## 1. Data Invariants
- All user data is strictly isolated under `/users/{userId}/...`. Only the verified authenticated owner (`request.auth.uid == userId && request.auth.token.email_verified == true`) may read, list, create, update, or delete their own documents.
- Every document ID path variable (`userId`, `workspaceId`, `workstreamId`, `briefId`, `chunkId`) must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` characters.
- Every document stores `ownerId` equal to `request.auth.uid`; `ownerId` and `createdAt` are immutable after creation.
- `createdAt` and `updatedAt` must equal `request.time` on creation, and `updatedAt` must equal `request.time` on update.
- No shadow/extra fields are permitted on create (`hasAll` + `hasOnly`) or update (`affectedKeys().hasOnly(...)`).
- Every string and array enforces explicit `.size()` bounds to stay well under Firestore's 1 MB document limit and defend against resource exhaustion.
- Default-deny catch-all rule closes every unspecified path.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated read/write** to `/users/userA/workspaces/main` -> denied (not signed in).
2. **Cross-user read** by `userB` on `/users/userA/workstreams/ws1` -> denied (`uid != userId`).
3. **Unverified email write** by `userA` with `email_verified: false` -> denied.
4. **Owner spoofing on create**: `userA` writes `/users/userA/workstreams/ws1` with `ownerId: "userB"` -> denied.
5. **Owner mutation on update**: `userA` updates `/users/userA/workstreams/ws1` changing `ownerId` -> denied.
6. **Shadow/ghost field on create**: `userA` adds `isAdmin: true` to `workspaces/main` -> denied (`hasOnly`).
7. **Shadow/ghost field on update**: `userA` updates `meetingBriefs/b1` adding `secret: "x"` -> denied (`affectedKeys().hasOnly`).
8. **ID poisoning**: `userA` creates `/users/userA/workstreams/bad$id/..` or a 200-char ID -> denied (`isValidId`).
9. **Client timestamp forgery**: `userA` creates a workstream with `createdAt: Timestamp(2020-01-01)` -> denied (`== request.time`).
10. **Immutable `createdAt` overwrite**: `userA` updates `createdAt` on an existing brief -> denied.
11. **Value poisoning / oversized string**: `userA` sets `workstream.name` to a 5,000-char string or `priority: "urgent"` -> denied.
12. **Unbounded array injection**: `userA` writes `icsChunks/c0` with 600 events or `events: ["not-a-map"]` -> denied.

## 3. Red Team Verification Checklist
- Identity spoofing: blocked by `isOwner(userId)` + `ownerId == request.auth.uid`.
- Cross-tenant list scraping: blocked by binding every collection under `/users/{userId}/` and verifying `isOwner(userId)` + `resource.data.ownerId == request.auth.uid`.
- Update gaps: every `allow update` begins with `isValid[Entity](incoming())` and enumerates exact mutable keys via `affectedKeys().hasOnly(...)`.
