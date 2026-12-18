# ElectricalOS

**The OS for UK electrical contractors.**

Manage jobs, BS 7671 & life-safety certification, CIS compliance, quotes, invoices, test gear & fleet, subcontractors, timesheets and more — built specifically for the way UK electrical engineering companies operate.

---

## Stack

| Layer          | Technology                                              |
| -------------- | ------------------------------------------------------- |
| Frontend       | React 19 + Vite + Tailwind v4 + wouter                  |
| Backend        | Hono + TypeScript, on Cloudflare Workers                |
| Database       | Cloudflare D1 (SQLite) + Drizzle ORM                    |
| Object storage | Cloudflare R2 (RAMS PDFs, test certs, NICEIC/ECS cards) |
| Rate limiting  | Cloudflare KV (also OAuth CSRF state)                   |
| Auth           | Better Auth (email + password, invite-only)             |
| Monorepo       | pnpm workspaces                                         |

The frontend deploys to Cloudflare Pages and the backend deploys as a separate Cloudflare Worker — there is no single combined process serving both, unlike the project's earlier Express architecture.

---

## Features

- **Jobs** — full lifecycle from enquiry to completion, with `EL` job numbering, supply/earthing types (`TN-C-S`, `TN-S`, `TT`), Part P notifiability & DNO notification refs, lead electrician assignment, and progress tracking
- **Certificates** — BS 7671 (`EIC`, `MEIWC`, `EICR`), BS 5266 emergency lighting, BS 5839 fire detection & PAT certificates with C1/C2/C3/FI observation codes, earthing/Ze/PFC test details, calibrated instrument linking, PDF export, and one-click remedial quote creation from unsatisfactory EICRs
- **Quotes** — line-item quotes with PDF export (scheme accreditation & Qualifying Supervisor details) and client email sending
- **Invoices** — VAT & CIS-aware invoicing with PDF export and accounting sync (Xero, QuickBooks, Sage, FreeAgent)
- **Schedule** — electrician and test gear scheduling calendar
- **Clients & Subcontractors** — full contact management with CIS verification, ECS/JIB Gold Card, 18th Edition (BS 7671), C&G 2391-52, and NICEIC/NAPIT/ELECSA/SELECT scheme tracking
- **Documents** — compliance document tracking with expiry alerts (RAMS, insurance, calibration, scheme certs)
- **Test Gear & Fleet** (`/equipment`) — calibrated MFTs, PAT testers, thermal cameras, proving units, vans & MEWPs with UKAS calibration, PAT, MOT, service and LOLER exam tracking
- **Timesheets** — daily time logging per job and engineer
- **Purchase Orders** — supplier PO management (switchgear, cabling, test equipment) with PDF export
- **Reports** — revenue overview, job P&L, CIS300 export, rate book (labour & equipment rates)
- **CIS300 Export** — CSV per tax month (including subcontractor UTR) formatted for manual HMRC filing
- **Audit Trail** — every create/update/delete recorded with full change history
- **Client Portal** — shareable quote approval links for clients
- **Accounting Integrations** — sync contacts, invoices and quotes, and pull payment status, with Xero, QuickBooks Online, Sage Accounting, or FreeAgent (self-service OAuth — the client connects with their own accounting login, no API keys required)
- **CSV Import** — bulk import clients and jobs from spreadsheet
- **Role-based access** — Admin / Manager / Electrician permission levels
- **Onboarding wizard** — guided company, scheme membership & Qualifying Supervisor setup on first login

---

## Getting Started

### Prerequisites

- Node.js 22+
- pnpm 9+
- A Cloudflare account (Workers, Pages, D1, R2 and KV are all used — see [Deployment](#deployment))
- The Wrangler CLI, `wrangler`, bundled as a devDependency of `artifacts/api-server` — run it via `pnpm exec wrangler ...` from that directory, no separate global install needed

### Environment Variables

Cloudflare Workers have no single `.env` file: **non-secret** values live as `vars` in `artifacts/api-server/wrangler.jsonc`, and **secrets** are set with `wrangler secret put <NAME>` (or, for local dev, a `.dev.vars` file in `artifacts/api-server` — see Wrangler's docs; that file is already gitignored). The frontend build is a separate concern again — Vite inlines its build-time variables into the built bundle, so those are set wherever you run `pnpm --filter @workspace/electricalos run build` (a Cloudflare Pages project's build environment variables, in production).

Required (the Worker returns a 500 "Server misconfigured" on every request if any of these are missing or malformed — see `artifacts/api-server/src/lib/validateEnv.ts`):

```env
# App settings
APP_URL=https://your-app.example.com   # the frontend's origin — used for CORS, the CSP and Better Auth's baseURL/trustedOrigins

# Better Auth — email + password sign-in only, no social/OAuth sign-in
# provider is configured. Session tokens are signed/encrypted with this
# secret, so it must be at least 32 characters (e.g. `openssl rand -base64 32`).
BETTER_AUTH_SECRET=...
```

The frontend build additionally requires, as a **build-time** variable (not read by the Worker at all):

```env
BASE_PATH=/
```

Better Auth runs same-origin on the Worker (mounted at `/api/auth/*`), so the frontend needs no separate publishable key or other auth env var of its own.

Everything else is optional:

```env
# ElectricalOS is invite-only end to end — there is no public sign-up
# endpoint. This restricts which email domains an admin is allowed to
# invite (checked in POST /admin/invitations).
SIGNUP_ALLOWED_EMAIL_DOMAINS=yourcompany.co.uk

# Required to use the admin-reclaim bootstrap fallback at all (see the
# "Bootstrap fallback" note under User Roles below) - the normal /setup
# first-run flow doesn't need this.
BOOTSTRAP_ADMIN_EMAIL=owner@yourcompany.co.uk

# Xero
XERO_CLIENT_ID=...
XERO_CLIENT_SECRET=...
XERO_REDIRECT_URI=...

# QuickBooks Online
QUICKBOOKS_CLIENT_ID=...
QUICKBOOKS_CLIENT_SECRET=...
QUICKBOOKS_REDIRECT_URI=...

# Sage Accounting
SAGE_CLIENT_ID=...
SAGE_CLIENT_SECRET=...
SAGE_REDIRECT_URI=...

# FreeAgent
FREEAGENT_CLIENT_ID=...
FREEAGENT_CLIENT_SECRET=...
FREEAGENT_REDIRECT_URI=...
```

Each accounting integration is optional and independent — set only the credentials for the providers this client actually uses. Every provider uses self-service OAuth: the client logs in with their own accounting software account and authorises access, so you never need to obtain or hold their accounting API keys. See **[DEPLOYMENT.md](./DEPLOYMENT.md)** for exactly which of the above go in `wrangler.jsonc`'s `vars`, which go via `wrangler secret put`, and which are Cloudflare Pages build variables.

### Install & Run

```bash
# Install all dependencies
pnpm install

# Apply the D1 schema to a local (SQLite-backed) database for `wrangler dev`
cd artifacts/api-server
pnpm exec wrangler d1 migrations apply electricalos --local
cd ../..

# Start development (frontend + API, in parallel)
pnpm -r --parallel run dev
```

This starts two independent dev servers: `wrangler dev` for the API (`artifacts/api-server`, defaults to `http://localhost:8787`) and Vite for the frontend (`artifacts/electricalos`, requires a `PORT` env var — e.g. `PORT=5173`). The frontend's API calls are relative paths (`/api/...`), so the two aren't wired together out of the box the way a single combined process would be — either add a Vite dev proxy forwarding `/api` to the wrangler dev server, or exercise the two independently (e.g. hit the API directly with `curl`/an HTTP client while iterating on it).

Local dev also needs `artifacts/api-server/.dev.vars` set with at least `APP_URL` and `BETTER_AUTH_SECRET` (see Environment Variables above) — `wrangler dev` reads that file automatically and it's already gitignored.

---

## Project Structure

```
/
├── artifacts/
│   ├── electricalos/        # React + Vite frontend (deploys to Cloudflare Pages)
│   ├── api-server/          # Hono API server (deploys as a Cloudflare Worker; wrangler.jsonc, D1/R2/KV bindings)
│   └── mockup-sandbox/      # UI mockup/design preview sandbox (not part of the deployed app)
├── lib/
│   ├── db/                  # Drizzle schema + D1 migrations (SQL, generated by drizzle-kit)
│   ├── api-client-react/    # Typed API client (shared)
│   ├── api-spec/            # OpenAPI spec + codegen (orval)
│   ├── api-zod/             # Shared Zod schemas/types
│   ├── shared-role/         # Shared role types/logic (frontend + backend)
│   └── object-storage-web/  # File upload utilities
├── scripts/                 # Standalone scripts (workspace package)
├── docs/adr/                # Architecture decision records (why the stack looks the way it does)
└── pnpm-workspace.yaml
```

---

## Testing

- `pnpm run test` — unit tests (plain Node/vitest). Each router is mounted stand-alone with a fake D1/auth/logger injected via `c.set(...)`, so these never touch a real database.
- `pnpm run test:integration` — `@workspace/api-server`'s integration suite, which runs each router against a **real local D1 database inside an actual Workers runtime** (Miniflare/workerd, via `@cloudflare/vitest-pool-workers` — see `artifacts/api-server/vitest.integration.config.ts`). Migrations from `lib/db/migrations` are applied automatically before the suite runs; no external database or seed step is required.

Both run in CI (`.github/workflows/ci.yml`) on every push and PR, alongside `pnpm run typecheck` and `pnpm run lint`.

---

## User Roles

Sign-in is email + password only (Better Auth) — no Google or other social/OAuth sign-in provider is configured. ElectricalOS is invite-only end to end: there is no public sign-up endpoint at all (`emailAndPassword.disableSignUp` in `artifacts/api-server/src/lib/betterAuth.ts`). Every account is created by an admin inviting an email address from **Settings → Users**; the invitee accepts at `/accept-invite?token=...`, which sets their name/password and signs them in. See `SIGNUP_ALLOWED_EMAIL_DOMAINS` above to restrict which domains an admin is allowed to invite.

Roles are stored in the `role` column of D1's `user` table (Better Auth's user schema, extended with this project's own field — see `lib/db/src/schema/auth.ts`). Set via the **Settings → Users** page (admin only), or directly with a D1 query if you're locked out.

| Role          | Access                                                                            |
| ------------- | --------------------------------------------------------------------------------- |
| `admin`       | Full access including Users, Audit Log                                            |
| `manager`     | All operational features: jobs, certificates, quotes, invoices, reports, settings |
| `electrician` | Dashboard, jobs, certificates, schedule, timesheets                               |

**First-time setup (bootstrap):** A user with no role set defaults to `electrician`. Because sign-up is invite-only, a brand-new deployment has zero users at all — and creating an invitation itself requires an admin — so the very first account has to be seeded directly in D1; see **[DEPLOYMENT.md](./DEPLOYMENT.md)**'s "First login and admin user" step for the exact command. Once that first person can sign in, the automatic bootstrap flow takes over: while the workspace has zero admins, the first non-admin who opens **Settings → Users** is promoted to `admin` the moment that page checks `GET /api/admin/bootstrap-status` — no button click required, the page just reloads itself once the promotion lands. `POST /api/admin/bootstrap` still exists and does the same promotion on demand, so a manual "Make me admin" button remains as a fallback for the rare case the automatic path doesn't apply to you (e.g. `BOOTSTRAP_ADMIN_EMAIL` is set to someone else). Either path only succeeds while no admin exists yet; once any account has `role: "admin"`, bootstrap permanently stops working and all further role changes must go through that admin's **Settings → Users** page. If you're locked out entirely (e.g. restoring from a backup with no admins left), you can also set a user's `role` column to `admin` directly with a D1 query.

---

## First Login Checklist

1. Seed the very first invitation directly in D1 and accept it at `/accept-invite?token=...` (see [DEPLOYMENT.md](./DEPLOYMENT.md)) — you'll be assigned the invitation's role
2. Go to **Settings → Users** — if you weren't invited as `admin`, this page auto-promotes the first non-admin visitor and reloads itself; if you land on a "Make me admin" button instead, click it to bootstrap yourself manually
3. Refresh the app — full sidebar now visible
4. Go to **Settings** and complete your company details (name, address, VAT number, scheme membership & Qualifying Supervisor details, bank details)
5. Invite any additional users and set their roles from **Settings → Users**
6. (Optional) Connect Xero from **Settings → Xero Integration**

---

## Deployment

ElectricalOS deploys as two separate Cloudflare projects: the frontend as a **Cloudflare Pages** static site, and the API as a **Cloudflare Worker** (Hono) backed by **D1** (database), **R2** (file storage) and **KV** (rate limiting / OAuth state) bindings. The two are wired together in production by binding a Worker Route for `/api/*` on the same domain the Pages project serves — the frontend calls relative `/api/...` paths, so this keeps everything same-origin.

See **[DEPLOYMENT.md](./DEPLOYMENT.md)** for the full step-by-step guide: provisioning D1/R2/KV, applying migrations, setting `wrangler.jsonc` vars vs. `wrangler secret put` secrets vs. Pages build variables, deploying both projects, binding the `/api/*` route, first login and the admin bootstrap flow, and troubleshooting.

---

## Electrical & CIS Compliance

ElectricalOS is built around UK electrical contracting & HMRC CIS requirements:

- **Certification compliance**: BS 7671 (`EIC`, `MEIWC`, `EICR`), BS 5266, BS 5839 and PAT certification with C1/C2/C3/FI observations, earthing/supply data, Part P notification status & DNO refs, calibrated test equipment linking and UKAS calibration expiry warnings
- **Engineer & scheme credentials**: Expiry tracking for ECS/JIB Gold Cards, 18th Edition (BS 7671), C&G 2391-52 inspection & testing, competent person scheme registration (`NICEIC`, `NAPIT`, `ELECSA`, `SELECT`), and public liability insurance
- **UK CIS compliance**: Subcontractor CIS status tracking (Gross / Net / Unmatched / Unverified), automatic CIS deduction calculation on invoices, and monthly CIS300 CSV export

---

## Architecture & Development Notes

A few non-obvious design decisions and gotchas worth knowing before making changes:

**Roles & access control** — Roles live in D1's `user.role` column (Better Auth's user schema, extended with this field — see `lib/db/src/schema/auth.ts`) and are read independently on the frontend (`hooks/useRole.ts`, via Better Auth's `useSession()`) and backend (`lib/auth.ts`, `admin.ts`); any change to role logic must be applied in all places at once, since a mismatch between frontend and backend checks has been a real bug source. A user with no role set defaults to `electrician` (the lowest-privilege role) — the very first admin is instead created via the bootstrap flow (`GET /api/admin/bootstrap-status`, run automatically the first time a non-admin opens Settings → Users on an admin-less workspace, and `POST /api/admin/bootstrap` for the manual "Make me admin" button; see the User Roles section above), a deliberate choice so nobody lands with elevated access just by virtue of an unset role. Any endpoint gated to admin (e.g. the audit trail) must have every consumer of that endpoint gated too, not just the page that owns it — the dashboard's "Recent Activity" panel reads the same audit endpoint as the full Audit Log page.

**API data shape** — The database and API layer use camelCase (Drizzle convention), while the frontend's `types.ts` uses snake_case throughout. The bridge between them lives in `artifacts/electricalos/src/lib/apiTransforms.ts`, called from `artifacts/electricalos/src/store/DataLoader.tsx`. Any new field added to the schema needs a matching entry in the transform layer or it won't reach the frontend.

**Data integrity rule** — Never persist a client-supplied id as a database primary key on create/edit endpoints; generate ids server-side instead (`generateId()` in `artifacts/api-server/src/lib/generateId.ts`, `crypto.randomUUID()`). Client-side temporary ids should only ever be used as React keys, never sent to the database as the row's identity.

**UI loading state** — Pages read from a shared app-wide store that starts empty; a single loading gate in the main layout (driven by the core list queries: clients/jobs/quotes/invoices) blocks rendering until the first load completes, so no page can flash a false "no results" state. If a new top-level dataset becomes something a page depends on for its first paint, add it to that gate's condition.

**No module-level singletons on the backend** — Workers have no long-lived process: `c.env` (D1/R2/KV bindings, vars, secrets) only exists for the lifetime of one request. There is no module-level `db`, `logger`-with-baked-in-config, or in-memory `Map` that survives across requests — every route reads `c.get("db")` / `c.get("logger")` (set per-request by middleware in `app.ts`) instead, and state that needs to persist across requests (rate-limit counters, OAuth CSRF tokens) lives in KV, not a module-level Map.

**Hono middleware typing** — Any middleware factory meant to sit in front of a typed route handler (e.g. `requireRole` in `lib/auth.ts`) should be typed `MiddlewareHandler<AppEnv>` (see `types.ts` for `AppEnv`'s `Bindings`/`Variables`), not a bare untyped handler — otherwise `c.env`/`c.get(...)` lose their types for every handler in that route's chain.

**Design tokens** — The UI's "Switchgear Precision" theme (crisp slate background, deep switchgear `#0f172a` sidebar, amber `#eab308` highlight, electric blue `#0284c7` accent, Barlow Condensed headings / Barlow body) is defined as CSS variables in `index.css`. Reuse those tokens (and the shared `.el-input`, `.el-icon-btn`, `Btn`, `Modal`, `Auth*`, `Eyebrow`, `ProgressBar` and `useConfirm()` building blocks) for new UI work rather than hardcoding colours, fonts or `window.confirm`. Body text must keep at least 4.5:1 contrast, and tappable controls at least 32px (44px on touch devices).

---

## License

Private — not open source. All rights reserved.
