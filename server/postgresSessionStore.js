import session from "express-session";

export class PostgresSessionStore extends session.Store {
  constructor(database, { cleanupIntervalMs = 60 * 60 * 1000 } = {}) {
    super();
    this.database = database;
    this.cleanupTimer = cleanupIntervalMs > 0
      ? setInterval(() => {
        this.database.query("DELETE FROM sessions WHERE expire <= NOW()")
          .catch(error => console.error("Could not remove expired sessions.", error));
      }, cleanupIntervalMs)
      : null;
    this.cleanupTimer?.unref();
  }

  get(sid, callback) {
    this.database.query(
      "SELECT sess, expire FROM sessions WHERE sid = $1",
      [sid]
    ).then(async ({ rows }) => {
      const stored = rows[0];
      if (!stored) return callback(null, null);
      if (new Date(stored.expire).getTime() <= Date.now()) {
        await this.database.query("DELETE FROM sessions WHERE sid = $1", [sid]);
        return callback(null, null);
      }
      callback(null, stored.sess);
    }).catch(callback);
  }

  set(sid, value, callback = () => {}) {
    const expiresAt = value.cookie?.expires
      ? new Date(value.cookie.expires)
      : new Date(Date.now() + (value.cookie?.maxAge || 8 * 60 * 60 * 1000));
    this.database.query(`
      INSERT INTO sessions (sid, sess, expire) VALUES ($1, $2::jsonb, $3)
      ON CONFLICT (sid) DO UPDATE SET sess = EXCLUDED.sess, expire = EXCLUDED.expire
    `, [sid, JSON.stringify(value), expiresAt])
      .then(() => callback(null))
      .catch(callback);
  }

  destroy(sid, callback = () => {}) {
    this.database.query("DELETE FROM sessions WHERE sid = $1", [sid])
      .then(() => callback(null))
      .catch(callback);
  }

  touch(sid, value, callback = () => {}) {
    const expiresAt = value.cookie?.expires
      ? new Date(value.cookie.expires)
      : new Date(Date.now() + (value.cookie?.maxAge || 8 * 60 * 60 * 1000));
    this.database.query("UPDATE sessions SET expire = $1 WHERE sid = $2", [expiresAt, sid])
      .then(() => callback(null))
      .catch(callback);
  }

  async listAuthenticatedSessions() {
    const { rows } = await this.database.query(
      "SELECT sess, expire FROM sessions WHERE expire > NOW()"
    );
    const now = Date.now();
    return rows.map(row => {
      const storedSession = row.sess;
      const expiresAt = new Date(row.expire).getTime();
      const cookieExpiresAt = storedSession.cookie?.expires
        ? new Date(storedSession.cookie.expires).getTime()
        : expiresAt;
      return {
        userId: storedSession.userId ?? null,
        customerId: storedSession.customerId ?? null,
        loginAt: storedSession.loginAt || null,
        lastActivityAt: storedSession.lastActivityAt || null,
        expiresAt: Math.min(expiresAt, cookieExpiresAt)
      };
    }).filter(stored => stored.expiresAt > now && (stored.userId || stored.customerId));
  }

  destroySessionsForUser(userId) {
    return this.database.query("DELETE FROM sessions WHERE sess->>'userId' = $1", [String(userId)])
      .then(result => result.rowCount);
  }

  destroySessionsForCustomer(customerId) {
    return this.database.query("DELETE FROM sessions WHERE sess->>'customerId' = $1", [String(customerId)])
      .then(result => result.rowCount);
  }

  close() {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }
}
