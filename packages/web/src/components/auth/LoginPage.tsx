import { useEffect, useState } from 'react'
import { ArrowRight, GitBranch, KeyRound, LockKeyhole, ShieldCheck, Sparkles, Mail, UserPlus, Eye, EyeOff } from 'lucide-react'
import { useAppStore } from '../../stores/appStore'
import { translate as tr } from '../../lib/i18n'

interface Props {
  onLogin: (apiKey: string) => void
  onCustomerLogin: () => void
  errorMessage?: string
}

type Screen = 'login' | 'register' | 'forgot' | 'reset' | 'verify' | 'api-key'

async function postAuth(path: string, body: Record<string, string>) {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result = await response.json().catch(() => ({})) as { error?: string; message?: string }
  if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.')
  return result
}

export function LoginPage({ onLogin, onCustomerLogin, errorMessage }: Props) {
  const { locale } = useAppStore()
  const t = (key: string, values?: Record<string, string | number>) => tr(locale, key, values)
  const [screen, setScreen] = useState<Screen>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [key, setKey] = useState('')
  const [providers, setProviders] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState(errorMessage || '')
  const [showPassword, setShowPassword] = useState(false)
  const [token, setToken] = useState('')
  const [invitationToken, setInvitationToken] = useState('')

  useEffect(() => {
    fetch('/auth/providers')
      .then(async (response) => response.ok ? response.json() : { providers: [] })
      .then((body: { providers?: unknown }) => {
        if (Array.isArray(body.providers)) setProviders(body.providers.filter((provider): provider is string => typeof provider === 'string'))
      })
      .catch(() => setProviders([]))
    const params = new URLSearchParams(window.location.search)
    const verificationToken = params.get('token')
    if (window.location.pathname === '/invite' && params.get('token')) setScreen('register')
    const invite = params.get('invitationToken') || (window.location.pathname === '/invite' ? params.get('token') : null)
    if (invite) setInvitationToken(invite)
    if (window.location.pathname.endsWith('/verify-email') && verificationToken) {
      setToken(verificationToken)
      setScreen('verify')
    } else if (window.location.pathname.endsWith('/reset-password') && verificationToken) {
      setToken(verificationToken)
      setScreen('reset')
    }
  }, [])

  const changeScreen = (next: Screen) => {
    setError('')
    setNotice('')
    setScreen(next)
    if (next !== 'verify' && next !== 'reset') {
      if (!invitationToken) window.history.replaceState({}, '', '/')
      setToken('')
    }
  }

  const submit = async () => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (screen === 'login') {
        await postAuth('/auth/customer/login', { email, password })
        onCustomerLogin()
      } else if (screen === 'register') {
        if (password !== confirmPassword) throw new Error('Your passwords do not match.')
        await postAuth('/auth/customer/register', { email, password, invitationToken })
        setNotice('If this email address can be registered, a verification email will be sent. Check your inbox.')
      } else if (screen === 'forgot') {
        const result = await postAuth('/auth/customer/request-password-reset', { email })
        setNotice(result.message || 'If the account exists, recovery instructions will be sent.')
      } else if (screen === 'reset') {
        if (password !== confirmPassword) throw new Error('Your passwords do not match.')
        await postAuth('/auth/customer/reset-password', { token, password })
        setNotice('Your password has been updated. You can now sign in.')
        setPassword('')
        setConfirmPassword('')
        setScreen('login')
        window.history.replaceState({}, '', '/')
      } else if (screen === 'verify') {
        await postAuth('/auth/customer/verify-email', { token })
        if (invitationToken) window.history.replaceState({}, '', `/invite?token=${encodeURIComponent(invitationToken)}`)
        else window.history.replaceState({}, '', '/')
        onCustomerLogin()
      } else if (screen === 'api-key') {
        const trimmed = key.trim()
        if (!trimmed) throw new Error('Enter your API key.')
        onLogin(trimmed)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const title = screen === 'register' ? 'Create your jigo account'
    : screen === 'forgot' ? 'Recover your account'
      : screen === 'reset' ? 'Choose a new password'
        : screen === 'verify' ? 'Verify your email'
          : screen === 'api-key' ? 'Developer sign in'
            : 'Welcome back'
  const description = screen === 'register' ? 'Create one secure place for your information.'
    : screen === 'forgot' ? 'Enter your email and we will send recovery instructions if an account exists.'
      : screen === 'reset' ? 'Choose a strong new password for your account.'
        : screen === 'verify' ? 'Confirm your email address to activate your jigo account.'
          : screen === 'api-key' ? 'Sign in with an existing workspace API key.'
            : 'Sign in to continue to your information, all in one place.'

  return (
    <main className="jigo-login min-h-screen bg-[#f6f7fb] px-4 py-5 text-slate-950 sm:px-6 sm:py-8">
      <div className="mx-auto grid min-h-[calc(100svh-40px)] max-w-6xl overflow-hidden rounded-[28px] border border-slate-200/80 bg-white shadow-[0_24px_80px_-36px_rgba(24,24,55,0.28)] sm:min-h-[calc(100svh-64px)] lg:grid-cols-[1.05fr_0.95fr]">
        <section className="relative flex flex-col justify-between overflow-hidden bg-[#17152f] px-6 py-8 text-white sm:px-10 sm:py-11 lg:px-14 lg:py-14">
          <div className="pointer-events-none absolute -right-28 -top-24 h-80 w-80 rounded-full bg-violet-500/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-32 -left-24 h-80 w-80 rounded-full bg-indigo-500/20 blur-3xl" />
          <div className="relative">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-xl font-black text-[#5146c8] shadow-lg shadow-black/20">j</div>
              <div><p className="text-[21px] font-bold tracking-[-0.04em]">jigo</p><p className="text-[11px] text-white/55">Your information, all in one place.</p></div>
            </div>
            <div className="mt-12 max-w-lg sm:mt-16 lg:mt-24">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1.5 text-[11px] font-medium tracking-wide text-violet-100"><Sparkles size={13} />YOUR KNOWLEDGE, CONNECTED</div>
              <h1 className="text-[34px] font-semibold leading-[1.12] tracking-[-0.045em] sm:text-[46px] lg:text-[52px]">Everything you know, <span className="text-violet-300">within reach.</span></h1>
              <p className="mt-5 max-w-md text-[14px] leading-7 text-slate-300 sm:text-[15px]">{t('login.subtitle')}</p>
            </div>
          </div>
          <div className="relative mt-10 grid gap-3 sm:grid-cols-3">
            {[
              [<LockKeyhole size={17} />, t('login.workspaceScoped'), t('login.workspaceScopedDesc')],
              [<ShieldCheck size={17} />, t('login.apiProtected'), t('login.apiProtectedDesc')],
              [<Sparkles size={17} />, t('login.selfHosted'), t('login.selfHostedDesc')],
            ].map(([icon, titleText, detail], index) => (
              <div key={index} className="rounded-2xl border border-white/10 bg-white/[0.06] p-3.5 backdrop-blur-sm sm:p-4">
                <span className="text-violet-200">{icon}</span><p className="mt-3 text-[12px] font-semibold text-white">{titleText}</p><p className="mt-1 text-[11px] leading-4 text-slate-400">{detail}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="flex items-center justify-center px-5 py-9 sm:px-10 sm:py-12 lg:px-12">
          <div className="w-full max-w-[390px]">
            <div className="mb-7">
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-50 text-violet-700">
                {screen === 'register' ? <UserPlus size={22} /> : screen === 'forgot' || screen === 'reset' ? <Mail size={22} /> : <KeyRound size={22} />}
              </div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-violet-700">WELCOME TO JIGO</p>
              <h2 className="mt-2 text-[27px] font-semibold tracking-[-0.035em] text-slate-950 sm:text-[30px]">{title}</h2>
              <p className="mt-2 text-[13px] leading-6 text-slate-500">{description}</p>
            </div>

            {error && <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] leading-5 text-red-700">{error}</div>}
            {notice && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] leading-5 text-emerald-800">{notice}</div>}

            {(screen === 'login' || screen === 'register' || screen === 'forgot') && (
              <label className="mb-4 block">
                <span className="text-[12px] font-semibold text-slate-700">Email address</span>
                <input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 text-[14px] outline-none transition focus:border-violet-400 focus:bg-white focus:ring-4 focus:ring-violet-100" />
              </label>
            )}

            {(screen === 'login' || screen === 'register' || screen === 'reset') && (
              <label className="mb-4 block">
                <span className="text-[12px] font-semibold text-slate-700">{screen === 'reset' ? 'New password' : 'Password'}</span>
                <div className="relative mt-2">
                  <input type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} autoComplete={screen === 'login' ? 'current-password' : 'new-password'} placeholder="At least 12 characters" className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 pr-12 text-[14px] outline-none transition focus:border-violet-400 focus:bg-white focus:ring-4 focus:ring-violet-100" />
                  <button type="button" onClick={() => setShowPassword(v => !v)} className="absolute inset-y-0 right-3 text-slate-400" aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                </div>
              </label>
            )}

            {(screen === 'register' || screen === 'reset') && (
              <label className="mb-4 block">
                <span className="text-[12px] font-semibold text-slate-700">Confirm password</span>
                <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} autoComplete="new-password" placeholder="Enter your password again" className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 text-[14px] outline-none transition focus:border-violet-400 focus:bg-white focus:ring-4 focus:ring-violet-100" />
              </label>
            )}

            {screen === 'verify' && <div className="mb-4 rounded-xl bg-slate-50 px-4 py-3 text-[13px] leading-5 text-slate-600">Select the button below to verify your email and activate your account.</div>}

            {screen === 'api-key' && (
              <label className="mb-4 block"><span className="text-[12px] font-semibold text-slate-700">Workspace API key</span><input type="password" value={key} onChange={e => setKey(e.target.value)} placeholder="od_live_..." className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 text-[14px] outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-100" /></label>
            )}

            <button type="button" onClick={() => void submit()} disabled={busy || ((screen === 'login' || screen === 'register') && (!email.trim() || !password)) || ((screen === 'reset') && !password) || (screen === 'forgot' && !email.trim()) || (screen === 'api-key' && !key.trim())} className="mt-1 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#5146c8] px-4 text-[14px] font-semibold text-white shadow-lg shadow-violet-900/15 transition hover:bg-[#4438b5] disabled:cursor-not-allowed disabled:opacity-45">
              {busy ? 'Please wait…' : screen === 'register' ? 'Create account' : screen === 'forgot' ? 'Send recovery email' : screen === 'reset' ? 'Save new password' : screen === 'verify' ? 'Verify email' : screen === 'api-key' ? 'Sign in with API key' : 'Sign in'}
              {!busy && <ArrowRight size={16} />}
            </button>

            <div className="mt-5 flex flex-wrap justify-center gap-x-4 gap-y-2 text-[12px]">
              {screen === 'login' && <><button type="button" onClick={() => changeScreen('register')} className="font-semibold text-violet-700 hover:text-violet-900">Create account</button><button type="button" onClick={() => changeScreen('forgot')} className="text-slate-500 hover:text-slate-800">Forgot password?</button></>}
              {screen === 'register' && <button type="button" onClick={() => changeScreen('login')} className="font-semibold text-violet-700">Already have an account? Sign in</button>}
              {(screen === 'forgot' || screen === 'reset' || screen === 'verify') && <button type="button" onClick={() => changeScreen('login')} className="font-semibold text-violet-700">Back to sign in</button>}
              {screen === 'login' && <button type="button" onClick={() => changeScreen('api-key')} className="text-slate-400 hover:text-slate-700">Use a workspace API key</button>}
              {screen === 'api-key' && <button type="button" onClick={() => changeScreen('login')} className="font-semibold text-violet-700">Back to customer sign in</button>}
            </div>

            {providers.length > 0 && screen === 'login' && <div className="mt-6 grid gap-2">
              {providers.includes('google') && <a href="/auth/login/google" className="flex h-11 items-center justify-center rounded-xl border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50">{t('login.google')}</a>}
              {providers.includes('github') && <a href="/auth/login/github" className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50"><GitBranch size={15} />{t('login.github')}</a>}
            </div>}
            <div className="mt-8 flex items-center justify-center gap-2 text-[11px] text-slate-400"><ShieldCheck size={13} /><span>Private by design. Built around your knowledge.</span></div>
          </div>
        </section>
      </div>
    </main>
  )
}
