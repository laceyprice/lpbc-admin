import { createServerClient } from '@/lib/supabase'

// Our own company documents for the public /docs page (W-9, workers' comp, certificate of insurance…),
// the insurance agent the "Request a COI" form emails, and a log of those requests.
// Stored as JSON in the existing app_secrets table (no extra database tables needed);
// the files themselves go in a private storage bucket and are downloaded through short-lived links.

export const DOCS_BUCKET = 'company-docs'

export const DOC_KINDS = [
  { value: 'w9', label: 'W-9' },
  { value: 'coi', label: 'Certificate of Insurance' },
  { value: 'workers_comp', label: "Workers' Compensation Certificate" },
  { value: 'wc_exemption', label: "Workers' Comp Exemption" },
  { value: 'license', label: 'License' },
  { value: 'other', label: 'Other' },
] as const
export type DocKind = typeof DOC_KINDS[number]['value']
export const kindLabel = (k: string) => DOC_KINDS.find(d => d.value === k)?.label || 'Document'

export type CompanyDoc = {
  id: string; kind: DocKind; title: string; note?: string
  file_path: string; file_name: string; mime: string; size: number
  approved: boolean; expires_on?: string | null; uploaded_at: string; updated_at?: string
  // A certificate issued to one specific company (the "certificate holder"). Never listed publicly:
  // it's offered only when someone requesting a COI types that company's name.
  holder?: string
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

const K_DOCS = 'docs:list', K_CONFIG = 'docs:coi_config', K_REQ = 'docs:coi_requests'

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

export const getDocs = () => read<CompanyDoc[]>(K_DOCS, [])
export const saveDocs = (d: CompanyDoc[]) => write(K_DOCS, d)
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
const current = (d: CompanyDoc) => d.approved && (!d.expires_on || d.expires_on >= today())

// Public list: approved, not expired, and not issued to a specific company.
export function publicDocs(docs: CompanyDoc[]) {
  return docs.filter(d => current(d) && !d.holder?.trim())
}

// "Barlow Electrical Service, LLC" → "barlow electrical service"
export function companyKey(s: string) {
  return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/).filter(w => w && !['llc', 'inc', 'co', 'corp', 'corporation', 'company', 'ltd', 'pllc', 'lp', 'llp', 'the'].includes(w)).join(' ')
}

// Approved, unexpired certificates already issued to this company (exact name match, ignoring LLC/Inc/punctuation).
export function holderCertificates(docs: CompanyDoc[], company: string) {
  const key = companyKey(company)
  if (key.length < 3) return []
  return docs.filter(d => current(d) && d.holder && companyKey(d.holder) === key)
}

export async function ensureBucket() {
  const sb = createServerClient()
  const { data } = await sb.storage.getBucket(DOCS_BUCKET)
  if (!data) {
    const { error } = await sb.storage.createBucket(DOCS_BUCKET, { public: false, fileSizeLimit: 25 * 1024 * 1024 })
    if (error && !/already exists/i.test(error.message)) throw new Error(error.message)
  }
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
