import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
import crypto from 'crypto'
import { createServerClient } from '@/lib/supabase'
import { BUSINESS } from '@/lib/business'
import { DOCS_BUCKET, getDocs, publicDocs, holderCertificates, getConfig, getRequests, logRequest, isEmail, coiEmail, kindLabel, type CompanyDoc } from '@/lib/company-docs'
import { sendEmail } from '@/lib/gmail-send'
import { makeZip } from '@/lib/zip'

// PUBLIC (anyone with the /docs link — see lib/api-gate.ts).
// GET                      → { business, docs (approved, unexpired, not issued to one company), coi }
// GET  ?id=<docId>         → 302 to a 2-minute download link
// GET  ?zip=all | id,id    → one .zip of those documents
// POST ?action=find        { company }                       → certificates already issued to that company
// POST ?action=email       { email, ids: [] | 'all', ... }   → email those documents as attachments
// POST ?action=coi         { name, company, street, city, phone, email } → ask our insurance agent for a certificate
const defaults = () => ({ prefix: (BUSINESS as any).docs?.prefix || '', signer: (BUSINESS as any).docs?.signer || BUSINESS.owner })
const noStore = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' }
const MAX_EMAIL_BYTES = 18 * 1024 * 1024

const today = () => new Date().toISOString().slice(0, 10)
// Any document a visitor may fetch by id: public ones, plus certificates issued to a specific company
// (their ids are only handed out after that company's name is entered).
const fetchable = (docs: CompanyDoc[]) => docs.filter(d => d.approved && (!d.expires_on || d.expires_on >= today()))
const fileName = (d: CompanyDoc) => `${BUSINESS.name} - ${d.title}${d.file_name.match(/\.[a-z0-9]{1,5}$/i)?.[0] || ''}`.replace(/[\\/:*?"<>|]+/g, '')
const pick = (docs: CompanyDoc[], ids: string[] | 'all') => ids === 'all' ? publicDocs(docs) : fetchable(docs).filter(d => ids.includes(d.id))

async function download(d: CompanyDoc) {
  const { data, error } = await createServerClient().storage.from(DOCS_BUCKET).download(d.file_path)
  if (error || !data) throw new Error(`Couldn't read ${d.title}`)
  return Buffer.from(await data.arrayBuffer())
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const docs = await getDocs()
    const id = sp.get('id')
    if (id) {
      const d = fetchable(docs).find(x => x.id === id)
      if (!d) return NextResponse.json({ error: 'This document is no longer available.' }, { status: 404, headers: noStore })
      const { data, error } = await createServerClient().storage.from(DOCS_BUCKET).createSignedUrl(d.file_path, 120, { download: fileName(d) })
      if (error || !data) throw new Error(error?.message || 'No link')
      return NextResponse.redirect(data.signedUrl, { status: 302, headers: noStore })
    }
    const zip = sp.get('zip')
    if (zip) {
      const list = pick(docs, zip === 'all' ? 'all' : zip.split(',').slice(0, 20))
      if (!list.length) return NextResponse.json({ error: 'Nothing to download.' }, { status: 404, headers: noStore })
      const files = await Promise.all(list.map(async d => ({ name: fileName(d), data: await download(d) })))
      const name = `${BUSINESS.name} - Documents.zip`.replace(/[\\/:*?"<>|]+/g, '')
      return new NextResponse(new Uint8Array(makeZip(files)), { headers: { ...noStore, 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}` } })
    }
    const cfg = await getConfig(defaults())
    return NextResponse.json({
      business: { name: BUSINESS.name, phone: BUSINESS.phone },
      docs: publicDocs(docs).map(d => ({ id: d.id, kind: d.kind, kind_label: kindLabel(d.kind), title: d.title, note: d.note || '', file_name: d.file_name, size: d.size, expires_on: d.expires_on || null })),
      coi: { enabled: cfg.enabled && cfg.agent_emails.length > 0, agency: cfg.agent_company || cfg.agent_name || '' },
    }, { headers: noStore })
  } catch { return NextResponse.json({ error: 'Documents are unavailable right now.' }, { status: 500, headers: noStore }) }
}

// per-server flood guard (the request log below also limits across servers)
const hits = new Map<string, number[]>()
function limited(key: string, max: number, windowMs = 3600_000) {
  const now = Date.now(), list = (hits.get(key) || []).filter(t => now - t < windowMs)
  if (list.length >= max) return true
  hits.set(key, [...list, now]); return false
}

export async function POST(req: NextRequest) {
  const action = req.nextUrl.searchParams.get('action')
  const b = await req.json().catch(() => ({}))
  const s = (v: any, n: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]+/g, '').trim().slice(0, n)
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown'
  const ipHash = crypto.createHash('sha256').update(ip + (process.env.SUPABASE_SERVICE_ROLE_KEY || '')).digest('hex').slice(0, 16)
  const isBot = !!b.website || (Number(b.t) > 0 && Date.now() - Number(b.t) < 2500)

  // ── Is there already a certificate for this company? ──
  if (action === 'find') {
    if (limited('find:' + ipHash, 40)) return NextResponse.json({ error: 'Too many searches. Please try again later.' }, { status: 429 })
    const certs = holderCertificates(await getDocs(), s(b.company, 120))
    return NextResponse.json({ certificates: certs.map(d => ({ id: d.id, title: d.title, holder: d.holder, expires_on: d.expires_on || null })) }, { headers: noStore })
  }

  // ── Email documents to someone ──
  if (action === 'email') {
    if (isBot) return NextResponse.json({ ok: true })
    const email = s(b.email, 120).toLowerCase(), name = s(b.name, 80)
    if (!isEmail(email)) return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 })
    if (limited('email:' + ipHash, 6)) return NextResponse.json({ error: `Too many emails. Please call ${BUSINESS.phone}.` }, { status: 429 })
    const recent = await getRequests().catch(() => [])
    const dayAgo = new Date(Date.now() - 86400_000).toISOString()
    if (recent.filter(x => x.at > dayAgo && x.type === 'docs').length >= 60) return NextResponse.json({ error: `Please call ${BUSINESS.phone} for documents today.` }, { status: 429 })
    if (recent.filter(x => x.at > dayAgo && x.type === 'docs' && x.email === email).length >= 5) return NextResponse.json({ error: 'We already emailed documents to this address several times today.' }, { status: 429 })
    const ids = b.ids === 'all' ? 'all' : (Array.isArray(b.ids) ? b.ids.map(String).slice(0, 20) : [])
    const list = pick(await getDocs(), ids)
    if (!list.length) return NextResponse.json({ error: 'Choose at least one document.' }, { status: 400 })
    let total = 0
    const attachments: { name: string; mime: string; data: Buffer }[] = [], linked: { title: string; url: string }[] = []
    for (const d of list) {
      if (total + d.size <= MAX_EMAIL_BYTES) { attachments.push({ name: fileName(d), mime: d.mime || 'application/octet-stream', data: await download(d) }); total += d.size }
      else {
        const { data } = await createServerClient().storage.from(DOCS_BUCKET).createSignedUrl(d.file_path, 60 * 60 * 24 * 14, { download: fileName(d) })
        if (data?.signedUrl) linked.push({ title: d.title, url: data.signedUrl })
      }
    }
    const esc = (x: string) => x.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
    const titles = list.map(d => d.title)
    const lines = [`Hello${name ? ' ' + name : ''},`, '', `Here ${list.length === 1 ? 'is the document' : 'are the documents'} you requested from ${BUSINESS.name}:`, '', ...titles.map(t => `  • ${t}`), '',
      ...(linked.length ? ['These were too large to attach. Download them here (links work for 14 days):', ...linked.map(l => `  • ${l.title}: ${l.url}`), ''] : []),
      `If you need anything else, reply to this email or call ${BUSINESS.phone}.`, '', 'Thank you,', BUSINESS.name, BUSINESS.phone]
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111">${esc(lines.slice(0, 4).join('\n')).replace(/\n/g, '<br>')}<ul>${titles.map(t => `<li>${esc(t)}</li>`).join('')}</ul>${linked.length ? `<p>These were too large to attach. Download them here (links work for 14 days):</p><ul>${linked.map(l => `<li><a href="${esc(l.url)}">${esc(l.title)}</a></li>`).join('')}</ul>` : ''}<p>If you need anything else, reply to this email or call ${esc(BUSINESS.phone)}.</p><p>Thank you,<br>${esc(BUSINESS.name)}<br>${esc(BUSINESS.phone)}</p></div>`
    const entry = { id: crypto.randomUUID(), at: new Date().toISOString(), type: 'docs' as const, name, company: '', address: '', phone: '', email, docs: titles, ip: ipHash }
    try {
      const sent = await sendEmail({ fromName: BUSINESS.name, to: [email], subject: `${BUSINESS.name}: ${titles.length <= 3 ? titles.join(', ') : 'Company documents'}`, text: lines.join('\n'), html, attachments })
      await logRequest({ ...entry, status: 'sent', via: sent.via }).catch(() => {})
      return NextResponse.json({ ok: true, count: list.length })
    } catch (e: any) {
      await logRequest({ ...entry, status: 'failed', error: String(e?.message || e).slice(0, 300) }).catch(() => {})
      return NextResponse.json({ error: `The email couldn’t be sent. Please use Download instead, or call ${BUSINESS.phone}.` }, { status: 502 })
    }
  }

  if (action !== 'coi') return NextResponse.json({ error: 'Unknown action' }, { status: 400 })

  // ── Ask our insurance agent for a certificate ──
  const r = { name: s(b.name, 80), company: s(b.company, 120), street: s(b.street, 120), city: s(b.city, 100), phone: s(b.phone, 30), email: s(b.email, 120).toLowerCase() }
  if (isBot) return NextResponse.json({ ok: true })
  const missing = [['your name', r.name], ['company name', r.company], ['street address', r.street], ['city, state and ZIP', r.city], ['phone number', r.phone], ['email address', r.email]].filter(([, v]) => !v).map(([k]) => k)
  if (missing.length) return NextResponse.json({ error: `Please fill in ${missing.join(', ')}.` }, { status: 400 })
  if (!isEmail(r.email)) return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 })
  if (r.phone.replace(/\D/g, '').length < 10) return NextResponse.json({ error: 'Please enter a 10-digit phone number.' }, { status: 400 })
  for (const v of [r.name, r.company, r.street, r.city]) if (/https?:\/\/|<|>/i.test(v)) return NextResponse.json({ error: 'Please remove links from the form.' }, { status: 400 })
  if (limited('coi:' + ipHash, 5)) return NextResponse.json({ error: `Too many requests. Please call ${BUSINESS.phone}.` }, { status: 429 })

  const cfg = await getConfig(defaults())
  if (!cfg.enabled || !cfg.agent_emails.length) return NextResponse.json({ error: `Certificate requests aren’t available online right now. Please call ${BUSINESS.phone}.` }, { status: 503 })
  const recent = await getRequests().catch(() => [])
  const now = Date.now(), dayAgo = new Date(now - 86400_000).toISOString(), hourAgo = new Date(now - 3600_000).toISOString()
  const coiOnly = recent.filter(x => (x.type || 'coi') === 'coi')
  if (coiOnly.filter(x => x.at > dayAgo).length >= 40) return NextResponse.json({ error: `We’re receiving a lot of requests. Please call ${BUSINESS.phone}.` }, { status: 429 })
  if (coiOnly.some(x => x.at > hourAgo && x.email === r.email && x.company.toLowerCase() === r.company.toLowerCase() && x.status === 'sent'))
    return NextResponse.json({ error: 'We already sent this request in the last hour. Our agent will email the certificate to you.' }, { status: 409 })

  const address = `${r.street}\n${r.city}`
  const mail = coiEmail(cfg, { ...r, address }, BUSINESS)
  const entry = { id: crypto.randomUUID(), at: new Date().toISOString(), type: 'coi' as const, name: r.name, company: r.company, address, phone: r.phone, email: r.email, ip: ipHash }
  try {
    const sent = await sendEmail({ fromName: BUSINESS.name, to: cfg.agent_emails, cc: [r.email, ...(cfg.cc_us ? [cfg.cc_us] : [])], subject: mail.subject, text: mail.text, html: mail.html })
    await logRequest({ ...entry, status: 'sent', via: sent.via }).catch(() => {})
    return NextResponse.json({ ok: true, agency: cfg.agent_company || cfg.agent_name || 'our insurance agent' })
  } catch (e: any) {
    await logRequest({ ...entry, status: 'failed', error: String(e?.message || e).slice(0, 300) }).catch(() => {})
    return NextResponse.json({ error: `Your request couldn’t be sent. Please call ${BUSINESS.phone}.` }, { status: 502 })
  }
}
