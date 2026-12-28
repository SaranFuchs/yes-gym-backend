export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { resetInput } from '@/lib/validation.js'
import { resetPassword } from '@/services/credentials.js'
export const POST=endpoint({schema:resetInput},async({config,input})=>json(await resetPassword(config,input)))
