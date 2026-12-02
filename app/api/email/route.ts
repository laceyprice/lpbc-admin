import { NextRequest, NextResponse } from 'next/server'
import { getGoogleRefreshToken } from '@/lib/google-token'
export const dynamic = 'force-dynamic'
export const maxDuration = 120
import { createServerClient } from '@/lib/supabase'
import { getSettings } from '@/lib/settings'

// Mail servers commonly refuse messages over ~25 MB, and attachments grow by a third when
// encoded, so keep the files themselves to 18 MB. Bigger things go as download links.
const MAX_ATTACH_BYTES = 18 * 1024 * 1024

// Gmail-backed inbox API for Lacey@LaceyNPrice.com
//
//   GET  /api/email                                   → list inbox messages
//   GET  /api/email?folder=sent|drafts|all           → other folders
//   GET  /api/email?id=<msgId>                       → full message body + attachments
//   GET  /api/email?id=<msgId>&attachmentId=<aId>    → download attachment (base64)
//   POST /api/email                                   → send (body: { to, cc, bcc, subject, html, attachments })
//   PATCH /api/email                                  → modify labels (body: { id, markRead?, markUnread?, archive? })
//
// Auth: uses GOOGLE_CLIENT_ID/SECRET + GOOGLE_REFRESH_TOKEN env vars.
// Required Gmail scopes: gmail.readonly, gmail.send, gmail.modify, gmail.compose
// Re-auth via /api/email-scan?action=auth-url after expanding scopes in that route.

async function getGmail() {
  if (!process.env.GOOGLE_CLIENT_ID || !(await getGoogleRefreshToken())) {
    throw new Error('Gmail not configured — missing GOOGLE_CLIENT_ID or GOOGLE_REFRESH_TOKEN')
  }
  const { google } = await import('googleapis')
  const auth = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
  )
  auth.setCredentials({ refresh_token: (await getGoogleRefreshToken()) })
  return google.gmail({ version: 'v1', auth })
}

// Decode RFC 2822 body — recursively walk parts to find text/html or text/plain
function extractBody(payload: any): { html: string; text: string; attachments: any[] } {
  let html = ''
  let text = ''
  const attachments: any[] = []

  function walk(part: any) {
    if (!part) return
    const mime = part.mimeType || ''
    const filename = part.filename || ''
    const body = part.body || {}
    if (filename && body.attachmentId) {
      attachments.push({
        attachmentId: body.attachmentId,
        filename,
        mimeType: mime,
        size: body.size || 0,
      })
    } else if (mime === 'text/html' && body.data) {
      html += Buffer.from(body.data, 'base64').toString('utf-8')
    } else if (mime === 'text/plain' && body.data) {
      text += Buffer.from(body.data, 'base64').toString('utf-8')
    }
    if (part.parts) for (const p of part.parts) walk(p)
  }
  walk(payload)
  return { html, text, attachments }
}

function header(headers: any[], name: string): string {
  const h = (headers || []).find((x: any) => (x.name || '').toLowerCase() === name.toLowerCase())
  return h?.value || ''
}

export async function GET(req: NextRequest) {
  try {
    const gmail = await getGmail()
    const id = req.nextUrl.searchParams.get('id')
    const attachmentId = req.nextUrl.searchParams.get('attachmentId')

    // Single-attachment download
    if (id && attachmentId) {
      const att = await gmail.users.messages.attachments.get({ userId: 'me', messageId: id, id: attachmentId })
      return NextResponse.json({ data: att.data.data || '', size: att.data.size || 0 })
    }

    // Single-message detail
    if (id) {
      const msg = await gmail.users.messages.get({ userId: 'me', id, format: 'full' })
      const headers = msg.data.payload?.headers || []
      const { html, text, attachments } = extractBody(msg.data.payload)
      return NextResponse.json({
        id: msg.data.id,
        threadId: msg.data.threadId,
        from: header(headers, 'From'),
        to: header(headers, 'To'),
        cc: header(headers, 'Cc'),
        subject: header(headers, 'Subject'),
        date: header(headers, 'Date'),
        snippet: msg.data.snippet || '',
        labelIds: msg.data.labelIds || [],
        unread: (msg.data.labelIds || []).includes('UNREAD'),
        html,
        text,
        attachments,
      })
    }

    // Folder listing
    const folder = (req.nextUrl.searchParams.get('folder') || 'inbox').toLowerCase()
    const search = req.nextUrl.searchParams.get('q') || undefined

    // Drafts use a different API — list returns draft IDs alongside message IDs
    if (folder === 'drafts') {
      const list = await gmail.users.drafts.list({ userId: 'me', maxResults: 50, q: search })
      const drafts = list.data.drafts || []
      const messages = await Promise.all(drafts.map(async d => {
        if (!d.message?.id) return null
        const m = await gmail.users.messages.get({
          userId: 'me',
          id: d.message.id,
          format: 'metadata',
          metadataHeaders: ['From', 'To', 'Subject', 'Date'],
        })
        const headers = m.data.payload?.headers || []
        return {
          id: m.data.id,
          draftId: d.id,           // <-- draft ID for update/delete operations
          threadId: m.data.threadId,
          from: header(headers, 'From'),
          to: header(headers, 'To'),
          subject: header(headers, 'Subject'),
          date: header(headers, 'Date'),
          snippet: m.data.snippet || '',
          unread: false,
          hasAttachment: (m.data.labelIds || []).includes('HAS_ATTACHMENT'),
          isDraft: true,
        }
      }))
      const filtered = messages.filter(Boolean) as any[]
      return NextResponse.json({ messages: filtered, total: filtered.length })
    }

    const labelMap: Record<string, string[]> = {
      inbox: ['INBOX'],
      sent: ['SENT'],
      all: [],
    }
    const labelIds = labelMap[folder] ?? ['INBOX']

    const list = await gmail.users.messages.list({
      userId: 'me',
      labelIds: labelIds.length ? labelIds : undefined,
      maxResults: 50,
      q: search,
    })

    const ids = (list.data.messages || []).map(m => m.id!).filter(Boolean)
    // Fetch metadata for each in parallel (subject, from, date, snippet)
    const messages = await Promise.all(ids.map(async msgId => {
      const m = await gmail.users.messages.get({
        userId: 'me',
        id: msgId,
        format: 'metadata',
        metadataHeaders: ['From', 'To', 'Subject', 'Date'],
      })
      const headers = m.data.payload?.headers || []
      return {
        id: m.data.id,
        threadId: m.data.threadId,
        from: header(headers, 'From'),
        to: header(headers, 'To'),
        subject: header(headers, 'Subject'),
        date: header(headers, 'Date'),
        snippet: m.data.snippet || '',
        unread: (m.data.labelIds || []).includes('UNREAD'),
        hasAttachment: (m.data.labelIds || []).includes('HAS_ATTACHMENT'),
      }
    }))

    return NextResponse.json({ messages, total: list.data.resultSizeEstimate || messages.length })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}

// Non-ASCII header text (an em dash in a subject, an accented name) must be RFC 2047 encoded
// or mail clients show it garbled.
const encHeader = (v: string) => /[^\x20-\x7e]/.test(v) ? `=?UTF-8?B?${Buffer.from(v, 'utf-8').toString('base64')}?=` : v
const b64wrap = (s: string) => Buffer.from(s, 'utf-8').toString('base64').replace(/(.{76})/g, '$1\r\n')

// Build an RFC 2822 multipart MIME message with optional attachments
function buildMime(opts: {
  from: string; to: string; cc?: string; bcc?: string; subject: string; html: string;
  attachments?: { name: string; mimeType: string; base64: string }[];
  inReplyTo?: string; references?: string;
}) {
  const boundary = `__b_${Date.now().toString(36)}__`
  const altBoundary = `__alt_${Date.now().toString(36)}__`
  const hasAttachments = (opts.attachments || []).length > 0

  const headers = [
    `From: ${opts.from}`,
    `To: ${opts.to}`,
    opts.cc ? `Cc: ${opts.cc}` : '',
    opts.bcc ? `Bcc: ${opts.bcc}` : '',
    `Subject: ${encHeader(opts.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `MIME-Version: 1.0`,
    opts.inReplyTo ? `In-Reply-To: ${opts.inReplyTo}` : '',
    opts.references ? `References: ${opts.references}` : '',
  ].filter(Boolean)

  // Strip HTML tags for plain-text alternative
  const plainText = opts.html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const altPart = [
    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
    ``,
    `--${altBoundary}`,
    `Content-Type: text/plain; charset=UTF-8`,
    `Content-Transfer-Encoding: base64`,
    ``,
    b64wrap(plainText),
    ``,
    `--${altBoundary}`,
    `Content-Type: text/html; charset=UTF-8`,
    `Content-Transfer-Encoding: base64`,
    ``,
    b64wrap(opts.html),
    ``,
    `--${altBoundary}--`,
  ].join('\r\n')

  let body: string
  if (hasAttachments) {
    headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`)
    const parts = [
      `--${boundary}`,
      altPart,
      ``,
    ]
    for (const att of opts.attachments!) {
      parts.push(`--${boundary}`)
      const fname = encHeader(String(att.name).replace(/["\r\n]/g, ''))
      parts.push(`Content-Type: ${att.mimeType}; name="${fname}"`)
      parts.push(`Content-Disposition: attachment; filename="${fname}"`)
      parts.push(`Content-Transfer-Encoding: base64`)
      parts.push(``)
      // Wrap base64 at 76 chars per RFC
      parts.push(att.base64.replace(/(.{76})/g, '$1\r\n'))
      parts.push(``)
    }
    parts.push(`--${boundary}--`)
    body = parts.join('\r\n')
  } else {
    headers.push(`Content-Type: multipart/alternative; boundary="${altBoundary}"`)
    body = altPart.split('\r\n').slice(2).join('\r\n')   // drop the leading Content-Type since we put it in headers
  }

  return [...headers, '', body].join('\r\n')
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const action = req.nextUrl.searchParams.get('action')
    const { to, cc, bcc, subject, html, inReplyTo, threadId, draftId } = body
    const attachments: { name: string; mimeType: string; base64: string }[] = Array.isArray(body.attachments) ? [...body.attachments] : []

    // Files kept with a job (photos, documents, design images) are attached straight from
    // storage, so big photos never pass through the browser: storageFiles = [{ path, name, type? }]
    if (Array.isArray(body.storageFiles) && body.storageFiles.length) {
      const supabase = createServerClient()
      let total = attachments.reduce((n, a) => n + Math.floor(String(a.base64 || '').length * 0.75), 0)
      for (const sf of body.storageFiles.slice(0, 60)) {
        const path = String(sf?.path || '')
        if (!path || path.includes('..')) continue
        const { data, error } = await supabase.storage.from('job-planning').download(path)
        if (error || !data) return NextResponse.json({ error: `Could not read "${sf?.name || path}" from storage: ${error?.message || 'missing'}` }, { status: 400 })
        const buf = Buffer.from(await data.arrayBuffer())
        total += buf.length
        if (total > MAX_ATTACH_BYTES) return NextResponse.json({ error: `The attachments add up to more than ${Math.round(MAX_ATTACH_BYTES / 1048576)} MB, Gmail's limit. Untick some, or send them as links.` }, { status: 413 })
        attachments.push({ name: String(sf?.name || path.split('/').pop()), mimeType: String(sf?.type || data.type || 'application/octet-stream'), base64: buf.toString('base64') })
      }
    }

    // Job files too big to attach (videos, large sets) go in as download links valid for 30 days:
    // storageLinks = [{ path, name }]
    let fullHtml = String(html || '')
    if (Array.isArray(body.storageLinks) && body.storageLinks.length) {
      const supabase = createServerClient()
      const rows: string[] = []
      for (const sl of body.storageLinks.slice(0, 60)) {
        const path = String(sl?.path || '')
        if (!path || path.includes('..')) continue
        const { data } = await supabase.storage.from('job-planning').createSignedUrl(path, 60 * 60 * 24 * 30, { download: String(sl?.name || true) })
        if (data?.signedUrl) rows.push(`<li><a href="${data.signedUrl}">${String(sl?.name || path.split('/').pop()).replace(/[<>&"]/g, '')}</a></li>`)
      }
      if (rows.length) fullHtml += `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111;margin-top:16px"><strong>Files to download</strong> (links work for 30 days):<ul>${rows.join('')}</ul></div>`
    }

    // signature goes last, below any "Files to download" links
    if (typeof body.signatureHtml === 'string' && body.signatureHtml.length < 250_000) fullHtml += body.signatureHtml

    const gmail = await getGmail()
    // "Send from" in Business Settings (must be one of Gmail's "send mail as" addresses)
    const chosenFrom = (await getSettings().catch(() => null))?.email_from || ''
    const fromEmail = chosenFrom || process.env.RESEND_FROM_EMAIL || 'Lacey@LaceyNPrice.com'
    const from = `L. Price Building Company <${fromEmail}>`

    const mime = buildMime({
      from, to: to || '', cc, bcc, subject: subject || '(no subject)',
      html: fullHtml,
      attachments,
      inReplyTo,
      references: inReplyTo,
    })

    // Over ~5 MB Gmail needs the message uploaded as a file instead of inline (allows up to 35 MB)
    const big = Buffer.byteLength(mime, 'utf-8') > 4_500_000
    const media = { mimeType: 'message/rfc822', body: mime }
    const encoded = Buffer.from(mime, 'utf-8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')

    // Save as draft (or update existing draft)
    if (action === 'draft') {
      if (draftId) {
        const updated = await gmail.users.drafts.update({
          userId: 'me',
          id: draftId,
          requestBody: { message: { raw: encoded, threadId: threadId || undefined } },
        })
        return NextResponse.json({ draftId: updated.data.id, messageId: updated.data.message?.id, ok: true })
      } else {
        const created = big
          ? await gmail.users.drafts.create({ userId: 'me', requestBody: { message: { threadId: threadId || undefined } }, media })
          : await gmail.users.drafts.create({
              userId: 'me',
              requestBody: { message: { raw: encoded, threadId: threadId || undefined } },
            })
        return NextResponse.json({ draftId: created.data.id, messageId: created.data.message?.id, ok: true })
      }
    }

    // Send (with required fields)
    if (!to || !subject) return NextResponse.json({ error: 'to and subject required' }, { status: 400 })

    // If sending an existing draft, use drafts.send so it disappears from Drafts
    if (draftId) {
      const sent = await gmail.users.drafts.send({
        userId: 'me',
        requestBody: { id: draftId, message: { raw: encoded, threadId: threadId || undefined } },
      })
      return NextResponse.json({ id: sent.data.id, threadId: sent.data.threadId, ok: true })
    }

    const sent = big
      ? await gmail.users.messages.send({ userId: 'me', requestBody: { threadId: threadId || undefined }, media })
      : await gmail.users.messages.send({
          userId: 'me',
          requestBody: { raw: encoded, threadId: threadId || undefined },
        })
    return NextResponse.json({ id: sent.data.id, threadId: sent.data.threadId, ok: true })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json()
    const { id, markRead, markUnread, archive, trash } = body
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
    const gmail = await getGmail()
    if (trash) {
      // Move to trash — recoverable for 30 days, then auto-purged
      await gmail.users.messages.trash({ userId: 'me', id })
      return NextResponse.json({ ok: true, trashed: true })
    }
    const addLabelIds: string[] = []
    const removeLabelIds: string[] = []
    if (markRead) removeLabelIds.push('UNREAD')
    if (markUnread) addLabelIds.push('UNREAD')
    if (archive) removeLabelIds.push('INBOX')
    await gmail.users.messages.modify({ userId: 'me', id, requestBody: { addLabelIds, removeLabelIds } })
    return NextResponse.json({ ok: true })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}

// DELETE /api/email?draftId=...   → permanently delete a draft
// DELETE /api/email?id=...         → permanently delete a message (skips trash)
export async function DELETE(req: NextRequest) {
  try {
    const draftId = req.nextUrl.searchParams.get('draftId')
    const id = req.nextUrl.searchParams.get('id')
    const gmail = await getGmail()
    if (draftId) {
      await gmail.users.drafts.delete({ userId: 'me', id: draftId })
      return NextResponse.json({ ok: true, deleted: 'draft' })
    }
    if (id) {
      await gmail.users.messages.delete({ userId: 'me', id })
      return NextResponse.json({ ok: true, deleted: 'message' })
    }
    return NextResponse.json({ error: 'id or draftId required' }, { status: 400 })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}
