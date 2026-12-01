'use client'
// "Send for estimate": ask a sub / tradesman to quote this job.
//  1. Who: name, business, trade, phone, email. Picks up an existing subcontractor
//     as you type (name, email or phone); someone new is saved to Subcontractors.
//  2. What: the full scope of work, or only chosen trades (and lines within them).
//  3. A ready email draft to review and edit, then Save to Gmail Drafts or Send.
// Our own prices are never put in the email.
import { useEffect, useMemo, useState } from 'react'
import { X, Loader2, Send, Mail, ChevronDown, ChevronRight, UserCheck, UserPlus, ArrowLeft, ExternalLink } from 'lucide-react'
import { BUSINESS } from '@/lib/business'

export type QuoteLine = { category: string; notes?: string; section?: string }
type Sub = { id: string; name: string; business_name?: string | null; trade?: string | null; email?: string | null; phone?: string | null }

// Trades you can pick on the person; matched to the budget sections below.
const TRADES = ['Plumbing', 'Electrical', 'HVAC', 'Painting', 'Drywall', 'Trim & Finish Carpentry', 'Cabinets', 'Countertops',
  'Flooring & Tile', 'Framing', 'Demo', 'Roofing', 'Concrete', 'Supply / Materials', 'General']
const TRADE_TO_SECTION: Array<[RegExp, string]> = [
  [/plumb/i, 'Plumbing'], [/electric/i, 'Electrical'], [/hvac|air|mechanical/i, 'HVAC'],
  [/paint|drywall/i, 'Drywall & Paint'], [/trim|carpent|finish/i, 'Trim & Finish Carpentry'],
  [/cabinet|counter/i, 'Cabinetry & Countertops'], [/floor|tile/i, 'Flooring & Tile'],
  [/fram|struct/i, 'Framing & Structural'], [/demo/i, 'Demo'], [/fixture|hardware/i, 'Fixtures & Hardware'],
]
const NOT_FOR_SUBS = 'Design & Sourcing'   // our design/PM fee lines: never part of a sub's scope

const QUOTE_TYPES = {
  install: 'supply and install',
  labor: 'labor only (materials supplied by us)',
  supply: 'materials supply only (no installation)',
} as const
type QuoteType = keyof typeof QUOTE_TYPES

const digits = (s?: string | null) => String(s || '').replace(/\D/g, '').slice(-10)
const low = (s?: string | null) => String(s || '').trim().toLowerCase()
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export default function SendForEstimate({ open, onClose, jobTitle, address, city, description, measurements, lines, presetSection }: {
  open: boolean
  onClose: () => void
  jobTitle: string
  address?: string
  city?: string
  description?: string
  measurements?: string
  lines: QuoteLine[]
  presetSection?: string | null
}) {
  const [subs, setSubs] = useState<Sub[]>([])
  const [subId, setSubId] = useState<string | null>(null)
  const [who, setWho] = useState({ name: '', business_name: '', trade: '', phone: '', email: '' })
  const [showMatches, setShowMatches] = useState(false)
  const [mode, setMode] = useState<'full' | 'trades'>('trades')
  const [picked, setPicked] = useState<Set<number>>(new Set())      // indices into lines
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [quoteType, setQuoteType] = useState<QuoteType>('install')
  const [includeOverview, setIncludeOverview] = useState(true)
  const [dueBy, setDueBy] = useState('')
  const [step, setStep] = useState<'form' | 'draft'>('form')
  const [draft, setDraft] = useState({ to: '', subject: '', body: '' })
  const [busy, setBusy] = useState<'' | 'prep' | 'draft' | 'send'>('')
  const [error, setError] = useState('')
  const [done, setDone] = useState<'' | 'draft' | 'sent'>('')
  const [savedNote, setSavedNote] = useState('')

  // sections in budget order, each with its line indices
  const sections = useMemo(() => {
    const m = new Map<string, number[]>()
    lines.forEach((l, i) => { const s = l.section || 'Other'; if (!m.has(s)) m.set(s, []); m.get(s)!.push(i) })
    return Array.from(m.entries()).map(([name, idx]) => ({ name, idx }))
  }, [lines])
  const subSections = sections.filter(s => s.name !== NOT_FOR_SUBS)

  // fresh form each time it opens
  useEffect(() => {
    if (!open) return
    setSubId(null); setWho({ name: '', business_name: '', trade: '', phone: '', email: '' })
    setStep('form'); setError(''); setDone(''); setSavedNote(''); setBusy(''); setDueBy('')
    setQuoteType('install'); setIncludeOverview(true); setExpanded(new Set())
    if (presetSection) { setMode('trades'); pickSections([presetSection]) }
    else { setMode('trades'); setPicked(new Set()) }
    fetch('/api/subcontractors').then(r => r.json()).then(d => setSubs(Array.isArray(d?.subs) ? d.subs : [])).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, presetSection])

  function pickSections(names: string[]) {
    const next = new Set<number>()
    for (const s of sections) if (names.includes(s.name)) s.idx.forEach(i => next.add(i))
    setPicked(next)
    setExpanded(new Set(names))
  }

  function chooseSub(s: Sub) {
    setSubId(s.id)
    setWho({ name: s.name || '', business_name: s.business_name || '', trade: s.trade || '', phone: s.phone || '', email: s.email || '' })
    setShowMatches(false)
    // their trade pre-ticks the matching part of the budget (unless you came from a section's button)
    if (!presetSection && s.trade) { const sec = TRADE_TO_SECTION.find(([re]) => re.test(s.trade!))?.[1]; if (sec && sections.some(x => x.name === sec)) pickSections([sec]) }
  }

  // name search for the dropdown; an exact email/phone hit fills the form by itself
  const matches = useMemo(() => {
    const q = low(who.name)
    if (q.length < 2) return []
    return subs.filter(s => low(s.name).includes(q) || low(s.business_name).includes(q)).slice(0, 6)
  }, [who.name, subs])
  useEffect(() => {
    if (subId) return
    const e = low(who.email), p = digits(who.phone)
    const hit = subs.find(s => (e && low(s.email) === e) || (p.length === 10 && digits(s.phone) === p))
    if (hit) chooseSub(hit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who.email, who.phone, subs])

  const set = (k: keyof typeof who, v: string) => {
    setWho(w => ({ ...w, [k]: v }))
    if (k === 'name' && subId) setSubId(null)   // typing a different name = a different person
    if (k === 'name') setShowMatches(true)
    if (k === 'trade' && !presetSection) { const sec = TRADE_TO_SECTION.find(([re]) => re.test(v))?.[1]; if (sec && sections.some(x => x.name === sec) && mode === 'trades' && picked.size === 0) pickSections([sec]) }
  }

  const chosenIdx = mode === 'full' ? subSections.flatMap(s => s.idx) : Array.from(picked).sort((a, b) => a - b)
  const chosenSections = subSections.filter(s => s.idx.some(i => chosenIdx.includes(i))).map(s => s.name)

  function buildDraft() {
    const first = who.name.trim().split(/\s+/)[0] || 'there'
    const tradesText = mode === 'full' ? 'the full scope of work' : (chosenSections.join(', ') || 'the work below')
    const where = [address, city].filter(Boolean).join(', ')
    const out: string[] = []
    out.push(`Hi ${first},`, '')
    out.push(`${BUSINESS.name} is pricing a project and we'd like your quote for ${tradesText} — ${QUOTE_TYPES[quoteType]}.`, '')
    out.push(`Project: ${jobTitle || 'Untitled project'}`)
    if (where) out.push(`Location: ${where}`)
    if (dueBy) out.push(`Quote needed by: ${new Date(dueBy + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`)
    if (includeOverview && description?.trim()) out.push('', 'Project overview:', description.trim())
    if (includeOverview && measurements?.trim()) out.push('', 'Measurements / notes:', measurements.trim())
    for (const s of subSections) {
      const ids = s.idx.filter(i => chosenIdx.includes(i))
      if (!ids.length) continue
      out.push('', `Scope — ${s.name}:`)
      for (const i of ids) { const l = lines[i]; out.push(`  • ${l.category}${l.notes?.trim() ? ' — ' + l.notes.trim() : ''}`) }
    }
    out.push('', `Please include a breakdown of labor and materials, your earliest start date and how long the work will take. Plans and photos are available — just reply to this email and I'll send them over.`)
    out.push('', 'Thank you,', BUSINESS.owner, BUSINESS.name, BUSINESS.phone)
    const subj = `Quote request: ${jobTitle || 'new project'}${mode === 'trades' && chosenSections.length ? ' — ' + chosenSections.join(', ') : ''}`
    return { to: who.email.trim(), subject: subj, body: out.join('\n') }
  }

  // save a new person to Subcontractors, or fill in what changed on an existing one
  async function saveSub() {
    const body = { name: who.name.trim(), business_name: who.business_name.trim(), trade: who.trade.trim(), phone: who.phone.trim(), email: who.email.trim() }
    if (!subId) {
      const r = await fetch('/api/subcontractors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Could not save the subcontractor')
      setSubId(d.id); setSubs(prev => [...prev, d])
      return `${body.name} was added to Subcontractors.`
    }
    const cur = subs.find(s => s.id === subId)
    const changed: Record<string, string> = {}
    for (const k of Object.keys(body) as Array<keyof typeof body>) if (body[k] !== String((cur as any)?.[k] || '')) changed[k] = body[k]
    if (!Object.keys(changed).length) return ''
    const r = await fetch('/api/subcontractors', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: subId, ...changed }) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(d.error || 'Could not update the subcontractor')
    setSubs(prev => prev.map(s => s.id === subId ? d : s))
    return `${body.name}'s details were updated in Subcontractors.`
  }

  async function toDraft() {
    setError('')
    if (!who.name.trim()) return setError('Enter the tradesman’s name.')
    if (!/^\S+@\S+\.\S+$/.test(who.email.trim())) return setError('Enter a valid email address.')
    if (!chosenIdx.length) return setError(lines.length ? 'Pick at least one trade or line to quote.' : 'This job has no budget lines yet. Add them under Estimate first.')
    setBusy('prep')
    try { setSavedNote(await saveSub()); setDraft(buildDraft()); setStep('draft') }
    catch (e: any) { setError(e?.message || String(e)) }
    finally { setBusy('') }
  }

  async function deliver(kind: 'draft' | 'send') {
    setError('')
    if (!/^\S+@\S+\.\S+$/.test(draft.to.trim())) return setError('Enter a valid email address.')
    if (kind === 'send' && !confirm(`Send this quote request to ${draft.to.trim()} now?`)) return
    setBusy(kind)
    try {
      const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111">${esc(draft.body).replace(/\n/g, '<br>')}</div>`
      const r = await fetch('/api/email' + (kind === 'draft' ? '?action=draft' : ''), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: draft.to.trim(), subject: draft.subject.trim(), html }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || d.error) throw new Error(d.error || `Gmail refused it (${r.status})`)
      setDone(kind === 'draft' ? 'draft' : 'sent')
    } catch (e: any) { setError(e?.message || String(e)) }
    finally { setBusy('') }
  }

  if (!open) return null
  const inp = 'w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-200 focus:border-amber-400'
  const lbl = 'block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1'

  return (
    <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-3" onClick={onClose}>
      <div className="bg-white w-full max-w-2xl max-h-[92vh] rounded-2xl shadow-xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
          <h2 className="font-extrabold text-gray-900 text-base flex items-center gap-2"><Send size={16} style={{ color: BUSINESS.brand }} /> Send for estimate</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1"><X size={18} /></button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-5">
          {step === 'form' && (<>
            {/* ── who ── */}
            <section>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-bold text-gray-800">Tradesman</h3>
                {who.name.trim() && (subId
                  ? <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700"><UserCheck size={13} /> In your subcontractors</span>
                  : <span className="flex items-center gap-1 text-[11px] font-semibold text-amber-700"><UserPlus size={13} /> New — will be saved to Subcontractors</span>)}
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="relative">
                  <label className={lbl}>Name</label>
                  <input className={inp} value={who.name} onChange={e => set('name', e.target.value)} onFocus={() => setShowMatches(true)}
                    onBlur={() => setTimeout(() => setShowMatches(false), 150)} placeholder="Start typing — existing subs show up" autoFocus />
                  {showMatches && !subId && matches.length > 0 && (
                    <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg overflow-hidden">
                      {matches.map(s => (
                        <button key={s.id} type="button" onMouseDown={e => e.preventDefault()} onClick={() => chooseSub(s)}
                          className="w-full text-left px-3 py-2 text-sm hover:bg-amber-50">
                          <span className="font-semibold">{s.name}</span>
                          <span className="text-gray-400 text-xs"> {[s.business_name, s.trade].filter(Boolean).join(' · ')}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div><label className={lbl}>Business (optional)</label><input className={inp} value={who.business_name} onChange={e => set('business_name', e.target.value)} /></div>
                <div>
                  <label className={lbl}>Trade</label>
                  <input className={inp} list="sfe-trades" value={who.trade} onChange={e => set('trade', e.target.value)} placeholder="Plumbing, Electrical…" />
                  <datalist id="sfe-trades">{TRADES.map(t => <option key={t} value={t} />)}</datalist>
                </div>
                <div><label className={lbl}>Phone</label><input className={inp} type="tel" value={who.phone} onChange={e => set('phone', e.target.value)} /></div>
                <div className="sm:col-span-2"><label className={lbl}>Email</label><input className={inp} type="email" value={who.email} onChange={e => set('email', e.target.value)} /></div>
              </div>
            </section>

            {/* ── what ── */}
            <section>
              <h3 className="text-sm font-bold text-gray-800 mb-2">What should they quote?</h3>
              <div className="flex flex-wrap gap-2 mb-3">
                {([['full', 'Full scope of work'], ['trades', 'Specific trades only']] as const).map(([k, t]) => (
                  <button key={k} type="button" onClick={() => setMode(k)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${mode === k ? 'text-white border-transparent' : 'text-gray-600 border-gray-200 hover:bg-gray-50'}`}
                    style={mode === k ? { background: BUSINESS.brand } : {}}>{t}</button>
                ))}
              </div>
              {mode === 'full'
                ? <p className="text-xs text-gray-500">Every trade in the budget ({subSections.map(s => s.name).join(', ') || 'none yet'}). Your design/PM fee and all prices are left out.</p>
                : (
                  <div className="border border-gray-100 rounded-xl divide-y divide-gray-100">
                    {subSections.length === 0 && <p className="text-xs text-gray-400 p-3">No budget lines yet. Add them under Estimate first.</p>}
                    {subSections.map(s => {
                      const n = s.idx.filter(i => picked.has(i)).length
                      const all = n === s.idx.length, isOpen = expanded.has(s.name)
                      return (
                        <div key={s.name}>
                          <div className="flex items-center gap-2 px-3 py-2">
                            <input type="checkbox" checked={all} ref={el => { if (el) el.indeterminate = n > 0 && !all }}
                              onChange={() => setPicked(prev => { const nx = new Set(prev); s.idx.forEach(i => all ? nx.delete(i) : nx.add(i)); return nx })} />
                            <button type="button" onClick={() => setExpanded(prev => { const nx = new Set(prev); isOpen ? nx.delete(s.name) : nx.add(s.name); return nx })}
                              className="flex-1 flex items-center gap-1 text-left text-sm font-semibold text-gray-800">
                              {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {s.name}
                              <span className="text-xs font-normal text-gray-400">{n}/{s.idx.length} lines</span>
                            </button>
                          </div>
                          {isOpen && (
                            <div className="pl-9 pr-3 pb-2 space-y-1">
                              {s.idx.map(i => (
                                <label key={i} className="flex items-start gap-2 text-xs text-gray-600 cursor-pointer">
                                  <input type="checkbox" className="mt-0.5" checked={picked.has(i)}
                                    onChange={() => setPicked(prev => { const nx = new Set(prev); nx.has(i) ? nx.delete(i) : nx.add(i); return nx })} />
                                  <span><span className="font-semibold text-gray-800">{lines[i].category}</span>{lines[i].notes ? ` — ${lines[i].notes}` : ''}</span>
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              <div className="grid sm:grid-cols-2 gap-3 mt-3">
                <div>
                  <label className={lbl}>Quote for</label>
                  <select className={inp} value={quoteType} onChange={e => setQuoteType(e.target.value as QuoteType)}>
                    <option value="install">Supply &amp; install</option>
                    <option value="labor">Labor only</option>
                    <option value="supply">Materials supply only</option>
                  </select>
                </div>
                <div><label className={lbl}>Quote needed by (optional)</label><input className={inp} type="date" value={dueBy} onChange={e => setDueBy(e.target.value)} /></div>
              </div>
              <label className="flex items-center gap-2 text-xs text-gray-600 mt-3 cursor-pointer">
                <input type="checkbox" checked={includeOverview} onChange={e => setIncludeOverview(e.target.checked)} />
                Include the job description and measurements
              </label>
            </section>
          </>)}

          {step === 'draft' && (
            done ? (
              <div className="text-center py-8 space-y-3">
                <p className="text-base font-bold text-gray-900">{done === 'draft' ? 'Saved to your Gmail drafts' : `Sent to ${draft.to}`}</p>
                {savedNote && <p className="text-xs text-emerald-700">{savedNote}</p>}
                {done === 'draft' && (
                  <a href="https://mail.google.com/mail/#drafts" target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sm font-semibold text-blue-600 hover:underline">Open Gmail drafts <ExternalLink size={13} /></a>
                )}
              </div>
            ) : (
              <section className="space-y-3">
                {savedNote && <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2">{savedNote}</p>}
                <p className="text-xs text-gray-500">Review and edit the email. Nothing is sent until you choose.</p>
                <div><label className={lbl}>To</label><input className={inp} value={draft.to} onChange={e => setDraft(d => ({ ...d, to: e.target.value }))} /></div>
                <div><label className={lbl}>Subject</label><input className={inp} value={draft.subject} onChange={e => setDraft(d => ({ ...d, subject: e.target.value }))} /></div>
                <div><label className={lbl}>Message</label>
                  <textarea className={inp + ' font-mono text-[13px] leading-relaxed'} rows={18} value={draft.body} onChange={e => setDraft(d => ({ ...d, body: e.target.value }))} />
                </div>
              </section>
            )
          )}

          {error && <p className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{error}</p>}
        </div>

        <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between gap-2">
          {step === 'form' ? (<>
            <span className="text-[11px] text-gray-400">{chosenIdx.length} line{chosenIdx.length === 1 ? '' : 's'} selected</span>
            <button onClick={toDraft} disabled={!!busy} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold text-white disabled:opacity-60" style={{ background: BUSINESS.brand }}>
              {busy === 'prep' ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />} Create email draft
            </button>
          </>) : done ? (
            <button onClick={onClose} className="ml-auto px-4 py-2 rounded-lg text-sm font-bold text-white" style={{ background: BUSINESS.brand }}>Done</button>
          ) : (<>
            <button onClick={() => { setStep('form'); setError('') }} className="flex items-center gap-1 text-sm font-semibold text-gray-500 hover:text-gray-800"><ArrowLeft size={14} /> Back</button>
            <div className="flex items-center gap-2">
              <button onClick={() => deliver('draft')} disabled={!!busy} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-bold border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-60">
                {busy === 'draft' ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />} Save to Gmail drafts
              </button>
              <button onClick={() => deliver('send')} disabled={!!busy} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold text-white disabled:opacity-60" style={{ background: BUSINESS.brand }}>
                {busy === 'send' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Send
              </button>
            </div>
          </>)}
        </div>
      </div>
    </div>
  )
}
