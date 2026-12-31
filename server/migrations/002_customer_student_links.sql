ALTER TABLE customer_accounts
  ADD COLUMN username TEXT;

UPDATE customer_accounts
SET username = LOWER(email)
WHERE username IS NULL;

ALTER TABLE customer_accounts
  ALTER COLUMN username SET NOT NULL;

CREATE UNIQUE INDEX customer_accounts_username_lower_idx
  ON customer_accounts (LOWER(username));

ALTER TABLE customer_accounts
  ADD COLUMN student_record_id INTEGER REFERENCES students(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX customer_accounts_student_record_unique_idx
  ON customer_accounts(student_record_id);
