import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
import crypto from 'crypto'
import { requireAdmin } from '@/lib/admin-auth'
import { createServerClient } from '@/lib/supabase'
import { BUSINESS } from '@/lib/business'
import { DOCS_BUCKET, DOC_KINDS, ensureBucket, getDocs, saveDocs, getConfig, saveConfig, getRequests, isEmail, coiEmail, type CompanyDoc, type CoiConfig } from '@/lib/company-docs'

// Admin side of the public /docs page. ADMIN ONLY.
// GET                       → { docs, config, requests, publicUrl, preview }
// GET  ?action=file&id=     → { url } short-lived link to view a document
// POST ?action=upload (form: file, kind, title, holder?, expires_on?, replace_id?)   holder = issued to one company
// PATCH { id, title?, kind?, approved?, expires_on?, note?, holder? }
// POST ?action=config  { …CoiConfig }
// PATCH { id, title?, kind?, approved?, expires_on?, note? }
// DELETE ?id=
const defaults = () => ({ prefix: (BUSINESS as any).docs?.prefix || '', signer: (BUSINESS as any).docs?.signer || BUSINESS.owner })
const KINDS = DOC_KINDS.map(k => k.value) as string[]

export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req); if (denied) return denied
  try {
    if (req.nextUrl.searchParams.get('action') === 'file') {
      const doc = (await getDocs()).find(d => d.id === req.nextUrl.searchParams.get('id'))
      if (!doc) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      const { data, error } = await createServerClient().storage.from(DOCS_BUCKET).createSignedUrl(doc.file_path, 300)
      if (error || !data) throw new Error(error?.message || 'No link')
      return NextResponse.json({ url: data.signedUrl })
    }
    const [docs, config, requests] = await Promise.all([getDocs(), getConfig(defaults()), getRequests()])
    const preview = coiEmail(config, { name: 'Jane Smith', company: 'Sample Company LLC', address: '123 Main Street\nMilton, FL 32583', phone: '850-555-0123', email: 'jane@example.com' }, BUSINESS)
    return NextResponse.json({ docs, config, requests: requests.slice(0, 100), publicUrl: (BUSINESS as any).docs?.publicUrl || '', preview })
  } catch (e: any) { return NextResponse.json({ error: e.message }, { status: 500 }) }
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req); if (denied) return denied
  const action = req.nextUrl.searchParams.get('action')
  try {
    if (action === 'upload') {
      const fd = await req.formData()
      const file = fd.get('file')
      if (!file || typeof file === 'string') return NextResponse.json({ error: 'Choose a file' }, { status: 400 })
      if (file.size > 25 * 1024 * 1024) return NextResponse.json({ error: 'File must be under 25 MB' }, { status: 400 })
      const kind = String(fd.get('kind') || 'other'); if (!KINDS.includes(kind)) return NextResponse.json({ error: 'Pick a document type' }, { status: 400 })
      const replaceId = String(fd.get('replace_id') || '')
      await ensureBucket()
      const id = replaceId || crypto.randomUUID()
      const safe = file.name.replace(/[^\w.\- ]+/g, '_').slice(-120) || 'document'
      const path = `${id}/${Date.now()}-${safe}`
      const sb = createServerClient()
      const up = await sb.storage.from(DOCS_BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type || 'application/octet-stream' })
      if (up.error) throw new Error(up.error.message)
      const docs = await getDocs()
      const now = new Date().toISOString()
      const expires = String(fd.get('expires_on') || '') || null
      const title = String(fd.get('title') || '').trim()
      const holder = String(fd.get('holder') || '').trim().slice(0, 120)
      const existing = docs.find(d => d.id === replaceId)
      let doc: CompanyDoc
      if (existing) {
        await sb.storage.from(DOCS_BUCKET).remove([existing.file_path]).catch(() => {})
        doc = Object.assign(existing, { kind, title: title || existing.title, file_path: path, file_name: file.name, mime: file.type || '', size: file.size, expires_on: expires ?? existing.expires_on, updated_at: now })
        if (holder) doc.holder = holder
      } else {
        doc = { id, kind: kind as any, title: title || DOC_KINDS.find(k => k.value === kind)!.label, file_path: path, file_name: file.name, mime: file.type || '', size: file.size, approved: false, expires_on: expires, uploaded_at: now, ...(holder ? { holder } : {}) }
        docs.push(doc)
      }
      await saveDocs(docs)
      return NextResponse.json({ doc })
    }

    if (action === 'config') {
      const b = await req.json().catch(() => ({}))
      const emails = Array.from(new Set((Array.isArray(b.agent_emails) ? b.agent_emails : []).map((e: any) => String(e).trim().toLowerCase()).filter(Boolean))) as string[]
      const bad = emails.find(e => !isEmail(e)); if (bad) return NextResponse.json({ error: `"${bad}" isn't a valid email address` }, { status: 400 })
      const cc = String(b.cc_us || '').trim(); if (cc && !isEmail(cc)) return NextResponse.json({ error: 'The "CC us" address isn’t valid' }, { status: 400 })
      const s = (v: any, n = 120) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, n)
      const cfg: CoiConfig = {
        enabled: b.enabled !== false, agent_name: s(b.agent_name), agent_company: s(b.agent_company), agent_phone: s(b.agent_phone, 40),
        agent_emails: emails.slice(0, 10), subject_prefix: s(b.subject_prefix, 20), signer_name: s(b.signer_name, 80) || defaults().signer, cc_us: cc,
      }
      await saveConfig(cfg)
      return NextResponse.json({ config: cfg })
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (e: any) { return NextResponse.json({ error: e.message }, { status: 500 }) }
}

export async function PATCH(req: NextRequest) {
  const denied = await requireAdmin(req); if (denied) return denied
  try {
    const b = await req.json().catch(() => ({}))
    const docs = await getDocs()
    const d = docs.find(x => x.id === b.id); if (!d) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (typeof b.title === 'string' && b.title.trim()) d.title = b.title.trim().slice(0, 120)
    if (typeof b.kind === 'string' && KINDS.includes(b.kind)) d.kind = b.kind
    if (typeof b.approved === 'boolean') d.approved = b.approved
    if ('expires_on' in b) d.expires_on = b.expires_on || null
    if (typeof b.holder === 'string') { const h = b.holder.trim().slice(0, 120); if (h) d.holder = h; else delete d.holder }
    if (typeof b.note === 'string') d.note = b.note.trim().slice(0, 200)
    d.updated_at = new Date().toISOString()
    await saveDocs(docs)
    return NextResponse.json({ doc: d })
  } catch (e: any) { return NextResponse.json({ error: e.message }, { status: 500 }) }
}

export async function DELETE(req: NextRequest) {
  const denied = await requireAdmin(req); if (denied) return denied
  try {
    const id = req.nextUrl.searchParams.get('id')
    const docs = await getDocs(); const d = docs.find(x => x.id === id)
    if (!d) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    await createServerClient().storage.from(DOCS_BUCKET).remove([d.file_path]).catch(() => {})
    await saveDocs(docs.filter(x => x.id !== id))
    return NextResponse.json({ ok: true })
  } catch (e: any) { return NextResponse.json({ error: e.message }, { status: 500 }) }
}
