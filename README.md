# Caawiye Room — SNU Computer Repair

A local web app for a university computer repair center. It includes a repair dashboard, persistent sample tickets, role-aware navigation, sign-in, and user setup.

## Accounts and access

The first visit prompts you to create the initial administrator; there is no built-in username or password. Staff passwords must be at least 12 characters. Customer accounts use a separate six-digit numeric PIN. Passwords and PINs are stored as salted scrypt hashes.

Super Administrators can create and manage up to two Super Administrator accounts, technicians, staff viewers, and customer tracking accounts from **Users**. Administrator and technician accounts require a phone number; this account contact is shown to a customer for the staff member assigned to their latest repair. They can edit account details and roles, reset passwords or customer PINs, activate/deactivate accounts, and permanently delete accounts. Staff assigned to existing repair tickets must be reassigned before their account can be deactivated, demoted, or deleted. To prevent lockout, an administrator cannot disable, demote, or delete their own account, and at least one active Super Administrator must remain. Customers can also create their own read-only tracking accounts after initial system setup. Customer accounts cannot browse the dashboard, student registry, or repair queue; they can only look up a computer using its private tracking code. Technicians can register a computer together with a new or existing student, create tickets that are automatically assigned to themselves, and advance repair statuses. The API enforces role restrictions as well as hiding unavailable sections in the UI.

Faculties and departments are created by administrators; none are hardcoded or seeded. Super Administrators can permanently delete faculties, departments, students, and computers when no linked records depend on them. The database blocks deletion when records are still linked and explains what must be removed first; repair tickets must be deleted before their computers or students. Student records include student ID, name, faculty, department, phone, and semester. Computer records include type, brand, color, and the linked student; similar computers may be entered separately because brand and color do not uniquely identify a device. Student and computer records can be searched, edited, and deleted when safe.

Registering a computer collects the student and computer details together. The server creates the student and computer in one transaction, or reuses the existing student when the submitted Student ID and all student details match. A conflicting duplicate Student ID is rejected without creating a partial record. Every newly registered computer receives a unique random four-digit tracking code; staff give the displayed code to the customer. Only a hash of the code is stored. Previously issued long tracking IDs remain valid until staff reissue them. Staff can issue or reissue codes for existing computers from **Computers**; reissuing invalidates the previous code.

Sessions expire after 8 hours and use an HttpOnly, SameSite cookie. Local development stores sessions in SQLite; production stores them in PostgreSQL. Sign-in and initial setup requests are rate limited. Administrator account changes to passwords/PINs, roles, or activation revoke the affected account's active sessions.

## Repair ticket workflow

Tickets track a ticket number, student, faculty, registered computer asset, category, issue summary and details, items brought with the computer (each with a type and color), assigned staff member, current status, received/updated timestamps, and status history. New tickets cannot be unassigned. An administrator can assign a ticket to themselves or an active technician, but not another administrator; tickets created by technicians are automatically assigned to the creating technician. Administrators can update assignments from ticket details. Historical tickets that are unassigned remain unchanged until an administrator explicitly assigns them. Assignment names and phone numbers come from staff accounts; assigned staff cannot be demoted, deactivated, or deleted until their tickets are reassigned. Super Administrators can permanently delete a ticket; its status history and accessory records are deleted with it. Accessories are recorded per repair visit because they may differ between visits. Customer tracking displays the linked student’s name and faculty/department, the computer’s type/brand/color, and its latest linked repair status and assigned staff contact without exposing student ID or student phone number.

Staff can create a repair using an existing student and registered computer, or register the student, computer, faculty, and department directly inside the repair intake. The combined intake creates all selected records and the repair ticket in one database transaction, then links them in the other sections automatically. New-computer intakes also return the customer tracking ID. The API verifies the student/computer relationship and keeps database links plus name/faculty/device snapshots. Existing tickets are preserved and remain unlinked if they predate the student/computer registry.

Allowed status changes are:

- Received → In Progress
- In Progress → Completed or Unrepairable

Completed and Unrepairable are equal repair outcomes. Customer pickup is recorded separately and is available only after either outcome; it does not change the repair status or dashboard totals. Returned is not a repair status. The Repairs screen only offers valid next statuses and provides a separate customer-pickup action for finished tickets. Selecting a ticket number opens its details, pickup time, and repair-status history. Existing tickets previously marked Returned are migrated back to their recorded Completed or Unrepairable outcome while retaining the pickup time.

## Language and notifications

The **EN/SO** selector translates the sign-in and sign-up screens, customer tracking page, dashboard, navigation, repair and institution screens, forms, statuses, and system feedback into English or Somali. User-entered names and custom issue/history notes remain in the language in which they were entered. The notification bell opens a panel with the five most recently updated repair tickets; opening it refreshes the repair list, and selecting a ticket opens its details.

## Run locally

Install dependencies once:

    npm install

Start the API in one terminal:

    npm run dev:api

Start the frontend in a second terminal:

    npm run dev

Open the local URL printed by Vite. Vite proxies `/api` requests to the local API on port 3001.

## Build

    npm run build

Start the API and preview server in separate terminals:

    npm run start:api
    npm run preview

Run the workflow tests with:

    npm test

## Vercel deployment

Deploy the repository root as a Vercel project. `npm run build` creates the Vite frontend in `dist/`; `vercel.json` serves that output, applies frontend security headers, rewrites `/api/*` requests to the shared `api/index.js` function before the SPA fallback, and includes the PostgreSQL schema migration in the function bundle. The entry point restores the captured API path before passing the request to the existing Express app. It does not call `app.listen()` or duplicate API logic. The Vite development proxy remains pointed at the local API.

Configure these Vercel environment variables for each deployment environment:

- `DATABASE_URL`: Neon PostgreSQL connection URL. Prefer Neon’s pooled connection string for serverless workloads and follow its TLS requirements.
- `SESSION_SECRET`: stable, random secret of at least 32 characters; do not rotate casually or existing sessions will be invalidated.
- `APP_ORIGIN`: exact HTTPS origin used by the browser, without a path (for example, `https://repair.example.com`). The API rejects state-changing requests whose `Origin` does not match. Set the matching origin for Preview deployments if you use them.
- `NODE_ENV`: Vercel sets this automatically (`production` for production deployments); do not override it with a secret or commit it in a file.

The Vercel handler requires PostgreSQL and all three application variables above. It runs schema migrations once per warm function instance before serving requests; the migration runner’s PostgreSQL advisory lock serializes simultaneous cold starts. Each function instance uses a one-connection PostgreSQL pool, and the PostgreSQL session store has no persistent cleanup timer in the serverless runtime. Secure cookies, proxy trust, Helmet headers, role checks, and API rate limits remain enabled. Rate limits remain in-process and are not shared between separate Vercel instances.

In the Vercel project settings, use the repository root as the Root Directory. Connect the GitHub repository and add the environment variables, then run `npx vercel dev` locally and `npx vercel` for a Preview deployment. Verify `/api/health`, sign-in, and a role-restricted workflow before promoting it with `npx vercel --prod`. The Vercel migration runner adds staff phone numbers to existing PostgreSQL databases. Existing staff accounts must be updated with phone numbers before they can receive new repair assignments; existing unassigned repair tickets remain unchanged until explicitly assigned by an administrator. The Cloudflare Pages proxy has been removed. `render.yaml` is only for an optional Render deployment; Vercel does not use `RENDER_API_ORIGIN`.

### SQLite migration and rollback

Keep SQLite support for local Windows development. Set `DB_PATH` to the local database file when needed. For migration, first stop application writes and create a consistent online backup to a new path:

    $env:DB_PATH = 'C:\path\to\repair-center.sqlite'
    $env:SQLITE_BACKUP_PATH = 'C:\private-backups\repair-center-pre-migration.sqlite'
    npm run backup:sqlite

Set `SQLITE_IMPORT_PATH` to that backup and `DATABASE_URL` to a new, empty PostgreSQL target. The importer is read-only against SQLite and defaults to a dry run; it reports counts only, never record values. It preserves record IDs, password hashes, tracking-code hashes, repair history and accessories, and converts legacy `Returned` ticket states from their recorded outcome. It intentionally does not copy sessions, so users sign in again after cutover.

    $env:SQLITE_IMPORT_PATH = 'C:\private-backups\repair-center-pre-migration.sqlite'
    npm run import:sqlite
    npm run import:sqlite -- --apply

The target must be empty; the importer refuses to merge into a populated database. Review dry-run counts and resolve import errors before applying. Verify row counts, relationships, account access, tracking lookups and repair history against the source before cutover. Retain the SQLite backup read-only until PostgreSQL backups have been restored and verified. Do not dual-write during migration; freeze writes for the final snapshot/import.

Back up PostgreSQL using the provider's automated backups plus encrypted exports where available, and rehearse restoring to a separate database. The Render blueprint uses a free web-service plan, which can sleep and has cold starts; database durability depends on the separately selected PostgreSQL provider and its current plan. In-process rate limits reset on restarts and are not shared across multiple API instances. No uploaded-file storage is currently implemented.

PostgreSQL integration tests are available for a dedicated disposable test database. Set `TEST_DATABASE_URL` and `CAAWIYE_RUN_POSTGRES_TESTS=1` only for that isolated database, then run `npm test`. The test creates and drops a random schema; do not point it at production.

## Database behavior

For local development, repairs, users, status history, faculties, departments, students, computers, login activity and sessions remain in SQLite at `data/repair-center.sqlite`; set `DB_PATH` to use another file. A new database starts empty. Existing local databases retain their college-to-faculty and returned-ticket migrations, and startup removes only known, unlinked demonstration repair fixtures. A random session-signing secret is stored next to the local database unless `SESSION_SECRET` is provided. Keep both files private.

The Vercel API uses PostgreSQL and does not use the local SQLite database or `server/index.js` listener. `server/index.js` remains the Windows/local API entry point and the Render-compatible listener. Caawiye Room repairs are free; Reports track service activity rather than charges. Super Administrators can view Reports with optional repair-date filters, repair status totals, current student/computer/faculty/department and customer-account totals, and searchable top-ten rankings for faculties, departments, students, linked computers, technicians, and reported issues. Monthly trends are limited to the latest 12 months in the selected range. Backlog aging and the oldest open repair tickets show the current queue regardless of the selected date range. Admins can export a compact, labeled CSV or print a one-page report summary and save it as PDF. Tickets missing a student or computer link are counted separately because they cannot be reliably attributed in rankings. Reports and login monitoring are protected by admin-only API role checks. Login monitoring records sign-in attempts from this feature onward; it does not infer earlier login history. Detailed Activity Logs contain sensitive operational data and are restricted to Super Administrators. Granular permissions, repair notes, receipts, and the dedicated public tracking screen remain incomplete.
