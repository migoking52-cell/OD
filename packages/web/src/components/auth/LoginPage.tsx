import { useEffect, useState } from 'react'
import { ArrowRight, GitBranch, KeyRound, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react'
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
    <main className="jigo-login min-h-screen bg-[#f6f7fb] px-4 py-5 text-slate-950 sm:px-6 sm:py-8">
      <div className="mx-auto grid min-h-[calc(100svh-40px)] max-w-6xl overflow-hidden rounded-[28px] border border-slate-200/80 bg-white shadow-[0_24px_80px_-36px_rgba(24,24,55,0.28)] sm:min-h-[calc(100svh-64px)] lg:grid-cols-[1.05fr_0.95fr]">
        <section className="relative flex flex-col justify-between overflow-hidden bg-[#17152f] px-6 py-8 text-white sm:px-10 sm:py-11 lg:px-14 lg:py-14">
          <div className="pointer-events-none absolute -right-28 -top-24 h-80 w-80 rounded-full bg-violet-500/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-32 -left-24 h-80 w-80 rounded-full bg-indigo-500/20 blur-3xl" />

          <div className="relative">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-xl font-black text-[#5146c8] shadow-lg shadow-black/20">j</div>
              <div>
                <p className="text-[21px] font-bold tracking-[-0.04em]">jigo</p>
                <p className="text-[11px] text-white/55">Your information, all in one place.</p>
              </div>
            </div>

            <div className="mt-12 max-w-lg sm:mt-16 lg:mt-24">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1.5 text-[11px] font-medium tracking-wide text-violet-100">
                <Sparkles size={13} />
                YOUR KNOWLEDGE, CONNECTED
              </div>
              <h1 className="text-[34px] font-semibold leading-[1.12] tracking-[-0.045em] sm:text-[46px] lg:text-[52px]">
                Everything you know, <span className="text-violet-300">within reach.</span>
              </h1>
              <p className="mt-5 max-w-md text-[14px] leading-7 text-slate-300 sm:text-[15px]">
                {t('login.subtitle')}
              </p>
            </div>
          </div>

          <div className="relative mt-10 grid gap-3 sm:grid-cols-3">
            {[
              [<LockKeyhole size={17} />, t('login.workspaceScoped'), t('login.workspaceScopedDesc')],
              [<ShieldCheck size={17} />, t('login.apiProtected'), t('login.apiProtectedDesc')],
              [<Sparkles size={17} />, t('login.selfHosted'), t('login.selfHostedDesc')],
            ].map(([icon, title, detail], index) => (
              <div key={index} className="rounded-2xl border border-white/10 bg-white/[0.06] p-3.5 backdrop-blur-sm sm:p-4">
                <span className="text-violet-200">{icon}</span>
                <p className="mt-3 text-[12px] font-semibold text-white">{title}</p>
                <p className="mt-1 text-[11px] leading-4 text-slate-400">{detail}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="flex items-center justify-center px-5 py-9 sm:px-10 sm:py-12 lg:px-12">
          <div className="w-full max-w-[390px]">
            <div className="mb-8">
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-50 text-violet-700">
                <KeyRound size={22} />
              </div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-violet-700">WELCOME TO JIGO</p>
              <h2 className="mt-2 text-[27px] font-semibold tracking-[-0.035em] text-slate-950 sm:text-[30px]">{t('login.apiKeySignIn')}</h2>
              <p className="mt-2 text-[13px] leading-6 text-slate-500">{t('login.apiKeyHelp')}</p>
            </div>

            {errorMessage && (
              <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] leading-5 text-red-700">
                {errorMessage}
              </div>
            )}

            <label className="block">
              <span className="text-[12px] font-semibold text-slate-700">{t('login.apiKey')}</span>
              <input
                type="password"
                value={key}
                onChange={(event) => setKey(event.target.value)}
                placeholder="od_live_..."
                autoComplete="current-password"
                className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 text-[14px] outline-none transition focus:border-violet-400 focus:bg-white focus:ring-4 focus:ring-violet-100"
                onKeyDown={(event) => {
                  if (event.key === 'Enter') submit()
                }}
              />
            </label>

            <button
              type="button"
              onClick={submit}
              disabled={!key.trim()}
              className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#5146c8] px-4 text-[14px] font-semibold text-white shadow-lg shadow-violet-900/15 transition hover:bg-[#4438b5] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {t('login.signIn')}
              <ArrowRight size={16} />
            </button>

            {providers.length > 0 && (
              <div className="mt-6 grid gap-2">
                {providers.includes('google') && (
                  <a href="/auth/login/google" className="flex h-11 items-center justify-center rounded-xl border border-slate-200 text-[13px] font-medium text-slate-700 transition hover:bg-slate-50">
                    {t('login.google')}
                  </a>
                )}
                {providers.includes('github') && (
                  <a href="/auth/login/github" className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 text-[13px] font-medium text-slate-700 transition hover:bg-slate-50">
                    <GitBranch size={15} />
                    {t('login.github')}
                  </a>
                )}
              </div>
            )}

            <p className="mt-6 text-center text-[11px] leading-5 text-slate-400">{t('login.help')}</p>
            <div className="mt-8 flex items-center justify-center gap-2 text-[11px] text-slate-400">
              <ShieldCheck size={13} />
              <span>Private by design. Built around your knowledge.</span>
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}
