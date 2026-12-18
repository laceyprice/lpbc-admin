'use client'
// "Send to customer" for a project's estimate: a link that opens without a login
// (the customer can save it as a PDF from there), copied or emailed.
import { useEffect, useState } from 'react'
import { Link2, Copy, Check, ExternalLink, Mail, Loader2, X, RefreshCw, Ban } from 'lucide-react'
import { loadSignature, signatureBlock } from '@/lib/email-signature'
import { BUSINESS } from '@/lib/business'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export default function EstimateShare({ planId, title, token, onToken, customerEmails, beforeShare }: {
  planId: string
  title: string
  token: string | null
  onToken: (t: string | null) => void
  customerEmails: string[]
  beforeShare?: () => Promise<void>   // save unsaved edits first, so the customer sees the latest numbers
}) {
  const [busy, setBusy] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const [emailOpen, setEmailOpen] = useState(false)
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [signature, setSignature] = useState('')
  const [sent, setSent] = useState('')
  const url = token ? `${window.location.origin}/estimate/${token}` : ''

  useEffect(() => { if (emailOpen) loadSignature().then(setSignature) }, [emailOpen])

  async function linkAction(opts: { reset?: boolean; off?: boolean } = {}): Promise<string | null> {
    setError('')
    if (beforeShare) await beforeShare()
    const r = await fetch('/api/job-plans?action=share-link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: planId, ...opts }) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok || d.error) { setError(d.error || `Couldn't make the link (${r.status})`); return null }
    onToken(d.token)
    return d.token ? `${window.location.origin}/estimate/${d.token}` : null
  }

  async function run(name: string, fn: () => Promise<void>) {
    setBusy(name)
    try { await fn() } catch (e: any) { setError(e?.message || String(e)) } finally { setBusy('') }
  }

  const copy = () => run('copy', async () => {
    const u = await linkAction(); if (!u) return
    await navigator.clipboard.writeText(u)
    setCopied(true); setTimeout(() => setCopied(false), 2500)
  })
  const open = () => run('open', async () => { const u = await linkAction(); if (u) window.open(u, '_blank', 'noopener') })
  const startEmail = () => run('email', async () => {
    const u = await linkAction(); if (!u) return
    setTo(customerEmails.join(', '))
    setSubject(`Your estimate: ${title}`)
    setBody(`Hi,\n\nHere is the estimate for ${title}. You can view it, and save or print it as a PDF, here:\n\n${u}\n\nNo login is needed. Let me know if you have any questions.\n\nThank you,`)
    setSent(''); setEmailOpen(true)
  })
  const reset = () => { if (confirm('Make a new link? The link you already sent will stop working.')) run('reset', async () => { await linkAction({ reset: true }) }) }
  const off = () => { if (confirm('Turn off the customer link? Anyone you sent it to will no longer be able to open the estimate.')) run('off', async () => { await linkAction({ off: true }) }) }

  async function send() {
    const list = to.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean)
    if (!list.length || list.some(e => !/^\S+@\S+\.\S+$/.test(e))) return setError('Enter a valid email address.')
    if (!confirm(`Email the estimate to ${list.join(', ')} now?`)) return
    await run('send', async () => {
      const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111">${esc(body).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, '<br>')}</div>`
      const r = await fetch('/api/email', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: list.join(', '), subject: subject.trim(), html, signatureHtml: signatureBlock(signature) }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || d.error) throw new Error(d.error || `The email didn't go out (${r.status})`)
      setSent(list.join(', '))
    })
  }

  const btn = 'flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 disabled:opacity-60'
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold text-gray-500 uppercase tracking-wider mr-1">Send to customer</span>
        <button onClick={startEmail} disabled={!!busy} className="flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl text-white disabled:opacity-60" style={{ background: BUSINESS.brand }}>
          {busy === 'email' ? <Loader2 size={13} className="animate-spin" /> : <Mail size={13} />} Email estimate link
        </button>
        <button onClick={copy} disabled={!!busy} className={btn}>
          {busy === 'copy' ? <Loader2 size={13} className="animate-spin" /> : copied ? <Check size={13} className="text-green-600" /> : <Copy size={13} />} {copied ? 'Link copied' : 'Copy link'}
        </button>
        <button onClick={open} disabled={!!busy} className={btn} title="Opens the customer's page. Use its Download PDF button to save a PDF.">
          {busy === 'open' ? <Loader2 size={13} className="animate-spin" /> : <ExternalLink size={13} />} View / PDF
        </button>
        {token && <>
          <button onClick={reset} disabled={!!busy} className={btn} title="New link; the old one stops working"><RefreshCw size={13} /> New link</button>
          <button onClick={off} disabled={!!busy} className={btn}><Ban size={13} /> Turn off</button>
        </>}
      </div>
      <p className="text-[11px] text-gray-400 mt-1.5 flex items-center gap-1">
        <Link2 size={11} /> {token ? <>Link is on: <span className="font-mono truncate">{url}</span></> : 'No link yet. One is made the first time you copy, view or email it.'}
        {' '}Shows the budget, fee, total, process and assumptions. Lines with a Quoted amount show that amount in blue; the rest show the budget in black.
      </p>
      {error && <p className="text-xs text-red-600 mt-1.5">{error}</p>}

      {emailOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setEmailOpen(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-5 space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-gray-900">Email the estimate</h3>
              <button onClick={() => setEmailOpen(false)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            {sent ? (
              <div className="text-sm text-green-700 bg-green-50 border border-green-100 rounded-xl px-4 py-3">Sent to {sent}.</div>
            ) : <>
              <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider">To
                <input value={to} onChange={e => setTo(e.target.value)} placeholder="customer@example.com" className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-200 text-sm font-normal normal-case tracking-normal" />
              </label>
              <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider">Subject
                <input value={subject} onChange={e => setSubject(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-200 text-sm font-normal normal-case tracking-normal" />
              </label>
              <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider">Message
                <textarea value={body} onChange={e => setBody(e.target.value)} rows={9} className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-200 text-sm font-normal normal-case tracking-normal" />
              </label>
              {signature && <div className="text-xs text-gray-400">Your email signature is added below the message.</div>}
              {error && <p className="text-xs text-red-600">{error}</p>}
              <div className="flex justify-end gap-2">
                <button onClick={() => setEmailOpen(false)} className="text-sm px-4 py-2 rounded-xl border border-gray-200">Cancel</button>
                <button onClick={send} disabled={!!busy} className="flex items-center gap-1.5 text-sm font-bold px-4 py-2 rounded-xl text-white disabled:opacity-60" style={{ background: BUSINESS.brand }}>
                  {busy === 'send' ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />} Send
                </button>
              </div>
            </>}
          </div>
        </div>
      )}
    </div>
  )
}
