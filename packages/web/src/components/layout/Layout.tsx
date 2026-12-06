import { Sidebar } from './Sidebar'
import { useAppStore } from '../../stores/appStore'
import { useEffect, useState } from 'react'
import { CircleHelp, Sun } from 'lucide-react'
import { getWorkbench, listJigoWorkspaces, switchJigoWorkspace, type JigoWorkspace } from '../../lib/api'
import type { WorkbenchResponse } from '../../lib/types'
import { translate as tr } from '../../lib/i18n'

export function Layout({ children }: { children: React.ReactNode }) {
  const { theme, setTheme, locale, setLocale, setPage } = useAppStore()
  const nextTheme = theme === 'dark' ? 'light' : 'dark'
  const [workbench, setWorkbench] = useState<WorkbenchResponse | null>(null)
  const [reachable, setReachable] = useState(true)
  const [customerWorkspaces, setCustomerWorkspaces] = useState<JigoWorkspace[]>([])
  const [activeWorkspaceId, setActiveWorkspaceId] = useState('')
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false)
  const [workspaceError, setWorkspaceError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    getWorkbench()
      .then((result) => {
        if (!cancelled) {
          setWorkbench(result)
          setReachable(true)
        }
      })
      .catch(() => {
        if (!cancelled) setReachable(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void listJigoWorkspaces().then((result) => {
      if (cancelled) return
      setCustomerWorkspaces(result.workspaces)
      setActiveWorkspaceId(result.activeWorkspaceId)
    }).catch(() => {
      // Standard self-hosted API-key sessions do not use Jigo customer workspaces.
    })
    return () => { cancelled = true }
  }, [])

  const handleWorkspaceChange = async (workspaceId: string) => {
    if (!workspaceId || workspaceId === activeWorkspaceId || switchingWorkspace) return
    setSwitchingWorkspace(true)
    setWorkspaceError(null)
    try {
      await switchJigoWorkspace(workspaceId)
      window.location.reload()
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Workspace switch failed.')
      setSwitchingWorkspace(false)
    }
  }

  const setupRequired = Boolean(workbench && (
    workbench.health.modelStatus !== 'ready' || workbench.corpus.documents === 0
  ))
  const statusLabel = !reachable
    ? tr(locale, 'layout.systemOffline')
    : !workbench
      ? tr(locale, 'layout.checking')
      : setupRequired
        ? tr(locale, 'layout.setupRequired')
        : tr(locale, 'layout.systemHealthy')
  const statusDot = !reachable
    ? 'bg-red-500'
    : !workbench
      ? 'bg-slate-400'
      : setupRequired
        ? 'bg-amber-500'
        : 'bg-emerald-500'

  return (
    <div className="flex h-screen overflow-hidden bg-white text-slate-950">
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-[72px] items-center justify-end border-b border-slate-200 bg-white px-3 sm:px-5 xl:px-7">
          <div className="flex items-center gap-2.5 sm:gap-4 xl:gap-6">
            {customerWorkspaces.length > 1 && (
              <div className="flex flex-col">
                <label htmlFor="jigo-workspace-switcher" className="sr-only">Active workspace</label>
                <select
                  id="jigo-workspace-switcher"
                  value={activeWorkspaceId}
                  disabled={switchingWorkspace}
                  onChange={(event) => void handleWorkspaceChange(event.target.value)}
                  className="h-9 max-w-[132px] rounded-lg border border-slate-200 bg-white px-2 text-[12px] font-medium text-slate-700 shadow-sm outline-none sm:max-w-[190px] sm:px-3 sm:text-[13px] disabled:opacity-60"
                  aria-label="Switch workspace"
                >
                  {customerWorkspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name} · {workspace.role}</option>)}
                </select>
                {workspaceError && <span role="alert" className="max-w-[150px] text-[10px] text-red-600">{workspaceError}</span>}
              </div>
            )}
            <button
              type="button"
              onClick={() => setPage(setupRequired ? 'chat' : 'health')}
              className="flex h-9 items-center gap-2.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-[14px] font-medium text-slate-600 shadow-sm hover:bg-slate-50 sm:px-4"
              aria-label={statusLabel}
              title={statusLabel}
            >
              <span className={`h-2.5 w-2.5 rounded-full ${statusDot}`} />
              <span className="hidden sm:inline">{statusLabel}</span>
            </button>
            <a
              href="https://joungminsung.github.io/OpenDocuments/"
              target="_blank"
              rel="noreferrer"
              className="text-slate-500 hover:text-slate-900"
              aria-label={tr(locale, 'layout.help')}
            >
              <CircleHelp size={22} strokeWidth={1.9} />
            </a>
            <select
              value={locale}
              onChange={(event) => setLocale(event.target.value === 'ko' ? 'ko' : 'en')}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-600 shadow-sm outline-none hover:bg-slate-50"
              aria-label={tr(locale, 'layout.language')}
            >
              <option value="en">EN</option>
              <option value="ko">KO</option>
            </select>
            <button
              className="text-slate-500 hover:text-slate-900"
              aria-label={tr(locale, 'layout.toggleTheme')}
              onClick={() => setTheme(nextTheme)}
            >
              <Sun size={23} strokeWidth={1.8} />
            </button>
          </div>
        </header>
        <div className="flex-1 overflow-auto">
          {children}
        </div>
      </main>
    </div>
  )
}
