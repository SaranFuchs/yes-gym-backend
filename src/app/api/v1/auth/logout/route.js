export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { empty } from '@/lib/validation.js'
import { logout } from '@/services/accounts.js'
import { sessionCookie } from '@/lib/session.js'
export const POST=endpoint({privateRoute:true,schema:empty},async({auth,config})=>{
  await logout(auth.session._id,auth.user._id)
  return json({loggedOut:true},200,{'Set-Cookie':sessionCookie(config,'',true)})
})
