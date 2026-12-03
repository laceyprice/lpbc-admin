'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

// The public docs page settings now live in Insurance & Other Docs
// (Public tick on each document; insurance agent under Liability Insurance).
export default function PublicDocsMoved() {
  const router = useRouter()
  useEffect(() => { router.replace('/admin/documents?type=business_insurance') }, [router])
  return null
}
