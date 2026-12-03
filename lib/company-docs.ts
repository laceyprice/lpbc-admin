import { createServerClient } from '@/lib/supabase'

// The public /docs page is fed by the Insurance & Other Docs list (vendor_documents table + the
// vendor-documents storage bucket). Which of those documents are shared, plus the insurance agent the
// "Request a COI" form emails and a log of those requests, are kept as JSON in app_secrets
// (no extra database columns or tables needed).
//   • "Show on docs page" ticked → listed for everyone (our W-9, our COI, workers' comp exemption…)
//   • every unexpired certificate of insurance → findable by company name (unless "searchable" is off)
//   • everything else (W-9s collected from vendors, contracts…) → never shared

export const DOCS_BUCKET = 'vendor-documents'

export const DOC_KINDS = [
  { value: 'w9', label: 'W-9' },
  { value: 'coi', label: 'Certificate of Insurance' },
  { value: 'business_insurance', label: 'Liability Insurance' },
  { value: 'workers_comp', label: "Workers' Comp" },
  { value: 'license', label: 'License' },
  { value: 'contract', label: 'Contract' },
  { value: 'other', label: 'Document' },
] as const
export const kindLabel = (k: string) => DOC_KINDS.find(d => d.value === k)?.label || 'Document'

// Per-document sharing settings, keyed by vendor_documents.id
export type DocMeta = { public?: boolean; title?: string; holder?: string; searchable?: boolean }
export type DocMetaMap = Record<string, DocMeta>

export type CompanyDoc = {
  id: string; kind: string; title: string; note?: string
  file_path: string; file_name: string; mime: string; size: number
  approved: boolean; expires_on?: string | null; uploaded_at: string
  holder?: string; searchable: boolean; search: string
}

const stripExt = (n: string) => String(n || '').replace(/\.[a-z0-9]{1,5}$/i, '')
// What the docs page calls a document when no title was typed
export function defaultTitle(row: { doc_type?: string; vendor_name?: string | null; file_name?: string | null }, m: DocMeta = {}) {
  if (m.title?.trim()) return m.title.trim()
  const k = row.doc_type || 'other'
  if (k === 'w9') return 'W-9'
  if (k === 'coi') return m.holder?.trim() ? `Certificate of Insurance – ${m.holder.trim()}` : (stripExt(row.file_name || '') || 'Certificate of Insurance')
  return stripExt(row.file_name || '') || row.vendor_name || kindLabel(k)
}

export type CoiConfig = {
  enabled: boolean
  agent_name: string; agent_company: string; agent_phone: string
  agent_emails: string[]
  subject_prefix: string; signer_name: string
  cc_us: string            // our address to CC on every request ('' = none)
}

export type CoiRequest = {
  id: string; at: string; name: string; company: string; address: string; phone: string; email: string
  status: 'sent' | 'failed'; error?: string; via?: string; ip?: string
  type?: 'coi' | 'docs'          // coi = asked the agent for a certificate; docs = emailed our documents to someone
  docs?: string[]                // titles of the documents emailed (type 'docs')
}

const K_META = 'docs:vendor_meta', K_CONFIG = 'docs:coi_config', K_REQ = 'docs:coi_requests'

async function read<T>(key: string, fallback: T): Promise<T> {
  const { data, error } = await createServerClient().from('app_secrets').select('value').eq('key', key).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data?.value) return fallback
  try { return JSON.parse(data.value) as T } catch { return fallback }
}
async function write(key: string, value: unknown) {
  const { error } = await createServerClient().from('app_secrets')
    .upsert({ key, value: JSON.stringify(value), updated_at: new Date().toISOString() }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
}

export const getMeta = () => read<DocMetaMap>(K_META, {})
export const saveMeta = (m: DocMetaMap) => write(K_META, m)

// Every document in Insurance & Other Docs, with its sharing settings applied.
export async function getDocs(): Promise<CompanyDoc[]> {
  const [{ data, error }, meta] = await Promise.all([
    createServerClient().from('vendor_documents').select('id, doc_type, vendor_name, file_path, file_name, mime_type, size_bytes, expiry_date, created_at').order('created_at', { ascending: false }),
    getMeta(),
  ])
  if (error) throw new Error(error.message)
  return (data || []).filter((r: any) => r.file_path).map((r: any) => {
    const m = meta[r.id] || {}
    return {
      id: r.id, kind: r.doc_type || 'other', title: defaultTitle(r, m),
      file_path: r.file_path, file_name: r.file_name || 'document', mime: r.mime_type || '', size: Number(r.size_bytes) || 0,
      approved: !!m.public, expires_on: r.expiry_date || null, uploaded_at: r.created_at,
      ...(m.holder?.trim() ? { holder: m.holder.trim() } : {}),
      searchable: m.searchable !== false,
      search: companyKey([m.holder, m.title, r.vendor_name, stripExt(r.file_name || '')].filter(Boolean).join(' ')),
    }
  })
}
export const getRequests = () => read<CoiRequest[]>(K_REQ, [])
export async function logRequest(r: CoiRequest) {
  const list = await getRequests().catch(() => [] as CoiRequest[])
  await write(K_REQ, [r, ...list].slice(0, 300))
}

export function defaultConfig(defaults: { prefix: string; signer: string }): CoiConfig {
  return { enabled: true, agent_name: '', agent_company: '', agent_phone: '', agent_emails: [], subject_prefix: defaults.prefix, signer_name: defaults.signer, cc_us: '' }
}
export async function getConfig(defaults: { prefix: string; signer: string }): Promise<CoiConfig> {
  return { ...defaultConfig(defaults), ...(await read<Partial<CoiConfig>>(K_CONFIG, {})) }
}
export const saveConfig = (c: CoiConfig) => write(K_CONFIG, c)

export const isEmail = (s: string) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i.test(s.trim())

const today = () => new Date().toISOString().slice(0, 10)
const current = (d: CompanyDoc) => !d.expires_on || d.expires_on >= today()
const findable = (d: CompanyDoc) => d.kind === 'coi' && d.searchable && current(d)

// Listed on the page for everyone: ticked "Show on docs page" and not expired.
export function publicDocs(docs: CompanyDoc[]) {
  return docs.filter(d => d.approved && current(d))
}
// Anything a visitor may download by id: the public list plus certificates they can find by name.
export function fetchableDocs(docs: CompanyDoc[]) {
  return docs.filter(d => (d.approved && current(d)) || findable(d))
}

// "Barlow Electrical Service, LLC" → "barlow electrical service"
export function companyKey(s: string) {
  return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/).filter(w => w && !['llc', 'inc', 'co', 'corp', 'corporation', 'company', 'ltd', 'pllc', 'lp', 'llp', 'the', 'of'].includes(w)).join(' ')
}

// Unexpired certificates of insurance matching a company name: every word typed must start a word
// in the certificate holder / title / file name ("okaloosa county" finds "Cert of Ins - Okaloosa County …").
export function findCertificates(docs: CompanyDoc[], company: string) {
  const key = companyKey(company)
  if (key.replace(/ /g, '').length < 3) return []
  const words = key.split(' ')
  return docs.filter(d => {
    if (!findable(d)) return false
    const docWords = d.search.split(' ')
    if (words.every(w => docWords.some(x => x.startsWith(w)))) return true
    // or the typed name contains the whole certificate holder ("Barlow Electrical Service LLC" finds holder "Barlow Electrical")
    const holder = companyKey(d.holder || '').split(' ').filter(Boolean)
    return holder.length > 0 && holder.join('').length >= 3 && holder.every(h => words.includes(h))
  }).slice(0, 10)
}

// The COI request email (plain text + HTML), close to the wording the office uses.
export function coiEmail(cfg: CoiConfig, r: { name: string; company: string; address: string; phone: string; email: string }, business: { name: string; phone: string }) {
  const subject = `${cfg.subject_prefix ? cfg.subject_prefix.trim() + ' ' : ''}COI Request for ${r.company}`
  const addrLines = r.address.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  const lines = [
    'Hello,', '',
    'I hope this email finds you well.', '',
    'Please provide a certificate of insurance for:', '',
    r.company, ...addrLines, '',
    `Contact: ${r.name} · ${r.phone} · ${r.email}`, '',
    'We have CC’d the business in this email. Please email the certificate to both of us.', '',
    'With gratitude,', '',
    cfg.signer_name, business.name, business.phone,
  ]
  const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111">${lines.map(l => l ? esc(l) : '').join('<br>').replace(esc(r.company) + '<br>', `<strong>${esc(r.company)}</strong><br>`)}</div>`
  return { subject, text: lines.join('\n'), html }
}
