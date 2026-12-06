import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHmac } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bootstrap, type AppContext } from '../../src/bootstrap.js'
import { createApp } from '../../src/http/app.js'

describe('JIGO payment order ledger', () => {
  let ctx: AppContext
  let app: ReturnType<typeof createApp>
  let tempDir: string
  let accountId: string
  let sessionKey: string
  const previous = {
    appUrl: process.env.JIGO_APP_URL,
    premium: process.env.JIGO_PREMIUM_PRICE_MINOR,
    professional: process.env.JIGO_PROFESSIONAL_PRICE_MINOR,
    currency: process.env.JIGO_PAYMENT_CURRENCY,
    webhookMode: process.env.JIGO_PAYGATE_WEBHOOK_MODE,
    webhookSecret: process.env.JIGO_PAYGATE_WEBHOOK_SECRET,
  }

  beforeEach(async () => {
    process.env.JIGO_APP_URL = 'https://jigo.example.test'
    process.env.JIGO_PREMIUM_PRICE_MINOR = '1200'
    process.env.JIGO_PROFESSIONAL_PRICE_MINOR = '2500'
    process.env.JIGO_PAYMENT_CURRENCY = 'USD'
    tempDir = mkdtempSync(join(tmpdir(), 'jigo-payments-test-'))
    ctx = await bootstrap({ dataDir: tempDir, configOverrides: { mode: 'team' } })
    app = createApp(ctx)
    const now = new Date().toISOString()
    accountId = crypto.randomUUID()
    ctx.db.run(
      "INSERT INTO customer_accounts (id, email, email_normalized, password_hash, status, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)",
      [accountId, 'payer@example.test', 'payer@example.test', 'test-hash', now, now, now],
    )
    const workspace = ctx.workspaceManager.list()[0]
    ctx.db.run(
      'INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      [workspace.id, accountId, 'admin', now],
    )
    sessionKey = ctx.apiKeyManager.create({
      name: 'jigo-payment-test-session',
      workspaceId: workspace.id,
      userId: accountId,
      role: 'admin',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }).rawKey
  })

  afterEach(async () => {
    await ctx.shutdown()
    rmSync(tempDir, { recursive: true, force: true })
    if (previous.appUrl === undefined) delete process.env.JIGO_APP_URL
    else process.env.JIGO_APP_URL = previous.appUrl
    if (previous.premium === undefined) delete process.env.JIGO_PREMIUM_PRICE_MINOR
    else process.env.JIGO_PREMIUM_PRICE_MINOR = previous.premium
    if (previous.professional === undefined) delete process.env.JIGO_PROFESSIONAL_PRICE_MINOR
    else process.env.JIGO_PROFESSIONAL_PRICE_MINOR = previous.professional
    if (previous.currency === undefined) delete process.env.JIGO_PAYMENT_CURRENCY
    else process.env.JIGO_PAYMENT_CURRENCY = previous.currency
    if (previous.webhookMode === undefined) delete process.env.JIGO_PAYGATE_WEBHOOK_MODE
    else process.env.JIGO_PAYGATE_WEBHOOK_MODE = previous.webhookMode
    if (previous.webhookSecret === undefined) delete process.env.JIGO_PAYGATE_WEBHOOK_SECRET
    else process.env.JIGO_PAYGATE_WEBHOOK_SECRET = previous.webhookSecret
  })

  it('creates a pending test order without granting a paid subscription', async () => {
    const response = await app.request('/api/v1/account/payment-orders', {
      method: 'POST',
      headers: {
        Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}`,
        Origin: 'https://jigo.example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ plan: 'premium', idempotencyKey: 'premium-order-0001' }),
    })
    expect(response.status).toBe(201)
    const body = await response.json()
    expect(body).toMatchObject({
      checkoutEnabled: false,
      order: { plan: 'premium', provider: 'paygate_to', mode: 'test', status: 'pending', amountMinor: 1200, currency: 'USD' },
    })
    expect(body.message).toContain('No payment was taken')
    const subscription = ctx.db.get<{ plan: string }>(
      'SELECT plan FROM customer_subscriptions WHERE account_id = ? ORDER BY created_at DESC LIMIT 1',
      [accountId],
    )
    expect(subscription?.plan ?? 'free').toBe('free')
  })

  it('reuses an order for the same idempotency key', async () => {
    const request = () => app.request('/api/v1/account/payment-orders', {
      method: 'POST',
      headers: {
        Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}`,
        Origin: 'https://jigo.example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ plan: 'professional', idempotencyKey: 'professional-order-001' }),
    })
    const first = await request()
    const second = await request()
    expect(first.status).toBe(201)
    expect(second.status).toBe(200)
    const firstBody = await first.json()
    const secondBody = await second.json()
    expect(secondBody.reused).toBe(true)
    expect(secondBody.order.id).toBe(firstBody.order.id)
    expect(ctx.db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM payment_orders WHERE account_id = ?',
      [accountId],
    )?.count).toBe(1)
  })

  it('lists only the signed-in customer payment orders', async () => {
    const created = await app.request('/api/v1/account/payment-orders', {
      method: 'POST',
      headers: {
        Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}`,
        Origin: 'https://jigo.example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ plan: 'premium', idempotencyKey: 'premium-order-list-01' }),
    })
    expect(created.status).toBe(201)

    // A different customer's order must never appear in this account's history.
    const otherAccountId = crypto.randomUUID()
    const now = new Date().toISOString()
    ctx.db.run(
      "INSERT INTO customer_accounts (id, email, email_normalized, password_hash, status, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)",
      [otherAccountId, 'other-payer@example.test', 'other-payer@example.test', 'test-hash', now, now, now],
    )
    ctx.db.run(
      "INSERT INTO payment_orders (id, account_id, plan, provider, mode, status, amount_minor, currency, idempotency_key, created_at, updated_at) VALUES (?, ?, 'professional', 'paygate_to', 'test', 'pending', 2500, 'USD', ?, ?, ?)",
      [crypto.randomUUID(), otherAccountId, 'other-customer-order-01', now, now],
    )

    const listed = await app.request('/api/v1/account/payment-orders', {
      headers: { Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}` },
    })
    expect(listed.status).toBe(200)
    const body = await listed.json()
    expect(body.orders).toHaveLength(1)
    expect(body.orders[0]).toMatchObject({ plan: 'premium', provider: 'paygate_to', mode: 'test', status: 'pending' })
  })

  it('rejects unauthenticated and invalid order requests', async () => {
    const anonymous = await app.request('/api/v1/account/payment-orders', {
      method: 'POST',
      headers: { Origin: 'https://jigo.example.test', 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: 'premium', idempotencyKey: 'anonymous-order-01' }),
    })
    expect(anonymous.status).toBe(401)
    const invalid = await app.request('/api/v1/account/payment-orders', {
      method: 'POST',
      headers: {
        Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}`,
        Origin: 'https://jigo.example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ plan: 'free', idempotencyKey: 'invalid-order-01' }),
    })
    expect(invalid.status).toBe(400)
  })
  it('rejects unsigned or incorrectly signed payment notifications', async () => {
    process.env.JIGO_PAYGATE_WEBHOOK_MODE = 'test'
    process.env.JIGO_PAYGATE_WEBHOOK_SECRET = 'a-test-secret-that-is-at-least-thirty-two-characters'
    const response = await app.request('/api/v1/webhooks/paygate-to', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Jigo-Signature': '0'.repeat(64) },
      body: JSON.stringify({ eventId: 'event-invalid-001', type: 'payment.succeeded', orderId: 'missing-order', amountMinor: 1200, currency: 'USD' }),
    })
    expect(response.status).toBe(401)
  })

  it('processes a signed test event once and rejects replay without granting entitlements', async () => {
    process.env.JIGO_PAYGATE_WEBHOOK_MODE = 'test'
    process.env.JIGO_PAYGATE_WEBHOOK_SECRET = 'a-test-secret-that-is-at-least-thirty-two-characters'
    const created = await app.request('/api/v1/account/payment-orders', {
      method: 'POST',
      headers: { Cookie: 'opendocuments_session=' + encodeURIComponent(sessionKey), Origin: 'https://jigo.example.test', 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: 'premium', idempotencyKey: 'premium-webhook-order-01' }),
    })
    expect(created.status).toBe(201)
    const createdBody = await created.json()
    const payload = JSON.stringify({ eventId: 'event-payment-001', type: 'payment.succeeded', orderId: createdBody.order.id, amountMinor: 1200, currency: 'USD', providerReference: 'test-provider-ref-001' })
    const signature = createHmac('sha256', process.env.JIGO_PAYGATE_WEBHOOK_SECRET).update(payload, 'utf8').digest('hex')
    const send = () => app.request('/api/v1/webhooks/paygate-to', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Jigo-Signature': signature }, body: payload })
    const first = await send()
    expect(first.status, await first.clone().text()).toBe(200)
    expect(await first.json()).toMatchObject({ accepted: true, duplicate: false, status: 'succeeded', entitlementsChanged: false })
    const replay = await send()
    expect(replay.status).toBe(200)
    expect(await replay.json()).toMatchObject({ accepted: true, duplicate: true })
    expect(ctx.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM payment_webhook_events WHERE provider_event_id = ?', ['event-payment-001'])?.count).toBe(1)
    const subscription = ctx.db.get<{ plan: string }>('SELECT plan FROM customer_subscriptions WHERE account_id = ? ORDER BY created_at DESC LIMIT 1', [accountId])
    expect(subscription?.plan ?? 'free').toBe('free')
  })
})
