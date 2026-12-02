// One worksite per street address + unit. Shared by the invoice auto-create, the
// "import from invoices" job and the Worksites page's merge buttons.

// Every table that points at a worksite (all must be moved before a duplicate is deleted:
// job_plans / materials_lists / property_materials are ON DELETE SET NULL and would silently unlink).
export const WORKSITE_CHILD_TABLES = ['worksite_visits', 'worksite_photos', 'job_plans', 'materials_lists', 'property_materials'] as const

const ABBR: Record<string, string> = {
  street: 'st', avenue: 'ave', boulevard: 'blvd', road: 'rd', drive: 'dr', lane: 'ln', court: 'ct', circle: 'cir',
  place: 'pl', highway: 'hwy', parkway: 'pkwy', trail: 'trl', terrace: 'ter', cove: 'cv',
  north: 'n', south: 's', east: 'e', west: 'w', northwest: 'nw', northeast: 'ne', southwest: 'sw', southeast: 'se',
}

// "171 S Driftwood Bay Unit 104, Miramar Beach" → "171 s driftwood bay unit 104".
// City / state after the comma are ignored; the unit number must match exactly
// ("Unit 104" ≠ "Unit 119", and an address with no unit ≠ one with a unit).
export function normalizeAddressForMatch(addr: string | null | undefined): string {
  if (!addr) return ''
  let s = addr.toLowerCase().trim()
  const comma = s.indexOf(',')
  if (comma > -1) s = s.slice(0, comma)
  s = s
    .replace(/#\s*/g, ' unit ')
    .replace(/\b(apt|apartment|ste|suite)\b\.?/g, ' unit ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/).filter(Boolean).map(w => ABBR[w] || w).join(' ')
    .replace(/\bunit unit\b/g, 'unit')
  return s.trim()
}

type Site = { id: string; address: string; city?: string | null; zip?: string | null; state?: string | null; notes?: string | null; financial_account_id?: string | null; created_at: string; [k: string]: any }

// Keep the most complete record (bookkeeping account, zip, city), oldest first on a tie.
export function pickSurvivor<T extends Site>(group: T[]): T {
  const score = (s: Site) => (s.financial_account_id ? 4 : 0) + (s.zip?.trim() ? 2 : 0) + (s.city?.trim() ? 1 : 0)
  return group.slice().sort((a, b) => score(b) - score(a) || new Date(a.created_at).getTime() - new Date(b.created_at).getTime())[0]
}

// Find the worksite for an address (street + unit), or null. Never errors on duplicates.
export async function findWorksiteByAddress(supabase: any, address: string): Promise<Site | null> {
  const key = normalizeAddressForMatch(address)
  if (!key) return null
  const num = key.split(' ')[0]
  const { data } = await supabase.from('worksites').select('*').ilike('address', `${num}%`).order('created_at', { ascending: true })
  const matches = (data || []).filter((s: Site) => normalizeAddressForMatch(s.address) === key)
  return matches.length ? pickSurvivor(matches) : null
}

// Move everything from mergeIds onto keepId, fill gaps on the kept record, then delete the duplicates.
export async function mergeWorksites(supabase: any, keepId: string, mergeIds: string[]) {
  mergeIds = mergeIds.filter(id => id && id !== keepId)
  if (!mergeIds.length) return { merged: 0 }
  const { data: rows, error } = await supabase.from('worksites').select('*').in('id', [keepId, ...mergeIds])
  if (error) throw new Error(error.message)
  const keep = (rows || []).find((r: Site) => r.id === keepId)
  if (!keep) throw new Error('The worksite to keep was not found')
  const dups = (rows || []).filter((r: Site) => r.id !== keepId)

  for (const t of WORKSITE_CHILD_TABLES) {
    const up = await supabase.from(t).update({ worksite_id: keepId }).in('worksite_id', mergeIds)
    // a table that doesn't exist in this database is fine; anything else stops before deleting
    if (up.error && !/does not exist|schema cache/i.test(up.error.message)) throw new Error(`Moving ${t.replace(/_/g, ' ')} failed: ${up.error.message}`)
  }

  const updates: Record<string, any> = {}
  for (const f of ['city', 'zip', 'state', 'financial_account_id', 'property_type'] as const) {
    if (!String(keep[f] ?? '').trim()) { const from = dups.find((d: Site) => String(d[f] ?? '').trim()); if (from) updates[f] = typeof from[f] === 'string' ? from[f].trim() : from[f] }
  }
  if (typeof keep.city === 'string' && keep.city !== keep.city.trim()) updates.city = keep.city.trim()
  const notes = Array.from(new Set([keep.notes, ...dups.map((d: Site) => d.notes)].map(n => String(n || '').trim()).filter(Boolean)))
  if (notes.join('\n') !== String(keep.notes || '').trim()) updates.notes = notes.join('\n')
  // prefer the plain street address ("… Unit 104") over one with ", City" glued on
  if ((keep.address || '').includes(',')) { const clean = dups.find((d: Site) => !(d.address || '').includes(',')); if (clean) updates.address = clean.address }
  if (Object.keys(updates).length) {
    updates.updated_at = new Date().toISOString()
    const u = await supabase.from('worksites').update(updates).eq('id', keepId)
    if (u.error) throw new Error(`Updating the kept worksite failed: ${u.error.message}`)
  }

  const { data: deleted, error: delErr } = await supabase.from('worksites').delete().in('id', mergeIds).select('id')
  if (delErr) throw new Error(`Delete failed: ${delErr.message}`)
  return { merged: (deleted || []).length, kept: { id: keepId, address: updates.address || keep.address, city: updates.city ?? keep.city }, mergedAddresses: dups.map((d: Site) => d.address) }
}

// Groups of 2+ worksites that share a street address + unit.
export function duplicateGroups<T extends Site>(sites: T[]): { key: string; sites: T[] }[] {
  const g: Record<string, T[]> = {}
  for (const s of sites) { const k = normalizeAddressForMatch(s.address); if (k) (g[k] = g[k] || []).push(s) }
  return Object.entries(g).filter(([, l]) => l.length > 1).map(([key, l]) => ({ key, sites: l }))
}
