import express from "express";
import session from "express-session";
import { rateLimit } from "express-rate-limit";
import { createAuthRepository } from "./authRepository.js";
import { createInstitutionRepository } from "./institutionRepository.js";
import { createRepairRepository } from "./repairRepository.js";
import { SQLiteSessionStore } from "./sqliteSessionStore.js";

function saveAuthenticatedSession(request, user) {
  return new Promise((resolve, reject) => {
    request.session.regenerate(error => {
      if (error) return reject(error);
      if (user.role === "customer") request.session.customerId = user.id;
      else request.session.userId = user.id;
      request.session.save(saveError => saveError ? reject(saveError) : resolve());
    });
  });
}

function requireAuthentication(authRepository) {
  return (request, response, next) => {
    const user = request.session.customerId
      ? authRepository.getCustomerById(request.session.customerId)
      : request.session.userId ? authRepository.getById(request.session.userId) : null;
    if (!user || !user.active) {
      return response.status(401).json({ error: "Sign in is required." });
    }
    request.user = user;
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

export function createApp(database, { sessionSecret, secureCookies = false } = {}) {
  if (!sessionSecret || sessionSecret.length < 32) {
    throw new Error("A session secret of at least 32 characters is required.");
  }
  const auth = createAuthRepository(database);
  const institution = createInstitutionRepository(database);
  const repairs = createRepairRepository(database);
  const app = express();
  const sessionStore = new SQLiteSessionStore(database);
  app.disable("x-powered-by");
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
  const customerTrackingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_request, response) => response.status(429).json({
      error: "Too many tracking lookups. Try again in 15 minutes."
    })
  });

  app.get("/api/health", (_request, response) => {
    response.json({ status: "ok" });
  });

  app.get("/api/dashboard", authenticated, staffAndViewers, (request, response) => {
    const recentComputers = institution.listRecentComputers();
    response.json({
      repairs: repairs.getSummary(),
      ...institution.getSummary(),
      recentRepairs: repairs.listRecent(),
      recentComputers: request.user.role === "admin"
        ? recentComputers
        : recentComputers.map(({ id, computerType, brand, color }) => ({
          id, studentName: null, computerType, brand, color
        }))
    });
  });

  app.get("/api/auth/session", (request, response) => {
    const user = request.session.customerId
      ? auth.getCustomerById(request.session.customerId)
      : request.session.userId ? auth.getById(request.session.userId) : null;
    response.json({ authenticated: Boolean(user?.active), setupRequired: auth.setupRequired(), user: user?.active ? user : null });
  });

  app.post("/api/auth/setup", authenticationLimiter, async (request, response) => {
    validateJsonObject(request);
    const user = await auth.createFirstAdmin(request.body);
    await saveAuthenticatedSession(request, user);
    response.status(201).json({ user });
  });

  app.post("/api/auth/login", authenticationLimiter, async (request, response) => {
    validateJsonObject(request);
    const user = await auth.authenticate(request.body.email, request.body.password)
      || await auth.authenticateCustomer(request.body.email, request.body.password);
    if (!user) return response.status(401).json({ error: "Email or password is incorrect." });
    await saveAuthenticatedSession(request, user);
    response.json({ user });
  });

  app.post("/api/customer-auth/signup", authenticationLimiter, async (request, response) => {
    validateJsonObject(request);
    const customer = await auth.createCustomerAccount(request.body);
    await saveAuthenticatedSession(request, customer);
    response.status(201).json({ user: customer });
  });

  app.post("/api/auth/logout", (request, response, next) => {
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

  app.get("/api/repairs", authenticated, staffAndViewers, (_request, response) => {
    response.json(repairs.list());
  });

  app.post("/api/customer/tracking", customerTrackingLimiter, authenticated, requireRoles("customer"), (request, response) => {
    validateJsonObject(request);
    const computer = institution.getCustomerComputer(request.body.code);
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
      repair: repairs.getLatestForComputer(computer.id)
    });
  });

  app.get("/api/faculties", authenticated, requireRoles("admin", "technician"), (request, response) => {
    const faculties = institution.listFaculties();
    response.json(request.user.role === "admin" ? faculties : faculties
      .filter(faculty => faculty.active)
      .map(faculty => ({ ...faculty, departments: faculty.departments.filter(department => department.active) })));
  });

  app.post("/api/faculties", authenticated, requireRoles("admin"), (request, response) => {
    validateJsonObject(request);
    response.status(201).json(institution.createFaculty(request.body));
  });

  app.patch("/api/faculties/:id", authenticated, requireRoles("admin"), (request, response) => {
    validateJsonObject(request);
    response.json(institution.updateFaculty(request.params.id, request.body));
  });

  app.delete("/api/faculties/:id", authenticated, requireRoles("admin"), (request, response) => {
    response.json(institution.deleteFaculty(request.params.id));
  });

  app.post("/api/departments", authenticated, requireRoles("admin"), (request, response) => {
    validateJsonObject(request);
    response.status(201).json(institution.createDepartment(request.body));
  });

  app.patch("/api/departments/:id", authenticated, requireRoles("admin"), (request, response) => {
    validateJsonObject(request);
    response.json(institution.updateDepartment(request.params.id, request.body));
  });

  app.delete("/api/departments/:id", authenticated, requireRoles("admin"), (request, response) => {
    response.json(institution.deleteDepartment(request.params.id));
  });

  app.get("/api/students", authenticated, requireRoles("admin"), (request, response) => {
    response.json(institution.listStudents(request.query.q));
  });

  app.get("/api/repair-students", authenticated, requireRoles("admin", "technician"), (_request, response) => {
    response.json(institution.listRepairStudents());
  });

  app.get("/api/technicians", authenticated, requireRoles("admin", "technician"), (_request, response) => {
    response.json(auth.listTechnicians());
  });

  app.post("/api/students", authenticated, requireRoles("admin"), (request, response) => {
    validateJsonObject(request);
    response.status(201).json(institution.createStudent(request.body));
  });

  app.patch("/api/students/:id", authenticated, requireRoles("admin"), (request, response) => {
    validateJsonObject(request);
    response.json(institution.updateStudent(request.params.id, request.body));
  });

  app.delete("/api/students/:id", authenticated, requireRoles("admin"), (request, response) => {
    response.json(institution.deleteStudent(request.params.id));
  });

  app.get("/api/computers", authenticated, requireRoles("admin", "technician"), (request, response) => {
    const computers = institution.listComputers(request.query.q);
    response.json(request.user.role === "admin" ? computers : computers.map(({ id, studentId, studentName, computerType, brand, color, trackingCodeIssued }) => ({
      id, studentId, studentName, computerType, brand, color, trackingCodeIssued
    })));
  });

  app.post("/api/computers", authenticated, requireRoles("admin"), (request, response) => {
    validateJsonObject(request);
    response.status(201).json(institution.createComputer(request.body));
  });

  app.post("/api/computers/:id/tracking-id", authenticated, staff, (request, response) => {
    response.json(institution.issueComputerTrackingId(request.params.id));
  });

  app.post("/api/computer-registrations", authenticated, staff, (request, response) => {
    validateJsonObject(request);
    response.status(201).json(institution.registerComputer(request.body));
  });

  app.patch("/api/computers/:id", authenticated, requireRoles("admin"), (request, response) => {
    validateJsonObject(request);
    response.json(institution.updateComputer(request.params.id, request.body));
  });

  app.delete("/api/computers/:id", authenticated, requireRoles("admin"), (request, response) => {
    response.json(institution.deleteComputer(request.params.id));
  });

  app.delete("/api/repairs/:ticket", authenticated, requireRoles("admin"), (request, response) => {
    response.json(repairs.deleteRepair(request.params.ticket));
  });

  app.get("/api/repairs/:ticket", authenticated, staffAndViewers, (request, response) => {
    const repair = repairs.get(request.params.ticket);
    if (!repair) return response.status(404).json({ error: "Repair ticket was not found." });
    response.json(repair);
  });

  app.post("/api/repairs", authenticated, staff, (request, response) => {
    validateJsonObject(request);
    response.status(201).json(repairs.createFromRecords(request.body));
  });

  app.post("/api/repair-intakes", authenticated, staff, (request, response) => {
    validateJsonObject(request);
    if (!request.body.repair || typeof request.body.repair !== "object" || Array.isArray(request.body.repair)) {
      const error = new Error("Repair details must be a JSON object.");
      error.statusCode = 400;
      throw error;
    }
    const createIntake = database.transaction(() => {
      const registration = institution.registerComputer(request.body);
      const repair = repairs.createFromRecords({
        ...request.body.repair,
        studentRecordId: registration.student.id,
        computerRecordId: registration.computer.id
      });
      return { ...registration, repair };
    });
    response.status(201).json(createIntake());
  });

  app.patch("/api/repairs/:ticket/status", authenticated, staff, (request, response) => {
    validateJsonObject(request);
    response.json(repairs.changeStatus(request.params.ticket, request.body.status, request.body.note));
  });

  app.post("/api/repairs/:ticket/pickup", authenticated, staff, (request, response) => {
    response.json(repairs.markReturned(request.params.ticket));
  });

  app.get("/api/users", authenticated, requireRoles("admin"), (_request, response) => {
    response.json(auth.listAccounts());
  });

  app.post("/api/users", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    response.status(201).json(await auth.createUser(request.body));
  });

  app.patch("/api/users/:id", authenticated, requireRoles("admin"), async (request, response) => {
    validateJsonObject(request);
    const updated = await auth.updateUser(request.params.id, request.body, request.user.id);
    if (updated.id !== request.user.id) sessionStore.destroySessionsForUser(updated.id);
    response.json({ ...updated, accountType: "staff" });
  });

  app.delete("/api/users/:id", authenticated, requireRoles("admin"), (request, response) => {
    const deleted = auth.deleteUser(request.params.id, request.user.id);
    sessionStore.destroySessionsForUser(deleted.id);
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
    sessionStore.destroySessionsForCustomer(updated.id);
    response.json({ ...updated, accountType: "customer" });
  });

  app.delete("/api/customer-accounts/:id", authenticated, requireRoles("admin"), (request, response) => {
    const deleted = auth.deleteCustomerAccount(request.params.id);
    sessionStore.destroySessionsForCustomer(deleted.id);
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
