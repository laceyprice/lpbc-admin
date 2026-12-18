// Turns process steps + a start date into calendar dates, counting work days (Mon–Fri) only.
export type DatedStep = { start: Date; end: Date }

function nextWorkday(d: Date): Date {
  const x = new Date(d)
  while (x.getDay() === 0 || x.getDay() === 6) x.setDate(x.getDate() + 1)
  return x
}
function addWorkdays(d: Date, n: number): Date {
  const x = new Date(d)
  while (n > 0) { x.setDate(x.getDate() + 1); if (x.getDay() !== 0 && x.getDay() !== 6) n-- }
  return x
}

// Steps run one after another. A step of 0 days shares the day the next one starts;
// half days round up to a whole day.
export function scheduleSteps(startISO: string | null | undefined, days: number[]): DatedStep[] | null {
  if (!startISO || !/^\d{4}-\d{2}-\d{2}$/.test(startISO)) return null
  const [y, m, d] = startISO.split('-').map(Number)
  let cursor = nextWorkday(new Date(y, m - 1, d))
  return days.map(raw => {
    const n = Math.max(0, Math.ceil(Number(raw) || 0))
    const start = cursor
    const end = n > 1 ? addWorkdays(start, n - 1) : start
    if (n > 0) cursor = addWorkdays(end, 1)
    return { start, end }
  })
}

export const shortDate = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
export function stepDates(s: DatedStep): string {
  return s.start.getTime() === s.end.getTime() ? shortDate(s.start) : `${shortDate(s.start)} – ${shortDate(s.end)}`
}
