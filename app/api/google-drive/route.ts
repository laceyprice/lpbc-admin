import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
export const maxDuration = 120
import { createServerClient } from '@/lib/supabase'
import { signedUrlFor } from '@/lib/signed-url'
import { webSafeImage } from '@/lib/heic'
import { getGoogleRefreshToken } from '@/lib/google-token'

const BUCKET = 'bookkeeping-images'
const JOB_PLANNING_BUCKET = 'job-planning'

// Build a Google Drive client using stored refresh token
async function getDriveClient() {
  const { google } = await import('googleapis')
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !(await getGoogleRefreshToken())) {
    throw new Error('Google OAuth not configured')
  }
  const oauth2Client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET
  )
  oauth2Client.setCredentials({ refresh_token: (await getGoogleRefreshToken()) })
  return google.drive({ version: 'v3', auth: oauth2Client })
}

// ── GET /api/google-drive?action=list[&folderId=<id>][&q=<search>][&pageToken=<t>]
//        Lists files & folders. If no folderId, lists from root.
// ── GET /api/google-drive?action=download&fileId=<id>
//        Streams a file back (used by client to preview). Not typically needed.
export async function GET(req: NextRequest) {
  const action = req.nextUrl.searchParams.get('action')

  if (action === 'list') {
    try {
      const drive = await getDriveClient()
      const folderId = req.nextUrl.searchParams.get('folderId') || 'root'
      const search = req.nextUrl.searchParams.get('q') || ''
      const pageToken = req.nextUrl.searchParams.get('pageToken') || undefined

      // Build the query — when searching, search globally (across all of Drive)
      // so users can find folders / files anywhere. When not searching, list
      // children of the current folder for normal browsing.
      const safeSearch = search.replace(/'/g, "\\'")
      const q = search
        ? `name contains '${safeSearch}' and trashed = false`
        : `'${folderId}' in parents and trashed = false`

      const res = await drive.files.list({
        q,
        pageSize: 100,
        pageToken,
        fields: 'nextPageToken, files(id, name, mimeType, size, modifiedTime, iconLink, thumbnailLink, webViewLink)',
        orderBy: 'folder,name',
      })

      // Resolve current folder name for breadcrumb (skip if root)
      let folderName = 'My Drive'
      if (folderId !== 'root') {
        try {
          const folder = await drive.files.get({ fileId: folderId, fields: 'name, parents' })
          folderName = folder.data.name || 'Folder'
        } catch {}
      }

      return NextResponse.json({
        folderId,
        folderName,
        files: res.data.files || [],
        nextPageToken: res.data.nextPageToken || null,
      })
    } catch (err: any) {
      return NextResponse.json({ error: err.message || 'Failed to list Drive' }, { status: 500 })
    }
  }

  if (action === 'download') {
    try {
      const drive = await getDriveClient()
      const fileId = req.nextUrl.searchParams.get('fileId')
      if (!fileId) return NextResponse.json({ error: 'Missing fileId' }, { status: 400 })

      const meta = await drive.files.get({ fileId, fields: 'name, mimeType' })
      const fileRes = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'arraybuffer' })
      const buf = Buffer.from(fileRes.data as ArrayBuffer)

      return new NextResponse(buf, {
        headers: {
          'Content-Type': meta.data.mimeType || 'application/octet-stream',
          'Content-Disposition': `inline; filename="${meta.data.name || 'file'}"`,
        },
      })
    } catch (err: any) {
      return NextResponse.json({ error: err.message || 'Download failed' }, { status: 500 })
    }
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}

// ── POST /api/google-drive?action=import
//      body: { fileId, fileName, mimeType, target: 'receipt'|'check'|'document'|'statement', financial_account_id?, vendor?, amount?, receipt_date?, notes? }
//      Downloads from Drive → uploads to Supabase storage → creates DB row
export async function POST(req: NextRequest) {
  const action = req.nextUrl.searchParams.get('action')
  const body = await req.json().catch(() => ({})) as any

  // Bulk import to the job-planning bucket (used by Plan New Job page)
  if (action === 'import-to-job-planning') {
    const { session_id, files } = body
    if (!session_id) return NextResponse.json({ error: 'session_id required' }, { status: 400 })
    if (!Array.isArray(files) || !files.length) return NextResponse.json({ error: 'No files' }, { status: 400 })
    try {
      const drive = await getDriveClient()
      const supabase = createServerClient()
      const MAX_BYTES = 15 * 1024 * 1024   // 15MB per file — keeps the round-trip under the ingress timeout
      const uploaded: Array<{ path: string; name: string; type: string; size: number; signed_url: string | null }> = []
      const skipped: Array<{ name: string; reason: string }> = []
      for (const f of files) {
        const fileId = f.fileId
        if (!fileId) continue
        const meta = await drive.files.get({ fileId, fields: 'name, mimeType, size' })
        const safeName = (f.fileName || meta.data.name || `drive-${fileId}`).replace(/[^a-z0-9._-]+/gi, '_')
        const safeMime = f.mimeType || meta.data.mimeType || 'application/octet-stream'
        const declaredSize = Number(meta.data.size || 0)
        // Skip Workspace docs — they aren't usable as image input
        if (safeMime.startsWith('application/vnd.google-apps')) { skipped.push({ name: safeName, reason: 'Google Docs/Sheets/Slides not supported' }); continue }
        // Skip videos — Claude can't analyze them and they're too big for the import round-trip
        if (safeMime.startsWith('video/')) { skipped.push({ name: safeName, reason: 'Videos not supported for Drive import' }); continue }
        // Skip oversized files to stay under the ingress timeout
        if (declaredSize > MAX_BYTES) { skipped.push({ name: safeName, reason: `Too large (${(declaredSize / 1024 / 1024).toFixed(1)}MB > 15MB limit)` }); continue }
        try {
          const fileRes = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'arraybuffer' })
          const rawBuf = Buffer.from(fileRes.data as ArrayBuffer)
          if (rawBuf.length > MAX_BYTES) { skipped.push({ name: safeName, reason: 'Too large after download' }); continue }
          // iPhone HEIC → JPEG so the imported photo renders in the browser.
          const safe = await webSafeImage(rawBuf, safeMime, safeName)
          const buf = safe.buffer
          const storagePath = `${session_id}/${Date.now()}_${safe.name}`
          const { error: upErr } = await supabase.storage.from(JOB_PLANNING_BUCKET).upload(storagePath, buf, {
            contentType: safe.contentType,
            upsert: false,
          })
          if (upErr) { skipped.push({ name: safeName, reason: upErr.message }); continue }
          const signed = await signedUrlFor(supabase, JOB_PLANNING_BUCKET, storagePath, 60 * 60 * 24)
          uploaded.push({ path: storagePath, name: safe.name, type: safe.contentType, size: buf.length, signed_url: signed })
        } catch (e: any) {
          skipped.push({ name: safeName, reason: e?.message || 'Download failed' })
        }
      }
      return NextResponse.json({ uploaded, skipped })
    } catch (err: any) {
      return NextResponse.json({ error: err.message || 'Drive import failed' }, { status: 500 })
    }
  }

  if (action !== 'import') {
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  }

  const { fileId, fileName, mimeType, target = 'receipt', doc_type, financial_account_id, vendor, amount, receipt_date, notes } = body
  if (!fileId) return NextResponse.json({ error: 'Missing fileId' }, { status: 400 })

  try {
    const drive = await getDriveClient()
    const supabase = createServerClient()

    // 1. Download the file bytes from Drive
    const meta = await drive.files.get({ fileId, fields: 'name, mimeType, size' })
    const safeName = fileName || meta.data.name || `drive-${fileId}`
    let safeMime = mimeType || meta.data.mimeType || 'application/octet-stream'

    let buf: Buffer
    // Google Workspace files (Docs, Sheets, Slides) need export instead of download
    if (safeMime.startsWith('application/vnd.google-apps')) {
      const exportMime = safeMime === 'application/vnd.google-apps.spreadsheet'
        ? 'application/pdf'
        : safeMime === 'application/vnd.google-apps.document'
          ? 'application/pdf'
          : 'application/pdf'
      const exp = await drive.files.export({ fileId, mimeType: exportMime }, { responseType: 'arraybuffer' })
      buf = Buffer.from(exp.data as ArrayBuffer)
      safeMime = exportMime
    } else {
      const fileRes = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'arraybuffer' })
      buf = Buffer.from(fileRes.data as ArrayBuffer)
    }

    // 2. Upload to Supabase storage. Documents go in the private vendor-documents bucket (what the
    // documents list and the public /docs page read from); receipts/checks stay in bookkeeping-images.
    // Extension comes from the file type: a name like "Exemption exp 12.13.27" has no real extension.
    const MIME_EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/gif': 'gif' }
    const nameExt = (safeName.match(/\.([a-z0-9]{2,5})$/i)?.[1] || '').toLowerCase()
    const ext = MIME_EXT[safeMime] || (['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'gif', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'txt'].includes(nameExt) ? nameExt : 'bin')
    const isDoc = target === 'document' || target === 'statement'
    const DOC_TYPES = ['coi', 'business_insurance', 'workers_comp', 'w9', 'contract', 'license', 'other']
    const docType = isDoc ? (DOC_TYPES.includes(doc_type) ? doc_type : 'other') : ''
    const bucket = isDoc ? 'vendor-documents' : BUCKET
    const storagePath = isDoc ? `${docType}/${Date.now()}_drive.${ext}` : `drive-import/${Date.now()}-${fileId}.${ext}`
    const { error: upErr } = await supabase.storage.from(bucket).upload(storagePath, buf, {
      contentType: safeMime,
      upsert: false,
    })
    if (upErr) throw upErr

    // vendor-documents is private: the documents list signs a fresh link on every read
    const fileUrl = isDoc ? '' : supabase.storage.from(BUCKET).getPublicUrl(storagePath).data.publicUrl

    // 3. Insert DB row depending on target type
    if (target === 'document' || target === 'statement') {
      // vendor_documents table for COIs, W9s, etc.
      const { data, error } = await supabase
        .from('vendor_documents')
        .insert({
          doc_type: docType,
          file_url: fileUrl,
          file_path: storagePath,
          file_name: safeName,
          mime_type: safeMime,
          size_bytes: buf.length,
          source: 'manual',
          notes: notes || `imported from Google Drive (${fileId})`,
        })
        .select()
        .single()
      if (error) throw error
      return NextResponse.json({ ok: true, record: data })
    } else {
      // transaction_images for receipts/checks
      const imageType = target === 'check' ? 'check' : 'receipt'
      const { data, error } = await supabase
        .from('transaction_images')
        .insert({
          file_url: fileUrl,
          file_path: storagePath,
          file_name: safeName,
          mime_type: safeMime,
          image_type: imageType,
          vendor: vendor || null,
          amount: amount ?? null,
          receipt_date: receipt_date || null,
          financial_account_id: financial_account_id || null,
          notes: notes || `imported from Google Drive (${fileId})`,
        })
        .select()
        .single()
      if (error) throw error
      return NextResponse.json({ ok: true, record: data })
    }
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Import failed' }, { status: 500 })
  }
}
