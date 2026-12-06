-- JIGO payment ledger. This records orders only; no provider checkout or entitlement activation.
CREATE TABLE IF NOT EXISTS payment_orders (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  plan TEXT NOT NULL CHECK (plan IN ('premium', 'professional')),
  provider TEXT NOT NULL DEFAULT 'paygate_to',
  mode TEXT NOT NULL DEFAULT 'test' CHECK (mode IN ('test', 'live')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  idempotency_key TEXT NOT NULL,
  provider_reference TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(account_id, idempotency_key),
  UNIQUE(provider, provider_reference)
);
CREATE INDEX IF NOT EXISTS idx_payment_orders_created
  ON payment_orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_orders_account
  ON payment_orders(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_orders_status
  ON payment_orders(status, created_at DESC);
