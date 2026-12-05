import { useAppStore } from '../../stores/appStore'
import { useChatStore } from '../../stores/chatStore'
import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { deleteConversation, getConversationMessages, listConversations, listJigoWorkspaces, switchJigoWorkspace } from '../../lib/api'
import type { ChatMessage, Conversation, ConversationMessage, SearchResult } from '../../lib/types'
import {
  Clock3,
  FileText,
  Folder,
  Link2,
  Bookmark,
  Users,
  MessageSquare,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { translate as tr, type Locale } from '../../lib/i18n'

type PageId = 'chat' | 'documents' | 'collections' | 'knowledge' | 'team' | 'connectors' | 'health' | 'settings'

const NAV_ITEMS: { id: PageId; labelKey: string; icon: ReactNode }[] = [
  { id: 'chat', labelKey: 'nav.ask', icon: <Search size={19} strokeWidth={2} /> },
  { id: 'documents', labelKey: 'nav.documents', icon: <FileText size={19} strokeWidth={1.9} /> },
  { id: 'collections', labelKey: 'nav.collections', icon: <Folder size={19} strokeWidth={1.9} /> },
  { id: 'knowledge', labelKey: 'Saved knowledge', icon: <Bookmark size={19} strokeWidth={1.9} /> },
  { id: 'team', labelKey: 'Team', icon: <Users size={19} strokeWidth={1.9} /> },
  { id: 'connectors', labelKey: 'nav.connections', icon: <Link2 size={19} strokeWidth={1.9} /> },
  { id: 'health', labelKey: 'nav.activity', icon: <Clock3 size={19} strokeWidth={1.9} /> },
]

function NavButton({ item, active, locale, onClick }: { item: { id: PageId; labelKey: string; icon: ReactNode }; active: boolean; locale: Locale; onClick: () => void }) {
  const label = tr(locale, item.labelKey)
  return (
    <button
      onClick={onClick}
      className={`flex h-11 w-full items-center justify-center gap-3 rounded-lg px-0 text-[14px] font-medium transition-colors lg:justify-start lg:px-4 ${
        active
          ? 'bg-blue-50 text-blue-600'
          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
      }`}
      aria-label={label}
      title={label}
    >
      <span className={active ? 'text-blue-600' : 'text-slate-500'}>{item.icon}</span>
      <span className="hidden lg:inline">{label}</span>
    </button>
  )
}

function LogoMark() {
  return (
    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-violet-100 bg-violet-50 text-violet-700 shadow-sm">
      <span className="text-[19px] font-black leading-none">j</span>
    </div>
  )
}

function getConversationTimestamp(conversation: Conversation, field: 'updated' | 'created') {
  const value = field === 'updated'
    ? conversation.updatedAt || conversation.updated_at || conversation.createdAt || conversation.created_at
    : conversation.createdAt || conversation.created_at || conversation.updatedAt || conversation.updated_at
  return value ? new Date(value).getTime() : 0
}

function formatConversationDate(conversation: Conversation, locale: Locale) {
  const value = conversation.updatedAt || conversation.updated_at || conversation.createdAt || conversation.created_at
  if (!value) return ''
  return new Date(value).toLocaleDateString(locale === 'ko' ? 'ko-KR' : 'en-US', { month: 'short', day: 'numeric' })
}

function parseSources(value: ConversationMessage['sources']): SearchResult[] | undefined {
  if (!value) return undefined
  if (Array.isArray(value)) return value
  try {
    const parsed: unknown = JSON.parse(value)
    if (Array.isArray(parsed)) return parsed as SearchResult[]
  } catch {}
  return undefined
}

function toChatMessage(message: ConversationMessage): ChatMessage {
  const confidenceScore = message.confidenceScore ?? message.confidence_score
  const createdAt = message.createdAt || message.created_at
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    sources: parseSources(message.sources),
    confidence: confidenceScore === null || confidenceScore === undefined
      ? undefined
      : { score: confidenceScore, level: confidenceScore >= 0.75 ? 'high' : confidenceScore >= 0.45 ? 'medium' : 'low', reason: 'Restored from saved conversation' },
    profile: message.profileUsed || message.profile_used,
    timestamp: createdAt ? new Date(createdAt).getTime() : Date.now(),
  }
}

export function Sidebar() {
  const { currentPage, setPage, locale } = useAppStore()
  const t = (key: string, values?: Record<string, string | number>) => tr(locale, key, values)
  const {
    conversations,
    conversationsLoading,
    conversationId,
    conversationSort,
    clearMessages,
    setActiveError,
    setConversationId,
    setConversationSort,
    setConversations,
    setConversationsLoading,
    setMessages,
  } = useChatStore()
  const [loadingConversationId, setLoadingConversationId] = useState<string | null>(null)
  const [deletingConversationId, setDeletingConversationId] = useState<string | null>(null)
  const [customerWorkspaces, setCustomerWorkspaces] = useState<Array<{ id: string; name: string; role: string; created_at: string }>>([])
  const [activeCustomerWorkspaceId, setActiveCustomerWorkspaceId] = useState('')
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false)
  const [workspaceSwitchError, setWorkspaceSwitchError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void listJigoWorkspaces().then((result) => {
      if (cancelled) return
      setCustomerWorkspaces(result.workspaces)
      setActiveCustomerWorkspaceId(result.activeWorkspaceId)
    }).catch(() => {
      // Non-customer/API-key sessions do not expose Jigo customer workspaces.
    })
    return () => { cancelled = true }
  }, [])

  const handleWorkspaceSwitch = async (workspaceId: string) => {
    if (!workspaceId || workspaceId === activeCustomerWorkspaceId || switchingWorkspace) return
    setSwitchingWorkspace(true)
    setWorkspaceSwitchError(null)
    try {
      await switchJigoWorkspace(workspaceId)
      window.location.reload()
    } catch (error) {
      setWorkspaceSwitchError(error instanceof Error ? error.message : 'Could not switch workspace.')
      setSwitchingWorkspace(false)
    }
  }

  const sortedConversations = useMemo(() => {
    return [...conversations].sort((a, b) => {
      if (conversationSort === 'title') {
        return (a.title || t('chat.untitled')).localeCompare(b.title || t('chat.untitled'))
      }
      return getConversationTimestamp(b, conversationSort) - getConversationTimestamp(a, conversationSort)
    })
  }, [conversationSort, conversations, locale])

  const refreshConversations = async () => {
    setConversationsLoading(true)
    try {
      const result = await listConversations({ limit: 80 })
      setConversations(result.conversations)
    } catch (error) {
      setActiveError(error instanceof Error ? error.message : t('chat.errorSessions'))
    } finally {
      setConversationsLoading(false)
    }
  }

  useEffect(() => {
    void refreshConversations()
  }, [])

  const handleNewChat = () => {
    clearMessages()
    setPage('chat')
  }

  const handleOpenConversation = async (conversation: Conversation) => {
    setLoadingConversationId(conversation.id)
    setActiveError(null)
    try {
      const result = await getConversationMessages(conversation.id)
      setMessages(result.messages.map(toChatMessage))
      setConversationId(conversation.id)
      setPage('chat')
    } catch (error) {
      setActiveError(error instanceof Error ? error.message : t('chat.errorSessions'))
    } finally {
      setLoadingConversationId(null)
    }
  }

  const handleDeleteConversation = async (conversation: Conversation) => {
    if (!confirm(`${t('common.delete')} "${conversation.title || t('chat.untitled')}"?`)) return
    setDeletingConversationId(conversation.id)
    setActiveError(null)
    try {
      await deleteConversation(conversation.id)
      if (conversationId === conversation.id) clearMessages()
      await refreshConversations()
    } catch (error) {
      setActiveError(error instanceof Error ? error.message : t('chat.errorSessions'))
    } finally {
      setDeletingConversationId(null)
    }
  }

  return (
    <aside className="flex h-screen w-[72px] shrink-0 flex-col border-r border-slate-200 bg-white lg:w-[264px]">
      <div className="flex h-[72px] items-center justify-center gap-3 px-2 lg:justify-start lg:px-5">
        <LogoMark />
        <div className="hidden min-w-0 lg:block"><h1 className="text-[21px] font-bold tracking-[-0.04em] text-slate-950">jigo</h1><p className="text-[10px] text-slate-400">Your information, all in one place.</p></div>
      </div>

      {customerWorkspaces.length > 1 && (
        <div className="hidden px-4 pb-2 lg:block">
          <label htmlFor="jigo-workspace-switcher" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Workspace</label>
          <select
            id="jigo-workspace-switcher"
            value={activeCustomerWorkspaceId}
            disabled={switchingWorkspace}
            onChange={(event) => void handleWorkspaceSwitch(event.target.value)}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] font-medium text-slate-700 outline-none focus:border-violet-300 disabled:opacity-60"
          >
            {customerWorkspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>{workspace.name} · {workspace.role}</option>
            ))}
          </select>
          {switchingWorkspace && <p className="mt-1 text-[10px] text-slate-400">Switching workspace…</p>}
          {workspaceSwitchError && <p role="alert" className="mt-1 text-[10px] text-red-600">{workspaceSwitchError}</p>}
        </div>
      )}

      <nav className="px-2 pt-3">
        <button
          onClick={handleNewChat}
          className="mb-2 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-0 text-[14px] font-medium text-white shadow-sm hover:bg-blue-700 lg:px-4"
          aria-label={t('nav.newChat')}
          title={t('nav.newChat')}
        >
          <Plus size={16} strokeWidth={2} />
          <span className="hidden lg:inline">{t('nav.newChat')}</span>
        </button>
        <div className="space-y-1">
          {NAV_ITEMS.map((item) => (
            <NavButton
              key={item.id}
              item={item}
              locale={locale}
              active={currentPage === item.id}
              onClick={() => setPage(item.id)}
            />
          ))}
        </div>
      </nav>

      <div className="mt-8 hidden min-h-0 flex-1 px-5 lg:block">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t('nav.recent')}</p>
          <select
            value={conversationSort}
            onChange={(event) => setConversationSort(event.target.value as 'updated' | 'created' | 'title')}
            className="h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-500 outline-none"
            aria-label={t('nav.recent')}
          >
            <option value="updated">{t('nav.sort.updated')}</option>
            <option value="created">{t('nav.sort.created')}</option>
            <option value="title">{t('nav.sort.title')}</option>
          </select>
        </div>
        {conversationsLoading ? (
          <p className="text-[13px] leading-5 text-slate-400">{t('nav.loadingConversations')}</p>
        ) : sortedConversations.length > 0 ? (
          <div className="max-h-[calc(100vh-430px)] space-y-1 overflow-auto pr-1">
            {sortedConversations.map((conversation) => {
              const active = conversation.id === conversationId
              const busy = loadingConversationId === conversation.id || deletingConversationId === conversation.id
              return (
                <div
                  key={conversation.id}
                  className={`group flex items-center gap-2 rounded-md px-2 py-2 ${
                    active ? 'bg-blue-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <button
                    onClick={() => void handleOpenConversation(conversation)}
                    disabled={busy}
                    className="flex min-w-0 flex-1 items-start gap-2 text-left disabled:opacity-50"
                  >
                    <MessageSquare size={14} strokeWidth={1.9} className={`mt-0.5 shrink-0 ${active ? 'text-blue-600' : 'text-slate-500'}`} />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[13px] font-medium ${active ? 'text-blue-700' : 'text-slate-700'}`}>
                        {conversation.title || t('chat.untitled')}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-400">
                        {busy ? t('common.loading') : formatConversationDate(conversation, locale)}
                      </span>
                    </span>
                  </button>
                  <button
                    onClick={() => void handleDeleteConversation(conversation)}
                    disabled={busy}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-300 opacity-0 hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 disabled:opacity-30"
                    aria-label={`${t('common.delete')} ${conversation.title || t('chat.untitled')}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-[13px] leading-5 text-slate-400">{t('nav.noConversations')}</p>
        )}
      </div>

      <div className="mt-auto px-2 pb-6 lg:px-5">
        <button
          onClick={() => setPage('settings')}
          className={`flex h-10 w-full items-center justify-center gap-3 text-left text-[15px] font-medium lg:justify-start ${
            currentPage === 'settings' ? 'text-blue-600' : 'text-slate-600 hover:text-slate-950'
          }`}
          aria-label={t('nav.settings')}
          title={t('nav.settings')}
        >
          <Settings size={20} strokeWidth={1.9} />
          <span className="hidden lg:inline">{t('nav.settings')}</span>
        </button>
      </div>
    </aside>
  )
}
