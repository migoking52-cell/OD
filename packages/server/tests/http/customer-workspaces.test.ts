import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bootstrap, type AppContext } from '../../src/bootstrap.js'
import { createApp } from '../../src/http/app.js'

describe('Jigo customer workspace switching', () => {
  let ctx: AppContext
  let app: ReturnType<typeof createApp>
  let tempDir: string
  let accountId: string
  let firstWorkspaceId: string
  let secondWorkspaceId: string
  let sessionKey: string
  const previousAppUrl = process.env.JIGO_APP_URL

  beforeEach(async () => {
    process.env.JIGO_APP_URL = 'https://jigo.example.test'
    tempDir = mkdtempSync(join(tmpdir(), 'jigo-workspaces-test-'))
    ctx = await bootstrap({ dataDir: tempDir, configOverrides: { mode: 'team' } })
    app = createApp(ctx)

    const now = new Date().toISOString()
    accountId = crypto.randomUUID()
    ctx.db.run(
      "INSERT INTO customer_accounts (id, email, email_normalized, password_hash, status, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)",
      [accountId, 'member@example.test', 'member@example.test', 'test-hash', now, now, now],
    )

    const first = ctx.workspaceManager.list()[0]
    const second = ctx.workspaceManager.create('second-team', 'team')
    firstWorkspaceId = first.id
    secondWorkspaceId = second.id
    ctx.db.run(
      'INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      [firstWorkspaceId, accountId, 'admin', now],
    )
    ctx.db.run(
      'INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      [secondWorkspaceId, accountId, 'member', now],
    )
    sessionKey = ctx.apiKeyManager.create({
      name: 'jigo-browser-session',
      workspaceId: firstWorkspaceId,
      userId: accountId,
      role: 'admin',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }).rawKey
  })

  afterEach(async () => {
    await ctx.shutdown()
    rmSync(tempDir, { recursive: true, force: true })
    if (previousAppUrl === undefined) delete process.env.JIGO_APP_URL
    else process.env.JIGO_APP_URL = previousAppUrl
  })

  it('lists only workspaces the signed-in customer belongs to and marks the active workspace', async () => {
    const response = await app.request('/api/v1/account/workspaces', {
      headers: { Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}` },
    })

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.activeWorkspaceId).toBe(firstWorkspaceId)
    expect(body.workspaces).toHaveLength(2)
    expect(body.workspaces.map((workspace: { id: string }) => workspace.id)).toEqual(
      expect.arrayContaining([firstWorkspaceId, secondWorkspaceId]),
    )
  })

  it('rotates the browser session when switching to a workspace the customer belongs to', async () => {
    const response = await app.request('/api/v1/account/team/switch-workspace', {
      method: 'POST',
      headers: {
        Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}`,
        Origin: 'https://jigo.example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ workspaceId: secondWorkspaceId }),
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ switched: true, workspaceId: secondWorkspaceId })
    const cookie = response.headers.get('set-cookie')
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Strict')
    const rotatedKey = decodeURIComponent(cookie!.match(/opendocuments_session=([^;]+)/)![1])
    expect(ctx.apiKeyManager.validate(sessionKey)).toBeNull()
    expect(ctx.apiKeyManager.validate(rotatedKey)?.record.workspaceId).toBe(secondWorkspaceId)
  })

  it('rejects switching to a workspace without membership', async () => {
    const outsider = ctx.workspaceManager.create('outsider', 'team')
    const response = await app.request('/api/v1/account/team/switch-workspace', {
      method: 'POST',
      headers: {
        Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}`,
        Origin: 'https://jigo.example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ workspaceId: outsider.id }),
    })

    expect(response.status).toBe(403)
    expect(ctx.apiKeyManager.validate(sessionKey)).not.toBeNull()
  })

  it('rejects cross-origin workspace switch requests', async () => {
    const response = await app.request('/api/v1/account/team/switch-workspace', {
      method: 'POST',
      headers: {
        Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}`,
        Origin: 'https://attacker.example',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ workspaceId: secondWorkspaceId }),
    })

    expect(response.status).toBe(403)
    expect(ctx.apiKeyManager.validate(sessionKey)).not.toBeNull()
  })
  it('allows a signed-in non-member to accept an invitation sent to their verified email', async () => {
    const now = new Date().toISOString()
    const inviterId = accountId
    ctx.db.run(
      'INSERT INTO customer_subscriptions (id, account_id, plan, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), inviterId, 'professional', 'active', now, now],
    )

    const inviteeId = crypto.randomUUID()
    const inviteeEmail = 'invitee@example.test'
    ctx.db.run(
      "INSERT INTO customer_accounts (id, email, email_normalized, password_hash, status, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)",
      [inviteeId, inviteeEmail, inviteeEmail, 'test-hash', now, now, now],
    )
    const inviteeSession = ctx.apiKeyManager.create({
      name: 'jigo-invitee-session',
      workspaceId: firstWorkspaceId,
      userId: inviteeId,
      role: 'member',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }).rawKey
    const token = 'test-invitation-token-with-sufficient-length'
    ctx.db.run(
      'INSERT INTO customer_team_invitations (id, workspace_id, inviter_account_id, invitee_email, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), firstWorkspaceId, inviterId, inviteeEmail, createHash('sha256').update(token).digest('hex'), new Date(Date.now() + 60_000).toISOString()],
    )

    const response = await app.request('/api/v1/account/team/invitations/accept', {
      method: 'POST',
      headers: {
        Cookie: `opendocuments_session=${encodeURIComponent(inviteeSession)}`,
        Origin: 'https://jigo.example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token }),
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ joined: true })
    expect(ctx.db.get(
      'SELECT user_id FROM workspace_members WHERE workspace_id = ? AND user_id = ?',
      [firstWorkspaceId, inviteeId],
    )).toBeTruthy()
    const cookie = response.headers.get('set-cookie')
    expect(cookie).toContain('HttpOnly')
    const rotatedKey = decodeURIComponent(cookie!.match(/opendocuments_session=([^;]+)/)![1])
    expect(ctx.apiKeyManager.validate(inviteeSession)).toBeNull()
    expect(ctx.apiKeyManager.validate(rotatedKey)?.record.workspaceId).toBe(firstWorkspaceId)

    const replay = await app.request('/api/v1/account/team/invitations/accept', {
      method: 'POST',
      headers: {
        Cookie: `opendocuments_session=${encodeURIComponent(rotatedKey)}`,
        Origin: 'https://jigo.example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token }),
    })
    expect(replay.status).toBe(404)
  })

  it('rejects a session whose active workspace membership has been revoked without falling back', async () => {
    const unrelated = ctx.workspaceManager.create('unrelated', 'team')
    const staleSession = ctx.apiKeyManager.create({
      name: 'stale-workspace-session',
      workspaceId: unrelated.id,
      userId: accountId,
      role: 'admin',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }).rawKey

    const response = await app.request('/api/v1/account/workspaces', {
      headers: { Cookie: `opendocuments_session=${encodeURIComponent(staleSession)}` },
    })

    expect(response.status).toBe(401)
  })


  it('rejects saved-knowledge creation once the Premium account limit is reached', async () => {
    const now = new Date().toISOString()
    ctx.db.run(
      'INSERT INTO customer_subscriptions (id, account_id, plan, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), accountId, 'premium', 'active', now, now],
    )
    for (let index = 0; index < 100; index++) {
      ctx.db.run(
        'INSERT INTO customer_saved_knowledge (id, account_id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        [crypto.randomUUID(), accountId, `Saved item ${index}`, 'Existing saved content', now, now],
      )
    }

    const response = await app.request('/api/v1/account/saved-knowledge', {
      method: 'POST',
      headers: {
        Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}`,
        Origin: 'https://jigo.example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'One too many', content: 'This should be rejected.' }),
    })

    expect(response.status).toBe(429)
    expect(await response.json()).toMatchObject({ plan: 'premium', used: 100, limit: 100 })
    expect(ctx.db.get<{ count: number }>(
      'SELECT COUNT(*) as count FROM customer_saved_knowledge WHERE account_id = ?',
      [accountId],
    )?.count).toBe(100)
  })


  it('returns only the authenticated customer profile and active workspace details', async () => {
    const response = await app.request('/api/v1/account/profile', {
      headers: { Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}` },
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      email: 'member@example.test',
      workspace: expect.any(String),
      role: 'admin',
      plan: 'free',
    })
  })

  it('rejects account profile and team access without a customer session or required plan', async () => {
    const anonymousProfile = await app.request('/api/v1/account/profile')
    expect(anonymousProfile.status).toBe(401)

    const teamWithoutProfessional = await app.request('/api/v1/account/team', {
      headers: { Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}` },
    })
    expect(teamWithoutProfessional.status).toBe(403)
  })

  it('rejects accepting an invitation from a different verified email address', async () => {
    const now = new Date().toISOString()
    ctx.db.run(
      'INSERT INTO customer_subscriptions (id, account_id, plan, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), accountId, 'professional', 'active', now, now],
    )
    const token = 'another-test-invitation-token-with-sufficient-length'
    ctx.db.run(
      'INSERT INTO customer_team_invitations (id, workspace_id, inviter_account_id, invitee_email, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), firstWorkspaceId, accountId, 'someone-else@example.test', createHash('sha256').update(token).digest('hex'), new Date(Date.now() + 60_000).toISOString()],
    )
    const response = await app.request('/api/v1/account/team/invitations/accept', {
      method: 'POST',
      headers: {
        Cookie: `opendocuments_session=${encodeURIComponent(sessionKey)}`,
        Origin: 'https://jigo.example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token }),
    })
    expect(response.status).toBe(403)
    expect(ctx.db.get(
      'SELECT user_id FROM workspace_members WHERE workspace_id = ? AND user_id = ?',
      [firstWorkspaceId, accountId],
    )).toBeTruthy()
  })


  it('rejects an expired invitation without adding workspace membership', async () => {
    const now = new Date().toISOString()
    ctx.db.run(
      'INSERT INTO customer_subscriptions (id, account_id, plan, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), accountId, 'professional', 'active', now, now],
    )
    const inviteeId = crypto.randomUUID()
    const inviteeEmail = 'expired-invitee@example.test'
    ctx.db.run(
      "INSERT INTO customer_accounts (id, email, email_normalized, password_hash, status, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)",
      [inviteeId, inviteeEmail, inviteeEmail, 'test-hash', now, now, now],
    )
    const inviteeSession = ctx.apiKeyManager.create({
      name: 'jigo-expired-invitee-session',
      workspaceId: firstWorkspaceId,
      userId: inviteeId,
      role: 'member',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }).rawKey
    const token = 'expired-test-invitation-token-with-sufficient-length'
    ctx.db.run(
      'INSERT INTO customer_team_invitations (id, workspace_id, inviter_account_id, invitee_email, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), firstWorkspaceId, accountId, inviteeEmail, createHash('sha256').update(token).digest('hex'), new Date(Date.now() - 60_000).toISOString()],
    )

    const response = await app.request('/api/v1/account/team/invitations/accept', {
      method: 'POST',
      headers: {
        Cookie: `opendocuments_session=${encodeURIComponent(inviteeSession)}`,
        Origin: 'https://jigo.example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token }),
    })
    expect(response.status).toBe(404)
    expect(ctx.db.get(
      'SELECT user_id FROM workspace_members WHERE workspace_id = ? AND user_id = ?',
      [firstWorkspaceId, inviteeId],
    )).toBeFalsy()
  })

})
