import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
import { createServerClient } from '@/lib/supabase'
import { basicGrammarFix, generateInvoiceNumber } from '@/lib/utils'
import { findWorksiteByAddress } from '@/lib/worksite-merge'
import { emailReceipt } from '@/lib/payment-receipt'

// Create or update a contact from an invoice's customer fields, so every
// invoiced customer becomes a reusable contact (auto-fill). Works for
// phone-only customers (email is NOT required). De-dupes by contact_id, then
// email, then exact phone. `src` accepts either request body or saved row.
async function upsertContactFromInvoice(supabase: any, src: any, knownContactId?: string | null) {
  const nameParts = (src.customer_name || '').trim().split(/\s+/)
  const firstName = nameParts[0] || ''
  const lastName = nameParts.slice(1).join(' ') || ''
  const email = (src.customer_email || '').trim() || null
  const phone = (src.customer_phone || '').trim() || null
  if (!firstName || (!email && !phone)) return   // need a name + some way to reach them

  let contactId = knownContactId || null
  if (!contactId && email) {
    const { data } = await supabase.from('contacts').select('id').eq('email', email).limit(1)
    if (data && data.length) contactId = data[0].id
  }
  if (!contactId && phone) {
    const { data } = await supabase.from('contacts').select('id').eq('phone', phone).limit(1)
    if (data && data.length) contactId = data[0].id
  }
  const contactData: Record<string, any> = { first_name: firstName, last_name: lastName }
  if (email) contactData.email = email
  if (phone) contactData.phone = phone
  if (src.job_address) contactData.address = src.job_address
  if (src.jobsite_city) contactData.city = src.jobsite_city
  if (src.company_name) contactData.company_name = src.company_name

  if (contactId) await supabase.from('contacts').update(contactData).eq('id', contactId)
  else await supabase.from('contacts').insert({ ...contactData, source: 'invoice' })
}

// Look up the city we already have on file for a street address (saved worksite first, then contact).
async function cityForAddress(supabase: any, address?: string | null): Promise<string | null> {
  const raw = (address || '').trim()
  if (!raw) return null
  try {
    const { data: ws } = await supabase.from('worksites').select('city').ilike('address', raw).not('city', 'is', null).limit(1)
    if (ws && ws[0]?.city) return ws[0].city
    const { data: ct } = await supabase.from('contacts').select('city').ilike('address', raw).not('city', 'is', null).limit(1)
    if (ct && ct[0]?.city) return ct[0].city
  } catch {}
  return null
}

// Auto-upsert a worksite when an invoice has a job_address.
// Reuses the worksite with the same street address + unit (lib/worksite-merge.ts) instead of making a copy.
async function ensureWorksite(supabase: any, opts: { job_address?: string | null; jobsite_city?: string | null; customer_name?: string | null; customer_phone?: string | null }) {
  const raw = (opts.job_address || '').trim()
  if (!raw) return
  try {
    // same street address + unit = same worksite (a ", City" on the end or "Road" vs "Rd" doesn't matter)
    const existing = await findWorksiteByAddress(supabase, raw)
    if (existing?.id) {
      if (opts.jobsite_city) await supabase.from('worksites').update({ city: opts.jobsite_city }).eq('id', existing.id).is('city', null)
      return existing.id
    }
    const { data: created } = await supabase
      .from('worksites')
      .insert({
        address: raw.split(',')[0].trim(),
        city: opts.jobsite_city || raw.split(',')[1]?.trim() || null,
        state: 'FL',
        notes: opts.customer_name ? `Auto-created from invoice for ${opts.customer_name}` : null,
      })
      .select('id')
      .single()
    return created?.id
  } catch (e) {
    console.error('Auto-create worksite failed:', e)
    return null
  }
}

export async function GET(req: NextRequest) {
  const supabase = createServerClient()
  const status = req.nextUrl.searchParams.get('status')
  const type = req.nextUrl.searchParams.get('type')
  // ?view=summary → only the columns the dashboard totals need (much smaller than select('*'))
  const cols = req.nextUrl.searchParams.get('view') === 'summary'
    ? 'id,invoice_number,invoice_type,invoice_status,customer_name,amount_due,amount_paid,created_at,due_date,paid_at,service_date'
    : '*'
  let query = supabase.from('invoices').select(cols).order('created_at', { ascending: false })
  if (status) query = query.eq('invoice_status', status)
  if (type) query = query.eq('invoice_type', type)
  const { data, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const supabase = createServerClient()
  const body = await req.json()

  // Auto grammar fix on service description
  const description = body.service_description ? basicGrammarFix(body.service_description) : null

  // Generate invoice number
  const invoice_number = body.invoice_number || generateInvoiceNumber()

  if (!body.jobsite_city && body.job_address) body.jobsite_city = await cityForAddress(supabase, body.job_address)

  const { data, error } = await supabase.from('invoices').insert({
    invoice_number,
    invoice_type: body.invoice_type || body.type || 'invoice',
    invoice_status: body.invoice_status || 'draft',
    customer_name: body.customer_name,
    customer_email: body.customer_email || null,
    cc_email: body.cc_email || null,
    customer_phone: body.customer_phone || null,
    customer_address: body.customer_address || body.job_address || null,
    company_name: body.company_name || null,
    job_address: body.job_address || null,
    jobsite_city: body.jobsite_city || null,
    service_type: body.service_type || null,
    service_date: body.service_date || null,
    payment_type: body.payment_type || null,
    contact_id: body.contact_id || null,
    service_description: description,
    line_items: body.line_items || null,
    amount_due: body.amount_due || 0,
    amount_paid: body.amount_paid || 0,
    due_date: body.due_date || null,
    notes: body.notes || null,
    stripe_payment_link: null,
    paid_at: null,
  }).select().single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Auto-upsert contact so every invoiced customer becomes a reusable contact —
  // works for phone-only customers too (email no longer required).
  try {
    await upsertContactFromInvoice(supabase, body, body.contact_id)
  } catch (e) { console.error('Auto-upsert contact failed:', e) }

  // Auto-create worksite if address provided
  await ensureWorksite(supabase, {
    job_address: body.job_address,
    jobsite_city: body.jobsite_city,
    customer_name: body.customer_name,
    customer_phone: body.customer_phone,
  })

  return NextResponse.json(data, { status: 201 })
}

export async function PATCH(req: NextRequest) {
  const supabase = createServerClient()
  const body = await req.json()
  const { id, send_receipt, ...updates } = body
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })

  // Auto grammar fix on service description if being updated
  if (updates.service_description) {
    updates.service_description = basicGrammarFix(updates.service_description)
  }

  // Becoming paid now? Then the customer gets a "payment received" receipt (unless send_receipt: false).
  let wasPaid = true
  if (updates.invoice_status === 'paid') {
    const { data: before } = await supabase.from('invoices').select('invoice_status').eq('id', id).maybeSingle()
    wasPaid = !before || before.invoice_status === 'paid'
  }

  if (updates.job_address && !updates.jobsite_city) updates.jobsite_city = (await cityForAddress(supabase, updates.job_address)) || updates.jobsite_city

  const { data, error } = await supabase
    .from('invoices')
    .update(updates)
    .eq('id', id)
    .select()
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Auto-update/create contact from the saved invoice (phone-only customers too).
  try {
    await upsertContactFromInvoice(supabase, data, data.contact_id)
  } catch (e) { console.error('Auto-update contact failed:', e) }

  // Auto-create worksite if address present
  await ensureWorksite(supabase, {
    job_address: data.job_address,
    jobsite_city: data.jobsite_city,
    customer_name: data.customer_name,
    customer_phone: data.customer_phone,
  })

  const receipt = !wasPaid && data.invoice_type !== 'quote' && send_receipt !== false ? await emailReceipt(data) : undefined
  return NextResponse.json(receipt ? { ...data, receipt } : data)
}

export async function DELETE(req: NextRequest) {
  const supabase = createServerClient()
  const body = await req.json()
  const { id } = body
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })
  const { error } = await supabase.from('invoices').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
