export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { deleteAccountInput } from '@/lib/validation.js'
import { deleteAccount } from '@/services/credentials.js'
import { rateLimit } from '@/lib/rate-limit.js'
import { sessionCookie } from '@/lib/session.js'
export const POST=endpoint({privateRoute:true,schema:deleteAccountInput},async({auth,config,input})=>{
  await rateLimit(config,'reauth',String(auth.user._id),5,900000)
  return json(await deleteAccount(auth,input),200,{'Set-Cookie':sessionCookie(config,'',true)})
})
