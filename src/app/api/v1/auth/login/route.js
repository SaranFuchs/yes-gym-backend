export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { loginInput } from '@/lib/validation.js'
import { login } from '@/services/accounts.js'
import { sessionCookie } from '@/lib/session.js'
export const POST=endpoint({schema:loginInput},async({config,input})=>{
  const {token,payload}=await login(config,input)
  return json(payload,200,{'Set-Cookie':sessionCookie(config,token)})
})
