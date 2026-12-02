'use client'
import { useEffect } from 'react'

// Formats every phone box (<input type="tel">) in the app as 850-555-0123 while you type.
// Works with React's controlled inputs: the new value is written through the native setter
// before React reads it, so each page's onChange receives the formatted number.
// Left alone: extensions, letters, international numbers (anything over 10 digits), and
// backspace/delete (so you can still remove a dash).

const ALLOWED = /^[\d\s().+\-]*$/

function digitsOf(raw: string) {
  let d = raw.replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  else if (raw.trim().startsWith('+1')) d = d.replace(/^1/, '')
  return d
}

function partial(d: string) {
  if (d.length <= 3) return d
  if (d.length <= 6) return `${d.slice(0, 3)}-${d.slice(3)}`
  return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`
}

const setter = typeof window !== 'undefined'
  ? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  : undefined

function isPhone(t: EventTarget | null): t is HTMLInputElement {
  return !!t && (t as HTMLElement).tagName === 'INPUT' && (t as HTMLInputElement).type === 'tel' && !(t as HTMLInputElement).dataset.noPhoneFormat
}

export default function PhoneAutoFormat() {
  useEffect(() => {
    const onInput = (e: Event) => {
      if (!isPhone(e.target) || !setter) return
      const el = e.target
      const ie = e as InputEvent
      if (ie.inputType && ie.inputType.startsWith('delete')) return
      const raw = el.value
      if (!ALLOWED.test(raw)) return
      const d = digitsOf(raw)
      if (d.length > 10) return
      const next = partial(d)
      if (next === raw) return
      // keep the caret after the same number of digits
      const caret = el.selectionStart ?? raw.length
      const digitsBefore = digitsOf(raw.slice(0, caret)).length
      setter.call(el, next)
      let pos = 0, seen = 0
      while (pos < next.length && seen < digitsBefore) { if (/\d/.test(next[pos])) seen++; pos++ }
      if (pos < next.length && next[pos] === '-' && digitsBefore > 0) pos++
      try { el.setSelectionRange(pos, pos) } catch {}
    }
    const onBlur = (e: Event) => {
      if (!isPhone(e.target) || !setter) return
      const el = e.target
      const raw = el.value
      if (!raw || !ALLOWED.test(raw)) return
      const d = digitsOf(raw)
      if (d.length !== 10) return
      const next = partial(d)
      if (next === raw) return
      setter.call(el, next)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    // capture phase on window runs before React's own listeners
    window.addEventListener('input', onInput, true)
    window.addEventListener('focusout', onBlur, true)
    return () => {
      window.removeEventListener('input', onInput, true)
      window.removeEventListener('focusout', onBlur, true)
    }
  }, [])
  return null
}
