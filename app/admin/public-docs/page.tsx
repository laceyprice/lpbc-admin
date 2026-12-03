'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Upload, Trash2, Eye, RefreshCw, Copy, ExternalLink, Plus, X, CheckCircle2, AlertTriangle } from 'lucide-react'
import { ErrorNote, PageHeader, PrimaryButton, inp, lbl, fmtDate } from '@/components/admin/ui'
import { BUSINESS } from '@/lib/business'
import { DOC_KINDS, kindLabel, type CompanyDoc, type CoiConfig, type CoiRequest } from '@/lib/company-docs'

// Admin: the documents shown on the public /docs page, the insurance agent the
// "Request a certificate of insurance" form emails, and the requests that came in.
export default function PublicDocsPage() {
  const [docs, setDocs] = useState<CompanyDoc[] | null>(null)
  const [cfg, setCfg] = useState<CoiConfig | null>(null)
  const [requests, setRequests] = useState<CoiRequest[]>([])
  const [publicUrl, setPublicUrl] = useState('')
  const [preview, setPreview] = useState<{ subject: string; text: string } | null>(null)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(''), [saved, setSaved] = useState(false), [copied, setCopied] = useState(false)
  const [up, setUp] = useState({ kind: 'w9', title: '', expires_on: '', holder: '' })
  const [newEmail, setNewEmail] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const replaceRef = useRef<HTMLInputElement>(null)
  const replaceId = useRef('')

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/company-docs', { cache: 'no-store' }); const d = await r.json(); if (!r.ok) throw new Error(d.error)
      setDocs(d.docs); setCfg(d.config); setRequests(d.requests || []); setPublicUrl(d.publicUrl); setPreview(d.preview)
    } catch (e: any) { setErr(e.message || 'Could not load'); setDocs([]) }
  }, [])
  useEffect(() => { load() }, [load])

  async function upload(file: File, replace?: string) {
    setErr(''); setBusy(replace ? 'replace:' + replace : 'upload')
    try {
      const fd = new FormData(); fd.append('file', file); fd.append('kind', replace ? (docs?.find(d => d.id === replace)?.kind || 'other') : up.kind)
      if (!replace) { fd.append('title', up.title); if (up.kind === 'coi' && up.holder.trim()) fd.append('holder', up.holder.trim()); if (up.expires_on) fd.append('expires_on', up.expires_on) } else fd.append('replace_id', replace)
      const r = await fetch('/api/company-docs?action=upload', { method: 'POST', body: fd }); const d = await r.json(); if (!r.ok) throw new Error(d.error)
      if (!replace) setUp({ kind: up.kind, title: '', expires_on: '', holder: '' })
      await load()
    } catch (e: any) { setErr(e.message) }
    setBusy('')
  }
  async function patch(id: string, body: Partial<CompanyDoc>) {
    setErr('')
    setDocs(p => p?.map(d => d.id === id ? { ...d, ...body } : d) || p)
    const r = await fetch('/api/company-docs', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...body }) })
    if (!r.ok) { setErr((await r.json().catch(() => ({}))).error || 'Could not save'); load() }
  }
  async function remove(d: CompanyDoc) {
    if (!confirm(`Delete "${d.title}"? It will be removed from the docs page.`)) return
    await fetch(`/api/company-docs?id=${d.id}`, { method: 'DELETE' }); load()
  }
  async function view(d: CompanyDoc) {
    const w = window.open('', '_blank')
    const r = await fetch(`/api/company-docs?action=file&id=${d.id}`); const j = await r.json()
    if (r.ok && w) w.location.href = j.url; else { w?.close(); setErr(j.error || 'Could not open') }
  }
  async function saveCfg() {
    if (!cfg) return
    setErr(''); setSaved(false); setBusy('cfg')
    const emails = newEmail.trim() ? [...cfg.agent_emails, newEmail.trim()] : cfg.agent_emails
    try {
      const r = await fetch('/api/company-docs?action=config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...cfg, agent_emails: emails }) })
      const d = await r.json(); if (!r.ok) throw new Error(d.error)
      setCfg(d.config); setNewEmail(''); setSaved(true); load()
    } catch (e: any) { setErr(e.message) }
    setBusy('')
  }
  const setC = (k: keyof CoiConfig, v: any) => { setSaved(false); setCfg(c => c ? { ...c, [k]: v } : c) }
  function addEmail() {
    const e = newEmail.trim().toLowerCase(); if (!e || !cfg) return
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e)) return setErr(`"${e}" isn't a valid email address`)
    if (!cfg.agent_emails.includes(e)) setC('agent_emails', [...cfg.agent_emails, e]); setNewEmail(''); setErr('')
  }

  if (!docs || !cfg) return <div className="p-8 pt-16 flex justify-center"><Loader2 className="animate-spin text-gray-300" /></div>
  const today = new Date().toISOString().slice(0, 10)
  const live = docs.filter(d => d.approved && !d.holder && (!d.expires_on || d.expires_on >= today)).length
  const card = 'bg-white rounded-2xl border border-gray-100 shadow-sm p-5'

  return (
    <div className="p-4 md:p-8 pt-16 md:pt-8 max-w-4xl">
      <PageHeader title="Public Docs Page" subtitle="Your W-9, workers' comp and insurance documents for anyone with the link, plus a form that asks your insurance agent for a certificate." />
      <div className="space-y-5">
        <section className={card}>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-[220px]">
              <div className={lbl}>Share this link</div>
              <div className="font-mono text-sm text-gray-800 break-all">{publicUrl}</div>
              <p className="text-xs text-gray-400 mt-1">Not linked from your website and hidden from Google, but anyone with the link can open it. {live} document{live === 1 ? '' : 's'} showing.</p>
            </div>
            <button onClick={() => { navigator.clipboard.writeText(publicUrl); setCopied(true); setTimeout(() => setCopied(false), 1500) }} className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-sm font-semibold hover:bg-gray-50"><Copy size={14} />{copied ? 'Copied' : 'Copy'}</button>
            <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-sm font-semibold hover:bg-gray-50"><ExternalLink size={14} />Open</a>
          </div>
        </section>

        <ErrorNote>{err}</ErrorNote>

        <section className={card + ' space-y-4'}>
          <h2 className="font-bold text-gray-900">Documents</h2>
          <div className="grid sm:grid-cols-[1fr_1.3fr_0.9fr_auto] gap-2 items-end bg-gray-50 border border-gray-100 rounded-xl p-3">
            <div><label className={lbl}>Type</label><select className={inp} value={up.kind} onChange={e => setUp({ ...up, kind: e.target.value })}>{DOC_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</select></div>
            <div><label className={lbl}>Title shown</label><input className={inp} placeholder={kindLabel(up.kind)} value={up.title} onChange={e => setUp({ ...up, title: e.target.value })} /></div>
            <div><label className={lbl}>Expires (optional)</label><input type="date" className={inp} value={up.expires_on} onChange={e => setUp({ ...up, expires_on: e.target.value })} /></div>
            <button onClick={() => fileRef.current?.click()} disabled={!!busy} className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold text-white disabled:opacity-60" style={{ background: BUSINESS.brand }}>
              {busy === 'upload' ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Upload</button>
            <input ref={fileRef} type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f) }} />
            <input ref={replaceRef} type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f, replaceId.current) }} />
          </div>
          {up.kind === 'coi' && (
            <div className="-mt-2 bg-gray-50 border border-gray-100 rounded-xl p-3"><label className={lbl}>Issued to a specific company? (certificate holder, optional)</label>
              <input className={inp} placeholder="e.g. Barlow Electrical Service" value={up.holder} onChange={e => setUp({ ...up, holder: e.target.value })} />
              <p className="text-xs text-gray-500 mt-1">Leave blank for your general certificate (listed on the page). With a company name, it isn’t listed. It’s offered only when someone requesting a certificate types that company’s name.</p></div>
          )}
          <p className="text-xs text-gray-500">New uploads stay hidden until you switch on <b>Show on docs page</b>. Documents past their expiry date are hidden automatically.</p>
          {docs.length === 0 ? <div className="text-sm text-gray-400 py-6 text-center">No documents yet. Upload your W-9, workers' comp exemption and certificate of insurance.</div> : (
            <div className="divide-y divide-gray-100">
              {docs.map(d => {
                const expired = !!d.expires_on && d.expires_on < today
                return (
                  <div key={d.id} className="py-3 flex flex-wrap items-center gap-3">
                    <div className="flex-1 min-w-[220px] space-y-1">
                      <input className="w-full font-semibold text-gray-900 text-sm bg-transparent border-b border-transparent hover:border-gray-200 focus:border-amber-400 focus:outline-none" defaultValue={d.title}
                        onBlur={e => e.target.value.trim() && e.target.value.trim() !== d.title && patch(d.id, { title: e.target.value.trim() })} />
                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                        <select className="border border-gray-200 rounded px-1 py-0.5 bg-white" value={d.kind} onChange={e => patch(d.id, { kind: e.target.value as any })}>{DOC_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
                        <span className="truncate max-w-[200px]" title={d.file_name}>{d.file_name}</span>
                        <span>· expires</span><input type="date" className="border border-gray-200 rounded px-1 py-0.5" value={d.expires_on || ''} onChange={e => patch(d.id, { expires_on: e.target.value || null })} />
                        {d.kind === 'coi' && <span className="flex items-center gap-1">· holder <input className="border border-gray-200 rounded px-1 py-0.5 w-44" placeholder="(general, listed)" defaultValue={d.holder || ''} onBlur={e => e.target.value.trim() !== (d.holder || '') && patch(d.id, { holder: e.target.value.trim() } as any)} /></span>}
                        {expired && <span className="flex items-center gap-1 text-red-600 font-semibold"><AlertTriangle size={12} />Expired, hidden</span>}
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer select-none">
                      <input type="checkbox" className="w-4 h-4" checked={d.approved} onChange={e => patch(d.id, { approved: e.target.checked })} />
                      <span className={d.approved && !expired ? 'text-green-700' : 'text-gray-500'}>{d.holder ? 'Offer to this company' : 'Show on docs page'}</span>
                    </label>
                    <div className="flex items-center gap-1">
                      <button title="View" onClick={() => view(d)} className="p-2 rounded-lg hover:bg-gray-100 text-gray-600"><Eye size={15} /></button>
                      <button title="Replace file (keeps its place and settings)" disabled={!!busy} onClick={() => { replaceId.current = d.id; replaceRef.current?.click() }} className="p-2 rounded-lg hover:bg-gray-100 text-gray-600">{busy === 'replace:' + d.id ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}</button>
                      <button title="Delete" onClick={() => remove(d)} className="p-2 rounded-lg hover:bg-red-50 text-red-500"><Trash2 size={15} /></button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <section className={card + ' space-y-3'}>
          <h2 className="font-bold text-gray-900">Insurance agent (certificate requests)</h2>
          <p className="text-xs text-gray-500">The "Request a certificate of insurance" form emails these addresses and copies the person who asked. It goes out from your connected Gmail, so it shows in your Sent folder.</p>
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
              {!cfg.agent_emails.length && <span className="text-sm text-amber-700">Add at least one address. The form stays hidden until you do.</span>}
            </div>
            <div className="flex gap-2"><input type="email" className={inp} placeholder="agent@agency.com" value={newEmail} onChange={e => setNewEmail(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addEmail() } }} />
              <button onClick={addEmail} className="flex items-center gap-1 px-3 rounded-lg border border-gray-200 text-sm font-semibold hover:bg-gray-50"><Plus size={14} />Add</button></div>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <div><label className={lbl}>Subject starts with</label><input className={inp} value={cfg.subject_prefix} onChange={e => setC('subject_prefix', e.target.value)} placeholder="DPG" /></div>
            <div><label className={lbl}>Signed by</label><input className={inp} value={cfg.signer_name} onChange={e => setC('signer_name', e.target.value)} /></div>
            <div><label className={lbl}>Also CC us (optional)</label><input type="email" className={inp} value={cfg.cc_us} onChange={e => setC('cc_us', e.target.value)} placeholder="office@…" /></div>
          </div>
          {preview && (
            <details className="text-sm"><summary className="cursor-pointer text-gray-600 font-semibold">Preview the email (sample requester; save to update)</summary>
              <div className="mt-2 border border-gray-100 rounded-lg bg-gray-50 p-3"><div className="text-xs text-gray-500 mb-2">Subject: <b className="text-gray-800">{preview.subject}</b></div><pre className="whitespace-pre-wrap font-sans text-gray-800">{preview.text}</pre></div>
            </details>
          )}
          <div className="flex items-center gap-3"><PrimaryButton onClick={saveCfg} disabled={busy === 'cfg'}>{busy === 'cfg' ? 'Saving…' : 'Save agent details'}</PrimaryButton>{saved && <span className="flex items-center gap-1 text-sm text-green-600 font-semibold"><CheckCircle2 size={14} />Saved</span>}</div>
        </section>

        <section className={card}>
          <h2 className="font-bold text-gray-900 mb-3">Requests from the docs page</h2>
          {requests.length === 0 ? <div className="text-sm text-gray-400">None yet.</div> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-gray-500 uppercase"><th className="py-2 pr-3">When</th><th className="pr-3">Company</th><th className="pr-3">Requested by</th><th>Status</th></tr></thead>
              <tbody>{requests.map(r => (
                <tr key={r.id} className="border-t border-gray-100 align-top">
                  <td className="py-2 pr-3 whitespace-nowrap">{fmtDate(r.at)}<div className="text-xs text-gray-400">{new Date(r.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</div></td>
                  <td className="pr-3 py-2">{r.type === 'docs' ? <><div className="font-semibold">Emailed documents</div><div className="text-xs text-gray-500">{(r.docs || []).join(', ')}</div></> : <><div className="font-semibold">{r.company}</div><div className="text-xs text-gray-500 whitespace-pre-line">{r.address}</div></>}</td>
                  <td className="pr-3 py-2">{r.name || '—'}<div className="text-xs text-gray-500">{[r.email, r.phone].filter(Boolean).join(' · ')}</div></td>
                  <td className="py-2">{r.status === 'sent' ? <span className="text-green-700 font-semibold">Sent</span> : <span className="text-red-600 font-semibold" title={r.error}>Failed</span>}</td>
                </tr>))}</tbody>
            </table></div>
          )}
        </section>
      </div>
    </div>
  )
}
