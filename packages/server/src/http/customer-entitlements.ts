import type { AppContext } from '../../bootstrap.js'

export interface CustomerAiQuotaResult {
  isCustomer: boolean
  allowed: boolean
  plan: 'free' | 'premium' | 'professional'
  used: number
  limit: number
  remaining: number
}

function configuredLimit(name: string, fallback: number): number {
  const raw = process.env[name]
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

/**
 * Atomically records one AI request for a customer account. Existing
 * workspace/API-key users who are not jigo customer accounts are unaffected.
 */
export function consumeCustomerAiRequest(ctx: AppContext, accountId: string): CustomerAiQuotaResult {
  const account = ctx.db.get<{ id: string }>(
    "SELECT id FROM customer_accounts WHERE id = ? AND status = 'active'",
    [accountId],
  )
  if (!account) {
    return { isCustomer: false, allowed: true, plan: 'free', used: 0, limit: 0, remaining: 0 }
  }

  const subscription = ctx.db.get<{ plan: string; status: string }>(
    'SELECT plan, status FROM customer_subscriptions WHERE account_id = ? ORDER BY created_at DESC LIMIT 1',
    [accountId],
  )
  const plan = subscription && ['active', 'trialing'].includes(subscription.status)
    && ['free', 'premium', 'professional'].includes(subscription.plan)
    ? subscription.plan as CustomerAiQuotaResult['plan']
    : 'free'

  // Initial defaults are intentionally configurable and should be reviewed
  // with product costs before launch.
  const limit = plan === 'free'
    ? configuredLimit('JIGO_FREE_AI_DAILY_LIMIT', 20)
    : plan === 'premium'
      ? configuredLimit('JIGO_PREMIUM_AI_DAILY_LIMIT', 200)
      : configuredLimit('JIGO_PROFESSIONAL_AI_DAILY_LIMIT', 1000)
  const usageDate = new Date().toISOString().slice(0, 10)
  const row = ctx.db.get<{ request_count: number }>(
    `INSERT INTO customer_ai_usage (account_id, usage_date, request_count, updated_at)
     VALUES (?, ?, 1, ?)
     ON CONFLICT(account_id, usage_date) DO UPDATE
       SET request_count = customer_ai_usage.request_count + 1, updated_at = excluded.updated_at
       WHERE customer_ai_usage.request_count < ?
     RETURNING request_count`,
    [accountId, usageDate, new Date().toISOString(), limit],
  )
  if (row) {
    return { isCustomer: true, allowed: true, plan, used: row.request_count, limit, remaining: Math.max(0, limit - row.request_count) }
  }

  const current = ctx.db.get<{ request_count: number }>(
    'SELECT request_count FROM customer_ai_usage WHERE account_id = ? AND usage_date = ?',
    [accountId, usageDate],
  )
  const used = current?.request_count ?? limit
  return { isCustomer: true, allowed: false, plan, used, limit, remaining: 0 }
}
