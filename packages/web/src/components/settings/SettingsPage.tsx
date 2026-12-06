import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { CheckCircle2, Monitor, Moon, RefreshCw, Server, Sun, Crown, Users } from 'lucide-react'
import { getHealth, getPluginHealth, getWorkbench, getJigoAccountProfile, logoutJigoCustomer, type JigoAccountProfile } from '../../lib/api'
import { useAppStore } from '../../stores/appStore'
import type { RAGProfile, WorkbenchResponse } from '../../lib/types'
import { translate as tr } from '../../lib/i18n'

interface SubscriptionInfo {
  plan: 'free' | 'premium' | 'professional'
  status: string
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  aiUsage: { used: number; limit: number; remaining: number; resetsAt: string }
  entitlements: {
    ads: boolean
    adsEnabled?: boolean
    aiUsage: string
    informationSources: string
    advancedSearchAndOrganization: boolean
    savedKnowledge: boolean
    documentAnalysis: boolean
    teamCollaboration: boolean
    prioritySupport: boolean
  }
}

interface BenchmarkModel {
  name: string
  version: string
  capabilities: Record<string, boolean | undefined>
  health: { healthy: boolean; message?: string } | null
  generation: { latencyMs: number; tokensPerSec: number } | { error: string } | null
  embedding: { latencyMs: number; textsPerSec: number } | { error: string } | null
}

function SettingCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="text-[15px] font-semibold text-slate-950">{title}</h3>
      {description && <p className="mt-1 text-[13px] leading-5 text-slate-500">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <div className="mt-1 break-words text-[13px] text-slate-800">{value}</div>
    </div>
  )
}

export function SettingsPage() {
  const { profile, setProfile, theme, setTheme, locale, setLocale } = useAppStore()
  const t = (key: string, values?: Record<string, string | number>) => tr(locale, key, values)
  const [account, setAccount] = useState<JigoAccountProfile | null>(null)\n  const [accountError, setAccountError] = useState<string | null>(null)\n  const [accountBusy, setAccountBusy] = useState(false)\n  const [health, setHealth] = useState<{ status: string; version: string } | null>(null)
  const [workbench, setWorkbench] = useState<WorkbenchResponse | null>(null)
  const [models, setModels] = useState<BenchmarkModel[]>([])
  const [subscription, setSubscription] = useState<SubscriptionInfo | null>(null)
  const [subscriptionError, setSubscriptionError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = async () => {
    setLoading(true)
    setError(null)
    try {
      const [nextHealth, nextWorkbench, modelData] = await Promise.all([
        getHealth(),
        getWorkbench(),
        getPluginHealth().catch(() => ({ plugins: [] })),
      ])
      setHealth(nextHealth)\n      try { setAccount(await getJigoAccountProfile()); setAccountError(null) } catch (accountErr) { setAccount(null); setAccountError(accountErr instanceof Error ? accountErr.message : 'Account details are unavailable.') }
      setWorkbench(nextWorkbench)
      setModels(modelData.plugins
        .filter((plugin) => plugin.type === 'model')
        .map((plugin) => ({
          name: plugin.name,
          version: plugin.version,
          capabilities: {},
          health: plugin.health,
          generation: null,
          embedding: null,
        })))
      try {
        const response = await fetch('/api/v1/account/subscription', { credentials: 'same-origin' })
        if (!response.ok) throw new Error(response.status === 401 ? 'Sign in to view your membership.' : 'Membership information is temporarily unavailable.')
        setSubscription(await response.json() as SubscriptionInfo)
        setSubscriptionError(null)
      } catch (subscriptionErr) {
        setSubscription(null)
        setSubscriptionError(subscriptionErr instanceof Error ? subscriptionErr.message : 'Membership information is temporarily unavailable.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('settings.subtitle'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
  }, [])

  return (
    <div className="min-h-full bg-slate-50 px-6 py-6 text-slate-950">
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[13px] font-medium text-blue-600">{t('settings.eyebrow')}</p>
            <h2 className="mt-1 text-[26px] font-semibold tracking-normal">{t('settings.title')}</h2>
            <p className="mt-2 max-w-2xl text-[14px] leading-6 text-slate-500">
              {t('settings.subtitle')}
            </p>
          </div>
          <button
            onClick={() => void refresh()}
            className="flex h-9 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-600 shadow-sm hover:bg-slate-50"
          >
            <RefreshCw size={15} />
            {t('common.refresh')}
          </button>
        </header>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        )}

        {loading ? (
          <div className="rounded-lg border border-slate-200 bg-white px-5 py-12 text-center text-[14px] text-slate-400 shadow-sm">
            {t('common.loading')}
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
            <section className="rounded-lg border border-violet-200 bg-white p-5 shadow-sm lg:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-violet-700">JIGO ACCOUNT</p>
                  <h3 className="mt-1 text-[18px] font-semibold text-slate-950">Account and profile</h3>
                  <p className="mt-1 text-[13px] text-slate-500">Your signed-in account details and current workspace.</p>
                </div>
                <button type="button" disabled={accountBusy} onClick={async () => { setAccountBusy(true); try { await logoutJigoCustomer(); window.location.assign('/') } catch (err) { setAccountError(err instanceof Error ? err.message : 'Sign out failed.') } finally { setAccountBusy(false) } }} className="rounded-lg border border-slate-200 px-4 py-2 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{accountBusy ? 'Signing out…' : 'Sign out'}</button>
              </div>
              {accountError && <p role="status" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-800">{accountError}</p>}
              {account && <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Field label="Email address" value={account.email} />
                <Field label="Workspace" value={account.workspace} />
                <Field label="Workspace role" value={account.role} />
                <Field label="Current plan" value={account.plan} />
              </div>}
            </section>

            <SettingCard title={t('settings.appearance')} description={t('settings.appearanceDesc')}>
              <div className="grid grid-cols-3 gap-2">
                {([
                  ['system', Monitor],
                  ['light', Sun],
                  ['dark', Moon],
                ] as const).map(([value, Icon]) => (
                  <button
                    key={value}
                    onClick={() => setTheme(value)}
                    className={`flex h-10 items-center justify-center gap-2 rounded-md border text-[13px] font-medium capitalize ${
                      theme === value
                        ? 'border-blue-200 bg-blue-50 text-blue-600'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon size={15} />
                    {t(`settings.theme.${value}`)}
                  </button>
                ))}
              </div>
            </SettingCard>

            <SettingCard title={t('settings.language')} description={t('settings.languageDesc')}>
              <div className="grid grid-cols-2 gap-2">
                {(['en', 'ko'] as const).map((value) => (
                  <button
                    key={value}
                    onClick={() => setLocale(value)}
                    className={`h-10 rounded-md border text-[13px] font-medium ${
                      locale === value
                        ? 'border-blue-200 bg-blue-50 text-blue-600'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {t(`settings.language.${value}`)}
                  </button>
                ))}
              </div>
            </SettingCard>

            <SettingCard title={t('settings.ragProfile')} description={t('settings.ragProfileDesc')}>
              <div className="grid grid-cols-3 gap-2">
                {(['fast', 'balanced', 'precise'] as RAGProfile[]).map((value) => (
                  <button
                    key={value}
                    onClick={() => setProfile(value)}
                    className={`h-10 rounded-md border text-[13px] font-medium capitalize ${
                      profile === value
                        ? 'border-blue-200 bg-blue-50 text-blue-600'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {t(`settings.profile.${value}`)}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-[12px] leading-5 text-slate-500">
                {profile === 'fast'
                  ? t('settings.profile.fastDesc')
                  : profile === 'balanced'
                    ? t('settings.profile.balancedDesc')
                    : t('settings.profile.preciseDesc')}
              </p>
            </SettingCard>

            <section className="rounded-lg border border-violet-200 bg-white p-5 shadow-sm lg:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-violet-700">JIGO MEMBERSHIPS</p>
                  <h3 className="mt-1 text-[18px] font-semibold text-slate-950">Your membership</h3>
                  <p className="mt-1 max-w-2xl text-[13px] leading-5 text-slate-500">Your current plan is loaded from your jigo account. Paid upgrades are not available yet.</p>
                </div>
                <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-800">Payments not enabled</span>
              </div>
              {subscriptionError && <p role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">{subscriptionError}</p>}
              {subscription && <div className="mt-4 rounded-xl border border-violet-200 bg-violet-50/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><p className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">CURRENT PLAN</p><p className="mt-1 text-[20px] font-bold capitalize text-slate-950">{subscription.plan}</p></div>
                  <span className="rounded-full bg-white px-3 py-1 text-[11px] font-semibold capitalize text-slate-700">{subscription.status.replaceAll('_', ' ')}</span>
                </div>
                <div className="mt-3 grid gap-2 text-[12px] text-slate-600 sm:grid-cols-2">
                  <p>Ad eligibility: <strong>{subscription.entitlements.ads ? 'Free plan' : 'Ad-free plan'}</strong></p>
                  <p>Ad delivery: <strong>{subscription.entitlements.adsEnabled ? 'Enabled' : 'Not configured'}</strong></p>
                  <p>AI requests today: <strong>{subscription.aiUsage.used} / {subscription.aiUsage.limit}</strong></p>
                  <p>Remaining today: <strong>{subscription.aiUsage.remaining}</strong></p>
                  <p>Information sources: <strong className="capitalize">{subscription.entitlements.informationSources}</strong></p>
                  <p>Saved knowledge: <strong>{subscription.entitlements.savedKnowledge ? 'Included' : 'Not included'}</strong></p>
                </div>
                <div className="mt-4">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-500">
                    <span>Daily AI usage</span>
                    <span>{Math.min(100, Math.round(subscription.aiUsage.used / Math.max(1, subscription.aiUsage.limit) * 100))}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-violet-600" style={{ width: `${Math.min(100, subscription.aiUsage.used / Math.max(1, subscription.aiUsage.limit) * 100)}%` }} />
                  </div>
                </div>
                <p className="mt-3 text-[11px] text-slate-500">Daily AI allowance resets {new Date(subscription.aiUsage.resetsAt).toLocaleString()}</p>
                {subscription.currentPeriodEnd && <p className="mt-1 text-[11px] text-slate-500">Current billing period ends {new Date(subscription.currentPeriodEnd).toLocaleDateString()}</p>}
              </div>}
              <div className="mt-5 grid gap-4 md:grid-cols-3">
                <div className="rounded-xl border border-slate-200 p-4">
                  <p className="text-[14px] font-semibold text-slate-900">Free</p>
                  <p className="mt-2 text-[30px] font-bold tracking-tight text-slate-950">$0<span className="text-[12px] font-normal text-slate-400"> / month</span></p>
                  <ul className="mt-4 space-y-2 text-[12px] leading-5 text-slate-600">
                    <li>• Advertisements</li>
                    <li>• Basic AI usage</li>
                    <li>• Basic information connections</li>
                    <li>• Basic search and organization</li>
                  </ul>
                  <p className="mt-5 rounded-lg bg-slate-50 px-3 py-2 text-center text-[12px] font-medium text-slate-500">Included plan concept</p>
                </div>
                <div className="rounded-xl border-2 border-violet-300 bg-violet-50/40 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[14px] font-semibold text-slate-900">Premium</p>
                    <span className="rounded-full bg-violet-100 px-2 py-1 text-[10px] font-bold text-violet-800">POPULAR</span>
                  </div>
                  <p className="mt-2 text-[30px] font-bold tracking-tight text-slate-950">$15<span className="text-[12px] font-normal text-slate-400"> / month</span></p>
                  <ul className="mt-4 space-y-2 text-[12px] leading-5 text-slate-600">
                    <li>• No advertisements</li>
                    <li>• Higher AI usage limits</li>
                    <li>• More connected information sources</li>
                    <li>• Advanced search and organization</li>
                    <li>• Saved knowledge</li>
                  </ul>
                  <button type="button" disabled className="mt-5 w-full rounded-lg bg-violet-700 px-3 py-2.5 text-[12px] font-semibold text-white opacity-55">Upgrade coming soon</button>
                </div>
                <div className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-center gap-2">
                    <Crown size={15} className="text-violet-700" />
                    <p className="text-[14px] font-semibold text-slate-900">Professional</p>
                  </div>
                  <p className="mt-2 text-[30px] font-bold tracking-tight text-slate-950">$30<span className="text-[12px] font-normal text-slate-400"> / month</span></p>
                  <ul className="mt-4 space-y-2 text-[12px] leading-5 text-slate-600">
                    <li>• Everything in Premium</li>
                    <li>• More AI capacity</li>
                    <li>• Advanced document analysis</li>
                    <li>• Team collaboration</li>
                    <li>• Priority support</li>
                  </ul>
                  <button type="button" disabled className="mt-5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-[12px] font-semibold text-slate-500">Upgrade coming soon</button>
                </div>
              </div>
              <div className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-3 text-[12px] leading-5 text-slate-500">
                <Users size={15} className="mt-0.5 shrink-0" />
                <span>Daily AI request limits are currently enforced on both chat endpoints. Saved-knowledge and connected-source limits are enforced by the server. Professional team invitations are checked against workspace membership and seat limits. Payment upgrades are unavailable while Jigo evaluates its payment-provider options.</span>
              </div>
            </section>

            <SettingCard title={t('settings.server')} description={t('settings.serverDesc')}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('common.status')} value={health?.status || t('common.unknown')} />
                <Field label={t('settings.version')} value={health?.version || t('common.unknown')} />
                <Field label={t('settings.workspace')} value={workbench?.workspace.name || t('common.unknown')} />
                <Field label={t('settings.mode')} value={workbench?.workspace.mode || t('common.unknown')} />
              </div>
            </SettingCard>

            <SettingCard title={t('settings.corpusReadiness')} description={t('settings.corpusReadinessDesc')}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('common.documents')} value={workbench?.corpus.documents ?? 0} />
                <Field label={t('common.chunks')} value={workbench?.corpus.chunks ?? 0} />
                <Field label={t('dashboard.connectors')} value={`${workbench?.connectors.active ?? 0}/${workbench?.connectors.total ?? 0} ${t('common.active')}`} />
                <Field label={t('settings.modelStatus')} value={workbench?.health.modelStatus || t('common.unknown')} />
                <Field label={t('settings.modelProvider')} value={workbench?.health.modelProvider || t('common.unknown')} />
                <Field label={t('settings.embeddingDimensions')} value={workbench?.health.embeddingDimensions || t('common.unknown')} />
              </div>
              {workbench?.health.issues.map((issue) => (
                <div key={issue.code} className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-3">
                  <p className="text-[12px] font-semibold text-amber-900">{t('settings.actionRequired')}</p>
                  <p className="mt-1 text-[12px] leading-5 text-amber-800">
                    {issue.code === 'model_unavailable'
                      ? t('settings.modelUnavailableAction', {
                          provider: workbench.health.modelProvider || t('common.unknown'),
                        })
                      : issue.action}
                  </p>
                </div>
              ))}
            </SettingCard>

            <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
              <div className="flex items-center gap-2">
                <Server size={17} className="text-slate-500" />
                <h3 className="text-[15px] font-semibold text-slate-950">{t('settings.modelProviders')}</h3>
              </div>
              {models.length === 0 ? (
                <p className="mt-4 text-[13px] text-slate-400">{t('settings.noModels')}</p>
              ) : (
                <div className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {models.map((model) => (
                    <div key={model.name} className="px-4 py-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-[14px] font-semibold text-slate-900">{model.name}</p>
                          <CheckCircle2 size={14} className={model.health?.healthy ? 'text-emerald-500' : 'text-slate-300'} />
                        </div>
                        <p className="mt-1 text-[12px] text-slate-400">v{model.version} · {model.health?.message || t('common.notRecorded')}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
