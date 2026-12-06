import { Hono } from 'hono'
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import type { AppContext } from '../../bootstrap.js'

function sessionKey(cookie?: string): string | null {
  const part = cookie?.split(';').map(v => v.trim()).find(v => v.startsWith('opendocuments_session='))
  if (!part) return null
  try { return decodeURIComponent(part.slice('opendocuments_session='.length)) } catch { return null }
}

export function billingRoutes(ctx: AppContext) {
  const app = new Hono()

  // The account API uses an HttpOnly cookie, so reject cross-origin browser
  // mutations. Non-browser webhook clients do not use this route.
  app.use('/api/v1/account/*', async (c, next) => {
    if (c.req.method !== 'POST') return next()
    const configuredUrl = process.env.JIGO_APP_URL
    const requestOrigin = c.req.header('Origin')
    let expectedOrigin = ''
    try { expectedOrigin = configuredUrl ? new URL(configuredUrl).origin : '' } catch { expectedOrigin = '' }
    if (!expectedOrigin || !requestOrigin || requestOrigin !== expectedOrigin) {
      return c.json({ error: 'Request origin is not allowed.' }, 403)
    }
    await next()
  })

  app.get('/api/v1/account/subscription', (c) => {
    const raw = sessionKey(c.req.header('Cookie'))
    const auth = raw ? ctx.apiKeyManager.validate(raw) : null
    if (!auth) return c.json({ error: 'Authentication required' }, 401)
    const customer = ctx.db.get<{ id: string }>(
      "SELECT id FROM customer_accounts WHERE id = ? AND status = 'active'",
      [auth.record.userId],
    )
    if (!customer) return c.json({ error: 'A signed-in Jigo customer account is required.' }, 401)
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
    const subscribedPlan = active && ['free', 'premium', 'professional'].includes(refreshed.plan)
      ? refreshed.plan
      : 'free'
    const plan = subscribedPlan
    const usageDate = new Date().toISOString().slice(0, 10)
    const usage = ctx.db.get<{ request_count: number }>(
      'SELECT request_count FROM customer_ai_usage WHERE account_id = ? AND usage_date = ?',
      [auth.record.userId, usageDate],
    )
    const configuredLimit = (name: string, fallback: number) => {
      const value = Number.parseInt(process.env[name] || '', 10)
      return Number.isSafeInteger(value) && value > 0 ? value : fallback
    }
    const aiLimit = plan === 'free'
      ? configuredLimit('JIGO_FREE_AI_DAILY_LIMIT', 20)
      : plan === 'premium'
        ? configuredLimit('JIGO_PREMIUM_AI_DAILY_LIMIT', 200)
        : configuredLimit('JIGO_PROFESSIONAL_AI_DAILY_LIMIT', 1000)
    const aiUsed = usage?.request_count ?? 0
    const resetsAt = new Date(Date.UTC(
      new Date().getUTCFullYear(),
      new Date().getUTCMonth(),
      new Date().getUTCDate() + 1,
    )).toISOString()
    const adsEnabled = plan === 'free' && process.env.JIGO_ADS_ENABLED === 'true'
    const entitlements = {
      ads: plan === 'free',
      adsEnabled,
      aiUsage: plan === 'free' ? 'basic' : plan === 'premium' ? 'higher' : 'highest',
      informationSources: plan === 'free' ? 'basic' : 'expanded',
      advancedSearchAndOrganization: plan !== 'free',
      savedKnowledge: plan !== 'free',
      documentAnalysis: plan === 'professional',
      teamCollaboration: plan === 'professional',
      prioritySupport: plan === 'professional',
    }
    return c.json({
      plan, status: active ? refreshed.status : (refreshed?.status ?? 'active'),
      currentPeriodStart: refreshed?.current_period_start ?? null,
      currentPeriodEnd: refreshed?.current_period_end ?? null,
      cancelAtPeriodEnd: Boolean(refreshed?.cancel_at_period_end),
      aiUsage: { used: aiUsed, limit: aiLimit, remaining: Math.max(0, aiLimit - aiUsed), resetsAt },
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
    // Never mark a paid subscription cancelled locally while the payment
    // provider may continue collecting renewals. Provider-side cancellation
    // must be confirmed before this record is changed.
    return c.json({ error: 'Provider-side cancellation is not configured yet. No cancellation was submitted.' }, 501)
  })


  // Payment orders are recorded in test mode only. A successful test order
  // never changes subscription entitlements; live checkout/webhooks are not wired.
  app.post('/api/v1/account/payment-orders', async (c) => {
    const raw = sessionKey(c.req.header('Cookie'))
    const auth = raw ? ctx.apiKeyManager.validate(raw) : null
    if (!auth) return c.json({ error: 'Authentication required' }, 401)
    const customer = ctx.db.get<{ id: string }>(
      "SELECT id FROM customer_accounts WHERE id = ? AND status = 'active'",
      [auth.record.userId],
    )
    if (!customer) return c.json({ error: 'An active Jigo customer account is required.' }, 401)

    const body = await c.req.json<{ plan?: unknown; idempotencyKey?: unknown }>().catch(() => null)
    if (!body) return c.json({ error: 'Invalid payment order request.' }, 400)
    const plan = body.plan === 'premium' || body.plan === 'professional' ? body.plan : null
    if (!plan) return c.json({ error: 'Choose Premium or Professional.' }, 400)
    const key = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : ''
    if (!/^[A-Za-z0-9._:-]{8,100}$/.test(key)) {
      return c.json({ error: 'A valid idempotencyKey (8–100 characters) is required.' }, 400)
    }

    const existing = ctx.db.get<{
      id: string; plan: string; status: string; amount_minor: number; currency: string;
      provider: string; mode: string; created_at: string;
    }>(
      'SELECT id, plan, status, amount_minor, currency, provider, mode, created_at FROM payment_orders WHERE account_id = ? AND idempotency_key = ?',
      [customer.id, key],
    )
    if (existing) return c.json({ order: existing, reused: true })

    const priceVariable = plan === 'premium' ? 'JIGO_PREMIUM_PRICE_MINOR' : 'JIGO_PROFESSIONAL_PRICE_MINOR'
    const amount = Number.parseInt(process.env[priceVariable] || '', 10)
    const currency = (process.env.JIGO_PAYMENT_CURRENCY || '').toUpperCase()
    if (!Number.isSafeInteger(amount) || amount <= 0 || !/^[A-Z]{3}$/.test(currency)) {
      return c.json({ error: 'Payment pricing is not configured. No order was created.' }, 503)
    }

    const id = randomUUID()
    const now = new Date().toISOString()
    ctx.db.run(
      "INSERT INTO payment_orders (id, account_id, plan, provider, mode, status, amount_minor, currency, idempotency_key, created_at, updated_at) VALUES (?, ?, ?, 'paygate_to', 'test', 'pending', ?, ?, ?, ?, ?)",
      [id, customer.id, plan, amount, currency, key, now, now],
    )
    return c.json({
      order: { id, plan, provider: 'paygate_to', mode: 'test', status: 'pending', amountMinor: amount, currency, createdAt: now },
      checkoutEnabled: false,
      message: 'Order recorded for integration testing. No payment was taken and no paid access was granted.',
    }, 201)
  })

  app.get('/api/v1/account/payment-orders', (c) => {
    const raw = sessionKey(c.req.header('Cookie'))
    const auth = raw ? ctx.apiKeyManager.validate(raw) : null
    if (!auth) return c.json({ error: 'Authentication required' }, 401)
    const customer = ctx.db.get<{ id: string }>(
      "SELECT id FROM customer_accounts WHERE id = ? AND status = 'active'",
      [auth.record.userId],
    )
    if (!customer) return c.json({ error: 'An active Jigo customer account is required.' }, 401)
    const orders = ctx.db.all<{
      id: string; plan: string; provider: string; mode: string; status: string;
      amount_minor: number; currency: string; created_at: string; updated_at: string;
    }>(
      'SELECT id, plan, provider, mode, status, amount_minor, currency, created_at, updated_at FROM payment_orders WHERE account_id = ? ORDER BY created_at DESC LIMIT 50',
      [customer.id],
    )
    return c.json({ orders })
  })


  // Test-only signed webhook contract. This is JIGO's internal adapter shape,
  // not a claim that it matches PayGate.to's production signature format.
  app.post('/api/v1/webhooks/paygate-to', async (c) => {
    if (process.env.JIGO_PAYGATE_WEBHOOK_MODE !== 'test') {
      return c.json({ error: 'Payment notifications are disabled until the provider adapter is configured.' }, 503)
    }
    const secret = process.env.JIGO_PAYGATE_WEBHOOK_SECRET
    if (!secret || secret.length < 32) {
      return c.json({ error: 'Test webhook verification is not configured.' }, 503)
    }
    const rawBody = await c.req.text()
    if (rawBody.length > 16_384) return c.json({ error: 'Webhook payload is too large.' }, 413)
    const supplied = c.req.header('X-Jigo-Signature') || ''
    const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest()
    const suppliedBytes = /^[a-f0-9]{64}$/i.test(supplied) ? Buffer.from(supplied, 'hex') : Buffer.alloc(0)
    if (suppliedBytes.length !== expected.length || !timingSafeEqual(suppliedBytes, expected)) {
      return c.json({ error: 'Invalid webhook signature.' }, 401)
    }

    let event: {
      eventId?: unknown; type?: unknown; orderId?: unknown;
      amountMinor?: unknown; currency?: unknown; providerReference?: unknown;
    }
    try { event = JSON.parse(rawBody) as typeof event } catch {
      return c.json({ error: 'Invalid JSON payload.' }, 400)
    }
    if (
      typeof event.eventId !== 'string' || !/^[A-Za-z0-9._:-]{8,160}$/.test(event.eventId) ||
      !['payment.succeeded', 'payment.failed', 'payment.refunded'].includes(String(event.type)) ||
      typeof event.orderId !== 'string' ||
      !Number.isSafeInteger(event.amountMinor) || (event.amountMinor as number) <= 0 ||
      typeof event.currency !== 'string' || !/^[A-Z]{3}$/.test(event.currency) ||
      (event.providerReference !== undefined && (typeof event.providerReference !== 'string' || event.providerReference.length > 200))
    ) return c.json({ error: 'Invalid payment event fields.' }, 400)

    const result = ctx.db.transaction(() => {
      const prior = ctx.db.get<{ id: string }>(
        'SELECT id FROM payment_webhook_events WHERE provider = ? AND provider_event_id = ?',
        ['paygate_to', event.eventId as string],
      )
      if (prior) return { duplicate: true, accepted: true }

      const order = ctx.db.get<{
        id: string; status: string; mode: string; amount_minor: number; currency: string;
      }>(
        'SELECT id, status, mode, amount_minor, currency FROM payment_orders WHERE id = ? AND provider = ?',
        [event.orderId as string, 'paygate_to'],
      )
      const eventType = event.type as string
      const matches = order && order.mode === 'test' &&
        order.amount_minor === event.amountMinor && order.currency === event.currency
      const transitionAllowed = matches && (
        (eventType === 'payment.succeeded' && order.status === 'pending') ||
        (eventType === 'payment.failed' && order.status === 'pending') ||
        (eventType === 'payment.refunded' && order.status === 'succeeded')
      )
      const eventRowId = randomUUID()
      const payloadHash = createHash('sha256').update(rawBody).digest('hex')
      ctx.db.run(
        'INSERT INTO payment_webhook_events (id, provider, provider_event_id, payment_order_id, event_type, payload_sha256, processing_status) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [eventRowId, 'paygate_to', event.eventId as string, order?.id ?? null, eventType, payloadHash, transitionAllowed ? 'processed' : 'rejected'],
      )
      if (!transitionAllowed || !order) return { duplicate: false, accepted: false }
      const nextStatus = eventType === 'payment.succeeded' ? 'succeeded'
        : eventType === 'payment.failed' ? 'failed' : 'refunded'
      ctx.db.run(
        'UPDATE payment_orders SET status = ?, provider_reference = COALESCE(?, provider_reference), updated_at = ? WHERE id = ? AND status = ? AND mode = ?',
        [nextStatus, typeof event.providerReference === 'string' ? event.providerReference : null, new Date().toISOString(), order.id, order.status, 'test'],
      )
      return { duplicate: false, accepted: true, status: nextStatus }
    })

    if (result.duplicate) return c.json({ accepted: true, duplicate: true })
    if (!result.accepted) return c.json({ accepted: false, error: 'Event does not match a pending test order or valid status transition.' }, 409)
    return c.json({ accepted: true, duplicate: false, status: result.status, entitlementsChanged: false })
  })

  return app
}
