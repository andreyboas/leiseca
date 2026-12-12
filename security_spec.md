# Security Specification — Lei Seca (Firestore Rules)

## 1. Data Invariants
1. **Default-Deny Baseline**: Any path outside `/users/{userId}` and its explicit subcollections (`appConfig`, `pastas`, `codigos`, `artigos`, `grifos`, `anotacoes`, `tags`, `colecoes`, `progressos`, `mapasMentais`) must deny all reads and writes.
2. **Verified Identity & Master Gate**: Only authenticated users whose `request.auth.token.email_verified == true` and `request.auth.uid == userId` may read or write under `/users/{userId}`. Subcollection single-document writes and `get` enforce parent `/users/{userId}` existence via `exists(...)`.
3. **Strict PII & Tenant Isolation**: No user may `get` or `list` another user's `/users/{userId}` document or any subcollection under another `userId`. `list` on `/users` is disabled, and `list` on subcollections enforces `resource.data.ownerUid == request.auth.uid` without `get()`/`exists()` lookups.
4. **Immutable Ownership & Provenance**: `uid` / `ownerUid`, `id`, `email`, `provider`, and `createdAt` cannot be modified after creation.
5. **Server Timestamp Integrity**: `createdAt` and `updatedAt` must equal `request.time`.
6. **Strict Schema Enforcement & Bounded Payloads**: Shadow/ghost fields, unbounded strings, oversized lists (`cores <= 20`, `historicoDiario <= 90`, `blocos <= 1000`, `anotacoes.tags <= 30`, `codigos/artigos/colecoes/mapasMentais.tags <= 5`, `artigoIds <= 2000`, `grifoIds <= 2000`, `anotacaoIds <= 2000`, `notasLivres <= 200`, `nos <= 500`, `conexoes <= 1000`), and non-matching IDs must be rejected on both `create` and `update`.

## 2. Adversarial Payloads ("Dirty Dozen")
1. **Unauthenticated read**: `get /users/user_1/codigos/cod_1` with `auth = null` -> `PERMISSION_DENIED`.
2. **Unverified email write**: `create /users/user_1/grifos/grf_1` with `auth.uid = "user_1"`, `auth.token.email_verified = false` -> `PERMISSION_DENIED`.
3. **Cross-user subcollection read**: `get /users/user_2/anotacoes/not_1` with `auth.uid = "user_1"`, `email_verified = true` -> `PERMISSION_DENIED`.
4. **Cross-user subcollection list**: `list /users/user_2/mapasMentais` with `auth.uid = "user_1"`, `email_verified = true` -> `PERMISSION_DENIED`.
5. **Identity spoofing (`ownerUid`)**: `create /users/user_1/pastas/p_1` with payload `{ ownerUid: "user_2", ... }` -> `PERMISSION_DENIED`.
6. **Email spoofing**: `create /users/user_1` with payload `{ email: "admin@evil.com" }` where `auth.token.email = "user1@gmail.com"` -> `PERMISSION_DENIED`.
7. **Shadow / ghost field injection**: `create /users/user_1/codigos/cod_1` with valid fields plus `{ isAdmin: true }` -> `PERMISSION_DENIED`.
8. **Shadow key on update**: `update /users/user_1/appConfig/default` modifying `role: "admin"` -> `PERMISSION_DENIED`.
9. **Immutable field mutation (`ownerUid` / `createdAt`)**: `update /users/user_1/artigos/art_1` changing `ownerUid` or `createdAt` -> `PERMISSION_DENIED`.
10. **Client-forged timestamp**: `create /users/user_1/mapasMentais/m_1` with `createdAt` != `request.time` -> `PERMISSION_DENIED`.
11. **ID Poisoning**: `create /users/user_1/tags/invalid$id..` (non-matching `^[a-zA-Z0-9_\-]+$` or >128 chars) -> `PERMISSION_DENIED`.
12. **Value poisoning / oversized array or string**: `create /users/user_1/colecoes/col_1` with `artigoIds.size() > 2000` or `nome.size() > 200` -> `PERMISSION_DENIED`.
