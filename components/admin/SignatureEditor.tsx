'use client'
import { useEffect, useRef, useState } from 'react'
import { Bold, Italic, Link as LinkIcon, Image as ImageIcon, Download, Loader2, RotateCcw } from 'lucide-react'
import { DEFAULT_SIGNATURE, linkSignatureImages } from '@/lib/email-signature'
import { BUSINESS } from '@/lib/business'

// Edits the email signature saved on the server (used by the Email page and Send for estimate).
// Used in Business Settings and in the Email page's "Signature" window.
export default function SignatureEditor({ onSaved }: { onSaved?: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [link, setLink] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(''), [msg, setMsg] = useState(''), [err, setErr] = useState('')
  type Acct = { email: string; name: string; signature: string; primary: boolean }
  const [gmail, setGmail] = useState<Acct[] | null>(null)          // shown as the "import from" picker
  const [accounts, setAccounts] = useState<Acct[]>([])               // Gmail "send mail as" addresses
  const [from, setFrom] = useState('')

  useEffect(() => {
    fetch('/api/email-signature', { cache: 'no-store' }).then(r => r.json()).then(d => {
      if (ref.current) ref.current.innerHTML = (d?.html || '').trim() || DEFAULT_SIGNATURE
      setLink(d?.link || ''); setFrom((d?.from || '').toLowerCase()); setLoaded(true)
    }).catch(() => { if (ref.current) ref.current.innerHTML = DEFAULT_SIGNATURE; setLoaded(true) })
    fetch('/api/email-signature?action=gmail', { cache: 'no-store' }).then(r => r.json()).then(d => setAccounts(Array.isArray(d?.list) ? d.list : [])).catch(() => {})
  }, [])

  const cmd = (c: string, v?: string) => { ref.current?.focus(); document.execCommand(c, false, v); setMsg('') }
  const setHtml = (h: string) => { if (ref.current) ref.current.innerHTML = h; setMsg('') }

  async function addImage() {
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/png,image/jpeg,image/gif,image/webp'
    input.onchange = async () => {
      const f = input.files?.[0]; if (!f) return
      setErr(''); setBusy('image')
      try {
        const fd = new FormData(); fd.append('file', f)
        const r = await fetch('/api/email-signature?action=image', { method: 'POST', body: fd }); const d = await r.json()
        if (!r.ok) throw new Error(d.error || 'Upload failed')
        cmd('insertHTML', `<img src="${d.url}" alt="${BUSINESS.name}" width="420" style="max-width:420px;height:auto" />`)
      } catch (e: any) { setErr(e.message) }
      setBusy('')
    }
    input.click()
  }

  async function fromGmail() {
    setErr(''); setBusy('gmail')
    try {
      const r = await fetch('/api/email-signature?action=gmail', { cache: 'no-store' }); const d = await r.json(); if (!r.ok) throw new Error(d.error)
      const withSig = (d.list || []).filter((a: Acct) => a.signature)
      setAccounts(d.list || [])
      // only one address has a signature → use it straight away
      if (withSig.length === 1) await applyGmailSignature(withSig[0].signature)
      else if (withSig.length) setGmail(withSig)
      else setErr('No signatures are saved in Gmail.')
    }
    catch (e: any) { setErr(e.message || 'Could not read Gmail') }
    setBusy('')
  }

  // copy the Gmail signature's pictures into our storage (Google's copies only load inside Gmail)
  async function applyGmailSignature(sig: string) {
    setGmail(null); setErr(''); setBusy('gmail')
    try {
      const r = await fetch('/api/email-signature?action=rehost', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ html: sig }) })
      const d = await r.json(); if (!r.ok) throw new Error(d.error)
      setHtml(d.html)
      setMsg(d.failed ? '' : 'Imported. Check it, then Save signature.')
      if (d.failed) setErr(`${d.failed} picture(s) couldn’t be copied from Gmail. Use the picture button to add them.`)
    } catch (e: any) { setHtml(sig); setErr(e.message || 'Could not copy the pictures') }
    setBusy('')
  }

  async function save() {
    setErr(''); setMsg(''); setBusy('save')
    try {
      const url = link.trim()
      const html = linkSignatureImages(ref.current?.innerHTML || '', url)
      const r = await fetch('/api/email-signature', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ html, link: url, from }) })
      const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Could not save')
      setHtml(d.html || DEFAULT_SIGNATURE); setMsg('Saved ✓'); onSaved?.(d.html || DEFAULT_SIGNATURE)
    } catch (e: any) { setErr(e.message) }
    setBusy('')
  }

  const tb = 'p-1.5 rounded hover:bg-gray-200 text-gray-700 disabled:opacity-50'
  const fromChoices = accounts.some(a => a.email.toLowerCase() === from) || !from ? accounts : [{ email: from, name: '', signature: '', primary: false }, ...accounts]
  return (
    <div className="space-y-3">
      <div>
        <label className="block text-xs font-semibold text-gray-600 mb-1">Send app emails from</label>
        <select value={from} onChange={e => { setFrom(e.target.value); setMsg('') }}
          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white focus:outline-none focus:border-amber-400">
          {!from && <option value="">Choose an address</option>}
          {fromChoices.map(a => <option key={a.email} value={a.email.toLowerCase()}>{a.email}{a.name ? ` (${a.name})` : ''}</option>)}
        </select>
        <p className="text-xs text-gray-400 mt-1">Your Gmail “send mail as” addresses. Replies come back to the same inbox. Used by the Email page and Send for estimate; invoices and reminders still send from the address set in the server settings.</p>
      </div>
      <div className="border border-gray-200 rounded-xl bg-white">
        <div className="flex flex-wrap items-center gap-1 px-2 py-1.5 border-b border-gray-100 bg-gray-50 rounded-t-xl">
          <button type="button" title="Bold" onClick={() => cmd('bold')} className={tb}><Bold size={14} /></button>
          <button type="button" title="Italic" onClick={() => cmd('italic')} className={tb}><Italic size={14} /></button>
          <button type="button" title="Link the selected text" onClick={() => { const u = prompt('Link address (https://…):'); if (u) cmd('createLink', u) }} className={tb}><LinkIcon size={14} /></button>
          <button type="button" title="Add a picture or logo" onClick={addImage} disabled={!!busy} className={tb}>{busy === 'image' ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />}</button>
          <span className="flex-1" />
          <button type="button" onClick={fromGmail} disabled={!!busy} className="flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold text-gray-700 hover:bg-gray-200 disabled:opacity-50">
            {busy === 'gmail' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} Import from Gmail</button>
          <button type="button" onClick={() => setHtml(DEFAULT_SIGNATURE)} className="flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold text-gray-500 hover:bg-gray-200"><RotateCcw size={12} /> Default</button>
        </div>
        {gmail && gmail.length > 0 && (
          <div className="px-3 py-2 border-b border-gray-100 bg-amber-50 text-xs space-y-1">
            <div className="font-semibold text-gray-700">Use the Gmail signature from:</div>
            <div className="flex flex-wrap gap-2">{gmail.map(g => (
              <button key={g.email} type="button" onClick={() => applyGmailSignature(g.signature)} className="px-2 py-1 rounded-lg border border-amber-200 bg-white hover:bg-amber-100 font-semibold text-gray-800">{g.email}</button>
            ))}<button type="button" onClick={() => setGmail(null)} className="px-2 py-1 text-gray-500">Cancel</button></div>
          </div>
        )}
        <div ref={ref} contentEditable suppressContentEditableWarning onInput={() => setMsg('')}
          className="px-4 py-3 text-sm focus:outline-none min-h-[160px] [&_img]:max-w-full [&_img]:h-auto"
          style={{ lineHeight: 1.5, fontFamily: 'Arial, Helvetica, sans-serif' }} />
        {!loaded && <div className="px-4 pb-3"><Loader2 size={14} className="animate-spin text-gray-300" /></div>}
      </div>
      <div>
        <label className="block text-xs font-semibold text-gray-600 mb-1">Picture links to (optional)</label>
        <input type="url" value={link} onChange={e => { setLink(e.target.value); setMsg('') }} placeholder="https://www.laceynprice.com"
          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-amber-400" />
        <p className="text-xs text-gray-400 mt-1">When someone clicks the picture in your signature, it opens this website.</p>
      </div>
      {err && <div className="text-sm text-red-600">{err}</div>}
      <div className="flex items-center gap-3">
        <button type="button" onClick={save} disabled={!!busy || !loaded} className="px-4 py-2 rounded-xl text-white text-sm font-bold disabled:opacity-60" style={{ background: BUSINESS.brand }}>
          {busy === 'save' ? 'Saving…' : 'Save signature'}</button>
        {msg && <span className="text-sm text-green-600 font-semibold">{msg}</span>}
      </div>
    </div>
  )
}
