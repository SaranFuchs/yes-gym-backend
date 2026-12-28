export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { forgotInput } from '@/lib/validation.js'
import { forgotPassword } from '@/services/credentials.js'
import { createEmailSender } from '@/services/email/sender.js'
export const POST=endpoint({schema:forgotInput},async({config,input})=>json(await forgotPassword(config,input.email,createEmailSender(config)),202))
