export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { changePasswordInput } from '@/lib/validation.js'
import { changePassword } from '@/services/credentials.js'
import { rateLimit } from '@/lib/rate-limit.js'
import { sessionCookie } from '@/lib/session.js'
export const POST=endpoint({privateRoute:true,schema:changePasswordInput},async({auth,config,input})=>{
  await rateLimit(config,'reauth',String(auth.user._id),5,900000)
  return json(await changePassword(auth,input),200,{'Set-Cookie':sessionCookie(config,'',true)})
})
