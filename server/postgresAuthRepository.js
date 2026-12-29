import { randomBytes, scrypt as callbackScrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(callbackScrypt);
const passwordParameters = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const allowedRoles = new Set(["admin", "technician", "viewer"]);
const accountChangesLock = 719320242;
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
  if (error.code === "23505") {
    throw inputError("An account with this email already exists.", 409);
  }
  throw error;
}

export function createPostgresAuthRepository(database) {
  async function setupRequired() {
    const { rows } = await database.query("SELECT COUNT(*)::integer AS count FROM users");
    return rows[0].count === 0;
  }

  async function getById(id) {
    const { rows } = await database.query("SELECT * FROM users WHERE id = $1", [id]);
    return publicUser(rows[0]);
  }

  async function getCustomerById(id) {
    const { rows } = await database.query("SELECT * FROM customer_accounts WHERE id = $1", [id]);
    return publicCustomer(rows[0]);
  }

  async function list() {
    const { rows } = await database.query(
      "SELECT id, name, email, role, active, created_at FROM users ORDER BY name, id"
    );
    return rows.map(publicUser);
  }

  async function listAccounts() {
    const { rows } = await database.query(`
      SELECT id, name, email, role, active, created_at, 'staff' AS account_type
      FROM users
      UNION ALL
      SELECT id, name, email, 'customer' AS role, active, created_at, 'customer' AS account_type
      FROM customer_accounts
      ORDER BY name, id, account_type
    `);
    return rows.map(row => ({
      ...publicUser(row),
      accountType: row.account_type
    }));
  }

  async function listTechnicians() {
    const { rows } = await database.query(`
      SELECT id, name FROM users
      WHERE role = 'technician' AND active = TRUE
      ORDER BY name, id
    `);
    return rows;
  }

  async function findStaffByEmail(email) {
    const { rows } = await database.query(
      "SELECT * FROM users WHERE LOWER(email) = LOWER($1)",
      [email]
    );
    return rows[0];
  }

  async function findCustomerByEmail(email) {
    const { rows } = await database.query(
      "SELECT * FROM customer_accounts WHERE LOWER(email) = LOWER($1)",
      [email]
    );
    return rows[0];
  }

  async function lockAccountChanges() {
    await database.query("SELECT pg_advisory_xact_lock($1)", [accountChangesLock]);
  }

  async function createAccount(input, role) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw inputError("Account details must be a JSON object.");
    }
    if (!allowedRoles.has(role)) throw inputError("Role is not supported.");
    const name = validateName(input.name);
    const email = normalizeEmail(input.email);
    const passwordHash = await hashPassword(validatePassword(input.password));
    try {
      return await database.transaction(async () => {
        await lockAccountChanges();
        if (role === "admin") {
          const { rows } = await database.query("SELECT COUNT(*)::integer AS count FROM users WHERE role = 'admin'");
          if (rows[0].count >= 2) throw inputError("Only two Super Administrator accounts are allowed.", 409);
        }
        if (await findCustomerByEmail(email)) {
          throw inputError("An account with this email already exists.", 409);
        }
        const { rows } = await database.query(`
          INSERT INTO users (name, email, password_hash, role, created_at)
          VALUES ($1, $2, $3, $4, $5)
          RETURNING *
        `, [name, email, passwordHash, role, new Date().toISOString()]);
        return publicUser(rows[0]);
      });
    } catch (error) {
      duplicateEmailError(error);
    }
  }

  async function createFirstAdmin(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw inputError("Account details must be a JSON object.");
    }
    const name = validateName(input.name);
    const email = normalizeEmail(input.email);
    const passwordHash = await hashPassword(validatePassword(input.password));
    try {
      return await database.transaction(async () => {
        await lockAccountChanges();
        if (!(await setupRequired())) throw inputError("Initial administrator setup is already complete.", 409);
        if (await findCustomerByEmail(email)) {
          throw inputError("An account with this email already exists.", 409);
        }
        const { rows } = await database.query(`
          INSERT INTO users (name, email, password_hash, role, created_at)
          VALUES ($1, $2, $3, 'admin', $4)
          RETURNING *
        `, [name, email, passwordHash, new Date().toISOString()]);
        return publicUser(rows[0]);
      });
    } catch (error) {
      duplicateEmailError(error);
    }
  }

  async function createUser(input) {
    return createAccount(input, input?.role);
  }

  async function createCustomerAccount(input) {
    if (await setupRequired()) {
      throw inputError("Customer sign-up is unavailable until system setup is complete.", 409);
    }
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw inputError("Account details must be a JSON object.");
    }
    const name = validateName(input.name);
    const email = normalizeEmail(input.email);
    const passwordHash = await hashPassword(validateCustomerPin(input.password));
    try {
      return await database.transaction(async () => {
        await lockAccountChanges();
        if (await setupRequired()) {
          throw inputError("Customer sign-up is unavailable until system setup is complete.", 409);
        }
        if (await findStaffByEmail(email)) throw inputError("An account with this email already exists.", 409);
        const { rows } = await database.query(`
          INSERT INTO customer_accounts (name, email, password_hash, created_at)
          VALUES ($1, $2, $3, $4)
          RETURNING *
        `, [name, email, passwordHash, new Date().toISOString()]);
        return publicCustomer(rows[0]);
      });
    } catch (error) {
      duplicateEmailError(error);
    }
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

    try {
      return await database.transaction(async () => {
        await lockAccountChanges();
        const { rows: currentRows } = await database.query("SELECT * FROM users WHERE id = $1 FOR UPDATE", [id]);
        const current = currentRows[0];
        if (!current) throw inputError("Account was not found.", 404);
        if (id === actorId && (
          role !== current.role || input.active !== Boolean(current.active) || passwordHash
        )) {
          throw inputError("You cannot change your own role, active status, or password here.", 409);
        }
        if (await findCustomerByEmail(email)) throw inputError("An account with this email already exists.", 409);

        const { rows: totalRows } = await database.query(
          "SELECT COUNT(*)::integer AS count FROM users WHERE role = 'admin'"
        );
        if (current.role !== "admin" && role === "admin" && totalRows[0].count >= 2) {
          throw inputError("Only two Super Administrator accounts are allowed.", 409);
        }
        const { rows: activeRows } = await database.query(
          "SELECT COUNT(*)::integer AS count FROM users WHERE role = 'admin' AND active = TRUE"
        );
        const wasActiveAdmin = current.role === "admin" && current.active;
        const willBeActiveAdmin = role === "admin" && input.active;
        if (activeRows[0].count - Number(wasActiveAdmin) + Number(willBeActiveAdmin) < 1) {
          throw inputError("At least one active Super Administrator must remain.", 409);
        }

        const values = [name, email, role, input.active, id];
        const passwordClause = passwordHash ? ", password_hash = $6" : "";
        if (passwordHash) values.push(passwordHash);
        const { rows } = await database.query(`
          UPDATE users SET name = $1, email = $2, role = $3, active = $4${passwordClause}
          WHERE id = $5
          RETURNING *
        `, values);
        return publicUser(rows[0]);
      });
    } catch (error) {
      duplicateEmailError(error);
    }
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

    try {
      return await database.transaction(async () => {
        await lockAccountChanges();
        const { rows: currentRows } = await database.query(
          "SELECT id FROM customer_accounts WHERE id = $1 FOR UPDATE",
          [id]
        );
        if (!currentRows[0]) throw inputError("Customer account was not found.", 404);
        if (await findStaffByEmail(email)) throw inputError("An account with this email already exists.", 409);
        const { rows: duplicateRows } = await database.query(`
          SELECT 1 FROM customer_accounts
          WHERE LOWER(email) = LOWER($1) AND id <> $2
        `, [email, id]);
        if (duplicateRows.length) throw inputError("An account with this email already exists.", 409);

        const values = passwordHash
          ? [name, email, input.active, id, passwordHash]
          : [name, email, input.active, id];
        const passwordClause = passwordHash ? ", password_hash = $5" : "";
        const { rows } = await database.query(`
          UPDATE customer_accounts SET name = $1, email = $2, active = $3${passwordClause}
          WHERE id = $4
          RETURNING *
        `, values);
        return publicCustomer(rows[0]);
      });
    } catch (error) {
      duplicateEmailError(error);
    }
  }

  async function deleteUser(idInput, actingUserId) {
    const id = validateAccountId(idInput);
    const actorId = validateAccountId(actingUserId);
    return database.transaction(async () => {
      await lockAccountChanges();
      const { rows } = await database.query("SELECT * FROM users WHERE id = $1 FOR UPDATE", [id]);
      const current = rows[0];
      if (!current) throw inputError("Account was not found.", 404);
      if (id === actorId) throw inputError("You cannot delete your own account.", 409);
      if (current.role === "admin" && current.active) {
        const { rows: countRows } = await database.query(
          "SELECT COUNT(*)::integer AS count FROM users WHERE role = 'admin' AND active = TRUE"
        );
        if (countRows[0].count <= 1) throw inputError("At least one active Super Administrator must remain.", 409);
      }
      await database.query("DELETE FROM users WHERE id = $1", [id]);
      return { deleted: true, id };
    });
  }

  async function deleteCustomerAccount(idInput) {
    const id = validateAccountId(idInput);
    const { rowCount } = await database.query("DELETE FROM customer_accounts WHERE id = $1", [id]);
    if (rowCount === 0) throw inputError("Customer account was not found.", 404);
    return { deleted: true, id };
  }

  async function authenticate(emailInput, passwordInput) {
    const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
    const user = email ? await findStaffByEmail(email) : null;
    const hash = user?.password_hash || (dummyPasswordHash ||= await hashPassword("invalid-login-timing-placeholder"));
    const valid = await verifyPassword(typeof passwordInput === "string" ? passwordInput : "", hash);
    if (!user || !user.active || !valid) return null;
    return publicUser(user);
  }

  async function authenticateCustomer(emailInput, passwordInput) {
    const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
    const customer = email ? await findCustomerByEmail(email) : null;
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
