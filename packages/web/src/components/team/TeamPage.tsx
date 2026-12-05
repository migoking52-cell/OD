import { useEffect, useState } from 'react'
import { MailPlus, Users } from 'lucide-react'
import { getJigoTeam, inviteJigoTeamMember } from '../../lib/api'
import type { JigoTeamMember } from '../../lib/api'

export function TeamPage() {
  const [members, setMembers] = useState<JigoTeamMember[]>([])
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const refresh = async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await getJigoTeam()
      setMembers(result.members)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your team.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void refresh() }, [])

  const invite = async () => {
    setSending(true)
    setError(null)
    setMessage(null)
    try {
      const result = await inviteJigoTeamMember(email.trim())
      setEmail('')
      setMessage(`Invitation sent. It expires ${new Date(result.expiresAt).toLocaleDateString()}.`)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send invitation.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="min-h-full bg-slate-50 px-6 py-6 text-slate-950">
      <div className="mx-auto max-w-5xl space-y-5">
        <header>
          <p className="text-[13px] font-medium text-violet-700">JIGO PROFESSIONAL</p>
          <h2 className="mt-1 text-[26px] font-semibold">Team collaboration</h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">Invite people to your workspace. Invitations are sent by email and expire after seven days.</p>
        </header>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {message && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</p>}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2"><MailPlus size={18} className="text-violet-700"/><h3 className="font-semibold">Invite a teammate</h3></div>
          <label className="mt-4 block text-xs font-semibold text-slate-600">Teammate email address</label>
          <div className="mt-1 flex flex-col gap-2 sm:flex-row">
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-violet-400"/>
            <button onClick={() => void invite()} disabled={sending || !email.trim()} className="h-10 rounded-lg bg-violet-700 px-4 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-50">{sending ? 'Sending…' : 'Send invitation'}</button>
          </div>
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2"><Users size={18} className="text-slate-500"/><h3 className="font-semibold">Workspace members</h3><span className="ml-auto text-xs text-slate-500">{members.length} members</span></div>
          {loading ? <p className="py-8 text-center text-sm text-slate-400">Loading team…</p> : members.length === 0 ? <p className="py-8 text-center text-sm text-slate-400">No team members found.</p> : (
            <ul className="mt-4 divide-y divide-slate-100">
              {members.map((member) => <li key={member.user_id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium text-slate-800">{member.email || 'Workspace member'}</p><p className="text-xs capitalize text-slate-400">{member.role}</p></div><span className="text-xs text-slate-400">{new Date(member.created_at).toLocaleDateString()}</span></li>)}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
