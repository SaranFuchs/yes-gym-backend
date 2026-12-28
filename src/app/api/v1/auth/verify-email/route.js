export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { verifyInput } from '@/lib/validation.js'
import { verifyEmail } from '@/services/registration.js'
import { createEmailSender } from '@/services/email/sender.js'
export const POST=endpoint({schema:verifyInput},async({config,input})=>{
  let mailer=null
  try {mailer=createEmailSender(config)} catch {/* Verification remains available if delivery is temporarily unavailable. */}
  return json(await verifyEmail(config,input.verificationToken,mailer))
})
