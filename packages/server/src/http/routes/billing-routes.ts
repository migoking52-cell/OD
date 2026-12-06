import { Hono } from 'hono'
import { randomUUID } from 'node:crypto'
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

    const body = await c.req.json<{ plan?: unknown; idempotencyKey?: unknown }>().catch(() => ({}))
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

  return app
}
