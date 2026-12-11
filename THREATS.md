# TrustVault Threat Model & Security Verification

This document describes the security threats considered in **TrustVault**, the exact controls implemented in the application to stop each threat, and the automated tests executed against the live server to prove each control works.

---

## 1. Architecture & Trust Boundaries

| Layer | Technology / Location | Trust Boundary |
| --- | --- | --- |
| **Client SPA** | React 19 + TypeScript (`src/`) | Untrusted execution environment; never trusted for authorization, permission filtering, or audit scoping. |
| **HTTP Edge & Middleware** | Express (`server.ts`) | Sets security headers (`helmet`), parses JSON/cookies, enforces CSRF checks (`verifyCsrfProtection`) on all mutating `/api` routes. |
| **Authentication & Sessions** | `server/auth.ts` | Validates credentials (`bcryptjs` cost 12), issues `HttpOnly` opaque session tokens stored as SHA-256 hashes in SQLite. |
| **API & Authorization** | `server/routes.ts` | Server-side enforcement of ownership, `VIEW` vs `DOWNLOAD` vs `REVOKED` permissions, rate limits, input validation, and scoped audit queries. |
| **Database** | `node:sqlite` (`server/db.ts`) | WAL-mode SQLite with `PRAGMA foreign_keys = ON`, `CHECK` constraints, transactions (`BEGIN IMMEDIATE`), and parameterized queries. |
| **Private File Storage** | `server/storage.ts` (`storage/private/*.bin`) | Stored outside webroot under random UUIDv4 `.bin` keys (`0o600`), never directly routable via HTTP static middleware. |

---

## 2. Threats, Mitigations, and Proof Tests

### T1. Unauthenticated Access, Weak Credentials & Brute-Force Attacks
- **Attack Vector:** An attacker hits document, dashboard, or audit endpoints without signing in; registers weak/guessable passwords or invalid usernames; or runs high-rate credential stuffing / password-guessing against `/api/auth/login` and `/api/auth/change-password`.
- **How TrustVault Stops It:**
  - `requireAuth` (`server/auth.ts`) validates the `tv_session` cookie against `sessions` (checking `revoked_at IS NULL` and `expires_at > now`) on every protected route (`/api/auth/me`, `/api/dashboard`, `/api/documents/*`, `/api/audit-logs`), returning `401` when missing, expired, or revoked.
  - `validateUsername` enforces 3–32 characters matching `^[a-zA-Z0-9._-]+$`.
  - `validatePasswordStrength` requires >= 10 characters, uppercase, lowercase, digit, and special character on both registration and password change.
  - `hashPassword` / `verifyPassword` use `bcryptjs` with work factor `12`.
  - `authLimiter` (`express-rate-limit` in `server/routes.ts`) caps `/api/auth/register`, `/api/auth/login`, and `/api/auth/change-password` at 40 requests per 15 minutes per IP.
- **Proof Tests:**
  - Unauthenticated requests to `GET /api/dashboard`, `GET /api/documents/my`, and `GET /api/audit-logs` return `401`.
  - Registration with a weak password (`"weak"`) returns `400` and creates no user row.

---

### T2. Session Hijacking, Database Token Exposure & Stale Sessions After Password Change
- **Attack Vector:** XSS attempts to steal session tokens from `document.cookie` or `localStorage`; an offline SQLite dump exposes active session tokens; or an attacker holding a stolen cookie keeps access after the legitimate user changes their password.
- **How TrustVault Stops It:**
  - `createSession` (`server/auth.ts`) generates 32 cryptographically random bytes (`crypto.randomBytes(32)`) and persists only the SHA-256 digest (`hashSessionToken`) in `sessions`. Raw tokens are never stored in the database.
  - `setSessionCookie` sets the `tv_session` cookie as `httpOnly: true`, blocking JavaScript access (`SameSite=None; Secure; Partitioned` over HTTPS, `SameSite=Lax` over HTTP).
  - `POST /api/auth/change-password` calls `revokeAllUserSessions(user.user_id)` inside `withTransaction` (`server/routes.ts`) and clears the cookie, immediately invalidating every existing session for that account.
- **Proof Tests:**
  - `POST /api/auth/login` `Set-Cookie` header includes `HttpOnly` and sets `tv_session`.
  - Changing a user's password via `POST /api/auth/change-password` immediately causes prior `tv_session` cookies to fail `GET /api/auth/me` with `401`.

---

### T3. Cross-Site Request Forgery (CSRF)
- **Attack Vector:** A malicious third-party website tricks an authenticated TrustVault user's browser into submitting cross-origin `POST`, `PUT`, or `DELETE` requests (e.g., sharing a document with the attacker or deleting files) carrying the ambient `tv_session` cookie.
- **How TrustVault Stops It:**
  - `verifyCsrfProtection` (`server/auth.ts`, mounted globally on `/api` in `server.ts`) rejects any state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`) that lacks `X-Requested-With: XMLHttpRequest` unless the `Origin` header host strictly matches the request `Host` / `X-Forwarded-Host`.
  - Cross-origin forms and simple requests cannot forge custom headers like `X-Requested-With` without CORS preflight approval, resulting in `403`.
- **Proof Tests:**
  - Sending an authenticated `POST /api/documents/access-control/:id/bulk` without `X-Requested-With` and without a matching `Origin` returns `403`.

---

### T4. Broken Object Level Authorization (BOLA / IDOR) & Permission Escalation
- **Attack Vector:**
  1. An unrelated user (User C) guesses a `DOC-XXXXXXXX` identifier owned by User A and calls `/metadata`, `/view`, `/download`, `/access-control`, or `DELETE /documents/:documentId`.
  2. A recipient granted only `VIEW` calls `GET /api/documents/:documentId/download` directly.
  3. A recipient whose access was revoked (`REVOKED` / `NONE`) replays earlier API URLs.
  4. Opening the Share dialog accidentally preselects or grants default permissions to recipients.
- **How TrustVault Stops It:**
  - Owner-only endpoints (`/api/documents/access-control/*`, `DELETE /api/documents/:documentId`, `DELETE /api/documents/shared-by-me/:documentId`) enforce `doc.owner_id === user.userId`, returning `403` otherwise.
  - `GET /api/documents/:documentId/metadata` and `/view` require ownership or an active `document_permissions` row with `access_status = 'GRANTED'` and `permission_type IN ('VIEW', 'DOWNLOAD')`.
  - `GET /api/documents/:documentId/download` strictly requires ownership or `access_status = 'GRANTED' AND permission_type = 'DOWNLOAD'`; `VIEW`-only recipients receive `403`.
  - Revoked permissions (`access_status = 'REVOKED'` or `permission_type = 'NONE'`) are explicitly rejected with `403`.
  - `DocumentShareModal.tsx` initializes all recipients to `null` (neither `View Only` nor `Download` selected), removes any Revoke option from the share modal, disables `Save Permissions` until at least one explicit selection exists, and sends only explicitly selected recipients to `/bulk`.
- **Proof Tests:**
  - User C calling `/metadata`, `/view`, `/download`, `/access-control`, or `DELETE` on User A's document receives `403`.
  - User B with `VIEW` receives `200` on `/view` and `403` on `/download`.
  - After User A revokes User B (`NONE`), User B receives `403` on both `/view` and `/download`.

---

### T5. Cross-Tenant Audit Trail Leakage & Parameter Spoofing
- **Attack Vector:** An authenticated user passes `?userId=...` or `?ownerId=...` query parameters to `/api/audit-logs` to inspect another user's document activity; views global logs of other tenants; sees sensitive `'Password changed'` events; or sees a recipient's unrelated login session when that recipient logged in only to access a third party's document.
- **How TrustVault Stops It:**
  - `GET /api/audit-logs` (`server/routes.ts`) ignores any user/owner query parameters and binds strictly to authenticated `req.user!.userId`.
  - `audit_logs.owner_id` (`server/db.ts`, `server/audit.ts`) records the document owner on document events.
  - The SQL filter returns only:
    1. Events on documents owned by the logged-in user (`COALESCE(a.owner_id, d.owner_id) = ?`),
    2. Account-level events performed by the logged-in user (`a.user_id = ? AND a.document_id IS NULL`), and
    3. A recipient's `Logged In` event **only** when correlated via `EXISTS` / `NOT EXISTS` to a `'Document viewed'` or `'Document downloaded'` event on the logged-in owner's document within that exact login session (with no intervening `Logged In` or `Logged Out`).
  - `LOWER(a.action) != 'password changed'` and `a.action NOT LIKE 'Access Removed%'` are excluded at the SQL layer (and removed from `AuditTrailPage.tsx` dropdowns).
- **Proof Tests:**
  - Passing `?userId=<other>` or `?ownerId=<other>` to `/api/audit-logs` still returns only User A's scoped logs.
  - User A sees User B's `Document viewed` and the correlated `Logged In` session for User A's file, does **not** see User C's unrelated actions, does **not** see User B's separate login session when User B logged in only to view User C's file, and does **not** see `'Password changed'` rows.

---

### T6. Malicious File Uploads, Path Traversal, Header Injection & Static Webroot Exposure
- **Attack Vector:** Uploading executable/active content (`.html`, `.svg`, `.js`, `.sh`) to trigger stored XSS; uploading huge files to exhaust disk/memory; MIME-spoofing an HTML file as `.pdf`; path traversal via storage keys (`../../etc/passwd`); HTTP `Content-Disposition` header injection via quotes/newlines in filenames; or reading files directly from static routes.
- **How TrustVault Stops It:**
  - `multer.memoryStorage()` limits uploads to 1 file and `MAX_FILE_SIZE_BYTES` (25 MB), returning `413` on overflow.
  - `validateUploadedFile` (`server/storage.ts`) enforces an extension allowlist (`ALLOWED_FILE_SPECS`) and verifies the MIME type matches the extension.
  - Files are stored outside webroot (`storage/private`) under freshly generated `${uuidv4()}.bin` names with `0o600` file permissions.
  - `resolvePrivatePath` enforces `/^[a-zA-Z0-9_-]+\.bin$/` and `resolved.startsWith(PRIVATE_STORAGE_DIR + path.sep)`.
  - `sanitizeDownloadFilename` strips `"`, `\`, `/`, `\r`, and `\n` before setting `Content-Disposition`.
  - `/view` and `/download` enforce `X-Content-Type-Options: nosniff` and `Cache-Control: no-store, no-cache, must-revalidate, private`.
- **Proof Tests:**
  - Uploading `payload.html` returns `400`; uploading `mismatch.pdf` with `text/html` MIME returns `400`.
  - `GET /view` and `GET /download` headers include `x-content-type-options: nosniff` and `cache-control: no-store, no-cache, must-revalidate, private`.
  - Direct request to `/storage/private/<key>.bin` does not expose file bytes (falls back to SPA HTML / non-file response).

---

### T7. SQL Injection & `LIKE` Wildcard Injection
- **Attack Vector:** Injecting SQL syntax (`' OR 1=1 --`) or SQL `LIKE` wildcards (`%`, `_`) into search endpoints (`/api/documents/my`, `/api/documents/shared-by-me-list`, `/api/documents/shared-with-me`, `/api/audit-logs`).
- **How TrustVault Stops It:**
  - Every `node:sqlite` (`DatabaseSync`) statement uses parameterized `?` bindings; zero user strings are interpolated into SQL values.
  - All `LIKE` search terms pass through `escapeLike` (`server/routes.ts`), escaping `\`, `%`, and `_` with `ESCAPE '\\'`.
- **Proof Tests:**
  - Querying `GET /api/documents/my?search=' OR 1=1 --` and `?search=%` returns `200` with zero false-positive document matches and no SQL errors.

---

### T8. Stored XSS & Client-Side View-Only Protection
- **Attack Vector:** Malicious filenames, usernames, or `.txt`/`.json`/`.md` contents attempt script execution in the browser; `VIEW`-only recipients attempt trivial right-click save/copy inside the preview modal.
- **How TrustVault Stops It:**
  - React JSX renders all document names, usernames, and text/JSON previews (`<pre>{textContent}</pre>`) with automatic HTML escaping (no `dangerouslySetInnerHTML`).
  - `DocumentViewerModal.tsx` renders PDFs via `pdfjs-dist` onto `<canvas>` elements inside a `select-none` container with `onContextMenu={(e) => e.preventDefault()}`, and disables right-click context menus on `VIEW`-only images—backed by strict server-side `403` enforcement on `/download`.
- **Proof Tests:**
  - Uploading a `.txt` file containing `<script>alert(1)</script>` and a document named `<img src=x onerror=alert(1)>` stores raw text without execution; metadata API returns safe JSON and preview serves `text/plain` with `nosniff`.

---

### T9. Ownership Count & Share-State Partition Integrity
- **Attack Vector:** Documents shared with multiple recipients get counted multiple times in stats, or a document appears in both `My Uploaded Documents` and `Shared Documents`, or a document whose shares were all revoked disappears from `My Uploaded Documents`.
- **How TrustVault Stops It:**
  - `GET /api/dashboard` and `GET /api/documents/my` partition `ACTIVE` owned documents strictly by whether an active `GRANTED` (`permission_type IN ('VIEW', 'DOWNLOAD')`) row exists, using `COUNT(DISTINCT d.document_id)` for `Shared Documents`.
- **Proof Tests:**
  - Upload 2 docs -> `(myUploadedCount=2, sharedDocumentsCount=0)`.
  - Share Doc 1 with 2 recipients -> `(1, 1)` (no duplicate count).
  - Revoke 1 recipient -> `(1, 1)`; revoke last recipient -> `(2, 0)`; re-share -> `(1, 1)`.

---

## 3. Automated Security & Integrity Verification Suite

The following live end-to-end verification run against `http://127.0.0.1:3000` (with isolated temporary accounts cleaned up afterward) exercised all controls above:

```text
TEST_UNAUTH_BLOCKED: PASS (401 on /api/dashboard, /api/documents/my, /api/audit-logs)
TEST_WEAK_PASSWORD_REJECTED: PASS (400)
TEST_HTTPONLY_SESSION_COOKIE: PASS (HttpOnly tv_session set on login)
TEST_CSRF_HEADER_ORIGIN_ENFORCED: PASS (403 without X-Requested-With and Origin)
TEST_DISALLOWED_FILE_AND_MIME_BLOCKED: PASS (400 on .html and mismatched MIME)
TEST_IDOR_CROSS_USER_BLOCKED: PASS (403 on outsider view/download/share/delete)
TEST_VIEW_ONLY_DOWNLOAD_BLOCKED: PASS (200 on /view, 403 on /download)
TEST_SECURITY_RESPONSE_HEADERS: PASS (nosniff + Cache-Control: no-store)
TEST_REVOCATION_ENFORCED: PASS (403 on /view and /download after revoke)
TEST_SQLI_LIKE_WILDCARD_SAFE: PASS (200, 0 false matches)
TEST_AUDIT_TENANT_AND_SESSION_ISOLATION: PASS (parameter spoofing ignored, Password changed excluded, session-scoped login enforced)
TEST_DOCUMENT_COUNT_PARTITION: PASS (2/0 -> 1/1 -> 1/1 -> 2/0 -> 1/1)
TEST_PASSWORD_CHANGE_REVOKES_SESSIONS: PASS (401 on prior cookie)
```
