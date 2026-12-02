import { BUSINESS } from '@/lib/business'

// The email signature is edited in Business Settings (and from the Email page) and stored on the
// server as HTML under the setting "email_signature", so it's the same on every computer and phone.
// Blank = this default.
export const DEFAULT_SIGNATURE =
  `<strong>Lacey Price</strong><br>Res. Building Contractor<br><strong>${BUSINESS.name}</strong><br>LIC# RR282812182<br>` +
  `<a href="tel:${BUSINESS.phone.replace(/\D/g, '')}">${BUSINESS.phone}</a><br>` +
  `<a href="mailto:${BUSINESS.email}">${BUSINESS.email}</a>`

export const MAX_SIGNATURE_CHARS = 200_000

// Wraps the signature for the bottom of an email (a dash line, then the signature).
export function signatureBlock(html: string) {
  const sig = (html || '').trim() || DEFAULT_SIGNATURE
  return `<div style="margin-top:16px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111">—<br>${sig}</div>`
}

// Browser helper: make every picture in the signature open `url` when clicked
// (replaces an existing link around a picture; blank url removes picture links).
export function linkSignatureImages(html: string, url: string): string {
  if (typeof window === 'undefined') return html
  const doc = new DOMParser().parseFromString(`<div id="sig">${html}</div>`, 'text/html')
  const root = doc.getElementById('sig')!
  root.querySelectorAll('img').forEach(img => {
    const a = img.closest('a')
    if (url) {
      if (a) { a.setAttribute('href', url); a.setAttribute('target', '_blank') }
      else { const w = doc.createElement('a'); w.setAttribute('href', url); w.setAttribute('target', '_blank'); img.replaceWith(w); w.appendChild(img) }
      img.setAttribute('border', '0')
    } else if (a && a.querySelectorAll('*').length === 1) {
      a.replaceWith(img)
    }
  })
  return root.innerHTML
}

// Browser helper: the saved signature (or the default). Never throws.
export async function loadSignature(): Promise<string> {
  try {
    const r = await fetch('/api/email-signature', { cache: 'no-store' })
    const d = await r.json()
    return (r.ok && typeof d?.html === 'string' && d.html.trim()) ? d.html : DEFAULT_SIGNATURE
  } catch { return DEFAULT_SIGNATURE }
}
