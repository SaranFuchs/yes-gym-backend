import { Session, User } from '../models/index.js'
import { capabilitiesFor, onboardingFor } from '../domain/capabilities.js'
import { createToken, tokenHash, isToken, csrfForSession, equalSecret } from './tokens.js'
import { unauthorized, ApiError } from './errors.js'
const THIRTY_DAYS = 30*24*60*60*1000
export const cookieName = config => config.APP_ORIGIN.startsWith('https:') ? '__Host-yg_session' : 'yg_session_dev'
export function sessionCookie(config, token, clear = false) {
  const secure = config.APP_ORIGIN.startsWith('https:')
  return cookieName(config)+'='+(clear?'':token)+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+(clear?0:THIRTY_DAYS/1000)+(secure?'; Secure':'')
}
export function readCookie(request, config) {
  const name = cookieName(config)
  const values = (request.headers.get('cookie') ?? '').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='))
  const value = values.length === 1 ? values[0].slice(name.length+1) : null
  return isToken(value) ? value : null
}
export async function authenticate(request,config) {
  const raw = readCookie(request,config)
  if (!raw) throw unauthorized()
  const hash = tokenHash(raw), now = new Date()
  const session = await Session.findOne({tokenHash:hash,expiresAt:{$gt:now},revokedAt:null}).lean()
  if (!session) throw unauthorized()
  const user = await User.findOne({_id:session.ownerId,status:'active'}).lean()
  if (!user || session.credentialVersion !== user.credentialVersion) throw unauthorized()
  if (!config.MAINTENANCE_MODE && now.valueOf() - session.lastSeenAt.valueOf() > 300000) {
    await Session.updateOne({_id:session._id,ownerId:user._id,revokedAt:null,lastSeenAt:session.lastSeenAt},{$set:{lastSeenAt:now}})
  }
  return {user,session,hash,capabilities:capabilitiesFor(user)}
}
export function validateCsrf(request,config,auth) {
  if (!equalSecret(request.headers.get('x-csrf-token'),csrfForSession(config.CSRF_SECRET,auth.hash))) {
    throw new ApiError(403,'CSRF_INVALID','Your session verification expired. Refresh and try again.')
  }
}
export async function createSession(user,config,now=new Date()) {
  const token = createToken(), hash = tokenHash(token)
  const session = await Session.create({ownerId:user._id,tokenHash:hash,credentialVersion:user.credentialVersion,issuedAt:now,lastSeenAt:now,expiresAt:new Date(now.valueOf()+THIRTY_DAYS)})
  return {token,payload:sessionPayload(user,session,hash,config)}
}
export function safeUser(user) {
  return {id:String(user._id),name:user.name,email:user.emailNormalized,age:user.age,units:user.units,timeZone:user.timeZone,version:user.version}
}
export function sessionPayload(user,session,hash,config) {
  return {user:safeUser(user),capabilities:capabilitiesFor(user),onboarding:onboardingFor(user),csrfToken:csrfForSession(config.CSRF_SECRET,hash),sessionExpiresAt:session.expiresAt}
}
