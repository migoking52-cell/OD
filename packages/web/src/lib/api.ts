import type { QueryResult, Document, StatsResponse, AdminStatsResponse, SearchQualityResponse, QueryLogsResponse, PluginHealthResponse, ConnectorStatusResponse, Conversation, ConversationMessage, WorkbenchResponse, Collection, Workspace } from './types'
import { withStoredApiKey } from './auth'

const BASE = '/api/v1'

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => null) as { error?: unknown } | null
  return typeof body?.error === 'string' ? body.error : fallback
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const { headers, ...rest } = options || {}
  const res = await fetch(`${BASE}${path}`, {
    ...rest,
    credentials: 'same-origin',
    headers: withStoredApiKey({ 'Content-Type': 'application/json', ...headers }),
  })
  if (!res.ok) {
    throw new ApiError(await errorMessage(res, `HTTP ${res.status}`), res.status)
  }
  return res.json()
}

export async function createBrowserSession(apiKey: string): Promise<void> {
  const res = await fetch('/auth/session', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey }),
  })
  if (!res.ok) {
    throw new ApiError(await errorMessage(res, `Authentication failed with HTTP ${res.status}`), res.status)
  }
}

export async function clearBrowserSession(): Promise<void> {
  const res = await fetch('/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
  })
  if (!res.ok) {
    throw new ApiError(await errorMessage(res, `Logout failed with HTTP ${res.status}`), res.status)
  }
}

// Chat
export async function chat(query: string, profile?: string): Promise<QueryResult> {
  return request('/chat', {
    method: 'POST',
    body: JSON.stringify({ query, profile }),
  })
}

// Documents
export async function listDocuments(): Promise<{ documents: Document[] }> {
  return request('/documents')
}

export async function getDocument(id: string): Promise<Document> {
  return request(`/documents/${id}`)
}

export interface DocumentAnalysisResult {
  documentId: string
  documentTitle: string
  analysis: string
  sourceChunks: number
  plan: 'professional'
  generatedAt: string
}

export async function analyzeDocument(id: string): Promise<DocumentAnalysisResult> {
  return request(`/documents/${encodeURIComponent(id)}/analyze`, { method: 'POST' })
}

export async function deleteDocument(id: string): Promise<void> {
  await request(`/documents/${id}`, { method: 'DELETE' })
}

export async function uploadDocument(file: File): Promise<{ documentId: string; chunks: number; status: string }> {
  const formData = new FormData()
  formData.append('file', file)
  const res = await fetch(`${BASE}/documents/upload`, {
    credentials: 'same-origin',
    headers: withStoredApiKey(),
    method: 'POST',
    body: formData,
  })
  if (!res.ok) {
    throw new ApiError(await errorMessage(res, `Upload failed with HTTP ${res.status}`), res.status)
  }
  return res.json()
}

// Health
export async function getHealth(): Promise<{ status: string; version: string }> {
  return request('/health')
}

export async function getStats(): Promise<StatsResponse> {
  return request('/stats')
}

export async function getWorkbench(): Promise<WorkbenchResponse> {
  return request('/workbench')
}

export async function listWorkspaces(): Promise<{ workspaces: Workspace[] }> {
  return request('/workspaces')
}

// Conversations
export async function listConversations(opts?: { limit?: number; offset?: number }): Promise<{ conversations: Conversation[]; limit: number; offset: number }> {
  const params = new URLSearchParams()
  if (opts?.limit) params.set('limit', String(opts.limit))
  if (opts?.offset) params.set('offset', String(opts.offset))
  const query = params.toString()
  return request(`/conversations${query ? `?${query}` : ''}`)
}

export async function createConversation(title?: string): Promise<Conversation> {
  return request('/conversations', {
    method: 'POST',
    body: JSON.stringify(title ? { title } : {}),
  })
}

export async function getConversationMessages(id: string): Promise<{ messages: ConversationMessage[] }> {
  return request(`/conversations/${encodeURIComponent(id)}/messages`)
}

export async function updateConversation(id: string, input: { title?: string }): Promise<{ updated: true }> {
  return request(`/conversations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export async function deleteConversation(id: string): Promise<{ deleted: true }> {
  return request(`/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function shareConversation(id: string): Promise<{ shareUrl: string }> {
  return request(`/conversations/${encodeURIComponent(id)}/share`, { method: 'POST' })
}

// JIGO admin payment reporting
export interface JigoPaymentSummary {
  days: number; currency: string | null; mode: 'test_only'; livePaymentsEnabled: false;
  totals: { orders: number; pending: number; succeeded: number; failed: number; refunded: number; succeededMinor: number };
  daily: Array<{ day: string; orders: number; succeeded: number; succeeded_minor: number }>;
  note: string;
}
export async function getJigoPaymentSummary(days = 7): Promise<JigoPaymentSummary> {
  return request(`/admin/payment-summary?days=${encodeURIComponent(String(days))}`)
}

// Customer billing history. The server scopes results to the authenticated account.
export interface JigoPaymentOrder {
  id: string
  plan: string
  provider: string
  mode: string
  status: string
  amount_minor: number
  currency: string
  created_at: string
  updated_at: string
}
export async function getJigoPaymentOrders(): Promise<{ orders: JigoPaymentOrder[] }> {
  return request('/account/payment-orders')
}

// Admin
export async function getAdminStats(): Promise<AdminStatsResponse> {
  return request('/admin/stats')
}

export async function getSearchQuality(): Promise<SearchQualityResponse> {
  return request('/admin/search-quality')
}

export async function getQueryLogs(opts?: { limit?: number; offset?: number; intent?: string }): Promise<QueryLogsResponse> {
  const params = new URLSearchParams()
  if (opts?.limit) params.set('limit', String(opts.limit))
  if (opts?.offset) params.set('offset', String(opts.offset))
  if (opts?.intent) params.set('intent', opts.intent)
  return request(`/admin/query-logs?${params}`)
}

// Collections
export async function listCollections(): Promise<{ collections: Collection[] }> {
  return request('/collections')
}

export async function createCollection(input: { name: string; description?: string }): Promise<Collection> {
  return request('/collections', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function deleteCollection(id: string): Promise<{ deleted: true }> {
  return request(`/collections/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function getCollectionDocuments(id: string): Promise<{ collection: Collection; documents: Document[] }> {
  return request(`/collections/${encodeURIComponent(id)}/documents`)
}

export async function addDocumentToCollection(collectionId: string, documentId: string): Promise<{ added: true }> {
  return request(`/collections/${encodeURIComponent(collectionId)}/documents/${encodeURIComponent(documentId)}`, { method: 'POST' })
}

export async function removeDocumentFromCollection(collectionId: string, documentId: string): Promise<{ removed: true }> {
  return request(`/collections/${encodeURIComponent(collectionId)}/documents/${encodeURIComponent(documentId)}`, { method: 'DELETE' })
}

export async function getPluginHealth(): Promise<PluginHealthResponse> {
  return request('/admin/plugins')
}

export async function getConnectorStatus(): Promise<ConnectorStatusResponse> {
  return request('/admin/connectors')
}

export async function connectGitHubConnector(input: {
  repo: string
  token?: string
  branch?: string
  paths?: string[]
  syncInterval?: number
}): Promise<{ connector: ConnectorStatusResponse['connectors'][number]; health: { healthy: boolean; message?: string } }> {
  return request('/admin/connectors/github', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function syncGitHubConnector(): Promise<{ result: {
  connectorName: string
  documentsDiscovered: number
  documentsIndexed: number
  documentsSkipped: number
  errors: string[]
} }> {
  return request('/admin/connectors/github/sync', { method: 'POST' })
}

export async function connectSourceConnector(input: {
  type: 'notion' | 'gdrive' | 's3' | 'confluence' | 'swagger' | 'web-crawler'
  name?: string
  config: Record<string, unknown>
  syncInterval?: number
  autoSync?: boolean
}): Promise<{ connector: ConnectorStatusResponse['connectors'][number]; health: { healthy: boolean; message?: string } }> {
  return request(`/admin/connectors/${encodeURIComponent(input.type)}`, {
    method: 'POST',
    body: JSON.stringify({
      name: input.name,
      config: input.config,
      syncInterval: input.syncInterval,
      autoSync: input.autoSync,
    }),
  })
}

export async function syncSourceConnector(name: string): Promise<{ result: {
  connectorName: string
  documentsDiscovered: number
  documentsIndexed: number
  documentsSkipped: number
  errors: string[]
} }> {
  return request(`/admin/connectors/${encodeURIComponent(name)}/sync`, { method: 'POST' })
}

export async function getModelBenchmarks(): Promise<{ benchmarks: Array<{
  name: string
  version: string
  capabilities: Record<string, boolean | undefined>
  health: { healthy: boolean; message?: string } | null
  generation: { latencyMs: number; tokensPerSec: number } | { error: string } | null
  embedding: { latencyMs: number; textsPerSec: number } | { error: string } | null
}> }> {
  return request('/admin/benchmark')
}

// Plugins
export async function searchPlugins(query: string): Promise<{ packages: Array<{ name: string; description: string; version: string; [key: string]: unknown }> }> {
  return request(`/plugins/search?q=${encodeURIComponent(query)}`)
}

export async function getPlugins(): Promise<{ plugins: Array<{ name: string; type: string; version: string; health: { healthy: boolean; message?: string } }> }> {
  return request('/plugins')
}

export async function installPlugin(name: string): Promise<{ status: string; message: string }> {
  return request('/plugins/install', {
    method: 'POST',
    body: JSON.stringify({ name }),
  })
}

export async function removePlugin(name: string): Promise<{ status: string }> {
  return request(`/plugins/${encodeURIComponent(name)}`, { method: 'DELETE' })
}

// Feedback
export async function submitFeedback(queryId: string, feedback: 'positive' | 'negative'): Promise<void> {
  await request('/chat/feedback', { method: 'POST', body: JSON.stringify({ queryId, feedback }) })
}

// Dashboard
export async function getDashboardData() {
  const [stats, adminStats, connectorStatus, pluginHealth] = await Promise.all([
    getStats(), getAdminStats(), getConnectorStatus(), getPluginHealth(),
  ])
  return { stats, adminStats, connectorStatus, pluginHealth }
}


export interface SavedKnowledgeItem {
  id: string
  title: string
  content: string
  source_document_id: string | null
  created_at: string
  updated_at: string
}

export async function listSavedKnowledge(): Promise<{ items: SavedKnowledgeItem[]; count: number; limit: number }> {
  return request('/account/saved-knowledge')
}

export async function createSavedKnowledge(input: { title: string; content: string; sourceDocumentId?: string }): Promise<{ id: string; used: number; limit: number }> {
  return request('/account/saved-knowledge', { method: 'POST', body: JSON.stringify(input) })
}

export async function deleteSavedKnowledge(id: string): Promise<{ deleted: boolean }> {
  return request(`/account/saved-knowledge/${encodeURIComponent(id)}`, { method: 'DELETE' })
}


export interface JigoTeamMember {
  user_id: string
  email: string | null
  role: string
  created_at: string
}

export async function getJigoTeam(): Promise<{ members: JigoTeamMember[]; count: number }> {
  return request('/account/team')
}

export async function inviteJigoTeamMember(email: string): Promise<{ invitationSent: boolean; expiresAt: string }> {
  return request('/account/team/invitations', { method: 'POST', body: JSON.stringify({ email }) })
}

export async function acceptJigoTeamInvitation(token: string): Promise<{ joined: boolean }> {
  return request('/account/team/invitations/accept', { method: 'POST', body: JSON.stringify({ token }) })
}


export interface JigoWorkspace {
  id: string
  name: string
  role: string
  created_at: string
}

export async function listJigoWorkspaces(): Promise<{ workspaces: JigoWorkspace[]; activeWorkspaceId: string }> {
  return request('/account/workspaces')
}

export async function switchJigoWorkspace(workspaceId: string): Promise<{ switched: boolean; workspaceId: string }> {
  return request('/account/team/switch-workspace', { method: 'POST', body: JSON.stringify({ workspaceId }) })
}


export interface JigoAccountProfile {
  email: string
  workspace: string
  role: string
  plan: string
}

export async function getJigoAccountProfile(): Promise<JigoAccountProfile> {
  return request('/account/profile')
}

export async function logoutJigoCustomer(): Promise<{ authenticated: false }> {
  const response = await fetch('/auth/customer/logout', { method: 'POST', credentials: 'same-origin' })
  if (!response.ok) throw new ApiError(await errorMessage(response, 'Could not sign out.'), response.status)
  return response.json()
}
