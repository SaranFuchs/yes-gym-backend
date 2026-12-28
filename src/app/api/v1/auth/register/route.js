export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { registerInput } from '@/lib/validation.js'
import { register } from '@/services/registration.js'
import { createEmailSender } from '@/services/email/sender.js'
export const POST=endpoint({schema:registerInput},async({config,input})=>json(await register(config,input,createEmailSender(config)),202))
