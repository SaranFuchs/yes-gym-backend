export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { changeEmailInput } from '@/lib/validation.js'
import { changeEmail } from '@/services/credentials.js'
import { createEmailSender } from '@/services/email/sender.js'
import { rateLimit } from '@/lib/rate-limit.js'
export const POST=endpoint({privateRoute:true,schema:changeEmailInput},async({auth,config,input})=>{
  await rateLimit(config,'change-email',String(auth.user._id),3,3600000)
  return json(await changeEmail(auth,input,createEmailSender(config)),202)
})
