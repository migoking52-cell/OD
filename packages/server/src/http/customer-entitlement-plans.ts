import type { AppContext } from '../../bootstrap.js'

export type CustomerPlan = 'free' | 'premium' | 'professional'

export function getCustomerPlan(ctx: AppContext, accountId: string): CustomerPlan | null {
  const account = ctx.db.get<{ id: string }>(
    "SELECT id FROM customer_accounts WHERE id = ? AND status = 'active'",
    [accountId],
  )
  if (!account) return null
  const subscription = ctx.db.get<{ plan: string; status: string }>(
    'SELECT plan, status FROM customer_subscriptions WHERE account_id = ? ORDER BY created_at DESC LIMIT 1',
    [accountId],
  )
  if (!subscription || !['active', 'trialing'].includes(subscription.status)) return 'free'
  return ['free', 'premium', 'professional'].includes(subscription.plan)
    ? subscription.plan as CustomerPlan
    : 'free'
}

export function checkConnectorEntitlement(ctx: AppContext, accountId: string, workspaceId: string) {
  const plan = getCustomerPlan(ctx, accountId)
  if (!plan) return { isCustomer: false, allowed: true, plan: null, used: 0, limit: Number.POSITIVE_INFINITY }
  const limits: Record<CustomerPlan, number> = { free: 1, premium: 5, professional: 20 }
  const used = ctx.db.get<{ count: number }>(
    "SELECT COUNT(*) as count FROM connectors WHERE workspace_id = ? AND deleted_at IS NULL",
    [workspaceId],
  )?.count ?? 0
  const limit = limits[plan]
  return { isCustomer: true, allowed: used < limit, plan, used, limit }
}
