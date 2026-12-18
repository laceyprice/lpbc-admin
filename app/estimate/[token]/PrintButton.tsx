'use client'
export default function PrintButton() {
  return (
    <button onClick={() => window.print()}
      className="no-print text-sm font-semibold px-4 py-2 rounded-xl text-white" style={{ background: '#b8895a' }}>
      Download PDF / Print
    </button>
  )
}
