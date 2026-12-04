import { useEffect, useState } from 'react'
import { GitBranch, KeyRound, Lock, ShieldCheck, Sparkles } from 'lucide-react'
import { useAppStore } from '../../stores/appStore'
import { translate as tr } from '../../lib/i18n'

interface Props {
  onLogin: (apiKey: string) => void
  errorMessage?: string
}

export function LoginPage({ onLogin, errorMessage }: Props) {
  const { locale } = useAppStore()
  const t = (key: string, values?: Record<string, string | number>) => tr(locale, key, values)
  const [key, setKey] = useState('')
  const [providers, setProviders] = useState<string[]>([])

  useEffect(() => {
    fetch('/auth/providers')
      .then(async (response) => response.ok ? response.json() : { providers: [] })
      .then((body: { providers?: unknown }) => {
        if (Array.isArray(body.providers)) {
          setProviders(body.providers.filter((provider): provider is string => typeof provider === 'string'))
        }
      })
      .catch(() => setProviders([]))
  }, [])

  const submit = () => {
    const trimmed = key.trim()
    if (trimmed) onLogin(trimmed)
  }

  return (
    <main className="min-h-dvh overflow-y-auto bg-[#f6f7fc] px-4 py-7 text-slate-950 sm:px-6 sm:py-10">
      <div className="mx-auto grid min-h-[calc(100dvh-3.5rem)] max-w-6xl items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)] lg:gap-14">
        <section className="mx-auto w-full max-w-2xl">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-700 text-white shadow-lg shadow-indigo-200">
              <Sparkles size={23} strokeWidth={2.1} />
            </div>
            <span className="text-2xl font-bold tracking-tight text-slate-950">Jigo</span>
          </div>

          <p className="mt-8 inline-flex items-center gap-2 rounded-full border border-violet-100 bg-white px-3 py-1.5 text-xs font-semibold text-violet-700 shadow-sm">
            <ShieldCheck size={14} />
            {t('login.workspaceScoped')}
          </p>
          <h1 className="mt-5 max-w-xl text-4xl font-bold leading-[1.08] tracking-tight text-slate-950 sm:text-5xl">
            {t('login.headline')}
          </h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-slate-600 sm:text-lg">
            {t('login.subtitle')}
          </p>

          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            {[
              [t('login.workspaceScoped'), t('login.workspaceScopedDesc')],
              [t('login.apiProtected'), t('login.apiProtectedDesc')],
              [t('login.selfHosted'), t('login.selfHostedDesc')],
            ].map(([title, detail]) => (
              <div key={title} className="rounded-2xl border border-slate-200/80 bg-white/90 p-4 shadow-sm">
                <Lock size={17} className="text-violet-600" />
                <p className="mt-3 text-sm font-semibold text-slate-900">{title}</p>
                <p className="mt-1 text-xs leading-5 text-slate-500">{detail}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto w-full max-w-[440px] rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xl shadow-slate-200/60 sm:p-8">
          <div className="mb-7">
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
              <KeyRound size={20} />
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-950">{t('login.apiKeySignIn')}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">{t('login.apiKeyHelp')}</p>
          </div>

          {errorMessage && (
            <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-5 text-red-700">
              {errorMessage}
            </div>
          )}

          <label className="block">
            <span className="text-sm font-semibold text-slate-700">{t('login.apiKey')}</span>
            <input
              type="password"
              autoComplete="current-password"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder="••••••••••••••••"
              className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-base outline-none transition focus:border-violet-400 focus:bg-white focus:ring-4 focus:ring-violet-100"
              onKeyDown={(event) => {
                if (event.key === 'Enter') submit()
              }}
            />
          </label>

          <button
            onClick={submit}
            disabled={!key.trim()}
            className="mt-5 flex h-12 w-full items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t('login.signIn')}
          </button>

          {providers.length > 0 && (
            <div className="mt-5 grid gap-2">
              {providers.includes('google') && (
                <a href="/auth/login/google" className="flex h-11 items-center justify-center rounded-xl border border-slate-200 text-sm font-medium text-slate-700 transition hover:bg-slate-50">
                  {t('login.google')}
                </a>
              )}
              {providers.includes('github') && (
                <a href="/auth/login/github" className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 transition hover:bg-slate-50">
                  <GitBranch size={16} />
                  {t('login.github')}
                </a>
              )}
            </div>
          )}

          <div className="mt-6 rounded-xl bg-slate-50 px-4 py-3">
            <p className="text-xs leading-5 text-slate-500">{t('login.help')}</p>
            <p className="mt-2 border-t border-slate-200 pt-2 text-xs leading-5 text-slate-500">{t('login.accountNotice')}</p>
          </div>
        </section>
      </div>
    </main>
  )
}
