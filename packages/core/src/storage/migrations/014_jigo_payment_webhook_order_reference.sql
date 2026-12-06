-- Forward-compatible addition for databases where migration 013 was already applied.
ALTER TABLE payment_webhook_events
  ADD COLUMN payment_order_id TEXT REFERENCES payment_orders(id) ON DELETE SET NULL;
