export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { inspectInput } from '@/lib/validation.js'
import { publicLimit,rateLimit } from '@/lib/rate-limit.js'
import { inspectInvitation } from '@/services/invitations.js'
export const POST=endpoint({schema:inspectInput},async({config,input})=>{
  await publicLimit(config)
  await rateLimit(config,'invite-inspect',input.invitationToken,30,900000)
  return json(await inspectInvitation(input.invitationToken,config))
})
