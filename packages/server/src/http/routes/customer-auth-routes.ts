import { Hono } from 'hono'
import { randomBytes, createHash, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { AppContext } from '../../bootstrap.js'
import { isSecureRequest } from '../request-security.js'

const scrypt = promisify(scryptCallback)
const TOKEN_TTL_MS = 30 * 60 * 1000
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7
const PASSWORD_MIN_LENGTH = 12

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex')
  const derived = await scrypt(password, salt, 64) as Buffer
  return `scrypt:${salt}:${derived.toString('hex')}`
}

async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [scheme, salt, expectedHex] = encoded.split(':')
  if (scheme !== 'scrypt' || !salt || !expectedHex || !/^[a-f0-9]{128}$/i.test(expectedHex)) return false
  const actual = await scrypt(password, salt, 64) as Buffer
  const expected = Buffer.from(expectedHex, 'hex')
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

function readCookie(header: string | undefined): string | undefined {
  return header?.split(';').map(v => v.trim()).find(v => v.startsWith('opendocuments_session='))?.slice('opendocuments_session='.length)
}

function setSessionCookie(c: any, ctx: AppContext, rawKey: string) {
  const secure = isSecureRequest(c, ctx.config.security.transport.proxy) ? '; Secure' : ''
  c.header('Set-Cookie', `opendocuments_session=${encodeURIComponent(rawKey)}; HttpOnly; Path=/; Max-Age=${SESSION_TTL_SECONDS}; SameSite=Strict${secure}`)
  c.header('Cache-Control', 'no-store')
}

async function sendAccountEmail(to: string, subject: string, html: string): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.JIGO_EMAIL_FROM
  if (!apiKey || !from) return false
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, html }),
  })
  return response.ok
}

function makeToken() {
  return randomBytes(32).toString('base64url')
}

function createOneTimeToken(ctx: AppContext, accountId: string, purpose: 'email_verification' | 'password_reset') {
  const token = makeToken()
  const id = randomBytes(16).toString('hex')
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS).toISOString()
  ctx.db.run(
    'INSERT INTO account_tokens (id, account_id, token_hash, purpose, expires_at) VALUES (?, ?, ?, ?, ?)',
    [id, accountId, tokenHash(token), purpose, expiresAt],
  )
  return token
}

function consumeToken(ctx: AppContext, token: string, purpose: 'email_verification' | 'password_reset') {
  // Read and consume within one database transaction so concurrent requests
  // cannot both use the same verification or password-reset token.
  return ctx.db.transaction(() => {
    const row = ctx.db.get<{ id: string; account_id: string }>(
      `SELECT id, account_id FROM account_tokens
       WHERE token_hash = ? AND purpose = ? AND consumed_at IS NULL AND expires_at > ?`,
      [tokenHash(token), purpose, new Date().toISOString()],
    )
    if (!row) return null
    ctx.db.run('UPDATE account_tokens SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL', [new Date().toISOString(), row.id])
    return row.account_id
  })
}

export function customerAuthRoutes(ctx: AppContext) {
  const app = new Hono()

  // These endpoints are intended for the first-party browser client. Require
  // an exact configured Origin to prevent cross-site form submissions and
  // login-CSRF attempts from sibling or unrelated sites.
  app.use('/auth/customer/*', async (c, next) => {
    const configuredUrl = process.env.JIGO_APP_URL
    const requestOrigin = c.req.header('Origin')
    let expectedOrigin = ''
    try {
      expectedOrigin = configuredUrl ? new URL(configuredUrl).origin : ''
    } catch {
      expectedOrigin = ''
    }
    if (!expectedOrigin || !requestOrigin || requestOrigin !== expectedOrigin) {
      return c.json({ error: 'Request origin is not allowed.' }, 403)
    }
    await next()
  })

  app.post('/auth/customer/register', async (c) => {
    if (ctx.config.mode !== 'team') return c.json({ error: 'Customer accounts require team mode.' }, 409)
    if (!process.env.RESEND_API_KEY || !process.env.JIGO_EMAIL_FROM) {
      return c.json({ error: 'Account email delivery is not configured. Registration is unavailable until email is configured.' }, 503)
    }
    const body = await c.req.json<{ email?: unknown; password?: unknown; invitationToken?: unknown }>().catch(() => null)
    if (!body) return c.json({ error: 'Invalid registration request.' }, 400)
    const email = typeof body.email === 'string' ? body.email.trim() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (email.length > 254 || !/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+$/i.test(email)) {
      return c.json({ error: 'Enter a valid email address.' }, 400)
    }
    if (password.length < PASSWORD_MIN_LENGTH || password.length > 128) {
      return c.json({ error: `Password must be between ${PASSWORD_MIN_LENGTH} and 128 characters.` }, 400)
    }
    const normalized = email.toLowerCase()
    if (ctx.db.get('SELECT id FROM customer_accounts WHERE email_normalized = ?', [normalized])) {
      return c.json({ message: 'If this address can be registered, a verification email will be sent.' }, 202)
    }

    const accountId = randomBytes(16).toString('hex')
    const passwordHash = await hashPassword(password)
    const now = new Date().toISOString()
    try {
      ctx.db.transaction(() => {
        ctx.db.run(
          'INSERT INTO customer_accounts (id, email, email_normalized, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [accountId, email, normalized, passwordHash, 'pending_verification', now, now],
        )
        const workspace = ctx.workspaceManager.create(`jigo-${accountId.slice(0, 12)}`, 'team')
        ctx.db.run(
          'INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
          [workspace.id, accountId, 'member', now],
        )
        ctx.db.run(
          'INSERT INTO customer_subscriptions (id, account_id, plan, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          [randomBytes(16).toString('hex'), accountId, 'free', 'active', now, now],
        )
        ctx.auditLogger.log({ eventType: 'auth:login', userId: accountId, workspaceId: workspace.id, details: { action: 'account_registered' } })
      })
    } catch {
      return c.json({ error: 'Could not create account. Please try again.' }, 500)
    }

    const token = createOneTimeToken(ctx, accountId, 'email_verification')
    const appBaseUrl = process.env.JIGO_APP_URL
    if (!appBaseUrl) {
      ctx.db.run('DELETE FROM customer_accounts WHERE id = ?', [accountId])
      return c.json({ error: 'Account email URL is not configured.' }, 503)
    }
    const verifyUrl = new URL('/verify-email', appBaseUrl)
    verifyUrl.searchParams.set('token', token)
    if (typeof body.invitationToken === 'string' && body.invitationToken.length >= 20 && body.invitationToken.length <= 256) {
      verifyUrl.searchParams.set('invitationToken', body.invitationToken)
    }
    const sent = await sendAccountEmail(email, 'Verify your jigo email', `<p>Welcome to jigo.</p><p>Verify your email using the link below. This link expires in 30 minutes.</p><p><a href="${verifyUrl.toString()}">Verify email</a></p>`)
    if (!sent) {
      ctx.db.run('DELETE FROM customer_accounts WHERE id = ?', [accountId])
      return c.json({ error: 'Verification email could not be sent. Please try again later.' }, 503)
    }
    return c.json({ message: 'If this address can be registered, a verification email will be sent.' }, 202)
  })

  app.post('/auth/customer/verify-email', async (c) => {
    const body = await c.req.json<{ token?: unknown }>().catch(() => null)
    if (!body) return c.json({ error: 'Invalid verification request.' }, 400)
    const token = typeof body.token === 'string' ? body.token : ''
    if (!token || token.length > 200) return c.json({ error: 'Invalid or expired verification link.' }, 400)
    const accountId = consumeToken(ctx, token, 'email_verification')
    if (!accountId) return c.json({ error: 'Invalid or expired verification link.' }, 400)
    const now = new Date().toISOString()
    ctx.db.run(
      "UPDATE customer_accounts SET email_verified_at = ?, status = 'active', updated_at = ? WHERE id = ? AND status = 'pending_verification'",
      [now, now, accountId],
    )
    const account = ctx.db.get<{ email: string }>('SELECT email FROM customer_accounts WHERE id = ?', [accountId])
    if (!account) return c.json({ error: 'Account not found.' }, 404)
    const workspace = ctx.db.get<{ id: string }>('SELECT workspace_id AS id FROM workspace_members WHERE user_id = ? LIMIT 1', [accountId])
    if (!workspace) return c.json({ error: 'Account workspace is unavailable.' }, 500)
    const { rawKey } = ctx.apiKeyManager.create({
      name: 'jigo-browser-session',
      workspaceId: workspace.id,
      userId: accountId,
      role: 'member',
      expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString(),
    })
    ctx.db.run('UPDATE customer_accounts SET last_login_at = ? WHERE id = ?', [now, accountId])
    setSessionCookie(c, ctx, rawKey)
    return c.json({ authenticated: true, email: account.email, plan: 'free' })
  })

  app.post('/auth/customer/login', async (c) => {
    const body = await c.req.json<{ email?: unknown; password?: unknown }>().catch(() => null)
    if (!body) return c.json({ error: 'Invalid login request.' }, 400)
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    const account = ctx.db.get<{ id: string; email: string; password_hash: string; status: string }>(
      'SELECT id, email, password_hash, status FROM customer_accounts WHERE email_normalized = ?',
      [email],
    )
    const valid = account ? await verifyPassword(password, account.password_hash) : await verifyPassword(password, 'scrypt:00000000000000000000000000000000:' + '0'.repeat(128))
    if (!account || !valid || account.status !== 'active') {
      return c.json({ error: 'Email or password is incorrect, or the email has not been verified.' }, 401)
    }
    const workspace = ctx.db.get<{ id: string }>('SELECT workspace_id AS id FROM workspace_members WHERE user_id = ? LIMIT 1', [account.id])
    if (!workspace) return c.json({ error: 'Account workspace is unavailable.' }, 500)
    const { rawKey } = ctx.apiKeyManager.create({
      name: 'jigo-browser-session',
      workspaceId: workspace.id,
      userId: account.id,
      role: 'member',
      expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString(),
    })
    ctx.db.run('UPDATE customer_accounts SET last_login_at = ?, updated_at = ? WHERE id = ?', [new Date().toISOString(), new Date().toISOString(), account.id])
    setSessionCookie(c, ctx, rawKey)
    const subscription = ctx.db.get<{ plan: string; status: string }>(
      "SELECT plan, status FROM customer_subscriptions WHERE account_id = ? ORDER BY created_at DESC LIMIT 1",
      [account.id],
    )
    return c.json({ authenticated: true, email: account.email, plan: subscription?.status === 'active' ? subscription.plan : 'free' })
  })

  app.post('/auth/customer/logout', (c) => {
    const raw = readCookie(c.req.header('Cookie'))
    const key = raw ? ctx.apiKeyManager.validate(decodeURIComponent(raw)) : null
    if (key) ctx.apiKeyManager.revoke(key.record.id)
    const secure = isSecureRequest(c, ctx.config.security.transport.proxy) ? '; Secure' : ''
    c.header('Set-Cookie', `opendocuments_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Strict${secure}`)
    c.header('Cache-Control', 'no-store')
    return c.json({ authenticated: false })
  })

  app.post('/auth/customer/request-password-reset', async (c) => {
    if (!process.env.RESEND_API_KEY || !process.env.JIGO_EMAIL_FROM) return c.json({ message: 'If the account exists, recovery instructions will be sent.' }, 202)
    const body = await c.req.json<{ email?: unknown }>().catch(() => null)
    if (!body) return c.json({ error: 'Invalid password-reset request.' }, 400)
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const account = ctx.db.get<{ id: string; email: string; status: string }>(
      "SELECT id, email, status FROM customer_accounts WHERE email_normalized = ? AND status = 'active'",
      [email],
    )
    if (account) {
      const token = createOneTimeToken(ctx, account.id, 'password_reset')
      const appBaseUrl = process.env.JIGO_APP_URL
      if (!appBaseUrl) return c.json({ message: 'If the account exists, recovery instructions will be sent.' }, 202)
      const resetUrl = new URL('/reset-password', appBaseUrl)
      resetUrl.searchParams.set('token', token)
      await sendAccountEmail(account.email, 'Reset your jigo password', `<p>Use the link below to reset your password. It expires in 30 minutes.</p><p><a href="${resetUrl.toString()}">Reset password</a></p>`)
    }
    return c.json({ message: 'If the account exists, recovery instructions will be sent.' }, 202)
  })

  app.post('/auth/customer/reset-password', async (c) => {
    const body = await c.req.json<{ token?: unknown; password?: unknown }>().catch(() => null)
    if (!body) return c.json({ error: 'Invalid password-reset request.' }, 400)
    const token = typeof body.token === 'string' ? body.token : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (password.length < PASSWORD_MIN_LENGTH || password.length > 128) return c.json({ error: `Password must be between ${PASSWORD_MIN_LENGTH} and 128 characters.` }, 400)
    const accountId = token ? consumeToken(ctx, token, 'password_reset') : null
    if (!accountId) return c.json({ error: 'Invalid or expired password reset link.' }, 400)
    const passwordHash = await hashPassword(password)
    ctx.db.transaction(() => {
      ctx.db.run('UPDATE customer_accounts SET password_hash = ?, updated_at = ? WHERE id = ?', [passwordHash, new Date().toISOString(), accountId])
      const keys = ctx.db.all<{ id: string }>('SELECT id FROM api_keys WHERE user_id = ? AND revoked_at IS NULL', [accountId])
      for (const key of keys) ctx.apiKeyManager.revoke(key.id)
    })
    return c.json({ message: 'Password updated. Please sign in again.' })
  })

  return app
}
