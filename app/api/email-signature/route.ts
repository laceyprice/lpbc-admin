import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
export const dynamic = 'force-dynamic'
import { requireAdmin } from '@/lib/admin-auth'
import { getSettings, setSettings } from '@/lib/settings'
import { createServerClient } from '@/lib/supabase'
import { MAX_SIGNATURE_CHARS } from '@/lib/email-signature'
import { getGoogleRefreshToken } from '@/lib/google-token'

// The email signature added to emails the app writes (Email page, Send for estimate).
// GET                         → { html }   (any staff — the middleware gate already requires staff)
// POST { html }               → save        (admin only)
// POST ?action=image  (form)  → { url }     upload a logo/photo for the signature (admin only)
export async function GET(req: NextRequest) {
  // ?action=gmail → the signatures saved in Gmail for each "send mail as" address (admin only)
  if (req.nextUrl.searchParams.get('action') === 'gmail') {
    const denied = await requireAdmin(req); if (denied) return denied
    try {
      const refresh = await getGoogleRefreshToken()
      if (!process.env.GOOGLE_CLIENT_ID || !refresh) throw new Error('Google is not connected (Settings → Google Connection)')
      const { google } = await import('googleapis')
      const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET)
      auth.setCredentials({ refresh_token: refresh })
      const { data } = await google.gmail({ version: 'v1', auth }).users.settings.sendAs.list({ userId: 'me' })
      const list = (data.sendAs || []).filter(a => a.isPrimary || a.verificationStatus === 'accepted')
        .map(a => ({ email: a.sendAsEmail, name: a.displayName || '', signature: a.signature || '', primary: !!a.isPrimary }))
      return NextResponse.json({ list })
    } catch (e: any) { return NextResponse.json({ error: e?.message || 'Could not read Gmail' }, { status: 500 }) }
  }
  const s = await getSettings()
  return NextResponse.json({ html: s.email_signature || '', link: s.email_signature_link || '', from: s.email_from || process.env.RESEND_FROM_EMAIL || '' })
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req); if (denied) return denied

  // Pictures in a signature imported from Gmail live on Google's servers and only load inside
  // Gmail, so copy each one into our storage and point the signature at the copy.
  if (req.nextUrl.searchParams.get('action') === 'rehost') {
    const body = await req.json().catch(() => ({}))
    let html = String(body?.html ?? '')
    if (html.length > MAX_SIGNATURE_CHARS) return NextResponse.json({ error: 'Signature too large' }, { status: 400 })
    const supabase = createServerClient()
    const srcs = Array.from(new Set(Array.from(html.matchAll(/<img\b[^>]*?\ssrc="(https:\/\/[^"]+)"/gi)).map(m => m[1].replace(/&amp;/g, '&'))))
    const failed: string[] = []
    for (const src of srcs.slice(0, 10)) {
      let host = ''; try { host = new URL(src).hostname } catch { continue }
      if (!/(^|\.)googleusercontent\.com$|(^|\.)ggpht\.com$|(^|\.)google\.com$/i.test(host)) continue
      try {
        const r = await fetch(src, { redirect: 'follow' })
        const type = (r.headers.get('content-type') || '').split(';')[0]
        if (!r.ok || !/^image\//.test(type)) throw new Error(`HTTP ${r.status}`)
        const buf = Buffer.from(await r.arrayBuffer())
        if (buf.length > 5 * 1024 * 1024) throw new Error('too large')
        const hash = crypto.createHash('sha1').update(src).digest('hex').slice(0, 16)
        const path = `email-signature/gmail-${hash}.${(type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`
        const up = await supabase.storage.from('job-planning').upload(path, buf, { contentType: type, upsert: true })
        if (up.error) throw new Error(up.error.message)
        const { data } = await supabase.storage.from('job-planning').createSignedUrl(path, 60 * 60 * 24 * 3650)
        if (!data?.signedUrl) throw new Error('no link')
        html = html.split(src).join(data.signedUrl).split(src.replace(/&/g, '&amp;')).join(data.signedUrl)
      } catch { failed.push(src) }
    }
    html = html.replace(/\sdata-(aii|os)="[^"]*"/gi, '')
    return NextResponse.json({ html, failed: failed.length })
  }

  if (req.nextUrl.searchParams.get('action') === 'image') {
    const fd = await req.formData().catch(() => null)
    const file = fd?.get('file')
    if (!file || typeof file === 'string') return NextResponse.json({ error: 'No image' }, { status: 400 })
    if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) return NextResponse.json({ error: 'Use a PNG, JPG, GIF or WEBP image' }, { status: 400 })
    if (file.size > 2 * 1024 * 1024) return NextResponse.json({ error: 'Image must be under 2 MB' }, { status: 400 })
    const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')
    const path = `email-signature/${Date.now()}.${ext}`
    const supabase = createServerClient()
    const { error } = await supabase.storage.from('job-planning').upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    // Email clients must be able to load it without a login, so it gets a long-lived link (10 years).
    const { data, error: e2 } = await supabase.storage.from('job-planning').createSignedUrl(path, 60 * 60 * 24 * 3650)
    if (e2 || !data?.signedUrl) return NextResponse.json({ error: e2?.message || 'Could not create the image link' }, { status: 500 })
    return NextResponse.json({ url: data.signedUrl })
  }

  const body = await req.json().catch(() => ({}))
  let html = String(body?.html ?? '').trim()
  if (html.length > MAX_SIGNATURE_CHARS) return NextResponse.json({ error: 'The signature is too large. Use the image button for logos instead of pasting them.' }, { status: 400 })
  // signatures are plain formatting — strip anything that could run code
  html = html.replace(/<\s*(script|style|iframe|object|embed)[\s\S]*?<\s*\/\s*\1\s*>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/javascript:/gi, '')
  const link = String(body?.link ?? '').trim()
  if (link && !/^https?:\/\/[^\s"'<>]+$/i.test(link)) return NextResponse.json({ error: 'The picture link must be a web address starting with https://' }, { status: 400 })
  const from = String(body?.from ?? '').trim().toLowerCase()
  if (from && !/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(from)) return NextResponse.json({ error: 'Pick a send-from address' }, { status: 400 })
  try { await setSettings({ email_signature: html, email_signature_link: link, ...('from' in (body || {}) ? { email_from: from } : {}) }) } catch (e: any) { return NextResponse.json({ error: e.message }, { status: 500 }) }
  return NextResponse.json({ html, link, from })
}
