import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bootstrap, type AppContext } from '../../src/bootstrap.js'
import { createApp } from '../../src/http/app.js'

describe('Jigo subscription and advertising entitlements', () => {
  let ctx: AppContext
  let app: ReturnType<typeof createApp>
  let tempDir: string
  const originalAdsEnabled = process.env.JIGO_ADS_ENABLED

  beforeEach(async () => {
    delete process.env.JIGO_ADS_ENABLED
    tempDir = mkdtempSync(join(tmpdir(), 'jigo-billing-test-'))
    ctx = await bootstrap({ dataDir: tempDir, configOverrides: { mode: 'team' } })
    app = createApp(ctx)
  })

  afterEach(async () => {
    await ctx.shutdown()
    rmSync(tempDir, { recursive: true, force: true })
    if (originalAdsEnabled === undefined) delete process.env.JIGO_ADS_ENABLED
    else process.env.JIGO_ADS_ENABLED = originalAdsEnabled
  })

  function createCustomer(plan: 'free' | 'premium' | 'professional') {
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    ctx.db.run(
      "INSERT INTO customer_accounts (id, email, email_normalized, password_hash, status, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)",
      [id, `${id}@example.test`, `${id}@example.test`, 'test-hash', now, now, now],
    )
    ctx.db.run(
      "INSERT INTO customer_subscriptions (id, account_id, plan, status, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?)",
      [crypto.randomUUID(), id, plan, now, now],
    )
    const workspace = ctx.workspaceManager.list()[0]
    const key = ctx.apiKeyManager.create({ name: 'jigo-browser-session', workspaceId: workspace.id, userId: id, role: 'member' }).rawKey
    return key
  }

  it('reports Free advertising eligibility separately from ad delivery', async () => {
    const key = createCustomer('free')
    const response = await app.request('/api/v1/account/subscription', {
      headers: { Cookie: `opendocuments_session=${encodeURIComponent(key)}` },
    })
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.plan).toBe('free')
    expect(body.entitlements).toMatchObject({ ads: true, adsEnabled: false })
  })

  it('allows ad delivery only when explicitly enabled for Free accounts', async () => {
    process.env.JIGO_ADS_ENABLED = 'true'
    const key = createCustomer('free')
    const response = await app.request('/api/v1/account/subscription', {
      headers: { Cookie: `opendocuments_session=${encodeURIComponent(key)}` },
    })
    expect((await response.json()).entitlements).toMatchObject({ ads: true, adsEnabled: true })
  })

  it('keeps Premium and Professional subscriptions ad-free even when ad delivery is enabled', async () => {
    process.env.JIGO_ADS_ENABLED = 'true'
    for (const plan of ['premium', 'professional'] as const) {
      const key = createCustomer(plan)
      const response = await app.request('/api/v1/account/subscription', {
        headers: { Cookie: `opendocuments_session=${encodeURIComponent(key)}` },
      })
      expect(response.status).toBe(200)
      expect((await response.json()).entitlements).toMatchObject({ ads: false, adsEnabled: false })
    }
  })
})
