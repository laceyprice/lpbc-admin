import { Resend } from 'resend'

let _resend: Resend | null = null
function getResend() {
  if (!_resend) _resend = new Resend(process.env.RESEND_API_KEY)
  return _resend
}

// Normalize: lowercase the domain part so it matches the verified domain in Resend (which is case-sensitive on domains)
function normalizeFrom(addr: string) {
  const at = addr.lastIndexOf('@')
  if (at < 0) return addr
  return addr.slice(0, at) + '@' + addr.slice(at + 1).toLowerCase()
}
const FROM = normalizeFrom(process.env.RESEND_FROM_EMAIL || 'Lacey@laceynprice.com')
console.log('[resend] FROM normalized to:', FROM)
const APP = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
const esc = (s: string) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
export type ReceiptData = {
  invoiceNumber: string; customerName: string; firstName?: string; companyName?: string; fullAddress?: string; jobAddress?: string
  serviceDescription?: string; paidOn: string; method?: string; amountPaid: number; balance: number; receiptUrl: string
}

function baseHtml(content: string) {
  return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px">
    <div style="border-radius:12px 12px 0 0;overflow:hidden">
      <img src="${APP}/email-hero.png?v=2" alt="Thank You for the Business" style="width:100%;display:block"/>
    </div>
    <div style="background:#faf7f2;padding:28px;border:1px solid #e2e8f0;border-top:none">
      ${content}
    </div>
    <div style="background:#1f2a2e;padding:16px;border-radius:0 0 12px 12px;text-align:center">
      <p style="color:#c9a870;margin:0;font-size:12px">&copy; ${new Date().getFullYear()} L. Price Building Company &middot; Lacey@LaceyNPrice.com</p>
    </div>
  </div>`
}

function invoiceHtml(content: string) {
  return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px">
    <div style="border-radius:12px 12px 0 0;overflow:hidden">
      <img src="${APP}/email-hero.png?v=2" alt="Thank You for the Business" style="width:100%;display:block"/>
    </div>
    <div style="background:#faf7f2;padding:28px;border:1px solid #e2e8f0;border-top:none">
      ${content}
    </div>
    <div style="background:#1f2a2e;padding:16px;border-radius:0 0 12px 12px;text-align:center">
      <p style="color:#c9a870;margin:0;font-size:12px">&copy; ${new Date().getFullYear()} L. Price Building Company &middot; Lacey@LaceyNPrice.com</p>
    </div>
  </div>`
}

export async function sendInvoiceEmail({ to, customerName, invoiceNumber, publicToken, invoiceType, amountDue, dueDate, serviceDescription, jobAddress, jobsiteCity, companyName, paymentUrl, isPaid, cc }: {
  to: string; customerName: string; invoiceNumber: string; publicToken?: string | null; invoiceType?: string
  amountDue: number; dueDate?: string; serviceDescription?: string; jobAddress?: string
  jobsiteCity?: string; companyName?: string; paymentUrl?: string; isPaid?: boolean
  cc?: string | string[] | null
}) {
  // Normalize cc: accept comma-separated string, array, or null
  const ccList = !cc
    ? undefined
    : (Array.isArray(cc) ? cc : String(cc).split(',').map(s => s.trim()).filter(Boolean))
  const isQuote = invoiceType === 'quote'
  const label = isQuote ? 'Quote' : 'Invoice'
  const subject = isQuote
    ? `LPBC Quote ${invoiceNumber} ${jobAddress || ''}`
    : `LPBC Invoice ${invoiceNumber} ${jobAddress || ''}`
  const bodyText = isPaid
    ? 'Thank you for your payment! This is a paid receipt for your records. Please let us know if you have any questions.'
    : isQuote
      ? 'Attached is a quote for future services. Please let us know if you have any questions or if we can do anything else to serve you.'
      : 'Attached is an invoice for completed services. Please let us know if you have any questions or if we can do anything else to serve you.'

  const fullAddress = [jobAddress, jobsiteCity].filter(Boolean).join(', ')
  const tokenQs = publicToken ? `&t=${encodeURIComponent(publicToken)}` : ''
  const pdfUrl = `${APP}/api/invoice-pdf?id=${encodeURIComponent(invoiceNumber)}${tokenQs}`

  // Amount row: green PAID badge when paid, brand-colored Amount Due when unpaid
  const amountRow = isPaid
    ? `<tr style="background:#16a34a"><td style="padding:14px;font-weight:bold;color:white;font-size:16px">Amount Paid</td><td style="padding:14px;font-size:20px;font-weight:bold;color:white">$${amountDue.toFixed(2)} &nbsp;&#10003; PAID</td></tr>`
    : `<tr style="background:#2f5a5e"><td style="padding:14px;font-weight:bold;color:white;font-size:16px">Amount${isQuote ? '' : ' Due'}</td><td style="padding:14px;font-size:20px;font-weight:bold;color:white">$${amountDue.toFixed(2)}</td></tr>`

  return getResend().emails.send({
    from: `L. Price Building Company <${FROM}>`,
    to,
    cc: ccList,
    subject: subject.trim(),
    html: invoiceHtml(`
      <p style="font-size:16px">Hello,</p>
      <p>${bodyText}</p>

      <table style="width:100%;border-collapse:collapse;margin:20px 0;border-radius:8px;overflow:hidden">
        <tr style="background:#f3ede3"><td style="padding:12px;font-weight:bold;color:#2f5a5e;width:140px">${label} #</td><td style="padding:12px">${invoiceNumber}</td></tr>
        <tr><td style="padding:12px;font-weight:bold;color:#2f5a5e">Customer</td><td style="padding:12px">${customerName}${companyName ? ` &middot; ${companyName}` : ''}</td></tr>
        ${fullAddress ? `<tr style="background:#f3ede3"><td style="padding:12px;font-weight:bold;color:#2f5a5e">Job Address</td><td style="padding:12px">${fullAddress}</td></tr>` : ''}
        ${serviceDescription ? `<tr><td style="padding:12px;font-weight:bold;color:#2f5a5e">Description</td><td style="padding:12px">${serviceDescription}</td></tr>` : ''}
        ${amountRow}
      </table>

      ${isPaid ? `
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:16px;margin:20px 0;text-align:center">
        <p style="margin:0;font-weight:bold;color:#15803d;font-size:16px">&#10003; Payment Received — Thank You!</p>
        <p style="margin:6px 0 0;font-size:13px;color:#166534">Please keep this email as your receipt.</p>
      </div>
      ` : ''}

      ${isQuote && !isPaid ? `
      <div style="text-align:center;margin:24px 0"><a href="${APP}/api/approve-quote?id=${encodeURIComponent(invoiceNumber)}${tokenQs}" style="background:#16a34a;color:white;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:16px;font-weight:bold;display:inline-block">Approve Quote</a></div>
      ` : ''}

      ${!isQuote && !isPaid && paymentUrl ? `
      <div style="text-align:center;margin:24px 0"><a href="${paymentUrl}" target="_blank" rel="noopener" style="background:#b8895a;color:white;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:16px;font-weight:bold;display:inline-block">Pay Now with Card</a></div>
      <p style="text-align:center;margin:0 0 16px;font-size:12px;color:#6b7280;font-style:italic">A small card processing fee will be added at checkout. Pay by Cash, Zelle, Venmo, or Check below to avoid the fee.</p>
      ` : ''}

      <div style="text-align:center;margin:16px 0">
        <a href="${pdfUrl}" target="_blank" rel="noopener" style="color:#2f5a5e;font-size:14px;text-decoration:underline">View PDF ${label}</a>
      </div>

      ${!isPaid ? `
      <div style="background:#f3ede3;border:1px solid #e2d5b8;border-radius:8px;padding:16px;margin:20px 0">
        <p style="margin:0 0 10px;font-weight:bold;color:#2f5a5e;font-size:14px">Payment Options</p>
        <p style="margin:0 0 6px;font-size:13px;color:#374151">💵 <strong>Cash</strong> &mdash; Preferred</p>
        <p style="margin:0 0 6px;font-size:13px;color:#374151">📱 <strong>Zelle</strong> &mdash; Lacey@LaceyNPrice.com</p>
        <p style="margin:0 0 6px;font-size:13px;color:#374151">💜 <strong>Venmo</strong> &mdash; @laceynprice</p>
        <p style="margin:0 0 6px;font-size:13px;color:#374151">🅿️ <strong>PayPal</strong> &mdash; Lacey@LaceyNPrice.com (Friends &amp; Family)</p>
        <p style="margin:0 0 10px;font-size:13px;color:#374151">✉️ <strong>Check</strong> &mdash; 4231 Country Breeze Lane, Crestview, FL 32539</p>
        <p style="margin:0;font-size:12px;color:#6b7280;font-style:italic">Please include your invoice number in the memo/notes.</p>
      </div>
      ` : ''}

      <p>We greatly appreciate the business!</p>

      <div style="border-top:1px solid #e2e8f0;padding-top:16px;margin-top:24px">
        <p style="margin:0 0 8px">With gratitude,</p>
        <p style="margin:0;font-weight:bold;font-size:16px">Lacey Price</p>
        <p style="margin:2px 0;color:#6b7280">L. Price Building Company</p>
        <p style="margin:2px 0"><a href="tel:8505989128" style="color:#2f5a5e;text-decoration:none">850-598-9128</a></p>
        <p style="margin:2px 0"><a href="mailto:Lacey@LaceyNPrice.com" style="color:#2f5a5e;text-decoration:none">Lacey@LaceyNPrice.com</a></p>
        <img src="${APP}/email-logo.png?v=2" alt="L. Price Building Company" style="height:100px;margin-top:10px"/>
      </div>
    `),
  })
}

// "Your payment has been received" receipt, sent when an invoice is marked paid.
export function paymentReceiptEmail(r: ReceiptData) {
  const subject = `Payment received – LPBC Invoice ${r.invoiceNumber}${r.jobAddress ? ' ' + r.jobAddress : ''}`
  const row = (k: string, v: string, shade: boolean) => `<tr${shade ? ' style="background:#f3ede3"' : ''}><td style="padding:12px;font-weight:bold;color:#2f5a5e;width:140px">${k}</td><td style="padding:12px">${v}</td></tr>`
  const rows: [string, string][] = [
    ['Invoice #', esc(r.invoiceNumber)],
    ['Customer', esc(r.customerName) + (r.companyName ? ` &middot; ${esc(r.companyName)}` : '')],
    ...(r.fullAddress ? [['Job Address', esc(r.fullAddress)] as [string, string]] : []),
    ...(r.serviceDescription ? [['Description', esc(r.serviceDescription)] as [string, string]] : []),
    ['Date Paid', esc(r.paidOn)],
    ...(r.method ? [['Paid By', esc(r.method)] as [string, string]] : []),
  ]
  const html = invoiceHtml(`
      <p style="font-size:16px">Hello${r.firstName ? ' ' + esc(r.firstName) : ''},</p>
      <p>Your payment has been received. Thank you for your business!</p>
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:16px;margin:20px 0;text-align:center">
        <p style="margin:0;font-weight:bold;color:#15803d;font-size:16px">&#10003; Payment Received</p>
        <p style="margin:6px 0 0;font-size:13px;color:#166534">Please keep this email as your receipt.</p>
      </div>
      <p style="margin:0 0 6px;font-weight:bold;color:#2f5a5e;font-size:14px">RECEIPT</p>
      <table style="width:100%;border-collapse:collapse;margin:0 0 20px;border-radius:8px;overflow:hidden">
        ${rows.map(([k, v], i) => row(k, v, i % 2 === 0)).join('')}
        <tr style="background:#16a34a"><td style="padding:14px;font-weight:bold;color:white;font-size:16px">Amount Paid</td><td style="padding:14px;font-size:20px;font-weight:bold;color:white">$${r.amountPaid.toFixed(2)} &nbsp;&#10003; PAID</td></tr>
        ${r.balance > 0.004 ? `<tr><td style="padding:12px;font-weight:bold;color:#b45309">Balance Remaining</td><td style="padding:12px;color:#b45309;font-weight:bold">$${r.balance.toFixed(2)}</td></tr>` : ''}
      </table>
      <div style="text-align:center;margin:16px 0">
        <a href="${r.receiptUrl}" target="_blank" rel="noopener" style="color:#2f5a5e;font-size:14px;text-decoration:underline">View or print your receipt</a>
      </div>
      <p>We greatly appreciate the business!</p>
      <div style="border-top:1px solid #e2e8f0;padding-top:16px;margin-top:24px">
        <p style="margin:0 0 8px">With gratitude,</p>
        <p style="margin:0;font-weight:bold;font-size:16px">Lacey Price</p>
        <p style="margin:2px 0;color:#6b7280">L. Price Building Company</p>
        <p style="margin:2px 0"><a href="tel:8505989128" style="color:#2f5a5e;text-decoration:none">850-598-9128</a></p>
        <p style="margin:2px 0"><a href="mailto:Lacey@LaceyNPrice.com" style="color:#2f5a5e;text-decoration:none">Lacey@LaceyNPrice.com</a></p>
        <img src="${APP}/email-logo.png?v=2" alt="L. Price Building Company" style="height:100px;margin-top:10px"/>
      </div>
    `)
  const text = [`Hello${r.firstName ? ' ' + r.firstName : ''},`, '', 'Your payment has been received. Thank you for your business!', '', 'RECEIPT',
    `Invoice #: ${r.invoiceNumber}`, `Customer: ${r.customerName}`, r.fullAddress ? `Job Address: ${r.fullAddress}` : '', `Date Paid: ${r.paidOn}`, r.method ? `Paid By: ${r.method}` : '',
    `Amount Paid: $${r.amountPaid.toFixed(2)}`, r.balance > 0.004 ? `Balance Remaining: $${r.balance.toFixed(2)}` : '', '', `View or print your receipt: ${r.receiptUrl}`, '',
    'With gratitude,', 'Lacey Price', 'L. Price Building Company', '850-598-9128'].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n')
  return { subject, html, text, from: `L. Price Building Company <${FROM}>` }
}
export async function sendPaymentReceipt(r: ReceiptData & { to: string; cc?: string[] }) {
  const m = paymentReceiptEmail(r)
  return getResend().emails.send({ from: m.from, to: r.to, cc: r.cc?.length ? r.cc : undefined, subject: m.subject, html: m.html, text: m.text })
}

export async function sendScheduleConfirmation({ to, customerName, serviceAddress, appointmentDate, timeFrame, serviceType }: {
  to: string; customerName: string; serviceAddress: string
  appointmentDate: string; timeFrame: string; serviceType: string
}) {
  return getResend().emails.send({
    from: `L. Price Building Company <${FROM}>`,
    to,
    subject: `Appointment Confirmed — L. Price Building Company`,
    html: baseHtml(`
      <h2 style="color:#2f5a5e;margin-top:0">Appointment Confirmed!</h2>
      <p>Hi ${customerName}, your appointment has been scheduled.</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0">
        <tr style="background:#f3ede3"><td style="padding:10px;font-weight:bold;color:#2f5a5e">Date</td><td style="padding:10px">${appointmentDate}</td></tr>
        <tr><td style="padding:10px;font-weight:bold;color:#2f5a5e">Time</td><td style="padding:10px">${timeFrame}</td></tr>
        <tr style="background:#f3ede3"><td style="padding:10px;font-weight:bold;color:#2f5a5e">Service</td><td style="padding:10px">${serviceType}</td></tr>
        <tr><td style="padding:10px;font-weight:bold;color:#2f5a5e">Address</td><td style="padding:10px">${serviceAddress}</td></tr>
      </table>
      <p style="color:#6b7280;font-size:14px">You'll receive reminders 12 hours and 1 hour before your appointment.</p>
    `),
  })
}

export async function sendAppointmentReminder({ to, customerName, serviceAddress, appointmentDate, appointmentTime, timeFrame, hoursUntil }: {
  to: string; customerName: string; serviceAddress: string
  appointmentDate: string; appointmentTime: string; timeFrame: string; hoursUntil: 1 | 12
}) {
  const urgency = hoursUntil === 1 ? 'in 1 hour' : 'tomorrow'
  const subject = hoursUntil === 1
    ? `Your appointment is in 1 hour — L. Price Building Company`
    : `Reminder: Your appointment is tomorrow — L. Price Building Company`
  return getResend().emails.send({
    from: `L. Price Building Company <${FROM}>`,
    to,
    subject,
    html: baseHtml(`
      <h2 style="color:#2f5a5e;margin-top:0">${hoursUntil === 1 ? 'Almost Time!' : 'Appointment Reminder'}</h2>
      <p>Hi ${customerName}, your appointment is <strong>${urgency}</strong>.</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0">
        <tr style="background:#f3ede3"><td style="padding:10px;font-weight:bold;color:#2f5a5e">Date</td><td style="padding:10px">${appointmentDate}</td></tr>
        <tr><td style="padding:10px;font-weight:bold;color:#2f5a5e">Time</td><td style="padding:10px">${timeFrame}</td></tr>
        <tr style="background:#f3ede3"><td style="padding:10px;font-weight:bold;color:#2f5a5e">Address</td><td style="padding:10px">${serviceAddress}</td></tr>
      </table>
      <p style="color:#6b7280;font-size:14px">Need to reschedule? Call <a href="tel:8505989128" style="color:#2f5a5e">850-598-9128</a> or email <a href="mailto:Lacey@LaceyNPrice.com" style="color:#2f5a5e">Lacey@LaceyNPrice.com</a></p>
    `),
  })
}

export async function sendScheduleRequestNotification(data: {
  firstName: string; lastName: string; phone: string; email: string
  jobsiteAddress: string; serviceType?: string; preferredDate?: string; notes?: string
}) {
  return getResend().emails.send({
    from: `LPBC Website <${FROM}>`,
    to: process.env.ADMIN_EMAIL || 'Lacey@LaceyNPrice.com',
    subject: `New Schedule Request — ${data.firstName} ${data.lastName}`,
    html: baseHtml(`
      <h2 style="color:#2f5a5e;margin-top:0">New Schedule Request</h2>
      <table style="width:100%;border-collapse:collapse">
        <tr><td style="padding:8px;font-weight:bold">Name</td><td style="padding:8px">${data.firstName} ${data.lastName}</td></tr>
        <tr style="background:#faf7f2"><td style="padding:8px;font-weight:bold">Phone</td><td style="padding:8px">${data.phone}</td></tr>
        <tr><td style="padding:8px;font-weight:bold">Email</td><td style="padding:8px">${data.email}</td></tr>
        <tr style="background:#faf7f2"><td style="padding:8px;font-weight:bold">Jobsite</td><td style="padding:8px">${data.jobsiteAddress}</td></tr>
        ${data.serviceType ? `<tr><td style="padding:8px;font-weight:bold">Service</td><td style="padding:8px">${data.serviceType}</td></tr>` : ''}
      </table>
      <div style="text-align:center;margin-top:20px">
        <a href="${APP}/admin/schedule-requests" style="background:#b8895a;color:white;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold">View in Admin Dashboard</a>
      </div>
    `),
  })
}

// Auto-reply to customers who submit a schedule request
export async function sendScheduleRequestAutoReply({ to, customerName }: { to: string; customerName: string }) {
  return getResend().emails.send({
    from: `L. Price Building Company <${FROM}>`,
    to,
    subject: `Thank You for Reaching Out — L. Price Building Company`,
    html: baseHtml(`
      <h2 style="color:#2f5a5e;margin-top:0">Thank You for Reaching Out!</h2>
      <p>Hi ${customerName},</p>
      <p>We received your request and will be in touch soon to get you scheduled.</p>
      <p>We greatly appreciate the business!</p>
      <p>With gratitude,<br/><strong>Lacey Price</strong><br/>L. Price Building Company<br/><a href="tel:8505989128" style="color:#2f5a5e">850-598-9128</a></p>
    `),
  })
}

export async function sendUserWelcomeEmail({ to, displayName, temporaryPassword, role, assignedAccountName, customMessage }: {
  to: string
  displayName: string
  temporaryPassword?: string
  role: string
  assignedAccountName?: string | null
  customMessage?: string | null
}) {
  const loginUrl = `${APP}/admin/login`
  const roleLabel: Record<string, string> = {
    admin: 'Administrator',
    bookkeeper: 'Bookkeeper',
    invoicing: 'Invoicing',
    customer: 'Customer Portal Access',
  }
  return getResend().emails.send({
    from: `L. Price Building Company <${FROM}>`,
    to,
    subject: `Welcome to L. Price Building Company — Your Account Is Ready`,
    html: baseHtml(`
      <h2 style="color:#2f5a5e;margin-top:0">Welcome, ${displayName}!</h2>
      ${customMessage ? `<div style="background:#f3ede3;border-left:4px solid #b8895a;border-radius:4px;padding:14px 18px;margin:16px 0"><p style="margin:0;color:#1f2a2e;line-height:1.5">${customMessage.replace(/\n/g, '<br>')}</p></div>` : `<p>Your L. Price Building Company account has been created and is ready to use.</p>`}

      <table style="width:100%;border-collapse:collapse;margin:20px 0;border-radius:8px;overflow:hidden">
        <tr style="background:#f3ede3"><td style="padding:12px;font-weight:bold;color:#2f5a5e;width:160px">Login Email</td><td style="padding:12px"><a href="mailto:${to}" style="color:#2f5a5e;text-decoration:none">${to}</a></td></tr>
        <tr><td style="padding:12px;font-weight:bold;color:#2f5a5e">Access Level</td><td style="padding:12px">${roleLabel[role] || role}</td></tr>
        ${assignedAccountName ? `<tr style="background:#f3ede3"><td style="padding:12px;font-weight:bold;color:#2f5a5e">Assigned Account</td><td style="padding:12px">${assignedAccountName}</td></tr>` : ''}
      </table>

      <div style="background:#f3ede3;border-left:4px solid #b8895a;border-radius:4px;padding:16px 18px;margin:20px 0">
        <p style="margin:0 0 8px;font-weight:bold;color:#2f5a5e;font-size:15px">🔑 How to sign in</p>
        <p style="margin:0;font-size:14px;color:#1f2a2e;line-height:1.5">
          We use passwordless sign-in. Just go to the login page, enter your email, and we'll send you a one-click sign-in link.
          No password to remember!
        </p>
      </div>

      <div style="text-align:center;margin:24px 0"><a href="${loginUrl}" target="_blank" rel="noopener" style="background:#b8895a;color:white;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:16px;font-weight:bold;display:inline-block">Go to Login</a></div>

      <p style="font-size:14px;color:#4a5568">If you have any trouble signing in or weren't expecting this email, reply directly and we'll get you sorted out.</p>

      <div style="border-top:1px solid #e2e8f0;padding-top:16px;margin-top:24px">
        <p style="margin:0 0 8px">Best,</p>
        <p style="margin:0;font-weight:bold;font-size:16px">Lacey Price</p>
        <p style="margin:2px 0;color:#6b7280">L. Price Building Company</p>
        <p style="margin:2px 0"><a href="tel:8505989128" style="color:#2f5a5e;text-decoration:none">850-598-9128</a></p>
        <p style="margin:2px 0"><a href="mailto:Lacey@LaceyNPrice.com" style="color:#2f5a5e;text-decoration:none">Lacey@LaceyNPrice.com</a></p>
      </div>
    `),
  })
}

function escapeHtml(s: string) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// A message posted on a project — emailed to the other party (customer ⇄ admin).
export async function sendProjectMessageEmail({ to, toName, fromName, fromRole, projectTitle, body, recipient }: {
  to: string; toName?: string | null; fromName: string; fromRole: 'admin' | 'customer'
  projectTitle?: string | null; body: string; recipient: 'admin' | 'customer'
}) {
  const link = recipient === 'customer' ? `${APP}/portal` : `${APP}/admin/plan-job`
  const linkLabel = recipient === 'customer' ? 'Open Your Project Portal' : 'Open in Admin'
  const who = fromRole === 'admin' ? 'L. Price Building Company' : fromName
  return getResend().emails.send({
    from: `L. Price Building Company <${FROM}>`,
    to,
    subject: `New message${projectTitle ? ` — ${projectTitle}` : ' on your project'}`,
    html: baseHtml(`
      <h2 style="color:#2f5a5e;margin-top:0">New Project Message</h2>
      <p>${toName ? `Hi ${escapeHtml(toName)},` : 'Hello,'}</p>
      <p><strong>${escapeHtml(who)}</strong> wrote${projectTitle ? ` on <strong>${escapeHtml(projectTitle)}</strong>` : ''}:</p>
      <div style="background:white;border-left:4px solid #b8895a;border-radius:4px;padding:14px 18px;margin:16px 0;color:#1f2a2e;line-height:1.6;white-space:pre-wrap">${escapeHtml(body).replace(/\n/g, '<br>')}</div>
      <div style="text-align:center;margin:24px 0"><a href="${link}" style="background:#b8895a;color:white;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:bold">${linkLabel}</a></div>
      <p style="font-size:13px;color:#6b7280">Reply by opening the project and posting a message — both of you get an email of the conversation.</p>
    `),
  })
}

export async function sendContactMessage({ name, email, phone, message }: { name: string; email: string; phone?: string; message: string }) {
  return getResend().emails.send({
    from: `LPBC Website <${FROM}>`,
    to: process.env.ADMIN_EMAIL || 'Lacey@LaceyNPrice.com',
    reply_to: email,
    subject: `Website Contact: ${name}`,
    html: baseHtml(`
      <h2 style="color:#2f5a5e;margin-top:0">New Contact Message</h2>
      <p><strong>From:</strong> ${name} (${email})${phone ? ` · ${phone}` : ''}</p>
      <div style="background:white;padding:16px;border-radius:8px;border:1px solid #e2e8f0">${message.replace(/\n/g, '<br>')}</div>
    `),
  })
}

// ── Digital Signature Emails ──────────────────────────────────────────────

export async function sendSignatureRequestEmail({
  to, signerName, documentName, signingUrl, senderMessage, expiresAt,
}: {
  to: string; signerName: string; documentName: string; signingUrl: string
  senderMessage?: string; expiresAt?: string
}) {
  const expiryStr = expiresAt
    ? new Date(expiresAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
    : undefined
  return getResend().emails.send({
    from: `L. Price Building Company <${FROM}>`,
    to,
    subject: `Action Required: Please Sign — ${documentName}`,
    html: baseHtml(`
      <h2 style="color:#2f5a5e;margin-top:0">Document Ready for Your Signature</h2>
      <p>Hi ${signerName},</p>
      <p>L. Price Building Company has sent you a document that requires your electronic signature.</p>
      ${senderMessage ? `<div style="background:#f3ede3;border-left:4px solid #b8895a;border-radius:4px;padding:14px 18px;margin:16px 0"><p style="margin:0;color:#1f2a2e;line-height:1.5;white-space:pre-wrap">${senderMessage.replace(/\n/g, '<br>')}</p></div>` : ''}
      <table style="width:100%;border-collapse:collapse;margin:20px 0;border-radius:8px;overflow:hidden">
        <tr style="background:#f3ede3"><td style="padding:12px;font-weight:bold;color:#2f5a5e;width:140px">Document</td><td style="padding:12px">${documentName}</td></tr>
        ${expiryStr ? `<tr><td style="padding:12px;font-weight:bold;color:#2f5a5e">Expires</td><td style="padding:12px">${expiryStr}</td></tr>` : ''}
      </table>
      <div style="text-align:center;margin:28px 0">
        <a href="${signingUrl}" style="background:#2f5a5e;color:white;padding:16px 36px;border-radius:10px;text-decoration:none;font-size:16px;font-weight:bold;display:inline-block">&#9998; Review &amp; Sign Document</a>
      </div>
      <p style="font-size:13px;color:#6b7280;text-align:center">By clicking the button you'll be taken to a secure page where you can read and sign the document electronically.</p>
      <p style="font-size:12px;color:#9ca3af;text-align:center">If you weren't expecting this, please contact us at <a href="mailto:Lacey@LaceyNPrice.com" style="color:#2f5a5e">Lacey@LaceyNPrice.com</a> or <a href="tel:8505989128" style="color:#2f5a5e">850-598-9128</a>.</p>
      <div style="border-top:1px solid #e2e8f0;padding-top:16px;margin-top:24px">
        <p style="margin:0 0 8px">With gratitude,</p>
        <p style="margin:0;font-weight:bold;font-size:16px">Lacey Price</p>
        <p style="margin:2px 0;color:#6b7280">L. Price Building Company</p>
        <p style="margin:2px 0"><a href="tel:8505989128" style="color:#2f5a5e;text-decoration:none">850-598-9128</a></p>
      </div>
    `),
  })
}

export async function sendSignatureConfirmationEmail({
  to, signerName, documentName, signedAt,
}: {
  to: string; signerName: string; documentName: string; signedAt: string
}) {
  const signedStr = new Date(signedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  return getResend().emails.send({
    from: `L. Price Building Company <${FROM}>`,
    to,
    subject: `Signed: ${documentName} — Confirmation`,
    html: baseHtml(`
      <h2 style="color:#16a34a;margin-top:0">&#10003; Document Signed Successfully</h2>
      <p>Hi ${signerName},</p>
      <p>This email confirms that you have electronically signed the following document on behalf of yourself.</p>
      <table style="width:100%;border-collapse:collapse;margin:20px 0;border-radius:8px;overflow:hidden">
        <tr style="background:#f3ede3"><td style="padding:12px;font-weight:bold;color:#2f5a5e;width:140px">Document</td><td style="padding:12px">${documentName}</td></tr>
        <tr><td style="padding:12px;font-weight:bold;color:#2f5a5e">Signer</td><td style="padding:12px">${signerName}</td></tr>
        <tr style="background:#f3ede3"><td style="padding:12px;font-weight:bold;color:#2f5a5e">Signed On</td><td style="padding:12px">${signedStr}</td></tr>
      </table>
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:16px;margin:20px 0;text-align:center">
        <p style="margin:0;font-weight:bold;color:#15803d;font-size:15px">&#10003; Signature Recorded</p>
        <p style="margin:6px 0 0;font-size:13px;color:#166534">Please keep this email as your record of signing.</p>
      </div>
      <p style="font-size:13px;color:#6b7280">Your electronic signature is legally binding under the ESIGN Act and UETA. If you have any questions, please contact us.</p>
      <div style="border-top:1px solid #e2e8f0;padding-top:16px;margin-top:24px">
        <p style="margin:0 0 8px">With gratitude,</p>
        <p style="margin:0;font-weight:bold;font-size:16px">Lacey Price</p>
        <p style="margin:2px 0;color:#6b7280">L. Price Building Company</p>
        <p style="margin:2px 0"><a href="tel:8505989128" style="color:#2f5a5e;text-decoration:none">850-598-9128</a></p>
        <p style="margin:2px 0"><a href="mailto:Lacey@LaceyNPrice.com" style="color:#2f5a5e;text-decoration:none">Lacey@LaceyNPrice.com</a></p>
      </div>
    `),
  })
}

export async function sendSignedNotificationEmail({
  documentName, signerName, signerEmail, signedAt, signatureData,
}: {
  documentName: string; signerName: string; signerEmail: string; signedAt: string; signatureData: string
}) {
  const signedStr = new Date(signedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  const adminEmail = process.env.ADMIN_EMAIL || 'Lacey@LaceyNPrice.com'
  return getResend().emails.send({
    from: `L. Price Building Company <${FROM}>`,
    to: adminEmail,
    subject: `✅ Signed: ${documentName} — ${signerName}`,
    html: baseHtml(`
      <h2 style="color:#16a34a;margin-top:0">&#10003; Document Signed</h2>
      <p>A signer has completed their electronic signature.</p>
      <table style="width:100%;border-collapse:collapse;margin:20px 0;border-radius:8px;overflow:hidden">
        <tr style="background:#f3ede3"><td style="padding:12px;font-weight:bold;color:#2f5a5e;width:140px">Document</td><td style="padding:12px">${documentName}</td></tr>
        <tr><td style="padding:12px;font-weight:bold;color:#2f5a5e">Signer</td><td style="padding:12px">${signerName}</td></tr>
        <tr style="background:#f3ede3"><td style="padding:12px;font-weight:bold;color:#2f5a5e">Email</td><td style="padding:12px">${signerEmail}</td></tr>
        <tr><td style="padding:12px;font-weight:bold;color:#2f5a5e">Signed On</td><td style="padding:12px">${signedStr}</td></tr>
      </table>
      <p style="font-weight:bold;color:#2f5a5e;margin-bottom:8px;">Signature:</p>
      <div style="background:white;border:1px solid #e2e8f0;border-radius:8px;padding:12px;display:inline-block">
        <img src="${signatureData}" alt="Signature" style="max-height:80px;display:block"/>
      </div>
      <div style="text-align:center;margin:20px 0">
        <a href="${APP}/admin/documents" style="background:#b8895a;color:white;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:14px">View in Admin Dashboard</a>
      </div>
    `),
  })
}

export async function sendDeclineEmail({ to, customerName, reason }: { to: string; customerName: string; reason?: string }) {
  return getResend().emails.send({
    from: `L. Price Building Company <${FROM}>`,
    to,
    subject: `Schedule Request Update — L. Price Building Company`,
    html: baseHtml(`
      <h2 style="color:#2f5a5e;margin-top:0">Schedule Request Update</h2>
      <p>Hi ${customerName},</p>
      <p>Thank you for reaching out to L. Price Building Company. Unfortunately, we are unable to accommodate your service request at this time.</p>
      ${reason ? `<div style="background:#FEF3C7;border:1px solid #FDE68A;border-radius:8px;padding:16px;margin:16px 0"><p style="margin:0;font-weight:bold;color:#92400E;font-size:13px">Reason</p><p style="margin:8px 0 0;color:#78350F">${reason}</p></div>` : ''}
      <p>We apologize for any inconvenience. Please don't hesitate to reach out if your needs change or if we can assist you in the future.</p>
      <p>With gratitude,<br/><strong>Lacey Price</strong><br/>L. Price Building Company<br/><a href="tel:8505989128" style="color:#2f5a5e;text-decoration:none">850-598-9128</a><br/><a href="mailto:Lacey@LaceyNPrice.com" style="color:#2f5a5e;text-decoration:none">Lacey@LaceyNPrice.com</a></p>
    `),
  })
}
