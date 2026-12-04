-- Daily AI request accounting for jigo customer plans.
CREATE TABLE IF NOT EXISTS customer_ai_usage (
  account_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  usage_date TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (account_id, usage_date)
);
CREATE INDEX IF NOT EXISTS idx_customer_ai_usage_date ON customer_ai_usage(usage_date);
