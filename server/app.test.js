import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { createApp } from "./app.js";
import { createRepairRepository } from "./repairRepository.js";
import { initialRepairs } from "../src/repairFixtures.js";

async function startTestServer(t, {
  seedRepairs = true,
  secureCookies = false,
  allowedOrigin,
  trustProxy = false,
  returnContext = false
} = {}) {
  const database = new Database(":memory:");
  createRepairRepository(database, seedRepairs ? initialRepairs : []);
  const app = createApp(database, {
    sessionSecret: "test-session-secret-long-enough-123456789",
    secureCookies,
    allowedOrigin,
    trustProxy
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  t.after(() => new Promise(resolve => {
    server.close(() => {
      database.close();
      resolve();
    });
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  return returnContext ? { base, database } : base;
}

function request(base, path, { method = "GET", cookie, body, origin, forwardedProto, forwardedFor } = {}) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  if (forwardedProto) headers["x-forwarded-proto"] = forwardedProto;
  if (forwardedFor) headers["x-forwarded-for"] = forwardedFor;
  return fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

test("login monitoring records results and protects activity and active session data", async t => {
  const { base, database } = await startTestServer(t, {
    seedRepairs: false,
    trustProxy: 1,
    returnContext: true
  });
  const setup = await request(base, "/auth/setup", {
    method: "POST",
    body: {
      name: "Monitoring Admin",
      email: "monitoring-admin@example.test",
      phone: "+252 61 555 0001",
      password: "monitoring-admin-password-123"
    }
  });
  const adminCookie = sessionCookie(setup);
  const admin = (await setup.json()).user;
  for (const [name, email, role] of [
    ["Monitoring Technician", "monitoring-tech@example.test", "technician"],
    ["Monitoring Viewer", "monitoring-viewer@example.test", "viewer"]
  ]) {
    await request(base, "/users", {
      method: "POST",
      cookie: adminCookie,
      body: {
        name,
        email,
        phone: role === "technician" ? "+252 61 555 0101" : "",
        password: "monitoring-user-password-123",
        role
      }
    });
  }

  const failed = await request(base, "/auth/login", {
    method: "POST",
    body: { email: "monitoring-admin@example.test", password: "incorrect-password-123" },
    forwardedFor: "203.0.113.45"
  });
  assert.equal(failed.status, 401);

  const successful = await request(base, "/auth/login", {
    method: "POST",
    body: { email: "monitoring-admin@example.test", password: "monitoring-admin-password-123" },
    forwardedFor: "203.0.113.45"
  });
  assert.equal(successful.status, 200);
  const loginCookie = sessionCookie(successful);
  const current = await request(base, "/login-monitoring", { cookie: loginCookie });
  assert.equal(current.status, 200);
  const overview = await current.json();
  const adminCounts = overview.statistics.loginCountsByUser.find(account => account.id === admin.id);
  assert.equal(overview.statistics.totalRegisteredUsers, 3);
  assert.equal(overview.statistics.totalSuccessfulLoginAttempts, 1);
  assert.equal(overview.statistics.failedLoginAttempts, 1);
  assert.equal(adminCounts.successfulLoginCount, 1);
  assert.equal(adminCounts.failedLoginCount, 1);
  assert.equal(adminCounts.phone, "+252 61 555 0001");
  assert.ok(adminCounts.lastLoginAt);
  const successfulEntry = overview.history.find(entry => entry.result === "successful");
  assert.equal(successfulEntry.userId, admin.id);
  assert.equal(successfulEntry.userName, "Monitoring Admin");
  assert.equal(successfulEntry.role, "admin");
  assert.equal(successfulEntry.phone, "+252 61 555 0001");
  assert.equal(successfulEntry.ipAddress, "203.0.113.45");
  assert.equal(overview.statistics.dailySuccessfulLogins, 1);
  assert.ok(overview.activeSessions.some(active => active.userId === admin.id
    && active.loginAt === successfulEntry.loginAt
    && active.lastActivityAt
    && active.status === "Active"));
  const responseText = JSON.stringify(overview);
  assert.doesNotMatch(responseText, /password_hash|scrypt\$|loginActivityId|sid=/i);

  const signedOut = await request(base, "/auth/logout", { method: "POST", cookie: loginCookie });
  assert.equal(signedOut.status, 200);
  const afterLogout = await request(base, "/activity-logs", { cookie: adminCookie }).then(response => response.json());
  const loggedOutEntry = afterLogout.history.find(entry => entry.id === successfulEntry.id);
  assert.ok(loggedOutEntry.logoutAt);
  assert.ok(loggedOutEntry.sessionDurationMs >= 0);

  const secondLogin = await request(base, "/auth/login", {
    method: "POST",
    body: { email: "monitoring-admin@example.test", password: "monitoring-admin-password-123" }
  });
  assert.equal(secondLogin.status, 200);
  const secondLoginCookie = sessionCookie(secondLogin);
  const storedSession = database.prepare("SELECT sid, data FROM sessions").all()
    .map(row => ({ ...row, data: JSON.parse(row.data) }))
    .find(row => row.data.loginActivityId && row.data.userId === admin.id);
  assert.ok(storedSession);
  database.prepare("UPDATE sessions SET expires_at = ? WHERE sid = ?").run(Date.now() - 1000, storedSession.sid);
  const afterExpiration = await request(base, "/login-monitoring", { cookie: adminCookie }).then(response => response.json());
  assert.ok(!afterExpiration.activeSessions.some(active => active.loginAt === storedSession.data.loginAt));
  assert.equal((await request(base, "/auth/session", { cookie: secondLoginCookie })
    .then(response => response.json())).authenticated, false);

  for (const [email, role] of [
    ["monitoring-tech@example.test", "technician"],
    ["monitoring-viewer@example.test", "viewer"]
  ]) {
    const loginResponse = await request(base, "/auth/login", {
      method: "POST",
      body: { email, password: "monitoring-user-password-123" }
    });
    const userCookie = sessionCookie(loginResponse);
    assert.equal((await request(base, "/login-monitoring", { cookie: userCookie })).status, 403, role);
    assert.equal((await request(base, "/activity-logs", { cookie: userCookie })).status, 403, role);
  }
  assert.equal((await request(base, "/login-monitoring")).status, 401);
});

test("production security headers, secure cookies, and same-origin mutation checks", async t => {
  const allowedOrigin = "https://repair.example.test";
  const base = await startTestServer(t, {
    secureCookies: true,
    allowedOrigin,
    trustProxy: 1
  });
  const health = await request(base, "/health");
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
  assert.equal(health.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.match(health.headers.get("content-security-policy"), /default-src 'self'/);
  assert.ok(health.headers.get("strict-transport-security"));

  const setupInput = {
    name: "System Admin",
    email: "admin@example.test",
    phone: "+252 61 555 0001",
    password: "system-admin-password-123"
  };
  assert.equal((await request(base, "/auth/setup", {
    method: "POST",
    body: setupInput
  })).status, 403);
  assert.equal((await request(base, "/auth/setup", {
    method: "POST",
    origin: "https://attacker.example.test",
    body: setupInput
  })).status, 403);

  const setup = await request(base, "/auth/setup", {
    method: "POST",
    origin: allowedOrigin,
    forwardedProto: "https",
    body: setupInput
  });
  assert.equal(setup.status, 201);
  assert.match(setup.headers.get("set-cookie"), /Secure/i);
  const cookie = sessionCookie(setup);
  assert.equal((await request(base, "/faculties", {
    method: "POST",
    cookie,
    origin: "https://attacker.example.test",
    body: { name: "Rejected Faculty" }
  })).status, 403);
  assert.equal((await request(base, "/faculties", {
    cookie,
    origin: allowedOrigin
  }).then(response => response.json())).length, 0);
});

function sessionCookie(response) {
  const cookie = response.headers.getSetCookie().find(value => value.startsWith("caawiye.sid="));
  assert.ok(cookie, "expected a session cookie");
  return cookie.split(";", 1)[0];
}

test("repairs always use an allowed staff assignee and customers see assigned contact details", async t => {
  const base = await startTestServer(t, { seedRepairs: false });
  const setup = await request(base, "/auth/setup", {
    method: "POST",
    body: {
      name: "System Admin",
      email: "admin@example.test",
      phone: "+252 61 555 0001",
      password: "system-admin-password-123"
    }
  });
  const adminCookie = sessionCookie(setup);
  const admin = (await setup.json()).user;
  const secondAdminResponse = await request(base, "/users", {
    method: "POST",
    cookie: adminCookie,
    body: {
      name: "Other Admin",
      email: "other-admin@example.test",
      phone: "+252 61 555 0002",
      password: "other-admin-password-123",
      role: "admin"
    }
  });
  const secondAdmin = await secondAdminResponse.json();
  const technicianResponse = await request(base, "/users", {
    method: "POST",
    cookie: adminCookie,
    body: {
      name: "Repair Technician",
      email: "tech@example.test",
      phone: "+252 61 555 0101",
      password: "technician-password-123",
      role: "technician"
    }
  });
  const technician = await technicianResponse.json();
  const assignees = await request(base, "/repair-assignees", { cookie: adminCookie }).then(response => response.json());
  assert.deepEqual(assignees.map(({ id, role }) => [id, role]).sort((left, right) => left[0] - right[0]), [
    [admin.id, "admin"],
    [technician.id, "technician"]
  ]);

  const faculty = await request(base, "/faculties", {
    method: "POST", cookie: adminCookie, body: { name: "Assignment Faculty" }
  }).then(response => response.json());
  const department = await request(base, "/departments", {
    method: "POST", cookie: adminCookie,
    body: { facultyId: faculty.id, name: "Assignment Department" }
  }).then(response => response.json());
  const student = await request(base, "/students", {
    method: "POST", cookie: adminCookie,
    body: {
      studentId: "ASSIGN-001",
      fullName: "Assignment Student",
      facultyId: faculty.id,
      departmentId: department.id,
      phone: "+252 61 555 2001",
      semester: "Semester 1"
    }
  }).then(response => response.json());
  const computer = await request(base, "/computers", {
    method: "POST", cookie: adminCookie,
    body: { studentId: student.id, computerType: "Laptop", brand: "Dell", color: "Black" }
  }).then(response => response.json());
  const tracking = await request(base, `/computers/${computer.id}/tracking-id`, {
    method: "POST", cookie: adminCookie
  }).then(response => response.json());

  const adminRepairResponse = await request(base, "/repairs", {
    method: "POST", cookie: adminCookie,
    body: {
      studentRecordId: student.id,
      computerRecordId: computer.id,
      category: "Hardware",
      issue: "Admin assignment",
      description: "Defaults to the creating administrator."
    }
  });
  const adminRepair = await adminRepairResponse.json();
  assert.equal(adminRepair.technicianUserId, admin.id);
  assert.equal(adminRepair.technician, "System Admin");
  const repairAssignedToOtherAdmin = await request(base, "/repairs", {
    method: "POST", cookie: adminCookie,
    body: {
      studentRecordId: student.id,
      computerRecordId: computer.id,
      category: "Hardware",
      issue: "Other admin assignment",
      description: "An administrator cannot assign to another administrator.",
      technicianUserId: secondAdmin.id
    }
  });
  assert.equal(repairAssignedToOtherAdmin.status, 400);

  const reassignedResponse = await request(base, `/repairs/${adminRepair.ticket}/assignee`, {
    method: "PATCH", cookie: adminCookie,
    body: { technicianUserId: technician.id }
  });
  const reassigned = await reassignedResponse.json();
  assert.equal(reassignedResponse.status, 200);
  assert.equal(reassigned.technicianUserId, technician.id);
  assert.equal(reassigned.technicianPhone, "+252 61 555 0101");
  assert.equal((await request(base, `/repairs/${adminRepair.ticket}/assignee`, {
    method: "PATCH", cookie: adminCookie,
    body: { technicianUserId: secondAdmin.id }
  })).status, 400);

  const technicianLogin = await request(base, "/auth/login", {
    method: "POST", body: { email: technician.email, password: "technician-password-123" }
  });
  const technicianCookie = sessionCookie(technicianLogin);
  const technicianRepairResponse = await request(base, "/repairs", {
    method: "POST", cookie: technicianCookie,
    body: {
      studentRecordId: student.id,
      computerRecordId: computer.id,
      category: "Software",
      issue: "Technician assignment",
      description: "A technician cannot choose another assignee.",
      technicianUserId: secondAdmin.id
    }
  });
  const technicianRepair = await technicianRepairResponse.json();
  assert.equal(technicianRepairResponse.status, 201);
  assert.equal(technicianRepair.technicianUserId, technician.id);
  assert.equal(technicianRepair.technician, "Repair Technician");
  assert.equal((await request(base, `/repairs/${technicianRepair.ticket}/assignee`, {
    method: "PATCH", cookie: technicianCookie,
    body: { technicianUserId: admin.id }
  })).status, 403);

  const customerSignup = await request(base, "/customer-auth/signup", {
    method: "POST", body: { username: "assignment-customer", password: "1234" }
  });
  const customerView = await request(base, "/customer/tracking", {
    method: "POST", cookie: sessionCookie(customerSignup), body: { code: tracking.trackingCode }
  }).then(response => response.json());
  assert.equal(customerView.repair.technician, "Repair Technician");
  assert.equal(customerView.repair.technicianPhone, "+252 61 555 0101");
});

test("API requires sign-in, enforces roles, and invalidates logged-out sessions", async t => {
  const base = await startTestServer(t);

  assert.equal((await request(base, "/repairs")).status, 401);
  const sessionState = await request(base, "/auth/session").then(response => response.json());
  assert.equal(sessionState.setupRequired, true);
  assert.equal((await request(base, "/customer-auth/signup", {
    method: "POST",
    body: { username: "customer", password: "1234" }
  })).status, 409);

  const setupResponse = await request(base, "/auth/setup", {
    method: "POST",
    body: { name: "System Admin", email: "admin@example.test", phone: "+252 61 555 0001", password: "system-admin-password-123" }
  });
  assert.equal(setupResponse.status, 201);
  const adminCookie = sessionCookie(setupResponse);
  const setCookieHeader = setupResponse.headers.getSetCookie().find(value => value.startsWith("caawiye.sid="));
  assert.match(setCookieHeader, /HttpOnly/i);
  assert.match(setCookieHeader, /SameSite=Lax/i);
  assert.equal((await request(base, "/users", { cookie: adminCookie }).then(response => response.json())).length, 1);
  assert.equal((await request(base, "/auth/setup", {
    method: "POST",
    body: { name: "Second Admin", email: "second@example.test", phone: "+252 61 555 0002", password: "second-admin-password-123" }
  })).status, 409);

  const secondAdminResponse = await request(base, "/users", {
    method: "POST",
    cookie: adminCookie,
    body: { name: "Second Super Admin", email: "second@example.test", phone: "+252 61 555 0002", password: "second-admin-password-123", role: "admin" }
  });
  assert.equal(secondAdminResponse.status, 201);
  const secondAdminLogin = await request(base, "/auth/login", {
    method: "POST",
    body: { email: "second@example.test", password: "second-admin-password-123" }
  });
  const secondAdminCookie = sessionCookie(secondAdminLogin);
  assert.equal((await request(base, "/users", { cookie: secondAdminCookie }).then(response => response.json())).length, 2);
  assert.equal((await request(base, "/users", {
    method: "POST",
    cookie: secondAdminCookie,
    body: { name: "Third Admin", email: "third@example.test", phone: "+252 61 555 0003", password: "third-admin-password-123", role: "admin" }
  })).status, 409);

  const technicianResponse = await request(base, "/users", {
    method: "POST",
    cookie: adminCookie,
    body: { name: "Repair Technician", email: "tech@example.test", phone: "+252 61 555 0101", password: "technician-password-123", role: "technician" }
  });
  assert.equal(technicianResponse.status, 201);
  const technicianLogin = await request(base, "/auth/login", {
    method: "POST",
    body: { email: "TECH@example.test", password: "technician-password-123" }
  });
  assert.equal(technicianLogin.status, 200);
  const technicianCookie = sessionCookie(technicianLogin);
  assert.equal((await request(base, "/repairs", { cookie: technicianCookie }).then(response => response.json())).length, 7);
  assert.equal((await request(base, "/repairs/CR-2026-0045/status", {
    method: "PATCH",
    cookie: technicianCookie,
    body: { status: "In Progress" }
  })).status, 200);
  assert.equal((await request(base, "/repairs/CR-2026-0045/pickup", {
    method: "POST",
    cookie: technicianCookie
  })).status, 409);
  const completedPickup = await request(base, "/repairs/CR-2026-0046/pickup", {
    method: "POST",
    cookie: technicianCookie
  });
  assert.equal(completedPickup.status, 200);
  const completedRepair = await completedPickup.json();
  assert.equal(completedRepair.status, "Completed");
  assert.ok(completedRepair.returnedAt);
  assert.equal(completedRepair.statusHistory.some(entry => entry.status === "Returned"), false);
  assert.equal((await request(base, "/repairs/CR-2026-0046/pickup", {
    method: "POST",
    cookie: technicianCookie
  })).status, 409);
  const unrepairablePickup = await request(base, "/repairs/CR-2026-0042/pickup", {
    method: "POST",
    cookie: technicianCookie
  });
  assert.equal(unrepairablePickup.status, 200);
  assert.equal((await unrepairablePickup.json()).status, "Unrepairable");
  const dashboardRepairs = await request(base, "/dashboard", { cookie: technicianCookie }).then(response => response.json());
  assert.equal(dashboardRepairs.repairs.completed, 3);
  assert.equal(dashboardRepairs.repairs.unrepairable, 1);
  assert.equal("returned" in dashboardRepairs.repairs, false);

  const viewerResponse = await request(base, "/users", {
    method: "POST",
    cookie: adminCookie,
    body: { name: "Read Only", email: "viewer@example.test", password: "viewer-password-1234", role: "viewer" }
  });
  assert.equal(viewerResponse.status, 201);
  const viewerLogin = await request(base, "/auth/login", {
    method: "POST",
    body: { email: "viewer@example.test", password: "viewer-password-1234" }
  });
  const viewerCookie = sessionCookie(viewerLogin);
  assert.equal((await request(base, "/repairs", { cookie: viewerCookie })).status, 200);
  assert.equal((await request(base, "/users", { cookie: viewerCookie })).status, 403);
  assert.equal((await request(base, "/technicians", { cookie: viewerCookie })).status, 403);
  assert.equal((await request(base, "/faculties/1", { method: "DELETE", cookie: viewerCookie })).status, 403);
  assert.equal((await request(base, "/users/1", { method: "DELETE", cookie: viewerCookie })).status, 403);
  assert.equal((await request(base, "/computer-registrations", {
    method: "POST", cookie: viewerCookie, body: {}
  })).status, 403);
  assert.equal((await request(base, "/repairs/CR-2026-0046/status", {
    method: "PATCH",
    cookie: viewerCookie,
    body: { status: "Returned" }
  })).status, 403);
  assert.equal((await request(base, "/repairs/CR-2026-0046/pickup", {
    method: "POST",
    cookie: viewerCookie
  })).status, 403);

  assert.equal((await request(base, "/auth/logout", { method: "POST", cookie: viewerCookie })).status, 200);
  assert.equal((await request(base, "/repairs", { cookie: viewerCookie })).status, 401);
});

test("Super Admins can permanently delete records after linked records are handled", async t => {
  const base = await startTestServer(t, { seedRepairs: false });
  const setup = await request(base, "/auth/setup", {
    method: "POST",
    body: { name: "System Admin", email: "admin@example.test", phone: "+252 61 555 0001", password: "system-admin-password-123" }
  });
  const adminCookie = sessionCookie(setup);
  const faculty = await request(base, "/faculties", {
    method: "POST", cookie: adminCookie, body: { name: "Delete Test Faculty" }
  }).then(response => response.json());
  const department = await request(base, "/departments", {
    method: "POST", cookie: adminCookie,
    body: { facultyId: faculty.id, name: "Delete Test Department" }
  }).then(response => response.json());
  const student = await request(base, "/students", {
    method: "POST",
    cookie: adminCookie,
    body: {
      studentId: "DELETE-TEST-1",
      fullName: "Delete Test Student",
      facultyId: faculty.id,
      departmentId: department.id,
      phone: "+252 61 555 0001",
      semester: "Semester 1"
    }
  }).then(response => response.json());
  const computer = await request(base, "/computers", {
    method: "POST",
    cookie: adminCookie,
    body: { studentId: student.id, computerType: "Laptop", brand: "Dell", color: "Black" }
  }).then(response => response.json());
  const repairResponse = await request(base, "/repairs", {
    method: "POST",
    cookie: adminCookie,
    body: {
      studentRecordId: student.id,
      computerRecordId: computer.id,
      category: "Hardware",
      issue: "Delete test issue",
      description: "Used to verify safe record deletion.",
      accessories: [{ type: "Charger", color: "Black" }]
    }
  });
  assert.equal(repairResponse.status, 201);
  const repair = await repairResponse.json();

  assert.equal((await request(base, `/faculties/${faculty.id}`, { method: "DELETE", cookie: adminCookie })).status, 409);
  assert.equal((await request(base, `/departments/${department.id}`, { method: "DELETE", cookie: adminCookie })).status, 409);
  assert.equal((await request(base, `/students/${student.id}`, { method: "DELETE", cookie: adminCookie })).status, 409);
  assert.equal((await request(base, `/computers/${computer.id}`, { method: "DELETE", cookie: adminCookie })).status, 409);
  assert.deepEqual(await request(base, `/repairs/${repair.ticket}`, {
    method: "DELETE", cookie: adminCookie
  }).then(response => response.json()), { deleted: true, ticket: repair.ticket });
  assert.equal((await request(base, "/repairs", { cookie: adminCookie }).then(response => response.json())).length, 0);

  assert.equal((await request(base, `/computers/${computer.id}`, { method: "DELETE", cookie: adminCookie })).status, 200);
  assert.equal((await request(base, `/students/${student.id}`, { method: "DELETE", cookie: adminCookie })).status, 200);
  assert.equal((await request(base, `/departments/${department.id}`, { method: "DELETE", cookie: adminCookie })).status, 200);
  assert.equal((await request(base, `/faculties/${faculty.id}`, { method: "DELETE", cookie: adminCookie })).status, 200);
  assert.equal((await request(base, "/students", { cookie: adminCookie }).then(response => response.json())).length, 0);
  assert.equal((await request(base, "/computers", { cookie: adminCookie }).then(response => response.json())).length, 0);
  assert.equal((await request(base, "/faculties", { cookie: adminCookie }).then(response => response.json())).length, 0);
});

test("Super Admins manage staff and customer accounts with lockout protection", async t => {
  const base = await startTestServer(t, { seedRepairs: false });
  const setup = await request(base, "/auth/setup", {
    method: "POST",
    body: { name: "System Admin", email: "admin@example.test", phone: "+252 61 555 0001", password: "system-admin-password-123" }
  });
  const adminCookie = sessionCookie(setup);
  const admin = (await setup.json()).user;
  const staffResponse = await request(base, "/users", {
    method: "POST",
    cookie: adminCookie,
    body: { name: "Repair Technician", email: "tech@example.test", phone: "+252 61 555 0101", password: "technician-password-123", role: "technician" }
  });
  const staff = await staffResponse.json();
  const staffLogin = await request(base, "/auth/login", {
    method: "POST",
    body: { email: staff.email, password: "technician-password-123" }
  });
  const staffCookie = sessionCookie(staffLogin);
  const updatedStaff = await request(base, `/users/${staff.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: {
      name: "Updated Viewer",
      email: "updated-viewer@example.test",
      role: "viewer",
      active: false,
      password: "updated-viewer-password"
    }
  });
  assert.equal(updatedStaff.status, 200);
  assert.equal((await request(base, "/auth/session", { cookie: staffCookie }).then(response => response.json())).authenticated, false);
  assert.equal((await request(base, `/users/${staff.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { name: "Updated Viewer", email: "updated-viewer@example.test", role: "viewer", active: true }
  })).status, 200);
  assert.equal((await request(base, "/auth/session", { cookie: staffCookie }).then(response => response.json())).authenticated, false);
  const updatedStaffLogin = await request(base, "/auth/login", {
    method: "POST",
    body: { email: "updated-viewer@example.test", password: "updated-viewer-password" }
  });
  assert.equal(updatedStaffLogin.status, 200);

  const faculty = await request(base, "/faculties", {
    method: "POST", cookie: adminCookie, body: { name: "Customer Faculty" }
  }).then(response => response.json());
  const department = await request(base, "/departments", {
    method: "POST", cookie: adminCookie, body: { facultyId: faculty.id, name: "Customer Department" }
  }).then(response => response.json());
  const student = await request(base, "/students", {
    method: "POST", cookie: adminCookie,
    body: {
      studentId: "CUSTOMER-STUDENT",
      fullName: "Customer Student",
      facultyId: faculty.id,
      departmentId: department.id,
      phone: "555-0199",
      semester: "Semester 1"
    }
  }).then(response => response.json());
  const customerResponse = await request(base, "/customer-accounts", {
    method: "POST",
    cookie: adminCookie,
    body: {
      username: "customer-account",
      studentRecordId: student.id,
      password: "1234"
    }
  });
  assert.equal(customerResponse.status, 201);
  const customer = await customerResponse.json();
  assert.equal(customer.accountType, "customer");
  assert.equal(customer.name, customer.username);
  assert.equal(customer.studentRecordId, student.id);
  const customerLogin = await request(base, "/auth/login", {
    method: "POST",
    body: { username: customer.username, password: "1234" }
  });
  const customerCookie = sessionCookie(customerLogin);
  const updatedCustomer = await request(base, `/customer-accounts/${customer.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { name: customer.name, username: customer.username, active: false, password: "4321" }
  });
  assert.equal(updatedCustomer.status, 200);
  assert.equal((await updatedCustomer.json()).studentRecordId, student.id);
  assert.equal((await request(base, "/auth/session", { cookie: customerCookie }).then(response => response.json())).authenticated, false);
  assert.equal((await request(base, `/customer-accounts/${customer.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { name: customer.name, username: customer.username, active: true }
  })).status, 200);
  const customerRelogin = await request(base, "/auth/login", {
    method: "POST",
    body: { username: customer.username, password: "4321" }
  });
  assert.equal(customerRelogin.status, 200);

  const secondAdmin = await request(base, "/users", {
    method: "POST",
    cookie: adminCookie,
    body: { name: "Second Admin", email: "admin2@example.test", phone: "+252 61 555 0002", password: "another-admin-password", role: "admin" }
  }).then(response => response.json());
  assert.equal((await request(base, `/users/${secondAdmin.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { name: secondAdmin.name, email: secondAdmin.email, role: "viewer", active: true }
  })).status, 200);
  assert.equal((await request(base, `/users/${admin.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { name: admin.name, email: admin.email, role: "viewer", active: true }
  })).status, 409);
  assert.equal((await request(base, `/users/${admin.id}`, { method: "DELETE", cookie: adminCookie })).status, 409);

  const accounts = await request(base, "/users", { cookie: adminCookie }).then(response => response.json());
  assert.ok(accounts.some(account => account.id === customer.id && account.accountType === "customer"));
  assert.deepEqual(await request(base, `/customer-accounts/${customer.id}`, {
    method: "DELETE", cookie: adminCookie
  }).then(response => response.json()), { deleted: true, id: customer.id });
  assert.deepEqual(await request(base, `/users/${staff.id}`, {
    method: "DELETE", cookie: adminCookie
  }).then(response => response.json()), { deleted: true, id: staff.id });
  assert.equal((await request(base, "/users", { cookie: adminCookie }).then(response => response.json()))
    .some(account => (account.accountType === "staff" && account.id === staff.id)
      || (account.accountType === "customer" && account.id === customer.id)), false);
});

test("sign-in attempts are rate limited", async t => {
  const base = await startTestServer(t);
  for (let attempt = 0; attempt < 20; attempt++) {
    const response = await request(base, "/auth/login", {
      method: "POST",
      body: { email: "missing@example.test", password: "wrong-password-123" }
    });
    assert.equal(response.status, 401);
  }
  const limited = await request(base, "/auth/login", {
    method: "POST",
    body: { email: "missing@example.test", password: "wrong-password-123" }
  });
  assert.equal(limited.status, 429);
});

test("successful sign-in and sign-out cycles do not trigger the sign-in rate limit", async t => {
  const base = await startTestServer(t);
  const setup = await request(base, "/auth/setup", {
    method: "POST",
    body: { name: "System Admin", email: "admin@example.test", phone: "+252 61 555 0001", password: "system-admin-password-123" }
  });
  assert.equal(setup.status, 201);

  for (let attempt = 0; attempt < 25; attempt++) {
    const login = await request(base, "/auth/login", {
      method: "POST",
      body: { email: "admin@example.test", password: "system-admin-password-123" }
    });
    assert.equal(login.status, 200);

    const logout = await request(base, "/auth/logout", {
      method: "POST",
      cookie: sessionCookie(login)
    });
    assert.equal(logout.status, 200);
  }
});

test("computer registration creates linked students and dashboard totals match four records", async t => {
  const base = await startTestServer(t, { seedRepairs: false });
  const setup = await request(base, "/auth/setup", {
    method: "POST",
    body: { name: "System Admin", email: "admin@example.test", phone: "+252 61 555 0001", password: "system-admin-password-123" }
  });
  const adminCookie = sessionCookie(setup);

  const faculty = await request(base, "/faculties", {
    method: "POST", cookie: adminCookie, body: { name: "Example Faculty" }
  }).then(response => response.json());
  const department = await request(base, "/departments", {
    method: "POST", cookie: adminCookie,
    body: { facultyId: faculty.id, name: "Example Department" }
  }).then(response => response.json());
  const registrations = [];

  for (let index = 0; index < 4; index++) {
    const studentNumber = index < 2 ? 1 : 2;
    const registration = await request(base, "/computer-registrations", {
      method: "POST",
      cookie: adminCookie,
      body: {
        student: {
          studentId: `EXAMPLE-${studentNumber}`,
          fullName: `Example Student ${studentNumber}`,
          facultyId: faculty.id,
          departmentId: department.id,
          phone: `+252 61 555 000${studentNumber}`,
          semester: "Semester 1"
        },
        computer: {
          computerType: index % 2 === 0 ? "Laptop" : "Desktop",
          brand: index % 2 === 0 ? "Dell" : "HP",
          color: index % 2 === 0 ? "Black" : "Silver"
        }
      }
    });
    assert.equal(registration.status, 201);
    registrations.push(await registration.json());
  }

  assert.equal(registrations[0].createdStudent, true);
  assert.equal(registrations[1].createdStudent, false);
  assert.equal(registrations[2].createdStudent, true);
  assert.equal(registrations[3].createdStudent, false);
  assert.equal(registrations[0].student.id, registrations[1].student.id);
  const trackingCodes = registrations.map(registration => registration.computer.trackingCode);
  assert.equal(new Set(trackingCodes).size, 4);
  assert.match(trackingCodes[0], /^\d{4}$/);

  const conflictingStudent = await request(base, "/computer-registrations", {
    method: "POST",
    cookie: adminCookie,
    body: {
      student: {
        studentId: "EXAMPLE-1",
        fullName: "Example Student 1",
        facultyId: faculty.id,
        departmentId: department.id,
        phone: "+252 61 555 9999",
        semester: "Semester 1"
      },
      computer: { computerType: "Laptop", brand: "Dell", color: "Red" }
    }
  });
  assert.equal(conflictingStudent.status, 409);

  const invalidRegistration = await request(base, "/computer-registrations", {
    method: "POST",
    cookie: adminCookie,
    body: {
      student: {
        studentId: "EXAMPLE-3",
        fullName: "Example Student 3",
        facultyId: faculty.id,
        departmentId: department.id,
        phone: "+252 61 555 0003",
        semester: "Semester 1"
      },
      computer: { computerType: "Laptop", brand: "Dell", color: " " }
    }
  });
  assert.equal(invalidRegistration.status, 400);

  const summary = await request(base, "/dashboard", { cookie: adminCookie }).then(response => response.json());
  assert.deepEqual(summary.repairs, {
    total: 0, received: 0, progress: 0, completed: 0, unrepairable: 0
  });
  assert.equal(summary.students, 2);
  assert.equal(summary.computers, 4);
  assert.equal(summary.faculties, 1);
  assert.equal(summary.departments, 1);
  assert.deepEqual(summary.recentRepairs, []);
  assert.equal(summary.recentComputers.length, 4);
  assert.equal(summary.recentComputers.find(row => row.id === registrations[0].computer.id).studentName, "Example Student 1");

  const repairResponse = await request(base, "/repairs", {
    method: "POST", cookie: adminCookie,
    body: {
      studentRecordId: registrations[0].student.id,
      computerRecordId: registrations[0].computer.id,
      category: "Hardware",
      issue: "Example issue",
      description: "Test-only example repair."
    }
  });
  assert.equal(repairResponse.status, 201);
  const savedRepair = await repairResponse.json();
  assert.equal(savedRepair.studentRecordId, registrations[0].student.id);
  assert.equal(savedRepair.computerRecordId, registrations[0].computer.id);
  const refreshed = await request(base, "/dashboard", { cookie: adminCookie }).then(response => response.json());
  assert.equal(refreshed.repairs.total, 1);
  assert.equal(refreshed.recentRepairs[0].ticket, savedRepair.ticket);

  const computerList = await request(base, "/computers", { cookie: adminCookie }).then(response => response.json());
  assert.equal("trackingCode" in computerList[0], false);
  assert.equal("trackingCodeHash" in computerList[0], false);
  assert.equal((await request(base, "/customer/tracking", {
    method: "POST", cookie: adminCookie, body: { code: trackingCodes[0] }
  })).status, 403);

  assert.equal((await request(base, "/customer-auth/signup", {
    method: "POST",
    body: { username: "invalid", password: "short" }
  })).status, 400);
  const customerSignup = await request(base, "/customer-auth/signup", {
    method: "POST",
    body: {
      username: "example-customer",
      password: "1234",
      studentRecordId: registrations[0].student.id
    }
  });
  assert.equal(customerSignup.status, 201);
  const customer = await customerSignup.json();
  assert.equal(customer.user.role, "customer");
  assert.equal(customer.user.studentRecordId, null);
  const customerCookie = sessionCookie(customerSignup);
  const customerLogin = await request(base, "/auth/login", {
    method: "POST",
    body: { username: "example-customer", password: "1234" }
  });
  assert.equal(customerLogin.status, 200);
  assert.equal((await request(base, "/dashboard", { cookie: customerCookie })).status, 403);
  assert.equal((await request(base, "/repairs", { cookie: customerCookie })).status, 403);

  const trackingResponse = await request(base, "/customer/tracking", {
    method: "POST",
    cookie: customerCookie,
    body: { code: trackingCodes[0].toLowerCase().replace(/-/g, "") }
  });
  assert.equal(trackingResponse.status, 200);
  const customerView = await trackingResponse.json();
  assert.equal(customerView.student.fullName, "Example Student 1");
  assert.equal(customerView.student.faculty, "Example Faculty");
  assert.equal(customerView.computer.computerType, "Laptop");
  assert.equal(customerView.repair.ticket, savedRepair.ticket);
  assert.equal(customerView.repair.status, "Received");
  assert.equal(customerView.repair.technician, "System Admin");
  assert.equal(customerView.repair.technicianPhone, "+252 61 555 0001");
  assert.equal("studentId" in customerView.student, false);
  assert.equal("phone" in customerView.student, false);
  assert.equal((await request(base, "/customer/tracking", {
    method: "POST", cookie: customerCookie, body: { code: "CRW-INVALID" }
  })).status, 404);

  const inlineIntake = await request(base, "/repair-intakes", {
    method: "POST",
    cookie: adminCookie,
    body: {
      student: {
        studentId: "SNU-INLINE-1",
        fullName: "Repair Intake Student",
        phone: "+252 61 555 3333",
        semester: "Semester 2",
        facultyId: null,
        newFacultyName: "Inline Faculty",
        departmentId: null,
        newDepartmentName: "Inline Department"
      },
      computer: { computerType: "Laptop", brand: "Lenovo", color: "Gray" },
      repair: {
        category: "Software",
        issue: "Operating system startup problem",
        description: "Reported at repair intake.",
        accessories: [
          { type: "Laptop bag", color: "Black" },
          { type: "Charger", color: "White" },
          { type: "Mouse", color: "" },
          { type: "Other: USB-C hub", color: "" }
        ]
      }
    }
  });
  assert.equal(inlineIntake.status, 201);
  const savedIntake = await inlineIntake.json();
  assert.equal(savedIntake.createdStudent, true);
  assert.equal(savedIntake.student.faculty, "Inline Faculty");
  assert.equal(savedIntake.student.department, "Inline Department");
  assert.equal(savedIntake.repair.studentRecordId, savedIntake.student.id);
  assert.equal(savedIntake.repair.computerRecordId, savedIntake.computer.id);
  assert.deepEqual(savedIntake.repair.accessories, [
    { type: "Laptop bag", color: "Black" },
    { type: "Charger", color: "White" },
    { type: "Mouse", color: "" },
    { type: "Other: USB-C hub", color: "" }
  ]);
  assert.match(savedIntake.computer.trackingCode, /^\d{4}$/);
  const trackedIntake = await request(base, "/customer/tracking", {
    method: "POST", cookie: customerCookie, body: { code: savedIntake.computer.trackingCode }
  }).then(response => response.json());
  assert.equal(trackedIntake.repair.ticket, savedIntake.repair.ticket);

  const rejectedIntake = await request(base, "/repair-intakes", {
    method: "POST",
    cookie: adminCookie,
    body: {
      student: {
        studentId: "SNU-ROLLBACK",
        fullName: "Must Roll Back",
        phone: "+252 61 555 4444",
        semester: "Semester 1",
        facultyId: null,
        newFacultyName: "Rolled Back Faculty",
        departmentId: null,
        newDepartmentName: "Rolled Back Department"
      },
      computer: { computerType: "Laptop", brand: "Dell", color: "Black" },
      repair: { category: "Unsupported", issue: "Invalid", description: "This intake should not persist." }
    }
  });
  assert.equal(rejectedIntake.status, 400);
  const facultiesAfterRollback = await request(base, "/faculties", { cookie: adminCookie }).then(response => response.json());
  assert.equal(facultiesAfterRollback.some(faculty => faculty.name === "Rolled Back Faculty"), false);
  const studentsAfterRollback = await request(base, "/students", { cookie: adminCookie }).then(response => response.json());
  assert.equal(studentsAfterRollback.some(student => student.studentId === "SNU-ROLLBACK"), false);
});

test("admin reports summarize linked records, honor date filters, and reject non-admin access", async t => {
  const base = await startTestServer(t, { seedRepairs: false });
  const setup = await request(base, "/auth/setup", {
    method: "POST",
    body: { name: "System Admin", email: "admin@example.test", phone: "+252 61 555 0001", password: "system-admin-password-123" }
  });
  const adminCookie = sessionCookie(setup);
  assert.equal((await request(base, "/reports")).status, 401);

  const faculty = await request(base, "/faculties", {
    method: "POST", cookie: adminCookie, body: { name: "Reports Faculty" }
  }).then(response => response.json());
  const department = await request(base, "/departments", {
    method: "POST", cookie: adminCookie,
    body: { facultyId: faculty.id, name: "Reports Department" }
  }).then(response => response.json());
  const student = await request(base, "/students", {
    method: "POST",
    cookie: adminCookie,
    body: {
      studentId: "REPORTS-1",
      fullName: "Reports Student",
      facultyId: faculty.id,
      departmentId: department.id,
      phone: "+252 61 555 0011",
      semester: "Semester 1"
    }
  }).then(response => response.json());
  const computers = [];
  for (let index = 0; index < 2; index++) {
    computers.push(await request(base, "/computers", {
      method: "POST",
      cookie: adminCookie,
      body: { studentId: student.id, computerType: "Laptop", brand: "Dell", color: "Black" }
    }).then(response => response.json()));
  }
  for (const computer of [computers[0], computers[0], computers[1]]) {
    const repair = await request(base, "/repairs", {
      method: "POST",
      cookie: adminCookie,
      body: {
        studentRecordId: student.id,
        computerRecordId: computer.id,
        category: "Hardware",
        issue: "Report test issue",
        description: "Test report aggregation."
      }
    });
    assert.equal(repair.status, 201);
  }
  const customer = await request(base, "/customer-accounts", {
    method: "POST",
    cookie: adminCookie,
    body: { username: "reports-customer", studentRecordId: student.id, password: "1234" }
  });
  assert.equal(customer.status, 201);

  const reportResponse = await request(base, "/reports", { cookie: adminCookie });
  assert.equal(reportResponse.status, 200);
  const report = await reportResponse.json();
  assert.equal(report.repairs.total, 3);
  assert.equal(report.repairs.received, 3);
  assert.equal(report.students, 1);
  assert.equal(report.computers, 2);
  assert.equal(report.customerAccounts, 1);
  assert.equal(report.activeCustomerAccounts, 1);
  assert.equal(report.repairs.customersServed, 1);
  assert.equal(report.facultyBreakdown[0].students, 1);
  assert.equal(report.facultyBreakdown[0].repairs, 3);
  assert.equal(report.departmentBreakdown[0].facultyName, "Reports Faculty");
  assert.equal(report.mostRepairedComputers[0].id, computers[0].id);
  assert.equal(report.mostRepairedComputers[0].repairCount, 2);
  assert.equal(report.monthlyRepairTrend.reduce((sum, row) => sum + row.total, 0), 3);
  assert.equal(report.repairCategories[0].total, 3);
  assert.equal(report.technicianBreakdown[0].technician, "System Admin");
  assert.equal(report.technicianBreakdown[0].total, 3);
  assert.equal(report.issueBreakdown[0].total, 3);
  assert.equal(report.backlog.total, 3);
  const searchResults = await request(base,
    "/reports?faculty=Reports%20Faculty&department=Reports%20Department&student=REPORTS-1&computer=Dell&technician=System%20Admin&issue=Report%20test&backlog=Reports%20Student",
    { cookie: adminCookie }).then(response => response.json());
  assert.equal(searchResults.facultyBreakdown[0].name, "Reports Faculty");
  assert.equal(searchResults.departmentBreakdown[0].name, "Reports Department");
  assert.equal(searchResults.mostRepairedStudents[0].studentName, "Reports Student");
  assert.equal(searchResults.mostRepairedComputers[0].brand, "Dell");
  assert.equal(searchResults.technicianBreakdown[0].technician, "System Admin");
  assert.equal(searchResults.issueBreakdown[0].issue, "Report test issue");
  assert.equal(searchResults.backlog.oldestTickets.length, 3);
  assert.equal((await request(base, `/reports?student=${"x".repeat(161)}`, { cookie: adminCookie })).status, 400);

  const noRepairs = await request(base, "/reports?from=2000-01-01&to=2000-01-31", {
    cookie: adminCookie
  }).then(response => response.json());
  assert.equal(noRepairs.repairs.total, 0);
  assert.equal(noRepairs.repairs.customersServed, 0);
  assert.deepEqual(noRepairs.mostRepairedComputers, []);
  assert.equal((await request(base, "/reports?from=not-a-date", { cookie: adminCookie })).status, 400);
  assert.equal((await request(base, "/reports?from=2026-02-02&to=2026-02-01", { cookie: adminCookie })).status, 400);

  const viewerResponse = await request(base, "/users", {
    method: "POST",
    cookie: adminCookie,
    body: { name: "Report Viewer", email: "reports-viewer@example.test", password: "viewer-password-1234", role: "viewer" }
  });
  const viewer = await viewerResponse.json();
  const viewerLogin = await request(base, "/auth/login", {
    method: "POST",
    body: { email: viewer.email, password: "viewer-password-1234" }
  });
  assert.equal((await request(base, "/reports", { cookie: sessionCookie(viewerLogin) })).status, 403);
});

test("institution records persist, validate relationships, and enforce role access", async t => {
  const base = await startTestServer(t);
  const setup = await request(base, "/auth/setup", {
    method: "POST",
    body: { name: "System Admin", email: "admin@example.test", phone: "+252 61 555 0001", password: "system-admin-password-123" }
  });
  const adminCookie = sessionCookie(setup);
  const adminUser = (await setup.json()).user;

  const facultyResponse = await request(base, "/faculties", {
    method: "POST", cookie: adminCookie, body: { name: "Faculty of Engineering" }
  });
  assert.equal(facultyResponse.status, 201);
  const faculty = await facultyResponse.json();
  const departmentResponse = await request(base, "/departments", {
    method: "POST", cookie: adminCookie,
    body: { facultyId: faculty.id, name: "Computer Science" }
  });
  assert.equal(departmentResponse.status, 201);
  const department = await departmentResponse.json();

  const studentInput = {
    studentId: "SNU-1001",
    fullName: "Amina Hassan",
    facultyId: faculty.id,
    departmentId: department.id,
    phone: "+252 61 555 1001",
    semester: "Semester 1"
  };
  const studentResponse = await request(base, "/students", {
    method: "POST", cookie: adminCookie, body: studentInput
  });
  assert.equal(studentResponse.status, 201);
  const student = await studentResponse.json();
  assert.equal(student.faculty, "Faculty of Engineering");
  assert.equal(student.department, "Computer Science");
  assert.equal((await request(base, "/students?q=SNU-1001", { cookie: adminCookie }).then(response => response.json())).length, 1);

  const duplicateStudent = await request(base, "/students", {
    method: "POST", cookie: adminCookie, body: studentInput
  });
  assert.equal(duplicateStudent.status, 409);

  const computerInput = { studentId: student.id, computerType: "Laptop", brand: "Dell", color: "Black" };
  const computerResponse = await request(base, "/computers", {
    method: "POST", cookie: adminCookie, body: computerInput
  });
  assert.equal(computerResponse.status, 201);
  const computer = await computerResponse.json();
  assert.equal(computer.studentName, "Amina Hassan");
  const repeatedComputerResponse = await request(base, "/computers", {
    method: "POST", cookie: adminCookie, body: computerInput
  });
  assert.equal(repeatedComputerResponse.status, 201);
  const repeatedComputer = await repeatedComputerResponse.json();

  const linkedRepairResponse = await request(base, "/repairs", {
    method: "POST", cookie: adminCookie,
    body: {
      studentRecordId: student.id,
      computerRecordId: computer.id,
      category: "Hardware",
      issue: "Screen problem",
      description: "Screen flickers after startup"
    }
  });
  assert.equal(linkedRepairResponse.status, 201);
  const linkedRepair = await linkedRepairResponse.json();
  assert.equal(linkedRepair.studentRecordId, student.id);
  assert.equal(linkedRepair.computerRecordId, computer.id);
  assert.equal(linkedRepair.student, student.fullName);
  assert.match(linkedRepair.computer, /^COMP-0001/);
  assert.equal(linkedRepair.technician, "System Admin");
  assert.equal(linkedRepair.technicianPhone, "+252 61 555 0001");

  const secondStudent = await request(base, "/students", {
    method: "POST", cookie: adminCookie,
    body: { ...studentInput, studentId: "SNU-1002", fullName: "Bilal Yusuf", phone: "+252 61 555 1002" }
  }).then(response => response.json());
  const mismatchedComputer = await request(base, "/repairs", {
    method: "POST", cookie: adminCookie,
    body: {
      studentRecordId: secondStudent.id,
      computerRecordId: computer.id,
      category: "Hardware",
      issue: "Screen problem",
      description: "Screen flickers after startup"
    }
  });
  assert.equal(mismatchedComputer.status, 400);

  const mismatchedDepartment = await request(base, "/students", {
    method: "POST", cookie: adminCookie,
    body: { ...studentInput, studentId: "SNU-1002", departmentId: department.id + 1 }
  });
  assert.equal(mismatchedDepartment.status, 400);

  const technicianCreatedResponse = await request(base, "/users", {
    method: "POST", cookie: adminCookie,
    body: { name: "Repair Technician", email: "tech@example.test", phone: "+252 61 555 0101", password: "technician-password-123", role: "technician" }
  });
  assert.equal(technicianCreatedResponse.status, 201);
  const technicianCreated = await technicianCreatedResponse.json();
  const technicianLogin = await request(base, "/auth/login", {
    method: "POST", body: { email: "tech@example.test", password: "technician-password-123" }
  });
  const technicianCookie = sessionCookie(technicianLogin);
  assert.equal((await request(base, "/students", { cookie: technicianCookie })).status, 403);
  const reissuedTrackingId = await request(base, `/computers/${computer.id}/tracking-id`, {
    method: "POST", cookie: technicianCookie
  });
  assert.equal(reissuedTrackingId.status, 200);
  const reissued = await reissuedTrackingId.json();
  assert.match(reissued.trackingCode, /^\d{4}$/);
  assert.notEqual(reissued.trackingCode, computer.trackingCode);
  const technicianOptions = await request(base, "/technicians", { cookie: technicianCookie }).then(response => response.json());
  assert.deepEqual(technicianOptions, [{ id: technicianCreated.id, name: "Repair Technician" }]);
  const repairAssignees = await request(base, "/repair-assignees", { cookie: adminCookie }).then(response => response.json());
  assert.deepEqual(repairAssignees.map(({ id, role }) => [id, role]).sort((left, right) => left[0] - right[0]), [
    [adminUser.id, "admin"],
    [technicianCreated.id, "technician"]
  ]);
  const technicianComputers = await request(base, "/computers", { cookie: technicianCookie }).then(response => response.json());
  assert.equal(technicianComputers.length, 2);
  assert.equal(technicianComputers[0].trackingCodeIssued, true);
  assert.equal(typeof technicianComputers[0].studentName, "string");
  assert.equal("studentNumber" in technicianComputers[0], false);
  const repairStudents = await request(base, "/repair-students", { cookie: technicianCookie }).then(response => response.json());
  const repairStudent = repairStudents[0];
  assert.equal(repairStudent.fullName, "Amina Hassan");
  assert.equal("studentId" in repairStudent, false);
  assert.equal("phone" in repairStudent, false);
  const nameSearch = await request(base, "/repair-students?q=Amina", { cookie: technicianCookie }).then(response => response.json());
  const idSearch = await request(base, "/repair-students?q=SNU-1001", { cookie: technicianCookie }).then(response => response.json());
  const phoneSearch = await request(base, `/repair-students?q=${encodeURIComponent("555 1001")}`, { cookie: technicianCookie }).then(response => response.json());
  for (const results of [nameSearch, idSearch, phoneSearch]) {
    assert.equal(results.length, 1);
    assert.equal(results[0].id, student.id);
    assert.equal(results[0].studentId, "SNU-1001");
    assert.equal(results[0].phone, "+252 61 555 1001");
    assert.equal(results[0].faculty, "Faculty of Engineering");
    assert.equal(results[0].department, "Computer Science");
  }
  assert.deepEqual(technicianComputers
    .filter(row => row.studentId === nameSearch[0].id)
    .map(row => row.id).sort((left, right) => left - right), [computer.id, repeatedComputer.id]);
  const technicianDashboard = await request(base, "/dashboard", { cookie: technicianCookie }).then(response => response.json());
  assert.equal(technicianDashboard.recentComputers[0].studentName, null);

  const technicianRegistration = await request(base, "/computer-registrations", {
    method: "POST", cookie: technicianCookie,
    body: {
      student: {
        studentId: "SNU-TECH-100",
        fullName: "Technician-Registered Student",
        facultyId: faculty.id,
        departmentId: department.id,
        phone: "+252 61 555 2000",
        semester: "Semester 2"
      },
      computer: { computerType: "Laptop", brand: "Lenovo", color: "Gray" }
    }
  });
  assert.equal(technicianRegistration.status, 201);
  const createdByTechnician = await technicianRegistration.json();
  assert.equal(createdByTechnician.createdStudent, true);
  assert.equal((await request(base, "/students", { cookie: technicianCookie })).status, 403);
  const assignedRepair = await request(base, "/repairs", {
    method: "POST", cookie: technicianCookie,
    body: {
      studentRecordId: createdByTechnician.student.id,
      computerRecordId: createdByTechnician.computer.id,
      category: "Software",
      issue: "Setup issue",
      description: "Test assignment from the active technician list.",
      technicianUserId: technicianCreated.id
    }
  });
  assert.equal(assignedRepair.status, 201);
  const savedAssignment = await assignedRepair.json();
  assert.equal(savedAssignment.technician, "Repair Technician");
  assert.equal(savedAssignment.technicianUserId, technicianCreated.id);
  const assignedToAdmin = await request(base, "/repairs", {
    method: "POST", cookie: adminCookie,
    body: {
      studentRecordId: createdByTechnician.student.id,
      computerRecordId: createdByTechnician.computer.id,
      category: "Software",
      issue: "Administrator assignment",
      description: "Admins can be selected as ticket assignees.",
      technicianUserId: adminUser.id
    }
  });
  assert.equal(assignedToAdmin.status, 201);
  assert.equal((await assignedToAdmin.json()).technician, "System Admin");
  const invalidAssignment = await request(base, "/repairs", {
    method: "POST", cookie: technicianCookie,
    body: {
      studentRecordId: createdByTechnician.student.id,
      computerRecordId: createdByTechnician.computer.id,
      category: "Software",
      issue: "Setup issue",
      description: "An inactive or non-technician account must not be assigned.",
      technicianUserId: 99999
    }
  });
  assert.equal(invalidAssignment.status, 201);
  assert.equal((await invalidAssignment.json()).technicianUserId, technicianCreated.id);

  assert.equal((await request(base, `/faculties/${faculty.id}`, {
    method: "PATCH", cookie: adminCookie, body: { name: "Engineering", active: false }
  })).status, 200);
  const savedStudents = await request(base, "/students", { cookie: adminCookie }).then(response => response.json());
  assert.deepEqual(savedStudents.map(student => student.studentId).sort(), ["SNU-1001", "SNU-1002", "SNU-TECH-100"]);
  assert.equal((await request(base, "/faculties", { cookie: adminCookie }).then(response => response.json()))[0].active, false);
});
