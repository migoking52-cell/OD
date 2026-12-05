import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bootstrap, type AppContext } from '../src/bootstrap.js'
import { consumeCustomerAiRequest } from '../src/http/customer-entitlements.js'
import { checkConnectorEntitlement } from '../src/http/customer-entitlement-plans.js'

describe('customer AI entitlements', () => {
  let ctx: AppContext
  let tempDir: string
  const originalFreeLimit = process.env.JIGO_FREE_AI_DAILY_LIMIT
  const originalPremiumLimit = process.env.JIGO_PREMIUM_AI_DAILY_LIMIT

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'jigo-entitlements-test-'))
    ctx = await bootstrap({ dataDir: tempDir, configOverrides: { mode: 'team' } })
    process.env.JIGO_FREE_AI_DAILY_LIMIT = '2'
    process.env.JIGO_PREMIUM_AI_DAILY_LIMIT = '3'
  })

  afterEach(async () => {
    await ctx.shutdown()
    rmSync(tempDir, { recursive: true, force: true })
    if (originalFreeLimit === undefined) delete process.env.JIGO_FREE_AI_DAILY_LIMIT
    else process.env.JIGO_FREE_AI_DAILY_LIMIT = originalFreeLimit
    if (originalPremiumLimit === undefined) delete process.env.JIGO_PREMIUM_AI_DAILY_LIMIT
    else process.env.JIGO_PREMIUM_AI_DAILY_LIMIT = originalPremiumLimit
  })

  function createCustomer(plan: 'free' | 'premium' | 'professional' = 'free', status = 'active') {
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    ctx.db.run(
      "INSERT INTO customer_accounts (id, email, email_normalized, password_hash, status, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)",
      [id, `${id}@example.test`, `${id}@example.test`, 'test-hash', now, now, now],
    )
    ctx.db.run(
      'INSERT INTO customer_subscriptions (id, account_id, plan, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), id, plan, status, now, now],
    )
    return id
  }

  it('allows the configured Free daily limit and rejects the next request', () => {
    const id = createCustomer('free')
    expect(consumeCustomerAiRequest(ctx, id)).toMatchObject({ isCustomer: true, allowed: true, used: 1, limit: 2, remaining: 1 })
    expect(consumeCustomerAiRequest(ctx, id)).toMatchObject({ isCustomer: true, allowed: true, used: 2, limit: 2, remaining: 0 })
    expect(consumeCustomerAiRequest(ctx, id)).toMatchObject({ isCustomer: true, allowed: false, used: 2, limit: 2, remaining: 0 })
  })

  it('uses the paid plan quota only when its subscription is active', () => {
    const premium = createCustomer('premium', 'active')
    expect(consumeCustomerAiRequest(ctx, premium)).toMatchObject({ plan: 'premium', allowed: true, limit: 3, used: 1 })
    const pastDue = createCustomer('professional', 'past_due')
    expect(consumeCustomerAiRequest(ctx, pastDue)).toMatchObject({ plan: 'free', limit: 2, used: 1 })
  })

  it('does not apply customer quotas to unrelated API-key users', () => {
    expect(consumeCustomerAiRequest(ctx, 'existing-workspace-user')).toMatchObject({
      isCustomer: false, allowed: true, limit: 0,
    })
  })
  it('enforces connected-source limits by plan and ignores deleted connectors', () => {
    const workspaceId = ctx.workspaceManager.list()[0].id
    const free = createCustomer('free')
    const premium = createCustomer('premium')
    const professional = createCustomer('professional')
    const addConnector = (id: string, name: string, deletedAt: string | null = null) => {
      ctx.db.run(
        'INSERT INTO connectors (id, workspace_id, name, type, config, deleted_at) VALUES (?, ?, ?, ?, ?, ?)',
        [id, workspaceId, name, 'test', '{}', deletedAt],
      )
    }

    addConnector(crypto.randomUUID(), 'free-source')
    expect(checkConnectorEntitlement(ctx, free, workspaceId)).toMatchObject({ isCustomer: true, allowed: false, plan: 'free', used: 1, limit: 1 })

    for (let i = 0; i < 5; i++) addConnector(crypto.randomUUID(), `premium-source-${i}`)
    expect(checkConnectorEntitlement(ctx, premium, workspaceId)).toMatchObject({ isCustomer: true, allowed: false, plan: 'premium', used: 6, limit: 5 })

    for (let i = 0; i < 14; i++) addConnector(crypto.randomUUID(), `professional-source-${i}`)
    addConnector(crypto.randomUUID(), 'deleted-source', new Date().toISOString())
    expect(checkConnectorEntitlement(ctx, professional, workspaceId)).toMatchObject({ isCustomer: true, allowed: true, plan: 'professional', used: 20, limit: 20 })
  })

})
