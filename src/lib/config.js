import { z } from 'zod'

const secret = z.string().min(32).refine(v => Buffer.byteLength(v, 'utf8') >= 32 && new Set(v).size >= 12 && !/placeholder|change.?me|example|your.?secret/i.test(v))
const bool = z.enum(['true', 'false']).default('false').transform(v => v === 'true')
const configSchema = z.object({
  APP_ENV: z.enum(['dev', 'test', 'production']),
  APP_ORIGIN: z.string().url(),
  MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\//),
  MONGODB_DB: z.string(),
  CSRF_SECRET: secret,
  RATE_LIMIT_HASH_SECRET: secret,
  ENABLE_MINOR_INVITES: bool,
  MAINTENANCE_MODE: bool,
  PRODUCTION_RELEASE_APPROVED: bool,
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.string().optional(),
  SMTP_SECURE: z.string().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_APP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().optional(),
})
const DB_NAMES = { dev: 'yesgym_dev', test: 'yesgym_test', production: 'yesgym_prod' }
export function readConfig(env = process.env) {
  // Avoid including secret values in configuration errors.
  const parsed = configSchema.safeParse(env)
  if (!parsed.success) throw new Error('Missing or invalid server configuration.')
  const c = parsed.data
  const origin = new URL(c.APP_ORIGIN)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
  if (origin.origin !== c.APP_ORIGIN || origin.username || origin.password ||
      (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && local && c.APP_ENV !== 'production'))) {
    throw new Error('Invalid application origin.')
  }
  if (c.MONGODB_DB !== DB_NAMES[c.APP_ENV] || c.CSRF_SECRET === c.RATE_LIMIT_HASH_SECRET) throw new Error('Invalid environment isolation.')
  const uriPath = c.MONGODB_URI.match(/^mongodb(?:\+srv)?:\/\/[^/?]+(?:\/([^?]*))?/i)?.[1]
  if (uriPath && uriPath !== c.MONGODB_DB) throw new Error('Database URI and environment mismatch.')
  if (c.APP_ENV === 'production') {
    if (local || env.VERCEL_ENV && env.VERCEL_ENV !== 'production' || env.NODE_ENV === 'test' ||
      /localhost|127\.0\.0\.1/i.test(c.MONGODB_URI) || /(?:tls|ssl)=false/i.test(c.MONGODB_URI) ||
      !c.SMTP_USER || !c.SMTP_APP_PASSWORD || !c.SMTP_FROM || c.SMTP_HOST !== 'smtp.gmail.com' ||
      c.SMTP_PORT !== '465' || c.SMTP_SECURE !== 'true') {
      throw new Error('Invalid production configuration.')
    }
    // Owner sets this only after the documented production acceptance gates.
    if(!c.PRODUCTION_RELEASE_APPROVED)throw new Error('Production release has not been approved.')
  }
  if (env.VERCEL_ENV === 'production' && c.APP_ENV !== 'production' && c.APP_ENV !== 'test') throw new Error('Production deployment cannot use development data.')
  return Object.freeze(c)
}
