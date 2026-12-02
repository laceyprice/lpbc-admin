import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import SwUpdater from '@/components/SwUpdater'
import PhoneAutoFormat from '@/components/PhoneAutoFormat'

const inter = Inter({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'L. Price Building Company | Admin',
  description: 'L. Price Building Company admin portal — invoicing, bookkeeping, CRM, and scheduling for custom home building and remodeling.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#b8895a" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
      </head>
      <body className={inter.className}><SwUpdater /><PhoneAutoFormat />{children}</body>
    </html>
  )
}
