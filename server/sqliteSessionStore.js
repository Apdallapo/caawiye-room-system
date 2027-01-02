import session from "express-session";

export class SQLiteSessionStore extends session.Store {
  constructor(database) {
    super();
    database.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        sid TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);
    `);
    this.database = database;
    this.getStatement = database.prepare("SELECT data, expires_at FROM sessions WHERE sid = ?");
    this.setStatement = database.prepare(`
      INSERT INTO sessions (sid, data, expires_at) VALUES (?, ?, ?)
      ON CONFLICT(sid) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at
    `);
    this.destroyStatement = database.prepare("DELETE FROM sessions WHERE sid = ?");
    this.touchStatement = database.prepare("UPDATE sessions SET expires_at = ? WHERE sid = ?");
  }

  get(sid, callback) {
    try {
      const stored = this.getStatement.get(sid);
      if (!stored) return callback(null, null);
      if (stored.expires_at <= Date.now()) {
        this.destroyStatement.run(sid);
        return callback(null, null);
      }
      callback(null, JSON.parse(stored.data));
    } catch (error) {
      callback(error);
    }
  }

  set(sid, value, callback = () => {}) {
    try {
      const expiresAt = value.cookie?.expires
        ? new Date(value.cookie.expires).getTime()
        : Date.now() + (value.cookie?.maxAge || 8 * 60 * 60 * 1000);
      this.setStatement.run(sid, JSON.stringify(value), expiresAt);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  destroy(sid, callback = () => {}) {
    try {
      this.destroyStatement.run(sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  touch(sid, value, callback = () => {}) {
    try {
      const expiresAt = value.cookie?.expires
        ? new Date(value.cookie.expires).getTime()
        : Date.now() + (value.cookie?.maxAge || 8 * 60 * 60 * 1000);
      this.touchStatement.run(expiresAt, sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  listAuthenticatedSessions() {
    const now = Date.now();
    return this.database.prepare("SELECT data, expires_at FROM sessions WHERE expires_at > ?")
      .all(now)
      .map(row => {
        const storedSession = JSON.parse(row.data);
        const cookieExpiresAt = storedSession.cookie?.expires
          ? new Date(storedSession.cookie.expires).getTime()
          : row.expires_at;
        return {
          userId: storedSession.userId ?? null,
          customerId: storedSession.customerId ?? null,
          loginAt: storedSession.loginAt || null,
          lastActivityAt: storedSession.lastActivityAt || null,
          expiresAt: Math.min(row.expires_at, cookieExpiresAt)
        };
      })
      .filter(stored => stored.expiresAt > now && (stored.userId || stored.customerId));
  }

  destroySessionsForUser(userId) {
    return this.destroySessions("userId", userId);
  }

  destroySessionsForCustomer(customerId) {
    return this.destroySessions("customerId", customerId);
  }

  destroySessions(accountField, accountId) {
    const remove = this.database.prepare("DELETE FROM sessions WHERE sid = ?");
    const revoke = this.database.transaction(() => {
      let count = 0;
      for (const row of this.database.prepare("SELECT sid, data FROM sessions").all()) {
        const storedSession = JSON.parse(row.data);
        if (storedSession[accountField] === accountId) count += remove.run(row.sid).changes;
      }
      return count;
    });
    return revoke();
  }
}
