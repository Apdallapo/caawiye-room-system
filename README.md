# Caawiye Room — SNU Computer Repair

A local web app for a university computer repair center. It includes a repair dashboard, persistent sample tickets, role-aware navigation, sign-in, and user setup.

## Accounts and access

The first visit prompts you to create the initial administrator; there is no built-in username or password. Staff passwords must be at least 12 characters. Customer accounts use a separate six-digit numeric PIN. Passwords and PINs are stored as salted scrypt hashes.

Super Administrators can create and manage up to two Super Administrator accounts, technicians, staff viewers, and customer tracking accounts from **Users**. They can edit account details and roles, reset passwords or customer PINs, activate/deactivate accounts, and permanently delete accounts. To prevent lockout, an administrator cannot disable, demote, or delete their own account, and at least one active Super Administrator must remain. Customers can also create their own read-only tracking accounts after initial system setup. Customer accounts cannot browse the dashboard, student registry, or repair queue; they can only look up a computer using its private tracking ID. Technicians can register a computer together with a new or existing student, create tickets, and advance repair statuses. The API enforces role restrictions as well as hiding unavailable sections in the UI.

Faculties and departments are created by administrators; none are hardcoded or seeded. Super Administrators can permanently delete faculties, departments, students, and computers when no linked records depend on them. The database blocks deletion when records are still linked and explains what must be removed first; repair tickets must be deleted before their computers or students. Student records include student ID, name, faculty, department, phone, and semester. Computer records include type, brand, color, and the linked student; similar computers may be entered separately because brand and color do not uniquely identify a device. Student and computer records can be searched, edited, and deleted when safe.

Registering a computer collects the student and computer details together. The server creates the student and computer in one transaction, or reuses the existing student when the submitted Student ID and all student details match. A conflicting duplicate Student ID is rejected without creating a partial record. Every newly registered computer receives a random tracking ID; staff give the displayed ID to the customer. Only a hash of the ID is stored. Staff can issue or reissue IDs for existing computers from **Computers**; reissuing invalidates the previous ID.

Sessions are stored in SQLite, expire after 8 hours, and use an HttpOnly, SameSite cookie. Sign-in and initial setup requests are rate limited. Administrator account changes to passwords/PINs, roles, or activation revoke the affected account's active sessions.

## Repair ticket workflow

Tickets track a ticket number, student, faculty, registered computer asset, category, issue summary and details, items brought with the computer (each with a type and color), assigned technician, current status, received/updated timestamps, and status history. Super Administrators can permanently delete a ticket; its status history and accessory records are deleted with it. Accessories are recorded per repair visit because they may differ between visits. Staff can assign a ticket to an active technician account; the selected technician is stored as a user relationship as well as a name snapshot. Customer tracking displays the linked student’s name and faculty/department, the computer’s type/brand/color, and its latest linked repair status without exposing student ID or phone number.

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

## Cloud deployment

The frontend remains a static Vite build (`npm run build`, output `dist/`). Deploy it to Cloudflare Pages with `npm ci` as the install command and `npm run build` as the build command. The Pages Function in `functions/api/` proxies `/api/*` to the Render service using the Pages environment variable `RENDER_API_ORIGIN` (the HTTPS origin only, without a path). The browser continues to call relative `/api` paths, so its session cookie remains same-origin. Deploy the root `public/_headers` file with the Pages output.

Deploy the API using `render.yaml`. Configure these Render environment variables without committing their values:

- `DATABASE_URL`: managed PostgreSQL connection URL.
- `SESSION_SECRET`: random secret with at least 32 characters; keep it stable between deploys.
- `APP_ORIGIN`: the canonical HTTPS origin users visit, with no path. If both a custom domain and the `pages.dev` hostname exist, redirect one to the other or update the allowed-origin implementation before using both.
- `NODE_ENV=production` and `TRUST_PROXY_HOPS=1` are set by the blueprint. Render supplies `PORT`.

PostgreSQL is required when `NODE_ENV=production`; the server refuses to fall back to SQLite. The PostgreSQL schema is created and upgraded by versioned migrations on startup. To run them manually, set `DATABASE_URL` in the environment and run `npm run migrate:pg`. Provider-specific TLS requirements must be satisfied by the managed database connection URL.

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

For local development, repairs, users, status history, faculties, departments, students, computers and sessions remain in SQLite at `data/repair-center.sqlite`; set `DB_PATH` to use another file. A new database starts empty. Existing local databases retain their college-to-faculty and returned-ticket migrations, and startup removes only known, unlinked demonstration repair fixtures. A random session-signing secret is stored next to the local database unless `SESSION_SECRET` is provided. Keep both files private.

The deployed backend listens on the host-provided port and public interface; it is intended to receive browser API requests only through the same-origin Pages proxy. Production requires PostgreSQL, `SESSION_SECRET`, and `APP_ORIGIN`. Reports, activity logs, granular permissions, repair notes, receipts, and the dedicated public tracking screen remain incomplete.
