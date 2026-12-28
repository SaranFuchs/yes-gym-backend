export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { empty } from '@/lib/validation.js'
import { revokeSessions } from '@/repositories/accounts.js'
export const POST=endpoint({privateRoute:true,schema:empty},async({auth})=>{
  await revokeSessions(auth.user._id,auth.session._id)
  return json({revoked:true})
})
