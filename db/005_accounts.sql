-- PR #32 local accounts and server sessions. Additive only.
-- Auth tables are global (not keyed by app.owner_key) and have no tenant RLS:
-- the API must read sessions before it knows the tenant.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA public;

CREATE TABLE IF NOT EXISTS accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username citext NOT NULL UNIQUE CHECK (username::text ~ '^[a-z0-9_]{3,32}$'),
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  password_changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  csrf_secret text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  ip_hash text,
  user_agent_hash text
);

CREATE INDEX IF NOT EXISTS sessions_account_idx ON sessions(account_id) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_key text PRIMARY KEY,
  fail_count integer NOT NULL DEFAULT 0 CHECK (fail_count >= 0),
  window_start timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'garageledger_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON accounts, sessions, login_attempts TO garageledger_app;
  END IF;
END $$;

INSERT INTO schema_migrations(filename) VALUES ('005_accounts.sql')
ON CONFLICT (filename) DO NOTHING;

COMMIT;
