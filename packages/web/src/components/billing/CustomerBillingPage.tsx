import { useEffect, useState } from 'react'
import { Clock3, RefreshCw, ReceiptText } from 'lucide-react'
import { getJigoPaymentOrders, type JigoPaymentOrder } from '../../lib/api'

function formatAmount(order: JigoPaymentOrder) {
  const amount = order.amount_minor / 100
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: order.currency }).format(amount)
  } catch {
    return amount.toFixed(2) + ' ' + order.currency
  }
}

function statusLabel(status: string) {
  return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function CustomerBillingPage() {
  const [orders, setOrders] = useState<JigoPaymentOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refresh = async () => {
    setLoading(true)
    setError('')
    try {
      const result = await getJigoPaymentOrders()
      setOrders(result.orders)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your billing history.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void refresh() }, [])

  return (
    <main className="min-h-full bg-slate-50 px-4 py-6 text-slate-950 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-violet-700">JIGO ACCOUNT</p>
            <h1 className="mt-1 text-2xl font-semibold">Billing history</h1>
            <p className="mt-2 text-sm text-slate-500">View payment orders associated with your account.</p>
          </div>
          <button onClick={() => void refresh()} disabled={loading} className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium disabled:opacity-50">
            <RefreshCw size={15} /> Refresh
          </button>
        </header>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <ReceiptText size={18} className="text-slate-500" />
            <h2 className="font-semibold">Your orders</h2>
          </div>
          <p className="mt-2 text-xs text-slate-500">Only orders belonging to your signed-in JIGO account are shown. This page does not expose other customers' records.</p>
          {error && <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          {loading ? (
            <p className="py-10 text-center text-sm text-slate-500">Loading your billing history…</p>
          ) : orders.length === 0 ? (
            <div className="py-10 text-center">
              <Clock3 size={24} className="mx-auto text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-700">No payment orders yet</p>
              <p className="mt-1 text-xs text-slate-500">Your future order records will appear here.</p>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {orders.map((order) => (
                <article key={order.id} className="grid gap-2 py-4 sm:grid-cols-[1fr_auto] sm:items-center">
                  <div className="min-w-0">
                    <p className="font-medium capitalize text-slate-900">{order.plan} plan</p>
                    <p className="mt-1 text-xs text-slate-500">Order {order.id}</p>
                    <p className="mt-1 text-xs text-slate-500">{new Date(order.created_at).toLocaleString()}</p>
                  </div>
                  <div className="sm:text-right">
                    <p className="font-semibold tabular-nums text-slate-900">{formatAmount(order)}</p>
                    <span className="mt-1 inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{statusLabel(order.status)}</span>
                    <p className="mt-1 text-[11px] text-slate-400">{order.mode === 'test' ? 'Test order — no payment taken' : 'Payment record'}</p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
        <p className="text-xs leading-5 text-slate-400">Online checkout is not enabled yet. These records are not proof that a payment was collected, and no paid membership is activated from a test order.</p>
      </div>
    </main>
  )
}
