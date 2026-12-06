import { Hono } from 'hono'
import { isSecureRequest } from '../request-security.js'
import { randomBytes, createHash } from 'node:crypto'
import type { AppContext } from '../../bootstrap.js'
import { getCustomerPlan } from '../customer-entitlement-plans.js'

function readSessionCookie(cookie?: string): string | null {
  const part = cookie?.split(';').map((value) => value.trim()).find((value) => value.startsWith('opendocuments_session='))
  if (!part) return null
  try { return decodeURIComponent(part.slice('opendocuments_session='.length)) } catch { return null }
}

function customerAccountFromRequest(ctx: AppContext, cookie?: string) {
  const raw = readSessionCookie(cookie)
  const auth = raw ? ctx.apiKeyManager.validate(raw) : null
  if (!auth) return null
  const account = ctx.db.get<{ id: string; email: string }>(
    "SELECT id, email FROM customer_accounts WHERE id = ? AND status = 'active'",
    [auth.record.userId],
  )
  if (!account) return null
  return { account, authRecord: auth.record }
}

function customerFromRequest(ctx: AppContext, cookie?: string) {
  const customer = customerAccountFromRequest(ctx, cookie)
  if (!customer) return null
  const { account, authRecord } = customer
  const activeWorkspaceId = authRecord.workspaceId
  // Never silently fall back to another workspace when a session names a
  // workspace the account no longer belongs to.
  const membership = activeWorkspaceId
    ? ctx.db.get<{ workspace_id: string; role: string }>(
        'SELECT workspace_id, role FROM workspace_members WHERE user_id = ? AND workspace_id = ?',
        [account.id, activeWorkspaceId],
      )
    : ctx.db.get<{ workspace_id: string; role: string }>(
        'SELECT workspace_id, role FROM workspace_members WHERE user_id = ? ORDER BY created_at LIMIT 1',
        [account.id],
      )
  if (!membership) return null
  return { account, workspaceId: membership.workspace_id, role: membership.role, authRecord }
}

function planLimits(plan: 'free' | 'premium' | 'professional') {
  return plan === 'free' ? 0 : plan === 'premium' ? 100 : 500
}

export function customerFeatureRoutes(ctx: AppContext) {
  const app = new Hono()

  app.use('/api/v1/account/*', async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD' || c.req.method === 'OPTIONS') return next()
    const expected = process.env.JIGO_APP_URL
    const origin = c.req.header('Origin')
    let expectedOrigin = ''
    try { expectedOrigin = expected ? new URL(expected).origin : '' } catch {}
    if (!expectedOrigin || origin !== expectedOrigin) return c.json({ error: 'Request origin is not allowed.' }, 403)
    await next()
  })

  app.get('/api/v1/account/profile', (c) => {
    const customer = customerFromRequest(ctx, c.req.header('Cookie'))
    if (!customer) return c.json({ error: 'Authentication required' }, 401)
    const subscription = ctx.db.get<{ plan: string; status: string }>(
      "SELECT plan, status FROM customer_subscriptions WHERE account_id = ? ORDER BY created_at DESC LIMIT 1",
      [customer.account.id],
    )
    const workspace = ctx.db.get<{ name: string }>(
      'SELECT name FROM workspaces WHERE id = ?',
      [customer.workspaceId],
    )
    return c.json({
      email: customer.account.email,
      workspace: workspace?.name ?? 'Workspace',
      role: customer.role,
      plan: subscription?.status === 'active' ? subscription.plan : 'free',
    })
  })

  app.get('/api/v1/account/saved-knowledge', (c) => {
    const customer = customerFromRequest(ctx, c.req.header('Cookie'))
    if (!customer) return c.json({ error: 'Authentication required' }, 401)
    const plan = getCustomerPlan(ctx, customer.account.id)
    if (!plan || plan === 'free') return c.json({ error: 'Saved knowledge requires Premium or Professional.' }, 403)
    const items = ctx.db.all<{
      id: string; title: string; content: string; source_document_id: string | null;
      created_at: string; updated_at: string;
    }>(
      'SELECT id, title, content, source_document_id, created_at, updated_at FROM customer_saved_knowledge WHERE account_id = ? ORDER BY updated_at DESC LIMIT 500',
      [customer.account.id],
    )
    return c.json({ items, count: items.length, limit: planLimits(plan) })
  })

  app.post('/api/v1/account/saved-knowledge', async (c) => {
    const customer = customerFromRequest(ctx, c.req.header('Cookie'))
    if (!customer) return c.json({ error: 'Authentication required' }, 401)
    const plan = getCustomerPlan(ctx, customer.account.id)
    if (!plan || plan === 'free') return c.json({ error: 'Saved knowledge requires Premium or Professional.' }, 403)
    const body = await c.req.json<{ title?: unknown; content?: unknown; sourceDocumentId?: unknown }>().catch(() => null)
    if (!body) return c.json({ error: 'Invalid saved-knowledge request.' }, 400)
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    const content = typeof body.content === 'string' ? body.content.trim() : ''
    if (!title || title.length > 160) return c.json({ error: 'Title is required and must be 160 characters or fewer.' }, 400)
    if (!content || content.length > 20000) return c.json({ error: 'Content is required and must be 20,000 characters or fewer.' }, 400)
    if (typeof body.sourceDocumentId === 'string') {
      const doc = ctx.db.get<{ id: string }>(
        'SELECT id FROM documents WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL',
        [body.sourceDocumentId, customer.workspaceId],
      )
      if (!doc) return c.json({ error: 'Source document not found in your workspace.' }, 404)
    }
    const count = ctx.db.get<{ count: number }>(
      'SELECT COUNT(*) as count FROM customer_saved_knowledge WHERE account_id = ?',
      [customer.account.id],
    )?.count ?? 0
    const limit = planLimits(plan)
    if (count >= limit) return c.json({ error: 'Your saved-knowledge limit has been reached.', plan, used: count, limit }, 429)
    const id = randomBytes(16).toString('hex')
    const now = new Date().toISOString()
    const inserted = ctx.db.transaction(() => {
      const current = ctx.db.get<{ count: number }>(
        'SELECT COUNT(*) as count FROM customer_saved_knowledge WHERE account_id = ?',
        [customer.account.id],
      )?.count ?? 0
      if (current >= limit) return false
      ctx.db.run(
        'INSERT INTO customer_saved_knowledge (id, account_id, title, content, source_document_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, customer.account.id, title, content, typeof body.sourceDocumentId === 'string' ? body.sourceDocumentId : null, now, now],
      )
      return current + 1
    })
    if (inserted === false) return c.json({ error: 'Your saved-knowledge limit has been reached.', plan, used: limit, limit }, 429)
    return c.json({ id, title, content, createdAt: now, updatedAt: now, used: inserted, limit }, 201)
  })

  app.delete('/api/v1/account/saved-knowledge/:id', (c) => {
    const customer = customerFromRequest(ctx, c.req.header('Cookie'))
    if (!customer) return c.json({ error: 'Authentication required' }, 401)
    const deleted = ctx.db.get<{ id: string }>(
      'DELETE FROM customer_saved_knowledge WHERE id = ? AND account_id = ? RETURNING id',
      [c.req.param('id'), customer.account.id],
    )
    return c.json({ deleted: Boolean(deleted) })
  })

  app.post('/api/v1/account/team/invitations', async (c) => {
    const customer = customerFromRequest(ctx, c.req.header('Cookie'))
    if (!customer) return c.json({ error: 'Authentication required' }, 401)
    const plan = getCustomerPlan(ctx, customer.account.id)
    if (plan !== 'professional') return c.json({ error: 'Team collaboration requires Professional.' }, 403)
    const body = await c.req.json<{ email?: unknown }>().catch(() => null)
    if (!body) return c.json({ error: 'Invalid invitation request.' }, 400)
    const email = typeof body.email === 'string' ? body.email.trim() : ''
    if (email.length > 254 || !/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+$/i.test(email)) {
      return c.json({ error: 'Enter a valid email address.' }, 400)
    }
    if (email.toLowerCase() === customer.account.email.toLowerCase()) {
      return c.json({ error: 'You are already a member of this workspace.' }, 409)
    }
    const seatLimitRaw = Number.parseInt(process.env.JIGO_PROFESSIONAL_TEAM_SEAT_LIMIT || '5', 10)
    const seatLimit = Number.isSafeInteger(seatLimitRaw) && seatLimitRaw > 1 ? seatLimitRaw : 5
    const memberCount = ctx.db.get<{ count: number }>(
      'SELECT COUNT(*) as count FROM workspace_members WHERE workspace_id = ?',
      [customer.workspaceId],
    )?.count ?? 0
    const pendingCount = ctx.db.get<{ count: number }>(
      'SELECT COUNT(*) as count FROM customer_team_invitations WHERE workspace_id = ? AND accepted_at IS NULL AND expires_at > ?',
      [customer.workspaceId, new Date().toISOString()],
    )?.count ?? 0
    if (memberCount + pendingCount >= seatLimit) {
      return c.json({ error: 'Your Professional team has reached its seat limit.', used: memberCount, pending: pendingCount, limit: seatLimit }, 429)
    }
    const appUrl = process.env.JIGO_APP_URL
    const apiKey = process.env.RESEND_API_KEY
    const from = process.env.JIGO_EMAIL_FROM
    if (!appUrl || !apiKey || !from) {
      return c.json({ error: 'Team invitation email is not configured.' }, 503)
    }
    const existing = ctx.db.get<{ id: string }>(
      'SELECT id FROM customer_team_invitations WHERE workspace_id = ? AND lower(invitee_email) = lower(?) AND accepted_at IS NULL AND expires_at > ?',
      [customer.workspaceId, email, new Date().toISOString()],
    )
    if (existing) return c.json({ error: 'An active invitation already exists for this email.' }, 409)
    const token = randomBytes(32).toString('base64url')
    const id = randomBytes(16).toString('hex')
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    ctx.db.run(
      'INSERT INTO customer_team_invitations (id, workspace_id, inviter_account_id, invitee_email, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      [id, customer.workspaceId, customer.account.id, email, createHash('sha256').update(token).digest('hex'), expiresAt],
    )
    const invitationUrl = new URL('/invite', appUrl)
    invitationUrl.searchParams.set('token', token)
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [email],
        subject: 'You have been invited to a jigo team',
        html: `<p>You have been invited to join a jigo workspace.</p><p><a href="${invitationUrl.toString()}">Accept invitation</a></p><p>This invitation expires in 7 days. If you were not expecting it, you can ignore this email.</p>`,
      }),
    }).catch(() => null)
    if (!response?.ok) {
      ctx.db.run('DELETE FROM customer_team_invitations WHERE id = ?', [id])
      return c.json({ error: 'The invitation email could not be sent. Please try again.' }, 502)
    }
    return c.json({ invitationSent: true, expiresAt }, 201)
  })

  app.post('/api/v1/account/team/invitations/accept', async (c) => {
    // Invitees are authenticated customer accounts before they become workspace members.
    const customer = customerAccountFromRequest(ctx, c.req.header('Cookie'))
    if (!customer) return c.json({ error: 'Sign in before accepting a team invitation.' }, 401)
    const body = await c.req.json<{ token?: unknown }>().catch(() => null)
    if (!body) return c.json({ error: 'Invalid invitation acceptance request.' }, 400)
    const token = typeof body.token === 'string' ? body.token : ''
    if (token.length < 20 || token.length > 256) return c.json({ error: 'Invalid invitation token.' }, 400)
    const now = new Date().toISOString()
    const invitation = ctx.db.get<{ id: string; workspace_id: string; invitee_email: string; inviter_account_id: string }>(
      'SELECT id, workspace_id, invitee_email, inviter_account_id FROM customer_team_invitations WHERE token_hash = ? AND accepted_at IS NULL AND expires_at > ?',
      [createHash('sha256').update(token).digest('hex'), now],
    )
    if (!invitation) return c.json({ error: 'This invitation is invalid, expired or already used.' }, 404)
    if (invitation.invitee_email.toLowerCase() !== customer.account.email.toLowerCase()) {
      return c.json({ error: 'Sign in with the email address that received this invitation.' }, 403)
    }
    const result = ctx.db.transaction(() => {
      // A stale invitation must not grant access after the inviter loses
      // Professional access or leaves the workspace.
      if (getCustomerPlan(ctx, invitation.inviter_account_id) !== 'professional') return 'plan'
      const inviterMembership = ctx.db.get<{ user_id: string }>(
        'SELECT user_id FROM workspace_members WHERE workspace_id = ? AND user_id = ?',
        [invitation.workspace_id, invitation.inviter_account_id],
      )
      if (!inviterMembership) return 'membership'
      const alreadyMember = ctx.db.get<{ user_id: string }>(
        'SELECT user_id FROM workspace_members WHERE workspace_id = ? AND user_id = ?',
        [invitation.workspace_id, customer.account.id],
      )
      if (alreadyMember) return 'member'
      const seatLimitRaw = Number.parseInt(process.env.JIGO_PROFESSIONAL_TEAM_SEAT_LIMIT || '5', 10)
      const seatLimit = Number.isSafeInteger(seatLimitRaw) && seatLimitRaw > 1 ? seatLimitRaw : 5
      const memberCount = ctx.db.get<{ count: number }>(
        'SELECT COUNT(*) as count FROM workspace_members WHERE workspace_id = ?',
        [invitation.workspace_id],
      )?.count ?? 0
      if (memberCount >= seatLimit) return 'seats'
      const consumed = ctx.db.get<{ accepted_at: string }>(
        'UPDATE customer_team_invitations SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL AND expires_at > ? RETURNING accepted_at',
        [now, invitation.id, now],
      )
      if (!consumed) return 'used'
      ctx.db.run(
        'INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
        [invitation.workspace_id, customer.account.id, 'member', now],
      )
      return 'joined'
    })
    if (result === 'plan') return c.json({ error: 'The inviter no longer has Professional team access.' }, 403)
    if (result === 'membership') return c.json({ error: 'The inviter is no longer a member of this workspace.' }, 403)
    if (result === 'member') return c.json({ error: 'You are already a member of this workspace.' }, 409)
    if (result === 'seats') return c.json({ error: 'This team has reached its seat limit.' }, 429)
    if (result !== 'joined') return c.json({ error: 'This invitation has already been used.' }, 409)

    // Move the new member's browser session directly into the workspace they
    // just joined, and revoke the pre-invitation session.
    const { rawKey } = ctx.apiKeyManager.create({
      name: 'jigo-browser-session',
      workspaceId: invitation.workspace_id,
      userId: customer.account.id,
      role: 'member',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    })
    ctx.apiKeyManager.revoke(customer.authRecord.id)
    const secure = isSecureRequest(c, ctx.config.security.transport.proxy) ? '; Secure' : ''
    c.header('Set-Cookie', `opendocuments_session=${encodeURIComponent(rawKey)}; HttpOnly; Path=/; Max-Age=604800; SameSite=Strict${secure}`)
    c.header('Cache-Control', 'no-store')
    return c.json({ joined: true })
  })

  app.get('/api/v1/account/workspaces', (c) => {
    const customer = customerFromRequest(ctx, c.req.header('Cookie'))
    if (!customer) return c.json({ error: 'Authentication required' }, 401)
    const workspaces = ctx.db.all<{ id: string; name: string; role: string; created_at: string }>(
      'SELECT w.id, w.name, wm.role, wm.created_at FROM workspace_members wm JOIN workspaces w ON w.id = wm.workspace_id WHERE wm.user_id = ? ORDER BY wm.created_at',
      [customer.account.id],
    )
    return c.json({ workspaces, activeWorkspaceId: customer.workspaceId })
  })

  app.post('/api/v1/account/team/switch-workspace', async (c) => {
    const customer = customerFromRequest(ctx, c.req.header('Cookie'))
    if (!customer) return c.json({ error: 'Authentication required' }, 401)
    const body = await c.req.json<{ workspaceId?: unknown }>().catch(() => null)
    if (!body) return c.json({ error: 'Invalid workspace switch request.' }, 400)
    const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : ''
    const membership = ctx.db.get<{ role: string }>(
      'SELECT role FROM workspace_members WHERE user_id = ? AND workspace_id = ?',
      [customer.account.id, workspaceId],
    )
    if (!membership) return c.json({ error: 'You are not a member of that workspace.' }, 403)
    if (!['admin', 'member', 'viewer'].includes(membership.role)) {
      return c.json({ error: 'Workspace membership role is invalid.' }, 403)
    }
    const role = membership.role as 'admin' | 'member' | 'viewer'
    const { rawKey } = ctx.apiKeyManager.create({
      name: 'jigo-browser-session',
      workspaceId,
      userId: customer.account.id,
      role,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    })
    ctx.apiKeyManager.revoke(customer.authRecord.id)
    const secure = isSecureRequest(c, ctx.config.security.transport.proxy) ? '; Secure' : ''
    c.header('Set-Cookie', `opendocuments_session=${encodeURIComponent(rawKey)}; HttpOnly; Path=/; Max-Age=604800; SameSite=Strict${secure}`)
    c.header('Cache-Control', 'no-store')
    return c.json({ switched: true, workspaceId })
  })

  app.get('/api/v1/account/team', (c) => {
    const customer = customerFromRequest(ctx, c.req.header('Cookie'))
    if (!customer) return c.json({ error: 'Authentication required' }, 401)
    const plan = getCustomerPlan(ctx, customer.account.id)
    if (plan !== 'professional') return c.json({ error: 'Team collaboration requires Professional.' }, 403)
    const members = ctx.db.all<{ user_id: string; role: string; created_at: string; email: string | null }>(
      'SELECT wm.user_id, wm.role, wm.created_at, ca.email FROM workspace_members wm LEFT JOIN customer_accounts ca ON ca.id = wm.user_id WHERE wm.workspace_id = ? ORDER BY wm.created_at',
      [customer.workspaceId],
    )
    return c.json({ members, count: members.length })
  })

  return app
}
