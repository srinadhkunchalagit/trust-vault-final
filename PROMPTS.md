# TrustVault Prompt & Engineering Log (Where the AI Was Wrong & How It Was Fixed)

This log tracks the actual issues, faulty assumptions, and regressions encountered across importing, modifying, and hardening **TrustVault**, along with the corrections made at each stage.

---

## 1. GitHub Import & Preview Server Configuration

### What Went Wrong
1. **Blocked External Preview Host:** After importing the repository, Vite 8's default host check rejected the AI Studio proxy `Host` header with `403 Forbidden: Blocked request`, preventing the frontend from loading.
2. **TypeScript Config Regression (`TS2769`):** When updating `vite.config.ts`, setting `allowedHosts: true` inside `defineConfig(() => ({ ... }))` caused TypeScript to widen `true` to `boolean`, breaking `lint_applet` (`tsc --noEmit`) because Vite types require `true | string[] | undefined`.
3. **Missing Environment Template Key:** `.env.example` did not declare `GEMINI_API_KEY`, and `bun.lock` remained alongside `package-lock.json`.

### What Was Done About It
- Bound Vite's server middleware in `vite.config.ts` to `host: '0.0.0.0'`, `port: 3000`, and typed `allowedHosts: true as const`.
- Updated `.env.example` cleanly with `GEMINI_API_KEY=` alongside `TRUSTVAULT_DB_PATH=` and `TRUSTVAULT_STORAGE_DIR=`.
- Verified both `compile_applet` (`vite build`) and `lint_applet` (`tsc --noEmit`) passed with zero errors.

---

## 2. Shared Navigation Routing & Cross-Tenant Audit Trail Leak

### What Went Wrong
1. **Unscoped Global Audit Trail (Critical Security Bug):** `GET /api/audit-logs` had **no user or owner filter**—any authenticated user could query and inspect every registered user's audit events across the entire platform. In addition, the `audit_logs` table had no `owner_id` column to associate actions cleanly with document owners.
2. **Broken Direct Navigation on Shared Icons:** Clicking the **Shared By Me** and **Shared With Me** icons on the My Documents page routed both clicks to `/shared-documents`, which always opened `shared-with-me` by default instead of opening the specific view the user clicked.

### What Was Done About It
- Migrated `audit_logs` in `server/db.ts` to add `owner_id TEXT` plus `idx_audit_owner_id`, and wrote an automatic backfill migration populating `owner_id` from `documents.owner_id` for existing rows.
- Updated `recordAuditLog` (`server/audit.ts`) to resolve and store `owner_id` whenever `documentId` is provided.
- Scoped `GET /api/audit-logs` strictly to the authenticated session (`req.user!.userId`), ignoring any client-supplied user/owner query params.
- Added `/shared-by-me` and `/shared-with-me` routing in `src/App.tsx` wired to `controlledTab` in `src/components/SharedFilesPage.tsx`.

---

## 3. Removing "My Activity", Labeling Shared Icons, Password Events & Login Correlation

### What Went Wrong
1. **Incomplete UI Cleanup & Leftover Dead Data:** After initially renaming `Recent Activity` to `My Activity`, removing the section required purging `recentActivity` not just from JSX in `DashboardPage.tsx`, but also from `src/types/index.ts` and the `GET /api/dashboard` SQL response so unused data wasn't left in the API payload or state.
2. **Icon-Only Buttons & Cramped Spacing:** The first iteration of the **Shared By Me** and **Shared With Me** triggers below `Upload File` rendered small icon-only controls (`14px`, `gap-2`) without visible text labels, making them hard to identify and click.
3. **Password Changed Still Exposed in Audit Trail:** Even when password change was meant to be hidden from Audit Trail, `'Password changed'` remained in `AuditTrailPage.tsx`'s `ACTION_OPTIONS` filter dropdown and was still returned by `GET /api/audit-logs`.
4. **Recipient Login Correlation Dilemma (Too Little vs. Too Much):**
   - Initially, excluding `a.document_id IS NULL` for non-owners hid *all* recipient `Logged In` events, so an owner couldn't tell when a recipient logged in before viewing their file.
   - Conversely, blindly showing a recipient's `Logged In` whenever that recipient happened to hold *any* shared document from the owner would leak unrelated logins (for example, if User B logged in solely to view User C's document, User A shouldn't see that login).

### What Was Done About It
- Removed `My Activity` / `recentActivity` completely from `DashboardPage.tsx`, `src/types/index.ts`, and `GET /api/dashboard` while preserving all Audit Trail storage and functionality.
- Updated `src/App.tsx` so `Shared By Me` and `Shared With Me` render `18px` icons with readable labels, consistent `gap-3` horizontal spacing, and `gap-3.5` clearance below `Upload File`.
- Removed `'Password changed'` from `ACTION_OPTIONS` in `AuditTrailPage.tsx` and added `LOWER(a.action) != 'password changed'` in `GET /api/audit-logs` without breaking `POST /api/auth/change-password`.
- Implemented session-bounded SQL correlation in `GET /api/audit-logs`: a recipient's `Logged In` row appears in an owner's Audit Trail **only** when `EXISTS` a `'Document viewed'` or `'Document downloaded'` event by that recipient on the owner's document after that login, and `NOT EXISTS` any intervening `'Logged In'` or `'Logged Out'` separator in between.

---

## 4. Document Count Partition Bugs & Lingering "No Access" Terminology

### What Went Wrong
1. **Double-Counting Shared Documents on Dashboard:** `GET /api/dashboard` computed `totalUploaded` across *all* `ACTIVE` owned documents (`WHERE owner_id = ? AND status = 'ACTIVE'`), so sharing a document counted it in **both** uploaded documents and shared documents.
2. **Revoked Documents Vanishing From Both Lists:** `GET /api/documents/my` checked `AND NOT EXISTS (SELECT 1 FROM document_permissions dp WHERE dp.document_id = d.document_id)`. Because revoking access keeps a `document_permissions` row with `access_status = 'REVOKED'`, a document whose access was revoked from every recipient was excluded from **My Uploaded Documents** *and* excluded from **Shared Documents**—leaving it orphaned from the counts!
3. **Hardcoded `"No Access"` Labels:** Despite switching revoked labels, `"No Access"` still appeared in `SharedFilesPage.tsx` (`FILTER_OPTIONS`, `permissionText`), `DocumentShareModal.tsx`, `SharedAccessControlPage.tsx`, and validation messages in `server/routes.ts`.

### What Was Done About It
- Rewrote both `GET /api/dashboard` and `GET /api/documents/my` in `server/routes.ts` to partition active owned documents strictly on **active grants**:
  - `My Uploaded Documents`: `NOT EXISTS (... dp.access_status = 'GRANTED' AND dp.permission_type IN ('VIEW', 'DOWNLOAD'))`.
  - `Shared Documents`: `COUNT(DISTINCT d.document_id)` where `dp.access_status = 'GRANTED' AND dp.permission_type IN ('VIEW', 'DOWNLOAD')`.
  - Now, unshared docs and fully-revoked docs count strictly in `My Uploaded Documents`, and shared docs (even with multiple recipients) count once in `Shared Documents`.
- Updated `MyDocumentsPage.tsx` to display dynamic counts (`My Uploaded Documents (N) · Shared Documents: M`) from the database.
- Audited the entire codebase with `grep` and removed every visible occurrence of `"No Access"` (replacing status displays with `'Revoked'` and removing the `'NONE'` filter chip from `SharedFilesPage.tsx`).

---

## 5. Share Modal Preselection & Revoke Option Removal

### What Went Wrong
In `src/components/DocumentShareModal.tsx`, the initial implementation:
1. Rendered a third **Revoke** option (`NONE`) inside the Share modal alongside `View Only` and `Download`.
2. Pre-populated `selectedPermissions` from existing `GRANTED`/`NONE` state (effectively preselecting `'NONE'` for unshared users).
3. Sent untouched recipients in the `/bulk` save payload.

### What Was Done About It
- Removed the Revoke button/option entirely from `DocumentShareModal.tsx`, leaving only **View Only** (`VIEW`) and **Download** (`DOWNLOAD`), while keeping owner revocation intact in `SharedAccessControlPage.tsx` and `DELETE /api/documents/shared-by-me/:documentId`.
- Initialized `selectedPermissions[userId] = null` for every registered user so neither option is preselected by default, with toggle-off support on re-click and clear visual highlights (`ring-1`) for active selections.
- Disabled **Save Permissions** whenever `selectedCount === 0` and filtered the `/bulk` POST payload to include **only** recipients where the owner explicitly chose `'VIEW'` or `'DOWNLOAD'`—preventing accidental default grants.
