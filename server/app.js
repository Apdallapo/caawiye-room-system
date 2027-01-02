import express from "express";
import session from "express-session";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { createAuthRepository } from "./authRepository.js";
import { createInstitutionRepository } from "./institutionRepository.js";
import { createRepairRepository } from "./repairRepository.js";
import { createLoginMonitoringRepository } from "./loginMonitoringRepository.js";
import { createPostgresAuthRepository } from "./postgresAuthRepository.js";
import { createPostgresInstitutionRepository } from "./postgresInstitutionRepository.js";
import { createPostgresRepairRepository } from "./postgresRepairRepository.js";
import { PostgresSessionStore } from "./postgresSessionStore.js";
import { SQLiteSessionStore } from "./sqliteSessionStore.js";

function saveAuthenticatedSession(request, user, { loginAt = new Date().toISOString(), loginActivityId = null } = {}) {
  return new Promise((resolve, reject) => {
    request.session.regenerate(error => {
      if (error) return reject(error);
      if (user.role === "customer") request.session.customerId = user.id;
      else request.session.userId = user.id;
      request.session.loginAt = loginAt;
      request.session.lastActivityAt = loginAt;
      if (loginActivityId) request.session.loginActivityId = loginActivityId;
      request.session.save(saveError => saveError ? reject(saveError) : resolve());
    });
  });
}

function requireAuthentication(authRepository) {
  return async (request, response, next) => {
    const user = request.session.customerId
      ? await authRepository.getCustomerById(request.session.customerId)
      : request.session.userId ? await authRepository.getById(request.session.userId) : null;
    if (!user || !user.active) {
      return response.status(401).json({ error: "Sign in is required." });
    }
    request.user = user;
    request.session.lastActivityAt = new Date().toISOString();
    next();
  };
}

function requireRoles(...roles) {
  return (request, response, next) => {
    if (!roles.includes(request.user.role)) {
      return response.status(403).json({ error: "Your account does not have permission to perform this action." });
    }
    next();
  };
}

function validateJsonObject(request) {
  if (!request.body || typeof request.body !== "object" || Array.isArray(request.body)) {
    const error = new Error("Request body must be a JSON object.");
    error.statusCode = 400;
    throw error;
  }
}

function reportDate(value, field) {
  if (value === undefined || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const error = new Error(`${field} must be a valid date in YYYY-MM-DD format.`);
    error.statusCode = 400;
    throw error;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    const error = new Error(`${field} must be a valid date in YYYY-MM-DD format.`);
    error.statusCode = 400;
    throw error;
  }
  return parsed;
}

function reportDateRange(query) {
  const from = reportDate(query.from, "From date");
  const to = reportDate(query.to, "To date");
  if (from && to && from > to) {
    const error = new Error("From date must be on or before to date.");
    error.statusCode = 400;
    throw error;
  }
  if (to) to.setUTCDate(to.getUTCDate() + 1);
  return {
    from: from?.toISOString() || null,
    until: to?.toISOString() || null,
    facultySearch: reportSearch(query.faculty, "Faculty search"),
    departmentSearch: reportSearch(query.department, "Department search"),
    studentSearch: reportSearch(query.student, "Student search"),
    computerSearch: reportSearch(query.computer, "Computer search"),
    technicianSearch: reportSearch(query.technician, "Technician search"),
    issueSearch: reportSearch(query.issue, "Issue search"),
    backlogSearch: reportSearch(query.backlog, "Backlog search")
  };
}

function reportSearch(value, field) {
  if (value === undefined || value === "") return null;
  if (typeof value !== "string" || value.trim().length > 160) {
    const error = new Error(`${field} must be 160 characters or fewer.`);
    error.statusCode = 400;
    throw error;
  }
  return value.trim() || null;
}

export function createApp(database, {
  sessionSecret,
  secureCookies = false,
  trustProxy = false,
  allowedOrigin,
  sessionStore: configuredSessionStore
} = {}) {
  if (!sessionSecret || sessionSecret.length < 32) {
    throw new Error("A session secret of at least 32 characters is required.");
  }
  const isPostgres = database.dialect === "postgres";
  const auth = isPostgres ? createPostgresAuthRepository(database) : createAuthRepository(database);
  const loginMonitoring = createLoginMonitoringRepository(database);
  const institution = isPostgres ? createPostgresInstitutionRepository(database) : createInstitutionRepository(database);
  const repairs = isPostgres ? createPostgresRepairRepository(database) : createRepairRepository(database);
  const app = express();
  const sessionStore = configuredSessionStore
    || (isPostgres ? new PostgresSessionStore(database) : new SQLiteSessionStore(database));
  app.locals.sessionStore = sessionStore;
  app.disable("x-powered-by");
  if (trustProxy) app.set("trust proxy", trustProxy);
  app.use("/api", (_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", "data:"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        imgSrc: ["'self'", "data:"],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"]
      }
    },
    crossOriginEmbedderPolicy: false,
    strictTransportSecurity: secureCookies ? undefined : false
  }));
  app.use(express.json({ limit: "32kb" }));
  app.use(session({
    name: "caawiye.sid",
    secret: sessionSecret,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookies,
      maxAge: 8 * 60 * 60 * 1000
    }
  }));
  if (allowedOrigin) {
    const expectedOrigin = new URL(allowedOrigin).origin;
    app.use("/api", (request, response, next) => {
      if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return next();
      if (request.get("origin") !== expectedOrigin) {
        return response.status(403).json({ error: "Request origin is not allowed." });
      }
      next();
    });
  }

  const authenticationLimiter = rateLimit({
    windowMs: 2 * 60 * 1000,
    limit: 20,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_request, response) => response.status(429).json({
      error: "Too many sign-in attempts. Try again in 2 minutes."
    })
  });
  const authenticated = requireAuthentication(auth);
  const staff = requireRoles("admin", "technician");
  const staffAndViewers = requireRoles("admin", "technician", "viewer");
  async function resolveRepairAssignee(request, requestedId) {
    if (request.user.role === "technician") return request.user.id;

    const assigneeId = requestedId === undefined || requestedId === null || requestedId === ""
      ? request.user.id
      : Number(requestedId);
    const assignee = (await auth.listRepairAssignees())
      .find(candidate => candidate.id === assigneeId);
    if (!assignee) {
      throw Object.assign(new Error("Choose an active administrator or technician with a phone number."), {
        statusCode: 400
      });
    }
    if (assignee.role === "admin" && assignee.id !== request.user.id) {
      throw Object.assign(new Error("Administrators can assign repairs only to themselves or an active technician."), {
        statusCode: 400
      });
    }
    return assignee.id;
  }
  const customerTrackingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_request, response) => response.status(429).json({
      error: "Too many tracking lookups. Try again in 15 minutes."
    })
  });

  app.get("/api/health", async (_request, response) => {
    if (isPostgres) await database.query("SELECT 1");
    response.json({ status: "ok" });
  });

  app.get("/api/dashboard", authenticated, staffAndViewers, async (request, response) => {
    const [recentComputers, repairSummary, institutionSummary, recentRepairs] = await Promise.all([
      institution.listRecentComputers(),
      repairs.getSummary(),
      institution.getSummary(),
      repairs.listRecent()
    ]);
    response.json({
      repairs: repairSummary,
      ...institutionSummary,
      recentRepairs,
      recentComputers: request.user.role === "admin"
        ? recentComputers
        : recentComputers.map(({ id, computerType, brand, color }) => ({
          id, studentName: null, computerType, brand, color
        }))
    });
  });

  app.get("/api/reports", authenticated, requireRoles("admin"), async (request, response) => {
    response.json(await institution.getReportData(reportDateRange(request.query)));
  });

  app.get("/api/auth/session", async (request, response) => {
    const user = request.session.customerId
      ? await auth.getCustomerById(request.session.customerId)
      : request.session.userId ? await auth.getById(request.session.userId) : null;
    if (user?.active) request.session.lastActivityAt = new Date().toISOString();
    response.json({
      authenticated: Boolean(user?.active),
      setupRequired: await auth.setupRequired(),
      user: user?.active ? user : null
    });
  });

  app.post("/api/auth/setup", authenticationLimiter, async (request, response) => {
    validateJsonObject(request);
    const user = await auth.createFirstAdmin(request.body);
    await saveAuthenticatedSession(request, user);
    response.status(201).json({ user });
  });

  app.post("/api/auth/login", authenticationLimiter, async (request, response) => {
    validateJsonObject(request);
    const identifier = request.body.username ?? request.body.email;
    const user = await auth.authenticate(identifier, request.body.password)
      || await auth.authenticateCustomer(identifier, request.body.password);
    const createdAt = new Date().toISOString();
    if (!user) {
      const identity = await auth.findLoginIdentity(identifier);
      await loginMonitoring.recordLogin({
        accountId: identity?.id ?? null,
        accountType: identity?.accountType || "staff",
        name: identity?.name ?? null,
        role: identity?.role ?? null,
        result: "failed",
        ipAddress: request.ip || null,
        createdAt
      });
      return response.status(401).json({ error: "Email or password is incorrect." });
    }
    const loginActivityId = await loginMonitoring.recordLogin({
      accountId: user.id,
      accountType: user.role === "customer" ? "customer" : "staff",
      name: user.name,
      role: user.role,
      result: "successful",
      ipAddress: request.ip || null,
      createdAt
    });
    await saveAuthenticatedSession(request, user, { loginAt: createdAt, loginActivityId });
    response.json({ user });
  });

  app.post("/api/customer-auth/signup", authenticationLimiter, async (request, response) => {
    validateJsonObject(request);
    const customer = await auth.createCustomerAccount({
      username: request.body.username,
      password: request.body.password
    });
    await saveAuthenticatedSession(request, customer);
    response.status(201).json({ user: customer });
  });

  app.post("/api/auth/logout", async (request, response, next) => {
    try {
      if (request.session.loginActivityId) {
        await loginMonitoring.recordLogout(request.session.loginActivityId, new Date().toISOString());
      }
    } catch (error) {
      return next(error);
    }
    request.session.destroy(error => {
      if (error) return next(error);
      response.clearCookie("caawiye.sid", {
        httpOnly: true,
        sameSite: "lax",
        secure: secureCookies
      });
      response.json({ signedOut: true });
    });
  });

  const getLoginMonitoring = async (_request, response) => {
    const overview = await loginMonitoring.getOverview(await auth.listAccounts());
    const activeSessions = await Promise.all(
      (await sessionStore.listAuthenticatedSessions()).map(async stored => {
        const user = stored.customerId
          ? await auth.getCustomerById(stored.customerId)
          : await auth.getById(stored.userId);
        if (!user?.active) return null;
        return {
          userId: user.id,
          userName: user.name,
          role: user.role,
          loginAt: stored.loginAt,
          lastActivityAt: stored.lastActivityAt,
          status: "Active"
        };
      })
    );
    response.json({
      ...overview,
      activeSessions: activeSessions.filter(Boolean)
    });
  };
  app.get("/api/login-monitoring", authenticated, requireRoles("admin"), getLoginMonitoring);
  app.get("/api/activity-logs", authenticated, requireRoles("admin"), getLoginMonitoring);

  app.get("/api/repairs", authenticated, staffAndViewers, async (_request, response) => {
    response.json(await repairs.list());
  });

  app.post("/api/customer/tracking", customerTrackingLimiter, authenticated, requireRoles("customer"), async (request, response) => {
    validateJsonObject(request);
    const computer = await institution.getCustomerComputer(request.body.code);
    if (!computer) return response.status(404).json({ error: "No computer matches that tracking ID." });
    response.json({
      student: {
        fullName: computer.studentName,
        faculty: computer.faculty,
        department: computer.department
      },
      computer: {
        computerType: computer.computerType,
        brand: computer.brand,
        color: computer.color
      },
      repair: await repairs.getLatestForComputer(computer.id)
    });
  });

  app.get("/api/faculties", authenticated, requireRoles("admin", "technician"), async (request, response) => {
    const faculties = await institution.listFaculties();
    response.json(request.user.role === "admin" ? faculties : faculties
      .filter(faculty => faculty.active)
      .map(faculty => ({ ...faculty, departments: faculty.departments.filter(department => department.active) })));
  });

  app.post("/api/faculties", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    response.status(201).json(await institution.createFaculty(request.body));
  });

  app.patch("/api/faculties/:id", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    response.json(await institution.updateFaculty(request.params.id, request.body));
  });

  app.delete("/api/faculties/:id", authenticated, requireRoles("admin"), async (request, response) => {
    response.json(await institution.deleteFaculty(request.params.id));
  });

  app.post("/api/departments", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    response.status(201).json(await institution.createDepartment(request.body));
  });

  app.patch("/api/departments/:id", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    response.json(await institution.updateDepartment(request.params.id, request.body));
  });

  app.delete("/api/departments/:id", authenticated, requireRoles("admin"), async (request, response) => {
    response.json(await institution.deleteDepartment(request.params.id));
  });

  app.get("/api/students", authenticated, requireRoles("admin"), async (request, response) => {
    response.json(await institution.listStudents(request.query.q));
  });

  app.get("/api/repair-students", authenticated, requireRoles("admin", "technician"), async (request, response) => {
    response.json(await institution.listRepairStudents(request.query.q));
  });

  app.get("/api/technicians", authenticated, requireRoles("admin", "technician"), async (_request, response) => {
    response.json(await auth.listTechnicians());
  });

  app.get("/api/repair-assignees", authenticated, requireRoles("admin", "technician"), async (request, response) => {
    const assignees = await auth.listRepairAssignees();
    response.json(request.user.role === "admin"
      ? assignees.filter(assignee => assignee.role === "technician" || assignee.id === request.user.id)
      : []);
  });

  app.post("/api/students", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    response.status(201).json(await institution.createStudent(request.body));
  });

  app.patch("/api/students/:id", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    response.json(await institution.updateStudent(request.params.id, request.body));
  });

  app.delete("/api/students/:id", authenticated, requireRoles("admin"), async (request, response) => {
    response.json(await institution.deleteStudent(request.params.id));
  });

  app.get("/api/computers", authenticated, requireRoles("admin", "technician"), async (request, response) => {
    const computers = await institution.listComputers(request.query.q);
    response.json(request.user.role === "admin" ? computers : computers.map(({ id, studentId, studentName, computerType, brand, color, trackingCodeIssued }) => ({
      id, studentId, studentName, computerType, brand, color, trackingCodeIssued
    })));
  });

  app.post("/api/computers", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    response.status(201).json(await institution.createComputer(request.body));
  });

  app.post("/api/computers/:id/tracking-id", authenticated, staff, async (request, response) => {
    response.json(await institution.issueComputerTrackingId(request.params.id));
  });

  app.post("/api/computer-registrations", authenticated, staff, async (request, response) => {
    validateJsonObject(request);
    response.status(201).json(await institution.registerComputer(request.body));
  });

  app.patch("/api/computers/:id", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    response.json(await institution.updateComputer(request.params.id, request.body));
  });

  app.delete("/api/computers/:id", authenticated, requireRoles("admin"), async (request, response) => {
    response.json(await institution.deleteComputer(request.params.id));
  });

  app.delete("/api/repairs/:ticket", authenticated, requireRoles("admin"), async (request, response) => {
    response.json(await repairs.deleteRepair(request.params.ticket));
  });

  app.patch("/api/repairs/:ticket/assignee", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    const technicianUserId = await resolveRepairAssignee(request, request.body.technicianUserId);
    response.json(await repairs.assign(request.params.ticket, technicianUserId));
  });

  app.get("/api/repairs/:ticket", authenticated, staffAndViewers, async (request, response) => {
    const repair = await repairs.get(request.params.ticket);
    if (!repair) return response.status(404).json({ error: "Repair ticket was not found." });
    response.json(repair);
  });

  app.post("/api/repairs", authenticated, staff, async (request, response) => {
    validateJsonObject(request);
    const technicianUserId = await resolveRepairAssignee(request, request.body.technicianUserId);
    response.status(201).json(await repairs.createFromRecords({
      ...request.body,
      technicianUserId
    }));
  });

  app.post("/api/repair-intakes", authenticated, staff, async (request, response) => {
    validateJsonObject(request);
    if (!request.body.repair || typeof request.body.repair !== "object" || Array.isArray(request.body.repair)) {
      const error = new Error("Repair details must be a JSON object.");
      error.statusCode = 400;
      throw error;
    }
    const technicianUserId = await resolveRepairAssignee(request, request.body.repair.technicianUserId);
    if (isPostgres) {
      const result = await database.transaction(async () => {
        const registration = await institution.registerComputer(request.body);
        const repair = await repairs.createFromRecords({
          ...request.body.repair,
          technicianUserId,
          studentRecordId: registration.student.id,
          computerRecordId: registration.computer.id
        });
        return { ...registration, repair };
      });
      return response.status(201).json(result);
    }
    const createIntake = database.transaction(() => {
      const registration = institution.registerComputer(request.body);
      const repair = repairs.createFromRecords({
        ...request.body.repair,
        technicianUserId,
        studentRecordId: registration.student.id,
        computerRecordId: registration.computer.id
      });
      return { ...registration, repair };
    });
    response.status(201).json(createIntake());
  });

  app.patch("/api/repairs/:ticket/status", authenticated, staff, async (request, response) => {
    validateJsonObject(request);
    response.json(await repairs.changeStatus(request.params.ticket, request.body.status, request.body.note));
  });

  app.post("/api/repairs/:ticket/pickup", authenticated, staff, async (request, response) => {
    response.json(await repairs.markReturned(request.params.ticket));
  });

  app.get("/api/users", authenticated, requireRoles("admin"), async (_request, response) => {
    response.json(await auth.listAccounts());
  });

  app.post("/api/users", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    response.status(201).json(await auth.createUser(request.body));
  });

  app.patch("/api/users/:id", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    const updated = await auth.updateUser(request.params.id, request.body, request.user.id);
    if (updated.id !== request.user.id) await sessionStore.destroySessionsForUser(updated.id);
    response.json({ ...updated, accountType: "staff" });
  });

  app.delete("/api/users/:id", authenticated, requireRoles("admin"), async (request, response) => {
    const deleted = await auth.deleteUser(request.params.id, request.user.id);
    await sessionStore.destroySessionsForUser(deleted.id);
    response.json(deleted);
  });

  app.post("/api/customer-accounts", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    const customer = await auth.createCustomerAccount(request.body);
    response.status(201).json({ ...customer, accountType: "customer" });
  });

  app.patch("/api/customer-accounts/:id", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    const updated = await auth.updateCustomerAccount(request.params.id, request.body);
    await sessionStore.destroySessionsForCustomer(updated.id);
    response.json({ ...updated, accountType: "customer" });
  });

  app.delete("/api/customer-accounts/:id", authenticated, requireRoles("admin"), async (request, response) => {
    const deleted = await auth.deleteCustomerAccount(request.params.id);
    await sessionStore.destroySessionsForCustomer(deleted.id);
    response.json(deleted);
  });

  app.use("/api", (request, response) => {
    response.status(404).json({ error: `API endpoint ${request.method} ${request.path} was not found.` });
  });

  app.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);
    const status = error.statusCode || (error.type === "entity.too.large" ? 413 : error instanceof SyntaxError ? 400 : 500);
    if (status >= 500) console.error(error);
    response.status(status).json({
      error: status >= 500 ? "The server could not complete the request." : error.message
    });
  });

  return app;
}
