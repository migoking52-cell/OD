import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { bootstrap, type AppContext } from '../../src/bootstrap.js'
import { createApp } from '../../src/http/app.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('Document Routes', () => {
  let ctx: AppContext
  let app: ReturnType<typeof createApp>
  let tempDir: string

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'opendocuments-test-'))
    ctx = await bootstrap({
      dataDir: tempDir,
      configOverrides: {
        model: {
          provider: 'stub',
          llm: 'stub-llm',
          embedding: 'stub-embedding',
          apiKey: '',
          baseUrl: '',
          embeddingDimensions: 384,
        } as any,
      },
    })
    app = createApp(ctx)
  })
  afterEach(async () => { await ctx.shutdown(); rmSync(tempDir, { recursive: true, force: true }) })

  it('GET /api/v1/documents returns empty list', async () => {
    const res = await app.request('/api/v1/documents')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.documents).toEqual([])
  })

  it('POST /api/v1/documents/upload indexes a file', async () => {
    const formData = new FormData()
    formData.append('file', new File(['# Hello\n\nWorld'], 'test.md', { type: 'text/markdown' }))
    const res = await app.request('/api/v1/documents/upload', { method: 'POST', body: formData })
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.status).toBe('indexed')
  })

  it('GET /api/v1/documents/:id returns 404 for missing', async () => {
    const res = await app.request('/api/v1/documents/nonexistent')
    expect(res.status).toBe(404)
  })

  it('blocks advanced analysis for Free customer accounts', async () => {
    const teamDir = mkdtempSync(join(tmpdir(), 'jigo-analysis-test-'))
    const teamCtx = await bootstrap({
      dataDir: teamDir,
      configOverrides: {
        mode: 'team',
        model: {
          provider: 'stub', llm: 'stub-llm', embedding: 'stub-embedding',
          apiKey: '', baseUrl: '', embeddingDimensions: 384,
        } as any,
      },
    })
    try {
    const teamApp = createApp(teamCtx)
    const now = new Date().toISOString()
    const accountId = crypto.randomUUID()
    const workspaceId = teamCtx.workspaceManager.list()[0].id
    teamCtx.db.run(
      "INSERT INTO customer_accounts (id, email, email_normalized, password_hash, status, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)",
      [accountId, `${accountId}@example.test`, `${accountId}@example.test`, 'test-hash', now, now, now],
    )
    teamCtx.db.run(
      "INSERT INTO customer_subscriptions (id, account_id, plan, status, created_at, updated_at) VALUES (?, ?, 'free', 'active', ?, ?)",
      [crypto.randomUUID(), accountId, now, now],
    )
    teamCtx.db.run(
      'INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      [workspaceId, accountId, 'admin', now],
    )
    const session = teamCtx.apiKeyManager.create({
      name: 'jigo-browser-session', workspaceId, userId: accountId, role: 'admin',
    }).rawKey

    const res = await teamApp.request('/api/v1/documents/missing/analyze', {
      method: 'POST',
      headers: { Cookie: `opendocuments_session=${encodeURIComponent(session)}` },
    })

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'PROFESSIONAL_REQUIRED', plan: 'free' })
    } finally {
      await teamCtx.shutdown()
      rmSync(teamDir, { recursive: true, force: true })
    }
  })

  it('does not consume Professional AI quota when the model is unavailable', async () => {
    const teamDir = mkdtempSync(join(tmpdir(), 'jigo-analysis-readiness-test-'))
    const teamCtx = await bootstrap({
      dataDir: teamDir,
      configOverrides: {
        mode: 'team',
        model: {
          provider: 'stub', llm: 'stub-llm', embedding: 'stub-embedding',
          apiKey: '', baseUrl: '', embeddingDimensions: 384,
        } as any,
      },
    })
    try {
    const teamApp = createApp(teamCtx)
    const now = new Date().toISOString()
    const accountId = crypto.randomUUID()
    const workspaceId = teamCtx.workspaceManager.list()[0].id
    teamCtx.db.run(
      "INSERT INTO customer_accounts (id, email, email_normalized, password_hash, status, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)",
      [accountId, `${accountId}@example.test`, `${accountId}@example.test`, 'test-hash', now, now, now],
    )
    teamCtx.db.run(
      "INSERT INTO customer_subscriptions (id, account_id, plan, status, created_at, updated_at) VALUES (?, ?, 'professional', 'active', ?, ?)",
      [crypto.randomUUID(), accountId, now, now],
    )
    teamCtx.db.run(
      'INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      [workspaceId, accountId, 'admin', now],
    )
    const session = teamCtx.apiKeyManager.create({
      name: 'jigo-browser-session', workspaceId, userId: accountId, role: 'admin',
    }).rawKey
    const document = await teamCtx.pipeline.ingest({
      title: 'analysis-test.md',
      content: '# Analysis test\\n\\nA short document for analysis testing.',
      sourceType: 'upload',
      sourcePath: '/analysis-test.md',
      fileType: '.md',
    })

    const res = await teamApp.request(`/api/v1/documents/${document.documentId}/analyze`, {
      method: 'POST',
      headers: { Cookie: `opendocuments_session=${encodeURIComponent(session)}` },
    })

    expect(res.status).toBe(503)
    expect(teamCtx.db.get<{ request_count: number }>(
      'SELECT request_count FROM customer_ai_usage WHERE account_id = ? AND usage_date = ?',
      [accountId, now.slice(0, 10)],
    )).toBeUndefined()
    } finally {
      await teamCtx.shutdown()
      rmSync(teamDir, { recursive: true, force: true })
    }
  })

  it('requires document:write scope to upload documents in team mode', async () => {
    const teamDir = mkdtempSync(join(tmpdir(), 'opendocuments-test-'))
    const teamCtx = await bootstrap({
      dataDir: teamDir,
      configOverrides: {
        mode: 'team',
        model: {
          provider: 'stub',
          llm: 'stub-llm',
          embedding: 'stub-embedding',
          apiKey: '',
          baseUrl: '',
          embeddingDimensions: 384,
        } as any,
      },
    })
    try {
      const workspaceId = teamCtx.workspaceManager.list()[0].id
      const { rawKey } = teamCtx.apiKeyManager.create({
        name: 'reader',
        workspaceId,
        userId: 'user-1',
        role: 'viewer',
        scopes: ['document:read'],
      })
      const teamApp = createApp(teamCtx)
      const formData = new FormData()
      formData.append('file', new File(['# Secret'], 'secret.md', { type: 'text/markdown' }))

      const res = await teamApp.request('/api/v1/documents/upload', {
        method: 'POST',
        headers: { 'X-API-Key': rawKey },
        body: formData,
      })

      expect(res.status).toBe(403)
    } finally {
      await teamCtx.shutdown()
      rmSync(teamDir, { recursive: true, force: true })
    }
  })
})
