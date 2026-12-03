import { getGoogleRefreshToken } from '@/lib/google-token'

// Send one email from the connected Google account (it lands in Gmail's Sent folder, and replies come
// back to the same inbox). Falls back to Resend if Google isn't connected or Gmail refuses.
// from: an address the Gmail account may send as (blank = the account's own address).

const encHeader = (s: string) => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`
const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()
const b64wrap = (s: string) => Buffer.from(s, 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n')

export type Attachment = { name: string; mime: string; data: Buffer }

export async function sendEmail(opts: { fromName: string; from?: string; to: string[]; cc?: string[]; replyTo?: string; subject: string; text: string; html: string; attachments?: Attachment[] }): Promise<{ via: 'gmail' | 'resend' }> {
  const atts = opts.attachments || []
  const to = opts.to.map(clean).filter(Boolean), cc = (opts.cc || []).map(clean).filter(Boolean)
  if (!to.length) throw new Error('No recipient')
  let gmailError = ''
  try {
    const refresh = await getGoogleRefreshToken()
    if (!process.env.GOOGLE_CLIENT_ID || !refresh) throw new Error('Google is not connected')
    const { google } = await import('googleapis')
    const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET)
    auth.setCredentials({ refresh_token: refresh })
    const gmail = google.gmail({ version: 'v1', auth })
    const fromAddr = opts.from || (await gmail.users.getProfile({ userId: 'me' })).data.emailAddress || ''
    const alt = 'a_' + Math.random().toString(36).slice(2), mixed = 'm_' + Math.random().toString(36).slice(2)
    const body = [
      `--${alt}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', b64wrap(opts.text),
      `--${alt}`, 'Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', b64wrap(opts.html),
      `--${alt}--`,
    ]
    const headers = [
      `From: ${encHeader(clean(opts.fromName))} <${fromAddr}>`,
      `To: ${to.join(', ')}`,
      ...(cc.length ? [`Cc: ${cc.join(', ')}`] : []),
      ...(opts.replyTo ? [`Reply-To: ${clean(opts.replyTo)}`] : []),
      `Subject: ${encHeader(clean(opts.subject))}`,
      'MIME-Version: 1.0',
    ]
    const mime = (atts.length ? [
      ...headers, `Content-Type: multipart/mixed; boundary="${mixed}"`, '',
      `--${mixed}`, `Content-Type: multipart/alternative; boundary="${alt}"`, '', ...body,
      ...atts.flatMap(a => {
        const fn = encHeader(clean(a.name)).replace(/"/g, '')
        return [`--${mixed}`, `Content-Type: ${a.mime || 'application/octet-stream'}; name="${fn}"`, `Content-Disposition: attachment; filename="${fn}"`, 'Content-Transfer-Encoding: base64', '', a.data.toString('base64').replace(/.{76}/g, '$&\r\n')]
      }),
      `--${mixed}--`, '',
    ] : [...headers, `Content-Type: multipart/alternative; boundary="${alt}"`, '', ...body, '']).join('\r\n')
    // big messages must go through the upload endpoint
    if (mime.length > 4.5 * 1024 * 1024) await gmail.users.messages.send({ userId: 'me', requestBody: {}, media: { mimeType: 'message/rfc822', body: mime } } as any)
    else await gmail.users.messages.send({ userId: 'me', requestBody: { raw: Buffer.from(mime).toString('base64url') } })
    return { via: 'gmail' }
  } catch (e: any) { gmailError = e?.message || String(e) }

  if (!process.env.RESEND_API_KEY) throw new Error(`Email could not be sent: ${gmailError}`)
  const { Resend } = await import('resend')
  const raw = process.env.RESEND_FROM_EMAIL || ''
  const fromAddr = (raw.match(/<([^>]+)>/)?.[1] || raw).trim()
  const r = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: `${clean(opts.fromName)} <${fromAddr}>`, to, cc: cc.length ? cc : undefined,
    replyTo: opts.replyTo || undefined, subject: clean(opts.subject), text: opts.text, html: opts.html,
    attachments: atts.length ? atts.map(a => ({ filename: a.name, content: a.data })) : undefined,
  } as any)
  if ((r as any)?.error) throw new Error(`Email could not be sent: ${gmailError}; ${(r as any).error.message || 'Resend failed'}`)
  return { via: 'resend' }
}
