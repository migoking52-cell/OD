import { useEffect, useState } from 'react'
import { Activity, AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react'
import { getJigoPaymentSummary, type JigoPaymentSummary } from '../../lib/api'

function Metric({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-2xl font-semibold text-slate-950">{value}</p><p className="mt-1 text-sm font-medium text-slate-500">{label}</p>{detail && <p className="mt-1 text-xs text-slate-400">{detail}</p>}</div>
}

export function AdminPaymentsPage() {
  const [days, setDays] = useState(7)
  const [data, setData] = useState<JigoPaymentSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const refresh = async () => {
    setLoading(true); setError('')
    try { setData(await getJigoPaymentSummary(days)) }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not load payment report.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void refresh() }, [days])
  const maxOrders = Math.max(1, ...(data?.daily.map((d) => d.orders) || [0]))
  const money = (minor: number) => data?.currency
    ? new Intl.NumberFormat(undefined, { style: 'currency', currency: data.currency }).format(minor / 100)
    : (minor / 100).toFixed(2) + ' (currency not configured)'
  return <div className="min-h-full bg-slate-50 px-4 py-6 text-slate-950 sm:px-6"><div className="mx-auto max-w-6xl space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-sm font-semibold text-blue-600">JIGO ADMINISTRATION</p><h1 className="mt-1 text-2xl font-semibold">Payment overview</h1><p className="mt-2 text-sm text-slate-500">Private reporting for JIGO administrators. Customers cannot see this dashboard.</p></div><div className="flex items-center gap-2"><select aria-label="Reporting period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select><button onClick={() => void refresh()} className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium"><RefreshCw size={15}/> Refresh</button></div></header>
    <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"><AlertCircle size={17}/><span><strong>Test mode only.</strong> Live payments and customer checkout are disabled.</span></div>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error} <button onClick={() => void refresh()} className="ml-2 underline">Try again</button></div>}
    {loading && <p className="py-8 text-center text-sm text-slate-500">Loading payment report…</p>}
    {!loading && data && <><section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><Metric label="Successful payment volume" value={money(data.totals.succeededMinor)} detail="Recorded test orders only"/><Metric label="Total orders" value={data.totals.orders}/><Metric label="Successful" value={data.totals.succeeded}/><Metric label="Pending" value={data.totals.pending}/><Metric label="Failed" value={data.totals.failed}/><Metric label="Refunded" value={data.totals.refunded}/></section>
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-2"><Activity size={18} className="text-slate-500"/><h2 className="font-semibold">Daily activity</h2></div>{data.daily.length === 0 ? <p className="mt-5 text-sm text-slate-400">No orders recorded in this period.</p> : <div className="mt-5 space-y-3">{data.daily.map((day) => <div key={day.day} className="grid grid-cols-[88px_1fr_44px] items-center gap-3 text-sm"><span className="text-slate-500">{day.day}</span><div className="h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-500" style={{ width: Math.max(3, day.orders / maxOrders * 100) + '%' }}/></div><span className="text-right tabular-nums text-slate-600">{day.orders}</span></div>)}</div>}</section>
    <section className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600"><div className="flex items-center gap-2 font-semibold text-slate-800"><CheckCircle2 size={17}/> Reporting safeguards</div><ul className="mt-3 list-disc space-y-1 pl-5"><li>Only aggregated payment totals are displayed.</li><li>The server restricts this report to authorised administrators.</li><li>Test webhook events do not grant paid subscription access.</li><li>Amounts are shown using the configured ledger currency; if no currency is configured, the dashboard labels the amount as unconfigured.</li></ul><p className="mt-3 text-xs text-slate-400">{data.note}</p></section></>}
  </div></div>
}
