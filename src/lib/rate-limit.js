import { RateLimit } from '../models/index.js'
import { hmac } from './tokens.js'
import { ApiError } from './errors.js'
export async function rateLimit(config, action, key, limit, windowMs, now = Date.now()) {
  const start = Math.floor(now / windowMs) * windowMs
  const filter = {key:hmac(config.RATE_LIMIT_HASH_SECRET, action + ':' + key),action,windowStart:new Date(start)}
  const update = {$inc:{count:1},$setOnInsert:{expireAt:new Date(start+windowMs*2)}}
  let record
  try { record = await RateLimit.findOneAndUpdate(filter,update,{upsert:true,returnDocument:'after'}).lean() }
  catch (error) {
    if (error?.code !== 11000) throw error
    record = await RateLimit.findOneAndUpdate(filter,{$inc:{count:1}},{returnDocument:'after'}).lean()
  }
  if (!record || record.count > limit) throw new ApiError(429,'RATE_LIMITED','Too many requests. Please try again later.',undefined,{'Retry-After':String(Math.max(1,Math.ceil((start+windowMs-now)/1000)))})
}
// No untrusted x-forwarded-for parsing. Use a conservative shared public limit
// until a trusted provider ingress IP source is explicitly configured.
export const publicLimit = (config) => rateLimit(config, 'public-auth', 'shared', 100, 3600000)
