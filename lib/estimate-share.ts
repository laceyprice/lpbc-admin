// Customer estimate links: /estimate/<token> shows a project's estimate without a login.
// The token is stored in job_plans.design.share_token; turning the link off clears it.
import { randomBytes } from 'crypto'

export const newShareToken = () => randomBytes(16).toString('hex')
export const isShareToken = (t: unknown): t is string => typeof t === 'string' && /^[a-f0-9]{32}$/.test(t)
export const estimateUrl = (token: string) => `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/estimate/${token}`
