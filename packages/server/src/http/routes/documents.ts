import { Hono } from 'hono'
import type { AppContext } from '../../bootstrap.js'
import { getWorkspaceServices } from '../workspace.js'
import { requireScope } from '../middleware/auth.js'
import { createHash } from 'node:crypto'
import { getCustomerPlan } from '../customer-entitlement-plans.js'
import { consumeCustomerAiRequest } from '../customer-entitlements.js'

export function documentRoutes(ctx: AppContext) {
  const app = new Hono()

  app.get('/api/v1/documents', requireScope('document:read'), (c) => {
    const { store } = getWorkspaceServices(c, ctx)
    return c.json({ documents: store.listDocuments() })
  })

  // List deleted documents (trash)
  app.get('/api/v1/documents/trash', requireScope('document:read'), (c) => {
    const { store } = getWorkspaceServices(c, ctx)
    const docs = store.listDeletedDocuments()
    return c.json({ documents: docs })
  })

  // Restore a deleted document
  app.post('/api/v1/documents/:id/restore', requireScope('document:write'), (c) => {
    const { store } = getWorkspaceServices(c, ctx)
    const id = c.req.param('id')
    if (!id) return c.json({ error: 'Document id required' }, 400)
    store.restoreDocument(id)
    return c.json({ restored: true })
  })

  app.get('/api/v1/documents/:id', requireScope('document:read'), (c) => {
    const { store } = getWorkspaceServices(c, ctx)
    const id = c.req.param('id')
    if (!id) return c.json({ error: 'Document id required' }, 400)
    const doc = store.getDocument(id)
    if (!doc) return c.json({ error: 'Document not found' }, 404)
    return c.json(doc)
  })

  app.post('/api/v1/documents/:id/analyze', requireScope('document:read'), async (c) => {
    const auth = c.get('auth')
    if (!auth || !('record' in auth) || !auth.record) {
      return c.json({ error: 'Professional document analysis is available to signed-in Jigo customers.' }, 403)
    }
    const plan = getCustomerPlan(ctx, auth.record.userId)
    if (plan !== 'professional') {
      return c.json({ code: 'PROFESSIONAL_REQUIRED', error: 'Professional document analysis requires the Professional plan.', plan: plan || 'free' }, 403)
    }

    const { store } = getWorkspaceServices(c, ctx)
    const document = store.getDocument(c.req.param('id'))
    if (!document) return c.json({ error: 'Document not found in your active workspace.' }, 404)
    if (document.status !== 'indexed' || document.chunk_count < 1) {
      return c.json({ error: 'This document must be fully indexed before it can be analyzed.' }, 409)
    }

    if (ctx.readiness.modelStatus !== 'ready') {
      return c.json({ error: 'The configured language model is unavailable. Please try again when the model is ready.' }, 503)
    }
    const model = ctx.registry.getModels().find((candidate) => candidate.capabilities.llm && typeof candidate.generate === 'function')
    if (!model?.generate) return c.json({ error: 'The configured language model is unavailable.' }, 503)

    const chunks = ctx.db.all<{ content: string }>(
      "SELECT content FROM chunks_fts WHERE chunk_id LIKE ? ORDER BY chunk_id",
      [`${document.id}_chunk_%`],
    )
    const sourceText = chunks.map((chunk) => chunk.content).join('\n\n').slice(0, 48000)
    if (!sourceText.trim()) return c.json({ error: 'No readable indexed text was found for this document.' }, 422)

    const quota = consumeCustomerAiRequest(ctx, auth.record.userId)
    if (quota.isCustomer && !quota.allowed) {
      return c.json({ code: 'AI_DAILY_LIMIT_REACHED', error: 'Your daily AI request limit has been reached.', used: quota.used, limit: quota.limit, resetsAt: new Date(Date.now() + 86400000).toISOString() }, 429)
    }

    const prompt = [
      'You are Jigo Professional, an evidence-focused document analyst.',
      'Analyze only the source text supplied below. Do not invent facts or imply that missing information is present.',
      'Return a structured report with: Executive summary; Key findings; Important dates, names and figures; Risks or inconsistencies; Questions the document leaves unanswered.',
      'Cite section headings or short source excerpts for important findings. Clearly label uncertainty and distinguish facts from interpretation.',
      `Document title: ${document.title}`,
      'SOURCE DOCUMENT:',
      sourceText,
    ].join('\n\n')

    try {
      let analysis = ''
      for await (const part of model.generate(prompt, { temperature: 0.2, maxTokens: 2400 })) {
        analysis += part
        if (analysis.length > 24000) break
      }
      if (!analysis.trim()) return c.json({ error: 'The analysis model returned an empty response. Please try again.' }, 502)
      return c.json({
        documentId: document.id,
        documentTitle: document.title,
        analysis,
        sourceChunks: chunks.length,
        plan: 'professional',
        generatedAt: new Date().toISOString(),
      })
    } catch {
      return c.json({ error: 'Document analysis failed. Please try again.' }, 502)
    }
  })

  app.delete('/api/v1/documents/:id', requireScope('document:write'), async (c) => {
    const { store } = getWorkspaceServices(c, ctx)
    const id = c.req.param('id')
    if (!id) return c.json({ error: 'Document id required' }, 400)
    const doc = store.getDocument(id)
    if (!doc) return c.json({ error: 'Document not found' }, 404)
    await store.softDeleteDocument(id)
    return c.json({ deleted: true })
  })

  app.post('/api/v1/documents/upload', requireScope('document:write'), async (c) => {
    const body = await c.req.parseBody()
    const file = body['file']
    if (!file || !(file instanceof File)) {
      return c.json({ error: 'No file provided' }, 400)
    }

    // File size validation (50MB max)
    const MAX_FILE_SIZE = 50 * 1024 * 1024
    if (file.size > MAX_FILE_SIZE) {
      return c.json({ error: `File too large: ${(file.size / 1024 / 1024).toFixed(1)}MB (max 50MB)` }, 413)
    }

    // Filename sanitization: strip paths and dangerous characters
    const basename = file.name.split(/[/\\]/).pop() || ''
    const sanitizedName = basename
      .replace(/\.\./g, '_')
      .replace(/[<>:"|?*]/g, '_')
      .trim()
    if (!sanitizedName || sanitizedName.length === 0) {
      return c.json({ error: 'Invalid filename' }, 400)
    }

    // Read as buffer for binary files, text for known text formats
    const textExtensions = ['.md', '.mdx', '.txt', '.json', '.yaml', '.yml', '.toml', '.csv', '.html', '.htm']
    const ext = '.' + (sanitizedName.split('.').pop() || '')
    const content = textExtensions.includes(ext)
      ? await file.text()
      : Buffer.from(await file.arrayBuffer())
    const uploadHash = createHash('sha256').update(content).digest('hex').slice(0, 16)
    const { pipeline } = getWorkspaceServices(c, ctx)
    const result = await pipeline.ingest({
      title: sanitizedName,
      content,
      sourceType: 'upload',
      sourcePath: `upload:${uploadHash}:${sanitizedName}`,
      fileType: sanitizedName.includes('.') ? '.' + sanitizedName.split('.').pop() : undefined,
    })
    return c.json(result, 201)
  })

  return app
}
