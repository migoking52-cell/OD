import { useEffect, useState } from 'react'
import { Bookmark, Plus, Trash2 } from 'lucide-react'
import { createSavedKnowledge, deleteSavedKnowledge, listSavedKnowledge } from '../../lib/api'
import type { SavedKnowledgeItem } from '../../lib/api'

export function SavedKnowledgePage() {
  const [items, setItems] = useState<SavedKnowledgeItem[]>([])
  const [limit, setLimit] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [error, setError] = useState<string | null>(null)

  const refresh = async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await listSavedKnowledge()
      setItems(result.items)
      setLimit(result.limit)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load saved knowledge.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void refresh() }, [])

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await createSavedKnowledge({ title, content })
      setTitle('')
      setContent('')
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this item.')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id: string) => {
    if (!confirm('Delete this saved knowledge item?')) return
    try {
      await deleteSavedKnowledge(id)
      setItems((current) => current.filter((item) => item.id !== id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete this item.')
    }
  }

  return (
    <div className="min-h-full bg-slate-50 px-6 py-6 text-slate-950">
      <div className="mx-auto max-w-5xl space-y-5">
        <header>
          <p className="text-[13px] font-medium text-violet-700">JIGO KNOWLEDGE</p>
          <h2 className="mt-1 text-[26px] font-semibold">Saved knowledge</h2>
          <p className="mt-2 text-[14px] leading-6 text-slate-500">Keep useful notes and information together in your personal knowledge library.</p>
        </header>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-semibold">Save a new item</h3>
            <span className="text-xs text-slate-500">{items.length} / {limit} saved</span>
          </div>
          <label className="mt-4 block text-xs font-semibold text-slate-600">Title</label>
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} placeholder="Give this note a title" className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-violet-400" />
          <label className="mt-3 block text-xs font-semibold text-slate-600">Information</label>
          <textarea value={content} onChange={(event) => setContent(event.target.value)} maxLength={20000} rows={5} placeholder="Write the information you want to keep..." className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm outline-none focus:border-violet-400" />
          <div className="mt-3 flex justify-end">
            <button onClick={() => void save()} disabled={saving || !title.trim() || !content.trim() || items.length >= limit} className="inline-flex h-10 items-center gap-2 rounded-lg bg-violet-700 px-4 text-sm font-semibold text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50">
              <Plus size={15} /> {saving ? 'Saving…' : 'Save knowledge'}
            </button>
          </div>
        </section>
        <section className="space-y-3">
          {loading ? <p className="py-8 text-center text-sm text-slate-400">Loading saved knowledge…</p> : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center">
              <Bookmark size={28} className="mx-auto text-slate-300" />
              <p className="mt-3 font-medium text-slate-700">Your knowledge library is empty</p>
              <p className="mt-1 text-sm text-slate-400">Save a note above to keep it here.</p>
            </div>
          ) : items.map((item) => (
            <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-semibold text-slate-900">{item.title}</h3>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">{item.content}</p>
                  <p className="mt-3 text-[11px] text-slate-400">Saved {new Date(item.created_at).toLocaleString()}</p>
                </div>
                <button onClick={() => void remove(item.id)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${item.title}`}>
                  <Trash2 size={15} />
                </button>
              </div>
            </article>
          ))}
        </section>
      </div>
    </div>
  )
}
