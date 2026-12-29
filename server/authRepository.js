import { randomBytes, scrypt as callbackScrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(callbackScrypt);
const passwordParameters = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const allowedRoles = new Set(["admin", "technician", "viewer"]);
let dummyPasswordHash;

function inputError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function normalizeEmail(email) {
  if (typeof email !== "string") throw inputError("Email is required.");
  const normalized = email.trim().toLowerCase();
  if (normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw inputError("Enter a valid email address.");
  }
  return normalized;
}

function validateName(name) {
  if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 120) {
    throw inputError("Name must be between 2 and 120 characters.");
  }
  return name.trim();
}

function validatePassword(password) {
  if (typeof password !== "string" || password.length < 12 || password.length > 128) {
    throw inputError("Password must be between 12 and 128 characters.");
  }
  return password;
}

function validateCustomerPin(pin) {
  if (typeof pin !== "string" || !/^\d{6}$/.test(pin)) {
    throw inputError("Customer PIN must be exactly six numeric digits.");
  }
  return pin;
}

function validateAccountId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw inputError("Account is invalid.");
  return id;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64, passwordParameters);
  return `scrypt$${passwordParameters.N}$${passwordParameters.r}$${passwordParameters.p}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export async function verifyPassword(password, encodedHash) {
  if (typeof password !== "string" || typeof encodedHash !== "string") return false;
  const [algorithm, n, r, p, saltHex, hashHex] = encodedHash.split("$");
  if (algorithm !== "scrypt" || !saltHex || !hashHex) return false;
  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  if (salt.length !== 16 || expected.length !== 64) return false;
  const derived = await scrypt(password, salt, expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024
  });
  return timingSafeEqual(derived, expected);
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    active: Boolean(user.active),
    createdAt: user.created_at
  };
}

function publicCustomer(customer) {
  if (!customer) return null;
  return {
    id: customer.id,
    name: customer.name,
    email: customer.email,
    role: "customer",
    active: Boolean(customer.active),
    createdAt: customer.created_at
  };
}

function duplicateEmailError(error) {
  if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
    throw inputError("An account with this email already exists.", 409);
  }
  throw error;
}

export function createAuthRepository(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'technician', 'viewer')),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS users_active_role_idx ON users(active, role);
    CREATE TABLE IF NOT EXISTS customer_accounts (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL
    );
  `);

  const findByEmail = database.prepare("SELECT * FROM users WHERE email = ? COLLATE NOCASE");
  const findById = database.prepare("SELECT * FROM users WHERE id = ?");
  const findCustomerByEmail = database.prepare("SELECT * FROM customer_accounts WHERE email = ? COLLATE NOCASE");
  const findCustomerById = database.prepare("SELECT * FROM customer_accounts WHERE id = ?");

  function setupRequired() {
    return database.prepare("SELECT COUNT(*) AS count FROM users").get().count === 0;
  }

  function getById(id) {
    return publicUser(findById.get(id));
  }

  function getCustomerById(id) {
    return publicCustomer(findCustomerById.get(id));
  }

  function list() {
    return database.prepare("SELECT id, name, email, role, active, created_at FROM users ORDER BY name, id")
      .all().map(publicUser);
  }

  function listAccounts() {
    const staff = list().map(account => ({ ...account, accountType: "staff" }));
    const customers = database.prepare(`
      SELECT id, name, email, active, created_at
      FROM customer_accounts ORDER BY name, id
    `).all().map(account => ({ ...publicCustomer(account), accountType: "customer" }));
    return [...staff, ...customers].sort((left, right) =>
      left.name.localeCompare(right.name) || left.id - right.id || left.accountType.localeCompare(right.accountType));
  }

  function listTechnicians() {
    return database.prepare(`
      SELECT id, name
      FROM users
      WHERE role = 'technician' AND active = 1
      ORDER BY name, id
    `).all();
  }

  async function createAccount(input, role) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw inputError("Account details must be a JSON object.");
    }
    if (!allowedRoles.has(role)) throw inputError("Role is not supported.");
    const name = validateName(input.name);
    const email = normalizeEmail(input.email);
    const passwordHash = await hashPassword(validatePassword(input.password));
    const createdAt = new Date().toISOString();
    const insert = database.transaction(() => {
      if (role === "admin" && database.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count >= 2) {
        throw inputError("Only two Super Administrator accounts are allowed.", 409);
      }
      if (findCustomerByEmail.get(email)) {
        throw inputError("An account with this email already exists.", 409);
      }
      try {
        const result = database.prepare(`
          INSERT INTO users (name, email, password_hash, role, created_at)
          VALUES (?, ?, ?, ?, ?)
        `).run(name, email, passwordHash, role, createdAt);
        return publicUser(findById.get(result.lastInsertRowid));
      } catch (error) {
        duplicateEmailError(error);
      }
    });
    return insert();
  }

  async function createFirstAdmin(input) {
    if (!setupRequired()) throw inputError("Initial administrator setup is already complete.", 409);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw inputError("Account details must be a JSON object.");
    }
    const name = validateName(input.name);
    const email = normalizeEmail(input.email);
    const passwordHash = await hashPassword(validatePassword(input.password));
    const insert = database.transaction(() => {
      if (!setupRequired()) throw inputError("Initial administrator setup is already complete.", 409);
      if (findCustomerByEmail.get(email)) {
        throw inputError("An account with this email already exists.", 409);
      }
      const result = database.prepare(`
        INSERT INTO users (name, email, password_hash, role, created_at)
        VALUES (?, ?, ?, 'admin', ?)
      `).run(name, email, passwordHash, new Date().toISOString());
      return publicUser(findById.get(result.lastInsertRowid));
    });
    try {
      return insert();
    } catch (error) {
      duplicateEmailError(error);
    }
  }

  async function createUser(input) {
    const role = input?.role;
    return createAccount(input, role);
  }

  async function createCustomerAccount(input) {
    if (setupRequired()) throw inputError("Customer sign-up is unavailable until system setup is complete.", 409);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw inputError("Account details must be a JSON object.");
    }
    const name = validateName(input.name);
    const email = normalizeEmail(input.email);
    const passwordHash = await hashPassword(validateCustomerPin(input.password));
    const insert = database.transaction(() => {
      if (setupRequired()) throw inputError("Customer sign-up is unavailable until system setup is complete.", 409);
      if (findByEmail.get(email)) throw inputError("An account with this email already exists.", 409);
      try {
        const result = database.prepare(`
          INSERT INTO customer_accounts (name, email, password_hash, created_at)
          VALUES (?, ?, ?, ?)
        `).run(name, email, passwordHash, new Date().toISOString());
        return publicCustomer(findCustomerById.get(result.lastInsertRowid));
      } catch (error) {
        duplicateEmailError(error);
      }
    });
    return insert();
  }

  async function updateUser(idInput, input, actingUserId) {
    const id = validateAccountId(idInput);
    const actorId = validateAccountId(actingUserId);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw inputError("Account details must be a JSON object.");
    }
    const name = validateName(input.name);
    const email = normalizeEmail(input.email);
    const role = input.role;
    if (!allowedRoles.has(role)) throw inputError("Role is not supported.");
    if (typeof input.active !== "boolean") throw inputError("Account active must be true or false.");
    const passwordHash = input.password === undefined || input.password === null || input.password === ""
      ? null
      : await hashPassword(validatePassword(input.password));

    const update = database.transaction(() => {
      const current = findById.get(id);
      if (!current) throw inputError("Account was not found.", 404);
      if (id === actorId && (
        role !== current.role || input.active !== Boolean(current.active) || passwordHash
      )) {
        throw inputError("You cannot change your own role, active status, or password here.", 409);
      }
      if (findCustomerByEmail.get(email)) throw inputError("An account with this email already exists.", 409);

      const totalAdmins = database.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count;
      if (current.role !== "admin" && role === "admin" && totalAdmins >= 2) {
        throw inputError("Only two Super Administrator accounts are allowed.", 409);
      }
      const activeAdmins = database.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1").get().count;
      const wasActiveAdmin = current.role === "admin" && current.active === 1;
      const willBeActiveAdmin = role === "admin" && input.active;
      if (activeAdmins - Number(wasActiveAdmin) + Number(willBeActiveAdmin) < 1) {
        throw inputError("At least one active Super Administrator must remain.", 409);
      }

      try {
        if (passwordHash) {
          database.prepare(`
            UPDATE users SET name = ?, email = ?, role = ?, active = ?, password_hash = ?
            WHERE id = ?
          `).run(name, email, role, Number(input.active), passwordHash, id);
        } else {
          database.prepare(`
            UPDATE users SET name = ?, email = ?, role = ?, active = ?
            WHERE id = ?
          `).run(name, email, role, Number(input.active), id);
        }
        return publicUser(findById.get(id));
      } catch (error) {
        duplicateEmailError(error);
      }
    });
    return update();
  }

  async function updateCustomerAccount(idInput, input) {
    const id = validateAccountId(idInput);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw inputError("Account details must be a JSON object.");
    }
    const name = validateName(input.name);
    const email = normalizeEmail(input.email);
    if (typeof input.active !== "boolean") throw inputError("Account active must be true or false.");
    const passwordHash = input.password === undefined || input.password === null || input.password === ""
      ? null
      : await hashPassword(validateCustomerPin(input.password));

    const update = database.transaction(() => {
      if (!findCustomerById.get(id)) throw inputError("Customer account was not found.", 404);
      if (findByEmail.get(email)) throw inputError("An account with this email already exists.", 409);
      if (database.prepare(`
        SELECT 1 FROM customer_accounts WHERE email = ? COLLATE NOCASE AND id <> ?
      `).get(email, id)) {
        throw inputError("An account with this email already exists.", 409);
      }
      if (passwordHash) {
        database.prepare(`
          UPDATE customer_accounts SET name = ?, email = ?, active = ?, password_hash = ?
          WHERE id = ?
        `).run(name, email, Number(input.active), passwordHash, id);
      } else {
        database.prepare(`
          UPDATE customer_accounts SET name = ?, email = ?, active = ?
          WHERE id = ?
        `).run(name, email, Number(input.active), id);
      }
      return publicCustomer(findCustomerById.get(id));
    });
    return update();
  }

  function deleteUser(idInput, actingUserId) {
    const id = validateAccountId(idInput);
    const actorId = validateAccountId(actingUserId);
    const remove = database.transaction(() => {
      const current = findById.get(id);
      if (!current) throw inputError("Account was not found.", 404);
      if (id === actorId) throw inputError("You cannot delete your own account.", 409);
      if (current.role === "admin" && current.active) {
        const activeAdmins = database.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1").get().count;
        if (activeAdmins <= 1) throw inputError("At least one active Super Administrator must remain.", 409);
      }
      database.prepare("DELETE FROM users WHERE id = ?").run(id);
      return { deleted: true, id };
    });
    return remove();
  }

  function deleteCustomerAccount(idInput) {
    const id = validateAccountId(idInput);
    const remove = database.transaction(() => {
      const result = database.prepare("DELETE FROM customer_accounts WHERE id = ?").run(id);
      if (result.changes === 0) throw inputError("Customer account was not found.", 404);
      return { deleted: true, id };
    });
    return remove();
  }

  async function authenticate(emailInput, passwordInput) {
    const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
    const user = email ? findByEmail.get(email) : null;
    const hash = user?.password_hash || (dummyPasswordHash ||= await hashPassword("invalid-login-timing-placeholder"));
    const valid = await verifyPassword(typeof passwordInput === "string" ? passwordInput : "", hash);
    if (!user || !user.active || !valid) return null;
    return publicUser(user);
  }

  async function authenticateCustomer(emailInput, passwordInput) {
    const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
    const customer = email ? findCustomerByEmail.get(email) : null;
    const hash = customer?.password_hash || (dummyPasswordHash ||= await hashPassword("invalid-login-timing-placeholder"));
    const valid = await verifyPassword(typeof passwordInput === "string" ? passwordInput : "", hash);
    if (!customer || !customer.active || !valid) return null;
    return publicCustomer(customer);
  }

  return {
    setupRequired, getById, getCustomerById, list, listAccounts, listTechnicians,
    createFirstAdmin, createUser, createCustomerAccount, updateUser, updateCustomerAccount,
    deleteUser, deleteCustomerAccount, authenticate, authenticateCustomer
  };
}
