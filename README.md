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

Repair tickets, users, status history, faculties, departments, students, computers, and sessions are stored in SQLite at `data/repair-center.sqlite`; set `DB_PATH` to use another file. A new database starts empty. Existing databases are migrated from college records to faculties on startup without deleting the records or changing their IDs. Startup removes only known, unlinked demonstration repair fixtures; other existing records and repair history are preserved. Dashboard status counts, recent repairs, student/computer totals, and its latest four computer records are queried from SQLite. A random session-signing secret is stored next to the database unless `SESSION_SECRET` is provided. Keep both files private. The API binds to localhost; it is not configured for public deployment. Reports, activity logs, granular permissions, repair notes, receipts, backups, and the dedicated public tracking screen remain incomplete.
