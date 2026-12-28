import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const createToken = () => randomBytes(32).toString('base64url')
export const tokenHash = token => createHash('sha256').update(token).digest('hex')
export const isToken = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
export const hmac = (secret, value) => createHmac('sha256', secret).update(value).digest('base64url')
export function equalSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const first = Buffer.from(a), second = Buffer.from(b)
  return first.length === second.length && timingSafeEqual(first, second)
}
export const csrfForSession = (secret, hash) => hmac(secret, 'yesgym-csrf-v1:' + hash)
