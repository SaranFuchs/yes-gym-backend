export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { resendInput } from '@/lib/validation.js'
import { resendVerification } from '@/services/registration.js'
import { createEmailSender } from '@/services/email/sender.js'
export const POST=endpoint({schema:resendInput},async({config,input})=>json(await resendVerification(config,input,createEmailSender(config)),202))
