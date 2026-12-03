'use client'
import { useCallback, useEffect, useState } from 'react'
import { Copy, ExternalLink, Plus, X, CheckCircle2, Globe, Search } from 'lucide-react'
import { PrimaryButton, inp, lbl, fmtDate } from '@/components/admin/ui'
import { defaultTitle, type CoiConfig, type CoiRequest, type DocMeta, type DocMetaMap } from '@/lib/company-docs'

// Pieces of Insurance & Other Docs that drive the public /docs page:
//   useDocsPage()      sharing settings + insurance agent + request log (admin only — staff just don't see them)
//   DocsPageLinkBar    the shareable link and the requests that came in
//   InsuranceAgentCard who the "Request a certificate" form emails
//   DocsPageCell       per-document "Show on docs page" (and "Findable by name" for COIs)

type Data = { meta: DocMetaMap; config: CoiConfig; requests: CoiRequest[]; publicUrl: string; preview: { subject: string; text: string } | null }
export type DocsPage = ReturnType<typeof useDocsPage>

export function useDocsPage() {
  const [data, setData] = useState<Data | null>(null)
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/company-docs', { cache: 'no-store' })
      if (r.status === 401 || r.status === 403) { setData(null); return }   // not an admin: hide the docs-page controls
      const d = await r.json(); if (!r.ok) throw new Error(d.error)
      setData(d)
    } catch (e: any) { setErr(e.message || 'Could not load docs page settings') }
  }, [])
  useEffect(() => { load() }, [load])
  const update = useCallback(async (id: string, patch: Partial<DocMeta>) => {
    setErr('')
    setData(d => d ? { ...d, meta: { ...d.meta, [id]: { ...(d.meta[id] || {}), ...patch } } } : d)
    const r = await fetch('/api/company-docs?action=meta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...patch }) })
    if (!r.ok) { setErr((await r.json().catch(() => ({}))).error || 'Could not save'); load() }
  }, [load])
  return { data, err, load, update, setData }
}

const today = () => new Date().toISOString().slice(0, 10)
const card = 'bg-white rounded-2xl border border-gray-100 shadow-sm p-5'

export function DocsPageLinkBar({ dp, docs, accent }: { dp: DocsPage; docs: any[]; accent: string }) {
  const [copied, setCopied] = useState(false)
  if (!dp.data) return dp.err ? <p className="text-sm text-red-600 mb-4">{dp.err}</p> : null
  const { meta, publicUrl, requests } = dp.data
  const t = today()
  const live = docs.filter(d => meta[d.id]?.public && (!d.expiry_date || d.expiry_date >= t)).length
  const coi = docs.filter(d => d.doc_type === 'coi' && meta[d.id]?.searchable !== false && (!d.expiry_date || d.expiry_date >= t)).length
  return (
    <div className={card + ' mb-5'}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 bg-gray-50"><Globe size={16} style={{ color: accent }} /></div>
        <div className="flex-1 min-w-[220px]">
          <div className="font-bold text-gray-900 text-sm">Public docs page <span className="font-mono font-normal text-gray-600 break-all">{publicUrl}</span></div>
          <p className="text-xs text-gray-500 mt-0.5">Not linked from your website and hidden from Google. {live} document{live === 1 ? '' : 's'} listed · {coi} certificate{coi === 1 ? '' : 's'} of insurance findable by company name.</p>
        </div>
        <button onClick={() => { navigator.clipboard.writeText(publicUrl); setCopied(true); setTimeout(() => setCopied(false), 1500) }} className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-sm font-semibold hover:bg-gray-50"><Copy size={14} />{copied ? 'Copied' : 'Copy link'}</button>
        <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-sm font-semibold hover:bg-gray-50"><ExternalLink size={14} />Open</a>
      </div>
      {dp.err && <p className="text-sm text-red-600 mt-2">{dp.err}</p>}
      {requests.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-gray-600 font-semibold">Requests from the docs page ({requests.length})</summary>
          <div className="overflow-x-auto mt-2"><table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-500 uppercase"><th className="py-2 pr-3">When</th><th className="pr-3">Company</th><th className="pr-3">Requested by</th><th>Status</th></tr></thead>
            <tbody>{requests.map(r => (
              <tr key={r.id} className="border-t border-gray-100 align-top">
                <td className="py-2 pr-3 whitespace-nowrap">{fmtDate(r.at)}<div className="text-xs text-gray-400">{new Date(r.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</div></td>
                <td className="pr-3 py-2">{r.type === 'docs' ? <><div className="font-semibold">Emailed documents</div><div className="text-xs text-gray-500">{(r.docs || []).join(', ')}</div></> : <><div className="font-semibold">{r.company}</div><div className="text-xs text-gray-500 whitespace-pre-line">{r.address}</div></>}</td>
                <td className="pr-3 py-2">{r.name || '—'}<div className="text-xs text-gray-500">{[r.email, r.phone].filter(Boolean).join(' · ')}</div></td>
                <td className="py-2">{r.status === 'sent' ? <span className="text-green-700 font-semibold">Sent</span> : <span className="text-red-600 font-semibold" title={r.error}>Failed</span>}</td>
              </tr>))}</tbody>
          </table></div>
        </details>
      )}
    </div>
  )
}

export function InsuranceAgentCard({ dp }: { dp: DocsPage }) {
  const [cfg, setCfg] = useState<CoiConfig | null>(null)
  const [newEmail, setNewEmail] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [saved, setSaved] = useState(false)
  useEffect(() => { if (dp.data && !cfg) setCfg(dp.data.config) }, [dp.data, cfg])
  if (!dp.data || !cfg) return null
  const setC = (k: keyof CoiConfig, v: any) => { setSaved(false); setCfg(c => c ? { ...c, [k]: v } : c) }
  function addEmail() {
    const e = newEmail.trim().toLowerCase(); if (!e || !cfg) return
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e)) return setErr(`"${e}" isn't a valid email address`)
    if (!cfg.agent_emails.includes(e)) setC('agent_emails', [...cfg.agent_emails, e]); setNewEmail(''); setErr('')
  }
  async function save() {
    if (!cfg) return
    setErr(''); setSaved(false); setBusy(true)
    const emails = newEmail.trim() ? [...cfg.agent_emails, newEmail.trim()] : cfg.agent_emails
    try {
      const r = await fetch('/api/company-docs?action=config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...cfg, agent_emails: emails }) })
      const d = await r.json(); if (!r.ok) throw new Error(d.error)
      setCfg(d.config); setNewEmail(''); setSaved(true); dp.load()
    } catch (e: any) { setErr(e.message) }
    setBusy(false)
  }
  const preview = dp.data.preview
  return (
    <section className={card + ' space-y-3 mb-5'}>
      <h2 className="font-bold text-gray-900">Insurance agent</h2>
      <p className="text-xs text-gray-500">When someone uses "Request a certificate of insurance" on the docs page, these addresses get the request and the person who asked is copied. It goes out from your connected Gmail, so it shows in your Sent folder.</p>
      <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={cfg.enabled} onChange={e => setC('enabled', e.target.checked)} /> Show the request form on the docs page</label>
      <div className="grid sm:grid-cols-3 gap-3">
        <div><label className={lbl}>Agent name</label><input className={inp} value={cfg.agent_name} onChange={e => setC('agent_name', e.target.value)} /></div>
        <div><label className={lbl}>Agency / company</label><input className={inp} value={cfg.agent_company} onChange={e => setC('agent_company', e.target.value)} /></div>
        <div><label className={lbl}>Phone</label><input type="tel" className={inp} value={cfg.agent_phone} onChange={e => setC('agent_phone', e.target.value)} /></div>
      </div>
      <div>
        <label className={lbl}>Agent email addresses</label>
        <div className="flex flex-wrap gap-2 mb-2">
          {cfg.agent_emails.map(e => <span key={e} className="flex items-center gap-1 pl-3 pr-1 py-1 rounded-full bg-gray-100 text-sm">{e}<button onClick={() => setC('agent_emails', cfg.agent_emails.filter(x => x !== e))} className="p-0.5 rounded-full hover:bg-gray-200" title="Remove"><X size={13} /></button></span>)}
          {!cfg.agent_emails.length && <span className="text-sm text-amber-700">Add at least one address. The request form stays hidden until you do.</span>}
        </div>
        <div className="flex gap-2"><input type="email" className={inp} placeholder="agent@agency.com" value={newEmail} onChange={e => setNewEmail(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addEmail() } }} />
          <button onClick={addEmail} className="flex items-center gap-1 px-3 rounded-lg border border-gray-200 text-sm font-semibold hover:bg-gray-50"><Plus size={14} />Add</button></div>
      </div>
      <div className="grid sm:grid-cols-3 gap-3">
        <div><label className={lbl}>Subject starts with</label><input className={inp} value={cfg.subject_prefix} onChange={e => setC('subject_prefix', e.target.value)} /></div>
        <div><label className={lbl}>Signed by</label><input className={inp} value={cfg.signer_name} onChange={e => setC('signer_name', e.target.value)} /></div>
        <div><label className={lbl}>Also CC us (optional)</label><input type="email" className={inp} value={cfg.cc_us} onChange={e => setC('cc_us', e.target.value)} placeholder="office@…" /></div>
      </div>
      {preview && (
        <details className="text-sm"><summary className="cursor-pointer text-gray-600 font-semibold">Preview the email (sample requester; save to update)</summary>
          <div className="mt-2 border border-gray-100 rounded-lg bg-gray-50 p-3"><div className="text-xs text-gray-500 mb-2">Subject: <b className="text-gray-800">{preview.subject}</b></div><pre className="whitespace-pre-wrap font-sans text-gray-800">{preview.text}</pre></div>
        </details>
      )}
      {err && <p className="text-sm text-red-600">{err}</p>}
      <div className="flex items-center gap-3"><PrimaryButton onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save agent details'}</PrimaryButton>{saved && <span className="flex items-center gap-1 text-sm text-green-600 font-semibold"><CheckCircle2 size={14} />Saved</span>}</div>
    </section>
  )
}

// The "Docs page" column of the documents table.
export function DocsPageCell({ dp, doc }: { dp: DocsPage; doc: any }) {
  if (!dp.data) return null
  const m = dp.data.meta[doc.id] || {}
  const expired = !!doc.expiry_date && doc.expiry_date < today()
  const isCoi = doc.doc_type === 'coi'
  return (
    <div className="space-y-1 min-w-[150px]">
      <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer select-none" title="List it under Our documents on the public docs page, for anyone with the link">
        <input type="checkbox" className="w-3.5 h-3.5" checked={!!m.public} onChange={e => dp.update(doc.id, { public: e.target.checked })} />
        <span className={m.public && !expired ? 'text-green-700' : 'text-gray-500'}>{m.public ? (expired ? 'Our document (expired, hidden)' : 'Our document · public') : 'Our document'}</span>
      </label>
      {isCoi && (
        <label className="flex items-center gap-1.5 text-xs cursor-pointer select-none" title="Someone who types this company's name on the docs page can download it">
          <input type="checkbox" className="w-3.5 h-3.5" checked={m.searchable !== false} onChange={e => dp.update(doc.id, { searchable: e.target.checked })} />
          <span className={m.searchable !== false && !expired ? 'text-blue-700' : 'text-gray-500'}><Search size={10} className="inline -mt-0.5" /> Findable by name</span>
        </label>
      )}
      {(m.public || (isCoi && m.searchable !== false)) && (
        <input className="w-full text-xs px-1.5 py-1 rounded border border-gray-200 focus:outline-none focus:border-blue-400" key={doc.id + ':' + (m.title || '')}
          placeholder={defaultTitle(doc, { ...m, title: '' })} defaultValue={m.title || ''} title="Name shown on the docs page"
          onBlur={e => e.target.value.trim() !== (m.title || '') && dp.update(doc.id, { title: e.target.value.trim() })} />
      )}
      {isCoi && m.searchable !== false && (
        <input className="w-full text-xs px-1.5 py-1 rounded border border-gray-200 focus:outline-none focus:border-blue-400" key={doc.id + ':h:' + (m.holder || '')}
          placeholder="Certificate holder (company)" defaultValue={m.holder || ''} title="The company this certificate was issued to — what people search for"
          onBlur={e => e.target.value.trim() !== (m.holder || '') && dp.update(doc.id, { holder: e.target.value.trim() })} />
      )}
    </div>
  )
}
