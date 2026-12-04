import { Hono } from 'hono'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { AppContext } from '../../bootstrap.js'

function sessionKey(cookie?: string): string | null {
  const part = cookie?.split(';').map(v => v.trim()).find(v => v.startsWith('opendocuments_session='))
  if (!part) return null
  try { return decodeURIComponent(part.slice('opendocuments_session='.length)) } catch { return null }
}

function constantTimeTextEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export function billingRoutes(ctx: AppContext) {
  const app = new Hono()

  app.get('/api/v1/account/subscription', (c) => {
    const raw = sessionKey(c.req.header('Cookie'))
    const auth = raw ? ctx.apiKeyManager.validate(raw) : null
    if (!auth) return c.json({ error: 'Authentication required' }, 401)
    const row = ctx.db.get<{
      plan: string; status: string; current_period_start: string | null;
      current_period_end: string | null; cancel_at_period_end: number;
    }>(
      'SELECT plan, status, current_period_start, current_period_end, cancel_at_period_end FROM customer_subscriptions WHERE account_id = ? ORDER BY created_at DESC LIMIT 1',
      [auth.record.userId],
    )
    if (row && row.cancel_at_period_end && row.current_period_end && Date.parse(row.current_period_end) <= Date.now()) {
      ctx.db.run(
        "UPDATE customer_subscriptions SET status = 'expired', updated_at = ? WHERE account_id = ? AND status IN ('active', 'trialing') AND cancel_at_period_end = 1 AND current_period_end <= ?",
        [new Date().toISOString(), auth.record.userId, new Date().toISOString()],
      )
    }
    const refreshed = ctx.db.get<{ plan: string; status: string; current_period_start: string | null; current_period_end: string | null; cancel_at_period_end: number }>(
      'SELECT plan, status, current_period_start, current_period_end, cancel_at_period_end FROM customer_subscriptions WHERE account_id = ? ORDER BY created_at DESC LIMIT 1',
      [auth.record.userId],
    ) || row
    const active = refreshed && ['active', 'trialing'].includes(refreshed.status)
    const plan = active ? refreshed.plan : 'free'
    const entitlements = {
      ads: plan === 'free',
      aiUsage: plan === 'free' ? 'basic' : plan === 'premium' ? 'higher' : 'highest',
      informationSources: plan === 'free' ? 'basic' : 'expanded',
      advancedSearchAndOrganization: plan !== 'free',
      savedKnowledge: plan !== 'free',
      documentAnalysis: plan === 'professional',
      teamCollaboration: plan === 'professional',
      prioritySupport: plan === 'professional',
    }
    return c.json({
      plan, status: active ? row.status : 'active',
      currentPeriodStart: row?.current_period_start ?? null,
      currentPeriodEnd: row?.current_period_end ?? null,
      cancelAtPeriodEnd: Boolean(row?.cancel_at_period_end),
      entitlements,
    })
  })

  app.post('/api/v1/account/subscription/cancel', (c) => {
    const raw = sessionKey(c.req.header('Cookie'))
    const auth = raw ? ctx.apiKeyManager.validate(raw) : null
    if (!auth) return c.json({ error: 'Authentication required' }, 401)
    const row = ctx.db.get<{ id: string; plan: string; provider_subscription_id: string | null }>(
      "SELECT id, plan, provider_subscription_id FROM customer_subscriptions WHERE account_id = ? AND status IN ('active', 'trialing') ORDER BY created_at DESC LIMIT 1",
      [auth.record.userId],
    )
    if (!row || row.plan === 'free') return c.json({ error: 'No paid subscription to cancel.' }, 409)
    if (row.provider_subscription_id) {
      return c.json({ error: 'This provider subscription must be cancelled through the payment provider. No cancellation was submitted.' }, 501)
    }
    ctx.db.run(
      "UPDATE customer_subscriptions SET cancel_at_period_end = 1, updated_at = ? WHERE id = ?",
      [new Date().toISOString(), row.id],
    )
    return c.json({ cancelAtPeriodEnd: true })
  })

  // Flutterwave webhook: only signed successful USD payments can grant paid access.
  // The secret hash is configured in the provider dashboard and never sent to clients.
  app.post('/webhooks/flutterwave', async (c) => {
    const secret = process.env.FLUTTERWAVE_WEBHOOK_SECRET
    const apiSecret = process.env.FLUTTERWAVE_SECRET_KEY
    if (!secret || !apiSecret) return c.json({ error: 'Webhook verification is not configured.' }, 503)
    const signature = c.req.header('verif-hash')
    if (!signature || !constantTimeTextEqual(signature, secret)) {
      return c.json({ error: 'Invalid webhook signature.' }, 401)
    }

    const payload = await c.req.json<{
      event?: unknown;
      data?: {
        id?: unknown; status?: unknown; amount?: unknown; currency?: unknown;
        customer?: { email?: unknown }; meta?: { plan?: unknown };
        subscription_id?: unknown; tx_ref?: unknown;
      };
    }>().catch(() => null)
    const data = payload?.data
    if (!payload || !data || typeof data.id !== 'number' && typeof data.id !== 'string') {
      return c.json({ error: 'Invalid webhook payload.' }, 400)
    }

    const eventName = typeof payload.event === 'string' ? payload.event : 'unknown'
    const eventId = String(data.id)
    const inserted = randomBytes(16).toString('hex')
    try {
      ctx.db.run(
        'INSERT INTO payment_webhook_events (id, provider, provider_event_id, event_type) VALUES (?, ?, ?, ?)',
        [inserted, 'flutterwave', eventId, eventName],
      )
    } catch {
      // A duplicate event is acknowledged but never processed twice.
      return c.json({ received: true, duplicate: true })
    }

    if (eventName !== 'charge.completed' || data.status !== 'successful') {
      ctx.db.run('UPDATE payment_webhook_events SET processed_at = ? WHERE id = ?', [new Date().toISOString(), inserted])
      return c.json({ received: true, ignored: true })
    }

    // Verify transaction independently with Flutterwave; never grant access from
    // webhook JSON alone, even when the dashboard signature is valid.
    const verifyResponse = await fetch(`https://api.flutterwave.com/v3/transactions/${encodeURIComponent(eventId)}/verify`, {
      headers: { Authorization: `Bearer ${apiSecret}`, Accept: 'application/json' },
    }).catch(() => null)
    if (!verifyResponse?.ok) {
      ctx.db.run('DELETE FROM payment_webhook_events WHERE id = ?', [inserted])
      return c.json({ error: 'Could not verify payment transaction.' }, 503)
    }
    const verifiedPayload = await verifyResponse.json().catch(() => null) as {
      data?: { id?: unknown; status?: unknown; amount?: unknown; currency?: unknown;
        customer?: { email?: unknown }; meta?: { plan?: unknown }; tx_ref?: unknown }
    } | null
    const verified = verifiedPayload?.data
    if (!verified || String(verified.id) !== eventId || verified.status !== 'successful') {
      ctx.db.run('UPDATE payment_webhook_events SET processed_at = ? WHERE id = ?', [new Date().toISOString(), inserted])
      return c.json({ received: true, ignored: true })
    }

    const email = typeof verified.customer?.email === 'string' ? verified.customer.email.trim().toLowerCase() : ''
    const plan = verified.meta?.plan
    const expectedAmount = plan === 'premium' ? 15 : plan === 'professional' ? 30 : 0
    if (!email || !expectedAmount || Number(verified.amount) !== expectedAmount || verified.currency !== 'USD') {
      ctx.db.run('UPDATE payment_webhook_events SET processed_at = ? WHERE id = ?', [new Date().toISOString(), inserted])
      return c.json({ received: true, ignored: true })
    }

    const account = ctx.db.get<{ id: string }>(
      "SELECT id FROM customer_accounts WHERE email_normalized = ? AND status = 'active'",
      [email],
    )
    if (!account) {
      ctx.db.run('UPDATE payment_webhook_events SET processed_at = ? WHERE id = ?', [new Date().toISOString(), inserted])
      return c.json({ received: true, ignored: true })
    }

    const now = new Date()
    const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
    const subscriptionId = randomBytes(16).toString('hex')
    ctx.db.transaction(() => {
      ctx.db.run(
        "UPDATE customer_subscriptions SET status = 'expired', updated_at = ? WHERE account_id = ? AND status IN ('active', 'trialing')",
        [now.toISOString(), account.id],
      )
      ctx.db.run(
        `INSERT INTO customer_subscriptions
          (id, account_id, plan, status, provider, provider_customer_id, provider_subscription_id,
           current_period_start, current_period_end, cancel_at_period_end, created_at, updated_at)
         VALUES (?, ?, ?, 'active', 'flutterwave', ?, ?, ?, ?, 0, ?, ?)`,
        [subscriptionId, account.id, plan, email, data.subscription_id == null ? null : String(data.subscription_id),
          now.toISOString(), periodEnd.toISOString(), now.toISOString(), now.toISOString()],
      )
      ctx.db.run('UPDATE payment_webhook_events SET processed_at = ? WHERE id = ?', [now.toISOString(), inserted])
    })
    return c.json({ received: true })
  })

  return app
}
