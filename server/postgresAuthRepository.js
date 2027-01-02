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

function validateStaffPhone(phone, role) {
  const required = role === "admin" || role === "technician";
  if (typeof phone !== "string") {
    if (!required && (phone === undefined || phone === null || phone === "")) return "";
    throw inputError("Phone number is required for administrator and technician accounts.");
  }
  const normalized = phone.trim();
  if (required && !normalized) {
    throw inputError("Phone number is required for administrator and technician accounts.");
  }
  if (normalized.length > 40) throw inputError("Phone number must be 40 characters or fewer.");
  return normalized;
}

function validatePassword(password) {
  if (typeof password !== "string" || password.length < 12 || password.length > 128) {
    throw inputError("Password must be between 12 and 128 characters.");
  }
  return password;
}

function validateCustomerUsername(username) {
  if (typeof username !== "string" || username.trim().length < 3 || username.trim().length > 254
    || /\s/.test(username.trim())) {
    throw inputError("Username must be between 3 and 254 characters and contain no spaces.");
  }
  return username.trim().toLowerCase();
}

function validateCustomerPin(pin) {
  if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) {
    throw inputError("Customer PIN must be exactly four numeric digits.");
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
    phone: user.phone || "",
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
    username: customer.username ?? customer.email,
    studentRecordId: customer.student_record_id ?? customer.studentRecordId ?? null,
    studentName: customer.student_name ?? customer.studentName ?? "",
    role: "customer",
    active: Boolean(customer.active),
    createdAt: customer.created_at
  };
}

function duplicateAccountError(error) {
  if (error.code === "23505") {
    if (error.constraint === "customer_accounts_student_record_unique_idx") {
      throw inputError("This student already has a customer account assigned.", 409);
    }
    throw inputError("An account with this username already exists.", 409);
  }
  throw error;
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
      "SELECT id, name, email, phone, role, active, created_at FROM users ORDER BY name, id"
    );
    return rows.map(publicUser);
  }

  async function listAccounts() {
    const { rows } = await database.query(`
      SELECT id, name, email, phone, role, active, created_at,
        NULL::integer AS student_record_id, NULL::text AS username,
        NULL::text AS student_name, 'staff' AS account_type
      FROM users
      UNION ALL
      SELECT ca.id, ca.name, ca.email, NULL::text AS phone, 'customer' AS role, ca.active, ca.created_at,
        ca.student_record_id, ca.username, s.full_name AS student_name, 'customer' AS account_type
      FROM customer_accounts ca
      LEFT JOIN students s ON s.id = ca.student_record_id
      ORDER BY name, id, account_type
    `);
    return rows.map(row => row.account_type === "customer"
      ? { ...publicCustomer(row), accountType: "customer" }
      : { ...publicUser(row), accountType: "staff" });
  }

  async function listTechnicians() {
    const { rows } = await database.query(`
      SELECT id, name FROM users
      WHERE role = 'technician' AND active = TRUE
      ORDER BY name, id
    `);
    return rows;
  }

  async function listRepairAssignees() {
    const { rows } = await database.query(`
      SELECT id, name, role FROM users
      WHERE role IN ('admin', 'technician') AND active = TRUE AND BTRIM(phone) <> ''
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

  async function findCustomerByUsername(username) {
    const { rows } = await database.query(
      "SELECT * FROM customer_accounts WHERE LOWER(username) = LOWER($1)",
      [username]
    );
    return rows[0];
  }

  async function findLoginIdentity(identifier) {
    const username = typeof identifier === "string" ? identifier.trim().toLowerCase() : "";
    if (!username) return null;
    const user = await findStaffByEmail(username);
    if (user) return {
      id: user.id, name: user.name, role: user.role, phone: user.phone || "", accountType: "staff"
    };
    const customer = await findCustomerByUsername(username);
    return customer
      ? { id: customer.id, name: customer.name, role: "customer", phone: "", accountType: "customer" }
      : null;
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
    const phone = validateStaffPhone(input.phone, role);
    const passwordHash = await hashPassword(validatePassword(input.password));
    try {
      return await database.transaction(async () => {
        await lockAccountChanges();
        if (role === "admin") {
          const { rows } = await database.query("SELECT COUNT(*)::integer AS count FROM users WHERE role = 'admin'");
          if (rows[0].count >= 2) throw inputError("Only two Super Administrator accounts are allowed.", 409);
        }
        if (await findCustomerByUsername(email)) {
          throw inputError("An account with this email already exists.", 409);
        }
        const { rows } = await database.query(`
          INSERT INTO users (name, email, phone, password_hash, role, created_at)
          VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING *
        `, [name, email, phone, passwordHash, role, new Date().toISOString()]);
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
    const phone = validateStaffPhone(input.phone, "admin");
    const passwordHash = await hashPassword(validatePassword(input.password));
    try {
      return await database.transaction(async () => {
        await lockAccountChanges();
        if (!(await setupRequired())) throw inputError("Initial administrator setup is already complete.", 409);
        if (await findCustomerByUsername(email)) {
          throw inputError("An account with this email already exists.", 409);
        }
        const { rows } = await database.query(`
          INSERT INTO users (name, email, phone, password_hash, role, created_at)
          VALUES ($1, $2, $3, $4, 'admin', $5)
          RETURNING *
        `, [name, email, phone, passwordHash, new Date().toISOString()]);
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
    const username = validateCustomerUsername(input.username);
    const name = username;
    const studentRecordId = input.studentRecordId == null || input.studentRecordId === ""
      ? null
      : validateAccountId(input.studentRecordId);
    const passwordHash = await hashPassword(validateCustomerPin(input.password));
    try {
      return await database.transaction(async () => {
        await lockAccountChanges();
        if (await setupRequired()) {
          throw inputError("Customer sign-up is unavailable until system setup is complete.", 409);
        }
        if (await findStaffByEmail(username) || await findCustomerByUsername(username)) {
          throw inputError("An account with this username already exists.", 409);
        }
        if (studentRecordId !== null) {
          const { rows: studentRows } = await database.query("SELECT 1 FROM students WHERE id = $1", [studentRecordId]);
          if (!studentRows[0]) throw inputError("Choose an existing student.");
        }
        const { rows } = await database.query(`
          INSERT INTO customer_accounts (name, email, username, password_hash, created_at, student_record_id)
          VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING *
        `, [name, username, username, passwordHash, new Date().toISOString(), studentRecordId]);
        return publicCustomer(rows[0]);
      });
    } catch (error) {
      duplicateAccountError(error);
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
    const phone = validateStaffPhone(input.phone, role);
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
        if (await findCustomerByUsername(email)) throw inputError("An account with this email already exists.", 409);
        if (role === "viewer" || !input.active) {
          const { rows: assignedRows } = await database.query(
            "SELECT 1 FROM repair_tickets WHERE technician_user_id = $1 LIMIT 1",
            [id]
          );
          if (assignedRows.length) {
            throw inputError("Reassign this staff member's repair tickets before changing their role or deactivating the account.", 409);
          }
        }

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

        const values = [name, email, phone, role, input.active, id];
        const passwordClause = passwordHash ? ", password_hash = $7" : "";
        if (passwordHash) values.push(passwordHash);
        const { rows } = await database.query(`
          UPDATE users SET name = $1, email = $2, phone = $3, role = $4, active = $5${passwordClause}
          WHERE id = $6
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
    const username = validateCustomerUsername(input.username);
    const requestedName = typeof input.name === "string" && input.name.trim()
      ? validateName(input.name)
      : null;
    const requestedStudentRecordId = input.studentRecordId === undefined
      ? undefined
      : input.studentRecordId == null || input.studentRecordId === ""
        ? null
        : validateAccountId(input.studentRecordId);
    if (typeof input.active !== "boolean") throw inputError("Account active must be true or false.");
    const passwordHash = input.password === undefined || input.password === null || input.password === ""
      ? null
      : await hashPassword(validateCustomerPin(input.password));

    try {
      return await database.transaction(async () => {
        await lockAccountChanges();
        const { rows: currentRows } = await database.query(
          "SELECT id, name, student_record_id FROM customer_accounts WHERE id = $1 FOR UPDATE",
          [id]
        );
        if (!currentRows[0]) throw inputError("Customer account was not found.", 404);
        const name = requestedName || currentRows[0].name;
        const studentRecordId = requestedStudentRecordId === undefined
          ? currentRows[0].student_record_id ?? null
          : requestedStudentRecordId;
        if (await findStaffByEmail(username)) throw inputError("An account with this username already exists.", 409);
        const { rows: duplicateRows } = await database.query(`
          SELECT 1 FROM customer_accounts
          WHERE LOWER(username) = LOWER($1) AND id <> $2
        `, [username, id]);
        if (duplicateRows.length) throw inputError("An account with this username already exists.", 409);
        if (studentRecordId !== null) {
          const { rows: studentRows } = await database.query("SELECT 1 FROM students WHERE id = $1", [studentRecordId]);
          if (!studentRows[0]) throw inputError("Choose an existing student.");
          const { rows: assignedRows } = await database.query(`
            SELECT 1 FROM customer_accounts
            WHERE student_record_id = $1 AND id <> $2
          `, [studentRecordId, id]);
          if (assignedRows.length) throw inputError("This student already has a customer account assigned.", 409);
        }

        const values = passwordHash
          ? [name, username, username, input.active, id, passwordHash, studentRecordId]
          : [name, username, username, input.active, id, studentRecordId];
        const passwordClause = passwordHash ? ", password_hash = $6" : "";
        const studentClause = passwordHash ? "$7" : "$6";
        const { rows } = await database.query(`
          UPDATE customer_accounts SET name = $1, email = $2, username = $3, active = $4${passwordClause},
            student_record_id = ${studentClause}
          WHERE id = $5
          RETURNING *
        `, values);
        return publicCustomer(rows[0]);
      });
    } catch (error) {
      duplicateAccountError(error);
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
      const { rows: assignedRows } = await database.query(
        "SELECT 1 FROM repair_tickets WHERE technician_user_id = $1 LIMIT 1",
        [id]
      );
      if (assignedRows.length) {
        throw inputError("Reassign this staff member's repair tickets before deleting the account.", 409);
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
    const username = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
    const customer = username ? await findCustomerByUsername(username) : null;
    const hash = customer?.password_hash || (dummyPasswordHash ||= await hashPassword("invalid-login-timing-placeholder"));
    const valid = await verifyPassword(typeof passwordInput === "string" ? passwordInput : "", hash);
    if (!customer || !customer.active || !valid) return null;
    return publicCustomer(customer);
  }

  return {
    setupRequired, getById, getCustomerById, findLoginIdentity, list, listAccounts, listTechnicians, listRepairAssignees,
    createFirstAdmin, createUser, createCustomerAccount, updateUser, updateCustomerAccount,
    deleteUser, deleteCustomerAccount, authenticate, authenticateCustomer
  };
}
