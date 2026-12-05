import { Hono } from 'hono'
import { randomBytes, createHash } from 'node:crypto'
import type { AppContext } from '../../bootstrap.js'
import { getCustomerPlan } from '../customer-entitlement-plans.js'

function readSessionCookie(cookie?: string): string | null {
  const part = cookie?.split(';').map((value) => value.trim()).find((value) => value.startsWith('opendocuments_session='))
  if (!part) return null
  try { return decodeURIComponent(part.slice('opendocuments_session='.length)) } catch { return null }
}

function customerFromRequest(ctx: AppContext, cookie?: string) {
  const raw = readSessionCookie(cookie)
  const auth = raw ? ctx.apiKeyManager.validate(raw) : null
  if (!auth) return null
  const account = ctx.db.get<{ id: string; email: string }>(
    "SELECT id, email FROM customer_accounts WHERE id = ? AND status = 'active'",
    [auth.record.userId],
  )
  if (!account) return null
  const membership = ctx.db.get<{ workspace_id: string; role: string }>(
    'SELECT workspace_id, role FROM workspace_members WHERE user_id = ? ORDER BY created_at LIMIT 1',
    [account.id],
  )
  if (!membership) return null
  return { account, workspaceId: membership.workspace_id, role: membership.role }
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
    const body = await c.req.json<{ title?: unknown; content?: unknown; sourceDocumentId?: unknown }>().catch(() => ({}))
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
    ctx.db.run(
      'INSERT INTO customer_saved_knowledge (id, account_id, title, content, source_document_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, customer.account.id, title, content, typeof body.sourceDocumentId === 'string' ? body.sourceDocumentId : null, now, now],
    )
    return c.json({ id, title, content, createdAt: now, updatedAt: now, used: count + 1, limit }, 201)
  })

  app.delete('/api/v1/account/saved-knowledge/:id', (c) => {
    const customer = customerFromRequest(ctx, c.req.header('Cookie'))
    if (!customer) return c.json({ error: 'Authentication required' }, 401)
    const result = ctx.db.run(
      'DELETE FROM customer_saved_knowledge WHERE id = ? AND account_id = ?',
      [c.req.param('id'), customer.account.id],
    )
    return c.json({ deleted: result.changes > 0 })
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
