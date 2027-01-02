import { randomUUID } from "node:crypto";

export function createLoginMonitoringRepository(database) {
  const isPostgres = database.dialect === "postgres";
  if (!isPostgres) {
    database.exec(`
      CREATE TABLE IF NOT EXISTS login_activity (
        id TEXT PRIMARY KEY,
        account_id INTEGER,
        account_type TEXT NOT NULL CHECK (account_type IN ('staff', 'customer')),
        user_name TEXT,
        user_role TEXT,
        result TEXT NOT NULL CHECK (result IN ('successful', 'failed')),
        ip_address TEXT,
        created_at TEXT NOT NULL,
        logout_at TEXT
      );
      CREATE INDEX IF NOT EXISTS login_activity_created_idx ON login_activity(created_at DESC);
      CREATE INDEX IF NOT EXISTS login_activity_account_idx ON login_activity(account_type, account_id, created_at DESC);
    `);
  }

  function execute(sql, values = []) {
    return isPostgres
      ? database.query(sql, values)
      : Promise.resolve(database.prepare(sql).run(...values));
  }

  async function rows(sql, values = []) {
    return isPostgres
      ? (await database.query(sql, values)).rows
      : database.prepare(sql).all(...values);
  }

  async function recordLogin({ accountId, accountType, name, role, result, ipAddress, createdAt }) {
    const id = randomUUID();
    const values = [id, accountId, accountType, name, role, result, ipAddress, createdAt];
    await execute(isPostgres
      ? `INSERT INTO login_activity
          (id, account_id, account_type, user_name, user_role, result, ip_address, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`
      : `INSERT INTO login_activity
          (id, account_id, account_type, user_name, user_role, result, ip_address, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, values);
    return id;
  }

  async function recordLogout(id, logoutAt) {
    await execute(isPostgres
      ? "UPDATE login_activity SET logout_at = $1 WHERE id = $2 AND result = 'successful' AND logout_at IS NULL"
      : "UPDATE login_activity SET logout_at = ? WHERE id = ? AND result = 'successful' AND logout_at IS NULL",
    isPostgres ? [logoutAt, id] : [logoutAt, id]);
  }

  async function getOverview(accounts) {
    const sinceToday = new Date();
    sinceToday.setUTCHours(0, 0, 0, 0);
    const sinceWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const sinceMonth = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const sinceTrend = new Date(sinceToday.getTime() - 29 * 24 * 60 * 60 * 1000);
    const dateColumn = isPostgres ? "((created_at AT TIME ZONE 'UTC')::date)::text" : "date(created_at)";

    const [totals, periods, grouped, trend, history] = await Promise.all([
      rows(`
        SELECT COUNT(*) AS total,
          SUM(CASE WHEN result = 'successful' THEN 1 ELSE 0 END) AS successful,
          SUM(CASE WHEN result = 'failed' THEN 1 ELSE 0 END) AS failed
        FROM login_activity
      `),
      rows(isPostgres
        ? `SELECT
            COUNT(*) FILTER (WHERE result = 'successful' AND created_at >= $1::timestamptz) AS daily,
            COUNT(*) FILTER (WHERE result = 'successful' AND created_at >= $2::timestamptz) AS weekly,
            COUNT(*) FILTER (WHERE result = 'successful' AND created_at >= $3::timestamptz) AS monthly
          FROM login_activity`
        : `SELECT
            SUM(CASE WHEN result = 'successful' AND created_at >= ? THEN 1 ELSE 0 END) AS daily,
            SUM(CASE WHEN result = 'successful' AND created_at >= ? THEN 1 ELSE 0 END) AS weekly,
            SUM(CASE WHEN result = 'successful' AND created_at >= ? THEN 1 ELSE 0 END) AS monthly
          FROM login_activity`,
      [sinceToday.toISOString(), sinceWeek.toISOString(), sinceMonth.toISOString()]),
      rows(`
        SELECT account_id, account_type,
          SUM(CASE WHEN result = 'successful' THEN 1 ELSE 0 END) AS successful,
          SUM(CASE WHEN result = 'failed' THEN 1 ELSE 0 END) AS failed,
          MAX(CASE WHEN result = 'successful' THEN created_at ELSE NULL END) AS last_login_at
        FROM login_activity
        WHERE account_id IS NOT NULL
        GROUP BY account_type, account_id
      `),
      rows(isPostgres
        ? `SELECT ${dateColumn} AS day, COUNT(*) AS count
          FROM login_activity
          WHERE result = 'successful' AND created_at >= $1::timestamptz
          GROUP BY ${dateColumn} ORDER BY day`
        : `SELECT ${dateColumn} AS day, COUNT(*) AS count
          FROM login_activity
          WHERE result = 'successful' AND created_at >= ?
          GROUP BY ${dateColumn} ORDER BY day`,
      [sinceTrend.toISOString()]),
      rows(`
        SELECT id, account_id, account_type, user_name, user_role, result,
          ip_address, created_at, logout_at
        FROM login_activity
        ORDER BY created_at DESC, id DESC
        LIMIT 500
      `)
    ]);

    const accountByKey = new Map(accounts.map(account => [`${account.accountType}:${account.id}`, account]));
    const countByKey = new Map(grouped.map(row => [
      `${row.account_type}:${row.account_id}`,
      {
        successfulLoginCount: Number(row.successful || 0),
        failedLoginCount: Number(row.failed || 0),
        lastLoginAt: row.last_login_at
      }
    ]));
    const loginCountsByUser = accounts.map(account => ({
      id: account.id,
      name: account.name,
      role: account.role,
      phone: account.phone || "",
      ...(countByKey.get(`${account.accountType}:${account.id}`) || {
        successfulLoginCount: 0,
        failedLoginCount: 0,
        lastLoginAt: null
      })
    })).sort((left, right) => right.successfulLoginCount - left.successfulLoginCount
      || left.name.localeCompare(right.name));

    const total = totals[0] || {};
    const period = periods[0] || {};
    return {
      statistics: {
        totalRegisteredUsers: accounts.length,
        totalLoginAttempts: Number(total.total || 0),
        totalSuccessfulLoginAttempts: Number(total.successful || 0),
        failedLoginAttempts: Number(total.failed || 0),
        dailySuccessfulLogins: Number(period.daily || 0),
        weeklySuccessfulLogins: Number(period.weekly || 0),
        monthlySuccessfulLogins: Number(period.monthly || 0),
        dailyTrend: trend.map(item => ({ date: item.day, successfulLogins: Number(item.count) })),
        loginCountsByUser,
        mostFrequentLoginUsers: loginCountsByUser
          .filter(account => account.successfulLoginCount > 0)
          .slice(0, 10)
      },
      history: history.map(row => {
        const account = accountByKey.get(`${row.account_type}:${row.account_id}`);
        const logoutAt = row.logout_at || null;
        const elapsed = logoutAt
          ? new Date(logoutAt).getTime() - new Date(row.created_at).getTime()
          : null;
        return {
          id: row.id,
          userId: row.account_id,
          userName: row.user_name,
          role: row.user_role,
          phone: account?.phone || "",
          result: row.result,
          loginAt: row.created_at,
          ipAddress: row.ip_address,
          logoutAt,
          sessionDurationMs: Number.isFinite(elapsed) ? Math.max(0, elapsed) : null
        };
      })
    };
  }

  return { recordLogin, recordLogout, getOverview };
}
