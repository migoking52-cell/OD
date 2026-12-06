import { useEffect, useState } from 'react'
import { CheckCircle2, Mail, ShieldCheck } from 'lucide-react'
import { acceptJigoTeamInvitation } from '../../lib/api'

export function InvitationAcceptancePage() {
  const token = new URLSearchParams(window.location.search).get('token') || ''
  const [status, setStatus] = useState<'ready' | 'accepting' | 'joined' | 'error'>(token ? 'ready' : 'error')
  const [message, setMessage] = useState(token ? '' : 'This invitation link is missing its secure token.')

  const accept = async () => {
    if (!token) return
    setStatus('accepting')
    setMessage('')
    try {
      await acceptJigoTeamInvitation(token)
      setStatus('joined')
      setMessage('You are now a member of the workspace. Your session has been securely switched to the new workspace.')
    } catch (error) {
      setStatus('error')
      setMessage(error instanceof Error ? error.message : 'This invitation could not be accepted.')
    }
  }

  useEffect(() => {
    // The page is intentionally explicit: accepting an invitation is a user action.
  }, [])

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-950 sm:px-6">
      <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
          {status === 'joined' ? <CheckCircle2 size={23} /> : <Mail size={23} />}
        </div>
        <p className="mt-6 text-xs font-bold uppercase tracking-[0.16em] text-violet-700">JIGO TEAM INVITATION</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{status === 'joined' ? 'You joined the workspace' : 'You have been invited to Jigo'}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          {status === 'joined'
            ? message
            : 'Accept this invitation to join the team workspace. You must be signed in with the email address that received the invitation.'}
        </p>
        {status === 'error' && <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{message}</p>}
        {status === 'joined' && <p role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</p>}
        {status !== 'joined' && (
          <button type="button" onClick={() => void accept()} disabled={status === 'accepting' || !token} className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-violet-700 px-4 text-sm font-semibold text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50">
            <ShieldCheck size={17} />{status === 'accepting' ? 'Accepting invitation…' : 'Accept invitation'}
          </button>
        )}
        <p className="mt-5 text-xs leading-5 text-slate-400">Invitation links expire after seven days and can only be used once.</p>
      </section>
    </main>
  )
}
