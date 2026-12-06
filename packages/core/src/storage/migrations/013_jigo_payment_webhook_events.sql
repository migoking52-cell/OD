CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  payment_order_id TEXT,
  event_type TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL,
  processing_status TEXT NOT NULL CHECK (processing_status IN ('processed', 'rejected')),
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(provider, provider_event_id),
  FOREIGN KEY(payment_order_id) REFERENCES payment_orders(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_received
  ON payment_webhook_events(received_at DESC);
