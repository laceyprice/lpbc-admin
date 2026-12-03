import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
import { requireAdmin } from '@/lib/admin-auth'
import { BUSINESS } from '@/lib/business'
import { getMeta, saveMeta, getConfig, saveConfig, getRequests, isEmail, coiEmail, type CoiConfig, type DocMeta } from '@/lib/company-docs'

// Admin settings for the public /docs page. ADMIN ONLY. The documents themselves live in
// Insurance & Other Docs (/api/vendor-documents); this only stores how they're shared.
// GET                    → { meta, config, requests, publicUrl, preview }
// POST ?action=meta      { id, public?, title?, holder?, searchable? }   → share / name a document
// POST ?action=config    { …CoiConfig }                                  → insurance agent details
const defaults = () => ({ prefix: (BUSINESS as any).docs?.prefix || '', signer: (BUSINESS as any).docs?.signer || BUSINESS.owner })

export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req); if (denied) return denied
  try {
    const [meta, config, requests] = await Promise.all([getMeta(), getConfig(defaults()), getRequests()])
    const preview = coiEmail(config, { name: 'Jane Smith', company: 'Sample Company LLC', address: '123 Main Street\nMilton, FL 32583', phone: '850-555-0123', email: 'jane@example.com' }, BUSINESS)
    return NextResponse.json({ meta, config, requests: requests.slice(0, 100), publicUrl: (BUSINESS as any).docs?.publicUrl || '', preview })
  } catch (e: any) { return NextResponse.json({ error: e.message }, { status: 500 }) }
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req); if (denied) return denied
  const action = req.nextUrl.searchParams.get('action')
  const s = (v: any, n = 120) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, n)
  try {
    const b = await req.json().catch(() => ({}))

    if (action === 'meta') {
      const id = s(b.id, 60); if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
      const meta = await getMeta()
      const m: DocMeta = { ...(meta[id] || {}) }
      if (typeof b.public === 'boolean') m.public = b.public
      if (typeof b.searchable === 'boolean') m.searchable = b.searchable
      if (typeof b.title === 'string') { const t = s(b.title); if (t) m.title = t; else delete m.title }
      if (typeof b.holder === 'string') { const h = s(b.holder); if (h) m.holder = h; else delete m.holder }
      if (!m.public && m.searchable !== false && !m.title && !m.holder) delete meta[id]; else meta[id] = m
      await saveMeta(meta)
      return NextResponse.json({ meta: meta[id] || {} })
    }

    if (action === 'config') {
      const emails = Array.from(new Set((Array.isArray(b.agent_emails) ? b.agent_emails : []).map((e: any) => String(e).trim().toLowerCase()).filter(Boolean))) as string[]
      const bad = emails.find(e => !isEmail(e)); if (bad) return NextResponse.json({ error: `"${bad}" isn't a valid email address` }, { status: 400 })
      const cc = String(b.cc_us || '').trim(); if (cc && !isEmail(cc)) return NextResponse.json({ error: 'The "CC us" address isn’t valid' }, { status: 400 })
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
