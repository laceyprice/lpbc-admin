import { sendPaymentReceipt, type ReceiptData } from '@/lib/resend'

// The "payment received — thank you" receipt emailed to the customer when an invoice is marked paid
// (from Collections, the Invoices page, the invoice form, or a Stripe payment).

const APP = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
const METHOD: Record<string, string> = { cash: 'Cash', check: 'Check', card: 'Credit/Debit Card', stripe: 'Card (online)', zelle: 'Zelle', venmo: 'Venmo', paypal: 'PayPal' }
const num = (v: any) => Number(v) || 0

export function receiptData(inv: any): ReceiptData {
  const paid = inv.paid_at ? new Date(inv.paid_at) : new Date()
  const tokenQs = inv.public_token ? `&t=${encodeURIComponent(inv.public_token)}` : ''
  const amountPaid = num(inv.amount_paid) || num(inv.amount_due)
  return {
    invoiceNumber: String(inv.invoice_number || ''),
    customerName: inv.customer_name || 'Customer',
    firstName: String(inv.customer_name || '').trim().split(/\s+/)[0] || '',
    companyName: inv.company_name || '',
    jobAddress: inv.job_address || '',
    fullAddress: [inv.job_address, inv.jobsite_city].filter(Boolean).join(', '),
    serviceDescription: inv.service_description || '',
    paidOn: paid.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/Chicago' }),
    method: inv.payment_type ? (METHOD[inv.payment_type] || String(inv.payment_type)) : '',
    amountPaid,
    balance: Math.max(0, num(inv.amount_due) - amountPaid),
    receiptUrl: `${APP}/api/invoice-pdf?id=${encodeURIComponent(inv.invoice_number || '')}${tokenQs}`,
  }
}

export type ReceiptResult = { status: 'sent' | 'no_email' | 'failed'; to?: string; error?: string }

export async function emailReceipt(inv: any): Promise<ReceiptResult> {
  const to = String(inv.customer_email || '').trim()
  if (!to) return { status: 'no_email' }
  const cc = !inv.cc_email ? [] : (Array.isArray(inv.cc_email) ? inv.cc_email : String(inv.cc_email).split(',')).map((s: string) => s.trim()).filter(Boolean)
  try {
    const res: any = await sendPaymentReceipt({ ...receiptData(inv), to, cc })
    if (res?.error) return { status: 'failed', to, error: res.error.message || String(res.error) }
    return { status: 'sent', to }
  } catch (e: any) {
    return { status: 'failed', to, error: e?.message || 'Email failed' }
  }
}
