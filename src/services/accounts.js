import bcrypt from 'bcrypt'
import { User, Session } from '../models/index.js'
import { ApiError } from '../lib/errors.js'
import { publicLimit,rateLimit } from '../lib/rate-limit.js'
import { createSession } from '../lib/session.js'
// A fixed non-account bcrypt hash at cost 12 balances unknown-email login comparisons.
const DUMMY_HASH='$2b$12$C6UzMDM.H6dfI/f/IKcEe.ogRc2W7FyXboD3vIueZkS8LZ9X.tG5i'
export async function login(config,{email,password}) {
  await publicLimit(config)
  await rateLimit(config,'login-email',email,5,15*60000)
  const user=await User.findOne({emailNormalized:email,status:'active'}).select('+passwordHash').lean()
  const matches=await bcrypt.compare(password,user?.passwordHash||DUMMY_HASH)
  if(!user||!matches) throw new ApiError(401,'LOGIN_INVALID','Email or password is incorrect.')
  return createSession(user,config)
}
export async function logout(sessionId,ownerId) {
  await Session.updateOne({_id:sessionId,ownerId,revokedAt:null},{$set:{revokedAt:new Date()}})
}
