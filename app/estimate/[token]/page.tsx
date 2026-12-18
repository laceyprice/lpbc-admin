// Public estimate page: the link we send a customer so they can see their estimate
// (and save it as a PDF) without signing in to the portal.
import type { Metadata } from 'next'
import { createServerClient } from '@/lib/supabase'
import { BUSINESS } from '@/lib/business'
import { isShareToken } from '@/lib/estimate-share'
import PrintButton from './PrintButton'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: `Estimate | ${BUSINESS.name}`, robots: { index: false, follow: false } }

const money = (n: any) => `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

async function loadPlan(token: string) {
  if (!isShareToken(token)) return null
  const { data } = await createServerClient().from('job_plans')
    .select('id, title, description, estimate, estimate_generated_at, design, worksite:worksites(address, city)')
    .eq('design->>share_token', token).maybeSingle()
  return data && data.estimate ? data : null
}

export default async function EstimatePage({ params }: { params: { token: string } }) {
  const plan: any = await loadPlan(params.token)
  if (!plan) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-gray-50 p-6">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 max-w-md text-center">
          <h1 className="text-lg font-bold text-gray-900 mb-2">This estimate link isn&apos;t available</h1>
          <p className="text-sm text-gray-600">It may have been replaced with a newer one. Please contact {BUSINESS.name} at {BUSINESS.phone} for a current copy.</p>
        </div>
      </main>
    )
  }

  const e = plan.estimate
  const lines: any[] = Array.isArray(e.materials_breakdown) ? e.materials_breakdown : []
  const labor = Number(e.labor_estimate?.total) || 0
  const subs = Number(e.subcontractor_estimate) || 0
  // A line with a quote entered shows the quoted amount (in blue); the rest are budget amounts
  const QUOTE_BLUE = '#1d4ed8'
  const isQuoted = (m: any) => m.quoted_cost !== null && m.quoted_cost !== undefined && m.quoted_cost !== '' && !isNaN(Number(m.quoted_cost))
  const lineAmount = (m: any) => isQuoted(m) ? Number(m.quoted_cost) : Number(m.estimated_cost) || 0
  const anyQuoted = lines.some(isQuoted)
  const jobCost = anyQuoted ? lines.reduce((t, m) => t + lineAmount(m), 0) + labor + subs : Number(e.estimated_total) || 0
  const fee = anyQuoted ? Number((jobCost * ((Number(e.design_pm_fee_percent) || 0) / 100)).toFixed(2)) : Number(e.design_pm_fee) || 0
  const steps: any[] = Array.isArray(plan.design?.process_steps) ? plan.design.process_steps : Array.isArray(e.process_steps) ? e.process_steps : []
  const days = steps.length ? Number(steps.reduce((t, s) => t + (Number(s.estimated_days) || 0), 0).toFixed(1)) : Number(e.duration_business_days) || 0
  const address = [plan.worksite?.address, plan.worksite?.city].filter(Boolean).join(', ')
  const dated = plan.estimate_generated_at ? new Date(plan.estimate_generated_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : ''

  return (
    <main className="min-h-screen bg-gray-50 py-8 px-4 print:bg-white print:p-0">
      <style>{`@media print { .no-print { display: none !important } @page { margin: 14mm } * { -webkit-print-color-adjust: exact; print-color-adjust: exact } }`}</style>
      <div className="max-w-3xl mx-auto bg-white rounded-2xl shadow-sm border border-gray-100 print:shadow-none print:border-0">
        <header className="px-8 pt-8 pb-6 border-b-4 flex items-start justify-between gap-4" style={{ borderColor: BUSINESS.brand }}>
          <div className="flex items-center gap-3">
            <img src={BUSINESS.logo} alt="" className="w-14 h-14 object-contain" />
            <div>
              <div className="text-lg font-bold" style={{ color: BUSINESS.brandDark }}>{BUSINESS.name}</div>
              <div className="text-xs text-gray-500">{BUSINESS.phone} · {BUSINESS.email}</div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs font-bold tracking-widest text-gray-400">ESTIMATE</div>
            {dated && <div className="text-xs text-gray-500 mt-1">{dated}</div>}
          </div>
        </header>

        <section className="px-8 py-6">
          <h1 className="text-2xl font-bold text-gray-900">{plan.title}</h1>
          {address && <div className="text-sm text-gray-500 mt-1">{address}</div>}
          {plan.description && <p className="text-sm text-gray-700 mt-3 whitespace-pre-line">{plan.description}</p>}

          <div className="grid grid-cols-3 gap-3 mt-6">
            <Box label="Job cost" value={money(jobCost)} />
            <Box label={`Design + project management${e.design_pm_fee_percent ? ` (${e.design_pm_fee_percent}%)` : ''}`} value={money(fee)} />
            <Box label="Estimated total" value={money(jobCost + fee)} strong />
          </div>
          {days > 0 && <p className="text-sm text-gray-600 mt-3">Estimated length: <strong>{days} work day{days !== 1 ? 's' : ''}</strong> once work begins. Dates are set when the project is scheduled.</p>}
        </section>

        <section className="px-8 pb-6">
          <h2 className="text-sm font-bold uppercase tracking-wider text-gray-500 mb-2">Budget breakdown</h2>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-gray-100">
              {lines.map((m, i) => (
                <tr key={i} className="break-inside-avoid" style={isQuoted(m) ? { color: QUOTE_BLUE } : { color: '#111827' }}>
                  <td className="py-2 pr-3 font-medium align-top">{m.category}</td>
                  <td className="py-2 pr-3 text-xs align-top" style={{ opacity: 0.8 }}>{m.notes}</td>
                  <td className="py-2 text-right font-mono whitespace-nowrap align-top">{money(lineAmount(m))}</td>
                </tr>
              ))}
              {labor > 0 && <tr><td className="py-2 pr-3 font-medium" colSpan={2}>Labor</td><td className="py-2 text-right font-mono">{money(labor)}</td></tr>}
              {subs > 0 && <tr><td className="py-2 pr-3 font-medium" colSpan={2}>Subcontractors</td><td className="py-2 text-right font-mono">{money(subs)}</td></tr>}
              <tr><td className="py-2 pr-3 font-medium" colSpan={2}>Design + project management</td><td className="py-2 text-right font-mono">{money(fee)}</td></tr>
              <tr className="font-bold"><td className="py-3 pr-3" colSpan={2}>Estimated total</td><td className="py-3 text-right font-mono" style={{ color: BUSINESS.brandDark }}>{money(jobCost + fee)}</td></tr>
            </tbody>
          </table>
        </section>

        {steps.length > 0 && (
          <section className="px-8 pb-6">
            <h2 className="text-sm font-bold uppercase tracking-wider text-gray-500 mb-2">Project plan — {steps.length} steps</h2>
            <ol className="divide-y divide-gray-100">
              {steps.map((s, i) => (
                <li key={i} className="py-3 flex gap-3 break-inside-avoid">
                  <span className="flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold" style={{ background: BUSINESS.brand }}>{i + 1}</span>
                  <div className="flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-semibold text-gray-900 text-sm">{s.title}</span>
                      <span className="text-xs text-gray-500 whitespace-nowrap">
                        {s.estimated_days} day{Number(s.estimated_days) !== 1 ? 's' : ''}
                      </span>
                    </div>
                    {s.description && <p className="text-xs text-gray-600 mt-0.5">{s.description}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

        {Array.isArray(e.assumptions) && e.assumptions.length > 0 && (
          <section className="px-8 pb-6">
            <h2 className="text-sm font-bold uppercase tracking-wider text-gray-500 mb-2">This estimate assumes</h2>
            <ul className="list-disc list-inside text-sm text-gray-700 space-y-1">{e.assumptions.map((a: string, i: number) => <li key={i}>{a}</li>)}</ul>
          </section>
        )}

        <footer className="px-8 py-6 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-gray-600 max-w-md space-y-1">
            <p className="font-semibold text-gray-800">
              This is an estimate. <span style={{ color: QUOTE_BLUE }}>Items in blue have been quoted.</span> Items in black are budgeted items.
            </p>
            <p className="text-gray-500">Questions? Call {BUSINESS.phone} or email {BUSINESS.email}.</p>
          </div>
          <PrintButton />
        </footer>
      </div>
    </main>
  )
}

function Box({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`rounded-xl border px-3 py-3 ${strong ? 'border-transparent text-white' : 'border-gray-100 bg-gray-50'}`} style={strong ? { background: BUSINESS.brandDark } : undefined}>
      <div className={`text-[11px] ${strong ? 'text-white/80' : 'text-gray-500'}`}>{label}</div>
      <div className="text-lg font-bold font-mono mt-0.5">{value}</div>
    </div>
  )
}
