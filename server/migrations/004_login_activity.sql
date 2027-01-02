CREATE TABLE login_activity (
  id TEXT PRIMARY KEY,
  account_id INTEGER,
  account_type TEXT NOT NULL CHECK (account_type IN ('staff', 'customer')),
  user_name TEXT,
  user_role TEXT,
  result TEXT NOT NULL CHECK (result IN ('successful', 'failed')),
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  logout_at TIMESTAMPTZ
);
CREATE INDEX login_activity_created_idx ON login_activity(created_at DESC);
CREATE INDEX login_activity_account_idx ON login_activity(account_type, account_id, created_at DESC);
